import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import {
  detectType, detectFile, extensionVerdict, verdictLabel, zipNames, zipMimetype, ftypBrands, sniffText, textFormat,
  withExtension, SIGNATURES, fileTypeChecker,
} from './file-type.js'
import { specValues } from '../util.js'

const enc = new TextEncoder()

/** Builds bytes from parts: 'hex:89 50', plain text, arrays of numbers or Uint8Arrays. */
function bytes(...parts) {
  const out = []
  for (const part of parts) {
    if (typeof part === 'string' && part.startsWith('hex:')) out.push(...part.slice(4).trim().split(/\s+/).map(h => parseInt(h, 16)))
    else if (typeof part === 'string') out.push(...Array.from(part, c => c.charCodeAt(0)))
    else out.push(...part)
  }
  return new Uint8Array(out)
}

/** A zero-filled buffer with parts placed at offsets: place(64, [0, 'MZ'], [60, [0x80, 0, 0, 0]]). */
function place(length, ...pieces) {
  const out = new Uint8Array(length)
  for (const [offset, ...parts] of pieces) out.set(bytes(...parts), offset)
  return out
}

const zeros = n => new Array(n).fill(0)
const u32le = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]
const u32be = n => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]
const utf16 = text => Array.from(text).flatMap(c => [c.charCodeAt(0), 0])
const id = (head, ctx) => detectType(head, ctx)?.id ?? null

function ftyp(major, ...compatible) {
  const size = 16 + compatible.length * 4
  return bytes(u32be(size), 'ftyp', major, zeros(4), ...compatible, zeros(16))
}

