import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts, PDFName, PDFString } from 'pdf-lib'
import { indexText, findRanges, itemGeometry, rangeBoxes, buildRedactedPdf, pagesStillContaining, paintRedactions, findOnPage, widenPages, checkRedactedFile, fontLeaks, pagesWithUncoveredMatches } from './pdf-convert-redact.js'
import { useNodeEngines, everythingIn, pageTexts, cidFontPdf, cidAdvance } from './pdf-convert-fixtures.js'

useNodeEngines()

const PNG_1PX = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))
const fakeShot = async () => ({ bytes: PNG_1PX, type: 'png', width: 300, height: 300 })

// Tests that draw pages for real run where @napi-rs/canvas (pdf.js's optional Node canvas) is installed.
let napi = null
try {
  const { createRequire } = await import('node:module')
  napi = createRequire(import.meta.url)('@napi-rs/canvas')
} catch {
  napi = null
}

test('page text is indexed back to its items', () => {
  const items = [{ str: 'Hello ', hasEOL: false }, { str: 'World', hasEOL: true }, { str: 'Next', hasEOL: false }]
  const index = indexText(items)
  assert.equal(index.text, 'Hello World\nNext')
  assert.deepEqual(index.starts, [0, 6, 12])
  assert.equal(index.owner[6], 1)
  assert.equal(index.owner[11], -1)
  assert.equal(index.owner[12], 2)
})

test('text inside a form XObject is not run into the line before it, so searches still find what ends that line', async () => {
  // pdf.js gives no line end there: the page text read "Call 020 7946 0958Inside a form", so the
  // phone search marked only "020 7946" and a whole-word search for "0958" found nothing.
  const doc = await PDFDocument.create()
  const inner = await PDFDocument.create()
  inner.addPage([200, 100]).drawText('Inside a form', { x: 10, y: 50, size: 12, font: await inner.embedFont(StandardFonts.Courier) })
  const [embedded] = await doc.embedPdf(await inner.save())
  const page = doc.addPage([400, 600])
  page.drawText('Call 020 7946 0958', { x: 50, y: 550, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) })
  page.drawPage(embedded, { x: 100, y: 100 })
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const source = await pdfjs.getDocument({ data: await doc.save(), verbosity: 0 }).promise
  const content = await (await source.getPage(1)).getTextContent()
  const index = indexText(content.items)
  assert.equal(index.text.replace(/\n+/g, '|'), 'Call 020 7946 0958|Inside a form')
  const pick = options => findRanges(index.text, options).map(r => index.text.slice(r.start, r.end))
  assert.deepEqual(pick({ phones: true }), ['020 7946 0958'])
  assert.deepEqual(pick({ terms: ['0958'], wholeWord: true }), ['0958'])
  // The added break belongs to no item, so the boxes cover only the found characters.
  assert.equal(index.owner[index.text.indexOf('\n')], -1)
  await source.destroy()
})

test('what to redact: words, whole words, case, emails, phone numbers and card numbers', () => {
  const text = 'Contact Ann at ann@example.com or +44 20 7946 0958. Card 4111 1111 1111 1111, not 4111 1111 1111 1112. Annual plan.'
  const pick = ranges => ranges.map(r => `${r.kind}:${text.slice(r.start, r.end)}`)
  assert.deepEqual(pick(findRanges(text, { terms: ['ann'] })), ['term:Ann', 'term:ann', 'term:Ann'])
  assert.deepEqual(pick(findRanges(text, { terms: ['ann'], wholeWord: true })), ['term:Ann', 'term:ann'])
  assert.deepEqual(pick(findRanges(text, { terms: ['Ann'], matchCase: true, wholeWord: true })), ['term:Ann'])
  assert.deepEqual(pick(findRanges(text, { emails: true })), ['email:ann@example.com'])
  assert.deepEqual(pick(findRanges(text, { phones: true })).filter(s => s.includes('7946')), ['phone:+44 20 7946 0958'])
  assert.deepEqual(pick(findRanges(text, { cards: true })), ['card:4111 1111 1111 1111'])
  // Overlapping finds merge into one range.
  assert.equal(findRanges(text, { terms: ['ann@example', 'example.com'] }).length, 1)
  assert.deepEqual(findRanges(text, { terms: ['  ', ''] }), [])
  // Typed text is literal, not a pattern.
  assert.deepEqual(findRanges('a.b axb', { terms: ['a.b'] }).length, 1)
})

test('finding personal data takes one pass per kind: a long text with 50,000 different items is quick', () => {
  // Every line has its own address and phone number, so a search per item found (as before)
  // would scan the whole 2 MB text 50,000 times (about 17 s; one pass per kind takes well under 1 s).
  const n = 25000
  const lines = []
  for (let i = 0; i < n; i++) lines.push(`Entry #${i}: write to person${i}@example.org or call +44 20 7946 ${String(i).padStart(5, '0')}. Thanks!`)
  const text = lines.join('\n')
  const started = performance.now()
  const ranges = findRanges(text, { emails: true, phones: true, cards: true })
  const elapsed = performance.now() - started
  assert.equal(ranges.length, 2 * n)
  assert.equal(ranges.filter(r => r.kind === 'email').length, n)
  assert.equal(ranges.filter(r => r.kind === 'phone').length, n)
  const pick = r => text.slice(r.start, r.end)
  assert.deepEqual(ranges.slice(0, 2).map(pick), ['person0@example.org', '+44 20 7946 00000'])
  assert.deepEqual(ranges.slice(-2).map(pick), [`person${n - 1}@example.org`, `+44 20 7946 ${n - 1}`])
  assert.deepEqual(pick(ranges[2 * 12345]), 'person12345@example.org')
  // The same address twice is found twice, and overlapping finds still merge.
  const twice = 'a@example.com and a@example.com'
  assert.deepEqual(findRanges(twice, { emails: true }).map(r => [r.start, r.end]), [[0, 13], [18, 31]])
  assert.equal(findRanges(twice, { emails: true, terms: ['example.com and a'] }).length, 1)
  assert.ok(elapsed < 5000, `took ${Math.round(elapsed)} ms`)
})

