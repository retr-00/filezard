import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFDict, PDFNumber, StandardFonts } from 'pdf-lib'
import { specValues } from '../util.js'
import {
  DATE_FORMATS, today, parseDateInput, formatDate, fillTemplate, batesLabel, batesRanges, anchorText, watermarkCentres,
  rowShares, lineLimits, fitText, watermarkPdf, headerFooter, addDate, batesNumbering,
} from './pdf-pages-stamp.js'
import { makePdf, pdfFile, pageTexts, brokenParentPdf } from './pdf-pages-fixtures.js'

const near = (actual, expected, tolerance = 0.6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)
const MM12 = (12 * 72) / 25.4
const blankPages = (n, extra = {}) => makePdf(Array.from({ length: n }, () => ({ blank: true, ...extra })))
const find = (items, str) => items.find(it => it.str === str)

test('dates: every style, date fields and today', () => {
  for (const { value, label } of DATE_FORMATS) assert.equal(formatDate({ y: 2026, m: 12, d: 31 }, value), label, value)
  assert.equal(formatDate({ y: 2026, m: 3, d: 7 }, 'us-long'), 'March 7, 2026')
  assert.equal(formatDate({ y: 2026, m: 3, d: 7 }, 'dmy'), '07/03/2026')
  assert.deepEqual(parseDateInput('2024-02-29'), { y: 2024, m: 2, d: 29 })
  assert.equal(parseDateInput('2026-02-30'), null)
  assert.equal(parseDateInput('31/12/2026'), null)
  assert.equal(parseDateInput(''), null)
  assert.deepEqual(today(new Date(2026, 0, 5, 23, 59)), { y: 2026, m: 1, d: 5 })
})

test('templates and Bates numbers', () => {
  assert.equal(fillTemplate('Page {page} of {pages}', { page: 3, pages: 9 }), 'Page 3 of 9')
  assert.equal(fillTemplate('{FILE} – {Date} {other}', { file: 'report', date: 'today' }), 'report – today {other}')
  assert.equal(fillTemplate('{page}', {}), '{page}')
  assert.equal(batesLabel(1, { prefix: 'ABC', digits: 6 }), 'ABC000001')
  assert.equal(batesLabel(1234567, { prefix: 'ABC', digits: 6, suffix: '-X' }), 'ABC1234567-X', 'long numbers are never cut')
  assert.deepEqual(batesRanges([3, 2, 1], 1), [{ first: 1, last: 3 }, { first: 4, last: 5 }, { first: 6, last: 6 }])
  assert.deepEqual(batesRanges([2], 0), [{ first: 0, last: 1 }])
})

test('text anchors keep the margin on every side', () => {
  const page = { width: 300, height: 400 }
  assert.deepEqual(anchorText(page, 'top-left', 50, 10, 20), { x: 20, y: 372.8 })
  const br = anchorText(page, 'bottom-right', 50, 10, 20)
  near(br.x, 230, 1e-9)
  near(br.y, 22.2, 1e-9)
  assert.deepEqual(anchorText(page, 'middle-center', 50, 10, 20), { x: 125, y: 196.4 })
})

test('watermark centres: one in the middle, or a grid over the whole page', () => {
  const page = { width: 300, height: 400 }
  assert.deepEqual(watermarkCentres(page, { tile: false }), [{ x: 150, y: 200 }])
  const tiles = watermarkCentres(page, { tile: true, angle: 45, textWidth: 100, size: 20 })
  assert.ok(tiles.length > 10 && tiles.length <= 700, `${tiles.length} copies`)
  assert.ok(tiles.some(t => t.x < 40 && t.y < 40) && tiles.some(t => t.x > 260 && t.y > 360), 'corners are covered')
  const tiny = watermarkCentres({ width: 14400, height: 14400 }, { tile: true, angle: 0, textWidth: 5, size: 4 })
  assert.ok(tiny.length <= 700, 'the number of copies is capped')
})