async function zipOf(files) {
  const zip = new JSZip()
  for (const [name, content, opts] of files) zip.file(name, content, opts)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

test('every signature has an id, name, MIME type and extensions', () => {
  const ids = new Set()
  for (const sig of SIGNATURES) {
    assert.ok(sig.id && !ids.has(sig.id), `unique id ${sig.id}`)
    ids.add(sig.id)
    assert.ok(sig.name && sig.mime.includes('/') && sig.exts.length && sig.exts.every(e => /^[a-z0-9]+$/.test(e)), sig.id)
  }
})

test('images', () => {
  assert.equal(id(bytes('hex:89 50 4E 47 0D 0A 1A 0A', u32be(13), 'IHDR', zeros(13), u32be(0), 'IDAT')), 'png')
  assert.equal(id(bytes('hex:89 50 4E 47 0D 0A 1A 0A', u32be(13), 'IHDR', zeros(17), u32be(8), 'acTL', zeros(8), 'IDAT')), 'apng')
  assert.equal(id(bytes('hex:FF D8 FF E0 00 10', 'JFIF')), 'jpeg')
  assert.equal(id(bytes('GIF89a', zeros(10))), 'gif')
  assert.equal(id(bytes('GIF87a', zeros(10))), 'gif')
  assert.equal(id(bytes('RIFF', u32le(100), 'WEBPVP8 ', zeros(20))), 'webp')
  assert.equal(id(place(60, [0, 'BM'], [14, u32le(40)])), 'bmp')
  assert.equal(id(bytes('hex:00 00 01 00 01 00 10 10 00 00')), 'ico')
  assert.equal(id(bytes('hex:00 00 02 00 01 00 20 20 00 00')), 'cur')
  assert.equal(id(bytes('hex:49 49 2A 00 08 00 00 00', zeros(10))), 'tiff')
  assert.equal(id(bytes('hex:4D 4D 00 2A 00 00 00 08', zeros(10))), 'tiff')
  assert.equal(id(bytes('hex:49 49 2A 00 10 00 00 00', 'CR', zeros(10))), 'cr2')
  assert.equal(id(bytes('8BPS', 'hex:00 01', zeros(20))), 'psd')
  assert.equal(id(bytes('8BPS', 'hex:00 02', zeros(20))), 'psb')
  assert.equal(id(bytes('qoif', zeros(10))), 'qoi')
})

test('a few bytes that merely look like a signature are not enough', () => {
  assert.equal(id(enc.encode('BM is someone’s initials, not a bitmap')), 'text')
  assert.equal(id(enc.encode('MZ is a postcode prefix, not a program')), 'text')
  assert.equal(id(enc.encode('MAC address list:\n00:11:22')), 'text')
})

test('ISO media boxes are told apart by brand', () => {
  assert.equal(id(ftyp('heic', 'mif1', 'heic')), 'heic')
  assert.equal(id(ftyp('avif', 'mif1', 'avif')), 'avif')
  assert.equal(id(ftyp('mif1', 'avif', 'miaf')), 'avif')
  assert.equal(id(ftyp('mif1', 'heic')), 'heic')
  assert.equal(id(ftyp('mif1', 'miaf')), 'heif')
  assert.equal(id(ftyp('isom', 'iso2', 'mp41')), 'mp4')
  assert.equal(id(ftyp('qt  ', 'qt  ')), 'mov')
  assert.equal(id(ftyp('M4A ', 'isom')), 'm4a')
  assert.equal(id(ftyp('3gp4', 'isom')), '3gp')
  assert.equal(id(ftyp('crx ', 'isom')), 'cr3')
  assert.deepEqual(ftypBrands(ftyp('isom', 'mp41')), { major: 'isom', brands: ['isom', 'mp41'] })
  assert.equal(ftypBrands(bytes(u32be(4), 'ftypisom')), null)
})

test('audio and video', () => {
  assert.equal(id(bytes('ID3', 'hex:03 00 00 00 00 00 00', zeros(20))), 'mp3')
  assert.equal(id(bytes('hex:FF FB 90 64', zeros(20))), 'mp3')
  assert.equal(id(bytes('hex:FF FD 90 64', zeros(20))), 'mpeg-audio')
  assert.equal(id(bytes('hex:FF F1 50 80', zeros(20))), 'aac')
  assert.equal(id(bytes('fLaC', zeros(20))), 'flac')
  // An ID3 tag (10 + 5 bytes) in front of FLAC audio.
  assert.equal(id(bytes('ID3', 'hex:03 00 00 00 00 00 05', zeros(5), 'fLaC', zeros(10))), 'flac-id3')
  assert.equal(id(bytes('RIFF', u32le(100), 'WAVEfmt ', zeros(20))), 'wav')
  assert.equal(id(bytes('RIFF', u32le(100), 'AVI LIST', zeros(20))), 'avi')
  const oggPage = (packet) => bytes('OggS', zeros(22), [1, packet.length], packet, zeros(8))
  assert.equal(id(oggPage(bytes('OpusHead', zeros(11)))), 'opus')
  assert.equal(id(oggPage(bytes([1], 'vorbis', zeros(23)))), 'vorbis')
  assert.equal(id(oggPage(bytes([0x80], 'theora', zeros(20)))), 'theora')
  assert.equal(id(oggPage(bytes('unknown codec'))), 'ogg')
  assert.equal(id(bytes('hex:1A 45 DF A3 9F 42 86 81 01 42 82 84', 'webm', zeros(10))), 'webm')
  assert.equal(id(bytes('hex:1A 45 DF A3 9F 42 86 81 01 42 82 88', 'matroska', zeros(10))), 'mkv')
  assert.equal(id(bytes('MThd', 'hex:00 00 00 06', zeros(6))), 'midi')
  assert.equal(id(bytes('FORM', u32be(100), 'AIFF', zeros(10))), 'aiff')
  assert.equal(id(bytes('FLV', [1, 5], zeros(10))), 'flv')
  assert.equal(id(bytes('hex:00 00 01 BA 44 00', zeros(10))), 'mpeg-ps')
  const ts = new Uint8Array(564)
  ts[0] = ts[188] = ts[376] = 0x47
  assert.equal(id(ts), 'mpeg-ts')
  assert.equal(id(bytes('hex:30 26 B2 75 8E 66 CF 11 A6 D9 00 AA 00 62 CE 6C', zeros(10))), 'asf')
})

test('documents, including old Office files told apart by their stream names', () => {
  assert.equal(id(enc.encode('%PDF-1.7\n%âã\n1 0 obj')), 'pdf')
  assert.equal(id(bytes('junk before the header\n', '%PDF-1.4\n')), 'pdf')
  const ole = name => place(2048, [0, 'hex:D0 CF 11 E0 A1 B1 1A E1'], [1024, utf16(name)])
  assert.equal(id(ole('WordDocument')), 'doc')
  assert.equal(id(ole('Workbook')), 'xls')
  assert.equal(id(ole('PowerPoint Document')), 'ppt')
  assert.equal(id(ole('EncryptedPackage')), 'ooxml-encrypted')
  assert.equal(id(ole('SomethingElse')), 'ole')
  assert.equal(id(enc.encode('{\\rtf1\\ansi Hello}')), 'rtf')
  assert.equal(id(enc.encode('%!PS-Adobe-3.0\n')), 'postscript')
})

test('ZIP-based formats are recognised from the names inside', async () => {
  const plain = await zipOf([['notes.txt', 'hello']])
  assert.equal(id(plain), 'zip')
  assert.deepEqual(zipNames(plain), ['notes.txt'])
  const docx = await zipOf([['[Content_Types].xml', '<Types/>'], ['_rels/.rels', '<Relationships/>'], ['word/document.xml', '<w:document/>']])
  assert.equal(id(docx), 'docx')
  assert.equal(id(await zipOf([['[Content_Types].xml', '<Types/>'], ['xl/workbook.xml', '<workbook/>']])), 'xlsx')
  assert.equal(id(await zipOf([['[Content_Types].xml', '<Types/>'], ['ppt/presentation.xml', '<p/>']])), 'pptx')
  const epub = await zipOf([['mimetype', 'application/epub+zip', { compression: 'STORE' }], ['META-INF/container.xml', '<container/>']])
  assert.equal(zipMimetype(epub), 'application/epub+zip')
  assert.equal(id(epub), 'epub')
  assert.equal(id(await zipOf([['mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' }], ['content.xml', '<x/>']])), 'odt')
  assert.equal(id(await zipOf([['mimetype', 'application/vnd.oasis.opendocument.spreadsheet', { compression: 'STORE' }]])), 'ods')
  assert.equal(id(await zipOf([['META-INF/MANIFEST.MF', 'Manifest-Version: 1.0'], ['App.class', 'x']])), 'jar')
  assert.equal(id(await zipOf([['AndroidManifest.xml', 'x'], ['classes.dex', 'x'], ['META-INF/MANIFEST.MF', 'x']])), 'apk')
  // A large ZIP: the names are found in the central directory at the end.
  const tailOnly = await zipOf([['big.bin', new Uint8Array(200000).map((_, i) => (i * 7919) & 255)], ['word/document.xml', '<w/>']])
  const head = tailOnly.subarray(0, 64 * 1024)
  const tail = tailOnly.subarray(tailOnly.length - 64 * 1024)
  assert.equal(id(head, { tail, size: tailOnly.length }), 'docx')
})

