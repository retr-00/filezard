import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  paymentFor, amortize, growthFactor, compoundBalance, yearsMonths,
  loanCalculator, emiCalculator, mortgageCalculator, compoundInterest, simpleInterest, sipCalculator,
  cagrCalculator, inflationCalculator, savingsGoalCalculator, ruleOf72, roiCalculator,
} from './finance.js'
import { specValues, visibleOptions } from '../util.js'

const close = (actual, expected, abs = 0.005) => assert.ok(Math.abs(actual - expected) <= abs, `${actual} ≉ ${expected}`)
const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('level payment: textbook values', () => {
  // 100,000 at 12% a year for 12 months: i = 1%, payment = 1000 / (1 − 1.01^−12) = 8,884.88
  close(paymentFor(100000, 0.01, 12), 8884.88)
  // 200,000 at 6.5% for 30 years: the widely published $1,264.14 a month
  close(paymentFor(200000, 0.065 / 12, 360), 1264.14)
  assert.equal(paymentFor(12000, 0, 12), 1000, '0% splits the principal evenly')
})

test('the schedule repays exactly the principal', () => {
  for (const [p, i, n] of [[100000, 0.01, 12], [200000, 0.065 / 12, 360], [5000, 0, 10], [1e7, 0.08 / 52, 1040]]) {
    const pay = paymentFor(p, i, n)
    const plan = amortize(p, i, n, pay)
    assert.equal(plan.rows.length, n)
    assert.equal(plan.rows.at(-1).balance, 0)
    close(plan.rows.reduce((s, r) => s + r.principal, 0), p, p * 1e-9)
    close(plan.totalPaid, pay * n, p * 1e-9)
    close(plan.totalInterest, pay * n - p, p * 1e-9)
  }
  // First month of the 200k loan: interest = 200,000 × 6.5%/12 = 1,083.33
  close(amortize(200000, 0.065 / 12, 360, paymentFor(200000, 0.065 / 12, 360)).rows[0].interest, 1083.33)
})

test('extra payments shorten the loan and save interest', () => {
  const pay = paymentFor(100000, 0.01, 12)
  const plan = amortize(100000, 0.01, 12, pay, { extra: 1000 })
  assert.ok(plan.rows.length < 12)
  close(plan.rows.reduce((s, r) => s + r.principal, 0), 100000, 1e-6)
  assert.ok(plan.totalInterest < amortize(100000, 0.01, 12, pay).totalInterest)
})

test('loan calculator', () => {
  const out = run(loanCalculator, { amount: 200000, rate: 6.5, term: 30 })
  assert.equal(out.results[0].label, 'Monthly payment')
  assert.equal(out.results[0].value, '1,264.14')
  assert.equal(result(out, 'Total interest'), '255,088.98')
  assert.equal(result(out, 'Number of payments'), '360')
  assert.equal(out.table.rows.length, 30)
  assert.equal(out.table.rows.at(-1)[4], '0.00')
  assert.equal(run(loanCalculator, { amount: 12000, rate: 0, term: 12, termUnit: 'months', schedule: 'period' }).table.rows.length, 12)
  assert.equal(run(loanCalculator, { amount: 0 }).error, 'Enter a loan amount greater than 0.')
  assert.equal(run(loanCalculator, { rate: -1 }).error, 'Enter a yearly interest rate from 0 to 100%.')
  const extra = run(loanCalculator, { amount: 100000, rate: 12, term: 1, extra: 1000 })
  assert.match(result(extra, 'Paid off after'), /^11 payments/)
  assert.ok(result(extra, 'Interest saved by paying extra'))
  const weekly = run(loanCalculator, { frequency: 'weekly' })
  assert.equal(weekly.results[0].label, 'Weekly payment')
  assert.equal(result(weekly, 'Number of payments'), '260')
})

