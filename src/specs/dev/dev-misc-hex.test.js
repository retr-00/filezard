import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  HexError, asciiChar, formatOffset, hexRows, hexDumpText, hexColumnWidth, parseHexBytes, encodeText, findBytes, findLastBytes, searchSource,
  parseOffset, inspectBytes, detectSignature, textShare,
} from './dev-misc-hex.js'

const bytes = (...list) => new Uint8Array(list)
const text = s => new TextEncoder().encode(s)

test('ASCII column and offsets', () => {
  assert.equal(asciiChar(0x41), 'A')
  assert.equal(asciiChar(0x20), ' ')
  assert.equal(asciiChar(0x7e), '~')
  assert.equal(asciiChar(0x7f), '.')
  assert.equal(asciiChar(0x0a), '.')
  assert.equal(asciiChar(0xe9), '.')
  assert.equal(formatOffset(255), '000000ff')
  assert.equal(formatOffset(255, { uppercase: true }), '000000FF')
  assert.equal(formatOffset(255, { base: 'dec' }), '00000255')
  assert.equal(formatOffset(0x123456789, { total: 0x200000000 }), '123456789')
  assert.equal(formatOffset(5, { base: 'dec', total: 12345678901 }), '00000000005')
})

test('rows of a page', () => {
  const rows = hexRows(text('Hello, world!\n'), 0x100, { bytesPerRow: 8 })
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], { offset: 0x100, offsetText: '00000100', hex: ['48', '65', '6c', '6c', '6f', '2c', '20', '77'], ascii: 'Hello, w' })
  assert.deepEqual(rows[1], { offset: 0x108, offsetText: '00000108', hex: ['6f', '72', '6c', '64', '21', '0a'], ascii: 'orld!.' })
  assert.deepEqual(hexRows(bytes(0xab), 0, { uppercase: true })[0].hex, ['AB'])
  assert.deepEqual(hexRows(new Uint8Array(0)), [])
})

test('hexdump -C style text', () => {
  assert.equal(hexDumpText(text('Hello world\n')), '00000000  48 65 6c 6c 6f 20 77 6f  72 6c 64 0a              |Hello world.|')
  const full = hexDumpText(new Uint8Array(32).map((_, i) => i + 0x41), 16)
  assert.deepEqual(full.split('\n'), [
    '00000010  41 42 43 44 45 46 47 48  49 4a 4b 4c 4d 4e 4f 50  |ABCDEFGHIJKLMNOP|',
    '00000020  51 52 53 54 55 56 57 58  59 5a 5b 5c 5d 5e 5f 60  |QRSTUVWXYZ[\\]^_`|',
  ])
  const fullRow = hexDumpText(text('abcdefgh'), 0, { bytesPerRow: 8 })
  assert.equal(fullRow, '00000000  61 62 63 64 65 66 67 68  |abcdefgh|')
  const shortRow = hexDumpText(text('ab'), 0, { bytesPerRow: 8 })
  assert.equal(shortRow.indexOf('|'), fullRow.indexOf('|'), 'a short last row keeps the text column aligned')
  assert.ok(shortRow.endsWith('|ab|'))
  const lines = hexDumpText(new Uint8Array(40), 0, { bytesPerRow: 32 }).split('\n')
  assert.equal(lines.length, 2)
  // The hex area is padded, so the lines differ only by the 24 missing text characters.
  assert.equal(lines[0].length, lines[1].length + 24)
})

test('hex byte patterns', () => {
  assert.deepEqual(parseHexBytes('DE AD be ef'), bytes(0xde, 0xad, 0xbe, 0xef))
  assert.deepEqual(parseHexBytes('deadbeef'), bytes(0xde, 0xad, 0xbe, 0xef))
  assert.deepEqual(parseHexBytes('0xDE, 0xAD'), bytes(0xde, 0xad))
  assert.deepEqual(parseHexBytes('de:ad-be_ef'), bytes(0xde, 0xad, 0xbe, 0xef))
  assert.deepEqual(parseHexBytes('\\xde\\xad'), bytes(0xde, 0xad))
  assert.throws(() => parseHexBytes('abc'), /pairs/)
  assert.throws(() => parseHexBytes('zz'), /"z" is not a hex digit/)
  assert.throws(() => parseHexBytes('  '), HexError)
})

test('text encodings', () => {
  assert.deepEqual(encodeText('Aé', 'utf8'), bytes(0x41, 0xc3, 0xa9))
  assert.deepEqual(encodeText('😀', 'utf8'), bytes(0xf0, 0x9f, 0x98, 0x80))
  assert.deepEqual(encodeText('Aé', 'utf16le'), bytes(0x41, 0x00, 0xe9, 0x00))
  assert.deepEqual(encodeText('Aé', 'utf16be'), bytes(0x00, 0x41, 0x00, 0xe9))
  assert.deepEqual(encodeText('😀', 'utf16le'), bytes(0x3d, 0xd8, 0x00, 0xde))
  assert.deepEqual(encodeText('Aé', 'latin1'), bytes(0x41, 0xe9))
  assert.throws(() => encodeText('A€', 'latin1'), /cannot be written in Latin-1/)
  assert.deepEqual(encodeText('', 'utf8'), new Uint8Array(0))
})

