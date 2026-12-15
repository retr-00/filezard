import { test } from 'node:test'
import assert from 'node:assert/strict'
import { secureSource, randomBytes, randomIndices, randomInt, randomFrom, shuffle, log2BigInt, strengthLabel, formatBits } from './random.js'

// A source that hands out the given bytes in order (and fails loudly if it runs out).
function fixedSource(values) {
  let i = 0
  return bytes => {
    for (let k = 0; k < bytes.length; k++) {
      if (i >= values.length) throw new Error('fixed source ran out')
      bytes[k] = values[i++]
    }
    return bytes
  }
}

// Endless counting source: 0, 1, 2, ... 255, 0, 1, ...
function countingSource() {
  let i = 0
  return bytes => {
    for (let k = 0; k < bytes.length; k++) bytes[k] = i++ & 255
    return bytes
  }
}

test('the secure source fills buffers larger than one getRandomValues call allows', () => {
  const big = secureSource(new Uint8Array(200000))
  // 200,000 random bytes are never all zero, and each part of the buffer was filled.
  for (const start of [0, 65536, 131072, 199000]) {
    assert.ok(big.subarray(start, start + 1000).some(b => b !== 0), `bytes from ${start} were filled`)
  }
  assert.equal(randomBytes(0).length, 0)
  assert.equal(randomBytes(70000).length, 70000)
})

test('rejection sampling discards biased draws instead of wrapping them', () => {
  // n = 10: 256 % 10 = 6, so bytes 250..255 must be rejected.
  const source = fixedSource([255, 250, 3, 249, 0, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27])
  assert.deepEqual(randomIndices(3, 10, source), [3, 9, 0])
  // n = 3: limit 255, so 255 is rejected and 254 % 3 = 2.
  assert.equal(randomInt(3, fixedSource([255, 255, 254, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 2)
  // n = 1000 needs two bytes per draw; limit = 65536 - 65536 % 1000 = 65000.
  const two = fixedSource([0xff, 0xff, 0xfd, 0xe8, 0x03, 0xe7, ...new Array(40).fill(0)])
  // 0xFFFF and 0xFDE8 (= 65000) are rejected, then 0x03E7 = 999 and 0x0000 = 0.
  assert.deepEqual(randomIndices(2, 1000, two), [999, 0])
})

test('every value is reachable and the counts are exactly even over a full cycle', () => {
  // With a counting source, one full cycle of acceptable bytes hits every value equally often.
  const n = 7
  const limit = 256 - (256 % n) // 252
  const draws = randomIndices(limit, n, countingSource())
  const counts = new Array(n).fill(0)
  for (const d of draws) counts[d]++
  assert.deepEqual(counts, new Array(n).fill(limit / n))
})

test('randomIndices handles n = 1, large n and bad arguments', () => {
  assert.deepEqual(randomIndices(4, 1), [0, 0, 0, 0])
  for (const v of randomIndices(1000, 2 ** 32)) assert.ok(v >= 0 && v < 2 ** 32 && Number.isInteger(v))
  for (const v of randomIndices(1000, 70000)) assert.ok(v >= 0 && v < 70000)
  assert.throws(() => randomIndices(1, 0), RangeError)
  assert.throws(() => randomIndices(1, 2.5), RangeError)
  assert.throws(() => randomIndices(-1, 5), RangeError)
})

test('randomFrom and shuffle use only the given items', () => {
  const s = randomFrom(['a', 'b', 'c'], 500)
  assert.equal(s.length, 500)
  assert.match(s, /^[abc]+$/)
  // Multi-character items (such as emoji) stay whole.
  assert.equal(randomFrom(['\u{1F600}'], 3), '\u{1F600}\u{1F600}\u{1F600}')
  const items = Array.from({ length: 50 }, (_, i) => i)
  const mixed = shuffle(items)
  assert.deepEqual([...mixed].sort((a, b) => a - b), items)
  assert.deepEqual(items, Array.from({ length: 50 }, (_, i) => i), 'the input is not changed')
})

test('a secure sample looks uniform (loose bounds, so it never flakes)', () => {
  const n = 10
  const draws = randomIndices(100000, n)
  const counts = new Array(n).fill(0)
  for (const d of draws) counts[d]++
  // Expected 10,000 each; the standard deviation is about 95, so 600 is over 6 sigma.
  for (const c of counts) assert.ok(Math.abs(c - 10000) < 600, `count ${c}`)
})

test('log2 of big integers, strength labels and bit formatting', () => {
  assert.equal(log2BigInt(1n), 0)
  assert.equal(log2BigInt(1024n), 10)
  assert.ok(Math.abs(log2BigInt(94n ** 20n) - 20 * Math.log2(94)) < 1e-9)
  assert.ok(Math.abs(log2BigInt(2n ** 600n + 1n) - 600) < 1e-9)
  assert.equal(log2BigInt(0n), -Infinity)
  assert.equal(strengthLabel(0), 'None')
  assert.equal(strengthLabel(20), 'Very weak')
  assert.equal(strengthLabel(39.9), 'Weak')
  assert.equal(strengthLabel(59), 'Fair')
  assert.equal(strengthLabel(79.99), 'Strong')
  assert.equal(strengthLabel(128), 'Very strong')
  assert.equal(formatBits(128), '128 bits')
  assert.equal(formatBits(13.2877), '13.3 bits')
  assert.equal(formatBits(1), '1 bit')
})