test('archives, disk images and programs', () => {
  assert.equal(id(bytes('hex:52 61 72 21 1A 07 01 00', zeros(10))), 'rar')
  assert.equal(id(bytes('hex:52 61 72 21 1A 07 00', zeros(10))), 'rar')
  assert.equal(id(bytes('hex:37 7A BC AF 27 1C 00 04', zeros(10))), '7z')
  assert.equal(id(bytes('hex:1F 8B 08 00', zeros(10))), 'gzip')
  assert.equal(id(bytes('BZh9', zeros(10))), 'bzip2')
  assert.equal(id(bytes('hex:FD 37 7A 58 5A 00', zeros(10))), 'xz')
  assert.equal(id(bytes('hex:28 B5 2F FD', zeros(10))), 'zstd')
  assert.equal(id(place(1024, [0, 'file.txt'], [257, 'ustar\u000000'])), 'tar')
  assert.equal(id(place(40000, [32769, 'CD001'])), 'iso')
  assert.equal(id(place(4096, [0, 'hex:78 01 73 0D'], [4096 - 512, 'koly'])), 'dmg')
  assert.equal(id(bytes('!<arch>\ndebian-binary   ', zeros(10))), 'deb')
  assert.equal(id(bytes('MSCF', zeros(20))), 'cab')
  const pe = (characteristics) => place(512, [0, 'MZ'], [0x3c, u32le(0x80)], [0x80, 'PE', zeros(2), zeros(18), [characteristics & 255, characteristics >> 8]])
  assert.equal(id(pe(0x0102)), 'exe')
  assert.equal(id(pe(0x2102)), 'dll')
  assert.equal(id(bytes('hex:7F 45 4C 46 02 01 01 00', zeros(20))), 'elf')
  assert.equal(id(bytes('hex:CF FA ED FE 0C 00 00 01', zeros(20))), 'macho')
  assert.equal(id(bytes('hex:CA FE BA BE 00 00 00 34', zeros(20))), 'class')
  assert.equal(id(bytes('hex:CA FE BA BE 00 00 00 02', zeros(20))), 'macho-fat')
  assert.equal(id(bytes('hex:00 61 73 6D 01 00 00 00')), 'wasm')
  assert.equal(id(bytes('SQLite format 3', [0], zeros(20))), 'sqlite')
  assert.equal(id(bytes('PAR1', zeros(20))), 'parquet')
})

