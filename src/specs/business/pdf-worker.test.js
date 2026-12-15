import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { holdPdfWorker, openPdf, closePdf, currentPdfWorker } from './pdf-worker.js'

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

async function pdfBytes(pages) {
  const pdf = await PDFDocument.create()
  for (let i = 0; i < pages; i++) pdf.addPage([200, 200])
  return pdf.save()
}

const open = async bytes => {
  const task = openPdf(pdfjs, { data: bytes.slice(), verbosity: 0, isEvalSupported: false })
  return { task, doc: await task.promise }
}

test('documents opened one after another share one worker, which outlives each document', async () => {
  const release = holdPdfWorker()
  const one = await open(await pdfBytes(1))
  const worker = currentPdfWorker()
  assert.ok(worker instanceof pdfjs.PDFWorker)
  assert.equal(one.doc.numPages, 1)
  assert.equal(one.task._worker, null, 'the document does not own the worker')
  await closePdf(one.task)
  assert.equal(worker.destroyed, false, 'closing a document keeps the worker')
  const two = await open(await pdfBytes(3))
  assert.equal(currentPdfWorker(), worker, 'the next document reuses it')
  assert.equal(two.doc.numPages, 3)
  await closePdf(two.task)
  release()
  await settle()
  assert.equal(worker.destroyed, true, 'stopped when the last preview closes')
  assert.equal(currentPdfWorker(), null)
})

test('the worker waits for documents that are still open', async () => {
  const release = holdPdfWorker()
  const { task } = await open(await pdfBytes(1))
  const worker = currentPdfWorker()
  release()
  await settle()
  assert.equal(worker.destroyed, false, 'a document is still open')
  await closePdf(task)
  assert.equal(worker.destroyed, true)
  assert.equal(currentPdfWorker(), null)
})

test('closing a document while it loads cancels it and keeps the worker for the next one', async () => {
  const release = holdPdfWorker()
  const bytes = await pdfBytes(2)
  const first = openPdf(pdfjs, { data: bytes.slice(), verbosity: 0 })
  const worker = currentPdfWorker()
  const closed = closePdf(first)
  await assert.rejects(first.promise)
  await closed
  assert.equal(worker.destroyed, false)
  const { task, doc } = await open(bytes)
  assert.equal(currentPdfWorker(), worker)
  assert.equal(doc.numPages, 2)
  await closePdf(task)
  release()
  await settle()
  assert.equal(currentPdfWorker(), null)
})

test('two previews hold the worker until both close; releasing twice changes nothing', async () => {
  const a = holdPdfWorker()
  const b = holdPdfWorker()
  const { task } = await open(await pdfBytes(1))
  await closePdf(task)
  const worker = currentPdfWorker()
  a()
  a()
  await settle()
  assert.equal(worker.destroyed, false, 'the second preview still holds it')
  b()
  await settle()
  assert.equal(worker.destroyed, true)
})

test('a preview that closes and opens again in the same moment keeps the worker', async () => {
  const release = holdPdfWorker()
  const { task } = await open(await pdfBytes(1))
  await closePdf(task)
  const worker = currentPdfWorker()
  release()
  const again = holdPdfWorker() // React development mode runs effects twice like this
  await settle()
  assert.equal(worker.destroyed, false)
  again()
  await settle()
  assert.equal(worker.destroyed, true)
})

test('a stopped worker is replaced by a new one', async () => {
  const release = holdPdfWorker()
  const first = await open(await pdfBytes(1))
  const old = currentPdfWorker()
  await closePdf(first.task)
  old.destroy()
  const second = await open(await pdfBytes(1))
  assert.notEqual(currentPdfWorker(), old)
  assert.equal(second.doc.numPages, 1)
  await closePdf(second.task)
  release()
  await settle()
  assert.equal(currentPdfWorker(), null)
})
