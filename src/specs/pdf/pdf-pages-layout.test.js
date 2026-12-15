import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFDict, PDFBool } from 'pdf-lib'
import { specValues } from '../util.js'
import { nUpGrid, nUpLayout, nUpCell, nUpSheets, bookletSides, bookletSheet, nUpPages, bookletPages } from './pdf-pages-layout.js'
import { collectGarbage } from './pdf-pages-util.js'
import { makePdf, pdfFile, pageLabels, pageTexts, pageSizes, danglingRefs } from './pdf-pages-fixtures.js'

const A4 = [595.28, 841.89]
const labelled = (n, extra = {}) => makePdf(Array.from({ length: n }, (_, i) => ({ label: `P${i + 1}`, ...extra })))
const near = (actual, expected, tolerance = 1.5) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)

test('N-up grids and the best orientation', () => {
  assert.deepEqual(nUpGrid(2, false), { cols: 1, rows: 2 })
  assert.deepEqual(nUpGrid(2, true), { cols: 2, rows: 1 })
  assert.deepEqual(nUpGrid(6, true), { cols: 3, rows: 2 })
  assert.deepEqual(nUpGrid(16, false), { cols: 4, rows: 4 })
  const two = nUpLayout({ n: 2, sheet: A4, page: A4 })
  assert.deepEqual([two.width, two.height, two.cols, two.rows], [841.89, 595.28, 2, 1], 'two A4 pages go side by side on landscape A4')
  near(two.scale, 0.7071, 0.001)
  const four = nUpLayout({ n: 4, sheet: A4, page: A4 })
  assert.deepEqual([four.width, four.cols, four.rows], [595.28, 2, 2], 'four pages fit best on portrait')
  assert.equal(nUpLayout({ n: 2, sheet: A4, page: A4, orientation: 'portrait' }).rows, 2)
  const cramped = nUpLayout({ n: 16, sheet: A4, page: A4, margin: 300, gap: 50 })
  assert.equal(cramped.scale, 0, 'margins wider than the sheet leave no room')
})

test('N-up cell order and sheets', () => {
  const cells = order => [0, 1, 2, 3].map(k => nUpCell(k, 2, 2, order)).map(({ col, row }) => `${col}${row}`).join(' ')
  assert.equal(cells('rows'), '00 10 01 11')
  assert.equal(cells('columns'), '00 01 10 11')
  assert.equal(cells('rows-rtl'), '10 00 11 01')
  assert.deepEqual(nUpSheets(5, 2), [[0, 1], [2, 3], [4]])
  assert.deepEqual(nUpSheets(4, 4), [[0, 1, 2, 3]])
})

test('booklet order: 8 pages', () => {
  const show = sides => sides.map(({ left, right }) => `${left === null ? '-' : left + 1}|${right === null ? '-' : right + 1}`).join(' ')
  assert.equal(show(bookletSides(8)), '8|1 2|7 6|3 4|5')
  assert.equal(show(bookletSides(16)), '16|1 2|15 14|3 4|13 12|5 6|11 10|7 8|9')
})

test('booklet order: blank padding for 1, 2, 3 and 5 pages', () => {
  const show = sides => sides.map(({ left, right }) => `${left === null ? '-' : left + 1}|${right === null ? '-' : right + 1}`).join(' ')
  assert.equal(show(bookletSides(1)), '-|1 -|-')
  assert.equal(show(bookletSides(2)), '-|1 2|-')
  assert.equal(show(bookletSides(3)), '-|1 2|3')
  assert.equal(show(bookletSides(5)), '-|1 2|- -|3 4|5')
})

test('booklet order: signatures and right-to-left binding', () => {
  const show = sides => sides.map(({ left, right }) => `${left === null ? '-' : left + 1}|${right === null ? '-' : right + 1}`).join(' ')
  assert.equal(show(bookletSides(12, { perBooklet: 8 })), '8|1 2|7 6|3 4|5 12|9 10|11', 'two booklets of 8 and 4 pages')
  assert.equal(show(bookletSides(10, { perBooklet: 8 })), '8|1 2|7 6|3 4|5 -|9 10|-')
  assert.equal(show(bookletSides(4, { binding: 'right' })), '1|4 3|2')
})

test('booklet sheet sizes', () => {
  const a4 = { displayWidth: A4[0], displayHeight: A4[1] }
  assert.deepEqual(bookletSheet('same', a4), [841.89, 595.28])
  assert.deepEqual(bookletSheet('double', a4), [1190.56, 841.89])
  assert.deepEqual(bookletSheet('letter', a4), [792, 612])
})

