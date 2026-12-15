// Money calculators: loans (EMI, mortgage), interest, investing and growth.
// Rates are nominal annual percentages. Results are estimates, not financial advice;
// each spec's notes say which formula and compounding it uses.
import { preset } from '../util.js'
import { money, pct, formatNumber, formatSig } from './format.js'

const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : NaN)
const optional = value => (value === '' || value === undefined || value === null ? 0 : num(value))

export const FREQUENCIES = {
  monthly: { perYear: 12, label: 'Monthly' },
  biweekly: { perYear: 26, label: 'Biweekly' },
  weekly: { perYear: 52, label: 'Weekly' },
  quarterly: { perYear: 4, label: 'Quarterly' },
  yearly: { perYear: 1, label: 'Yearly' },
}

const FREQUENCY_CHOICES = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'biweekly', label: 'Every two weeks (26 a year)' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
]

/** "2 years 5 months" from a number of months. */
export function yearsMonths(months) {
  const whole = Math.round(months)
  const y = Math.floor(whole / 12)
  const m = whole % 12
  const parts = []
  if (y) parts.push(`${formatNumber(y)} ${y === 1 ? 'year' : 'years'}`)
  if (m || !y) parts.push(`${m} ${m === 1 ? 'month' : 'months'}`)
  return parts.join(' ')
}

// ── Loans ────────────────────────────────────────────────────────────────────

/** Level payment of an amortising loan: P·i / (1 − (1 + i)^−n), or P/n at 0%. */
export function paymentFor(principal, ratePerPeriod, periods) {
  if (!(periods > 0)) return NaN
  if (ratePerPeriod === 0) return principal / periods
  return (principal * ratePerPeriod) / (1 - Math.pow(1 + ratePerPeriod, -periods))
}

/**
 * Runs a loan payment by payment. Each payment pays the period's interest first; the
 * rest (plus any extra) reduces the balance. The last payment clears what is left.
 * Returns { rows: [{ period, payment, interest, principal, balance }], totalInterest, totalPaid }.
 */
export function amortize(principal, ratePerPeriod, periods, payment, { extra = 0, maxRows = 6000 } = {}) {
  const rows = []
  const tolerance = Math.max(principal, 1) * 1e-9
  let balance = principal
  let totalInterest = 0
  let totalPaid = 0
  for (let k = 1; k <= maxRows && balance > tolerance; k++) {
    const interest = balance * ratePerPeriod
    let toPrincipal = payment - interest + extra
    if (toPrincipal >= balance - tolerance || (k === periods && !extra)) toPrincipal = balance
    if (toPrincipal <= 0) break // the payment does not cover the interest
    balance -= toPrincipal
    if (balance < tolerance) balance = 0
    rows.push({ period: k, payment: toPrincipal + interest, interest, principal: toPrincipal, balance })
    totalInterest += interest
    totalPaid += toPrincipal + interest
  }
  return { rows, totalInterest, totalPaid, cleared: balance <= tolerance }
}

/** Rows grouped by year (perYear payments each): [year, paid, principal, interest, balance]. */
function yearlyRows(rows, perYear) {
  const out = []
  for (const row of rows) {
    const year = Math.ceil(row.period / perYear)
    let last = out[out.length - 1]
    if (!last || last.year !== year) { last = { year, paid: 0, principal: 0, interest: 0, balance: 0 }; out.push(last) }
    last.paid += row.payment
    last.principal += row.principal
    last.interest += row.interest
    last.balance = row.balance
  }
  return out
}

const PAYMENT_TABLE_LIMIT = 1200

function scheduleTable(plan, perYear, mode) {
  if (mode === 'none') return { table: undefined }
  if (mode === 'period') {
    const rows = plan.rows.slice(0, PAYMENT_TABLE_LIMIT)
    return {
      table: {
        columns: ['#', 'Payment', 'Principal', 'Interest', 'Balance'],
        rows: rows.map(r => [String(r.period), money(r.payment), money(r.principal), money(r.interest), money(r.balance)]),
      },
      truncated: plan.rows.length > PAYMENT_TABLE_LIMIT,
    }
  }
  return {
    table: {
      columns: ['Year', 'Paid', 'Principal', 'Interest', 'Balance'],
      rows: yearlyRows(plan.rows, perYear).map(r => [String(r.year), money(r.paid), money(r.principal), money(r.interest), money(r.balance)]),
    },
  }
}

