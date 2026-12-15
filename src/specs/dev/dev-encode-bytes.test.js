import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  textToBytes, bytesToText, bytesToBase64, base64ToBytes, bytesToBase32, base32ToBytes, bytesToHex, sniffFileType,
  textToUnits, unitsToText, formatUnits, parseUnits, wrapLines,
  base64Codec, base64Decoder, base32Codec, textNumbers, hexEncoder, hexDecoder, binaryConverter, octalConverter, asciiConverter,
} from './dev-encode-bytes.js'
import { specValues, visibleOptions } from '../util.js'

const ascii = text => new TextEncoder().encode(text)
const RFC4648 = ['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar']

test('Base64 matches the RFC 4648 test vectors', () => {
  const expected = ['', 'Zg==', 'Zm8=', 'Zm9v', 'Zm9vYg==', 'Zm9vYmE=', 'Zm9vYmFy']
  RFC4648.forEach((text, i) => {
    assert.equal(bytesToBase64(ascii(text)), expected[i])
    assert.equal(new TextDecoder().decode(base64ToBytes(expected[i])), text)
  })
  assert.equal(bytesToBase64(ascii('foob'), { padding: false }), 'Zm9vYg')
})

test('Base64 URL-safe alphabet, missing padding, spaces and data URIs', () => {
  const bytes = Uint8Array.from([0xfb, 0xff, 0xbf])
  assert.equal(bytesToBase64(bytes), '+/+/')
  assert.equal(bytesToBase64(bytes, { urlSafe: true }), '-_-_')
  assert.deepEqual(base64ToBytes('-_-_'), bytes)
  assert.deepEqual(base64ToBytes('Zm9vYg'), ascii('foob'))
  assert.deepEqual(base64ToBytes('  Zm9v\r\nYmFy  '), ascii('foobar'))
  assert.deepEqual(base64ToBytes('data:text/plain;base64,Zm9vYmFy'), ascii('foobar'))
})

test('Base64 rejects malformed input in plain words', () => {
  assert.throws(() => base64ToBytes('Zm9vY'), /one character too many or too few/)
  assert.throws(() => base64ToBytes('Zm9v!mFy'), /cannot contain “!”/)
  assert.throws(() => base64ToBytes('Zm=9v'), /padding can only come at the very end/)
  assert.throws(() => base64ToBytes('Zg==='), /too much/)
  assert.throws(() => base64ToBytes('Zm9vYmFyé'), /cannot contain “é”/)
})

test('Base64 round-trips UTF-8 text, emoji and every byte value', () => {
  const text = 'Grüße 👋🏽 — 日本語 \u0000 end'
  assert.equal(bytesToText(base64ToBytes(bytesToBase64(textToBytes(text)))).text, text)
  const all = Uint8Array.from({ length: 256 }, (_, i) => i)
  assert.deepEqual(base64ToBytes(bytesToBase64(all)), all)
  assert.deepEqual(base64ToBytes(bytesToBase64(all, { urlSafe: true, padding: false })), all)
  const long = 'x'.repeat(100000)
  assert.equal(bytesToText(base64ToBytes(bytesToBase64(textToBytes(long)))).text, long)
})

test('Base32 matches the RFC 4648 test vectors (standard and extended hex)', () => {
  const standard = ['', 'MY======', 'MZXQ====', 'MZXW6===', 'MZXW6YQ=', 'MZXW6YTB', 'MZXW6YTBOI======']
  const hex = ['', 'CO======', 'CPNG====', 'CPNMU===', 'CPNMUOG=', 'CPNMUOJ1', 'CPNMUOJ1E8======']
  RFC4648.forEach((text, i) => {
    assert.equal(bytesToBase32(ascii(text)), standard[i])
    assert.equal(bytesToBase32(ascii(text), { variant: 'hex' }), hex[i])
    assert.equal(new TextDecoder().decode(base32ToBytes(standard[i])), text)
    assert.equal(new TextDecoder().decode(base32ToBytes(hex[i], { variant: 'hex' })), text)
  })
  assert.equal(bytesToHex(ascii('foobar'), ''), '666F6F626172', 'RFC 4648 Base16 vector')
})