test('EMI preset: monthly, with EMI wording', () => {
  assert.equal(emiCalculator.inputs.some(i => i.key === 'frequency'), false)
  const out = run(emiCalculator)
  // 5 lakh at 9% for 5 years: published EMI ₹10,379
  const i = 0.09 / 12
  const expected = (500000 * i * (1 + i) ** 60) / ((1 + i) ** 60 - 1)
  assert.equal(out.results[0].label, 'Monthly EMI')
  assert.equal(out.results[0].value, expected.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  assert.equal(Math.round(expected), 10379)
})

test('mortgage: payment breakdown and PMI', () => {
  const out = run(mortgageCalculator)
  // 400k home, 20% down → 320k loan at 6.5% for 30 years = 1.6 × the 200k payment
  assert.equal(result(out, 'Principal and interest'), '2,022.62')
  assert.equal(result(out, 'Loan amount'), '320,000.00')
  assert.equal(result(out, 'Property tax'), '333.33 a month')
  assert.equal(result(out, 'Home insurance'), '125.00 a month')
  assert.equal(result(out, 'Monthly payment'), '2,480.95')
  assert.equal(result(out, 'PMI'), 'None (20% or more down)')

  // 10% down on 300k: PMI of 270,000 × 0.5% ÷ 12 = 112.50 until the balance reaches 78% (234,000).
  const pmi = run(mortgageCalculator, { price: 300000, downPercent: 10, rate: 7, taxRate: 0, insurance: 0 })
  const i = 0.07 / 12
  const pay = (270000 * i) / (1 - (1 + i) ** -360)
  let k = 0
  while (270000 * (1 + i) ** k - (pay * ((1 + i) ** k - 1)) / i > 234000) k++
  assert.equal(result(pmi, 'PMI'), `112.50 a month for ${yearsMonths(k)}`)
  close(Number(result(pmi, 'Monthly payment').replace(/,/g, '')), pay + 112.5, 0.006)

  assert.equal(run(mortgageCalculator, { downType: 'amount', downAmount: 400000 }).error, 'The down payment covers the whole price, so there is no loan.')
  assert.deepEqual(visibleOptions(mortgageCalculator, specValues(mortgageCalculator, { downType: 'amount' })).filter(o => o.key.startsWith('down')).map(o => o.key), ['downType', 'downAmount'])
})

test('compound interest against known balances', () => {
  close(10000 * growthFactor(0.05, 1, 10), 16288.95)
  close(10000 * growthFactor(0.05, 12, 10), 16470.09)
  close(10000 * growthFactor(0.05, 365, 10), 16486.65)
  close(10000 * growthFactor(0.05, Infinity, 10), 10000 * Math.exp(0.5))
  // 100 a month at 6% compounded monthly for 10 years: 100 × (1.005^120 − 1) / 0.005 = 16,387.93
  close(compoundBalance({ rate: 0.06, perYear: 12, years: 10, deposit: 100, depositsPerYear: 12 }), 16387.93)
  close(compoundBalance({ rate: 0.06, perYear: 12, years: 10, deposit: 100, depositsPerYear: 12, timing: 'start' }), 16387.93 * 1.005, 0.01)
  // Yearly deposits with monthly compounding: each deposit grows by (1 + 0.06/12)^(12 × years left).
  const direct = [1, 2, 3].reduce((s, k) => s + 1000 * (1 + 0.005) ** (12 * (3 - k)), 0)
  close(compoundBalance({ rate: 0.06, perYear: 12, years: 3, deposit: 1000, depositsPerYear: 1 }), direct, 1e-9)

  const out = run(compoundInterest, { compounding: 'yearly' })
  assert.equal(out.results[0].value, '16,288.95')
  assert.equal(result(out, 'Interest earned'), '6,288.95')
  assert.equal(result(out, 'Effective yearly rate (APY)'), '5%')
  assert.equal(out.table.rows.length, 10)
  assert.equal(out.table.rows[0][3], '10,500.00')
  assert.equal(result(run(compoundInterest, {}), 'Effective yearly rate (APY)'), '5.1162%')
  const withDeposits = run(compoundInterest, { principal: 0, rate: 6, deposit: 100 })
  assert.equal(withDeposits.results[0].value, '16,387.93')
  assert.equal(result(withDeposits, 'Total deposited'), '12,000.00')
  // The yearly interest column adds up to the total interest.
  const sum = withDeposits.table.rows.reduce((s, r) => s + Number(r[2].replace(/,/g, '')), 0)
  close(sum, 4387.93, 0.06)
})

test('simple interest', () => {
  const out = run(simpleInterest)
  assert.equal(out.results[0].value, '1,500.00')
  assert.equal(out.results[1].value, '11,500.00')
  assert.equal(run(simpleInterest, { time: 90, timeUnit: 'days' }).results[0].value, '123.29')
  assert.equal(run(simpleInterest, { time: 90, timeUnit: 'days', dayBasis: '360' }).results[0].value, '125.00')
  assert.equal(run(simpleInterest, { time: 18, timeUnit: 'months' }).results[0].value, '750.00')
})

test('SIP: monthly instalments at the start of each month', () => {
  // 1,000 a month at 12% for 10 years: 1000 × (1.01^120 − 1)/0.01 × 1.01 = 2,32,339.08
  assert.equal(run(sipCalculator, { monthly: 1000 }).results[0].value, '232,339.08')
  assert.equal(result(run(sipCalculator, { monthly: 1000 }), 'Total invested'), '120,000.00')
  // Step-up: year y invests P × 1.1^(y−1) a month; each year is an annuity due grown to the end.
  const i = 0.01
  let expected = 0
  for (let y = 0; y < 5; y++) {
    const yearValue = 1000 * 1.1 ** y * (((1 + i) ** 12 - 1) / i) * (1 + i)
    expected += yearValue * (1 + i) ** (12 * (5 - y - 1))
  }
  const stepped = run(sipCalculator, { monthly: 1000, years: 5, stepUp: 10 })
  assert.equal(stepped.results[0].value, expected.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  assert.equal(result(stepped, 'Total invested'), (12000 * (1 + 1.1 + 1.21 + 1.331 + 1.4641)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  assert.equal(run(sipCalculator, { years: 2.5 }).error, 'Enter a whole number of years from 1 to 100.')
})

test('CAGR, inflation and ROI', () => {
  assert.equal(run(cagrCalculator).results[0].value, '14.87%') // 2^(1/5) − 1
  assert.equal(run(cagrCalculator, { start: 100, end: 50, years: 2 }).results[0].value, '-29.289%')
  assert.equal(run(cagrCalculator, { start: 0 }).error, 'The starting value must be greater than 0.')
  // 10× in one day: 10^365 overflows a double, so this is an error, not "∞%".
  assert.match(run(cagrCalculator, { start: 1, end: 10, years: 1 / 365 }).error, /too large to show/)
  const inflation = run(inflationCalculator)
  assert.equal(inflation.results[0].value, '1,343.92') // 1000 × 1.03^10
  assert.equal(inflation.results[1].value, '744.09') // 1000 ÷ 1.03^10
  const roi = run(roiCalculator, { years: 3 })
  assert.equal(roi.results[0].value, '50%')
  assert.equal(result(roi, 'Gain'), '500.00')
  assert.equal(result(roi, 'Annualised return'), '14.471%') // 1.5^(1/3) − 1
  assert.equal(result(run(roiCalculator, { returned: 800 }), 'Loss'), '200.00')
  const instant = run(roiCalculator, { years: 0.000001 }) // 1.5^1000000 overflows
  assert.equal(instant.results[0].value, '50%', 'the ROI itself is still shown')
  assert.equal(result(instant, 'Annualised return'), undefined)
  assert.match(instant.note, /too large to show/)
})

test('savings goal', () => {
  // 10,000 in 5 years at 6%: 10000 × 0.005 / (1.005^60 − 1) = 143.33 a month
  assert.equal(run(savingsGoalCalculator, { goal: 10000, rate: 6, years: 5 }).results[0].value, '143.33')
  assert.equal(run(savingsGoalCalculator, { goal: 10000, rate: 0, years: 5 }).results[0].value, '166.67')
  assert.equal(run(savingsGoalCalculator, { goal: 1000, current: 5000 }).results[0].value, '0.00')
  // 500 a month with no interest: 20 months. At 6%: ln(1.1)/ln(1.005) = 19.1 → 20 months.
  assert.equal(run(savingsGoalCalculator, { mode: 'time', goal: 10000, rate: 0, monthly: 500 }).results[0].value, '1 year 8 months')
  assert.equal(run(savingsGoalCalculator, { mode: 'time', goal: 10000, rate: 6, monthly: 500 }).results[0].value, '1 year 8 months')
  assert.equal(run(savingsGoalCalculator, { mode: 'time', goal: 10000, rate: 0, monthly: 0 }).error, 'With no saving and no interest the goal is never reached.')
})

test('rule of 72', () => {
  const out = run(ruleOf72)
  assert.equal(out.results[0].value, '9 years')
  assert.equal(out.results[1].value, '9.006 years') // ln 2 / ln 1.08
  assert.equal(out.results[2].value, '8.664 years') // ln 2 / 0.08
  const rate = run(ruleOf72, { mode: 'rate', years: 10 })
  assert.equal(rate.results[0].value, '7.2%')
  assert.equal(rate.results[1].value, '7.177%') // 2^(1/10) − 1
  assert.match(run(ruleOf72, { mode: 'rate', years: 0.000001 }).error, /too large to show/, '2^1000000 overflows')
  assert.equal(run(ruleOf72, { rate: 0 }).error, 'Enter a yearly return greater than 0%.')
})

test('yearsMonths', () => {
  assert.equal(yearsMonths(20), '1 year 8 months')
  assert.equal(yearsMonths(24), '2 years')
  assert.equal(yearsMonths(1), '1 month')
  assert.equal(yearsMonths(0), '0 months')
})