test('fonts', () => {
  assert.equal(id(bytes('wOF2', zeros(20))), 'woff2')
  assert.equal(id(bytes('wOFF', zeros(20))), 'woff')
  assert.equal(id(bytes('OTTO', zeros(20))), 'otf')
  assert.equal(id(bytes('hex:00 01 00 00 00 0A 00 80 00 03 00 20', zeros(20))), 'ttf')
  assert.equal(id(bytes('hex:00 01 00 00 00 0A 00 81 00 03 00 20', zeros(20))), null, 'a wrong table header is not a font')
})

test('text: encodings', () => {
  assert.equal(detectType(enc.encode('plain ascii\n')).encoding, 'ASCII')
  assert.equal(detectType(enc.encode('café — naïve')).encoding, 'UTF-8')
  assert.equal(detectType(bytes('hex:EF BB BF', 'with bom')).encoding, 'UTF-8 with BOM')
  const utf16le = detectType(bytes('hex:FF FE', utf16('{"a": 1}')))
  assert.equal(utf16le.encoding, 'UTF-16 LE (BOM)')
  assert.equal(utf16le.id, 'text-json')
  assert.equal(detectType(bytes('hex:FE FF 00 68 00 69')).encoding, 'UTF-16 BE (BOM)')
  assert.match(detectType(bytes('caf', [0xe9], ' cr', [0xe8], 'me')).encoding, /Legacy 8-bit/)
  assert.equal(detectType(bytes('text', [0], 'with a NUL')), null, 'a NUL byte means binary')
  assert.equal(sniffText(bytes([1, 2, 3, 4, 5, 6], 'abc')), null, 'many control bytes mean binary')
  // A UTF-8 character cut in half at the end of a partial read is still text.
  assert.equal(sniffText(enc.encode('abé').subarray(0, 3), { complete: false }).encoding, 'ASCII')
})