test('watermark: centred, upright on rotated pages, see-through', async () => {
  const input = await makePdf([{ blank: true }, { blank: true, rotate: 90 }])
  const result = await watermarkPdf.run([pdfFile(input, 'plan.pdf')], specValues(watermarkPdf, { text: 'DRAFT', size: 40, angle: 0 }))
  assert.equal(result.outputs[0].name, 'plan-watermarked.pdf')
  const [first, second] = await pageTexts(result.outputs[0].data)
  // DRAFT in Helvetica Bold at 40 pt is 135.52 pt wide; its centre sits on the page centre.
  near(find(first, 'DRAFT').x, 150 - 67.76)
  near(find(first, 'DRAFT').y, 400 - (200 - 14.4))
  near(find(second, 'DRAFT').x, 200 - 67.76, 0.6)
  near(find(second, 'DRAFT').y, 300 - (150 - 14.4), 0.6)
  const doc = await PDFDocument.load(result.outputs[0].data)
  const states = doc.getPage(0).node.Resources().lookup(PDFName.of('ExtGState'), PDFDict)
  const alphas = states.values().map(v => doc.context.lookup(v, PDFDict).lookup(PDFName.of('ca'), PDFNumber).asNumber())
  assert.deepEqual(alphas, [0.3])
})

test('watermark: tiles, long text, chosen pages and characters the fonts lack', async () => {
  const input = await blankPages(3)
  const tiled = await watermarkPdf.run([pdfFile(input)], specValues(watermarkPdf, { text: 'COPY', size: 20, layout: 'tile', scope: 'custom', pageList: '2' }))
  const texts = await pageTexts(tiled.outputs[0].data)
  assert.equal(texts[0].length, 0)
  assert.ok(texts[1].filter(t => t.str === 'COPY').length > 10)
  assert.equal(texts[2].length, 0)

  const long = await watermarkPdf.run([pdfFile(input)], specValues(watermarkPdf, { text: 'A VERY LONG WATERMARK THAT NEEDS TO SHRINK', size: 200 }))
  const [[stamp]] = await pageTexts(long.outputs[0].data)
  assert.ok(stamp.x >= 0 && stamp.x <= 300 && stamp.y >= 0 && stamp.y <= 400, 'the shrunk text starts on the page')

  const polish = await watermarkPdf.run([pdfFile(input)], specValues(watermarkPdf, { text: 'Łódź' }))
  assert.match(polish.note, /replaced: Ł ź/)
  assert.equal((await pageTexts(polish.outputs[0].data))[0][0].str, 'Lódz')
  assert.match((await watermarkPdf.run([pdfFile(input)], specValues(watermarkPdf, { text: '  ' }))).error, /Type the watermark/)
  // Text the built-in fonts cannot show at all is refused instead of being stamped as "??".
  for (const text of ['中文', '機密 ★']) {
    const refused = await watermarkPdf.run([pdfFile(input)], specValues(watermarkPdf, { text }))
    assert.match(refused.error, /None of the watermark’s characters can be printed/, text)
    assert.equal(refused.outputs, undefined)
  }
  // A question mark the user typed is printed.
  for (const text of ['DRAFT?', '???']) {
    const kept = await watermarkPdf.run([pdfFile(input)], specValues(watermarkPdf, { text }))
    assert.equal((await pageTexts(kept.outputs[0].data))[0][0].str, text)
  }
})

test('stamping and page tools work on PDFs whose pages name the wrong /Parent', async () => {
  const result = await headerFooter.run([pdfFile(brokenParentPdf(3), 'helper.pdf')], specValues(headerFooter))
  assert.equal(result.error, undefined)
  assert.deepEqual((await pageTexts(result.outputs[0].data)).map(page => page.map(t => t.str)), [['Page 1', 'Page 1 of 3'], ['Page 2', 'Page 2 of 3'], ['Page 3', 'Page 3 of 3']])
})

test('header and footer: placeholders, numbering from the first stamped page, positions', async () => {
  const input = await blankPages(3)
  const options = specValues(headerFooter, { headerLeft: '{file}', headerRight: '{date}', dateFormat: 'iso', scope: 'skip-first' })
  const result = await headerFooter.run([pdfFile(input, 'report.pdf')], options)
  assert.equal(result.outputs[0].name, 'report-header-footer.pdf')
  const [one, two, three] = await pageTexts(result.outputs[0].data)
  assert.equal(one.length, 0, 'the first page is skipped')
  assert.ok(find(two, 'Page 1 of 2') && find(three, 'Page 2 of 2'))
  assert.ok(find(two, 'report'))
  assert.ok(find(two, formatDate(today(), 'iso')))
  // Footer baseline: 12 mm plus the descender (2.2 pt) up from the bottom edge.
  near(find(two, 'Page 1 of 2').y, 400 - (MM12 + 2.2))
  near(find(two, 'report').x, MM12)
  near(find(two, 'report').y, 400 - (400 - MM12 - 7.2))

  const numbered = await headerFooter.run([pdfFile(input)], specValues(headerFooter, { startNumber: 10 }))
  assert.deepEqual((await pageTexts(numbered.outputs[0].data)).map(p => p[0].str), ['Page 10 of 12', 'Page 11 of 12', 'Page 12 of 12'])

  const squeezed = await headerFooter.run([pdfFile(input)], specValues(headerFooter, { footerCenter: '', footerLeft: 'word '.repeat(60) }))
  const [line] = (await pageTexts(squeezed.outputs[0].data))[0]
  near(line.x, MM12)
  assert.match((await headerFooter.run([pdfFile(input)], specValues(headerFooter, { footerCenter: '' }))).error, /Type some text/)
})

