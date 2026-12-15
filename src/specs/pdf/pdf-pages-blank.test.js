import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues } from '../util.js'
import { PDFDocument, StandardFonts, PDFName, rgb } from 'pdf-lib'
import { inkRatio, inkScale, blankPageIndexes, formatInk, measurePages, createRemoveBlankPages, BLANK_LEVELS, EDGE } from './pdf-pages-blank.js'
import { makePdf, pdfFile, pageLabels, bytesInclude } from './pdf-pages-fixtures.js'

// Some tests draw real pages with pdf.js, which needs a canvas in Node. pdfjs-dist installs
// @napi-rs/canvas as an optional dependency; without it those tests are skipped.
let createCanvas = null
try {
  ({ createCanvas } = await import('@napi-rs/canvas'))
} catch {
  createCanvas = null
}
const needsCanvas = { skip: createCanvas ? false : 'needs @napi-rs/canvas (an optional dependency of pdfjs-dist)' }

/**
 * What src/tools/pdf/pdf-pages/pageInk.js does in the browser: opens the bytes with pdf.js, the
 * way the app does (no wasmUrl, so JPEG 2000 pictures cannot be decoded), and measures every
 * page on one canvas with measurePages().
 */
async function measureWithPdfjs(bytes, options = {}) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const js = await pdfjs.getDocument({ data: bytes, verbosity: 0 }).promise
  try {
    return await measurePages(js, { canvas: createCanvas(1, 1), OPS: pdfjs.OPS, ...options })
  } finally {
    await js.destroy()
  }
}

const A4 = [595.28, 841.89]
const blankAt = ratio => BLANK_LEVELS.filter(level => ratio !== null && ratio <= level.limit).map(level => level.value)

/** A width x height RGBA image, white, with filled rectangles [x, y, w, h, [r, g, b, a]]. */
function image(width, height, rects = []) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (const [x0, y0, w, h, rgba] of rects) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.set(rgba, (y * width + x) * 4)
  }
  return data
}

test('ink ratio: dark pixels are marked', () => {
  assert.equal(inkRatio(image(100, 100), 100, 100), 0)
  assert.equal(inkRatio(image(100, 100, [[10, 10, 10, 10, [0, 0, 0, 255]]]), 100, 100), 0.01)
  assert.equal(inkRatio(image(100, 100, [[0, 0, 100, 50, [220, 220, 220, 255]]]), 100, 100), 0, 'light grey is not ink')
  assert.equal(inkRatio(image(100, 100, [[0, 0, 100, 50, [0, 0, 0, 0]]]), 100, 100), 0, 'transparent pixels are white')
  assert.equal(inkRatio(image(100, 100, [[0, 0, 100, 50, [0, 0, 0, 128]]]), 100, 100), 0.5, 'half-transparent black is dark grey')
  assert.equal(inkRatio(image(10, 10, [[0, 0, 10, 10, [180, 180, 180, 255]]]), 10, 10, { level: 150 }), 0)
  // A dark border two pixels wide, like a scanner shadow, disappears when the edges are ignored.
  const framed = image(100, 100, [[0, 0, 100, 2, [0, 0, 0, 255]], [0, 98, 100, 2, [0, 0, 0, 255]], [0, 0, 2, 100, [0, 0, 0, 255]], [98, 0, 2, 100, [0, 0, 0, 255]]])
  assert.ok(inkRatio(framed, 100, 100) > 0.07)
  assert.equal(inkRatio(framed, 100, 100, { edge: EDGE }), 0)
})