test('text: formats guessed from the content', () => {
  const t = s => detectType(enc.encode(s)).id
  assert.equal(t('{"name": "Filezard", "tools": [1, 2]}'), 'text-json')
  assert.equal(t('{"a":1}\n{"a":2}\n'), 'text-jsonl')
  assert.equal(t('{ not json at all'), 'text')
  assert.equal(t('<?xml version="1.0"?>\n<note><to>Tove</to></note>'), 'text-xml')
  assert.equal(t('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'text-svg')
  assert.equal(t('<!-- logo -->\n<svg viewBox="0 0 1 1"></svg>'), 'text-svg')
  assert.equal(t('<!DOCTYPE html>\n<html><body>Hi</body></html>'), 'text-html')
  assert.equal(t('<?xml version="1.0"?><rss version="2.0"></rss>'), 'text-rss')
  assert.equal(detectType(enc.encode('#!/usr/bin/env python3\nprint(1)\n')).name, 'Python script')
  assert.equal(detectType(enc.encode('#!/bin/bash\necho hi\n')).name, 'Shell script')
  assert.equal(detectType(enc.encode('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n')).name, 'Certificate (PEM)')
  assert.equal(detectType(enc.encode('-----BEGIN PRIVATE KEY-----\nMIIE\n')).name, 'Private key (PEM)')
  assert.equal(t('BEGIN:VCARD\r\nVERSION:3.0\r\nEND:VCARD\r\n'), 'text-vcf')
  assert.equal(t('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'), 'text-ics')
  assert.equal(t('1\n00:00:01,000 --> 00:00:02,500\nHello\n'), 'text-srt')
  assert.equal(t('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n'), 'text-vtt')
  assert.equal(t('Just some notes.\nSecond line.'), 'text')
  assert.equal(textFormat('{"a": [1, 2', { complete: false }).guess, true)
})

test('extension verdicts', () => {
  const png = detectType(bytes('hex:89 50 4E 47 0D 0A 1A 0A', zeros(20)))
  const zip = { ...SIGNATURES.find(s => s.id === 'zip') }
  const tiff = { ...SIGNATURES.find(s => s.id === 'tiff') }
  const text = detectType(enc.encode('hello'))
  const elf = detectType(bytes('hex:7F 45 4C 46 02 01 01 00', zeros(20)))
  assert.deepEqual(extensionVerdict('photo.jpg', png), { status: 'mismatch', ext: 'jpg', suggested: 'png' })
  assert.equal(extensionVerdict('photo.PNG', png).status, 'match')
  assert.deepEqual(extensionVerdict('scan', png), { status: 'none', ext: '', suggested: 'png' })
  assert.equal(extensionVerdict('report.docx', zip).status, 'container')
  assert.equal(extensionVerdict('IMG_0001.NEF', tiff).status, 'container')
  assert.equal(extensionVerdict('notes.txt', text).status, 'match')
  assert.equal(extensionVerdict('table.csv', text).status, 'match')
  assert.equal(extensionVerdict('README', text).status, 'match')
  assert.equal(extensionVerdict('script.weird', text).status, 'text')
  assert.deepEqual(extensionVerdict('fake.png', text), { status: 'mismatch', ext: 'png', suggested: 'txt' })
  assert.equal(extensionVerdict('program', elf).status, 'match')
  assert.equal(extensionVerdict('empty.txt', null, 0).status, 'empty')
  assert.equal(extensionVerdict('mystery.bin', null).status, 'unknown')
  assert.equal(verdictLabel(extensionVerdict('photo.jpg', png), png), 'Mismatch: usually .png')
  assert.equal(verdictLabel(extensionVerdict('report.docx', zip), zip), 'OK (ZIP-based format)')
  assert.equal(withExtension('photo.jpg', 'png'), 'photo.png')
  assert.equal(withExtension('scan', 'pdf'), 'scan.pdf')
})

test('detectFile reads the head and the tail of a Blob', async () => {
  const data = await zipOf([['big.bin', new Uint8Array(300000).map((_, i) => (i * 7919) & 255)], ['xl/workbook.xml', '<w/>']])
  const { type } = await detectFile(new Blob([data]))
  assert.equal(type.id, 'xlsx')
})

test('File Type Checker reports each file and offers correctly named copies', async () => {
  const pngBytes = bytes('hex:89 50 4E 47 0D 0A 1A 0A', u32be(13), 'IHDR', zeros(20))
  const files = [
    new File([pngBytes], 'holiday.jpg'),
    new File(['Shopping list\nMilk\n'], 'list.txt'),
    new File([], 'empty.dat'),
    new File([new Uint8Array([0, 1, 2, 3, 0, 9, 8, 7])], 'mystery.bin'),
    new File([pngBytes], 'scan'),
  ]
  const seen = []
  const result = await fileTypeChecker.run(files, specValues(fileTypeChecker), { progress: f => seen.push(f) })
  assert.deepEqual(result.stats.map(s => s.value), ['5', '3', '1'])
  assert.deepEqual(result.table.columns, ['File', 'Extension', 'Detected as', 'MIME type', 'Verdict'])
  assert.deepEqual(result.table.rows[0], ['holiday.jpg', '.jpg', 'PNG image', 'image/png', 'Mismatch: usually .png'])
  assert.deepEqual(result.table.rows[1], ['list.txt', '.txt', 'Plain text', 'text/plain', 'Matches'])
  assert.equal(result.table.rows[2][4], 'Empty file')
  assert.deepEqual(result.table.rows[3].slice(2), ['Not recognised', '—', 'Unknown format'])
  assert.equal(result.table.rows[4][4], 'No extension (usually .png)')
  assert.deepEqual(result.outputs.map(o => o.name), ['holiday.png', 'scan.png'])
  assert.equal(result.outputs[0].data, files[0], 'the copy is the same bytes, not re-encoded')
  assert.match(result.note, /1 file has an extension that does not match its content/)
  assert.match(result.note, /Not recognised/)
  assert.ok(seen.every(f => f >= 0 && f <= 1))
  assert.deepEqual(await fileTypeChecker.run([], specValues(fileTypeChecker)), { error: 'Add at least one file.' })
})
