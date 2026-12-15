import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toHex, fromHex, toBase64, fromBase64, toBase32, fromBase32, utf8, fromUtf8, concatBytes, equalBytes, toPem, fromPem, wrapLines } from './encoding.js'

const bytes = s => utf8(s)

test('hex', () => {
  assert.equal(toHex(new Uint8Array([0, 1, 15, 16, 255])), '00010f10ff')
  assert.equal(toHex(new Uint8Array([171, 205]), { upper: true }), 'ABCD')
  assert.deepEqual([...fromHex('00 01:0F ff')], [0, 1, 15, 255])
  assert.throws(() => fromHex('abc'))
  assert.throws(() => fromHex('zz'))
})

test('Base64 matches the RFC 4648 test vectors', () => {
  const vectors = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']]
  for (const [plain, encoded] of vectors) {
    assert.equal(toBase64(bytes(plain)), encoded)
    assert.equal(fromUtf8(fromBase64(encoded)), plain)
    assert.equal(toBase64(bytes(plain), { url: true }), encoded.replace(/=/g, ''))
  }
})

test('Base64 agrees with Node for every length and byte value', () => {
  for (let n = 0; n < 70; n++) {
    const data = new Uint8Array(n).map((_, i) => (i * 97 + n * 31) & 255)
    const node = Buffer.from(data)
    assert.equal(toBase64(data), node.toString('base64'))
    assert.equal(toBase64(data, { url: true }), node.toString('base64url'))
    assert.deepEqual(fromBase64(node.toString('base64')), data)
    assert.deepEqual(fromBase64(node.toString('base64url')), data)
  }
  const all = new Uint8Array(256).map((_, i) => i)
  assert.equal(toBase64(all), Buffer.from(all).toString('base64'))
})

test('Base64 decoding ignores line wraps and rejects junk', () => {
  assert.equal(fromUtf8(fromBase64('Zm9v\nYmFy\r\n')), 'foobar')
  assert.equal(fromUtf8(fromBase64('  Zm9vYg  ')), 'foob')
  assert.throws(() => fromBase64('Zm9v!'))
  assert.throws(() => fromBase64('Z'))
  assert.throws(() => fromBase64('Zm9é'))
})

test('Base32 matches the RFC 4648 test vectors', () => {
  const vectors = [['', ''], ['f', 'MY======'], ['fo', 'MZXQ===='], ['foo', 'MZXW6==='], ['foob', 'MZXW6YQ='], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI======']]
  for (const [plain, encoded] of vectors) {
    assert.equal(toBase32(bytes(plain), { padding: true }), encoded)
    assert.equal(toBase32(bytes(plain)), encoded.replace(/=/g, ''))
    assert.equal(fromUtf8(fromBase32(encoded)), plain)
  }
  // Authenticator-style input: lower case, spaces, hyphens, no padding.
  assert.equal(fromUtf8(fromBase32('mzxw 6ytb-oi')), 'foobar')
  assert.throws(() => fromBase32('MZXW1'))
  assert.throws(() => fromBase32('MZXW8'))
})

test('Base32 round-trips random data of every length', () => {
  for (let n = 0; n < 50; n++) {
    const data = crypto.getRandomValues(new Uint8Array(n))
    assert.deepEqual(fromBase32(toBase32(data)), data)
  }
})

test('UTF-8 is strict', () => {
  assert.equal(fromUtf8(utf8('héllo \u{1F600}')), 'héllo \u{1F600}')
  assert.throws(() => fromUtf8(new Uint8Array([0xc3])))
  assert.throws(() => fromUtf8(new Uint8Array([0xff, 0xfe])))
})

test('byte helpers and PEM armour', () => {
  assert.deepEqual([...concatBytes([new Uint8Array([1, 2]), new Uint8Array(0), new Uint8Array([3])])], [1, 2, 3])
  assert.equal(equalBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2])), true)
  assert.equal(equalBytes(new Uint8Array([1, 2]), new Uint8Array([1, 3])), false)
  assert.equal(equalBytes(new Uint8Array([1]), new Uint8Array([1, 2])), false)
  assert.equal(wrapLines('abcdefg', 3), 'abc\ndef\ng')
  const der = new Uint8Array(100).map((_, i) => i)
  const pem = toPem(der, 'PUBLIC KEY')
  assert.match(pem, /^-----BEGIN PUBLIC KEY-----\n(?:[A-Za-z0-9+/]{64}\n){2}[A-Za-z0-9+/]{6}==\n-----END PUBLIC KEY-----\n$/)
  assert.deepEqual(fromPem(`junk before\n${pem}junk after`), { label: 'PUBLIC KEY', der })
  assert.equal(fromPem('no armour here'), null)
})