test('Base32 Crockford, lowercase, missing padding and errors', () => {
  // Crockford digits for the extended-hex values of "foobar" (C P N M U O J 1 E 8 → 12 25 23 22 30 24 19 1 14 8).
  assert.equal(bytesToBase32(ascii('foobar'), { variant: 'crockford' }), 'CSQPYRK1E8')
  assert.equal(new TextDecoder().decode(base32ToBytes('csqp-yrkl-e8', { variant: 'crockford' })), 'foobar')
  assert.equal(new TextDecoder().decode(base32ToBytes('CSQPYRKIE8', { variant: 'crockford' })), 'foobar', 'I reads as 1')
  assert.equal(new TextDecoder().decode(base32ToBytes('mzxw6ytboi')), 'foobar')
  assert.throws(() => base32ToBytes('MZXW6YTBA'), /length does not fit/)
  assert.throws(() => base32ToBytes('MZXW6Y1B'), /has no “1”/)
  assert.throws(() => base32ToBytes('CSQPYRKUE8', { variant: 'crockford' }), /has no “U”/)
  const all = Uint8Array.from({ length: 256 }, (_, i) => 255 - i)
  for (const variant of ['rfc4648', 'hex', 'crockford']) assert.deepEqual(base32ToBytes(bytesToBase32(all, { variant }), { variant }), all)
})

test('text encodings: UTF-16, Latin-1 and invalid bytes', () => {
  assert.equal(bytesToBase64(textToBytes('Hi', 'utf-16le')), 'SABpAA==')
  assert.deepEqual(Array.from(textToBytes('Hi', 'utf-16be')), [0, 0x48, 0, 0x69])
  assert.equal(bytesToText(textToBytes('😀é', 'utf-16be'), 'utf-16be').text, '😀é')
  assert.equal(bytesToText(textToBytes('😀é', 'utf-16le'), 'utf-16le').text, '😀é')
  assert.deepEqual(Array.from(textToBytes('café', 'latin1')), [0x63, 0x61, 0x66, 0xe9])
  assert.equal(bytesToText(Uint8Array.from([0x63, 0xe9]), 'latin1').text, 'cé')
  assert.throws(() => textToBytes('5 €', 'latin1'), /Latin-1 has no byte for “€” \(U\+20AC\)/)
  const bad = bytesToText(Uint8Array.from([0x48, 0xff, 0x69]))
  assert.equal(bad.valid, false)
  assert.equal(bad.text, 'H\uFFFDi')
  assert.equal(bytesToText(Uint8Array.from([0x48, 0x00, 0x69]), 'utf-16le').valid, false, 'odd length')
  assert.equal(bytesToText(Uint8Array.from([0xef, 0xbb, 0xbf, 0x41])).text, '\uFEFFA', 'a byte order mark is kept')
})

test('file signatures are recognised', () => {
  assert.equal(sniffFileType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), 'a PNG image')
  assert.equal(sniffFileType(ascii('%PDF-1.7')), 'a PDF document')
  assert.equal(sniffFileType(ascii('RIFF....WEBPVP8 ')), 'a WebP image')
  assert.equal(sniffFileType(ascii('hello')), '')
})

test('text as numbers in every base', () => {
  assert.deepEqual(textToUnits('Hi😀', 'utf8'), [0x48, 0x69, 0xf0, 0x9f, 0x98, 0x80])
  assert.deepEqual(textToUnits('Hi😀', 'codepoint'), [0x48, 0x69, 0x1f600])
  assert.deepEqual(textToUnits('😀', 'utf16'), [0xd83d, 0xde00])
  assert.equal(formatUnits([0x48, 0x69], { base: 2 }), '01001000 01101001')
  assert.equal(formatUnits([0x48, 0x69], { base: 8 }), '110 151')
  assert.equal(formatUnits([0x48, 0x69], { base: 10 }), '72 105')
  assert.equal(formatUnits([0x48, 0x69, 0x0a], { base: 16, uppercase: false, prefix: '0x', separator: 'comma' }), '0x48, 0x69, 0x0a')
  assert.equal(formatUnits([1, 2, 3, 4, 5], { base: 16, perLine: 2 }), '01 02\n03 04\n05')
  assert.equal(formatUnits([0x1f600, 0x41], { base: 16, unit: 'codepoint' }), '01F600 41')
  assert.equal(formatUnits([0x1f600], { base: 2, unit: 'codepoint' }), '000000011111011000000000')
  assert.equal(formatUnits([0xe9], { base: 16, unit: 'utf16' }), '00E9')
})