test('add date: chosen date and style, at the chosen corner of the chosen pages', async () => {
  const input = await blankPages(2)
  const result = await addDate.run([pdfFile(input, 'letter.pdf')], specValues(addDate, { date: '2026-03-07', format: 'us-long', prefix: 'Received: ', scope: 'last' }))
  assert.equal(result.outputs[0].name, 'letter-dated.pdf')
  const [first, second] = await pageTexts(result.outputs[0].data)
  assert.equal(first.length, 0)
  const stamp = find(second, 'Received: March 7, 2026')
  assert.ok(stamp, JSON.stringify(second))
  near(stamp.y, MM12 + 11 * 0.72)
  assert.equal(result.stats[1].value, 'Received: March 7, 2026')
  const todayResult = await addDate.run([pdfFile(input)], specValues(addDate, { prefix: '' }))
  assert.equal((await pageTexts(todayResult.outputs[0].data))[0][0].str, formatDate(today(), 'long'))
  assert.match((await addDate.run([pdfFile(input)], specValues(addDate, { date: '2026-02-30' }))).error, /not valid/)
})

test('Bates numbering runs on across files, with a log and optional file names', async () => {
  const files = [pdfFile(await blankPages(2), 'a.pdf'), pdfFile(await blankPages(3, { rotate: 90 }), 'b.pdf')]
  const result = await batesNumbering.run(files, specValues(batesNumbering, { prefix: 'CASE-', start: 98, digits: 4 }))
  assert.deepEqual(result.outputs.map(o => o.name), ['a-bates.pdf', 'b-bates.pdf'])
  assert.deepEqual((await pageTexts(result.outputs[0].data)).map(p => p[0].str), ['CASE-0098', 'CASE-0099'])
  const second = await pageTexts(result.outputs[1].data)
  assert.deepEqual(second.map(p => p[0].str), ['CASE-0100', 'CASE-0101', 'CASE-0102'])
  // Bottom right of the page as displayed (400 x 300 after the quarter turn), 10 mm in.
  const mm10 = 720 / 25.4
  near(second[0][0].y, 300 - (mm10 + 10 * 0.22))
  assert.ok(second[0][0].x > 250 && second[0][0].x < 400 - mm10)
  assert.deepEqual(result.table.rows, [['a.pdf', '2', 'CASE-0098', 'CASE-0099'], ['b.pdf', '3', 'CASE-0100', 'CASE-0102']])
  assert.equal(result.text, 'File,Pages,First number,Last number\na.pdf,2,CASE-0098,CASE-0099\nb.pdf,3,CASE-0100,CASE-0102')
  assert.equal(result.stats[2].value, 'CASE-0098 – CASE-0102')
  const renamed = await batesNumbering.run(files, specValues(batesNumbering, { prefix: 'X', rename: true }))
  assert.deepEqual(renamed.outputs.map(o => o.name), ['X000001-X000002.pdf', 'X000003-X000005.pdf'])
})

test('Bates numbering: the log and file names match the printed numbers when characters are replaced', async () => {
  const files = [pdfFile(await blankPages(2), 'a.pdf')]
  const result = await batesNumbering.run(files, specValues(batesNumbering, { prefix: 'ŁÓDŹ-', digits: 3, rename: true }))
  const printed = (await pageTexts(result.outputs[0].data)).map(p => p[0].str)
  assert.deepEqual(printed, ['LÓDZ-001', 'LÓDZ-002'])
  assert.deepEqual(result.table.rows, [['a.pdf', '2', 'LÓDZ-001', 'LÓDZ-002']])
  assert.equal(result.outputs[0].name, 'LÓDZ-001-LÓDZ-002.pdf')
  assert.equal(result.stats[2].value, 'LÓDZ-001 – LÓDZ-002')
  assert.match(result.note, /replaced: Ł Ź/)
})

