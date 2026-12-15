import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues } from '../util.js'
import { parsePageRange, itemsToLines, linesToParagraphs, pageText, pdfToText, pdfWordCounter, readPdfText } from './pdf-convert-text.js'
import { useNodeEngines, textPdf, fileOf, nodeQpdf, qpdfTransform } from './pdf-convert-fixtures.js'

useNodeEngines()

const run = (spec, bytes, overrides = {}, name = 'notes.pdf') => spec.run([fileOf(bytes, name)], specValues(spec, overrides), { progress: () => {} })
const stat = (result, label) => result.stats.find(s => s.label === label)?.value

test('page ranges', () => {
  assert.deepEqual(parsePageRange('', 3), { pages: [1, 2, 3] })
  assert.deepEqual(parsePageRange('1-3, 5', 10), { pages: [1, 2, 3, 5] })
  assert.deepEqual(parsePageRange('8-', 10), { pages: [8, 9, 10] })
  assert.deepEqual(parsePageRange('-2', 10), { pages: [1, 2] })
  assert.deepEqual(parsePageRange('2 to 4; 4', 10), { pages: [2, 3, 4] })
  assert.deepEqual(parsePageRange('5–6', 10), { pages: [5, 6] })
  assert.deepEqual(parsePageRange('3-20', 4), { pages: [3, 4] })
  assert.match(parsePageRange('abc', 4).error, /"abc" is not a page/)
  assert.match(parsePageRange('5-2', 9).error, /goes backwards; write it as 2-5/)
  assert.match(parsePageRange('0', 9).error, /numbered from 1/)
  assert.match(parsePageRange('7-9', 3).error, /has 3 pages; none of those pages exist/)
})

const item = (str, x, y, { size = 12, width = str.length * 6, eol = false } = {}) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, hasEOL: eol })

test('items become lines at pdf.js line ends', () => {
  const lines = itemsToLines([item('Hello', 10, 700), item(' world', 40, 700, { eol: true }), item('', 10, 680, { eol: true }), item('Next', 10, 660)])
  assert.deepEqual(lines.map(l => l.text), ['Hello world', '', 'Next'])
  assert.equal(lines[0].y, 700)
  assert.equal(lines[0].size, 12)
  assert.deepEqual(itemsToLines([]), [])
  assert.deepEqual(itemsToLines([{ type: 'beginMarkedContent' }]), [])
})

test('text on another line starts a new line even without a pdf.js line end (text inside a form XObject)', async () => {
  // pdf.js gives no line end where text goes into a form XObject, so "Before the form" and the
  // form's "Inside a form" came out as one line: "Before the formInside a form".
  const lines = itemsToLines([item('Before the form', 50, 550), item('Inside a form', 310, 150), item('E = mc', 10, 100), item('2', 46, 104, { size: 8, eol: true })])
  assert.deepEqual(lines.map(l => l.text), ['Before the form', 'Inside a form', 'E = mc2'])
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const inner = await PDFDocument.create()
  inner.addPage([200, 100]).drawText('Inside a form', { x: 10, y: 50, size: 12, font: await inner.embedFont(StandardFonts.Courier) })
  const [embedded] = await doc.embedPdf(await inner.save())
  const page = doc.addPage([400, 600])
  page.drawText('Before the form', { x: 50, y: 550, size: 12, font })
  page.drawPage(embedded, { x: 100, y: 100 })
  const result = await run(pdfToText, await doc.save(), { layout: 'lines', separator: 'none' })
  assert.equal(result.text, 'Before the form\n\nInside a form')
  assert.equal(stat(result, 'Words'), '6')
})

test('lines join into paragraphs; gaps, bullets and short lines end them; hyphenated words are rejoined', () => {
  const L = (text, y, { x = 10, right = 400, size = 12 } = {}) => ({ text, x, y, size, right })
  const paragraphs = linesToParagraphs([
    L('The first paragraph runs across', 700),
    L('two lines and splits a com-', 686),
    L('pound word.', 672, { right: 100 }),
    L('A new paragraph after a short line.', 658, { right: 250 }),
    L('After a bigger gap.', 620),
    L('• a bullet', 606),
    L('• another bullet', 592),
    L('Big heading', 560, { size: 20 }),
    L('Body again', 540),
  ])
  assert.deepEqual(paragraphs, [
    'The first paragraph runs across two lines and splits a compound word.',
    'A new paragraph after a short line.',
    'After a bigger gap.',
    '• a bullet',
    '• another bullet',
    'Big heading',
    'Body again',
  ])
  assert.deepEqual(linesToParagraphs([]), [])
  assert.equal(pageText([L('a', 700), L('', 690), L('b', 686), L('c', 640)], 'lines'), 'a\nb\n\nc')
})

