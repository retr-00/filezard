import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  roas, breakEvenRoas, conversionRate, clickThroughRate, costPerMille, costPerClick, cpcFromCpm,
  roasCalculator, conversionRateCalculator, ctrCalculator, cpmCalculator, cpcCalculator,
} from './marketing.js'
import { specValues } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const value = (out, label) => out.results.find(r => r.label === label)?.value

test('formulas', () => {
  assert.equal(roas(8400, 2000), 4.2)
  assert.equal(roas(100, 0), null)
  assert.equal(breakEvenRoas(40), 2.5)
  assert.equal(breakEvenRoas(0), null)
  assert.equal(conversionRate(150, 5000), 3)
  assert.equal(conversionRate(1, 0), null)
  assert.equal(clickThroughRate(960, 48000), 2)
  assert.equal(costPerMille(1500, 250000), 6)
  assert.equal(costPerClick(900, 750), 1.2)
  assert.equal(cpcFromCpm(10, 1), 1, '1,000 impressions cost 10 and bring 10 clicks')
  assert.equal(cpcFromCpm(5, 0), null)
})

test('ROAS calculator', () => {
  const out = run(roasCalculator)
  assert.equal(value(out, 'ROAS'), '4.2x')
  assert.equal(value(out, 'Break-even ROAS'), '2.5x')
  assert.equal(value(out, 'Profit after ad spend'), '1,360.00')
  const losing = run(roasCalculator, { revenue: 3000 })
  assert.equal(value(losing, 'Loss after ad spend'), '800.00')
  assert.match(losing.results[1].hint, /lose money/)
  assert.equal(run(roasCalculator, { margin: '' }).results.length, 1)
  assert.equal(value(run(roasCalculator, { mode: 'revenue' }), 'Revenue needed'), '8,000.00')
  assert.equal(value(run(roasCalculator, { mode: 'spend' }), 'Highest ad spend'), '2,100.00')
  assert.match(run(roasCalculator, { spend: 0 }).error, /more than 0/)
  assert.match(run(roasCalculator, { revenue: -5 }).error, /negative/)
})

test('conversion rate calculator', () => {
  const out = run(conversionRateCalculator, { revenue: 9000 })
  assert.equal(value(out, 'Conversion rate'), '3%')
  assert.equal(out.results[0].hint, '1 in 33.3 visitors converts')
  assert.equal(value(out, 'Revenue per visitor'), '1.80')
  assert.equal(value(out, 'Average value per conversion'), '60.00')
  assert.equal(value(run(conversionRateCalculator, { mode: 'conversions' }), 'Expected conversions'), '150')
  assert.equal(value(run(conversionRateCalculator, { mode: 'visitors', conversions: 100, rate: 3 }), 'Visitors needed'), '3,334')
  assert.match(run(conversionRateCalculator, { conversions: 6000 }).note, /more conversions than visitors/)
  assert.match(run(conversionRateCalculator, { visitors: 0 }).error, /more than 0/)
})

test('CTR calculator', () => {
  assert.equal(value(run(ctrCalculator), 'Click-through rate'), '2%')
  assert.equal(value(run(ctrCalculator, { clicks: 37, impressions: 12000 }), 'Click-through rate'), '0.308%')
  assert.equal(value(run(ctrCalculator, { mode: 'clicks' }), 'Expected clicks'), '960')
  assert.equal(value(run(ctrCalculator, { mode: 'impressions', clicks: 500, ctr: 1.5 }), 'Impressions needed'), '33,334')
  assert.match(run(ctrCalculator, { clicks: 50000 }).error, /more than impressions/)
})

test('CPM calculator', () => {
  assert.equal(value(run(cpmCalculator), 'CPM'), '6.00')
  assert.equal(run(cpmCalculator).results[0].hint, '0.006 per impression', 'not rounded up to 0.01')
  assert.equal(run(cpmCalculator, { cost: 500, impressions: 250000 }).results[0].hint, '0.002 per impression', 'not 0.00')
  assert.equal(value(run(cpmCalculator, { mode: 'cost' }), 'Campaign cost'), '1,500.00')
  assert.equal(value(run(cpmCalculator, { mode: 'impressions', cost: 1000, cpm: 7 }), 'Impressions'), '142,857')
  assert.match(run(cpmCalculator, { mode: 'impressions', cpm: 0 }).error, /more than 0/)
})

test('CPC calculator', () => {
  assert.equal(value(run(cpcCalculator), 'Cost per click'), '1.20')
  assert.equal(value(run(cpcCalculator, { mode: 'cost' }), 'Campaign cost'), '900.00')
  assert.equal(value(run(cpcCalculator, { mode: 'clicks', cost: 100, cpc: 0.3 }), 'Clicks'), '333')
  assert.equal(value(run(cpcCalculator, { mode: 'clicks', cost: 0.3, cpc: 0.1 }), 'Clicks'), '3', 'no floating-point drop to 2')
  assert.equal(value(run(cpcCalculator, { mode: 'fromCpm' }), 'Cost per click'), '0.89')
  assert.match(run(cpcCalculator, { mode: 'fromCpm', ctr: 0 }).error, /more than 0%/)
})
