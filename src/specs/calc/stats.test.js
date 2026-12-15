import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sum, parseNumberList, median, modes, describe, averageCalculator, parseWeightedLines, weightedAverage } from './stats.js'
import { specValues } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('compensated sum and list parsing', () => {
  assert.equal(sum(Array(10).fill(0.1)), 1, 'ten tenths make exactly 1')
  assert.deepEqual(parseNumberList('1, 2;3\n4  -5 .5 1e3 −2').values, [1, 2, 3, 4, -5, 0.5, 1000, -2])
  assert.match(parseNumberList('Hello world 123').error, /"Hello" is not a number/)
  assert.equal(parseNumberList('').error, 'Enter some numbers.')
})

test('median and mode', () => {
  assert.equal(median([1, 2, 3]), 2)
  assert.equal(median([1, 2, 3, 4]), 2.5)
  assert.deepEqual(modes([1, 2, 2, 3, 3]), { values: [2, 3], count: 2 })
  assert.deepEqual(modes([1, 2, 3]), { values: [], count: 1 })
})

test('descriptive statistics: the textbook example', () => {
  // 2, 4, 4, 4, 5, 5, 7, 9: mean 5, population SD 2, sample SD √(32/7)
  const s = describe([2, 4, 4, 4, 5, 5, 7, 9])
  assert.equal(s.mean, 5)
  assert.equal(s.median, 4.5)
  assert.equal(s.populationSd, 2)
  assert.ok(Math.abs(s.sampleSd - Math.sqrt(32 / 7)) < 1e-15)
  assert.ok(Math.abs(describe([1, 3, 9]).geometric - 3) < 1e-12)
  assert.ok(Math.abs(describe([1, 2, 4]).harmonic - 12 / 7) < 1e-15) // 3 ÷ (1 + 1/2 + 1/4)
})

test('average calculator', () => {
  const out = run(averageCalculator)
  // 4, 8, 15, 16, 23, 42: sum 108; squared deviations add up to 910
  assert.equal(result(out, 'Mean (average)'), '18')
  assert.equal(result(out, 'Median'), '15.5')
  assert.equal(result(out, 'Mode'), 'None (every value appears once)')
  assert.equal(result(out, 'Sum'), '108')
  assert.equal(result(out, 'Range'), '38')
  assert.equal(result(out, 'Standard deviation (population)'), Number(Math.sqrt(910 / 6).toPrecision(12)).toLocaleString('en-US', { maximumFractionDigits: 12 }))
  assert.equal(result(out, 'Standard deviation (sample)'), Number(Math.sqrt(182).toPrecision(12)).toLocaleString('en-US', { maximumFractionDigits: 12 }))
  assert.equal(result(run(averageCalculator, { numbers: '2 4 4 4 5 5 7 9' }), 'Mode'), '4 (3 times)')
  assert.equal(result(run(averageCalculator, { numbers: '0.1 0.2 0.3' }), 'Mean (average)'), '0.2')
  const single = run(averageCalculator, { numbers: '5' })
  assert.equal(result(single, 'Standard deviation (sample)'), 'Needs 2 or more numbers')
  assert.equal(result(single, 'Mode'), '5')
  assert.equal(result(run(averageCalculator, { numbers: '-1 2' }), 'Geometric mean'), 'Only for positive numbers')
  assert.match(run(averageCalculator, { numbers: 'ten, 20' }).error, /"ten" is not a number/)
})

test('weighted average', () => {
  // 90×20 + 75×30 + 84×50 = 8,250; ÷ 100 = 82.5
  const out = run(weightedAverage)
  assert.equal(out.results[0].value, '82.5')
  assert.equal(result(out, 'Plain average (unweighted)'), '83')
  assert.deepEqual(out.table.rows[0], ['Homework', '90', '20', '20%', '18'])
  assert.equal(run(weightedAverage, { lines: '85, 0.3\n70, 0.7' }).results[0].value, '74.5')
  assert.equal(run(weightedAverage, { lines: 'Test-2 85 30\nTest-3 70 70' }).results[0].value, '74.5', 'numbers inside labels are ignored')
  assert.equal(parseWeightedLines('85 30\n\n70 70').rows.length, 2, 'blank lines are skipped')
  assert.match(run(weightedAverage, { lines: '85 30\n70' }).error, /Line 2/)
  assert.match(run(weightedAverage, { lines: '85 0\n70 0' }).error, /add up to 0/)
  assert.match(run(weightedAverage, { lines: '85 -1' }).error, /negative/)
})
