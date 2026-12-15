import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { specValues } from '../util.js'
import {
  keptPages, oddEvenPages, reversedPages, duplicatedPages, interleavedPages,
  deletePages, extractPages, extractOddEven, reversePages, duplicatePages, interleavePages,
} from './pdf-pages-organize.js'
import { makePdf, pdfFile, pageLabels, bytesInclude, brokenParentPdf } from './pdf-pages-fixtures.js'

const labelled = (n, prefix = 'P') => makePdf(Array.from({ length: n }, (_, i) => ({ label: `${prefix}${i + 1}`, marker: `${prefix}-MARK-${i + 1}` })))
const flat = labels => labels.map(page => page.join(' '))

test('page orders', () => {
  assert.deepEqual(keptPages(5, [1, 3]), [0, 2, 4])
  assert.deepEqual(oddEvenPages(5, 'odd'), [0, 2, 4])
  assert.deepEqual(oddEvenPages(5, 'even'), [1, 3])
  assert.deepEqual(oddEvenPages(1, 'even'), [])
  assert.deepEqual(reversedPages(4), [3, 2, 1, 0])
  assert.deepEqual(duplicatedPages(3, [0, 1, 2], 2, 'after'), [0, 0, 1, 1, 2, 2])
  assert.deepEqual(duplicatedPages(3, [0, 1, 2], 3, 'set'), [0, 1, 2, 0, 1, 2, 0, 1, 2])
  assert.deepEqual(duplicatedPages(3, [0, 2], 2, 'after'), [0, 0, 1, 2, 2])
  assert.deepEqual(duplicatedPages(3, [1], 3, 'set'), [0, 1, 2, 1, 1])
  assert.deepEqual(duplicatedPages(2, [0, 1], 1, 'after'), [0, 1], 'one copy is just the original')
})

test('interleaving: alternation, leftovers, reversed backs and chunks', () => {
  const show = list => list.map(({ set, page }) => `${'AB'[set]}${page + 1}`).join(' ')
  assert.equal(show(interleavedPages(3, 3)), 'A1 B1 A2 B2 A3 B3')
  assert.equal(show(interleavedPages(4, 2)), 'A1 B1 A2 B2 A3 A4')
  assert.equal(show(interleavedPages(1, 3)), 'A1 B1 B2 B3')
  assert.equal(show(interleavedPages(3, 3, { reverseSecond: true })), 'A1 B3 A2 B2 A3 B1')
  assert.equal(show(interleavedPages(4, 4, { chunk: 2 })), 'A1 A2 B1 B2 A3 A4 B3 B4')
  assert.equal(show(interleavedPages(0, 2)), 'B1 B2')
})

test('delete pages: removes them from the file and reports it', async () => {
  const input = await labelled(6)
  const result = await deletePages.run([pdfFile(input, 'report.pdf')], specValues(deletePages, { pages: '2, 4-5' }))
  assert.equal(result.error, undefined)
  const [out] = result.outputs
  assert.equal(out.name, 'report-pages-deleted.pdf')
  assert.equal(out.type, 'application/pdf')
  assert.deepEqual(flat(await pageLabels(out.data)), ['P1', 'P3', 'P6'])
  assert.equal(bytesInclude(out.data, 'P-MARK-4'), false)
  assert.equal(result.note, 'Deleted pages 2, 4–5.')
  assert.equal(result.stats.find(s => s.label === 'Pages left').value, '3')
})

test('delete pages: refuses to delete everything and explains bad input', async () => {
  const input = await labelled(3)
  assert.match((await deletePages.run([pdfFile(input)], specValues(deletePages, { pages: '1-3' }))).error, /delete all 3 pages/)
  assert.match((await deletePages.run([pdfFile(input)], specValues(deletePages, { pages: '' }))).error, /Enter the pages/)
  assert.match((await deletePages.run([pdfFile(input)], specValues(deletePages, { pages: '7' }))).error, /no page 7/)
  assert.match((await deletePages.run([pdfFile(new TextEncoder().encode('not a pdf'), 'x.pdf')], specValues(deletePages, { pages: '1' }))).error, /is not a PDF/)
})