test('boxes cover the matched part of an item, with a margin', () => {
  const items = [{ str: 'Hello World', transform: [10, 0, 0, 10, 100, 700], width: 55, hasEOL: true }]
  const viewport = [1, 0, 0, -1, 0, 800]
  const index = indexText(items)
  const geometries = items.map(item => itemGeometry(item, viewport))
  assert.deepEqual(geometries[0], { x: 100, y: 100, size: 10, angle: 0, width: 55, ascent: 0.9, descent: 0.25, vertical: false, matrix: [10, 0, 0, -10, 100, 100] })
  const [range] = findRanges(index.text, { terms: ['World'] })
  const [box] = rangeBoxes(range, index, items, geometries)
  assert.equal(box.x, 128)
  assert.equal(box.width, 29)
  assert.equal(box.y, 90)
  assert.equal(box.height, 13.5)
  // A measure function places the part by its real width.
  const [measured] = rangeBoxes(range, index, items, geometries, { measure: text => (text.startsWith('Hello ') ? 30 + (text.length - 6) * 5 : text.length * 5), margin: 0 })
  assert.equal(Math.round(measured.x), 100 + Math.round((30 / 55) * 55))
  // Text turned a quarter turn (running up the page): only the matched part ("Se") along the baseline.
  const turned = [{ str: 'Secret', transform: [0, 10, -10, 0, 100, 100], width: 30, hasEOL: false }]
  const tIndex = indexText(turned)
  const tGeometry = turned.map(i => itemGeometry(i, viewport))
  assert.equal(Math.round((tGeometry[0].angle * 180) / Math.PI), -90)
  const [tBox] = rangeBoxes({ start: 0, end: 2 }, tIndex, turned, tGeometry, { margin: 0 })
  const r = v => Math.round(v * 100) / 100
  assert.deepEqual({ x: r(tBox.x), y: r(tBox.y), width: r(tBox.width), height: r(tBox.height) }, { x: 91, y: 690, width: 11.5, height: 10 })
})

test('font metrics pdf.js gives as NaN fall back to the defaults, so boxes keep their height', async () => {
  // pdf.js reports NaN ascent and descent for the standard Symbol and ZapfDingbats fonts when they
  // are not embedded. A NaN height made a box that painted nothing: the "redacted" text stayed visible.
  const items = [{ str: 'abgd', transform: [20, 0, 0, 20, 20, 100], width: 48, hasEOL: false }]
  const [g] = items.map(item => itemGeometry(item, [1, 0, 0, -1, 0, 200], { fontFamily: 'sans-serif', ascent: NaN, descent: NaN }))
  assert.equal(g.ascent, 0.9)
  assert.equal(g.descent, 0.25)
  const [box] = rangeBoxes({ start: 1, end: 3 }, indexText(items), items, [g])
  const r = v => Math.round(v * 1e6) / 1e6
  // 20 pt text: characters 1-2 of 4 over a 48 pt run (12 to 36), a 4 pt margin; 20 × 1.15 + 4 high.
  assert.deepEqual({ x: r(box.x), y: r(box.y), width: r(box.width), height: r(box.height) }, { x: 28, y: 80, width: 32, height: 27 })

  // The same with the styles pdf.js really gives for a Symbol font.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await PDFDocument.create()
  const symbol = await doc.embedFont(StandardFonts.Symbol)
  doc.addPage([300, 200]).drawText('αβγδ', { x: 20, y: 100, size: 20, font: symbol })
  const source = await pdfjs.getDocument({ data: await doc.save(), verbosity: 0 }).promise
  const page = await source.getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const index = indexText(content.items)
  const geometries = content.items.map(item => itemGeometry(item, viewport.transform, content.styles[item.fontName]))
  const [range] = findRanges(index.text, { terms: ['βγ'] })
  const boxes = rangeBoxes(range, index, content.items, geometries)
  assert.equal(boxes.length, 1)
  for (const value of Object.values(boxes[0])) assert.ok(Number.isFinite(value), JSON.stringify(boxes[0]))
  assert.ok(boxes[0].height > 20 && boxes[0].y < 100 - 20 * 0.5, JSON.stringify(boxes[0]))
  await source.destroy()
})

test('a box that cannot be placed stops the redaction instead of leaving its area unpainted', async () => {
  const painted = []
  const page = { getViewport: ({ scale }) => ({ width: 100 * scale, height: 100 * scale }), render: () => ({ promise: Promise.resolve() }) }
  const createCanvas = (width, height) => ({ width, height, getContext: () => ({ fillRect: (...args) => painted.push(args) }) })
  await assert.rejects(paintRedactions(page, [{ x: 10, y: 10, width: 20, height: NaN }], { scale: 1, createCanvas }), { name: 'PdfReadError' })
  assert.deepEqual(painted, [])
  await paintRedactions(page, [{ x: 10, y: 10, width: 20, height: 5 }], { scale: 2, createCanvas })
  assert.deepEqual(painted, [[20, 20, 40, 10]])
})