const SCHEDULE_CHOICES = [
  { value: 'year', label: 'Schedule by year' },
  { value: 'period', label: 'Schedule by payment' },
  { value: 'none', label: 'No schedule' },
]

export const loanCalculator = {
  inputs: [
    { key: 'amount', label: 'Loan amount', type: 'number', default: 20000, min: 0 },
    { key: 'rate', label: 'Interest rate (yearly)', type: 'number', default: 7, min: 0, unit: '%' },
    { key: 'term', label: 'Loan term', type: 'number', default: 5, min: 0 },
    { key: 'termUnit', label: 'Term in', type: 'select', default: 'years', choices: [{ value: 'years', label: 'Years' }, { value: 'months', label: 'Months' }] },
    { key: 'frequency', label: 'Payments', type: 'select', default: 'monthly', choices: FREQUENCY_CHOICES },
    { key: 'extra', label: 'Extra payment each time (optional)', type: 'number', default: '', min: 0, optional: true, help: 'Goes straight to the balance and shortens the loan' },
    { key: 'schedule', label: 'Amortisation table', type: 'select', default: 'year', choices: SCHEDULE_CHOICES },
  ],
  compute(v) {
    const amount = num(v.amount)
    const rate = num(v.rate)
    const term = num(v.term)
    const extra = optional(v.extra)
    if (!(amount > 0)) return { error: 'Enter a loan amount greater than 0.' }
    if (!(rate >= 0) || rate > 100) return { error: 'Enter a yearly interest rate from 0 to 100%.' }
    if (!(term > 0)) return { error: 'Enter how long the loan lasts.' }
    if (!(extra >= 0)) return { error: 'The extra payment cannot be negative.' }
    const freq = FREQUENCIES[v.frequency] || FREQUENCIES.monthly
    const years = v.termUnit === 'months' ? term / 12 : term
    if (years > 100) return { error: 'Loan terms are limited to 100 years.' }
    const n = Math.round(years * freq.perYear)
    if (n < 1) return { error: 'The term is shorter than one payment period.' }

    const i = rate / 100 / freq.perYear
    const payment = paymentFor(amount, i, n)
    const plan = amortize(amount, i, n, payment, { extra })
    const emi = v.wording === 'emi'
    const payLabel = emi ? 'Monthly EMI' : `${freq.label} payment`

    const results = [
      { label: payLabel, value: money(payment), primary: true, hint: extra ? `plus ${money(extra)} extra` : undefined },
      { label: 'Total interest', value: money(plan.totalInterest), primary: true },
      { label: emi ? 'Loan amount (principal)' : 'Loan amount', value: money(amount) },
      { label: 'Total of all payments', value: money(plan.totalPaid) },
      { label: 'Number of payments', value: formatNumber(n) },
      { label: 'Interest share of payments', value: pct((plan.totalInterest / plan.totalPaid) * 100) },
    ]
    if (extra > 0) {
      const base = amortize(amount, i, n, payment)
      const months = (plan.rows.length * 12) / freq.perYear
      results.push({ label: 'Paid off after', value: `${formatNumber(plan.rows.length)} payments (about ${yearsMonths(months)})` })
      results.push({ label: 'Interest saved by paying extra', value: money(base.totalInterest - plan.totalInterest) })
    }
    const { table, truncated } = scheduleTable(plan, freq.perYear, v.schedule)
    return { results, table, note: truncated ? `The table shows the first ${formatNumber(PAYMENT_TABLE_LIMIT)} payments.` : undefined }
  },
  notes: 'Payment = P × i ÷ (1 − (1 + i)^−n), where i is the yearly rate divided by the number of payments a year and n is the number of payments. Interest compounds once per payment, as most lenders quote it. Figures are not rounded to the cent between payments, so a lender’s schedule can differ by a few cents. An estimate, not financial advice.',
}

export const emiCalculator = preset(loanCalculator, {
  fixed: { frequency: 'monthly', wording: 'emi' },
  defaults: { amount: 500000, rate: 9, term: 5 },
  notes: 'EMI = P × r × (1 + r)^n ÷ ((1 + r)^n − 1), where P is the loan amount, r the yearly rate ÷ 12 and n the number of months. Processing fees and insurance are not included. An estimate, not financial advice.',
})

