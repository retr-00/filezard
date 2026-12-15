import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFNumber, PDFString, PDFNull, PDFPageLeaf, StandardFonts, degrees } from 'pdf-lib'
import {
  parsePageList, formatPageList, scopePages, toPoints, fromPoints, pageFrame, toPdfPoint, marginsToPdf, uprightPlacement,
  normalizeRotation, stemOf, pdfFileName, loadPdf, assemblePages, finishPdf, guard, PdfToolError, looksLikePdf, relinkPageTree, pdfProblem,
} from './pdf-pages-util.js'
import { makePdf, pageLabels, bytesInclude, allStrings, pageSizes, danglingRefs, brokenParentPdf } from './pdf-pages-fixtures.js'

test('page lists: numbers, ranges, words and typed order', () => {
  assert.deepEqual(parsePageList('1-3, 7, 10-', 12), { groups: [[0, 1, 2], [6], [9, 10, 11]], pages: [0, 1, 2, 6, 9, 10, 11] })
  assert.deepEqual(parsePageList('5-3', 6).pages, [4, 3, 2], 'a backwards range counts down')
  assert.deepEqual(parsePageList('-2', 6).pages, [0, 1], 'an open start begins at page 1')
  assert.deepEqual(parsePageList('last, first', 6).pages, [5, 0])
  assert.deepEqual(parsePageList('end', 6).pages, [5])
  assert.deepEqual(parsePageList('2-last', 4).pages, [1, 2, 3])
  assert.deepEqual(parsePageList('odd', 5).pages, [0, 2, 4])
  assert.deepEqual(parsePageList('even', 5).pages, [1, 3])
  assert.deepEqual(parsePageList('all', 3).pages, [0, 1, 2])
  assert.deepEqual(parsePageList('1 3 5', 6).pages, [0, 2, 4], 'spaces separate pages')
  assert.deepEqual(parsePageList(' 1 - 3 ', 6).pages, [0, 1, 2], 'spaces around a dash are allowed')
  assert.deepEqual(parsePageList('2–4; 6', 6).pages, [1, 2, 3, 5], 'en dash and semicolon')
  assert.deepEqual(parsePageList('2..4', 6).pages, [1, 2, 3])
  assert.deepEqual(parsePageList('3, 3', 6).pages, [2, 2], 'repeats are kept in the typed order')
  assert.equal(parsePageList('1-1000', 1000).pages.length, 1000)
})

test('page lists: plain-language errors', () => {
  assert.match(parsePageList('', 5).error, /Enter the pages/)
  assert.match(parsePageList('   ', 5).error, /Enter the pages/)
  assert.match(parsePageList('abc', 5).error, /“abc” is not a page number/)
  assert.match(parsePageList('1-2-3', 5).error, /not a page number or a range/)
  assert.match(parsePageList('-', 5).error, /not a page number/)
  assert.equal(parsePageList('0', 5).error, 'Page numbers start at 1.')
  assert.equal(parsePageList('6', 5).error, 'There is no page 6: this PDF has 5 pages.')
  assert.equal(parsePageList('1-9', 1).error, 'There is no page 9: this PDF has 1 page.')
  assert.equal(parsePageList('even', 1).error, 'This PDF has no even pages.')
  assert.match(parsePageList('1.5', 5).error, /not a page number/)
})

test('formatPageList joins runs of pages', () => {
  assert.equal(formatPageList([0, 1, 2, 4, 7, 8]), '1–3, 5, 8–9')
  assert.equal(formatPageList([3, 1, 1]), '2, 4')
  assert.equal(formatPageList([]), '')
})

test('page scopes', () => {
  assert.deepEqual(scopePages('all', '', 4).pages, [0, 1, 2, 3])
  assert.deepEqual(scopePages('odd', '', 4).pages, [0, 2])
  assert.deepEqual(scopePages('even', '', 4).pages, [1, 3])
  assert.deepEqual(scopePages('skip-first', '', 4).pages, [1, 2, 3])
  assert.deepEqual(scopePages('first', '', 4).pages, [0])
  assert.deepEqual(scopePages('last', '', 4).pages, [3])
  assert.deepEqual(scopePages('custom', '4, 1-2, 2', 4).pages, [0, 1, 3], 'custom lists are sorted and unique')
  assert.match(scopePages('even', '', 1).error, /no even pages/)
  assert.match(scopePages('skip-first', '', 1).error, /only one page/)
  assert.match(scopePages('custom', '9', 4).error, /no page 9/)
})

