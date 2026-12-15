import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { imageInfo, zipEntryCount, countBreaks, finishBreaks, lineEndingLabel, entropyLabel, fileInfoViewer, HASH_LIMIT } from './file-info.js'
import { specValues } from '../util.js'

const u16le = n => [n & 255, n >> 8]
const u16be = n => [n >> 8, n & 255]
const u32le = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]
const u32be = n => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]
const ascii = s => Array.from(s, c => c.charCodeAt(0))
const b = (...parts) => new Uint8Array(parts.flat())

const PNG = b([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], u32be(13), ascii('IHDR'), u32be(640), u32be(480), [8, 6, 0, 0, 0], u32be(0), u32be(0), ascii('IEND'), u32be(0xae426082))

const rowsOf = result => Object.fromEntries(result.table.rows)

test('image sizes are read from the headers', () => {
  assert.deepEqual(imageInfo(PNG, 'png'), { width: 640, height: 480, notes: ['8-bit', 'RGB colour with transparency'] })
  const gif = b(ascii('GIF89a'), u16le(320), u16le(200), [0xf7, 0, 0], new Array(20).fill(0), ascii('NETSCAPE2.0'))
  assert.deepEqual(imageInfo(gif, 'gif'), { width: 320, height: 200, notes: ['animated'] })
  const jpeg = b([0xff, 0xd8], [0xff, 0xe0], u16be(16), ascii('JFIF'), [0], new Array(9).fill(0), [0xff, 0xc2], u16be(17), [8], u16be(480), u16be(640), [3], new Array(9).fill(0))
  assert.deepEqual(imageInfo(jpeg, 'jpeg'), { width: 640, height: 480, notes: ['colour', 'progressive'] })
  const vp8 = b(ascii('RIFF'), u32le(100), ascii('WEBPVP8 '), u32le(80), [0x50, 0x2a, 0x00], [0x9d, 0x01, 0x2a], u16le(400), u16le(300))
  assert.deepEqual(imageInfo(vp8, 'webp'), { width: 400, height: 300, notes: ['lossy'] })
  const vp8l = b(ascii('RIFF'), u32le(100), ascii('WEBPVP8L'), u32le(80), [0x2f], u32le(399 | (299 << 14)))
  assert.deepEqual(imageInfo(vp8l, 'webp'), { width: 400, height: 300, notes: ['lossless'] })
  const vp8x = b(ascii('RIFF'), u32le(100), ascii('WEBPVP8X'), u32le(10), [0x12, 0, 0, 0], [0xff, 0x03, 0x00], [0xff, 0x02, 0x00])
  assert.deepEqual(imageInfo(vp8x, 'webp'), { width: 1024, height: 768, notes: ['animated', 'with transparency'] })
  const bmp = b(ascii('BM'), u32le(0), u32le(0), u32le(54), u32le(40), u32le(100), u32le(-50 >>> 0), u16le(1), u16le(24))
  assert.deepEqual(imageInfo(bmp, 'bmp'), { width: 100, height: 50, notes: ['24-bit'] })
  const ico = b([0, 0, 1, 0], u16le(2), [16, 16, 0, 0], new Array(12).fill(0), [0, 0, 0, 0], new Array(12).fill(0))
  assert.deepEqual(imageInfo(ico, 'ico'), { width: 256, height: 256, notes: ['2 sizes inside, largest shown'] })
  assert.equal(imageInfo(new Uint8Array(10), 'png'), null)
  assert.equal(imageInfo(PNG, 'pdf'), null)
})

test('the number of items in a ZIP comes from its end record', async () => {
  const zip = new JSZip()
  zip.file('a.txt', 'a')
  zip.file('b/c.txt', 'c')
  const data = await zip.generateAsync({ type: 'uint8array' })
  assert.equal(zipEntryCount(data), '3', 'two files and the folder b/')
  assert.equal(zipEntryCount(new Uint8Array(100)), null)
})

test('line breaks of every kind are counted, also across chunks', () => {
  const enc = new TextEncoder()
  assert.deepEqual(finishBreaks(countBreaks(enc.encode('a\r\nb\nc\rd')), 8), { crlf: 1, lf: 1, cr: 1, lines: 4 })
  assert.equal(finishBreaks(countBreaks(enc.encode('one\ntwo\n')), 8).lines, 2)
  assert.equal(finishBreaks(countBreaks(enc.encode('no break')), 8).lines, 1)
  assert.equal(finishBreaks(countBreaks(new Uint8Array()), 0).lines, 0)
  const state = countBreaks(enc.encode('a\r'))
  countBreaks(enc.encode('\nb\r'), state)
  assert.deepEqual(finishBreaks(state, 5), { crlf: 1, lf: 0, cr: 1, lines: 2 })
  assert.equal(lineEndingLabel({ crlf: 3, lf: 0, cr: 0 }), 'Windows (CRLF)')
  assert.equal(lineEndingLabel({ crlf: 0, lf: 2, cr: 0 }), 'Unix and macOS (LF)')
  assert.equal(lineEndingLabel({ crlf: 2, lf: 1, cr: 0 }), 'Mixed: 2 Windows (CRLF), 1 Unix and macOS (LF)')
  assert.equal(lineEndingLabel({ crlf: 0, lf: 0, cr: 0 }), 'No line breaks')
})