test('PDF to text keeps pages apart and joins wrapped lines', async () => {
  const pdf = await textPdf([
    'This sentence is wrapped onto\na second line by the layout.\n\nA new paragraph.',
    'Page two says hello.',
  ])
  const result = await run(pdfToText, pdf)
  assert.equal(result.error, undefined)
  assert.equal(result.text, '--- Page 1 ---\n\nThis sentence is wrapped onto a second line by the layout.\n\nA new paragraph.\n\n--- Page 2 ---\n\nPage two says hello.')
  assert.equal(result.textFilename, 'notes.txt')
  assert.equal(stat(result, 'Pages read'), '2 of 2')
  assert.equal(stat(result, 'Words'), '18')

  const lines = await run(pdfToText, pdf, { layout: 'lines', separator: 'blank' })
  assert.equal(lines.text, 'This sentence is wrapped onto\na second line by the layout.\n\nA new paragraph.\n\nPage two says hello.')
  const ff = await run(pdfToText, pdf, { separator: 'formfeed' })
  assert.match(ff.text, /layout\.\n\nA new paragraph\.\n\fPage two/)
  const one = await run(pdfToText, pdf, { pages: '2' })
  assert.equal(one.text, '--- Page 2 ---\n\nPage two says hello.')
  assert.match((await run(pdfToText, pdf, { pages: '9' })).error, /none of those pages exist/)
})

test('pages without text are reported, and a scan-only PDF gives a plain error', async () => {
  const pdf = await textPdf(['Words here.', '', 'More words.'])
  const result = await run(pdfToText, pdf)
  assert.match(result.note, /Page 2 has no text to copy/)
  const blank = await run(pdfToText, await textPdf(['', '']))
  assert.match(blank.error, /No text was found on any page/)
})

test('encrypted PDFs: restricted ones are read, password-protected ones are explained', async () => {
  const pdf = await textPdf(['Restricted but readable.'])
  const restricted = await qpdfTransform(pdf, ['--encrypt', '--owner-password=o', '--bits=256', '--extract=n', '--'])
  assert.match((await run(pdfToText, restricted)).text, /Restricted but readable\./)
  const locked = await nodeQpdf().encryptPdf(pdf, { userPassword: 'pw1234' })
  // These tools have no password field, so the message says what to do (as the inspectors do).
  assert.match((await run(pdfToText, locked)).error, /needs a password to open\. Unlock it first with the Unlock PDF tool/)
  assert.match((await run(pdfWordCounter, locked)).error, /Unlock it first with the Unlock PDF tool/)
  assert.match((await run(pdfToText, new TextEncoder().encode('not a pdf'))).error, /not a PDF/)
})

test('unicode text comes through', async () => {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([300, 100]).drawText('Café – déjà vu €5', { x: 10, y: 50, size: 12, font })
  const result = await run(pdfToText, await doc.save())
  assert.match(result.text, /Café – déjà vu €5/)
})

test('word counter: totals, per page and reading time', async () => {
  const pdf = await textPdf(['One two three. Four five!', 'Six seven eight nine ten.', ''])
  const result = await run(pdfWordCounter, pdf)
  assert.equal(stat(result, 'Words'), '10')
  assert.equal(stat(result, 'Sentences'), '3')
  assert.equal(stat(result, 'Pages counted'), '3 of 3')
  assert.equal(stat(result, 'Words per page'), '3')
  assert.deepEqual(result.table.rows.map(r => r.slice(0, 2)), [['1', '5'], ['2', '5'], ['3', '0']])
  assert.match(result.note, /Page 3 has no text/)
  const some = await run(pdfWordCounter, pdf, { pages: '2' })
  assert.equal(stat(some, 'Words'), '5')
})

test('a long document is read page by page and can be stopped', async () => {
  const pages = Array.from({ length: 40 }, (_, i) => `Page ${i + 1} text.`)
  const pdf = await textPdf(pages)
  const seen = []
  const result = await pdfWordCounter.run([fileOf(pdf)], specValues(pdfWordCounter), { progress: f => seen.push(f) })
  assert.equal(stat(result, 'Words'), '120')
  assert.ok(seen.length >= 40)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(readPdfText(pdf, { signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(await pdfWordCounter.run([fileOf(pdf)], specValues(pdfWordCounter), { signal: controller.signal }), {})
})