test('units and names', () => {
  assert.equal(toPoints(25.4, 'mm'), 72)
  assert.equal(toPoints(2, 'in'), 144)
  assert.equal(toPoints(10, 'pt'), 10)
  assert.equal(toPoints('', 'mm'), 0)
  assert.equal(fromPoints(72, 'mm'), 25.4)
  assert.equal(fromPoints(36, 'in'), 0.5)
  assert.deepEqual([0, 90, -90, 180, 270, 360, 450, 89, -1].map(normalizeRotation), [0, 90, 270, 180, 270, 0, 90, 90, 0])
  assert.equal(stemOf('Report 2024.PDF'), 'Report 2024')
  assert.equal(stemOf('a/b:c.pdf'), 'a-b-c')
  assert.equal(stemOf(''), 'document')
  assert.equal(pdfFileName('scan.pdf', 'odd-pages'), 'scan-odd-pages.pdf')
  assert.equal(pdfFileName('scan.pdf'), 'scan.pdf')
})

test('display coordinates match pdf.js for every rotation, with offset boxes', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  for (const rotate of [0, 90, 180, 270]) {
    const bytes = await makePdf([{ width: 300, height: 500, media: [-20, 30, 300, 500], crop: [10, 60, 200, 380], rotate }])
    const page = (await PDFDocument.load(bytes)).getPage(0)
    const frame = pageFrame(page)
    const js = await pdfjs.getDocument({ data: bytes, verbosity: 0 }).promise
    const vp = (await js.getPage(1)).getViewport({ scale: 1 })
    assert.equal(frame.displayWidth, vp.width, `width at ${rotate}`)
    assert.equal(frame.displayHeight, vp.height, `height at ${rotate}`)
    for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [0.25, 0.75]]) {
      // pdf.js measures from the top-left with y down; toPdfPoint from the bottom-left with y up.
      const [px, py] = vp.convertToPdfPoint(fx * vp.width, fy * vp.height)
      const ours = toPdfPoint(frame, fx * frame.displayWidth, (1 - fy) * frame.displayHeight)
      assert.ok(Math.abs(ours.x - px) < 1e-6 && Math.abs(ours.y - py) < 1e-6, `rotation ${rotate} at ${fx},${fy}: ${JSON.stringify(ours)} vs ${px},${py}`)
    }
    await js.destroy()
  }
})

test('display margins land on the matching side of a rotated page', () => {
  const margins = { top: 1, right: 2, bottom: 3, left: 4 }
  for (const rotation of [0, 90, 180, 270]) {
    const frame = { x0: 10, y0: 20, x1: 110, y1: 220, width: 100, height: 200, rotation }
    const turned = rotation % 180 !== 0
    frame.displayWidth = turned ? 200 : 100
    frame.displayHeight = turned ? 100 : 200
    const a = toPdfPoint(frame, margins.left, margins.bottom)
    const b = toPdfPoint(frame, frame.displayWidth - margins.right, frame.displayHeight - margins.top)
    const m = marginsToPdf(margins, rotation)
    assert.deepEqual(
      [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)],
      [frame.x0 + m.left, frame.y0 + m.bottom, frame.x1 - m.right, frame.y1 - m.top],
      `rotation ${rotation}`,
    )
  }
})

