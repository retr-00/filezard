import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  tipCalculator, splitBillCalculator, unitPriceCalculator, salesTaxCalculator, fuelCostCalculator,
  electricityCostCalculator, salaryConverter, freelanceRateCalculator, periodsPerYear,
} from './everyday.js'
import { specValues } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('tip calculator', () => {
  // 84.50 × 18% = 15.21; total 99.71; ÷ 3 = 33.2366…
  const out = run(tipCalculator, { bill: 84.5, tipPercent: 18, people: 3 })
  assert.equal(result(out, 'Tip'), '15.21')
  assert.equal(result(out, 'Total'), '99.71')
  assert.equal(result(out, 'Each person pays'), '33.24')
  assert.equal(result(out, 'Tip per person'), '5.07')
  assert.deepEqual(out.table.rows[4], ['20%', '16.90', '101.40', '33.80'])
  // Rounding each share up to 34: total 102, tip 17.50 = 20.71% of 84.50
  const rounded = run(tipCalculator, { bill: 84.5, tipPercent: 18, people: 3, round: 'share' })
  assert.equal(result(rounded, 'Each person pays'), '34.00')
  assert.equal(result(rounded, 'Tip'), '17.50')
  assert.equal(result(rounded, 'Tip after rounding'), '20.71%')
  assert.equal(result(run(tipCalculator, { bill: 84.5, tipPercent: 18, round: 'total' }), 'Tip'), '15.50')
  assert.equal(result(run(tipCalculator, { bill: 100, tipPercent: 0, round: 'total' }), 'Total'), '100.00', 'a whole total is not rounded up again')
  assert.equal(run(tipCalculator, { people: 2.5 }).error, 'Split between 1 and 1,000 people (whole number).')
})

test('split bill: exact cents add up', () => {
  const thirds = run(splitBillCalculator, { bill: 100, tipPercent: 0, people: 3 })
  assert.equal(thirds.results[0].value, '33.33')
  assert.equal(thirds.results[0].hint, '1 person pays 33.34 so it adds up')
  const even = run(splitBillCalculator)
  assert.equal(even.results[0].value, '33.00') // (120 + 10%) ÷ 4
  assert.equal(even.results[0].hint, undefined)
  assert.equal(result(even, 'Tip'), '12.00')
  const whole = run(splitBillCalculator, { bill: 100, tipPercent: 0, people: 3, rounding: 'whole' })
  assert.equal(whole.results[0].value, '34.00')
  assert.equal(result(whole, 'Extra from rounding (add to the tip or keep)'), '2.00')
  const five = run(splitBillCalculator, { rounding: 'five' })
  assert.equal(five.results[0].value, '35.00')
  assert.equal(result(five, 'Collected'), '140.00')
  assert.equal(run(splitBillCalculator, { tipPercent: '' }).results[0].value, '30.00', 'a blank tip means no tip')
})

test('unit price comparison', () => {
  const out = run(unitPriceCalculator)
  // A: 3.49 / 500 g = 6.98 per kg; B: 5.99 per kg
  assert.equal(out.results[0].value, 'Item B')
  assert.equal(out.results[0].hint, '0.60 per 100 g')
  assert.equal(result(out, 'Saving against the dearest'), '14.18%') // 1 − 5.99/6.98
  assert.deepEqual(out.table.columns, ['Item', 'Price', 'Size', 'Per 100 g', 'Per kg', 'Compared with best'])
  assert.deepEqual(out.table.rows[0], ['Item A', '3.49', '500 g', '0.70', '6.98', '+16.53%'])
  assert.equal(out.table.rows[1][5], 'Best')
  // 2 lb (907.18474 g) for 4.00 = 4.41 per kg beats 4.50 per kg
  assert.equal(run(unitPriceCalculator, { priceA: 4, sizeA: 2, unitA: 'lb', priceB: 4.5, sizeB: 1, unitB: 'kg' }).results[0].value, 'Item A')
  assert.equal(run(unitPriceCalculator, { priceC: 2.99, sizeC: 250, unitC: 'g', priceB: 0.698 * 10 }).results[0].value, 'Item A and Item B')
  assert.match(run(unitPriceCalculator, { unitB: 'l' }).error, /measured by volume/)
  assert.match(run(unitPriceCalculator, { priceC: 2 }).error, /item C/)
  const count = run(unitPriceCalculator, { priceA: 6, sizeA: 12, unitA: 'item', priceB: 10, sizeB: 24, unitB: 'item' })
  assert.deepEqual(count.table.columns, ['Item', 'Price', 'Size', 'Per item', 'Compared with best'])
  assert.equal(count.results[0].value, 'Item B')
})

test('sales tax: adding and removing', () => {
  const add = run(salesTaxCalculator)
  assert.equal(result(add, 'Price with tax'), '120.00')
  assert.equal(result(add, 'Tax to add'), '20.00')
  assert.equal(result(add, 'Tax as a share of the total'), '16.667%')
  const remove = run(salesTaxCalculator, { mode: 'remove', amount: 120 })
  assert.equal(result(remove, 'Price before tax'), '100.00')
  assert.equal(result(remove, 'Tax included'), '20.00')
  // Removing 18% GST from 100: 100 ÷ 1.18 = 84.75, not 100 × 0.82 = 82
  const gst = run(salesTaxCalculator, { mode: 'remove', amount: 100, rate: 18 })
  assert.equal(result(gst, 'Price before tax'), '84.75')
  assert.equal(result(gst, 'Tax included'), '15.25')
  assert.equal(result(gst, 'Half of the tax (e.g. CGST and SGST each)'), '7.63')
})