export const mortgageCalculator = {
  inputs: [
    { key: 'price', label: 'Home price', type: 'number', default: 400000, min: 0 },
    { key: 'downType', label: 'Down payment as', type: 'select', default: 'percent', choices: [{ value: 'percent', label: 'Percent of price' }, { value: 'amount', label: 'Amount' }] },
    { key: 'downPercent', label: 'Down payment', type: 'number', default: 20, min: 0, max: 100, unit: '%', show: v => v.downType !== 'amount' },
    { key: 'downAmount', label: 'Down payment', type: 'number', default: 80000, min: 0, show: v => v.downType === 'amount' },
    { key: 'rate', label: 'Interest rate (yearly)', type: 'number', default: 6.5, min: 0, unit: '%' },
    { key: 'years', label: 'Loan term', type: 'number', default: 30, min: 1, max: 50, unit: 'years' },
    { key: 'taxRate', label: 'Property tax (optional)', type: 'number', default: 1, min: 0, unit: '% a year', optional: true, help: 'Percent of the home price each year' },
    { key: 'insurance', label: 'Home insurance (optional)', type: 'number', default: 1500, min: 0, unit: 'a year', optional: true },
    { key: 'hoa', label: 'HOA or service fees (optional)', type: 'number', default: '', min: 0, unit: 'a month', optional: true },
    { key: 'pmiRate', label: 'Mortgage insurance, PMI (optional)', type: 'number', default: 0.5, min: 0, unit: '% a year', optional: true, help: 'Charged while you owe more than 78% of the price' },
    { key: 'extra', label: 'Extra principal each month (optional)', type: 'number', default: '', min: 0, optional: true },
    { key: 'schedule', label: 'Amortisation table', type: 'select', default: 'year', choices: SCHEDULE_CHOICES },
  ],
  compute(v) {
    const price = num(v.price)
    const rate = num(v.rate)
    const years = num(v.years)
    if (!(price > 0)) return { error: 'Enter the home price.' }
    const down = v.downType === 'amount' ? num(v.downAmount) : (price * num(v.downPercent)) / 100
    if (!(down >= 0)) return { error: 'Enter the down payment.' }
    if (down >= price) return { error: 'The down payment covers the whole price, so there is no loan.' }
    if (!(rate >= 0) || rate > 100) return { error: 'Enter a yearly interest rate from 0 to 100%.' }
    if (!(years >= 1) || years > 50) return { error: 'Enter a term from 1 to 50 years.' }
    const taxRate = optional(v.taxRate)
    const insurance = optional(v.insurance)
    const hoa = optional(v.hoa)
    const pmiRate = optional(v.pmiRate)
    const extra = optional(v.extra)
    if ([taxRate, insurance, hoa, pmiRate, extra].some(x => !(x >= 0))) return { error: 'Costs cannot be negative.' }

    const loan = price - down
    const n = Math.round(years * 12)
    const i = rate / 1200
    const pi = paymentFor(loan, i, n)
    const plan = amortize(loan, i, n, pi, { extra })
    const tax = (price * taxRate) / 100 / 12
    const ins = insurance / 12
    const pmiMonthly = loan > price * 0.8 ? (loan * pmiRate) / 100 / 12 : 0
    // PMI is charged on each payment made while the balance is above 78% of the price.
    let pmiMonths = 0
    if (pmiMonthly > 0) {
      let balance = loan
      for (const row of plan.rows) {
        if (balance <= price * 0.78) break
        pmiMonths++
        balance = row.balance
      }
    }
    const firstMonth = pi + tax + ins + hoa + (pmiMonths > 0 ? pmiMonthly : 0)
    const months = plan.rows.length
    const totalCost = plan.totalPaid + (tax + ins + hoa) * months + pmiMonthly * pmiMonths

    const results = [
      { label: 'Monthly payment', value: money(firstMonth), primary: true, hint: 'Principal, interest, tax, insurance, fees and PMI' },
      { label: 'Principal and interest', value: money(pi), primary: true },
      { label: 'Loan amount', value: money(loan) },
      { label: 'Down payment', value: `${money(down)} (${pct((down / price) * 100)})` },
      { label: 'Property tax', value: `${money(tax)} a month` },
      { label: 'Home insurance', value: `${money(ins)} a month` },
    ]
    if (hoa) results.push({ label: 'HOA or service fees', value: `${money(hoa)} a month` })
    if (pmiMonthly > 0) results.push({ label: 'PMI', value: `${money(pmiMonthly)} a month for ${yearsMonths(pmiMonths)}` })
    else if (pmiRate > 0) results.push({ label: 'PMI', value: 'None (20% or more down)' })
    results.push({ label: 'Total interest', value: money(plan.totalInterest) })
    results.push({ label: `Total of all payments over ${yearsMonths(months)}`, value: money(totalCost) })
    if (extra > 0) {
      const base = amortize(loan, i, n, pi)
      results.push({ label: 'Paid off after', value: yearsMonths(months) })
      results.push({ label: 'Interest saved by paying extra', value: money(base.totalInterest - plan.totalInterest) })
    }
    const { table, truncated } = scheduleTable(plan, 12, v.schedule)
    return { results, table, note: truncated ? `The table shows the first ${formatNumber(PAYMENT_TABLE_LIMIT)} payments.` : undefined }
  },
  notes: 'Principal and interest use the standard fixed-rate formula with monthly compounding. Tax, insurance and fees are your estimates and are assumed to stay the same; PMI is charged while the balance is above 78% of the price, which is when US lenders must drop it automatically. An estimate, not financial advice.',
}