test('upright placement puts the turned page exactly in its box', () => {
  const w = 100
  const h = 200
  const s = 0.5
  for (const rotation of [0, 90, 180, 270]) {
    const p = uprightPlacement(rotation, w, h, s, 30, 40)
    const t = (p.rotate.angle * Math.PI) / 180
    const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => [
      p.x + s * (x * Math.cos(t) - y * Math.sin(t)),
      p.y + s * (x * Math.sin(t) + y * Math.cos(t)),
    ])
    const xs = corners.map(c => c[0])
    const ys = corners.map(c => c[1])
    const dw = rotation % 180 ? h : w
    const dh = rotation % 180 ? w : h
    const round = v => Math.round(v * 1e6) / 1e6
    assert.deepEqual([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(round), [30, 40, 30 + dw * s, 40 + dh * s], `rotation ${rotation}`)
  }
})

test('loading reports what is wrong in plain words', async () => {
  await assert.rejects(loadPdf(new TextEncoder().encode('hello world'), 'notes.txt'), { message: '“notes.txt” is not a PDF file.' })
  await assert.rejects(loadPdf(new Uint8Array(0), 'empty.pdf'), PdfToolError)
  assert.equal(looksLikePdf(new TextEncoder().encode('junk\n%PDF-1.7\n')), true)
  // An encrypted file: a normal PDF whose trailer names an /Encrypt dictionary.
  const plain = await (await PDFDocument.create()).save({ useObjectStreams: false })
  const text = Buffer.from(plain).toString('latin1').replace('trailer\n<<', 'trailer\n<<\n/Encrypt 1 0 R')
  await assert.rejects(loadPdf(new Uint8Array(Buffer.from(text, 'latin1')), 'locked.pdf'), /encrypted.*Unlock PDF/)
  const damaged = await guard(() => loadPdf(new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<'), 'broken.pdf'))
  assert.match(damaged.error, /could not be read|has no pages/)
})

test('loading repairs page /Parent links that point at the wrong object', async () => {
  // The pages of this file name the catalog as their parent: pdf-lib alone throws on their size.
  await assert.rejects(async () => (await PDFDocument.load(brokenParentPdf(3))).getPage(0).getMediaBox())
  const doc = await loadPdf(brokenParentPdf(3), 'broken.pdf')
  assert.equal(doc.getPageCount(), 3)
  assert.deepEqual(doc.getPages().map(page => [page.getWidth(), page.getHeight(), page.getRotation().angle]), [[612, 792, 0], [612, 792, 0], [612, 792, 0]])
  assert.deepEqual(pageFrame(doc.getPage(2)), { x0: 0, y0: 0, x1: 612, y1: 792, width: 612, height: 792, rotation: 0, displayWidth: 612, displayHeight: 792 })
  const tree = doc.catalog.get(PDFName.of('Pages'))
  assert.ok(doc.getPages().every(page => page.node.get(PDFName.of('Parent')) === tree))
  // Correct links are left alone.
  assert.equal(relinkPageTree(await PDFDocument.load(await makePdf([{}, {}, {}]))), 0)
  assert.equal(relinkPageTree(doc), 0, 'nothing left to repair')
})

test('pdfProblem words the errors pdf-lib throws for the older PDF tools', async () => {
  // The error pdf-lib throws for a file with a password or restrictions.
  const plain = await (await PDFDocument.create()).save({ useObjectStreams: false })
  const locked = Buffer.from(Buffer.from(plain).toString('latin1').replace('trailer\n<<', 'trailer\n<<\n/Encrypt 1 0 R'), 'latin1')
  const encrypted = await PDFDocument.load(new Uint8Array(locked)).catch(e => e)
  assert.equal(pdfProblem(encrypted, 'a.pdf'), '“a.pdf” is encrypted (it has a password or editing restrictions). Remove them with the Unlock PDF tool first, then try again.')
  const notPdf = await PDFDocument.load(new TextEncoder().encode('hello')).catch(e => e)
  assert.equal(pdfProblem(notPdf, 'notes.pdf'), '“notes.pdf” could not be read. It may be damaged, or not be a PDF.')
  assert.equal(pdfProblem(new TypeError('n.ascend is not a function')), 'This PDF could not be read. It may be damaged, or not be a PDF.')
  assert.equal(pdfProblem(new PdfToolError('Shown as is.'), 'x.pdf'), 'Shown as is.')
})

test('guard turns unexpected errors into a plain message', async () => {
  const original = console.warn
  console.warn = () => {}
  try {
    assert.deepEqual(await guard(() => { throw new PdfToolError('Shown as is.') }), { error: 'Shown as is.' })
    assert.match((await guard(() => { throw new TypeError('x is undefined') })).error, /could not be processed/)
    assert.deepEqual(await guard(() => ({ ok: 1 })), { ok: 1 })
  } finally {
    console.warn = original
  }
})

test('removing a page removes its content, links, bookmarks and form fields from the file', async () => {
  const bytes = await makePdf(
    [{ marker: 'SECRET-1' }, { marker: 'SECRET-2' }, { marker: 'SECRET-3' }, { marker: 'SECRET-4' }],
    {
      outline: [1, 2, 3],
      links: [{ from: 0, to: 2 }, { from: 1, to: 3 }],
      fields: [{ name: 'kept', value: 'visible value', page: 0 }, { name: 'gone', value: 'private value 3', page: 2 }],
    },
  )
  const doc = await loadPdf(bytes, 'in.pdf')
  assemblePages(doc, [doc], [0, 1, 3].map(page => ({ source: 0, page })))
  const out = await finishPdf(doc)
  assert.deepEqual(await pageLabels(out), [['P1'], ['P2'], ['P4']])
  assert.equal(bytesInclude(out, 'SECRET-3'), false, 'the removed page content is gone from the file')
  assert.equal(bytesInclude(out, 'SECRET-4'), true)
  assert.ok(out.length < bytes.length, 'the file got smaller')

  const result = await PDFDocument.load(out)
  const pages = result.getPages()
  // The link to the removed page is gone; the link to page 4 now points at the third page.
  assert.equal(pages[0].node.Annots()?.size() ?? 0, 1, 'only the form widget is left on page 1')
  const link = pages[1].node.Annots().lookup(0, PDFDict)
  assert.equal(link.lookup(PDFName.of('Dest'), PDFArray).get(0), pages[2].ref)
  // Bookmarks: the one for the removed page 3 is gone; the other two are linked up and counted.
  const outlines = result.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  const first = outlines.lookup(PDFName.of('First'), PDFDict)
  const second = first.lookup(PDFName.of('Next'), PDFDict)
  assert.equal(first.lookup(PDFName.of('Dest'), PDFArray).get(0), pages[1].ref)
  assert.equal(second.lookup(PDFName.of('Dest'), PDFArray).get(0), pages[2].ref)
  assert.equal(second.get(PDFName.of('Next')), undefined)
  assert.equal(second.get(PDFName.of('Prev')), outlines.get(PDFName.of('First')))
  assert.equal(outlines.get(PDFName.of('Last')), first.get(PDFName.of('Next')))
  assert.equal(outlines.lookup(PDFName.of('Count'), PDFNumber).asNumber(), 2)
  // The field that lived on the removed page is deleted, value and all.
  assert.deepEqual(result.getForm().getFields().map(f => f.getName()), ['kept'])
  const strings = await allStrings(out)
  assert.ok(strings.includes('visible value'))
  assert.ok(!strings.some(s => s.includes('private value 3')))
  assert.ok(!strings.includes('Go to page 3'), 'the removed bookmark title is not in the file')
  assert.ok(strings.includes('Go to page 4'))
})

/**
 * A tagged (accessible) PDF: page 1 has a paragraph; page 2 has a figure with alt text, a filled
 * form field and a link, each tied into the structure tree; a list spans both pages.
 */
async function taggedPdf() {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [doc.addPage([300, 400]), doc.addPage([300, 400])]
  pages.forEach((page, i) => page.drawText(`P${i + 1}`, { x: 20, y: 360, size: 14, font }))
  const field = doc.getForm().createTextField('secret')
  field.setText('TAGGED FIELD VALUE')
  field.addToPage(pages[1], { x: 20, y: 60, width: 200, height: 24, font })
  const ctx = doc.context
  const widget = ctx.getObjectRef(field.acroField.getWidgets()[0].dict)
  const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 100, 30], A: { S: 'URI', URI: PDFString.of('https://removed.example/page-2') } }))
  pages[1].node.addAnnot(link)
  const rootRef = ctx.nextRef()
  const docElem = ctx.obj({ Type: 'StructElem', S: 'Document', P: rootRef })
  const docRef = ctx.register(docElem)
  const el = dict => ctx.register(ctx.obj({ Type: 'StructElem', P: docRef, ...dict }))
  const para = el({ S: 'P', Pg: pages[0].ref, K: 0, ActualText: PDFString.of('KEPT PARAGRAPH') })
  const figure = el({ S: 'Figure', Pg: pages[1].ref, K: 0, Alt: PDFString.of('ALT TEXT OF REMOVED FIGURE') })
  const formEl = el({ S: 'Form', Pg: pages[1].ref, K: { Type: 'OBJR', Obj: widget } })
  const linkEl = el({ S: 'Link', Pg: pages[1].ref, K: [{ Type: 'OBJR', Obj: link }] })
  const list = el({ S: 'L', K: [{ Type: 'MCR', Pg: pages[0].ref, MCID: 1 }, { Type: 'MCR', Pg: pages[1].ref, MCID: 1 }] })
  docElem.set(PDFName.of('K'), ctx.obj([para, figure, formEl, linkEl, list]))
  pages[0].node.set(PDFName.of('StructParents'), PDFNumber.of(0))
  pages[1].node.set(PDFName.of('StructParents'), PDFNumber.of(1))
  ctx.lookup(widget).set(PDFName.of('StructParent'), PDFNumber.of(2))
  ctx.lookup(link).set(PDFName.of('StructParent'), PDFNumber.of(3))
  const parentTree = ctx.register(ctx.obj({ Nums: [0, ctx.obj([para, list]), 1, ctx.obj([figure, list]), 2, formEl, 3, linkEl] }))
  const idTree = ctx.obj({ Names: [PDFString.of('fig-1'), figure, PDFString.of('para-1'), para] })
  ctx.assign(rootRef, ctx.obj({ Type: 'StructTreeRoot', K: docRef, ParentTree: parentTree, ParentTreeNextKey: 4, IDTree: idTree }))
  doc.catalog.set(PDFName.of('StructTreeRoot'), rootRef)
  doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }))
  return doc.save()
}