/** Page 2 holds a secret: its text, an image only it draws (listed in resources all pages share), and a link to it from page 1. */
async function secretPdf() {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = ['Public intro', 'TOP-SECRET-TOKEN here', 'Public outro'].map(text => {
    const page = doc.addPage([300, 300])
    page.drawText(text, { x: 20, y: 250, size: 14, font })
    return page
  })
  const fontKey = pages[0].node.Resources().lookup(PDFName.of('Font')).keys()[0]
  const image = doc.context.register(doc.context.stream(new TextEncoder().encode('SECRET-IMAGE-BYTES'.repeat(10)), { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 18, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
  // A form without its own resources (it borrows the page's) on page 3.
  const form = doc.context.register(doc.context.stream(`BT ${fontKey} 10 Tf 20 20 Td (In a form) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 300] }))
  const shared = doc.context.register(doc.context.obj({ Font: { [fontKey.decodeText()]: font.ref }, XObject: { SecretImg: image, Box: form }, ExtGState: {} }))
  for (const page of pages) page.node.set(PDFName.of('Resources'), shared)
  pages[1].node.addContentStream(doc.context.register(doc.context.stream('q 10 0 0 18 100 100 cm /SecretImg Do Q', {})))
  pages[2].node.addContentStream(doc.context.register(doc.context.stream('q /Box Do Q', {})))
  const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [pages[1].ref, PDFName.of('Fit')] }))
  pages[0].node.set(PDFName.of('Annots'), doc.context.obj([link]))
  const comment = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 20, 20], Contents: PDFString.of('COMMENT-SECRET') }))
  pages[2].node.set(PDFName.of('Annots'), doc.context.obj([comment]))
  pages[2].node.set(PDFName.of('PieceInfo'), doc.context.obj({ App: { Private: PDFString.of('PIECE-SECRET') } }))
  doc.setTitle('TITLE-SECRET')
  await doc.attach(new TextEncoder().encode('ATTACHMENT-SECRET'), 'secret.txt', { mimeType: 'text/plain' })
  return doc.save()
}

test('a redacted page keeps nothing of its own, and nothing reaches it through the other pages', async () => {
  const original = await secretPdf()
  const before = await everythingIn(original)
  for (const s of ['TOP-SECRET-TOKEN', 'SECRET-IMAGE-BYTES', 'COMMENT-SECRET', 'PIECE-SECRET', 'TITLE-SECRET', 'ATTACHMENT-SECRET']) assert.ok(before.includes(s), s)

  const asked = []
  const result = await buildRedactedPdf(original, { pages: [1], rasterize: async i => { asked.push(i); return fakeShot() } })
  assert.deepEqual(asked, [1])
  assert.deepEqual(result.pictures, [1])
  assert.deepEqual(result.forced, [])
  const after = await everythingIn(result.bytes)
  for (const s of ['TOP-SECRET-TOKEN', 'SECRET-IMAGE-BYTES', 'COMMENT-SECRET', 'PIECE-SECRET', 'TITLE-SECRET', 'ATTACHMENT-SECRET']) assert.ok(!after.includes(s), `${s} is gone`)
  assert.deepEqual(await pageTexts(result.bytes), ['Public intro', '', 'Public outro In a form'])

  const doc = await PDFDocument.load(result.bytes)
  assert.equal(doc.getPageCount(), 3)
  assert.equal(doc.getPage(0).node.get(PDFName.of('Annots')), undefined)
  // The form on page 3 now has its own, trimmed resources (only the font it uses).
  const resources = doc.getPage(2).node.Resources()
  const xobjects = resources.lookup(PDFName.of('XObject'))
  assert.deepEqual(xobjects.keys().map(k => k.decodeText()), ['Box'])
  const box = xobjects.lookup(PDFName.of('Box'))
  assert.deepEqual(box.dict.lookup(PDFName.of('Resources')).keys().map(k => k.decodeText()), ['Font'])
  assert.equal(doc.catalog.get(PDFName.of('Names')), undefined)
})

test('pages whose content cannot be checked are turned into pictures too', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([300, 300])
  const odd = doc.addPage([300, 300])
  odd.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(new Uint8Array([1, 2, 3]), { Filter: 'JBIG2Decode' })))
  const asked = []
  const result = await buildRedactedPdf(await doc.save(), { pages: [], rasterize: async i => { asked.push(i); return fakeShot() } })
  assert.deepEqual(result.forced, [1])
  assert.deepEqual(asked, [1])
})

test('nothing to redact copies the pages; a stop is honoured', async () => {
  const original = await secretPdf()
  const result = await buildRedactedPdf(original, { pages: [], rasterize: fakeShot })
  assert.deepEqual(await pageTexts(result.bytes), ['Public intro', 'TOP-SECRET-TOKEN here', 'Public outro In a form'])
  const ac = new AbortController()
  ac.abort()
  await assert.rejects(buildRedactedPdf(original, { pages: [0], rasterize: fakeShot, signal: ac.signal }), { name: 'AbortError' })
})

test('the check after redacting runs every search again, with its own options', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const original = await secretPdf()
  const result = await buildRedactedPdf(original, { pages: [1], rasterize: fakeShot })
  const doc = await pdfjs.getDocument({ data: result.bytes.slice(), verbosity: 0 }).promise
  assert.deepEqual(await pagesStillContaining(doc, [{ terms: ['TOP-SECRET'] }], [1, 2, 3]), [])
  assert.deepEqual(await pagesStillContaining(doc, [{ terms: ['public OUTRO'] }], [1, 2, 3]), [3])
  assert.deepEqual(await pagesStillContaining(doc, [{ terms: ['PUBLIC'], matchCase: true }], [1, 2, 3]), [], 'match case is kept')
  assert.deepEqual(await pagesStillContaining(doc, [{ terms: ['Publ'], wholeWord: true }], [1, 2, 3]), [], 'whole words are kept')
  assert.deepEqual(await pagesStillContaining(doc, [{ terms: [''] }, { terms: [] }], [1, 2, 3]), [])
  assert.deepEqual(await pagesStillContaining(doc, [], [1, 2, 3]), [])
  await doc.destroy()
  // Kinds of data are checked too.
  const withMail = await PDFDocument.create()
  const font = await withMail.embedFont(StandardFonts.Helvetica)
  withMail.addPage([300, 200]).drawText('Write to ann@example.com today', { x: 10, y: 100, size: 12, font })
  const mailDoc = await pdfjs.getDocument({ data: await withMail.save(), verbosity: 0 }).promise
  assert.deepEqual(await pagesStillContaining(mailDoc, [{ terms: [], emails: true }], [1]), [1])
  assert.deepEqual(await pagesStillContaining(mailDoc, [{ terms: [], phones: true }], [1]), [])
  await mailDoc.destroy()
})

test('a phrase is found when the PDF breaks it over lines, doubles its spaces or stores none', () => {
  const pick = (text, options) => findRanges(text, options).map(r => text.slice(r.start, r.end))
  assert.deepEqual(pick('Signed by John\nSmith on Monday', { terms: ['John Smith'] }), ['John\nSmith'])
  assert.deepEqual(pick('Signed by John  Smith and JohnSmith', { terms: ['john smith'] }), ['John  Smith', 'JohnSmith'])
  assert.deepEqual(pick('Johnny Smithers', { terms: ['John Smith'], wholeWord: true }), [])
  assert.deepEqual(pick('a.b c axb c', { terms: ['a.b  c'] }), ['a.b c'], 'still literal, not a pattern')
  // Boxes for a phrase over two lines cover the part on each line, not the line break.
  const items = [{ str: 'Signed by John', transform: [10, 0, 0, 10, 50, 700], width: 70, hasEOL: true }, { str: 'Smith on Monday', transform: [10, 0, 0, 10, 50, 686], width: 75, hasEOL: false }]
  const index = indexText(items)
  const geometries = items.map(item => itemGeometry(item, [1, 0, 0, -1, 0, 800]))
  const [range] = findRanges(index.text, { terms: ['John Smith'] })
  const boxes = rangeBoxes(range, index, items, geometries, { margin: 0 })
  assert.equal(boxes.length, 2)
  assert.deepEqual(boxes.map(b => Math.round(b.x)), [50 + Math.round((10 / 14) * 70), 50])
  assert.deepEqual(boxes.map(b => Math.round(b.width)), [Math.round((4 / 14) * 70), Math.round((5 / 15) * 75)])
})

test('streams drawn by kept pages keep only the keys needed to draw them (no metadata, associated files or alternates)', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([300, 300])
  page.drawText('Kept page', { x: 20, y: 250, size: 14, font })
  const xmp = doc.context.register(doc.context.stream('IMAGE-XMP-SECRET', { Type: 'Metadata', Subtype: 'XML' }))
  const attached = doc.context.register(doc.context.stream('ASSOCIATED-FILE-SECRET', { Type: 'EmbeddedFile' }))
  const fileSpec = doc.context.obj({ Type: 'Filespec', F: PDFString.of('data.csv'), EF: { F: attached } })
  const mask = doc.context.register(doc.context.stream(new Uint8Array(4), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Metadata: xmp }))
  const image = doc.context.register(doc.context.stream(new Uint8Array(4), {
    Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, ColorSpace: 'DeviceGray', BitsPerComponent: 8, SMask: mask, Metadata: xmp, AF: [fileSpec],
    Alternates: [{ Image: doc.context.register(doc.context.stream('ALTERNATE-IMAGE-SECRET', { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })) }],
  }))
  const form = doc.context.register(doc.context.stream('q 10 0 0 10 0 0 cm /Pic Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 300], Resources: { XObject: { Pic: image } }, AF: [fileSpec], LastModified: PDFString.of('D:2020') }))
  page.node.Resources().set(PDFName.of('XObject'), doc.context.obj({ Pic: image, Box: form }))
  page.node.addContentStream(doc.context.register(doc.context.stream('q 20 0 0 20 100 100 cm /Pic Do Q /Box Do', { Hidden: doc.context.register(doc.context.stream('CONTENT-KEY-SECRET', {})) })))
  const before = await everythingIn(await doc.save())
  for (const s of ['IMAGE-XMP-SECRET', 'ASSOCIATED-FILE-SECRET', 'ALTERNATE-IMAGE-SECRET', 'CONTENT-KEY-SECRET']) assert.ok(before.includes(s), s)

  const result = await buildRedactedPdf(await doc.save(), { pages: [], rasterize: fakeShot })
  assert.deepEqual(result.forced, [])
  const after = await everythingIn(result.bytes)
  for (const s of ['IMAGE-XMP-SECRET', 'ASSOCIATED-FILE-SECRET', 'ALTERNATE-IMAGE-SECRET', 'CONTENT-KEY-SECRET', 'LastModified']) assert.ok(!after.includes(s), `${s} is not copied`)
  // What draws the page is still there: the text, the picture with its soft mask, and the form.
  assert.deepEqual(await pageTexts(result.bytes), ['Kept page'])
  const out = await PDFDocument.load(result.bytes)
  const xobjects = out.getPage(0).node.Resources().lookup(PDFName.of('XObject'))
  const pic = xobjects.lookup(PDFName.of('Pic'))
  assert.deepEqual(pic.dict.keys().map(k => k.decodeText()).sort(), ['BitsPerComponent', 'ColorSpace', 'Height', 'Length', 'SMask', 'Subtype', 'Type', 'Width'])
  assert.equal(pic.dict.lookup(PDFName.of('SMask')).dict.get(PDFName.of('Metadata')), undefined)
  assert.ok(xobjects.lookup(PDFName.of('Box')).dict.lookup(PDFName.of('Resources')).lookup(PDFName.of('XObject')).lookup(PDFName.of('Pic')))
})

test('a shared drawing that fails its check makes every page using it a picture (never copied half-trimmed)', async () => {
  const doc = await PDFDocument.create()
  const pages = [0, 1, 2].map(() => doc.addPage([200, 200]))
  const secretImage = doc.context.register(doc.context.stream('ONLY-ON-REDACTED-PAGE', { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
  const unreadable = doc.context.register(doc.context.stream(new Uint8Array([1, 2, 3]), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Filter: 'JBIG2Decode' }))
  // The shared form lists the secret image among its resources but draws only the unreadable form.
  const shared = doc.context.register(doc.context.stream('/Inner Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: { XObject: { Inner: unreadable, S: secretImage } } }))
  for (const page of pages.slice(0, 2)) {
    page.node.Resources().set(PDFName.of('XObject'), doc.context.obj({ X: shared }))
    page.node.addContentStream(doc.context.register(doc.context.stream('/X Do', {})))
  }
  pages[2].node.Resources().set(PDFName.of('XObject'), doc.context.obj({ S: secretImage }))
  pages[2].node.addContentStream(doc.context.register(doc.context.stream('q 10 0 0 10 0 0 cm /S Do Q', {})))
  const result = await buildRedactedPdf(await doc.save(), { pages: [2], rasterize: fakeShot })
  assert.deepEqual(result.forced, [0, 1])
  assert.deepEqual(result.pictures, [0, 1, 2])
  assert.ok(!(await everythingIn(result.bytes)).includes('ONLY-ON-REDACTED-PAGE'))
})

/**
 * Page 1 draws LAYER-TEXT on a layer (marked content) and a form on the same layer; page 2 is to
 * be redacted. `config` is the default layer configuration (/OCProperties /D), or null for none.
 */
async function layeredPdf(config, { membership = false } = {}) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([300, 300])
  page.drawText('Visible words', { x: 20, y: 250, size: 14, font })
  const fontKey = page.node.Resources().lookup(PDFName.of('Font')).keys()[0].decodeText()
  const layer = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Private notes') }))
  const gate = membership ? doc.context.register(doc.context.obj({ Type: 'OCMD', OCGs: [layer], P: 'AllOn' })) : layer
  if (config) doc.catalog.set(PDFName.of('OCProperties'), doc.context.obj({ OCGs: [layer], D: config(layer) }))
  const form = doc.context.register(doc.context.stream(`BT /${fontKey} 20 Tf 20 100 Td (LAYER-FORM) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 300], OC: gate, Resources: { Font: { [fontKey]: font.ref } } }))
  page.node.Resources().set(PDFName.of('Properties'), doc.context.obj({ oc1: gate }))
  page.node.Resources().set(PDFName.of('XObject'), doc.context.obj({ Fm: form }))
  page.node.addContentStream(doc.context.register(doc.context.stream(`/OC /oc1 BDC BT /${fontKey} 20 Tf 20 150 Td (LAYER-TEXT) Tj ET EMC /Fm Do`, {})))
  doc.addPage([300, 300]).drawText('Redact me', { x: 20, y: 250, size: 14, font })
  return doc.save()
}

test('a kept page with a layer hidden by default becomes a picture, so its content stays hidden (and is gone)', async () => {
  for (const config of [layer => ({ OFF: [layer], Order: [layer] }), layer => ({ BaseState: 'OFF', Order: [layer] })]) {
    const asked = []
    const result = await buildRedactedPdf(await layeredPdf(config), { pages: [1], rasterize: async i => { asked.push(i); return fakeShot() } })
    assert.deepEqual(result.forced, [0])
    assert.deepEqual(asked, [0, 1])
    const after = await everythingIn(result.bytes)
    assert.ok(!after.includes('LAYER-TEXT') && !after.includes('LAYER-FORM'))
    assert.ok(!after.includes('Private notes'))
  }
})

test('layers that may be hidden in some way also make a picture: automatic states and membership rules', async () => {
  const automatic = layer => ({ Order: [layer], AS: [{ Event: 'Print', OCGs: [layer], Category: ['Print'] }] })
  for (const bytes of [await layeredPdf(automatic), await layeredPdf(layer => ({ Order: [layer] }), { membership: true })]) {
    const result = await buildRedactedPdf(bytes, { pages: [1], rasterize: fakeShot })
    assert.deepEqual(result.forced, [0])
  }
})

test('a kept page whose layers are shown when the file opens stays text, and looks the same', async () => {
  const shown = [layer => ({ Order: [layer] }), layer => ({ BaseState: 'OFF', ON: [layer], Order: [layer] }), null]
  for (const config of shown) {
    const original = await layeredPdf(config)
    const result = await buildRedactedPdf(original, { pages: [1], rasterize: fakeShot })
    assert.deepEqual(result.forced, [], JSON.stringify(config?.toString()))
    assert.deepEqual(result.pictures, [1])
    const [text] = await pageTexts(result.bytes)
    assert.ok(text.includes('LAYER-TEXT') && text.includes('LAYER-FORM'), text)
    if (!napi) continue
    // Drawn with real pdf.js: the same pixels before and after.
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const dark = async bytes => {
      const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise
      const page = await doc.getPage(1)
      const viewport = page.getViewport({ scale: 1 })
      const canvas = napi.createCanvas(viewport.width, viewport.height)
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#ffffff' }).promise
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let n = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] < 128) n++
      await doc.destroy()
      return n
    }
    const before = await dark(original)
    assert.ok(before > 500, 'the layer is drawn in the original')
    assert.equal(await dark(result.bytes), before)
  }
})