// ── Interest and growth ──────────────────────────────────────────────────────

const COMPOUNDING = {
  yearly: 1, semiannually: 2, quarterly: 4, monthly: 12, daily: 365, continuous: Infinity,
}

/** Growth factor over t years at nominal rate r compounded m times a year (m = Infinity: continuously). */
export function growthFactor(rate, perYear, years) {
  if (perYear === Infinity) return Math.exp(rate * years)
  return Math.pow(1 + rate / perYear, perYear * years)
}

/**
 * Balance after `years`: principal compounded, plus regular deposits `perYear` times a year,
 * made at the end (or start) of each deposit period. Deposits earn the same compounding.
 */
export function compoundBalance({ principal = 0, rate, perYear, years, deposit = 0, depositsPerYear = 12, timing = 'end' }) {
  let total = principal * growthFactor(rate, perYear, years)
  if (deposit && depositsPerYear && years > 0) {
    const count = timing === 'start' ? Math.ceil(depositsPerYear * years - 1e-9) : Math.floor(depositsPerYear * years + 1e-9)
    if (count > 0) {
      const perDeposit = growthFactor(rate, perYear, 1 / depositsPerYear) - 1
      const lastAt = timing === 'start' ? (count - 1) / depositsPerYear : count / depositsPerYear
      const annuity = perDeposit === 0 ? count : (Math.pow(1 + perDeposit, count) - 1) / perDeposit
      total += deposit * annuity * growthFactor(rate, perYear, years - lastAt)
    }
  }
  return total
}

function depositCount(years, depositsPerYear, timing) {
  if (years <= 0) return 0
  return timing === 'start' ? Math.ceil(depositsPerYear * years - 1e-9) : Math.floor(depositsPerYear * years + 1e-9)
}