test('parsing numbers back, with prefixes, separators and runs of digits', () => {
  assert.deepEqual(parseUnits('48 65 6c', { base: 16 }), [0x48, 0x65, 0x6c])
  assert.deepEqual(parseUnits('48656C', { base: 16 }), [0x48, 0x65, 0x6c])
  assert.deepEqual(parseUnits('0x48,0x65;\\x6c%6C:6c-6c', { base: 16 }), [0x48, 0x65, 0x6c, 0x6c, 0x6c, 0x6c])
  assert.deepEqual(parseUnits('0100100001101001', { base: 2 }), [0x48, 0x69])
  assert.deepEqual(parseUnits('0b01001000 0b1101001', { base: 2 }), [0x48, 0x69])
  assert.deepEqual(parseUnits('\\110\\151', { base: 8 }), [0o110, 0o151])
  assert.deepEqual(parseUnits('&#72;&#105;', { base: 10 }), [72, 105])
  assert.deepEqual(parseUnits('128512', { base: 10, unit: 'codepoint' }), [128512])
  assert.deepEqual(parseUnits('   ', { base: 16 }), [])
  assert.throws(() => parseUnits('48 6G', { base: 16 }), /“6G” is not a hexadecimal number \(it contains “G”\)/)
  assert.throws(() => parseUnits('486', { base: 16 }), /do not split into UTF-8 bytes of 2 digits/)
  assert.throws(() => parseUnits('256', { base: 10 }), /too large for a UTF-8 byte/)
  assert.throws(() => parseUnits('110000', { base: 16, unit: 'codepoint' }), /too large for a code point/)
  assert.throws(() => parseUnits('99999999999999999999999999', { base: 10, unit: 'codepoint' }), /too large/)
})

test('numbers to text in each unit', () => {
  assert.equal(unitsToText([0xf0, 0x9f, 0x98, 0x80]).text, '😀')
  assert.equal(unitsToText([0x1f600], 'codepoint').text, '😀')
  assert.equal(unitsToText([0xd83d, 0xde00], 'utf16').text, '😀')
  assert.equal(unitsToText([0xe9], 'latin1').text, 'é')
  assert.equal(unitsToText([0xd800], 'codepoint').valid, false)
  assert.equal(unitsToText([0xd800], 'utf16').valid, false)
  assert.equal(unitsToText([0xc3]).valid, false)
})

test('hex, binary, octal and ASCII tools round-trip text with emoji', () => {
  const text = 'Hello, World! Grüße 👋🏽\nsecond line'
  for (const base of [2, 8, 10, 16]) {
    for (const unit of ['utf8', 'codepoint', 'utf16']) {
      const encoded = textNumbers.run(text, specValues(textNumbers, { base, unit }))
      assert.equal(encoded.error, undefined)
      const decoded = textNumbers.run(encoded.output, specValues(textNumbers, { base, unit, mode: 'decode' }))
      assert.equal(decoded.output, text, `base ${base}, ${unit}`)
    }
  }
  assert.equal(hexEncoder.run('Hi 👋', specValues(hexEncoder)).output, '48 69 20 F0 9F 91 8B')
  assert.equal(hexDecoder.run(hexDecoder.input.sample, specValues(hexDecoder)).output, 'Hello, World! 👋')
  assert.equal(binaryConverter.run('Hi', specValues(binaryConverter)).output, '01001000 01101001')
  assert.equal(binaryConverter.run('01001000 01101001', specValues(binaryConverter, { mode: 'decode' })).output, 'Hi')
  assert.equal(octalConverter.run('Hi', specValues(octalConverter)).output, '110 151')
  assert.equal(asciiConverter.run('Hello', specValues(asciiConverter)).output, '72 101 108 108 111')
  assert.equal(asciiConverter.run('72 101 108 108 111', specValues(asciiConverter, { mode: 'decode' })).output, 'Hello')
})

