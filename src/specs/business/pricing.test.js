import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  priceAfterDiscount, discountPercent, stackedDiscount, priceBeforeDiscount,
  marginPercent, markupPercent, priceFromMargin, priceFromMarkup, costFromMargin, costFromMarkup,
  markupToMargin, marginToMarkup, breakEven, tieredCommission, growthSeries, profitMargins,
  discountCalculator, marginCalculator, markupCalculator, profitMarginCalculator,
  breakEvenCalculator, revenueCalculator, commissionCalculator,
} from './pricing.js'
import { amount, percent, multiple, ceilWhole } from './calc-format.js'
import { specValues, visibleOptions } from '../util.js'

const close = (actual, expected, digits = 9) => assert.equal(Number(actual.toFixed(digits)), expected)
const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const value = (out, label) => out.results.find(r => r.label === label)?.value

test('amount and percent formatting', () => {
  assert.equal(amount(1234.5), '1,234.50')
  assert.equal(amount(1.005), '1.01', 'decimal rounding, not binary')
  assert.equal(amount(2.675), '2.68')
  assert.equal(amount(0.1 + 0.2), '0.30')
  assert.equal(amount(-0.001), '0.00', 'no negative zero')
  assert.equal(amount(-12.5), '-12.50')
  assert.equal(amount(NaN), '—')
  assert.equal(percent(28.000000000000004), '28%')
  assert.equal(percent(100 / 3), '33.33%')
  assert.equal(multiple(4.256), '4.26x')
  assert.equal(ceilWhole(400.00000000001), 400)
  assert.equal(ceilWhole(400.2), 401)
})

test('discount formulas', () => {
  assert.equal(priceAfterDiscount(80, 25), 60)
  assert.equal(discountPercent(80, 60), 25)
  assert.equal(discountPercent(0, 10), null)
  close(stackedDiscount(20, 10), 28)
  close(stackedDiscount(50, 50), 75)
  assert.equal(priceBeforeDiscount(60, 25), 80)
  assert.equal(priceBeforeDiscount(60, 100), null)
})

test('discount calculator modes', () => {
  const pct = run(discountCalculator)
  assert.equal(value(pct, 'Sale price'), '60.00')
  assert.equal(value(pct, 'You save'), '20.00')
  const taxed = run(discountCalculator, { price: 19.99, percentOff: 15, tax: 8.25 })
  assert.equal(value(taxed, 'Sale price'), '16.99')
  assert.equal(value(taxed, 'Sales tax (8.25%)'), '1.40')
  assert.equal(value(taxed, 'Price with tax'), '18.39')
  assert.equal(value(run(discountCalculator, { mode: 'amount' }), 'Discount'), '18.75%')
  assert.match(run(discountCalculator, { mode: 'amount', amountOff: 100 }).error, /more than the original/)
  assert.equal(value(run(discountCalculator, { mode: 'find' }), 'Discount'), '25%')
  assert.match(run(discountCalculator, { mode: 'find', salePrice: 100 }).error, /25% increase/)
  const stacked = run(discountCalculator, { mode: 'stacked', price: 200 })
  assert.equal(value(stacked, 'Final price'), '144.00')
  assert.equal(value(stacked, 'Total discount'), '28%')
  assert.equal(value(run(discountCalculator, { mode: 'original' }), 'Original price'), '80.00')
  assert.match(run(discountCalculator, { percentOff: 120 }).error, /between 0% and 100%/)
  assert.match(run(discountCalculator, { mode: 'original', percentOff: 100 }).error, /less than 100%/)
})

test('margin and markup are different numbers for the same price', () => {
  assert.equal(marginPercent(60, 100), 40)
  close(markupPercent(60, 100), 66.666666667)
  assert.equal(marginPercent(10, 0), null)
  assert.equal(markupPercent(0, 10), null)
  assert.equal(priceFromMargin(75, 25), 100)
  assert.equal(priceFromMargin(75, 100), null)
  assert.equal(priceFromMarkup(80, 25), 100)
  assert.equal(costFromMargin(100, 40), 60)
  assert.equal(costFromMarkup(150, 50), 100)
  assert.equal(costFromMarkup(150, -100), null)
  close(markupToMargin(50), 33.333333333)
  close(marginToMarkup(25), 33.333333333)
  assert.equal(marginToMarkup(100), null)
  // Converting one way and back returns the start.
  close(marginToMarkup(markupToMargin(37.5)), 37.5)
})

test('margin calculator', () => {
  const out = run(marginCalculator)
  assert.equal(value(out, 'Gross margin'), '40%')
  assert.equal(value(out, 'Markup'), '66.67%')
  assert.equal(value(out, 'Profit per unit'), '40.00')
  const price = run(marginCalculator, { mode: 'costMargin', cost: 75, margin: 25 })
  assert.equal(value(price, 'Selling price'), '100.00')
  assert.equal(value(price, 'Markup'), '33.33%')
  assert.equal(value(run(marginCalculator, { mode: 'priceMargin', price: 50, margin: 30 }), 'Highest cost'), '35.00')
  assert.equal(value(run(marginCalculator, { cost: 120, price: 100 }), 'Loss per unit'), '20.00')
  assert.match(run(marginCalculator, { price: 0 }).error, /more than 0/)
  assert.match(run(marginCalculator, { mode: 'costMargin', margin: 100 }).error, /below 100%/)
  assert.deepEqual(visibleOptions(marginCalculator, specValues(marginCalculator, { mode: 'costMargin' })).map(o => o.key), ['mode', 'cost', 'margin'])
})