test('blank pages by level', () => {
  const ratios = [0, 0.5, 0.000008, 0.00005, 0.0003, 0.002]
  const at = value => blankPageIndexes(ratios, BLANK_LEVELS.find(l => l.value === value).limit)
  assert.deepEqual(at('empty'), [0])
  assert.deepEqual(at('specks'), [0, 2])
  assert.deepEqual(at('scans'), [0, 2, 3])
  assert.deepEqual(at('loose'), [0, 2, 3, 4])
  assert.equal(inkScale(595.28, 841.89), 800 / 841.89, 'an A4 page is drawn 800 pixels tall')
  assert.equal(inkScale(100, 50), 4, 'small pages are drawn at most 4 times their size')
  assert.equal(formatInk(0), '0%')
  assert.equal(formatInk(0.000123), '0.012%')
  assert.equal(formatInk(0.256), '25.6%')
})

test('scanned blanks: a lone page number counts as blank as Chrome draws it, a footer line does not', () => {
  // Marked pixels on A4 pages drawn 566 x 800, measured in Chrome by the browser test of the
  // tool (and, for the footer, in Node too). Chrome draws text heavier than pdf.js in Node.
  const pixels = 566 * 800
  const level = value => BLANK_LEVELS.find(l => l.value === value).limit
  const loneNumbers = { '"128", 12 pt': 68, '"1234", 12 pt': 80, 'bold "128", 12 pt': 79, '"1", 9 pt': 10, 'a 2 pt speck': 4 }
  for (const [name, marked] of Object.entries(loneNumbers)) assert.ok(marked / pixels <= level('scans'), `${name} is a scanned blank`)
  const lines = { '"Page 3 of 12" in Chrome': 164, '"Page 3 of 12" in Node': 128, 'a full line of 11 pt text': 1093 }
  for (const [name, marked] of Object.entries(lines)) assert.ok(marked / pixels > level('scans'), `${name} is kept as a scanned blank`)
  assert.ok(164 / pixels <= level('loose'), 'the footer line goes at the loose level')
  assert.ok(1093 / pixels > level('loose'), 'a full line of text is never blank')
})

test('remove blank pages: removes the pages the measurer finds empty, for good', async () => {
  const input = await makePdf(['P1', 'P2', 'P3', 'P4'].map((label, i) => ({ label, marker: `MARK-${i + 1}` })))
  const calls = []
  const spec = createRemoveBlankPages(async (bytes, { edge, progress }) => {
    calls.push({ header: new TextDecoder().decode(bytes.subarray(0, 5)), edge })
    progress?.(1, 'done')
    return [0.2, 0, 0.3, 0.000008]
  })
  const result = await spec.run([pdfFile(input, 'scan.pdf')], specValues(spec))
  assert.equal(result.outputs[0].name, 'scan-no-blank-pages.pdf')
  assert.deepEqual(await pageLabels(result.outputs[0].data), [['P1'], ['P3']])
  assert.equal(bytesInclude(result.outputs[0].data, 'MARK-2'), false)
  assert.equal(result.note, 'Removed 2 blank pages: pages 2, 4.')
  assert.deepEqual(result.table.rows, [['1', '20%', 'Kept'], ['2', '0%', 'Blank: removed'], ['3', '30%', 'Kept'], ['4', '0.001%', 'Blank: removed']])
  assert.deepEqual(calls, [{ header: '%PDF-', edge: 0 }])

  await spec.run([pdfFile(input)], specValues(spec, { edges: true }))
  assert.equal(calls[1].edge, EDGE)
  // A lone page number (about 0.002% of the page) stays at the default level, and goes as a scanned blank.
  const numbered = createRemoveBlankPages(async () => [0.2, 0.00002])
  const twoPages = pdfFile(await makePdf([{}, {}]))
  assert.match((await numbered.run([twoPages], specValues(numbered))).note, /No blank pages/)
  const scans = await numbered.run([twoPages], specValues(numbered, { level: 'scans' }))
  assert.equal(scans.note, 'Removed 1 blank page: page 2.')
})