test('searching forwards and backwards', () => {
  const hay = text('abcabcabd')
  assert.equal(findBytes(hay, text('abc')), 0)
  assert.equal(findBytes(hay, text('abc'), 1), 3)
  assert.equal(findBytes(hay, text('abd')), 6)
  assert.equal(findBytes(hay, text('abe')), -1)
  assert.equal(findBytes(hay, text('d'), 8), 8)
  assert.equal(findBytes(hay, text('bd'), 9), -1)
  assert.equal(findBytes(hay, new Uint8Array(0)), -1)
  assert.equal(findBytes(text('ab'), text('abc')), -1)
  assert.equal(findLastBytes(hay, text('abc')), 3)
  assert.equal(findLastBytes(hay, text('abc'), 3), 0)
  assert.equal(findLastBytes(hay, text('abc'), 0), -1)
  assert.equal(findLastBytes(hay, text('abd')), 6)
  // Agrees with a slow reference on random data.
  let seed = 3
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed }
  const data = new Uint8Array(3000).map(() => rand() % 4)
  for (let k = 0; k < 200; k++) {
    const needle = new Uint8Array(1 + (rand() % 4)).map(() => rand() % 4)
    const from = rand() % 3000
    let expected = -1
    for (let i = from; i + needle.length <= data.length && expected === -1; i++) if (needle.every((b, j) => data[i + j] === b)) expected = i
    assert.equal(findBytes(data, needle, from), expected)
    let last = -1
    for (let i = Math.min(from - 1, data.length - needle.length); i >= 0 && last === -1; i--) if (needle.every((b, j) => data[i + j] === b)) last = i
    assert.equal(findLastBytes(data, needle, from), last)
  }
})

test('offsets', () => {
  assert.equal(parseOffset('4096'), 4096)
  assert.equal(parseOffset('0x1000'), 4096)
  assert.equal(parseOffset('0X1f'), 31)
  assert.equal(parseOffset('1000h'), 4096)
  assert.equal(parseOffset('ff'), 255)
  assert.equal(parseOffset(' 1_000 '), 1000)
  assert.throws(() => parseOffset('xyz'), /not an offset/)
  assert.throws(() => parseOffset(''), /Enter an offset/)
  assert.throws(() => parseOffset('0xffffffffffffffffff'), /too large/)
})

test('data inspector', () => {
  const data = bytes(0x41, 0xff, 0x00, 0x80, 0x3f, 0xc3, 0xa9, 0x00, 0x01)
  const at = (i, label) => inspectBytes(data, i).find(r => r.label === label).value
  assert.equal(at(0, 'Hex'), '0x41')
  assert.equal(at(0, 'Binary'), '01000001')
  assert.equal(at(0, 'Octal'), '0101')
  assert.equal(at(0, 'Unsigned 8-bit'), '65')
  assert.equal(at(1, 'Signed 8-bit'), '-1')
  assert.equal(at(0, 'Unsigned 16-bit'), '65345 (LE) · 16895 (BE)')
  assert.equal(at(1, 'Signed 16-bit'), '255 (LE) · -256 (BE)')
  assert.equal(at(0, 'Unsigned 32-bit'), '2147548993 (LE) · 1107230848 (BE)')
  const value = (list, label) => inspectBytes(bytes(...list), 0).find(r => r.label === label).value
  // 1.5 is 0x3FC00000 as a 32-bit float and 0x3FF8000000000000 as a 64-bit one.
  assert.match(value([0x00, 0x00, 0xc0, 0x3f], 'Float 32-bit'), /^1\.5 \(LE\) · /)
  assert.match(value([0x3f, 0xc0, 0x00, 0x00], 'Float 32-bit'), / · 1\.5 \(BE\)$/)
  assert.match(value([0, 0, 0, 0, 0, 0, 0xf8, 0x3f], 'Float 64-bit'), /^1\.5 \(LE\) · /)
  assert.match(value([0x3f, 0xf8, 0, 0, 0, 0, 0, 0], 'Float 64-bit'), / · 1\.5 \(BE\)$/)
  assert.equal(value([0x00, 0x00, 0x80, 0x7f], 'Float 32-bit').split(' (LE)')[0], 'Infinity')
  assert.equal(value([1, 0, 0, 0, 0, 0, 0, 0], 'Unsigned 64-bit'), '1 (LE) · 72057594037927936 (BE)')
  assert.equal(value([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], 'Unsigned 64-bit'), '18446744073709551615 (LE) · 18446744073709551615 (BE)')
  assert.equal(at(7, 'Unsigned 32-bit'), '—')
  assert.equal(at(0, 'ASCII'), 'A')
  assert.equal(at(2, 'ASCII'), 'control character 0')
  assert.equal(at(1, 'ASCII'), 'not ASCII')
  assert.equal(at(5, 'UTF-8 character'), 'é (U+00E9), 2 bytes')
  assert.equal(at(6, 'UTF-8 character'), 'not the start of a UTF-8 character')
  assert.equal(at(0, 'UTF-8 character'), 'A (U+0041), 1 byte')
  assert.equal(at(2, 'UTF-8 character'), 'U+0000, 1 byte')
  assert.deepEqual(inspectBytes(data, 99), [])
  const emoji = text('😀')
  assert.equal(inspectBytes(emoji, 0).find(r => r.label === 'UTF-8 character').value, '😀 (U+1F600), 4 bytes')
  assert.equal(inspectBytes(emoji.subarray(0, 3), 0).find(r => r.label === 'UTF-8 character').value, 'not the start of a UTF-8 character')
})

