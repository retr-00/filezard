import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBelow, randomInt, pickOne, shuffle, sample, uniqueInts, scriptedSource, cryptoSource, MAX_SPAN } from './random.js'

test('randomBelow maps 32-bit draws and rejects the biased tail', () => {
  // For n = 3 the largest multiple of 3 below 2^32 is 4294967295, so that draw is rejected.
  assert.equal(randomBelow(3, scriptedSource([4294967295, 4294967294])), 2)
  assert.equal(randomBelow(6, scriptedSource([0])), 0)
  assert.equal(randomBelow(6, scriptedSource([5])), 5)
  assert.equal(randomBelow(6, scriptedSource([6])), 0)
  // 2^32 divides 2^32: nothing is rejected.
  assert.equal(randomBelow(2 ** 32, scriptedSource([4294967295])), 4294967295)
  assert.equal(randomBelow(1, scriptedSource([])), 0, 'one possible value needs no draw')
})

test('randomBelow uses 53 bits for spans above 2^32', () => {
  // (1 & 0x1fffff) * 2^32 + 5
  assert.equal(randomBelow(2 ** 33, scriptedSource([1, 5])), 4294967301)
  // For n = 2^53 - 1 the draw 2^53 - 1 is the biased tail and is drawn again.
  assert.equal(randomBelow(MAX_SPAN - 1, scriptedSource([0xffffffff, 0xffffffff, 0, 7])), 7)
  assert.equal(randomBelow(MAX_SPAN, scriptedSource([0x1fffff, 0xffffffff])), MAX_SPAN - 1)
})

test('randomBelow refuses impossible ranges', () => {
  assert.throws(() => randomBelow(0), RangeError)
  assert.throws(() => randomBelow(2.5), RangeError)
  assert.throws(() => randomBelow(MAX_SPAN + 2), RangeError)
})

test('randomInt includes both ends', () => {
  assert.equal(randomInt(1, 6, scriptedSource([0])), 1)
  assert.equal(randomInt(1, 6, scriptedSource([5])), 6)
  assert.equal(randomInt(-10, -10, scriptedSource([])), -10)
  assert.equal(randomInt(-5, 5, scriptedSource([10])), 5)
  assert.throws(() => randomInt(5, 1), RangeError)
})

test('crypto draws are spread evenly over a die', () => {
  const counts = [0, 0, 0, 0, 0, 0]
  const source = cryptoSource()
  for (let i = 0; i < 60000; i++) counts[randomBelow(6, source)]++
  // Expected 10,000 each; ±700 is more than 7 standard deviations.
  for (const c of counts) assert.ok(Math.abs(c - 10000) < 700, `count ${c}`)
})

test('shuffle and sample follow the random source', () => {
  assert.deepEqual(shuffle(['a', 'b', 'c', 'd'], () => 0), ['b', 'c', 'd', 'a'])
  assert.deepEqual(sample(['a', 'b', 'c', 'd'], 2, () => 0), ['a', 'b'])
  assert.deepEqual(sample(['a', 'b', 'c', 'd'], 2, scriptedSource([3, 2])), ['d', 'a'])
  const many = Array.from({ length: 200 }, (_, i) => i)
  assert.deepEqual([...shuffle(many)].sort((a, b) => a - b), many)
  assert.equal(new Set(sample(many, 50)).size, 50)
  assert.throws(() => sample(['a'], 2), RangeError)
  assert.equal(pickOne(['x', 'y', 'z'], scriptedSource([1])), 'y')
  assert.throws(() => pickOne([]), RangeError)
})

test('uniqueInts never repeats and works on huge ranges', () => {
  assert.deepEqual([...uniqueInts(1, 5, 5)].sort((a, b) => a - b), [1, 2, 3, 4, 5])
  // Source always 0: position i keeps value i.
  assert.deepEqual(uniqueInts(10, 20, 3, () => 0), [10, 11, 12])
  const big = uniqueInts(1, 1e15, 1000)
  assert.equal(new Set(big).size, 1000)
  for (const n of big) assert.ok(n >= 1 && n <= 1e15 && Number.isInteger(n))
  assert.throws(() => uniqueInts(1, 3, 4), RangeError)
  assert.deepEqual(uniqueInts(1, 3, 0), [])
})