test('the tools explain problems instead of throwing', () => {
  assert.match(hexDecoder.run('zz top', specValues(hexDecoder)).error, /not a hexadecimal number/)
  assert.match(hexDecoder.run('Hello world 123', specValues(hexDecoder)).error, /not a hexadecimal number/)
  assert.match(hexDecoder.run('C3', specValues(hexDecoder)).note, /not valid UTF-8/)
  assert.match(asciiConverter.run('café', specValues(asciiConverter)).note, /1 character outside ASCII .* is shown as its Unicode code point/)
  assert.equal(asciiConverter.run('café', specValues(asciiConverter)).output, '99 97 102 233')
  assert.match(textNumbers.run('€', specValues(textNumbers, { unit: 'latin1' })).error, /Latin-1 has no byte/)
  assert.match(hexDecoder.run(' , ', specValues(hexDecoder)).note, /Paste hexadecimal numbers/)
})

test('presets fix their base and show only the options that apply', () => {
  const keys = spec => visibleOptions(spec).map(o => o.key)
  assert.deepEqual(keys(hexEncoder), ['unit', 'separator', 'hexPrefix', 'uppercase', 'pad', 'perLine'])
  assert.deepEqual(keys(hexDecoder), ['unit'])
  assert.deepEqual(keys(binaryConverter), ['mode', 'unit', 'separator', 'binPrefix', 'pad', 'perLine'])
  assert.deepEqual(keys(asciiConverter), ['mode', 'unit', 'separator', 'perLine'])
  assert.equal(specValues(asciiConverter).unit, 'codepoint')
  assert.equal(specValues(octalConverter).base, 8)
})

test('the Base64 tool encodes, decodes, wraps and works line by line', () => {
  const encode = overrides => base64Codec.run(base64Codec.input.sample, specValues(base64Codec, overrides))
  assert.equal(encode({}).output, 'SGVsbG8sIFdvcmxkISBHcsO8w59lIGF1cyBLw7ZsbiDwn5GL')
  assert.equal(encode({ wrap: 64 }).output, 'SGVsbG8sIFdvcmxkISBHcsO8w59lIGF1cyBLw7ZsbiDwn5GL')
  assert.equal(base64Codec.run('a'.repeat(60), specValues(base64Codec, { wrap: 76 })).output.split('\n')[0].length, 76)
  assert.equal(base64Codec.run('one\ntwo', specValues(base64Codec, { eachLine: true })).output, 'b25l\ndHdv')
  assert.equal(base64Codec.run('b25l\n\ndHdv', specValues(base64Codec, { mode: 'decode', eachLine: true })).output, 'one\n\ntwo')
  assert.match(base64Codec.run('b25l\nd!dv', specValues(base64Codec, { mode: 'decode', eachLine: true })).error, /^Line 2:/)
  assert.equal(base64Decoder.run(base64Decoder.input.sample, specValues(base64Decoder)).output, 'Hello, World! Grüße aus Köln 👋')
  assert.equal(base64Decoder.run('SGk=', specValues(base64Decoder, { showAs: 'hex' })).output, '48 69')
  assert.equal(base64Decoder.run('SABpAA==', specValues(base64Decoder, { charset: 'utf-16le' })).output, 'Hi')
  const png = base64Decoder.run('iVBORw0KGgo=', specValues(base64Decoder))
  assert.equal(png.output, '89 50 4E 47 0D 0A 1A 0A')
  assert.match(png.note, /PNG image/)
  assert.match(base64Decoder.run('Hello world 123', specValues(base64Decoder)).error, /not complete Base64/)
})

test('the Base32 tool round-trips and reports bad input', () => {
  const values = specValues(base32Codec)
  assert.equal(base32Codec.run('foobar', values).output, 'MZXW6YTBOI======')
  assert.equal(base32Codec.run('foobar', specValues(base32Codec, { padding: false })).output, 'MZXW6YTBOI')
  assert.equal(base32Codec.run('MZXW6YTBOI======', specValues(base32Codec, { mode: 'decode' })).output, 'foobar')
  const emoji = base32Codec.run('👋 hi', values).output
  assert.equal(base32Codec.run(emoji, specValues(base32Codec, { mode: 'decode' })).output, '👋 hi')
  assert.match(base32Codec.run('Hello world 123', specValues(base32Codec, { mode: 'decode' })).error, /no “1”|length does not fit/)
})

test('wrapLines', () => {
  assert.equal(wrapLines('abcdefgh', 3), 'abc\ndef\ngh')
  assert.equal(wrapLines('abc', 0), 'abc')
})