test('a row is shared: texts that fit keep their width, the others share what is left', () => {
  // Alone in its row, a text may use the whole width between the margins.
  assert.deepEqual(rowShares({ left: 500 }, 300, 10), { left: 300, center: 300, right: 300 })
  assert.deepEqual(rowShares({ center: 500 }, 300, 10), { left: 300, center: 300, right: 300 })
  // Left and right: 290 pt between them once the 10 pt gap is kept, so half is 145.
  assert.deepEqual(rowShares({ left: 100, right: 50 }, 300, 10), { left: 100, center: 0, right: 190 })
  assert.deepEqual(rowShares({ left: 400, right: 50 }, 300, 10), { left: 240, center: 0, right: 50 })
  assert.deepEqual(rowShares({ left: 400, right: 200 }, 300, 10), { left: 145, center: 0, right: 145 })
  // With a centre text: two gaps leave 280 pt, a third is 93.33; the sides stay equal around the centre.
  assert.deepEqual(rowShares({ left: 300, center: 60, right: 20 }, 300, 10), { left: 110, center: 60, right: 110 })
  assert.deepEqual(rowShares({ left: 50, center: 400, right: 80 }, 300, 10), { left: 80, center: 120, right: 80 })
  const thirds = rowShares({ left: 200, center: 200, right: 200 }, 300, 10)
  for (const share of Object.values(thirds)) assert.ok(Math.abs(share - 280 / 3) < 1e-9)
  // Whatever the widths, the shares and gaps of the texts that are drawn fit in the row.
  for (const widths of [{ left: 1, center: 999, right: 0 }, { left: 999, center: 1, right: 999 }, { left: 0, center: 50, right: 999 }, { left: 999, right: 1 }]) {
    const shares = rowShares(widths, 300, 10)
    if (widths.center) assert.ok(2 * Math.max(widths.left ? shares.left : 0, widths.right ? shares.right : 0) + shares.center + 20 <= 300 + 1e-9, JSON.stringify(widths))
    else assert.ok(shares.left + shares.right + 10 <= 300 + 1e-9, JSON.stringify(widths))
  }
  // Rows are shared separately; with no room between the margins nothing is limited.
  const lines = [{ position: 'top-left', width: 400 }, { position: 'top-right', width: 50 }, { position: 'bottom-center', width: 500 }, { position: 'middle-left', width: 20 }]
  assert.deepEqual(lineLimits(lines, 300, 10), [240, 50, 300, 300])
  assert.deepEqual(lineLimits(lines, 0, 10), [Infinity, Infinity, Infinity, Infinity])
})

test('fitting a text: smaller type, then (when asked) cut short with an ellipsis', async () => {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica)
  // "Hello" in Helvetica is 2278/1000 em: 22.78 pt at 10 pt, 9.112 pt at the smallest size (4 pt).
  assert.deepEqual(fitText(font, 'Hello', 10, 50), { text: 'Hello', size: 10, width: 22.78, cut: false })
  const half = fitText(font, 'Hello', 10, 11.39)
  assert.ok(Math.abs(half.size - 5) < 1e-9 && Math.abs(half.width - 11.39) < 1e-9 && !half.cut)
  assert.deepEqual(fitText(font, 'Hello', 10, 4), { text: 'Hello', size: 4, width: 9.112, cut: false }, 'never below 4 pt')
  // Cut: "He…" is (722 + 556 + 1000) / 1000 em = 9.112 pt at 4 pt; "Hel…" would be 10 pt.
  // ("He\u2026" is as wide as "Hello", so it is never the answer here.)
  assert.deepEqual(fitText(font, 'Hello', 10, 9, { cut: true }), { text: 'H\u2026', size: 4, width: 6.888, cut: true }, '"H" and the ellipsis: 6.888 pt')
  // 9.5 pt is enough at 4.17 pt, so nothing is cut even when cutting is allowed.
  const small = fitText(font, 'Hello', 10, 9.5, { cut: true })
  assert.ok(small.text === 'Hello' && !small.cut && Math.abs(small.size - (10 * 9.5) / 22.78) < 1e-9)
  assert.equal(fitText(font, 'Hello world', 10, 15, { cut: true }).text, 'Hello\u2026', 'no space before the ellipsis')
  assert.deepEqual(fitText(font, 'Hello', 10, 3, { cut: true }), { text: '', size: 4, width: 0, cut: true }, 'not even the ellipsis fits')
  assert.equal(fitText(font, 'Hello', 10, 50, { cut: true }).cut, false)
})

/** Text items of the first page with their boxes [x, x + width] (unrotated pages only). */
async function textBoxes(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise
  try {
    const page = await doc.getPage(1)
    const { items } = await page.getTextContent()
    return items.filter(it => it.str.trim()).map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], size: Math.hypot(it.transform[2], it.transform[3]), width: it.width }))
  } finally {
    await doc.destroy()
  }
}

