import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crc32 as zlibCrc32 } from 'node:zlib'
import {
  splitName, extensionOf, basename, dirname, isHiddenPath, isSystemFile, naturalCompare, formatDateTime, formatDate,
  exactBytes, toHex, hexString, hexDump, crc32, sha256Hex, readSlice, entropy, csvField, toCsv, kindOf, safeSegment,
} from './files-util.js'

test('names split into stem and extension', () => {
  assert.deepEqual(splitName('photo.final.JPG'), { stem: 'photo.final', ext: 'JPG' })
  assert.deepEqual(splitName('.bashrc'), { stem: '.bashrc', ext: '' })
  assert.deepEqual(splitName('README'), { stem: 'README', ext: '' })
  assert.deepEqual(splitName('trailing.'), { stem: 'trailing.', ext: '' })
  assert.deepEqual(splitName('archive.tar.gz'), { stem: 'archive.tar', ext: 'gz' })
  assert.deepEqual(splitName(''), { stem: '', ext: '' })
  assert.equal(extensionOf('a/b/Photo.JPEG'), 'jpeg')
  assert.equal(extensionOf('folder.v2/README'), '')
})

test('paths', () => {
  assert.equal(basename('a/b/c.txt'), 'c.txt')
  assert.equal(basename('c.txt'), 'c.txt')
  assert.equal(dirname('a/b/c.txt'), 'a/b')
  assert.equal(dirname('c.txt'), '')
  assert.equal(isHiddenPath('.git/config'), true)
  assert.equal(isHiddenPath('src/.env'), true)
  assert.equal(isHiddenPath('src/app.js'), false)
  assert.equal(isSystemFile('Photos/Thumbs.db'), true)
  assert.equal(isSystemFile('.DS_Store'), true)
  assert.equal(isSystemFile('desktop.ini.txt'), false)
})

test('natural order puts 2 before 10 and ignores case', () => {
  assert.deepEqual(['file10.txt', 'File2.txt', 'file1.txt'].sort(naturalCompare), ['file1.txt', 'File2.txt', 'file10.txt'])
  assert.ok(naturalCompare('a', 'A') !== 0, 'stable order for names that differ only in case')
})

test('dates are written in local time with a fixed format', () => {
  const ms = new Date(2024, 0, 2, 13, 45, 7).getTime()
  assert.equal(formatDateTime(ms), '2024-01-02 13:45')
  assert.equal(formatDateTime(ms, { seconds: true }), '2024-01-02 13:45:07')
  assert.equal(formatDate(ms), '2024-01-02')
  assert.equal(formatDateTime(0), '—')
  assert.equal(formatDateTime(NaN), '—')
  assert.equal(formatDate(undefined), '')
  assert.equal(exactBytes(1234567), '1,234,567 bytes')
  assert.equal(exactBytes(1), '1 byte')
})

test('hex helpers', () => {
  assert.equal(toHex(new Uint8Array([0, 15, 255])), '00 0F FF')
  assert.equal(toHex(new Uint8Array([171, 205]), ''), 'ABCD')
  assert.equal(hexString(new Uint8Array([171, 205])), 'abcd')
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x41])
  const dump = hexDump(bytes).split('\n')
  assert.equal(dump.length, 2)
  assert.equal(dump[0], '00000000  89 50 4E 47 0D 0A 1A 0A 00 00 00 0D 49 48 44 52  .PNG........IHDR')
  assert.equal(dump[1], `00000010  41${' '.repeat(45)}  A`)
  assert.match(hexDump(new Uint8Array([1, 2]), { start: 32, marks: new Set([33]) }), /^00000020  01 \[02\]/)
})

test('CRC-32 matches zlib, also when continued over chunks', () => {
  const data = new TextEncoder().encode('123456789')
  assert.equal(crc32(data), 0xcbf43926)
  assert.equal(crc32(new Uint8Array()), 0)
  const big = new Uint8Array(100000).map((_, i) => (i * 31) & 255)
  assert.equal(crc32(big), zlibCrc32(big))
  assert.equal(crc32(big.subarray(50000), crc32(big.subarray(0, 50000))), zlibCrc32(big))
})

test('SHA-256 of known inputs', async () => {
  assert.equal(await sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(await sha256Hex(new Uint8Array()), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.deepEqual([...await readSlice(new Blob(['hello']), 1, 3)], [101, 108])
})

test('entropy: one repeated byte is 0 bits, all 256 values equally often is 8 bits', () => {
  assert.equal(entropy(new Uint8Array(1000)), 0)
  assert.equal(entropy(new Uint8Array(512).map((_, i) => i & 255)), 8)
  assert.equal(entropy(new Uint8Array([0, 1, 0, 1])), 1)
  assert.equal(entropy(new Uint8Array()), 0)
})

test('CSV fields are quoted when needed and formulas are defused', () => {
  assert.equal(csvField('plain'), 'plain')
  assert.equal(csvField('a,b'), '"a,b"')
  assert.equal(csvField('say "hi"'), '"say ""hi"""')
  assert.equal(csvField('two\nlines'), '"two\nlines"')
  assert.equal(csvField('=SUM(A1)'), "'=SUM(A1)")
  assert.equal(csvField('@cmd'), "'@cmd")
  assert.equal(csvField('-12.5'), '-12.5')
  assert.equal(csvField(-3), '-3')
  assert.equal(csvField(' padded'), '" padded"')
  assert.equal(csvField(null), '')
  assert.equal(toCsv([['a', 1], ['b,c', 2]]), 'a,1\r\n"b,c",2\r\n')
  assert.equal(toCsv([['café', '東京']], { bom: true }), '\uFEFFcafé,東京\r\n', 'a byte order mark only when asked for')
})

test('file kinds by extension', () => {
  assert.equal(kindOf('IMG_0001.HEIC'), 'Images')
  assert.equal(kindOf('song.flac'), 'Audio')
  assert.equal(kindOf('clip.mkv'), 'Video')
  assert.equal(kindOf('report.pdf'), 'Documents')
  assert.equal(kindOf('backup.7z'), 'Archives')
  assert.equal(kindOf('main.rs'), 'Code')
  assert.equal(kindOf('noextension'), 'Other')
})

test('unsafe file names are made valid everywhere', () => {
  assert.equal(safeSegment('a:b?c*.txt'), 'a_b_c_.txt')
  assert.equal(safeSegment('name. . '), 'name')
  assert.equal(safeSegment('CON'), '_CON')
  assert.equal(safeSegment('com1.txt'), '_com1.txt')
  assert.equal(safeSegment('console.txt'), 'console.txt')
  assert.equal(safeSegment('tab\there'), 'tabhere')
  assert.equal(safeSegment('back\\slash/slash'), 'back_slash_slash')
  assert.equal(safeSegment(''), '_')
  assert.equal(safeSegment('...'), '_')
  const long = safeSegment(`${'x'.repeat(300)}.jpeg`)
  assert.equal(long.length, 255)
  assert.ok(long.endsWith('.jpeg'))
  assert.equal(safeSegment('héllo wörld.txt'), 'héllo wörld.txt')
})