test('remove blank pages: nothing blank, everything blank, and a failed check', async () => {
  const input = await makePdf([{}, {}])
  const none = await createRemoveBlankPages(async () => [0.1, 0.2]).run([pdfFile(input)], specValues(createRemoveBlankPages(() => [])))
  assert.match(none.note, /No blank pages/)
  assert.equal(none.outputs, undefined)
  const all = await createRemoveBlankPages(async () => [0, 0]).run([pdfFile(input)], {})
  assert.match(all.error, /Every page looks blank/)
  const broken = await createRemoveBlankPages(async () => [0]).run([pdfFile(input)], {})
  assert.match(broken.error, /could not be checked/)
})

test('blank levels match their labels on pages drawn by pdf.js', needsCanvas, async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = {
    empty: () => {},
    'a 2 pt speck': p => p.drawCircle({ x: 200, y: 300, size: 1, color: rgb(0, 0, 0) }),
    'a lone page number 1 (9 pt)': p => p.drawText('1', { x: 295, y: 30, size: 9, font }),
    'a lone page number 128 (12 pt)': p => p.drawText('128', { x: 290, y: 30, size: 12, font }),
    'a lone page number 1234 (12 pt)': p => p.drawText('1234', { x: 285, y: 30, size: 12, font }),
    'a footer line': p => p.drawText('Page 3 of 12', { x: 270, y: 30, size: 10, font }),
    'a full line of text': p => p.drawText('The quick brown fox jumps over the lazy dog, and then some more words follow here.', { x: 60, y: 700, size: 11, font }),
  }
  for (const draw of Object.values(pages)) draw(doc.addPage(A4))
  const measured = await measureWithPdfjs(await doc.save())
  const names = Object.keys(pages)
  const ratios = Object.fromEntries(names.map((name, i) => [name, measured[i]]))
  const report = JSON.stringify(ratios)
  assert.equal(measured.length, names.length)
  assert.deepEqual(blankAt(ratios.empty), ['empty', 'specks', 'scans', 'loose'], report)
  assert.deepEqual(blankAt(ratios['a 2 pt speck']), ['specks', 'scans', 'loose'], report)
  assert.deepEqual(blankAt(ratios['a lone page number 1 (9 pt)']), ['scans', 'loose'], report)
  assert.deepEqual(blankAt(ratios['a lone page number 128 (12 pt)']), ['scans', 'loose'], report)
  assert.deepEqual(blankAt(ratios['a lone page number 1234 (12 pt)']), ['scans', 'loose'], report)
  assert.deepEqual(blankAt(ratios['a footer line']), ['loose'], report)
  assert.deepEqual(blankAt(ratios['a full line of text']), [], report)
})