test('a page drawing an unknown kind of XObject is turned into a picture', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const ps = doc.context.register(doc.context.stream('%!PS secret', { Type: 'XObject', Subtype: 'PS' }))
  page.node.Resources().set(PDFName.of('XObject'), doc.context.obj({ P: ps }))
  page.node.addContentStream(doc.context.register(doc.context.stream('/P Do', {})))
  const asked = []
  const result = await buildRedactedPdf(await doc.save(), { pages: [], rasterize: async i => { asked.push(i); return fakeShot() } })
  assert.deepEqual(result.forced, [0])
  assert.deepEqual(asked, [0])
  assert.ok(!(await everythingIn(result.bytes)).includes('%!PS secret'))
})

test('page boxes and rotation of copied pages are kept', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 500])
  page.setCropBox(10, 10, 300, 400)
  page.node.set(PDFName.of('Rotate'), doc.context.obj(90))
  doc.addPage([300, 300])
  const result = await buildRedactedPdf(await doc.save(), { pages: [1], rasterize: fakeShot })
  const out = await PDFDocument.load(result.bytes)
  const first = out.getPage(0)
  assert.deepEqual(first.getCropBox(), { x: 10, y: 10, width: 300, height: 400 })
  assert.equal(first.getRotation().angle, 90)
  assert.ok(out.getPage(1).node.lookup(PDFName.of('Resources')).lookup(PDFName.of('XObject')))
})