export const compoundInterest = {
  inputs: [
    { key: 'principal', label: 'Starting amount', type: 'number', default: 10000, min: 0 },
    { key: 'rate', label: 'Interest rate (yearly)', type: 'number', default: 5, unit: '%' },
    { key: 'years', label: 'Years', type: 'number', default: 10, min: 0 },
    {
      key: 'compounding', label: 'Compounding', type: 'select', default: 'monthly',
      choices: [
        { value: 'yearly', label: 'Yearly' }, { value: 'semiannually', label: 'Twice a year' }, { value: 'quarterly', label: 'Quarterly' },
        { value: 'monthly', label: 'Monthly' }, { value: 'daily', label: 'Daily (365 a year)' }, { value: 'continuous', label: 'Continuously' },
      ],
    },
    { key: 'deposit', label: 'Regular deposit (optional)', type: 'number', default: '', min: 0, optional: true },
    { key: 'depositFrequency', label: 'Deposit every', type: 'select', default: 'monthly', choices: [{ value: 'monthly', label: 'Month' }, { value: 'yearly', label: 'Year' }], show: v => v.deposit !== '' && v.deposit !== 0 },
    { key: 'timing', label: 'Deposits are made at the', type: 'select', default: 'end', choices: [{ value: 'end', label: 'End of each period' }, { value: 'start', label: 'Start of each period' }], show: v => v.deposit !== '' && v.deposit !== 0 },
  ],
  compute(v) {
    const principal = num(v.principal)
    const rate = num(v.rate)
    const years = num(v.years)
    const deposit = optional(v.deposit)
    if (!(principal >= 0)) return { error: 'Enter a starting amount of 0 or more.' }
    if (!(rate > -100) || rate > 1000) return { error: 'Enter a yearly rate between −100% and 1,000%.' }
    if (!(years >= 0) || years > 200) return { error: 'Enter a number of years from 0 to 200.' }
    if (!(deposit >= 0)) return { error: 'The regular deposit cannot be negative.' }
    const perYear = COMPOUNDING[v.compounding] ?? 12
    const depositsPerYear = v.depositFrequency === 'yearly' ? 1 : 12
    const timing = v.timing === 'start' ? 'start' : 'end'
    const r = rate / 100
    const at = t => compoundBalance({ principal, rate: r, perYear, years: t, deposit, depositsPerYear, timing })
    const depositsBy = t => principal + deposit * depositCount(t, depositsPerYear, timing)

    const balance = at(years)
    if (!Number.isFinite(balance)) return { error: 'The result is too large to show.' }
    const deposits = depositsBy(years)
    const rows = []
    let previous = principal
    for (let y = 1; y < years + 1 && y <= 200; y++) {
      const t = Math.min(y, years)
      const b = at(t)
      const added = depositsBy(t) - depositsBy(Math.max(0, y - 1))
      rows.push([t === y ? String(y) : formatSig(t, 4), money(depositsBy(t)), money(b - previous - added), money(b)])
      previous = b
    }
    return {
      results: [
        { label: `Balance after ${formatSig(years, 6)} ${years === 1 ? 'year' : 'years'}`, value: money(balance), primary: true },
        { label: 'Interest earned', value: money(balance - deposits), primary: true },
        { label: 'Total deposited', value: money(deposits) },
        { label: 'Effective yearly rate (APY)', value: pct((growthFactor(r, perYear, 1) - 1) * 100, 4) },
      ],
      table: rows.length ? { columns: ['Year', 'Deposited so far', 'Interest that year', 'Balance'], rows } : undefined,
    }
  },
  notes: 'Balance = P × (1 + r/n)^(n × t), or P × e^(r × t) for continuous compounding. Regular deposits earn the same rate from the day they are made. Taxes and fees are not included. An estimate, not financial advice.',
}

export const simpleInterest = {
  inputs: [
    { key: 'principal', label: 'Principal', type: 'number', default: 10000, min: 0 },
    { key: 'rate', label: 'Interest rate (yearly)', type: 'number', default: 5, min: 0, unit: '%' },
    { key: 'time', label: 'Time', type: 'number', default: 3, min: 0 },
    { key: 'timeUnit', label: 'Time in', type: 'select', default: 'years', choices: [{ value: 'years', label: 'Years' }, { value: 'months', label: 'Months' }, { value: 'days', label: 'Days' }] },
    { key: 'dayBasis', label: 'Days in a year', type: 'select', default: '365', choices: [{ value: '365', label: '365 (actual/365)' }, { value: '360', label: '360 (banker’s year)' }], show: v => v.timeUnit === 'days' },
  ],
  compute(v) {
    const principal = num(v.principal)
    const rate = num(v.rate)
    const time = num(v.time)
    if (!(principal >= 0)) return { error: 'Enter a principal of 0 or more.' }
    if (!(rate >= 0)) return { error: 'Enter a yearly rate of 0 or more.' }
    if (!(time >= 0)) return { error: 'Enter a time of 0 or more.' }
    const years = v.timeUnit === 'months' ? time / 12 : v.timeUnit === 'days' ? time / Number(v.dayBasis === '360' ? 360 : 365) : time
    const interest = principal * (rate / 100) * years
    return {
      results: [
        { label: 'Interest', value: money(interest), primary: true },
        { label: 'Total amount', value: money(principal + interest), primary: true },
        { label: 'Interest per year', value: money(principal * (rate / 100)) },
        { label: 'Time in years', value: formatSig(years, 8) },
      ],
    }
  },
  notes: 'Simple interest = principal × yearly rate × time in years. Interest is never added to the balance, so it does not compound.',
}