test('ink ratio: light but coloured content is marked, measured against the page\'s own colour', () => {
  const share = (rects, options) => inkRatio(image(100, 100, rects), 100, 100, options)
  // Not dark (luma 237, 208 and 179 to 226), so the darkness test alone saw none of these.
  assert.equal(share([[10, 10, 40, 50, [255, 255, 153, 255]]]), 0.2, 'a pale yellow highlighted block')
  assert.equal(share([[0, 20, 100, 1, [173, 216, 230, 255]], [0, 40, 100, 1, [173, 216, 230, 255]]]), 0.02, 'light blue rules')
  assert.equal(share([[10, 10, 10, 10, [255, 215, 0, 255]]]), 0.01, 'yellow')
  assert.equal(share([[10, 10, 10, 10, [0, 255, 255, 255]]]), 0.01, 'cyan')
  // A block that covers most of the page becomes "the page"; what is left of the white still differs from it.
  assert.equal(share([[0, 0, 100, 60, [255, 255, 153, 255]]]), 0.4, 'a pale panel over 60% of the page')
  // Greys on white count exactly as before: marked from 199 down, whichever test sees them.
  for (const [grey, expected] of [[0, 0.01], [150, 0.01], [199, 0.01], [200, 0], [217, 0], [254, 0]]) {
    assert.equal(share([[10, 10, 10, 10, [grey, grey, grey, 255]]]), expected, `grey ${grey} on white`)
    assert.equal(share([[10, 10, 10, 10, [grey, grey, grey, 255]]], { contrast: 255 }), expected, `grey ${grey} on white, darkness test only`)
  }
  assert.equal(share([[10, 10, 40, 50, [255, 255, 153, 255]]], { contrast: 255 }), 0, 'the darkness test alone misses the yellow block')
  // A scan: the paper's tone is the page's colour, so an evenly toned sheet is unmarked, whatever its tint.
  const paper = [235, 222, 180, 255]
  assert.equal(share([[0, 0, 100, 100, paper]]), 0, 'yellowed paper')
  assert.equal(share([[0, 0, 100, 100, [220, 235, 250, 255]]]), 0, 'an evenly tinted page')
  assert.equal(share([[0, 0, 100, 100, paper], [20, 20, 10, 10, [228, 214, 171, 255]]]), 0, 'show-through a little darker than the paper')
  assert.equal(share([[0, 0, 100, 100, paper], [20, 20, 10, 10, [60, 60, 70, 255]]]), 0.01, 'ink on the paper')
  assert.equal(share([[0, 0, 100, 100, paper], [20, 20, 10, 10, [255, 255, 255, 255]]]), 0.01, 'a white label on yellowed paper (blue differs by 75)')
  // Half-transparent pixels are judged as they look over white.
  assert.equal(share([[10, 10, 10, 10, [255, 255, 0, 128]]]), 0.01, 'half-transparent yellow is (255, 255, 127) over white')
  assert.equal(inkRatio(new Uint8ClampedArray(0), 0, 0), 0)
})

test('ignoring the edges covers shadows and staples at the edge, not punch holes', () => {
  // An A4 page as it is drawn (566 x 800 pixels, 2.69 per millimetre).
  const dark = [40, 40, 40, 255]
  const shadows = [[0, 0, 8, 800, dark], [0, 0, 566, 5, dark]] // 3 mm down the left side, 2 mm along the top
  const staple = [[12, 14, 9, 14, dark]] // 4.5 to 8 mm from the left edge, 5 to 10 mm from the top
  const holes = [[24, 284, 16, 16, dark], [24, 500, 16, 16, dark]] // 9 to 15 mm from the edge, as filing holes are
  const share = (rects, edge) => inkRatio(image(566, 800, rects), 566, 800, { edge })
  assert.ok(share([...shadows, ...staple]) > 0.01)
  assert.equal(share([...shadows, ...staple], EDGE), 0)
  assert.ok(share(holes, EDGE) > BLANK_LEVELS.find(l => l.value === 'scans').limit, 'punch holes still count')
  const spec = createRemoveBlankPages(async () => [])
  const help = spec.options.find(o => o.key === 'edges').help
  assert.match(help, /shadows and staple marks/)
  assert.match(help, /Punch holes .* still count/)
})