test('markup calculator', () => {
  const out = run(markupCalculator)
  assert.equal(value(out, 'Selling price'), '90.00')
  assert.equal(value(out, 'Gross margin'), '33.33%')
  assert.equal(value(run(markupCalculator, { mode: 'costPrice', cost: 80, price: 100 }), 'Markup'), '25%')
  assert.equal(value(run(markupCalculator, { mode: 'costPrice', cost: 80, price: 100 }), 'Gross margin'), '20%')
  assert.equal(value(run(markupCalculator, { mode: 'priceMarkup', price: 150, markup: 50 }), 'Cost'), '100.00')
  assert.match(run(markupCalculator, { mode: 'costPrice', cost: 0 }).error, /more than 0/)
  assert.match(run(markupCalculator, { markup: -100 }).error, /−100%/)
})

test('profit margin calculator', () => {
  const m = profitMargins(250000, 150000, 60000, 12000)
  assert.deepEqual([m.gross, m.operatingProfit, m.net], [100000, 40000, 28000])
  close(m.grossMargin, 40)
  close(m.operatingMargin, 16)
  close(m.netMargin, 11.2)
  const out = run(profitMarginCalculator)
  assert.equal(value(out, 'Gross margin'), '40%')
  assert.equal(value(out, 'Operating margin'), '16%')
  assert.equal(value(out, 'Net profit margin'), '11.2%')
  assert.equal(out.table.rows.length, 7)
  const grossOnly = run(profitMarginCalculator, { operating: '', other: '' })
  assert.deepEqual(grossOnly.results.map(r => r.label), ['Gross margin'])
  assert.equal(grossOnly.table.rows.length, 3)
  assert.match(run(profitMarginCalculator, { revenue: 0 }).error, /more than 0/)
})

test('break-even', () => {
  const be = breakEven(12000, 50, 20)
  assert.equal(be.units, 400)
  assert.equal(be.revenue, 20000)
  assert.equal(be.contributionRatio, 60)
  assert.equal(breakEven(1000, 10, 10), null)
  assert.equal(breakEven(1000, 7, 3).wholeUnits, 250)
  assert.equal(breakEven(1000, 9, 6).wholeUnits, 334, '333.33 rounds up')
  const out = run(breakEvenCalculator, { target: 3000, expected: 500 })
  assert.equal(value(out, 'Break-even point'), '400 units')
  assert.equal(value(out, 'Break-even sales'), '20,000.00')
  assert.equal(value(out, 'Units for 3,000.00 profit'), '500')
  assert.equal(value(out, 'Margin of safety'), '20%')
  assert.equal(value(out, 'Expected profit'), '3,000.00')
  assert.equal(value(run(breakEvenCalculator, { mode: 'ratio' }), 'Break-even sales'), '20,000.00')
  assert.match(run(breakEvenCalculator, { price: 20 }).error, /higher than the variable cost/)
})

test('revenue calculator', () => {
  assert.equal(value(run(revenueCalculator), 'Revenue'), '30,000.00')
  const net = run(revenueCalculator, { returns: 4 })
  assert.equal(value(net, 'Net revenue'), '28,800.00')
  assert.equal(value(net, 'Returned or refunded'), '1,200.00')
  assert.equal(value(run(revenueCalculator, { mode: 'customers' }), 'Revenue'), '45,000.00')
  const series = growthSeries(1000, 10, 3)
  close(series[2], 1331)
  const growth = run(revenueCalculator, { mode: 'growth', start: 1000, growth: 10, periods: 3 })
  assert.equal(value(growth, 'Revenue in period 3'), '1,331.00')
  assert.equal(value(growth, 'Total over 3 periods'), '3,641.00')
  assert.deepEqual(growth.table.rows[2], ['3', '1,331.00', '3,641.00'])
  assert.match(run(revenueCalculator, { mode: 'growth', periods: 2.5 }).error, /whole number/)
  assert.match(run(revenueCalculator, { mode: 'growth', periods: 500 }).error, /1 to 120/)
})

test('commission calculator', () => {
  const out = run(commissionCalculator, { base: 3000 })
  assert.equal(value(out, 'Commission'), '1,250.00')
  assert.equal(value(out, 'Total pay (base + commission)'), '4,250.00')
  assert.equal(tieredCommission(25000, 10000, 4, 7), 1450)
  assert.equal(tieredCommission(25000, 10000, 4, 7, 'whole'), 1750)
  assert.equal(tieredCommission(8000, 10000, 4, 7), 320)
  assert.equal(tieredCommission(10000, 10000, 4, 7, 'whole'), 400, 'the higher rate starts above the threshold')
  const tiered = run(commissionCalculator, { mode: 'tiered' })
  assert.equal(value(tiered, 'Commission'), '1,450.00')
  assert.equal(value(tiered, 'Effective rate'), '5.8%')
  assert.equal(tiered.table.rows[1][3], '1,050.00')
  assert.equal(value(run(commissionCalculator, { mode: 'target' }), 'Sales needed'), '40,000.00')
  assert.equal(value(run(commissionCalculator, { mode: 'findRate' }), 'Commission rate'), '5%')
  assert.match(run(commissionCalculator, { base: -1 }).error, /Base pay/)
  assert.match(run(commissionCalculator, { mode: 'target', rate: 0 }).error, /more than 0%/)
})