export const sipCalculator = {
  inputs: [
    { key: 'monthly', label: 'Monthly investment', type: 'number', default: 5000, min: 0 },
    { key: 'rate', label: 'Expected return (yearly)', type: 'number', default: 12, unit: '%' },
    { key: 'years', label: 'Years', type: 'number', default: 10, min: 1, max: 100 },
    { key: 'stepUp', label: 'Increase the SIP each year by (optional)', type: 'number', default: '', min: 0, unit: '%', optional: true },
  ],
  compute(v) {
    const monthly = num(v.monthly)
    const rate = num(v.rate)
    const years = num(v.years)
    const stepUp = optional(v.stepUp)
    if (!(monthly > 0)) return { error: 'Enter the amount you invest each month.' }
    if (!(rate > -100) || rate > 100) return { error: 'Enter an expected yearly return between −100% and 100%.' }
    if (!Number.isInteger(years) || years < 1 || years > 100) return { error: 'Enter a whole number of years from 1 to 100.' }
    if (!(stepUp >= 0) || stepUp > 100) return { error: 'Enter a yearly step-up from 0 to 100%.' }
    const i = rate / 100 / 12
    let value = 0
    let invested = 0
    const rows = []
    for (let month = 0; month < years * 12; month++) {
      const amount = monthly * Math.pow(1 + stepUp / 100, Math.floor(month / 12))
      invested += amount
      value = (value + amount) * (1 + i)
      if ((month + 1) % 12 === 0) rows.push([String((month + 1) / 12), money(invested), money(value), money(value - invested)])
    }
    return {
      results: [
        { label: 'Estimated value', value: money(value), primary: true },
        { label: 'Estimated gain', value: money(value - invested), primary: true },
        { label: 'Total invested', value: money(invested) },
        { label: 'Gain as share of value', value: pct(((value - invested) / value) * 100) },
      ],
      table: { columns: ['Year', 'Invested so far', 'Value', 'Gain'], rows },
    }
  },
  notes: 'Each instalment is invested at the start of the month and grows at the yearly return ÷ 12 per month: value = P × ((1 + i)^n − 1) ÷ i × (1 + i). Market returns are not fixed, so real results will differ. An estimate, not financial advice.',
}

export const cagrCalculator = {
  inputs: [
    { key: 'start', label: 'Starting value', type: 'number', default: 10000, min: 0 },
    { key: 'end', label: 'Ending value', type: 'number', default: 20000, min: 0 },
    { key: 'years', label: 'Years', type: 'number', default: 5, min: 0 },
  ],
  compute(v) {
    const start = num(v.start)
    const end = num(v.end)
    const years = num(v.years)
    if (!(start > 0)) return { error: 'The starting value must be greater than 0.' }
    if (!(end >= 0)) return { error: 'The ending value cannot be negative.' }
    if (!(years > 0)) return { error: 'Enter a period longer than 0 years.' }
    const cagr = Math.pow(end / start, 1 / years) - 1
    if (!Number.isFinite(cagr)) return { error: 'The result is too large to show. Check the number of years.' }
    const rows = []
    for (let y = 1; y <= Math.min(Math.floor(years), 100); y++) rows.push([String(y), money(start * Math.pow(1 + cagr, y))])
    return {
      results: [
        { label: 'CAGR', value: pct(cagr * 100, 3), primary: true },
        { label: 'Total growth', value: pct((end / start - 1) * 100) },
        { label: 'Growth multiple', value: `${formatSig(end / start, 6)}×` },
      ],
      table: rows.length > 1 ? { columns: ['Year', 'Value at this rate'], rows } : undefined,
    }
  },
  notes: 'CAGR = (ending value ÷ starting value)^(1 ÷ years) − 1: the steady yearly rate that turns the start into the end. Real growth is rarely steady.',
}