test('fuel cost', () => {
  // 500 km at 6.5 L/100 km = 32.5 L × 1.80 = 58.50
  assert.equal(run(fuelCostCalculator, { distance: 500, efficiency: 6.5 }).results[0].value, '58.50')
  // 300 miles at 30 mpg (US) = 10 US gallons × 3.50 = 35.00
  const us = run(fuelCostCalculator, { distance: 300, distanceUnit: 'mi', efficiency: 30, efficiencyUnit: 'mpgus', price: 3.5, priceUnit: 'galus' })
  assert.equal(us.results[0].value, '35.00')
  assert.equal(result(us, 'Fuel needed'), '37.85 L (10 US gal)')
  assert.equal(result(us, 'Cost per mile'), '0.12')
  const trip = run(fuelCostCalculator, { roundTrip: true, people: 2 })
  assert.equal(trip.results[0].label, 'Round-trip fuel cost')
  assert.equal(trip.results[0].value, '25.20') // 200 km × 7 L/100 km × 1.80
  assert.equal(result(trip, 'Cost per person'), '12.60')
  assert.equal(run(fuelCostCalculator, { efficiency: 0 }).error, 'Enter a fuel economy greater than 0.')
})

test('electricity cost', () => {
  // 100 W × 5 h = 0.5 kWh a day; 182.5 kWh a year at 0.15
  const out = run(electricityCostCalculator)
  assert.equal(result(out, 'Cost per day of use'), '0.08')
  assert.equal(result(out, 'Cost per year'), '27.38')
  assert.equal(result(out, 'Cost per month'), '2.28')
  assert.equal(result(out, 'Energy per year'), '182.5 kWh')
  // 2 kW for 3 h on 5 days a week: 6 kWh a day, 6 × 5 × 365/7 = 1,564.29 kWh a year
  const heater = run(electricityCostCalculator, { power: 2, powerUnit: 'kw', hours: 3, daysPerWeek: 5, price: 0.3 })
  assert.equal(result(heater, 'Cost per day of use'), '1.80')
  assert.equal(result(heater, 'Cost per year'), '469.29')
  assert.equal(result(heater, 'Cost per month'), '39.11')
  assert.equal(run(electricityCostCalculator, { hours: 25 }).error, 'Hours per day must be from 0 to 24.')
})

test('electricity cost: the power field shows the unit chosen in "Power in"', () => {
  const power = electricityCostCalculator.inputs.find(i => i.key === 'power')
  assert.equal(power.unit(specValues(electricityCostCalculator)), 'W')
  assert.equal(power.unit(specValues(electricityCostCalculator, { powerUnit: 'kw' })), 'kW')
  assert.equal(power.help, 'On the label or the charger', 'the help no longer says watts when kW is chosen')
  // 2 kW for 1 hour a day is 2 kWh, the same as 2,000 W.
  assert.equal(result(run(electricityCostCalculator, { power: 2, powerUnit: 'kw', hours: 1 }), 'Energy per day of use'), '2 kWh')
  assert.equal(result(run(electricityCostCalculator, { power: 2000, powerUnit: 'w', hours: 1 }), 'Energy per day of use'), '2 kWh')
})

test('salary converter', () => {
  const work = { hoursPerWeek: 40, daysPerWeek: 5, weeksPerYear: 52 }
  assert.equal(periodsPerYear('hour', work), 2080)
  assert.equal(periodsPerYear('biweek', work), 26)
  const out = run(salaryConverter)
  assert.equal(result(out, 'Yearly'), '52,000.00')
  assert.equal(result(out, 'Monthly'), '4,333.33')
  assert.deepEqual(out.table.rows.map(r => r[1]), ['25.00', '200.00', '1,000.00', '2,000.00', '2,166.67', '4,333.33', '52,000.00'])
  assert.equal(result(run(salaryConverter, { amount: 60000, period: 'year' }), 'Hourly'), '28.85')
  assert.equal(result(run(salaryConverter, { weeksPerYear: 50 }), 'Yearly'), '50,000.00')
})

test('freelance rate', () => {
  // (60,000 ÷ 0.75 + 6,000) ÷ (46 weeks × 40 h × 70%) = 86,000 ÷ 1,288 = 66.77
  const out = run(freelanceRateCalculator)
  assert.equal(result(out, 'Hourly rate'), '66.77')
  assert.equal(result(out, 'Day rate (8 hours)'), '534.16')
  assert.equal(result(out, 'Billable hours per year'), '1,288')
  assert.equal(result(out, 'Revenue needed per year'), '86,000.00')
  assert.equal(result(out, 'Tax set aside'), '20,000.00')
  assert.equal(result(run(freelanceRateCalculator, { margin: 10 }), 'Hourly rate'), '73.45')
  assert.equal(run(freelanceRateCalculator, { weeksOff: 52 }).error, 'Weeks off must be from 0 to 51.')
})