test('page tools accept PDFs whose pages name the wrong /Parent, as PDF readers do', async () => {
  const deleted = await deletePages.run([pdfFile(brokenParentPdf(3), 'helper.pdf')], specValues(deletePages, { pages: '2' }))
  assert.equal(deleted.error, undefined)
  assert.deepEqual(flat(await pageLabels(deleted.outputs[0].data)), ['Page 1', 'Page 3'])
  const reversed = await reversePages.run([pdfFile(brokenParentPdf(3), 'helper.pdf')], specValues(reversePages))
  assert.deepEqual(flat(await pageLabels(reversed.outputs[0].data)), ['Page 3', 'Page 2', 'Page 1'])
  // The saved file is well formed: pdf-lib alone can read every page's size again.
  const doc = await PDFDocument.load(deleted.outputs[0].data)
  assert.deepEqual(doc.getPages().map(page => page.getWidth()), [612, 612])
})

test('extract pages: one file in typed order, one per part, one per page', async () => {
  const input = await labelled(8)
  const one = await extractPages.run([pdfFile(input, 'book.pdf')], specValues(extractPages, { pages: '7, 1-3' }))
  assert.equal(one.outputs.length, 1)
  assert.equal(one.outputs[0].name, 'book-extracted.pdf')
  assert.deepEqual(flat(await pageLabels(one.outputs[0].data)), ['P7', 'P1', 'P2', 'P3'])

  const parts = await extractPages.run([pdfFile(input, 'book.pdf')], specValues(extractPages, { pages: '1-2, 5, even', split: 'groups' }))
  assert.deepEqual(parts.outputs.map(o => o.name), ['book-pages-1-2.pdf', 'book-page-5.pdf', 'book-part-3.pdf'])
  assert.deepEqual(flat(await pageLabels(parts.outputs[2].data)), ['P2', 'P4', 'P6', 'P8'])
  assert.equal(bytesInclude(parts.outputs[1].data, 'P-MARK-1'), false, 'other pages are not inside the file')

  const each = await extractPages.run([pdfFile(input, 'book.pdf')], specValues(extractPages, { pages: '3, 1, 3', split: 'each' }))
  assert.deepEqual(each.outputs.map(o => o.name), ['book-page-3.pdf', 'book-page-1.pdf'])
  assert.deepEqual(flat(await pageLabels(each.outputs[0].data)), ['P3'])
})

test('extract odd or even pages: page-order checks', async () => {
  const input = await labelled(5)
  const odd = await extractOddEven.run([pdfFile(input, 'scan.pdf')], specValues(extractOddEven))
  assert.equal(odd.outputs[0].name, 'scan-odd-pages.pdf')
  assert.deepEqual(flat(await pageLabels(odd.outputs[0].data)), ['P1', 'P3', 'P5'])
  const even = await extractOddEven.run([pdfFile(input, 'scan.pdf')], specValues(extractOddEven, { which: 'even' }))
  assert.deepEqual(flat(await pageLabels(even.outputs[0].data)), ['P2', 'P4'])
  const both = await extractOddEven.run([pdfFile(input, 'scan.pdf')], specValues(extractOddEven, { which: 'both' }))
  assert.deepEqual(both.outputs.map(o => o.name), ['scan-odd-pages.pdf', 'scan-even-pages.pdf'])
  assert.deepEqual(flat(await pageLabels(both.outputs[1].data)), ['P2', 'P4'])
  const single = await makePdf([{}])
  assert.match((await extractOddEven.run([pdfFile(single)], specValues(extractOddEven, { which: 'even' }))).error, /only one page/)
})

test('reverse pages', async () => {
  const result = await reversePages.run([pdfFile(await labelled(4), 'a.pdf')], specValues(reversePages))
  assert.equal(result.outputs[0].name, 'a-reversed.pdf')
  assert.deepEqual(flat(await pageLabels(result.outputs[0].data)), ['P4', 'P3', 'P2', 'P1'])
  const one = await reversePages.run([pdfFile(await labelled(1))], specValues(reversePages))
  assert.match(one.note, /only one page/)
})

