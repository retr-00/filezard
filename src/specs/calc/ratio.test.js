import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRatio, simplifyRatio, ratioCalculator, proportionCalculator } from './ratio.js'
import { specValues, visibleOptions } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('ratios in lowest terms', () => {
  assert.deepEqual(simplifyRatio(parseRatio('12:18:24').parts), [2n, 3n, 4n])
  assert.deepEqual(simplifyRatio(parseRatio('1.5 to 2.25').parts), [2n, 3n])
  assert.deepEqual(simplifyRatio(parseRatio('16/9').parts), [16n, 9n])
  assert.deepEqual(simplifyRatio(parseRatio('0:5').parts), [0n, 1n])
  assert.match(parseRatio('0:0').error, /more than 0/)
  assert.match(parseRatio('-1:2').error, /negative/)
  assert.match(parseRatio('Hello world 123').error, /at least two parts/)
  assert.match(parseRatio('a:b').error, /"a" is not a number/)
})

test('ratio calculator: simplify and split', () => {
  const out = run(ratioCalculator)
  assert.equal(out.results[0].value, '2 : 3 : 4')
  assert.equal(result(out, 'As 1 : n'), '1 : 1.5 : 2')
  assert.equal(result(out, 'As percentages'), '22.22% : 33.33% : 44.44%')
  const split = run(ratioCalculator, { mode: 'split', ratio: '2:3:5', total: 1000 })
  assert.equal(split.results[0].value, '200 : 300 : 500')
  assert.equal(result(split, 'One part is worth'), '100')
  assert.deepEqual(split.table.rows[2], ['3', '5', '500', '50%'])
  assert.equal(run(ratioCalculator, { mode: 'split', ratio: '1:2', total: 100 }).results[0].value, '33.3333333333 : 66.6666666667')
})

test('proportions: solve any one unknown', () => {
  const out = run(ratioCalculator, { mode: 'proportion' })
  assert.equal(out.results[0].label, 'D')
  assert.equal(out.results[0].value, '15') // 2 : 3 = 10 : D → D = 3 × 10 ÷ 2
  assert.equal(result(out, 'Formula'), 'D = B × C ÷ A')
  assert.equal(run(ratioCalculator, { mode: 'proportion', a: '', d: 15 }).results[0].value, '2')
  assert.equal(run(ratioCalculator, { mode: 'proportion', b: '', d: 15 }).results[0].value, '3')
  assert.equal(run(ratioCalculator, { mode: 'proportion', c: '', d: 15 }).results[0].value, '10')
  assert.equal(run(ratioCalculator, { mode: 'proportion', d: 15 }).results[0].value, 'In proportion')
  assert.equal(run(ratioCalculator, { mode: 'proportion', d: 16 }).results[0].value, 'Not in proportion')
  assert.match(run(ratioCalculator, { mode: 'proportion', c: '' }).note, /three of the four/)
  assert.match(run(ratioCalculator, { mode: 'proportion', a: 0 }).error, /0/)
})

test('the proportion preset', () => {
  assert.deepEqual(visibleOptions(proportionCalculator).map(o => o.key), ['a', 'b', 'c', 'd'])
  assert.equal(run(proportionCalculator).results[0].value, '15')
  assert.equal(run(proportionCalculator, { a: 4, b: 5, c: 6 }).results[0].value, '7.5')
})