test('header and footer: long texts on the same line share it and never overlap', async () => {
  const input = await makePdf([{ blank: true, width: 595, height: 842 }])
  const long = {
    headerLeft: 'Quarterly results for the northern region',
    headerCenter: 'Strictly confidential, do not forward or print',
    headerRight: 'Prepared by the finance team on {date}',
    footerLeft: 'Short', footerCenter: 'Page {page} of {pages}', footerRight: 'A rather long footer text on the right-hand side of every single page',
  }
  const result = await headerFooter.run([pdfFile(input)], specValues(headerFooter, long))
  assert.equal(result.note, undefined, 'nothing had to be cut')
  const boxes = await textBoxes(result.outputs[0].data)
  assert.equal(boxes.length, 6)
  for (const row of [boxes.filter(b => b.y > 421), boxes.filter(b => b.y < 421)]) {
    assert.equal(row.length, 3)
    row.sort((a, b) => a.x - b.x)
    near(row[0].x, MM12, 0.01)
    // pdf-lib measures with kerning but draws without it, so right-aligned and centred text can
    // be a fraction of a point off (as before); the gaps leave room for that.
    near(row[2].x + row[2].width, 595 - MM12, 2)
    for (let i = 1; i < row.length; i++) assert.ok(row[i].x - (row[i - 1].x + row[i - 1].width) >= 8, `"${row[i - 1].str}" and "${row[i].str}" keep a gap`)
    for (const box of row) assert.ok(box.size >= 4 - 1e-9 && box.size <= 10 + 1e-9)
    near(row[1].x + row[1].width / 2, 297.5, 2)
  }
  const header = boxes.filter(b => b.y > 421)
  assert.ok(header.every(b => b.size < 10), 'the three header texts were set smaller')
  const footer = boxes.filter(b => b.y < 421)
  assert.deepEqual(footer.filter(b => b.size === 10).map(b => b.str).sort(), ['Page 1 of 1', 'Short'], 'short texts keep their size')
  assert.ok(footer.find(b => b.str.startsWith('A rather')).size < 10, 'the long one is set smaller')

  // Far too long for a small page even at 4 pt: cut short with an ellipsis, still apart, and the note says so.
  const tiny = await makePdf([{ blank: true }])
  const words = 'word '.repeat(80)
  const cut = await headerFooter.run([pdfFile(tiny)], specValues(headerFooter, { headerLeft: words, headerCenter: words, headerRight: words, footerCenter: '' }))
  assert.match(cut.note, /cut short/)
  const cutBoxes = (await textBoxes(cut.outputs[0].data)).sort((a, b) => a.x - b.x)
  assert.equal(cutBoxes.length, 3)
  for (const box of cutBoxes) assert.ok(box.str.endsWith('\u2026') && box.size === 4, box.str)
  for (let i = 1; i < 3; i++) assert.ok(cutBoxes[i].x >= cutBoxes[i - 1].x + cutBoxes[i - 1].width, 'no overlap')
  assert.ok(cutBoxes[2].x + cutBoxes[2].width <= 300 - MM12 + 0.6)
})

test('header and footer form: three columns, left, centre and right in order; box tools show their unit', async () => {
  assert.equal(headerFooter.columns, 3)
  assert.deepEqual(headerFooter.options.slice(0, 6).map(o => o.key), ['headerLeft', 'headerCenter', 'headerRight', 'footerLeft', 'footerCenter', 'footerRight'])
  assert.ok(headerFooter.options.slice(0, 6).every(o => !o.wide))
  assert.match(watermarkPdf.notes[0], /opacity you choose/)
  assert.doesNotMatch(watermarkPdf.notes[0], /see-through on top of the page, so the content stays readable/)
  const { cropPdf, addMargins, resizePdf } = await import('./pdf-pages-boxes.js')
  for (const [spec, keys] of [[cropPdf, ['top', 'bottom', 'left', 'right']], [addMargins, ['top', 'bottom', 'left', 'right']], [resizePdf, ['width', 'height']]]) {
    for (const key of keys) {
      const option = spec.options.find(o => o.key === key)
      assert.deepEqual(['mm', 'in', 'pt'].map(unit => option.unit({ ...specValues(spec), unit })), ['mm', 'in', 'pt'])
      assert.equal(option.unit(specValues(spec)), 'mm')
      assert.equal(option.unit({}), 'mm')
    }
  }
})