test('duplicate pages: copies after each page or as sets, for chosen pages', async () => {
  const input = await labelled(3)
  const after = await duplicatePages.run([pdfFile(input)], specValues(duplicatePages))
  assert.deepEqual(flat(await pageLabels(after.outputs[0].data)), ['P1', 'P1', 'P2', 'P2', 'P3', 'P3'])
  const sets = await duplicatePages.run([pdfFile(input)], specValues(duplicatePages, { copies: 3, arrange: 'set' }))
  assert.deepEqual(flat(await pageLabels(sets.outputs[0].data)), ['P1', 'P2', 'P3', 'P1', 'P2', 'P3', 'P1', 'P2', 'P3'])
  const chosen = await duplicatePages.run([pdfFile(input)], specValues(duplicatePages, { scope: 'custom', pageList: '2' }))
  assert.deepEqual(flat(await pageLabels(chosen.outputs[0].data)), ['P1', 'P2', 'P2', 'P3'])
  const last = await duplicatePages.run([pdfFile(input)], specValues(duplicatePages, { scope: 'last', copies: 2 }))
  assert.deepEqual(flat(await pageLabels(last.outputs[0].data)), ['P1', 'P2', 'P3', 'P3'])
  assert.equal(last.stats[1].value, '4')
  const doc = await PDFDocument.load(after.outputs[0].data)
  assert.equal(new Set(doc.getPages().map(p => p.ref)).size, 6, 'each copy is its own page')
})

test('interleave two PDFs, and the two halves of one scan', async () => {
  const fronts = await makePdf([{ label: 'F1' }, { label: 'F3' }, { label: 'F5' }])
  const backs = await makePdf([{ label: 'B6' }, { label: 'B4' }, { label: 'B2' }])
  const files = [pdfFile(fronts, 'fronts.pdf'), pdfFile(backs, 'backs.pdf')]
  const plain = await interleavePages.run(files, specValues(interleavePages))
  assert.equal(plain.outputs[0].name, 'fronts-interleaved.pdf')
  assert.deepEqual(flat(await pageLabels(plain.outputs[0].data)), ['F1', 'B6', 'F3', 'B4', 'F5', 'B2'])
  const duplex = await interleavePages.run(files, specValues(interleavePages, { reverseSecond: true }))
  assert.deepEqual(flat(await pageLabels(duplex.outputs[0].data)), ['F1', 'B2', 'F3', 'B4', 'F5', 'B6'])

  const uneven = await interleavePages.run([pdfFile(await labelled(4, 'A'), 'a.pdf'), pdfFile(await labelled(1, 'B'), 'b.pdf')], specValues(interleavePages, { chunk: 2 }))
  assert.deepEqual(flat(await pageLabels(uneven.outputs[0].data)), ['A1', 'A2', 'B1', 'A3', 'A4'])
  assert.equal(uneven.note, 'a.pdf has 3 more pages than b.pdf; its leftover pages go at the end.')

  const scan = await makePdf(['F1', 'F3', 'F5', 'B6', 'B4', 'B2'].map(label => ({ label })))
  const halves = await interleavePages.run([pdfFile(scan, 'scan.pdf')], specValues(interleavePages, { mode: 'halves', reverseSecond: true }))
  assert.deepEqual(flat(await pageLabels(halves.outputs[0].data)), ['F1', 'B2', 'F3', 'B4', 'F5', 'B6'])
  const odd = await interleavePages.run([pdfFile(await labelled(5))], specValues(interleavePages, { mode: 'halves' }))
  assert.deepEqual(flat(await pageLabels(odd.outputs[0].data)), ['P1', 'P4', 'P2', 'P5', 'P3'])
  assert.match(odd.note, /odd number of pages/)

  assert.match((await interleavePages.run([pdfFile(fronts)], specValues(interleavePages))).error, /Add a second PDF/)
})