test('removing a page of a tagged PDF also removes its tags: field values, link addresses, alt text', async () => {
  const doc = await loadPdf(await taggedPdf(), 'tagged.pdf')
  assemblePages(doc, [doc], [{ source: 0, page: 0 }])
  const out = await finishPdf(doc)
  const strings = await allStrings(out)
  assert.ok(!strings.some(s => s.includes('TAGGED FIELD VALUE')), 'the removed page’s field value is gone')
  assert.ok(!strings.some(s => s.includes('removed.example')), 'the removed page’s link address is gone')
  assert.ok(!strings.some(s => s.includes('ALT TEXT OF REMOVED FIGURE')), 'the removed figure’s alt text is gone')
  assert.ok(strings.includes('KEPT PARAGRAPH'), 'tags of the page that stays are kept')
  assert.deepEqual(await danglingRefs(out), [])

  const result = await PDFDocument.load(out)
  const root = result.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict)
  const kids = root.lookup(PDFName.of('K'), PDFDict).lookup(PDFName.of('K'), PDFArray)
  assert.deepEqual(kids.asArray().map(ref => result.context.lookup(ref, PDFDict).get(PDFName.of('S')).decodeText()), ['P', 'L'])
  const listKids = result.context.lookup(kids.get(1), PDFDict).lookup(PDFName.of('K'), PDFArray)
  assert.equal(listKids.size(), 1, 'the list keeps only its item on the page that stays')
  const nums = root.lookup(PDFName.of('ParentTree'), PDFDict).lookup(PDFName.of('Nums'), PDFArray)
  assert.deepEqual(nums.asArray().filter((_, i) => i % 2 === 0).map(n => n.asNumber()), [0, 1], 'entries of the removed field and link are gone')
  const removedPageEntry = nums.lookup(3, PDFArray)
  assert.equal(removedPageEntry.get(0), PDFNull, 'the removed figure is no longer listed')
  assert.equal(removedPageEntry.get(1), kids.get(1), 'the list that spans both pages still is')
  const ids = root.lookup(PDFName.of('IDTree'), PDFDict).lookup(PDFName.of('Names'), PDFArray)
  assert.deepEqual(ids.asArray().filter((_, i) => i % 2 === 0).map(s => s.decodeText()), ['para-1'])
})

