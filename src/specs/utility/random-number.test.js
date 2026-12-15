import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toGrid, formatGrid, drawNumbers, randomNumberGenerator, MAX_COUNT } from './random-number.js'
import { scriptedSource } from './random.js'
import { specValues, visibleOptions } from '../util.js'

test('decimal limits land on the grid despite float noise', () => {
  assert.equal(toGrid(0.1, 10, 'up'), 1)
  assert.equal(toGrid(0.3, 10, 'down'), 3)
  assert.equal(toGrid(0.15, 10, 'up'), 2)
  assert.equal(toGrid(0.15, 10, 'down'), 1)
  assert.equal(toGrid(-2.5, 1, 'up'), -2)
  assert.equal(toGrid(-2.5, 1, 'down'), -3)
  assert.equal(toGrid(1.005, 100, 'up'), 101, '1.005 × 100 is 100.49999… in floating point, so it rounds up to the next step')
  assert.equal(toGrid(0.3, 10, 'up'), 3, '0.3 × 10 = 3.0000000000000004 is noise')
  assert.equal(toGrid(2.3, 100, 'down'), 230, '2.3 × 100 = 229.99999999999997 is noise')
  // Large values keep their real fractions.
  assert.equal(toGrid(2000000000.2, 1, 'up'), 2000000001)
  assert.equal(toGrid(2000000000.8, 1, 'down'), 2000000000)
  assert.equal(toGrid(1e15 + 0.25, 1, 'up'), 1e15 + 1)
})

test('grid values print with exactly the requested decimals', () => {
  assert.equal(formatGrid(42, 0), '42')
  assert.equal(formatGrid(-123, 2), '-1.23')
  assert.equal(formatGrid(5, 2), '0.05')
  assert.equal(formatGrid(-5, 2), '-0.05')
  assert.equal(formatGrid(0, 3), '0.000')
  assert.equal(formatGrid(1000000000000000, 0), '1000000000000000')
})

test('numbers follow the random source and include both limits', () => {
  assert.deepEqual(drawNumbers({ min: 1, max: 6, count: 3 }, scriptedSource([0, 5, 2])).numbers, ['1', '6', '3'])
  assert.deepEqual(drawNumbers({ min: 0.1, max: 0.3, count: 3, decimals: 1 }, scriptedSource([0, 1, 2])).numbers, ['0.1', '0.2', '0.3'])
  assert.deepEqual(drawNumbers({ min: -2, max: 2, count: 1 }, scriptedSource([0])).numbers, ['-2'])
  assert.deepEqual(drawNumbers({ min: 7, max: 7, count: 2 }, scriptedSource([])).numbers, ['7', '7'], 'one possible value needs no draws')
  assert.deepEqual(drawNumbers({ min: 1, max: 10, count: 4, sort: 'asc' }, scriptedSource([9, 0, 4, 2])).numbers, ['1', '3', '5', '10'])
  assert.deepEqual(drawNumbers({ min: 1, max: 10, count: 4, sort: 'desc' }, scriptedSource([9, 0, 4, 2])).numbers, ['10', '5', '3', '1'])
})

test('no-repeat draws use every value once', () => {
  const out = drawNumbers({ min: 1, max: 49, count: 49, unique: true })
  assert.deepEqual([...out.grid].sort((a, b) => a - b), Array.from({ length: 49 }, (_, i) => i + 1))
  assert.match(drawNumbers({ min: 1, max: 5, count: 6, unique: true }).error, /only 5 different values/)
  const decimals = drawNumbers({ min: 0, max: 1, count: 11, decimals: 1, unique: true })
  assert.equal(new Set(decimals.numbers).size, 11)
})

test('limits are checked in plain words', () => {
  assert.match(drawNumbers({ min: 10, max: 1 }).error, /minimum is larger/)
  assert.match(drawNumbers({ min: '', max: 5 }).error, /Enter a minimum/)
  assert.match(drawNumbers({ min: -2e15, max: 5 }).error, /Keep both limits/)
  assert.match(drawNumbers({ min: 0, max: 1e6, decimals: 10 }).error, /too many possible values/)
  assert.match(drawNumbers({ min: 1e15, max: 1e15, decimals: 2 }).error, /cannot have that many decimal places/)
  assert.match(drawNumbers({ min: 0.11, max: 0.19, decimals: 1 }).error, /no number with 1 decimal place/)
  assert.match(drawNumbers({ min: 2000000000.2, max: 2000000000.8 }).error, /no number with 0 decimal places/)
  assert.deepEqual(drawNumbers({ min: 2000000000.2, max: 2000000001.8, count: 1 }, scriptedSource([0])).numbers, ['2000000001'])
  // The widest range allowed: 2 × 10^15 + 1 values, still below 2^53.
  const wide = drawNumbers({ min: -1e15, max: 1e15, count: 100 })
  for (const n of wide.grid) assert.ok(Number.isSafeInteger(n) && n >= -1e15 && n <= 1e15)
  assert.equal(drawNumbers({ min: 1, max: 2, count: MAX_COUNT + 50 }).numbers.length, MAX_COUNT, 'count is capped')
})

test('the spec gives one number with a stat, or a list with a summary', () => {
  const single = randomNumberGenerator.run('', specValues(randomNumberGenerator))
  const n = Number(single.output)
  assert.ok(Number.isInteger(n) && n >= 1 && n <= 100)
  assert.deepEqual(single.stats, [{ label: 'Your number', value: single.output }])
  const list = randomNumberGenerator.run('', specValues(randomNumberGenerator, { count: 5, separator: 'comma', sort: 'asc', min: 1, max: 1000 }))
  const parts = list.output.split(', ').map(Number)
  assert.equal(parts.length, 5)
  assert.deepEqual(parts, [...parts].sort((a, b) => a - b))
  assert.equal(list.stats[0].value, '5')
  assert.equal(list.stats[1].value, String(parts[0]))
  assert.equal(list.stats[2].value, String(parts[4]))
  assert.match(randomNumberGenerator.run('', specValues(randomNumberGenerator, { min: 5, max: 1 })).error, /larger/)
})

test('list options appear only for more than one number', () => {
  assert.deepEqual(visibleOptions(randomNumberGenerator).map(o => o.key), ['min', 'max', 'count', 'decimals'])
  assert.deepEqual(visibleOptions(randomNumberGenerator, specValues(randomNumberGenerator, { count: 3 })).map(o => o.key), ['min', 'max', 'count', 'decimals', 'unique', 'sort', 'separator'])
})