test('remove blank pages: a page that could not be checked is kept and reported', async () => {
  assert.deepEqual(blankPageIndexes([null, 0, undefined, NaN, 0.5], 0), [1], 'only measured pages can be blank')
  const input = await makePdf(['P1', 'P2', 'P3', 'P4'].map(label => ({ label })))
  // Pages 1 and 3 hold a picture that could not be drawn; page 2 is empty; page 4 has text.
  const spec = createRemoveBlankPages(async () => [null, 0, null, 0.2])
  const result = await spec.run([pdfFile(input, 'scan.pdf')], specValues(spec))
  assert.deepEqual(await pageLabels(result.outputs[0].data), [['P1'], ['P3'], ['P4']])
  assert.deepEqual(result.table.rows, [
    ['1', 'Not checked', 'Kept: a picture on it could not be drawn'],
    ['2', '0%', 'Blank: removed'],
    ['3', 'Not checked', 'Kept: a picture on it could not be drawn'],
    ['4', '20%', 'Kept'],
  ])
  assert.deepEqual(result.stats, [
    { label: 'Pages checked', value: '2' }, { label: 'Not checked', value: '2' },
    { label: 'Blank pages', value: '1' }, { label: 'Pages left', value: '3' },
  ])
  assert.equal(result.note, 'Removed 1 blank page: page 2. Pages 1, 3 have a picture that could not be drawn here (some scans are stored in a format this tool cannot read), so they were kept without being checked.')

  // Nothing blank among the pages that could be checked.
  const one = await createRemoveBlankPages(async () => [0.1, null, 0.2, 0.3]).run([pdfFile(input)], specValues(spec))
  assert.equal(one.outputs, undefined)
  assert.equal(one.note, 'No blank pages were found, so nothing was removed. If you expected some, choose a looser setting. Page 2 has a picture that could not be drawn here (some scans are stored in a format this tool cannot read), so it was kept without being checked.')
  // No page could be checked: nothing is removed, and it is not reported as "every page looks blank".
  const none = await createRemoveBlankPages(async () => [null, null, null, null]).run([pdfFile(input)], specValues(spec, { level: 'loose' }))
  assert.equal(none.error, undefined)
  assert.equal(none.outputs, undefined)
  assert.match(none.note, /^Nothing was removed\. Pages 1–4 have a picture that could not be drawn/)
  assert.deepEqual(none.stats.map(s => s.value), ['0', '4', '0', '4'])
  // Every checked page is blank, but unchecked pages stay, so there is still a file to save.
  const rest = await createRemoveBlankPages(async () => [0, null, 0, 0]).run([pdfFile(input)], specValues(spec))
  assert.deepEqual(await pageLabels(rest.outputs[0].data), [['P2']])
  // A stopped check returns fewer pages than the file has; the shell ignores what comes back.
  const stopped = new AbortController()
  stopped.abort()
  assert.deepEqual(await createRemoveBlankPages(async () => []).run([pdfFile(input)], specValues(spec), { signal: stopped.signal }), { error: 'Stopped.' })
})

test('pages drawn by pdf.js: pale coloured content is never blank, one canvas serves every page', needsCanvas, async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const lines = (page, color) => { for (let i = 0; i < 20; i++) page.drawText('Twenty lines of writing in a light colour.', { x: 60, y: 760 - i * 16, size: 11, font, color }) }
  const pages = {
    empty: () => {},
    'yellow text': p => lines(p, rgb(1, 0.843, 0)),
    'light blue ruled lines': (p) => { for (let y = 60; y < 800; y += 24) p.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 1, color: rgb(173 / 255, 216 / 255, 230 / 255) }) },
    'a pale yellow highlighted block': p => p.drawRectangle({ x: 60, y: 300, width: 470, height: 300, color: rgb(1, 1, 0.6) }),
    'cyan chart bars': p => p.drawRectangle({ x: 100, y: 200, width: 100, height: 300, color: rgb(0, 1, 1) }),
    'a white box': p => p.drawRectangle({ x: 0, y: 0, width: A4[0], height: A4[1], color: rgb(1, 1, 1) }),
    'a small landscape page': () => {},
    'a light grey watermark (documented limit)': p => p.drawText('DRAFT', { x: 120, y: 400, size: 96, font, color: rgb(0.85, 0.85, 0.85) }),
    'black text': p => lines(p, rgb(0, 0, 0)),
  }
  for (const [name, draw] of Object.entries(pages)) draw(doc.addPage(name === 'a small landscape page' ? [300, 120] : A4))
  const names = Object.keys(pages)
  const progress = []
  const measured = await measureWithPdfjs(await doc.save(), { progress: (fraction, label) => progress.push([fraction, label]) })
  const ratios = Object.fromEntries(names.map((name, i) => [name, measured[i]]))
  const report = JSON.stringify(ratios)
  for (const name of ['yellow text', 'light blue ruled lines', 'a pale yellow highlighted block', 'cyan chart bars', 'black text']) {
    assert.ok(ratios[name] > 0.01, `${name} marks more than 1% of the page: ${report}`)
    assert.deepEqual(blankAt(ratios[name]), [], `${name} is not blank at any level`)
  }
  // The page before does not leak into the next one when the canvas is reused and resized.
  for (const name of ['empty', 'a white box', 'a small landscape page']) assert.equal(ratios[name], 0, `${name}: ${report}`)
  assert.equal(ratios['a light grey watermark (documented limit)'], 0, 'too faint to count, as the notes say')
  assert.deepEqual(progress.at(-1), [1, `Checking page ${names.length} of ${names.length}`])
  assert.match(createRemoveBlankPages(async () => []).notes.join(' '), /light grey watermark .* treated as blank/)
  // Edges and Stop are passed through.
  const framed = await PDFDocument.create()
  framed.addPage(A4).drawRectangle({ x: 0, y: 0, width: 12, height: A4[1], color: rgb(0.1, 0.1, 0.1) })
  const framedBytes = await framed.save()
  assert.ok((await measureWithPdfjs(framedBytes.slice()))[0] > 0.01)
  assert.deepEqual(await measureWithPdfjs(framedBytes.slice(), { edge: EDGE }), [0])
  const stopped = new AbortController()
  stopped.abort()
  assert.deepEqual(await measureWithPdfjs(framedBytes.slice(), { signal: stopped.signal }), [])
})