export const inflationCalculator = {
  inputs: [
    { key: 'amount', label: 'Amount today', type: 'number', default: 1000, min: 0 },
    { key: 'rate', label: 'Inflation rate (yearly)', type: 'number', default: 3, unit: '%' },
    { key: 'years', label: 'Years', type: 'number', default: 10, min: 0, max: 200 },
  ],
  compute(v) {
    const amount = num(v.amount)
    const rate = num(v.rate)
    const years = num(v.years)
    if (!(amount >= 0)) return { error: 'Enter an amount of 0 or more.' }
    if (!(rate > -100) || rate > 1000) return { error: 'Enter an inflation rate between −100% and 1,000%.' }
    if (!(years >= 0) || years > 200) return { error: 'Enter a number of years from 0 to 200.' }
    const factor = Math.pow(1 + rate / 100, years)
    const rows = []
    for (let y = 1; y <= Math.min(Math.floor(years), 200); y++) {
      const f = Math.pow(1 + rate / 100, y)
      rows.push([String(y), money(amount * f), money(amount / f)])
    }
    return {
      results: [
        { label: `Costs in ${formatSig(years, 6)} years`, value: money(amount * factor), primary: true, hint: 'What the same things will cost' },
        { label: 'Buying power then', value: money(amount / factor), primary: true, hint: 'What today’s amount will be worth' },
        { label: 'Total price rise', value: pct((factor - 1) * 100) },
        { label: 'Buying power lost', value: pct((1 - 1 / factor) * 100) },
      ],
      table: rows.length ? { columns: ['Year', 'Cost of the same things', 'Value of the amount'], rows } : undefined,
    }
  },
  notes: 'Assumes the same inflation rate every year: future cost = amount × (1 + rate)^years. It does not use official price-index history; real inflation changes from year to year.',
}

export const savingsGoalCalculator = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'deposit', choices: [{ value: 'deposit', label: 'How much to save each month' }, { value: 'time', label: 'How long it will take' }], wide: true },
    { key: 'goal', label: 'Savings goal', type: 'number', default: 20000, min: 0 },
    { key: 'current', label: 'Saved already', type: 'number', default: 0, min: 0 },
    { key: 'rate', label: 'Interest or return (yearly)', type: 'number', default: 4, min: 0, unit: '%' },
    { key: 'years', label: 'Reach it in', type: 'number', default: 5, min: 0, unit: 'years', show: v => v.mode !== 'time' },
    { key: 'monthly', label: 'Monthly saving', type: 'number', default: 300, min: 0, show: v => v.mode === 'time' },
  ],
  compute(v) {
    const goal = num(v.goal)
    const current = num(v.current)
    const rate = num(v.rate)
    if (!(goal > 0)) return { error: 'Enter your savings goal.' }
    if (!(current >= 0)) return { error: 'Enter what you have saved already (0 or more).' }
    if (!(rate >= 0) || rate > 100) return { error: 'Enter a yearly rate from 0 to 100%.' }
    const i = rate / 1200
    if (v.mode === 'time') {
      const monthly = num(v.monthly)
      if (!(monthly >= 0)) return { error: 'Enter how much you save each month.' }
      if (current >= goal) return { results: [{ label: 'Time to reach the goal', value: 'You are there already', primary: true }] }
      let months
      if (i === 0) {
        if (monthly === 0) return { error: 'With no saving and no interest the goal is never reached.' }
        months = (goal - current) / monthly
      } else {
        if (monthly === 0 && current === 0) return { error: 'With nothing saved and nothing added, the goal is never reached.' }
        months = Math.log((goal * i + monthly) / (current * i + monthly)) / Math.log(1 + i)
      }
      const whole = Math.ceil(months - 1e-9)
      if (whole > 1200) return { error: 'At this rate it would take more than 100 years.' }
      const reached = current * Math.pow(1 + i, whole) + (i === 0 ? monthly * whole : (monthly * (Math.pow(1 + i, whole) - 1)) / i)
      return {
        results: [
          { label: 'Time to reach the goal', value: yearsMonths(whole), primary: true, hint: `${formatNumber(whole)} monthly deposits` },
          { label: 'Balance by then', value: money(reached) },
          { label: 'You pay in', value: money(current + monthly * whole) },
          { label: 'Interest earned', value: money(reached - current - monthly * whole) },
        ],
      }
    }
    const years = num(v.years)
    if (!(years > 0) || years > 100) return { error: 'Enter a time from 0 to 100 years.' }
    const n = Math.round(years * 12)
    if (n < 1) return { error: 'The time is shorter than a month.' }
    const grown = current * Math.pow(1 + i, n)
    if (grown >= goal) {
      return { results: [{ label: 'Monthly saving needed', value: money(0), primary: true, hint: `What you have grows to ${money(grown)} by then` }] }
    }
    const needed = i === 0 ? (goal - current) / n : ((goal - grown) * i) / (Math.pow(1 + i, n) - 1)
    return {
      results: [
        { label: 'Monthly saving needed', value: money(needed), primary: true, hint: `${formatNumber(n)} monthly deposits` },
        { label: 'You pay in', value: money(current + needed * n) },
        { label: 'Interest earned', value: money(goal - current - needed * n) },
      ],
    }
  },
  notes: 'Deposits are made at the end of each month and interest compounds monthly at the yearly rate ÷ 12. Fees, taxes and changing rates are not included.',
}