test('links and bookmarks that use named destinations to a removed page are removed too', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3].map((n) => {
    const page = doc.addPage([300, 400])
    page.drawText(`P${n}`, { x: 20, y: 360, size: 14, font })
    return page
  })
  const ctx = doc.context
  // Destinations by name, as LaTeX writes them: a /Names /Dests tree of strings.
  const names = ['page.1', 'page.2', 'page.3'].flatMap((name, i) => [PDFString.of(name), ctx.obj([pages[i].ref, PDFName.of('Fit')])])
  doc.catalog.set(PDFName.of('Names'), ctx.obj({ Dests: ctx.register(ctx.obj({ Names: names })) }))
  const link = to => ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 100, 30], A: { S: 'GoTo', D: PDFString.of(to) } }))
  pages[0].node.addAnnot(link('page.2'))
  pages[0].node.addAnnot(link('page.3'))
  // Bookmarks: "Part" (no target of its own) holds one to page 2; one goes to page 3.
  const rootRef = ctx.nextRef()
  const partRef = ctx.nextRef()
  const toTwo = ctx.register(ctx.obj({ Title: PDFString.of('Section on page 2'), Parent: partRef, Dest: PDFString.of('page.2') }))
  const toThree = ctx.nextRef()
  ctx.assign(partRef, ctx.obj({ Title: PDFString.of('Part'), Parent: rootRef, First: toTwo, Last: toTwo, Count: 1, Next: toThree }))
  ctx.assign(toThree, ctx.obj({ Title: PDFString.of('Section on page 3'), Parent: rootRef, Prev: partRef, Dest: PDFString.of('page.3') }))
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: partRef, Last: toThree, Count: 3 }))
  doc.catalog.set(PDFName.of('Outlines'), rootRef)

  const loaded = await loadPdf(await doc.save(), 'named.pdf')
  assemblePages(loaded, [loaded], [{ source: 0, page: 0 }, { source: 0, page: 2 }])
  const result = await PDFDocument.load(await finishPdf(loaded))
  const links = result.getPage(0).node.Annots()
  assert.equal(links.size(), 1, 'the link to the removed page 2 is gone')
  assert.equal(links.lookup(0, PDFDict).lookup(PDFName.of('A'), PDFDict).lookup(PDFName.of('D')).decodeText(), 'page.3')
  const outlines = result.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  const only = outlines.lookup(PDFName.of('First'), PDFDict)
  assert.equal(only.lookup(PDFName.of('Title')).decodeText(), 'Section on page 3', '"Part" lost its only bookmark, so it went too')
  assert.equal(outlines.get(PDFName.of('First')), outlines.get(PDFName.of('Last')))
  assert.equal(outlines.lookup(PDFName.of('Count'), PDFNumber).asNumber(), 1)
})

