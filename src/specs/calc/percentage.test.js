import { test } from 'node:test'
import assert from 'node:assert/strict'
import { percentOf, whatPercent, percentChange, adjustBy, percentageCalculator, percentageChange } from './percentage.js'
import { specValues, visibleOptions } from '../util.js'

test('percentage formulas', () => {
  assert.equal(percentOf(15, 80), 12)
  assert.equal(percentOf(12.5, 200), 25)
  assert.equal(percentOf(-10, 50), -5)
  assert.equal(whatPercent(12, 80), 15)
  assert.equal(whatPercent(1, 3).toFixed(6), '33.333333')
  assert.equal(whatPercent(5, 0), null)
  assert.equal(percentChange(80, 100), 25)
  assert.equal(percentChange(100, 80), -20)
  assert.equal(percentChange(-50, -25), 50, 'measured against |start|')
  assert.equal(percentChange(0, 5), null)
  assert.equal(adjustBy(80, 15), 92)
  assert.equal(adjustBy(80, -25), 60)
})

test('calculator results by mode', () => {
  const run = overrides => percentageCalculator.compute(specValues(percentageCalculator, overrides))
  assert.deepEqual(run({}).results[0], { label: '15% of 80', value: '12', primary: true })
  assert.equal(run({ mode: 'whatPercent', part: 1, whole: 3 }).results[0].value, '33.3333%')
  assert.equal(run({ mode: 'whatPercent', whole: 0 }).error, 'The total (Y) cannot be 0.')
  const change = run({ mode: 'change', from: 100, to: 80 })
  assert.equal(change.results[0].label, 'Decrease')
  assert.equal(change.results[0].value, '20%')
  assert.equal(change.results[1].value, '-20')
  assert.equal(run({ mode: 'change', from: 0 }).error, 'A change from 0 cannot be shown as a percentage.')
  assert.equal(run({ mode: 'adjust', base: 1000, by: -12.5 }).results[0].value, '875')
  assert.equal(run({ mode: 'of', ofPercent: 33.3333, ofValue: 1 }).results[0].value, '0.333333')
})

test('each mode shows only its own inputs', () => {
  const keys = mode => visibleOptions(percentageCalculator, specValues(percentageCalculator, { mode })).map(o => o.key)
  assert.deepEqual(keys('of'), ['mode', 'ofPercent', 'ofValue'])
  assert.deepEqual(keys('change'), ['mode', 'from', 'to'])
})

test('the percentage change preset fixes the mode', () => {
  assert.equal(percentageChange.inputs.some(i => i.key === 'mode'), false)
  assert.deepEqual(visibleOptions(percentageChange).map(o => o.key), ['from', 'to'])
  const out = percentageChange.compute(specValues(percentageChange, { from: 40, to: 50 }))
  assert.deepEqual(out.results[0], { label: 'Increase', value: '25%', primary: true })
})