export const ruleOf72 = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'years', choices: [{ value: 'years', label: 'Years to double at a rate' }, { value: 'rate', label: 'Rate needed to double in a time' }], wide: true },
    { key: 'rate', label: 'Yearly return', type: 'number', default: 8, min: 0, unit: '%', show: v => v.mode !== 'rate' },
    { key: 'years', label: 'Years to double', type: 'number', default: 10, min: 0, show: v => v.mode === 'rate' },
  ],
  compute(v) {
    if (v.mode === 'rate') {
      const years = num(v.years)
      if (!(years > 0)) return { error: 'Enter a number of years greater than 0.' }
      const exact = (Math.pow(2, 1 / years) - 1) * 100
      if (!Number.isFinite(exact)) return { error: 'The result is too large to show. Check the number of years.' }
      return {
        results: [
          { label: 'Rule of 72 estimate', value: pct(72 / years), primary: true },
          { label: 'Exact rate (yearly compounding)', value: pct(exact, 3) },
          { label: 'Exact rate (continuous compounding)', value: pct((Math.LN2 / years) * 100, 3) },
        ],
      }
    }
    const rate = num(v.rate)
    if (!(rate > 0)) return { error: 'Enter a yearly return greater than 0%.' }
    if (rate > 1000) return { error: 'Enter a yearly return of 1,000% or less.' }
    const exact = Math.LN2 / Math.log(1 + rate / 100)
    return {
      results: [
        { label: 'Rule of 72 estimate', value: `${formatSig(72 / rate, 4)} years`, primary: true },
        { label: 'Exact (yearly compounding)', value: `${formatSig(exact, 4)} years` },
        { label: 'Exact (continuous compounding)', value: `${formatSig(Math.LN2 / (rate / 100), 4)} years` },
        { label: 'Rule of 70 estimate', value: `${formatSig(70 / rate, 4)} years` },
      ],
    }
  },
  notes: 'Years to double ≈ 72 ÷ rate. It is closest for rates of about 6% to 10%; the exact answer is ln 2 ÷ ln(1 + rate).',
}

export const roiCalculator = {
  inputs: [
    { key: 'invested', label: 'Amount invested', type: 'number', default: 1000, min: 0 },
    { key: 'returned', label: 'Amount returned (final value)', type: 'number', default: 1500, min: 0 },
    { key: 'years', label: 'Over how many years (optional)', type: 'number', default: '', min: 0, optional: true, help: 'Adds the yearly (annualised) return' },
  ],
  compute(v) {
    const invested = num(v.invested)
    const returned = num(v.returned)
    const years = optional(v.years)
    if (!(invested > 0)) return { error: 'Enter the amount invested (greater than 0).' }
    if (!(returned >= 0)) return { error: 'Enter the amount returned (0 or more).' }
    if (!(years >= 0)) return { error: 'The number of years cannot be negative.' }
    const gain = returned - invested
    const results = [
      { label: 'Return on investment', value: pct((gain / invested) * 100), primary: true },
      { label: gain >= 0 ? 'Gain' : 'Loss', value: money(Math.abs(gain)) },
      { label: 'Multiple of the investment', value: `${formatSig(returned / invested, 6)}×` },
    ]
    if (years > 0) {
      const annual = (Math.pow(returned / invested, 1 / years) - 1) * 100
      if (!Number.isFinite(annual)) return { results, note: 'Over so short a time the annualised return is too large to show.' }
      results.push({ label: 'Annualised return', value: pct(annual, 3), primary: true })
    }
    return { results }
  },
  notes: 'ROI = (amount returned − amount invested) ÷ amount invested. The annualised return is the steady yearly rate with the same result, (returned ÷ invested)^(1 ÷ years) − 1.',
}