test('a heading keeps the bookmarks under it that still work, and an empty outline is dropped', async () => {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([300, 400]), doc.addPage([300, 400]), doc.addPage([300, 400])]
  const ctx = doc.context
  const [rootRef, headRef, aRef, bRef] = [ctx.nextRef(), ctx.nextRef(), ctx.nextRef(), ctx.nextRef()]
  // "Chapter" goes to page 2 (removed) and is closed, holding bookmarks to page 1 and page 2.
  ctx.assign(aRef, ctx.obj({ Title: PDFString.of('On page 1'), Parent: headRef, Next: bRef, Dest: [pages[0].ref, PDFName.of('Fit')] }))
  ctx.assign(bRef, ctx.obj({ Title: PDFString.of('On page 2'), Parent: headRef, Prev: aRef, Dest: [pages[1].ref, PDFName.of('Fit')] }))
  ctx.assign(headRef, ctx.obj({ Title: PDFString.of('Chapter'), Parent: rootRef, First: aRef, Last: bRef, Count: -2, Dest: [pages[1].ref, PDFName.of('Fit')] }))
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: headRef, Last: headRef, Count: 1 }))
  doc.catalog.set(PDFName.of('Outlines'), rootRef)
  const loaded = await loadPdf(await doc.save(), 'b.pdf')
  assemblePages(loaded, [loaded], [{ source: 0, page: 0 }, { source: 0, page: 2 }])
  const result = await PDFDocument.load(await finishPdf(loaded))
  const head = result.catalog.lookup(PDFName.of('Outlines'), PDFDict).lookup(PDFName.of('First'), PDFDict)
  assert.equal(head.lookup(PDFName.of('Title')).decodeText(), 'Chapter', 'the heading stays for the bookmark under it')
  assert.equal(head.get(PDFName.of('Dest')), undefined, 'but no longer goes to the removed page')
  assert.equal(head.lookup(PDFName.of('Count'), PDFNumber).asNumber(), -1, 'still closed, with one bookmark under it')
  assert.equal(head.get(PDFName.of('First')), head.get(PDFName.of('Last')))
  assert.equal(head.lookup(PDFName.of('First'), PDFDict).lookup(PDFName.of('Title')).decodeText(), 'On page 1')

  const bytes = await makePdf([{}, {}, {}], { outline: [2] })
  const single = await loadPdf(bytes, 'c.pdf')
  assemblePages(single, [single], [{ source: 0, page: 0 }])
  const empty = await PDFDocument.load(await finishPdf(single))
  assert.equal(empty.catalog.get(PDFName.of('Outlines')), undefined, 'no bookmark is left, so there is no outline')
})