test('pages drawn by pdf.js: a page whose picture cannot be decoded is not called blank', needsCanvas, async () => {
  // A scanned page is one picture. When pdf.js cannot decode it (here: bytes that are not a
  // JPEG 2000 picture; in the app also every real JPEG 2000 scan while pdf.js's decoder is not
  // shipped), it draws nothing and the page comes out white.
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const picture = (fill) => doc.context.register(doc.context.stream(new Uint8Array(4000).fill(fill), {
    Type: 'XObject', Subtype: 'Image', Width: 600, Height: 800, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'JPXDecode',
  }))
  const scanPage = (image) => {
    const page = doc.addPage(A4)
    page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Im0: image } }))
    page.node.addContentStream(doc.context.register(doc.context.stream('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q\n% SCAN-CONTENT\n')))
  }
  scanPage(picture(7)) // page 1: its own picture
  const shared = picture(9)
  for (let i = 0; i < 3; i++) scanPage(shared) // pages 2 to 4 share one picture (pdf.js then keeps it for the whole document)
  const text = doc.addPage(A4)
  for (let i = 0; i < 20; i++) text.drawText('A page of ordinary text.', { x: 60, y: 760 - i * 18, size: 11, font })
  doc.addPage(A4) // page 6: really empty
  const bytes = await doc.save()

  const measured = await measureWithPdfjs(bytes.slice())
  assert.deepEqual(measured.slice(0, 4), [null, null, null, null], JSON.stringify(measured))
  assert.ok(measured[4] > 0.01)
  assert.equal(measured[5], 0)

  // The whole tool, called the way the page calls it, at its loosest setting.
  const spec = createRemoveBlankPages((data, options) => measureWithPdfjs(data, options))
  const result = await spec.run([pdfFile(bytes, 'scan.pdf')], specValues(spec, { level: 'loose' }), { progress() {}, signal: new AbortController().signal })
  assert.equal(result.note, 'Removed 1 blank page: page 6. Pages 1–4 have a picture that could not be drawn here (some scans are stored in a format this tool cannot read), so they were kept without being checked.')
  assert.deepEqual(result.table.rows.map(row => row[2]), [
    ...Array(4).fill('Kept: a picture on it could not be drawn'), 'Kept', 'Blank: removed',
  ])
  const saved = await PDFDocument.load(result.outputs[0].data)
  assert.equal(saved.getPageCount(), 5)
  assert.equal(bytesInclude(result.outputs[0].data, 'SCAN-CONTENT'), true, 'the scanned pages are still in the file')
})