// (The end-to-end tests below use @napi-rs/canvas, detected at the top of this file.)

test('end to end: found text is painted over in the picture and gone from the PDF', { skip: !napi && 'needs @napi-rs/canvas' }, async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const original = await secretPdf()
  const source = await pdfjs.getDocument({ data: original.slice(), verbosity: 0 }).promise
  const page = await source.getPage(2)
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const index = indexText(content.items)
  const geometries = content.items.map(item => itemGeometry(item, viewport.transform, content.styles[item.fontName]))
  const ranges = findRanges(index.text, { terms: ['TOP-SECRET-TOKEN'] })
  assert.equal(ranges.length, 1)
  const boxes = rangeBoxes(ranges[0], index, content.items, geometries)
  assert.equal(boxes.length, 1)

  const scale = 2
  const { canvas, width, height } = await paintRedactions(page, boxes, { scale, createCanvas: (w, h) => napi.createCanvas(w, h) })
  assert.equal(Math.round(width), 300)
  assert.equal(Math.round(height), 300)
  const ctx = canvas.getContext('2d')
  const box = boxes[0]
  const inside = ctx.getImageData(Math.ceil(box.x * scale) + 1, Math.ceil(box.y * scale) + 1, Math.floor(box.width * scale) - 2, Math.floor(box.height * scale) - 2).data
  for (let i = 0; i < inside.length; i += 4) assert.ok(inside[i] === 0 && inside[i + 1] === 0 && inside[i + 2] === 0, 'every pixel under the box is black')
  // " here" after the box is still drawn (dark pixels to the right of the box).
  const after = ctx.getImageData(Math.ceil((box.x + box.width) * scale) + 2, Math.round(box.y * scale), 60, Math.round(box.height * scale)).data
  let dark = 0
  for (let i = 0; i < after.length; i += 4) if (after[i] < 128) dark++
  assert.ok(dark > 20, 'the rest of the line is kept')

  const png = canvas.toBuffer('image/png')
  const result = await buildRedactedPdf(original, { pages: [1], rasterize: async () => ({ bytes: new Uint8Array(png), type: 'png', width, height }) })
  assert.deepEqual(await pageTexts(result.bytes), ['Public intro', '', 'Public outro In a form'])
  assert.ok(!(await everythingIn(result.bytes)).includes('TOP-SECRET-TOKEN'))
  await source.destroy()
})

test('end to end on a page stored turned (/Rotate 90): only the found words are covered', { skip: !napi && 'needs @napi-rs/canvas' }, async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([300, 200])
  page.drawText('ROTATED-SECRET and the rest stays', { x: 20, y: 100, size: 12, font })
  page.node.set(PDFName.of('Rotate'), doc.context.obj(90))
  const bytes = await doc.save()
  const source = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const p = await source.getPage(1)
  const viewport = p.getViewport({ scale: 1 })
  assert.deepEqual([Math.round(viewport.width), Math.round(viewport.height)], [200, 300])
  const content = await p.getTextContent()
  const index = indexText(content.items)
  const geometries = content.items.map(item => itemGeometry(item, viewport.transform, content.styles[item.fontName]))
  const [range] = findRanges(index.text, { terms: ['ROTATED-SECRET'] })
  const boxes = rangeBoxes(range, index, content.items, geometries)
  assert.equal(boxes.length, 1)
  const item = content.items.find(i => i.str.includes('ROTATED'))
  // The box covers the found words, not the whole line (the line is item.width long).
  assert.ok(boxes[0].height < item.width * 0.7, JSON.stringify(boxes[0]))
  const scale = 2
  const { canvas } = await paintRedactions(p, boxes, { scale, createCanvas: (w, h) => napi.createCanvas(w, h) })
  const ctx = canvas.getContext('2d')
  const b = boxes[0]
  const inside = ctx.getImageData(Math.ceil(b.x * scale) + 1, Math.ceil(b.y * scale) + 1, Math.floor(b.width * scale) - 2, Math.floor(b.height * scale) - 2).data
  for (let i = 0; i < inside.length; i += 4) assert.ok(inside[i] === 0 && inside[i + 1] === 0 && inside[i + 2] === 0)
  // Text outside the box (the rest of the line, further down the turned page) is still drawn.
  const below = ctx.getImageData(Math.round(b.x * scale), Math.ceil((b.y + b.height) * scale) + 4, Math.round(b.width * scale), 60).data
  let dark = 0
  for (let i = 0; i < below.length; i += 4) if (below[i] < 128) dark++
  assert.ok(dark > 20, 'the rest of the line is kept')
  await source.destroy()
})

// ── Text that part boxes cannot follow, text the page does not show, annotations, fonts, photos ──

const pdfjsModule = () => import('pdfjs-dist/legacy/build/pdf.mjs')
const openDoc = async bytes => (await pdfjsModule()).getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise

