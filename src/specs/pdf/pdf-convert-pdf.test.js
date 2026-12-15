import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import {
  headerVersion, readEncryptionInfo, permissionsFromP, loadPdf, formatPdfDate, decodeStream, StreamTooLargeError,
  StreamDecodeError, reachableRefs, removeUnreachable, revisionCount, isLinearized, textOf, rectOf,
} from './pdf-convert-pdf.js'
import { useNodeEngines, textPdf, qpdfTransform, nodeQpdf } from './pdf-convert-fixtures.js'

useNodeEngines()

test('header version', () => {
  assert.equal(headerVersion(new TextEncoder().encode('%PDF-1.4\n%abc')), '1.4')
  assert.equal(headerVersion(new TextEncoder().encode('junk\n%PDF-2.0\n')), '2.0')
  assert.equal(headerVersion(new TextEncoder().encode('hello')), null)
})

test('a plain PDF has no encryption; a restricted one is described without its password', async () => {
  const plain = await textPdf(['Hello'])
  assert.equal(readEncryptionInfo(plain), null)
  const restricted = await qpdfTransform(plain, ['--encrypt', '--owner-password=owner', '--bits=256', '--print=none', '--extract=n', '--'])
  const info = readEncryptionInfo(restricted)
  assert.equal(info.method, 'AES-256')
  assert.equal(info.R, 6)
  const perms = permissionsFromP(info.P)
  assert.equal(perms.print, 'none')
  assert.equal(perms.copy, false)
  assert.equal(perms.modify, true)
  const rc4 = await qpdfTransform(plain, ['--allow-weak-crypto', '--encrypt', '--owner-password=o', '--bits=128', '--use-aes=n', '--'])
  assert.equal(readEncryptionInfo(rc4).method, 'RC4 128-bit')
  const aes128 = await qpdfTransform(plain, ['--encrypt', '--owner-password=o', '--bits=128', '--use-aes=y', '--'])
  assert.equal(readEncryptionInfo(aes128).method, 'AES-128')
})

test('permission bits', () => {
  assert.deepEqual(permissionsFromP(-4), { print: 'full', modify: true, copy: true, annotate: true, fillForms: true, accessibility: true, assemble: true })
  // Print low only (bit 3 without bit 12), nothing else.
  const p = permissionsFromP(-4 & ~(1 << 11) & ~(1 << 3) & ~(1 << 4) & ~(1 << 5) & ~(1 << 8) & ~(1 << 9) & ~(1 << 10))
  assert.equal(p.print, 'low')
  assert.equal(p.copy, false)
  assert.equal(p.assemble, false)
  assert.equal(permissionsFromP(undefined), null)
})

test('loading decrypts files that open without a password and refuses ones that need one', async () => {
  const plain = await textPdf(['One', 'Two', 'Three'])
  const restricted = await qpdfTransform(plain, ['--encrypt', '--owner-password=owner', '--bits=256', '--print=none', '--'])
  const loaded = await loadPdf(restricted)
  assert.equal(loaded.doc.getPageCount(), 3)
  assert.equal(loaded.encryption.method, 'AES-256')

  const locked = await nodeQpdf().encryptPdf(plain, { userPassword: 'secret' })
  await assert.rejects(loadPdf(locked), error => error.reason === 'password' && /needs a password/.test(error.message))
  await assert.rejects(loadPdf(new TextEncoder().encode('not a pdf at all')), error => error.reason === 'invalid')
  await assert.rejects(loadPdf(new Uint8Array()), error => error.reason === 'invalid')
})

test('dates keep the time zone written in the file', () => {
  assert.equal(formatPdfDate("D:20240501134500+02'00'"), '2024-05-01 13:45:00 +02:00')
  assert.equal(formatPdfDate('D:20240501134500Z'), '2024-05-01 13:45:00 UTC')
  assert.equal(formatPdfDate("D:19991231235959-08'00"), '1999-12-31 23:59:59 -08:00')
  assert.equal(formatPdfDate('D:2024'), '2024-01-01')
  assert.equal(formatPdfDate('20240102'), '2024-01-02')
  assert.equal(formatPdfDate('yesterday'), 'yesterday')
  assert.equal(formatPdfDate(''), '')
})

test('streams are unpacked up to a limit', async () => {
  const doc = await PDFDocument.create()
  const big = new Uint8Array(3 * 1024 * 1024)
  const flate = doc.context.flateStream(big)
  const raw = doc.context.register(flate)
  const bytes = await doc.save()
  const re = await PDFDocument.load(bytes)
  const stream = re.context.lookup(raw)
  assert.equal((await decodeStream(re, stream)).length, big.length)
  await assert.rejects(decodeStream(re, stream, { limit: 1024 * 1024 }), StreamTooLargeError)

  const jpeg = re.context.stream(new Uint8Array([1, 2, 3]), { Filter: 'DCTDecode' })
  await assert.rejects(decodeStream(re, jpeg), StreamDecodeError)
  const plain = re.context.stream(new Uint8Array([65, 66]), {})
  assert.deepEqual([...await decodeStream(re, re.context.lookup(re.context.register(plain)))], [65, 66])
})

test('damaged Flate data falls back to the tolerant decoder', async () => {
  const doc = await PDFDocument.create()
  const packed = deflateSync(Buffer.from('BT /F1 12 Tf (Hello) Tj ET'))
  const broken = packed.subarray(0, packed.length - 4) // checksum cut off
  const ref = doc.context.register(doc.context.stream(broken, { Filter: 'FlateDecode' }))
  const re = await PDFDocument.load(await doc.save())
  const out = new TextDecoder().decode(await decodeStream(re, re.context.lookup(ref)))
  assert.match(out, /Hello/)
})

test('unreachable objects are found and removed', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([100, 100])
  const orphan = doc.context.register(doc.context.obj({ Secret: PDFString.of('left over') }))
  const keep = reachableRefs(doc)
  assert.equal(keep.has(orphan.toString()), false)
  assert.ok(keep.has(doc.context.trailerInfo.Root.toString()))
  assert.equal(removeUnreachable(doc), 1)
  assert.equal(doc.context.lookup(orphan), undefined)
})

test('incremental updates are counted', async () => {
  const base = await textPdf(['Hello'], { useObjectStreams: false })
  assert.equal(revisionCount(base), 1)
  assert.equal(isLinearized(base), false)
  const text = new TextDecoder('latin1').decode(base)
  const startxref = Number(text.match(/startxref\s+(\d+)/)[1])
  const update = `\n99 0 obj\n<< /Title (Old) >>\nendobj\nxref\n0 1\n0000000000 65535 f \n99 1\n${String(base.length + 1).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 100 /Root 1 0 R /Prev ${startxref} >>\nstartxref\n${base.length + 30}\n%%EOF\n`
  const updated = new Uint8Array([...base, ...new TextEncoder().encode(update)])
  assert.equal(revisionCount(updated), 2)
})

test('text, names and rectangles', async () => {
  const doc = await PDFDocument.create()
  assert.equal(textOf(PDFString.of('caf\\351')), 'café')
  assert.equal(textOf(PDFName.of('Hello World')), 'Hello World')
  assert.equal(textOf(doc.context.obj(12)), '12')
  assert.deepEqual(rectOf(doc, doc.context.obj([100, 200, 0, 0])), [0, 0, 100, 200])
  assert.equal(rectOf(doc, doc.context.obj([1, 2, 3])), null)
})