test('N-up PDF: page order on the sheets for every order option', async () => {
  const input = await labelled(5)
  const two = await nUpPages.run([pdfFile(input, 'notes.pdf')], specValues(nUpPages))
  assert.equal(two.outputs[0].name, 'notes-2-up.pdf')
  assert.deepEqual(await pageLabels(two.outputs[0].data), [['P1', 'P2'], ['P3', 'P4'], ['P5']])
  assert.deepEqual(await pageSizes(two.outputs[0].data), [[400, 300], [400, 300], [400, 300]], 'two 300x400 pages side by side on a landscape sheet of the same size')
  const four = await nUpPages.run([pdfFile(input)], specValues(nUpPages, { perSheet: 4 }))
  assert.deepEqual(await pageLabels(four.outputs[0].data), [['P1', 'P2', 'P3', 'P4'], ['P5']])
  const columns = await nUpPages.run([pdfFile(input)], specValues(nUpPages, { perSheet: 4, order: 'columns' }))
  assert.deepEqual((await pageLabels(columns.outputs[0].data))[0], ['P1', 'P3', 'P2', 'P4'])
  const rtl = await nUpPages.run([pdfFile(input)], specValues(nUpPages, { perSheet: 4, order: 'rows-rtl', paper: 'a4', border: true }))
  assert.deepEqual((await pageLabels(rtl.outputs[0].data))[0], ['P2', 'P1', 'P4', 'P3'])
  assert.deepEqual((await pageSizes(rtl.outputs[0].data))[0], [595.28, 841.89])
  assert.equal(two.stats.find(s => s.label === 'Sheets').value, '3')
})

test('N-up PDF: rotated pages are placed upright, exactly in their cell', async () => {
  const input = await labelled(2, { rotate: 90 })
  const result = await nUpPages.run([pdfFile(input)], specValues(nUpPages))
  const [sheet] = await pageTexts(result.outputs[0].data)
  const p1 = sheet.find(t => t.str === 'P1')
  const p2 = sheet.find(t => t.str === 'P2')
  // Worked out by hand: portrait 300x400 sheet, 5 mm margin, 3 mm gap, pages at 60.5%.
  near(p1.x, 252.9)
  near(p1.y, 20.2)
  near(p2.x, 252.9)
  near(p2.y, 210.3)
})

test('N-up PDF: refuses margins that leave no room', async () => {
  const result = await nUpPages.run([pdfFile(await labelled(2))], specValues(nUpPages, { perSheet: 16, margin: 50, gap: 50 }))
  assert.match(result.error, /no room/)
})

test('N-up PDF: filled-in form fields are printed on the sheets', async () => {
  const input = await makePdf([{ label: 'P1' }, { label: 'P2' }], { fields: [{ name: 'who', value: 'Ada Lovelace', page: 1 }] })
  const result = await nUpPages.run([pdfFile(input)], specValues(nUpPages))
  const [sheet] = await pageTexts(result.outputs[0].data)
  assert.ok(sheet.some(t => t.str === 'Ada Lovelace'), JSON.stringify(sheet))
})

test('N-up and booklet: fields whose look the reader must draw are drawn, with nothing missing or left over', async () => {
  // A filled field with no appearance stream, and NeedAppearances on: the reader is meant to draw it.
  const doc = await PDFDocument.load(await makePdf([{ label: 'P1' }, { label: 'P2' }], { fields: [{ name: 'who', value: 'Grace Hopper', page: 0 }] }))
  doc.getForm().getTextField('who').acroField.getWidgets()[0].dict.delete(PDFName.of('AP'))
  doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).set(PDFName.of('NeedAppearances'), PDFBool.True)
  const input = await doc.save({ updateFieldAppearances: false })
  for (const [spec, options] of [[nUpPages, {}], [bookletPages, {}]]) {
    const result = await spec.run([pdfFile(input)], specValues(spec, options))
    const out = result.outputs[0].data
    assert.ok((await pageTexts(out)).flat().some(t => t.str === 'Grace Hopper'))
    assert.deepEqual(await danglingRefs(out), [], 'every object the sheets refer to is in the file')
    assert.equal(collectGarbage(await PDFDocument.load(out)), 0, 'no unused copies are left in the file')
  }
})

test('booklet PDF: printed sides in folding order', async () => {
  const result = await bookletPages.run([pdfFile(await labelled(8), 'zine.pdf')], specValues(bookletPages))
  assert.equal(result.outputs[0].name, 'zine-booklet.pdf')
  assert.deepEqual(await pageLabels(result.outputs[0].data), [['P8', 'P1'], ['P2', 'P7'], ['P6', 'P3'], ['P4', 'P5']])
  assert.deepEqual((await pageSizes(result.outputs[0].data))[0], [400, 300])
  assert.equal(result.stats.find(s => s.label === 'Sheets of paper').value, '2')

  const five = await bookletPages.run([pdfFile(await labelled(5))], specValues(bookletPages, { paper: 'double' }))
  assert.deepEqual(await pageLabels(five.outputs[0].data), [['P1'], ['P2'], ['P3'], ['P4', 'P5']])
  assert.deepEqual((await pageSizes(five.outputs[0].data))[0], [600, 400])
  assert.equal(five.stats.find(s => s.label === 'Blank pages added').value, '3')
  // The lone first page sits on the right half, the second on the left.
  const [front, back] = await pageTexts(five.outputs[0].data)
  assert.ok(front[0].x > 300 && back[0].x < 300)

  const rtl = await bookletPages.run([pdfFile(await labelled(4))], specValues(bookletPages, { binding: 'right' }))
  assert.deepEqual(await pageLabels(rtl.outputs[0].data), [['P1', 'P4'], ['P3', 'P2']])
})