test('file signatures', () => {
  assert.equal(detectSignature(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)), 'PNG image')
  assert.equal(detectSignature(bytes(0xff, 0xd8, 0xff, 0xe0)), 'JPEG image')
  assert.equal(detectSignature(text('%PDF-1.7')), 'PDF document')
  assert.equal(detectSignature(bytes(0x50, 0x4b, 0x03, 0x04)), 'ZIP archive (also DOCX, XLSX, JAR, APK)')
  assert.equal(detectSignature(text('RIFF\0\0\0\0WEBPVP8 ')), 'WebP image')
  assert.equal(detectSignature(text('RIFF\0\0\0\0WAVEfmt ')), 'WAV audio')
  assert.equal(detectSignature(text('\0\0\0\x18ftypmp42')), 'MP4 / QuickTime media')
  assert.equal(detectSignature(bytes(0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0)), 'WebAssembly module')
  assert.equal(detectSignature(bytes(0x7f, 0x45, 0x4c, 0x46)), 'ELF executable (Linux)')
  assert.equal(detectSignature(text('SQLite format 3\0')), 'SQLite database')
  assert.equal(detectSignature(bytes(0xef, 0xbb, 0xbf, 0x41)), 'Text with a UTF-8 byte order mark')
  assert.equal(detectSignature(text('hello')), null)
  assert.equal(detectSignature(new Uint8Array(0)), null)
  assert.equal(detectSignature(text('RIFF')), null)
})

test('hex column width', () => {
  assert.equal(hexColumnWidth(0), 0)
  assert.equal(hexColumnWidth(1), 2)
  assert.equal(hexColumnWidth(8), 23)
  assert.equal(hexColumnWidth(9), 27)
  assert.equal(hexColumnWidth(16), 48)
  assert.equal(hexColumnWidth(32), 98)
  for (const n of [1, 5, 8, 13, 16, 32]) {
    const line = hexDumpText(new Uint8Array(n), 0, { bytesPerRow: n })
    assert.equal(line.length, 8 + 2 + hexColumnWidth(n) + 2 + n + 2)
  }
})

test('searching a source read in chunks', async () => {
  const data = text('..needle....needle...ne|edle..needle')
  const reads = []
  const source = { size: data.length, read: async (a, b) => { reads.push([a, b]); return data.subarray(a, b) } }
  const needle = text('needle')
  const all = []
  for (let i = findBytes(data, needle); i !== -1; i = findBytes(data, needle, i + 1)) all.push(i)
  assert.deepEqual(all, [2, 12, 30])
  const pause = () => Promise.resolve()
  for (const chunkSize of [1, 3, 5, 7, 64]) {
    const options = { chunkSize, pause }
    assert.deepEqual(await searchSource(source, needle, 0, 1, options), { offset: 2, wrapped: false })
    assert.deepEqual(await searchSource(source, needle, 3, 1, options), { offset: 12, wrapped: false })
    assert.deepEqual(await searchSource(source, needle, 13, 1, options), { offset: 30, wrapped: false })
    assert.deepEqual(await searchSource(source, needle, 31, 1, options), { offset: 2, wrapped: true })
    assert.deepEqual(await searchSource(source, needle, 30, -1, options), { offset: 12, wrapped: false })
    assert.deepEqual(await searchSource(source, needle, 12, -1, options), { offset: 2, wrapped: false })
    assert.deepEqual(await searchSource(source, needle, 2, -1, options), { offset: 30, wrapped: true })
    assert.equal(await searchSource(source, text('missing'), 0, 1, options), null)
    assert.equal((await searchSource(source, text('ne|edle'), 0, -1, options)).offset, 21)
  }
  assert.ok(reads.every(([a, b]) => a >= 0 && b <= data.length && a <= b))
  assert.equal(await searchSource(source, new Uint8Array(0), 0, 1), null)
  assert.equal(await searchSource(source, new Uint8Array(data.length + 1), 0, 1), null)
  let progress = 0
  // The default pause really yields to the event loop between chunks.
  await searchSource(source, text('zz'), 0, 1, { chunkSize: 4, onProgress: p => { progress = p } })
  assert.equal(progress, 1)
  let calls = 0
  assert.equal(await searchSource(source, text('zz'), 0, 1, { chunkSize: 2, isCancelled: () => ++calls > 2 }), null)
  assert.equal(calls, 3)
})

test('share of text bytes', () => {
  assert.equal(textShare(text('hello\n')), 1)
  assert.equal(textShare(bytes(0, 0x41)), 0.5)
  assert.equal(textShare(new Uint8Array(0)), 0)
})