test('entropy readings in words', () => {
  assert.equal(entropyLabel(7.99), 'looks compressed or encrypted')
  assert.equal(entropyLabel(6.2), 'dense binary data')
  assert.equal(entropyLabel(4.5), 'typical of text or structured data')
  assert.equal(entropyLabel(0.2), 'very repetitive')
})

test('a text file: encoding, lines, endings and SHA-256', async () => {
  const text = 'first line\nsecond line\nthird line\n'
  const file = new File([text], 'notes.txt', { type: 'text/plain', lastModified: new Date(2024, 4, 6, 7, 8, 9).getTime() })
  const result = await fileInfoViewer.run([file], specValues(fileInfoViewer))
  const rows = rowsOf(result)
  assert.equal(rows['File name'], 'notes.txt')
  assert.equal(rows.Size, '34 bytes (34 B)')
  assert.equal(rows['Detected format'], 'Plain text (judged from the content)')
  assert.equal(rows['Extension check'], 'Matches')
  assert.equal(rows['Text encoding'], 'ASCII')
  assert.equal(rows.Lines, '3')
  assert.equal(rows['Line endings'], 'Unix and macOS (LF)')
  assert.equal(rows['Last modified'], '2024-05-06 07:08:09')
  assert.equal(rows['SHA-256'], createHash('sha256').update(text).digest('hex'))
  assert.deepEqual(result.stats.map(s => s.label), ['Size', 'Format', 'Extension', 'Modified'])
  assert.match(result.text, /^00000000  66 69 72 73 74 20 6C 69 6E 65 0A/)
  assert.equal(result.textLabel, 'First 34 B as hex')
})

test('a PNG with the wrong extension: real format, image size and a mismatch', async () => {
  const result = await fileInfoViewer.run([new File([PNG], 'picture.jpg', { type: 'image/jpeg' })], specValues(fileInfoViewer, { hash: false, dump: 0 }))
  const rows = rowsOf(result)
  assert.equal(rows['Type given by your browser'], 'image/jpeg')
  assert.equal(rows['Detected format'], 'PNG image')
  assert.equal(rows['MIME type of the content'], 'image/png')
  assert.equal(rows['Extension check'], 'Mismatch: usually .png')
  assert.equal(rows['Image size'], '640 × 480 pixels (8-bit, RGB colour with transparency)')
  assert.equal(rows['SHA-256'], undefined)
  assert.equal(result.text, undefined)
  assert.equal(result.stats[2].value, 'Does not match')
})

test('a large text file has its lines counted past the first megabyte', async () => {
  const text = 'line\n'.repeat(300000)
  const result = await fileInfoViewer.run([new File([text], 'big.log')], specValues(fileInfoViewer, { hash: false }))
  const rows = rowsOf(result)
  assert.equal(rows.Lines, '300,000')
  assert.ok(Object.keys(rows).includes('Byte entropy (first 1 MB)'))
})

test('very large files skip the checksum and say so; empty files are handled', async () => {
  const size = HASH_LIMIT + 1
  const huge = { name: 'disk.img', size, type: '', lastModified: 0, slice: (start, end) => new Blob([new Uint8Array(Math.max(0, Math.min(end, size) - start))]) }
  const result = await fileInfoViewer.run([huge], specValues(fileInfoViewer))
  assert.match(result.note, /only calculated for files up to 256 MB/)
  assert.equal(rowsOf(result)['Detected format'], 'Not recognised')
  assert.equal(rowsOf(result)['Last modified'], '—')
  const empty = await fileInfoViewer.run([new File([], 'empty.txt')], specValues(fileInfoViewer))
  assert.equal(rowsOf(empty)['Detected format'], 'Empty file')
  assert.equal(rowsOf(empty)['Extension check'], 'Empty file')
  assert.equal(rowsOf(empty)['SHA-256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(empty.text, undefined)
  assert.deepEqual(await fileInfoViewer.run([], specValues(fileInfoViewer)), { error: 'Add a file to inspect.' })
})