/** True when every point lies inside one of the boxes. */
const coversAll = (boxes, points) => points.every(([x, y]) => boxes.some(b => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height))
/** Points every half point along a span of a line (left to right), or down a column (top to bottom). */
const along = (from, to, fixed, vertical = false) => {
  const out = []
  for (let v = from + 0.25; v < to; v += 0.5) out.push(vertical ? [fixed, v] : [v, fixed])
  return out
}
/** Where `part` is drawn in a line of cidFontPdf() text drawn from `x0`: [left, right]. */
const drawnSpan = (line, part, x0) => {
  const at = line.indexOf(part)
  const left = x0 + [...line.slice(0, at)].reduce((s, ch) => s + cidAdvance(ch), 0)
  return [left, left + [...part].reduce((s, ch) => s + cidAdvance(ch), 0)]
}
/** Pixels of the given colour in a canvas (each channel within 60 of it). */
const pixelsOf = (canvas, [r, g, b]) => {
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
  let n = 0
  for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - r) < 60 && Math.abs(data[i + 1] - g) < 60 && Math.abs(data[i + 2] - b) < 60) n++
  return n
}

const NAME_HE = '\u05D3\u05D5\u05D3 \u05DB\u05D4\u05DF' // "David Cohen" in Hebrew, in reading order
const HELLO_HE = '\u05E9\u05DC\u05D5\u05DD'
const COHEN_HE = '\u05DB\u05D4\u05DF'
const drawnOrder = s => [...s].reverse().join('') // how PDF producers store Hebrew: in drawing order
const RED = [1, 0, 0]
const RTL_LINES = [
  // The name starts the sentence, so it is drawn at the right end of the line.
  { text: drawnOrder(`${NAME_HE} ${HELLO_HE} ${HELLO_HE}`), x: 40, y: 150, color: RED },
  // Hebrew words inside a left-to-right line: pdf.js turns them around in its text.
  { text: `Paid to ${drawnOrder(NAME_HE)} on Monday`, x: 20, y: 80, color: RED },
]

test('right-to-left text is covered wherever the found words are drawn in the line', async () => {
  const doc = await openDoc(await cidFontPdf([RTL_LINES]))
  const page = await doc.getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const index = indexText(content.items)
  const geometries = content.items.map(item => itemGeometry(item, viewport.transform, content.styles[item.fontName]))
  const boxesFor = term => findRanges(index.text, { terms: [term] }).flatMap(r => rangeBoxes(r, index, content.items, geometries))
  assert.equal(content.items.find(i => i.str.startsWith(NAME_HE.slice(0, 3)))?.dir, 'rtl')
  // The whole name, drawn at the right end of the first line (its box used to land at the left end).
  const [l1, r1] = drawnSpan(RTL_LINES[0].text, drawnOrder(NAME_HE), 40)
  assert.ok(coversAll(boxesFor(NAME_HE), along(l1, r1, 200 - 150 - 5)), 'the name on line 1 is covered')
  // One Hebrew word in the left-to-right line (its box used to land on the other word).
  const [l2, r2] = drawnSpan(RTL_LINES[1].text, drawnOrder(COHEN_HE), 20)
  assert.ok(coversAll(boxesFor(COHEN_HE), along(l2, r2, 200 - 80 - 5)), 'the word on line 2 is covered')
  await doc.destroy()
})

const VERTICAL_TEXT = 'PAYEE ROBERTSMITH PAID'

test('vertical text (tategaki) is covered down the whole run, spaces included', async () => {
  const doc = await openDoc(await cidFontPdf([[{ text: VERTICAL_TEXT, x: 100, y: 400, color: RED }]], { vertical: true, page: [200, 420] }))
  const page = await doc.getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  assert.equal(content.styles[content.items[0].fontName].vertical, true)
  const index = indexText(content.items)
  const geometries = content.items.map(item => itemGeometry(item, viewport.transform, content.styles[item.fontName]))
  const [range] = findRanges(index.text, { terms: ['ROBERTSMITH'] })
  const boxes = rangeBoxes(range, index, content.items, geometries)
  // Each character (spaces too, as drawn) takes one em down from y = 20 on the page as shown.
  const top = 20 + VERTICAL_TEXT.indexOf('ROBERTSMITH') * 18
  assert.ok(coversAll(boxes, along(top, top + 11 * 18, 100, true)), JSON.stringify(boxes))
  assert.ok(coversAll(boxes, along(top, top + 11 * 18, 92, true)) && coversAll(boxes, along(top, top + 11 * 18, 108, true)), 'across the column')
  await doc.destroy()
})

test('end to end: right-to-left and vertical matches leave no ink outside the boxes', { skip: !napi && 'needs @napi-rs/canvas' }, async () => {
  for (const [lines, options, term] of [[RTL_LINES, {}, NAME_HE], [[{ text: VERTICAL_TEXT, x: 100, y: 400, color: RED }], { vertical: true, page: [200, 420] }, 'ROBERTSMITH']]) {
    const doc = await openDoc(await cidFontPdf([lines], options))
    const page = await doc.getPage(1)
    const { boxes, matches } = await findOnPage(page, { terms: [term] })
    assert.ok(matches >= 1)
    const before = await paintRedactions(page, [], { scale: 2, createCanvas: (w, h) => napi.createCanvas(w, h) })
    assert.ok(pixelsOf(before.canvas, [255, 0, 0]) > 200, 'the fixture draws red text')
    const after = await paintRedactions(page, boxes, { scale: 2, createCanvas: (w, h) => napi.createCanvas(w, h) })
    // Every line holding a match is one item here, and all of it is painted over.
    assert.equal(pixelsOf(after.canvas, [255, 0, 0]), 0)
    await doc.destroy()
  }
})

test('text a crop (or a small media box) hides is found, its page becomes a picture, and the check reads it too', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([300, 300]).drawText('Signed by John Smith here', { x: 20, y: 250, size: 12, font })
  const cropped = doc.addPage([300, 300])
  cropped.drawText('Page two body text', { x: 20, y: 150, size: 12, font })
  cropped.drawText('Prepared for John Smith, case 4471', { x: 20, y: 280, size: 12, font })
  cropped.setCropBox(0, 0, 300, 260)
  const small = doc.addPage([300, 300])
  small.drawText('Page three', { x: 20, y: 150, size: 12, font })
  small.drawText('Off the page: John Smith', { x: 20, y: 420, size: 12, font })
  const bytes = await doc.save()
  const search = { terms: ['John Smith'] }
  const source = await openDoc(bytes)
  const wide = await openDoc(await widenPages(bytes))
  // pdf.js on its own does not see the hidden text (what the search and the check used to rely on).
  assert.deepEqual(await pagesStillContaining(source, [search], [2, 3]), [])
  const found = []
  for (let n = 1; n <= 3; n++) found.push(await findOnPage(await source.getPage(n), search, { widePage: await wide.getPage(n) }))
  assert.deepEqual(found.map(f => [f.matches, f.boxes.length, f.hidden]), [[1, 1, 0], [1, 0, 1], [1, 0, 1]])
  // Pages with hidden matches are rebuilt as pictures of what they show: the name is gone.
  const pages = found.map((f, i) => (f.boxes.length || f.hidden ? i : -1)).filter(i => i >= 0)
  const built = await buildRedactedPdf(bytes, { pages, rasterize: fakeShot })
  assert.ok(!(await everythingIn(built.bytes)).includes('John Smith'))
  // The check after redacting reads a widened copy, so a page kept as text with hidden text is caught.
  const keptHidden = await buildRedactedPdf(bytes, { pages: [0], rasterize: fakeShot })
  const check = await openDoc(keptHidden.bytes)
  const wideCheck = await openDoc(await widenPages(keptHidden.bytes))
  assert.deepEqual((await checkRedactedFile(check, { numPages: 3, pictures: keptHidden.pictures, searches: [search] })).remaining, [])
  assert.deepEqual((await checkRedactedFile(check, { wide: wideCheck, numPages: 3, pictures: keptHidden.pictures, searches: [search] })).remaining, [2, 3])
  await assert.rejects(checkRedactedFile(check, { wide: wideCheck, numPages: 4, pictures: [0], searches: [] }), /different number of pages/)
  for (const d of [source, wide, check, wideCheck]) await d.destroy()
})