test('copying a page from another file does not copy the pages its links lead to', async () => {
  const chain = await makePdf(
    [1, 2, 3, 4, 5].map(n => ({ label: `C${n}`, marker: `CHAIN-${n}` })),
    { links: [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 4 }, { from: 2, to: 0 }] },
  )
  const src = await loadPdf(chain, 'chain.pdf')
  const out = await PDFDocument.create()
  assemblePages(out, [src], [{ source: 0, page: 2 }, { source: 0, page: 0 }])
  const copiedPages = out.context.enumerateIndirectObjects().filter(([, obj]) => obj instanceof PDFPageLeaf)
  assert.equal(copiedPages.length, 2, 'only the two planned pages are copied, not the pages their links lead to')
  const bytes = await finishPdf(out)
  assert.deepEqual(await pageLabels(bytes), [['C3'], ['C1']])
  assert.equal(bytesInclude(bytes, 'CHAIN-4'), false)
  assert.deepEqual(await danglingRefs(bytes), [])
  const result = await PDFDocument.load(bytes)
  const links = result.getPage(0).node.Annots()
  assert.equal(links.size(), 1, 'the link from C3 to C4 (not copied) is gone')
  assert.equal(links.lookup(0, PDFDict).lookup(PDFName.of('Dest'), PDFArray).get(0), result.getPage(1).ref, 'the link from C3 to C1 still works')
})

test('a page used twice is cloned, pages of another file are copied, blank pages are added', async () => {
  const a = await loadPdf(await makePdf([{ label: 'A1' }, { label: 'A2' }]), 'a.pdf')
  const b = await loadPdf(await makePdf([{ label: 'B1', width: 200 }, { label: 'B2', width: 210 }], { links: [{ from: 0, to: 1 }] }), 'b.pdf')
  assemblePages(a, [a, b], [
    { source: 0, page: 0 }, { source: 1, page: 0 }, { source: 0, page: 0, rotate: 90 }, { blank: { width: 100, height: 150 } },
    { source: 1, page: 1 }, { source: 0, page: 1 },
  ])
  const out = await finishPdf(a)
  assert.deepEqual(await pageLabels(out), [['A1'], ['B1'], ['A1'], [], ['B2'], ['A2']])
  const result = await PDFDocument.load(out)
  const pages = result.getPages()
  assert.deepEqual(pages.map(p => p.getRotation().angle), [0, 0, 90, 0, 0, 0])
  assert.notEqual(pages[0].ref, pages[2].ref, 'the repeated page is its own page object')
  assert.deepEqual(await pageSizes(out), [[300, 400], [200, 400], [300, 400], [100, 150], [210, 400], [300, 400]])
  // B's link from B1 to B2 still works after copying both pages.
  const link = pages[1].node.Annots().lookup(0, PDFDict)
  assert.equal(link.lookup(PDFName.of('Dest'), PDFArray).get(0), pages[4].ref)
})