test('comments, stamps and form fields are not drawn into picture pages (the search cannot read their text)', { skip: !napi && 'needs @napi-rs/canvas' }, async () => {
  const doc = await PDFDocument.create()
  const helvetica = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 300])
  page.drawText('Declaration made by John Smith', { x: 30, y: 260, size: 12, font: helvetica })
  const c = doc.context
  const resources = c.obj({ Font: { Helv: helvetica.ref } })
  const red = () => c.register(c.stream('/Tx BMC q BT 1 0 0 rg /Helv 14 Tf 4 6 Td (John Smith) Tj ET Q EMC', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 24], Resources: resources }))
  const field = c.register(c.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('applicant'), V: PDFString.of('John Smith'), Rect: [30, 180, 230, 204], F: 4, P: page.ref, AP: { N: red() } }))
  const comment = c.register(c.obj({ Type: 'Annot', Subtype: 'FreeText', Contents: PDFString.of('John Smith'), DA: PDFString.of('/Helv 14 Tf 1 0 0 rg'), Rect: [30, 120, 230, 144], F: 4, P: page.ref, AP: { N: red() } }))
  const stamp = c.register(c.obj({ Type: 'Annot', Subtype: 'Stamp', Name: 'Approved', Rect: [30, 60, 230, 84], F: 4, P: page.ref, AP: { N: red() } }))
  page.node.set(PDFName.of('Annots'), c.obj([field, comment, stamp]))
  doc.catalog.set(PDFName.of('AcroForm'), c.obj({ Fields: [field], DA: PDFString.of('/Helv 0 Tf 0 g'), DR: resources }))
  const source = await openDoc(await doc.save())
  const shown = await source.getPage(1)
  const found = await findOnPage(shown, { terms: ['John Smith'] })
  assert.equal(found.matches, 1, 'only the page text is searched')
  // The fixture: drawn the usual way, the annotations show the name in red.
  const viewport = shown.getViewport({ scale: 2 })
  const usual = napi.createCanvas(viewport.width, viewport.height)
  await shown.render({ canvasContext: usual.getContext('2d'), viewport, background: '#ffffff' }).promise
  assert.ok(pixelsOf(usual, [255, 0, 0]) > 500)
  // The picture of the redacted page holds none of it.
  const { canvas } = await paintRedactions(shown, found.boxes, { scale: 2, createCanvas: (w, h) => napi.createCanvas(w, h) })
  assert.equal(pixelsOf(canvas, [255, 0, 0]), 0)
  await source.destroy()
})

test('fonts shared with pages kept as text: characters only under the boxes are reported, with the pages that use them', async () => {
  // One embedded font for all pages, as office programs make them. 山田太 appear only in the name.
  const bytes = await cidFontPdf([[{ text: '報告山田太郎', x: 20, y: 150 }], [{ text: '報告郎', x: 20, y: 150 }], [{ text: '目次', x: 20, y: 150 }]])
  const doc = await openDoc(bytes)
  const name = await findOnPage(await doc.getPage(1), { terms: ['山田太郎'] })
  assert.equal(name.matches, 1)
  const leak = await fontLeaks(doc, { boxes: new Map([[1, name.boxes]]), pictures: [1] })
  assert.deepEqual(leak, { characters: 3, pages: [2, 3] })
  // The leak is real: the kept pages' font still maps those characters.
  const kept = await buildRedactedPdf(bytes, { pages: [0], rasterize: fakeShot })
  assert.ok((await everythingIn(kept.bytes)).includes('<5c71>'), 'the character map still lists 山')
  // Rebuilding the pages that use the font as pictures removes it.
  const all = await buildRedactedPdf(bytes, { pages: [0, ...leak.pages.map(n => n - 1)], rasterize: fakeShot })
  assert.ok(!(await everythingIn(all.bytes)).includes('<5c71>'))
  // Covering characters that kept pages show anyway reports nothing.
  const word = await findOnPage(await doc.getPage(1), { terms: ['報告'] })
  assert.deepEqual(await fontLeaks(doc, { boxes: new Map([[1, word.boxes]]), pictures: [1] }), { characters: 0, pages: [] })
  // A page that becomes a picture without boxes shows all its characters.
  assert.deepEqual(await fontLeaks(doc, { pictures: [1] }), { characters: 0, pages: [] })
  await doc.destroy()
})

const jpegBytesOf = (...parts) => Uint8Array.from(parts.flatMap(p => (typeof p === 'string' ? Array.from(p, ch => ch.charCodeAt(0)) : Array.from(p))))
const jpegSegment = (marker, body) => jpegBytesOf([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255], body)
const CAMERA_JPEG = jpegBytesOf(
  [0xff, 0xd8],
  jpegSegment(0xe0, jpegBytesOf('JFIF\u0000', [1, 1, 0, 0, 1, 0, 1, 0, 0])),
  jpegSegment(0xe1, jpegBytesOf('Exif\u0000\u0000', 'GPSLatitude 48.8583 CAMERA-SERIAL-77')),
  jpegSegment(0xdb, jpegBytesOf([0], new Array(64).fill(1))),
  jpegSegment(0xc0, jpegBytesOf([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
  jpegSegment(0xda, jpegBytesOf([1, 1, 0, 0, 0x3f, 0])),
  [0x00, 0xff, 0xd9],
  'ftypmp42 MOTION-PHOTO-VIDEO',
)

test('photos on pages kept as text lose their camera details; a photo in the drawing instructions makes a picture', async () => {
  const { deflateSync } = await import('node:zlib')
  for (const stored of ['DCTDecode', ['FlateDecode', 'DCTDecode']]) {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const photoPage = doc.addPage([200, 200])
    const data = Array.isArray(stored) ? new Uint8Array(deflateSync(CAMERA_JPEG)) : CAMERA_JPEG
    const image = doc.context.register(doc.context.stream(data, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: stored }))
    photoPage.node.Resources().set(PDFName.of('XObject'), doc.context.obj({ Ph: image }))
    photoPage.node.addContentStream(doc.context.register(doc.context.stream('q 100 0 0 100 50 50 cm /Ph Do Q', {})))
    doc.addPage([200, 200]).drawText('Redact this page', { x: 20, y: 100, size: 12, font })
    const original = await doc.save()
    assert.ok((await everythingIn(original)).includes('CAMERA-SERIAL-77') || Array.isArray(stored))
    const built = await buildRedactedPdf(original, { pages: [1], rasterize: fakeShot })
    assert.deepEqual(built.pictures, [1], 'the photo page stays a page of its own, not a picture')
    assert.equal(built.photos, 1)
    const after = await everythingIn(built.bytes)
    for (const s of ['GPSLatitude', 'CAMERA-SERIAL-77', 'MOTION-PHOTO-VIDEO', 'ftypmp42']) assert.ok(!after.includes(s), `${s} is gone`)
    const out = await PDFDocument.load(built.bytes)
    const ph = out.getPage(0).node.Resources().lookup(PDFName.of('XObject')).lookup(PDFName.of('Ph'))
    assert.equal(ph.dict.get(PDFName.of('Filter')).toString(), '/DCTDecode')
    assert.deepEqual([...ph.contents.subarray(-2)], [0xff, 0xd9])
  }
  // A JPEG drawn inline (inside the content stream) cannot be cleaned there: the page becomes a picture.
  const doc = await PDFDocument.create()
  doc.addPage([200, 200]).node.addContentStream(doc.context.register(doc.context.stream(`q 10 0 0 10 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /DCT /L ${CAMERA_JPEG.length} ID ${String.fromCharCode(...CAMERA_JPEG)} EI Q`, {})))
  doc.addPage([200, 200])
  const asked = []
  const result = await buildRedactedPdf(await doc.save(), { pages: [1], rasterize: async i => { asked.push(i); return fakeShot() } })
  assert.deepEqual(result.forced, [0])
  assert.ok(!(await everythingIn(result.bytes)).includes('CAMERA-SERIAL-77'))
})

test('picture pages where a match is no longer under a box are reported before saving', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([300, 300])
  page.drawText('Signed by John Smith', { x: 20, y: 250, size: 12, font })
  page.drawText('Witness: John Smith', { x: 20, y: 200, size: 12, font })
  doc.addPage([300, 300]).drawText('Nothing here', { x: 20, y: 250, size: 12, font })
  const source = await openDoc(await doc.save())
  const search = { terms: ['John Smith'] }
  const { boxes } = await findOnPage(await source.getPage(1), search)
  assert.equal(boxes.length, 2)
  const check = list => pagesWithUncoveredMatches(source, { boxes: new Map([[1, list]]), pictures: [1], searches: [search] })
  assert.deepEqual(await check(boxes), [])
  // One box removed (or a hand-drawn one that misses part of the name): page 1 still shows the name.
  assert.deepEqual(await check(boxes.slice(1)), [1])
  assert.deepEqual(await check([{ ...boxes[0], width: boxes[0].width / 2 }, boxes[1]]), [1])
  // One big hand-drawn box over both lines is enough.
  assert.deepEqual(await check([{ x: 0, y: 0, width: 300, height: 120 }]), [])
  assert.deepEqual(await pagesWithUncoveredMatches(source, { boxes: new Map(), pictures: [1], searches: [] }), [])
  // A page that becomes a picture without any box (a remedy for shared fonts, or a page that could not
  // be copied) shows its matches in the picture: reported. A picture page without matches is not.
  assert.deepEqual(await pagesWithUncoveredMatches(source, { boxes: new Map(), pictures: [1, 2], searches: [search] }), [1])
  await source.destroy()
})

test('end to end, as the tool runs it: search (hidden text too), build with painted pictures, then every check', { skip: !napi && 'needs @napi-rs/canvas' }, async () => {
  // Page 1: the name in right-to-left text; page 2: the name in a header a crop hides;
  // page 3: kept as text, sharing the font, with characters of its own.
  const pages = [
    [{ text: drawnOrder(`${NAME_HE} ${HELLO_HE}`), x: 40, y: 150, color: RED }],
    [{ text: 'Body', x: 20, y: 100 }, { text: drawnOrder(NAME_HE), x: 20, y: 190 }],
    [{ text: 'Index', x: 20, y: 100 }],
  ]
  const base = await PDFDocument.load(await cidFontPdf(pages))
  base.getPage(1).setCropBox(0, 0, 400, 170)
  const bytes = await base.save()
  const doc = await openDoc(bytes)
  const wide = await openDoc(await widenPages(bytes))
  const search = { terms: [NAME_HE] }
  const boxes = new Map()
  const hidden = []
  for (let n = 1; n <= doc.numPages; n++) {
    const found = await findOnPage(await doc.getPage(n), search, { widePage: await wide.getPage(n) })
    if (found.boxes.length) boxes.set(n, found.boxes)
    if (found.hidden) hidden.push(n)
  }
  assert.deepEqual([[...boxes.keys()], hidden], [[1], [2]])
  const pictured = [...new Set([...boxes.keys(), ...hidden])]
  const createCanvas = (w, h) => napi.createCanvas(w, h)
  const rasterize = async index => {
    const page = await doc.getPage(index + 1)
    const painted = await paintRedactions(page, boxes.get(index + 1) || [], { scale: 2, createCanvas })
    assert.equal(pixelsOf(painted.canvas, [255, 0, 0]), 0, `no red name left on page ${index + 1}`)
    return { bytes: new Uint8Array(painted.canvas.toBuffer('image/png')), type: 'png', width: painted.width, height: painted.height }
  }
  const built = await buildRedactedPdf(bytes, { pages: pictured.map(n => n - 1), rasterize })
  assert.deepEqual(built.pictures, [0, 1])
  const check = await openDoc(built.bytes)
  const wideCheck = await openDoc(await widenPages(built.bytes))
  const { remaining } = await checkRedactedFile(check, { wide: wideCheck, numPages: 3, pictures: built.pictures, searches: [search] })
  assert.deepEqual(remaining, [])
  assert.deepEqual(await pagesWithUncoveredMatches(doc, { boxes, pictures: [...boxes.keys()], searches: [search] }), [])
  // Page 3 shares the font: the name's letters appear only in the removed text, so they are reported.
  const leak = await fontLeaks(doc, { textDoc: wide, boxes, pictures: built.pictures.map(i => i + 1) })
  assert.ok(leak.characters >= 5 && leak.pages.length === 1 && leak.pages[0] === 3, JSON.stringify(leak))
  assert.deepEqual(await pageTexts(built.bytes), ['', '', 'Index'])
  for (const d of [doc, wide, check, wideCheck]) await d.destroy()
})