test('pages that inherit size, rotation and resources from a page-tree node keep them when moved', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [doc.addPage([500, 600]), doc.addPage([500, 600])]
  pages.forEach((page, i) => page.drawText(`I${i + 1}`, { x: 20, y: 560, size: 14, font }))
  // Put both pages under an intermediate /Pages node that holds their MediaBox, Rotate and
  // (for the first page) Resources, as some producers do.
  const ctx = doc.context
  const rootRef = doc.catalog.get(PDFName.of('Pages'))
  const middle = ctx.obj({
    Type: 'Pages', Parent: rootRef, Kids: pages.map(p => p.ref), Count: 2,
    MediaBox: [0, 0, 500, 600], Rotate: 90, Resources: pages[0].node.get(PDFName.of('Resources')),
  })
  const middleRef = ctx.register(middle)
  doc.catalog.Pages().set(PDFName.of('Kids'), ctx.obj([middleRef]))
  for (const page of pages) {
    page.node.set(PDFName.of('Parent'), middleRef)
    page.node.delete(PDFName.of('MediaBox'))
  }
  pages[0].node.delete(PDFName.of('Resources'))
  const bytes = await doc.save()
  assert.deepEqual(await pageLabels(bytes), [['I1'], ['I2']], 'the fixture reads correctly before the move')

  const loaded = await loadPdf(bytes, 'inherit.pdf')
  assemblePages(loaded, [loaded], [{ source: 0, page: 1 }, { source: 0, page: 0 }])
  const out = await finishPdf(loaded)
  const result = await PDFDocument.load(out)
  assert.deepEqual(result.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle]), [[500, 600, 90], [500, 600, 90]])
  assert.deepEqual(await pageLabels(out), [['I2'], ['I1']], 'the fonts are still found')
})

test('turns apply to each use of a page on its own, starting from the original rotation', async () => {
  const angles = async (pages, plan, foreign) => {
    const base = await loadPdf(await makePdf(pages), 'base.pdf')
    const sources = foreign ? [base, await loadPdf(await makePdf(foreign), 'other.pdf')] : [base]
    assemblePages(base, sources, plan)
    return (await PDFDocument.load(await finishPdf(base))).getPages().map(p => p.getRotation().angle)
  }
  assert.deepEqual(await angles([{}], [{ source: 0, page: 0, rotate: 90 }, { source: 0, page: 0 }]), [90, 0], 'turning the first use does not turn its copy')
  assert.deepEqual(await angles([{}], [{ source: 0, page: 0, rotate: 90 }, { source: 0, page: 0, rotate: 180 }]), [90, 180])
  assert.deepEqual(await angles([{ rotate: 270 }], [{ source: 0, page: 0, rotate: 90 }, { source: 0, page: 0 }]), [0, 270])
  assert.deepEqual(await angles([{}], [{ source: 1, page: 0, rotate: 90 }, { source: 1, page: 0 }], [{ rotate: 90 }]), [180, 90], 'pages of another file too')
})

test('rotations add up and an empty plan is refused', async () => {
  const doc = await loadPdf(await makePdf([{ rotate: 270 }]), 'r.pdf')
  assemblePages(doc, [doc], [{ source: 0, page: 0, rotate: 180 }])
  assert.equal(doc.getPage(0).getRotation().angle, 90)
  assert.throws(() => assemblePages(doc, [doc], []), PdfToolError)
  const page = doc.getPage(0)
  page.setRotation(degrees(-90))
  assert.equal(pageFrame(page).rotation, 270)
})
