// Everyday money calculators: tips, bill splitting, unit prices, sales tax,
// fuel and electricity costs, salary periods and freelance rates.
import { money, pct, formatNumber, formatSig, roundTo } from './format.js'
import { convert } from './units.js'

const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : NaN)
const isBlank = value => value === '' || value === undefined || value === null
const ceilTo = (value, step) => Math.ceil(value / step - 1e-9) * step

// ── Tips and bills ───────────────────────────────────────────────────────────

const TIP_TABLE = [10, 12, 15, 18, 20, 22, 25]

export const tipCalculator = {
  inputs: [
    { key: 'bill', label: 'Bill amount', type: 'number', default: 50, min: 0 },
    { key: 'tipPercent', label: 'Tip', type: 'number', default: 15, min: 0, unit: '%' },
    { key: 'people', label: 'Split between', type: 'number', default: 1, min: 1, unit: 'people' },
    {
      key: 'round', label: 'Round up', type: 'select', default: 'none',
      choices: [{ value: 'none', label: 'No rounding' }, { value: 'total', label: 'Round the total up to a whole amount' }, { value: 'share', label: 'Round each share up to a whole amount' }],
    },
  ],
  compute(v) {
    const bill = num(v.bill)
    const tipPercent = num(v.tipPercent)
    const people = num(v.people)
    if (!(bill > 0)) return { error: 'Enter the bill amount.' }
    if (!(tipPercent >= 0) || tipPercent > 100) return { error: 'Enter a tip from 0 to 100%.' }
    if (!Number.isInteger(people) || people < 1 || people > 1000) return { error: 'Split between 1 and 1,000 people (whole number).' }
    let total = bill * (1 + tipPercent / 100)
    if (v.round === 'total') total = ceilTo(total, 1)
    if (v.round === 'share') total = ceilTo(total / people, 1) * people
    const tip = total - bill
    const results = [
      { label: 'Tip', value: money(tip), primary: true },
      { label: 'Total', value: money(total), primary: true },
    ]
    if (people > 1) {
      results.push({ label: 'Each person pays', value: money(total / people), primary: true })
      results.push({ label: 'Tip per person', value: money(tip / people) })
    }
    if (v.round && v.round !== 'none') results.push({ label: 'Tip after rounding', value: pct((tip / bill) * 100) })
    const table = {
      columns: people > 1 ? ['Tip', 'Tip amount', 'Total', 'Per person'] : ['Tip', 'Tip amount', 'Total'],
      rows: TIP_TABLE.map(p => {
        const t = bill * (p / 100)
        const row = [`${p}%`, money(t), money(bill + t)]
        if (people > 1) row.push(money((bill + t) / people))
        return row
      }),
    }
    return { results, table }
  },
  notes: 'The tip is a percentage of the bill you enter. Many people tip on the amount before tax; enter that amount if you do.',
}

const SPLIT_ROUNDING = { cent: 0.01, whole: 1, five: 5 }

export const splitBillCalculator = {
  inputs: [
    { key: 'bill', label: 'Bill total', type: 'number', default: 120, min: 0 },
    { key: 'people', label: 'Number of people', type: 'number', default: 4, min: 1 },
    { key: 'tipPercent', label: 'Tip to add (optional)', type: 'number', default: 10, min: 0, unit: '%', optional: true },
    {
      key: 'rounding', label: 'Each share', type: 'select', default: 'cent',
      choices: [{ value: 'cent', label: 'Exact, to the cent' }, { value: 'whole', label: 'Rounded up to a whole amount' }, { value: 'five', label: 'Rounded up to a multiple of 5' }],
    },
  ],
  compute(v) {
    const bill = num(v.bill)
    const people = num(v.people)
    const tipPercent = isBlank(v.tipPercent) ? 0 : num(v.tipPercent)
    if (!(bill > 0)) return { error: 'Enter the bill total.' }
    if (!Number.isInteger(people) || people < 1 || people > 1000) return { error: 'Enter a whole number of people from 1 to 1,000.' }
    if (!(tipPercent >= 0) || tipPercent > 100) return { error: 'Enter a tip from 0 to 100%.' }
    const tip = roundTo(bill * (tipPercent / 100), 2)
    const total = bill + tip
    const results = []
    if (v.rounding === 'whole' || v.rounding === 'five') {
      const share = ceilTo(total / people, SPLIT_ROUNDING[v.rounding])
      const collected = share * people
      results.push({ label: 'Each person pays', value: money(share), primary: true })
      results.push({ label: 'Total with tip', value: money(total), primary: true })
      results.push({ label: 'Collected', value: money(collected) })
      results.push({ label: 'Extra from rounding (add to the tip or keep)', value: money(collected - total) })
    } else {
      // Work in cents so the shares add up exactly: some people pay one cent more.
      const cents = Math.round(total * 100)
      const base = Math.floor(cents / people)
      const extra = cents - base * people
      results.push({
        label: 'Each person pays', value: money(base / 100), primary: true,
        hint: extra ? `${formatNumber(extra)} ${extra === 1 ? 'person pays' : 'people pay'} ${money((base + 1) / 100)} so it adds up` : undefined,
      })
      results.push({ label: 'Total with tip', value: money(total), primary: true })
    }
    if (tip) results.push({ label: 'Tip', value: money(tip) })
    results.push({ label: 'Bill per person before tip', value: money(bill / people) })
    return { results }
  },
  notes: 'The tip is added to the bill total, then the amount is split evenly. Exact shares are worked out in cents, so they always add up to the total.',
}

// ── Unit price comparison ────────────────────────────────────────────────────

// Base units: grams, millilitres, items.
const PACK_UNITS = {
  g: { label: 'g', dim: 'weight', factor: 1 },
  kg: { label: 'kg', dim: 'weight', factor: 1000 },
  oz: { label: 'oz', dim: 'weight', factor: 28.349523125 },
  lb: { label: 'lb', dim: 'weight', factor: 453.59237 },
  ml: { label: 'mL', dim: 'volume', factor: 1 },
  l: { label: 'L', dim: 'volume', factor: 1000 },
  flozus: { label: 'US fl oz', dim: 'volume', factor: 29.5735295625 },
  galus: { label: 'US gal', dim: 'volume', factor: 3785.411784 },
  item: { label: 'items', dim: 'count', factor: 1 },
}

const UNIT_CHOICES = Object.entries(PACK_UNITS).map(([value, u]) => ({ value, label: u.label }))
const DIMENSION_LABELS = { weight: ['100 g', 100, 'kg', 1000], volume: ['100 mL', 100, 'L', 1000], count: ['item', 1, null, null] }
const ITEMS = ['A', 'B', 'C', 'D']

function itemInputs(letter, defaults, optional) {
  return [
    { key: `price${letter}`, label: `Item ${letter} price`, type: 'number', default: defaults.price, min: 0, optional },
    { key: `size${letter}`, label: `Item ${letter} size`, type: 'number', default: defaults.size, min: 0, optional },
    { key: `unit${letter}`, label: `Item ${letter} unit`, type: 'select', default: defaults.unit, choices: UNIT_CHOICES },
  ]
}

export const unitPriceCalculator = {
  inputs: [
    ...itemInputs('A', { price: 3.49, size: 500, unit: 'g' }, false),
    ...itemInputs('B', { price: 5.99, size: 1, unit: 'kg' }, false),
    ...itemInputs('C', { price: '', size: '', unit: 'g' }, true),
    ...itemInputs('D', { price: '', size: '', unit: 'g' }, true),
  ],
  columns: 3,
  compute(v) {
    const items = []
    for (const letter of ITEMS) {
      const price = v[`price${letter}`]
      const size = v[`size${letter}`]
      if (isBlank(price) && isBlank(size)) continue
      if (isBlank(price) || isBlank(size)) return { error: `Enter both the price and the size of item ${letter}, or leave both empty.` }
      if (!(num(price) >= 0)) return { error: `The price of item ${letter} cannot be negative.` }
      if (!(num(size) > 0)) return { error: `The size of item ${letter} must be greater than 0.` }
      const unit = PACK_UNITS[v[`unit${letter}`]] || PACK_UNITS.g
      items.push({ letter, price, size, unit, perBase: price / (size * unit.factor) })
    }
    if (items.length < 2) return { error: 'Enter at least two items to compare.' }
    const dim = items[0].unit.dim
    const odd = items.find(item => item.unit.dim !== dim)
    if (odd) return { error: `Item ${odd.letter} is measured by ${odd.unit.dim}, but item ${items[0].letter} by ${dim}. Compare like with like.` }

    const [smallLabel, smallFactor, bigLabel, bigFactor] = DIMENSION_LABELS[dim]
    const best = Math.min(...items.map(item => item.perBase))
    const winners = items.filter(item => Math.abs(item.perBase - best) <= best * 1e-9)
    const priciest = Math.max(...items.map(item => item.perBase))
    const results = [
      {
        label: 'Best value',
        value: winners.length === items.length ? 'Same price per unit' : winners.map(item => `Item ${item.letter}`).join(' and '),
        primary: true,
        hint: `${money(best * smallFactor)} per ${smallLabel}`,
      },
    ]
    if (priciest > best) results.push({ label: 'Saving against the dearest', value: pct((1 - best / priciest) * 100) })
    const columns = ['Item', 'Price', 'Size', `Per ${smallLabel}`]
    if (bigLabel) columns.push(`Per ${bigLabel}`)
    columns.push('Compared with best')
    const rows = items.map(item => {
      const row = [`Item ${item.letter}`, money(item.price), `${formatSig(item.size, 8)} ${item.unit.label}`, money(item.perBase * smallFactor)]
      if (bigLabel) row.push(money(item.perBase * bigFactor))
      const isBest = Math.abs(item.perBase - best) <= best * 1e-9
      row.push(isBest ? 'Best' : best === 0 ? 'Costs more' : `+${pct((item.perBase / best - 1) * 100)}`)
      return row
    })
    return { results, table: { columns, rows } }
  },
  notes: 'Sizes are converted to a common unit (grams, millilitres or items) before comparing. 1 lb = 453.59237 g, 1 oz = 28.349523125 g, 1 US fl oz = 29.5735 mL.',
}

// ── Sales tax, VAT and GST ───────────────────────────────────────────────────

export const salesTaxCalculator = {
  inputs: [
    { key: 'mode', label: 'The amount', type: 'select', default: 'add', choices: [{ value: 'add', label: 'Does not include tax (add tax)' }, { value: 'remove', label: 'Includes tax (remove tax)' }], wide: true },
    { key: 'amount', label: 'Amount', type: 'number', default: 100, min: 0 },
    { key: 'rate', label: 'Tax rate', type: 'number', default: 20, min: 0, unit: '%' },
  ],
  compute(v) {
    const amount = num(v.amount)
    const rate = num(v.rate)
    if (!(amount >= 0)) return { error: 'Enter an amount of 0 or more.' }
    if (!(rate >= 0) || rate > 1000) return { error: 'Enter a tax rate from 0 to 1,000%.' }
    const r = rate / 100
    const net = v.mode === 'remove' ? amount / (1 + r) : amount
    const tax = net * r
    const gross = net + tax
    const results = v.mode === 'remove'
      ? [{ label: 'Price before tax', value: money(net), primary: true }, { label: 'Tax included', value: money(tax), primary: true }, { label: 'Price with tax', value: money(gross) }]
      : [{ label: 'Price with tax', value: money(gross), primary: true }, { label: 'Tax to add', value: money(tax), primary: true }, { label: 'Price before tax', value: money(net) }]
    results.push({ label: 'Tax as a share of the total', value: pct(gross ? (tax / gross) * 100 : 0, 3) })
    results.push({ label: 'Half of the tax (e.g. CGST and SGST each)', value: money(tax / 2) })
    return { results }
  },
  notes: 'Adding tax: total = price × (1 + rate). Removing tax from a total: price = total ÷ (1 + rate), which is not the same as taking the rate off the total (20% VAT is 16.67% of a VAT-inclusive price).',
}

// ── Fuel and electricity ─────────────────────────────────────────────────────

const LITRES_PER = { l: 1, galus: 3.785411784, galuk: 4.54609 }

export const fuelCostCalculator = {
  inputs: [
    { key: 'distance', label: 'Distance', type: 'number', default: 100, min: 0 },
    { key: 'distanceUnit', label: 'Distance in', type: 'select', default: 'km', choices: [{ value: 'km', label: 'Kilometres' }, { value: 'mi', label: 'Miles' }] },
    { key: 'efficiency', label: 'Fuel economy', type: 'number', default: 7, min: 0 },
    {
      key: 'efficiencyUnit', label: 'Fuel economy in', type: 'select', default: 'l100km',
      choices: [{ value: 'l100km', label: 'L/100 km' }, { value: 'kml', label: 'km/L' }, { value: 'mpgus', label: 'mpg (US)' }, { value: 'mpguk', label: 'mpg (UK)' }],
    },
    { key: 'price', label: 'Fuel price', type: 'number', default: 1.8, min: 0 },
    { key: 'priceUnit', label: 'Price per', type: 'select', default: 'l', choices: [{ value: 'l', label: 'Litre' }, { value: 'galus', label: 'US gallon' }, { value: 'galuk', label: 'UK gallon' }] },
    { key: 'roundTrip', label: 'Round trip (double the distance)', type: 'toggle', default: false },
    { key: 'people', label: 'Split between', type: 'number', default: 1, min: 1, unit: 'people' },
  ],
  compute(v) {
    const distance = num(v.distance)
    const efficiency = num(v.efficiency)
    const price = num(v.price)
    const people = num(v.people)
    if (!(distance >= 0)) return { error: 'Enter the distance.' }
    if (!(efficiency > 0)) return { error: 'Enter a fuel economy greater than 0.' }
    if (!(price >= 0)) return { error: 'Enter the fuel price.' }
    if (!Number.isInteger(people) || people < 1) return { error: 'Split between a whole number of people (1 or more).' }
    const km = distance * (v.distanceUnit === 'mi' ? 1.609344 : 1) * (v.roundTrip ? 2 : 1)
    const per100 = convert(efficiency, 'fuel', v.efficiencyUnit || 'l100km', 'l100km')
    const litres = (km * per100) / 100
    const cost = litres * (price / LITRES_PER[v.priceUnit || 'l'])
    const miles = v.distanceUnit === 'mi'
    const tripDistance = miles ? km / 1.609344 : km
    const results = [
      { label: v.roundTrip ? 'Round-trip fuel cost' : 'Fuel cost', value: money(cost), primary: true },
      { label: 'Fuel needed', value: `${formatSig(litres, 4)} L (${formatSig(litres / LITRES_PER.galus, 4)} US gal)` },
    ]
    if (people > 1) results.push({ label: 'Cost per person', value: money(cost / people), primary: true })
    results.push({ label: `Cost per ${miles ? 'mile' : 'km'}`, value: money(tripDistance ? cost / tripDistance : 0) })
    results.push({ label: 'Distance driven', value: `${formatSig(tripDistance, 8)} ${miles ? 'mi' : 'km'}` })
    return { results }
  },
  notes: 'Fuel needed = distance × litres per 100 km ÷ 100. Real consumption changes with speed, load, traffic and weather.',
}

export const electricityCostCalculator = {
  inputs: [
    { key: 'power', label: 'Power use', type: 'number', default: 100, min: 0, unit: v => (v.powerUnit === 'kw' ? 'kW' : 'W'), help: 'On the label or the charger' },
    { key: 'powerUnit', label: 'Power in', type: 'select', default: 'w', choices: [{ value: 'w', label: 'Watts (W)' }, { value: 'kw', label: 'Kilowatts (kW)' }] },
    { key: 'hours', label: 'Hours used per day', type: 'number', default: 5, min: 0, max: 24 },
    { key: 'daysPerWeek', label: 'Days used per week', type: 'number', default: 7, min: 0, max: 7 },
    { key: 'price', label: 'Electricity price per kWh', type: 'number', default: 0.15, min: 0 },
    { key: 'quantity', label: 'Number of devices', type: 'number', default: 1, min: 1 },
  ],
  compute(v) {
    const power = num(v.power)
    const hours = num(v.hours)
    const days = num(v.daysPerWeek)
    const price = num(v.price)
    const quantity = num(v.quantity)
    if (!(power >= 0)) return { error: 'Enter the power use.' }
    if (!(hours >= 0) || hours > 24) return { error: 'Hours per day must be from 0 to 24.' }
    if (!(days >= 0) || days > 7) return { error: 'Days per week must be from 0 to 7.' }
    if (!(price >= 0)) return { error: 'Enter the price per kWh.' }
    if (!Number.isInteger(quantity) || quantity < 1) return { error: 'Enter a whole number of devices (1 or more).' }
    const kw = (v.powerUnit === 'kw' ? power : power / 1000) * quantity
    const perDay = kw * hours
    const perYear = (perDay * days * 365) / 7
    const perMonth = perYear / 12
    return {
      results: [
        { label: 'Cost per month', value: money(perMonth * price), primary: true },
        { label: 'Cost per year', value: money(perYear * price), primary: true },
        { label: 'Cost per day of use', value: money(perDay * price) },
        { label: 'Cost per hour', value: money(kw * price) },
        { label: 'Energy per day of use', value: `${formatSig(perDay, 6)} kWh` },
        { label: 'Energy per month', value: `${formatSig(perMonth, 6)} kWh` },
        { label: 'Energy per year', value: `${formatSig(perYear, 6)} kWh` },
      ],
    }
  },
  notes: 'kWh = watts × hours ÷ 1,000. A year is 365 days and a month is a twelfth of a year. Devices often draw less than their rated power, and some draw a little on standby.',
}

// ── Salary and rates ─────────────────────────────────────────────────────────

const PERIODS = [
  { value: 'hour', label: 'Hourly' },
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'biweek', label: 'Every two weeks' },
  { value: 'semimonth', label: 'Twice a month' },
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
]

export function periodsPerYear(period, { hoursPerWeek, daysPerWeek, weeksPerYear }) {
  switch (period) {
    case 'hour': return hoursPerWeek * weeksPerYear
    case 'day': return daysPerWeek * weeksPerYear
    case 'week': return weeksPerYear
    case 'biweek': return weeksPerYear / 2
    case 'semimonth': return 24
    case 'month': return 12
    default: return 1
  }
}

export const salaryConverter = {
  inputs: [
    { key: 'amount', label: 'Pay', type: 'number', default: 25, min: 0 },
    { key: 'period', label: 'Per', type: 'select', default: 'hour', choices: PERIODS },
    { key: 'hoursPerWeek', label: 'Hours per week', type: 'number', default: 40, min: 0, max: 168 },
    { key: 'daysPerWeek', label: 'Days per week', type: 'number', default: 5, min: 0, max: 7 },
    { key: 'weeksPerYear', label: 'Paid weeks per year', type: 'number', default: 52, min: 0, max: 52.18, help: 'Lower it for unpaid time off' },
  ],
  compute(v) {
    const amount = num(v.amount)
    const work = { hoursPerWeek: num(v.hoursPerWeek), daysPerWeek: num(v.daysPerWeek), weeksPerYear: num(v.weeksPerYear) }
    if (!(amount >= 0)) return { error: 'Enter the pay amount.' }
    if (!(work.hoursPerWeek > 0) || work.hoursPerWeek > 168) return { error: 'Hours per week must be more than 0 and at most 168.' }
    if (!(work.daysPerWeek > 0) || work.daysPerWeek > 7) return { error: 'Days per week must be more than 0 and at most 7.' }
    if (!(work.weeksPerYear > 0) || work.weeksPerYear > 52.18) return { error: 'Paid weeks per year must be more than 0 and at most 52.18.' }
    const yearly = amount * periodsPerYear(v.period, work)
    const at = period => yearly / periodsPerYear(period, work)
    return {
      results: [
        { label: 'Yearly', value: money(yearly), primary: true },
        { label: 'Hourly', value: money(at('hour')), primary: true },
        { label: 'Monthly', value: money(at('month')), primary: true },
      ],
      table: { columns: ['Pay period', 'Amount'], rows: PERIODS.map(p => [p.label, money(at(p.value))]) },
    }
  },
  notes: 'Pay before tax. Hourly, daily, weekly and two-weekly pay use the hours, days and paid weeks you enter; monthly is a twelfth of the year and twice-monthly a twenty-fourth.',
}

export const freelanceRateCalculator = {
  inputs: [
    { key: 'income', label: 'Take-home pay you want per year', type: 'number', default: 60000, min: 0 },
    { key: 'expenses', label: 'Business costs per year', type: 'number', default: 6000, min: 0, help: 'Software, equipment, insurance, accounting…' },
    { key: 'taxRate', label: 'Tax on profit', type: 'number', default: 25, min: 0, max: 99, unit: '%' },
    { key: 'hoursPerWeek', label: 'Working hours per week', type: 'number', default: 40, min: 0, max: 100 },
    { key: 'billable', label: 'Billable share of those hours', type: 'number', default: 70, min: 0, max: 100, unit: '%', help: 'Admin, sales and learning are not billable' },
    { key: 'weeksOff', label: 'Weeks off per year', type: 'number', default: 6, min: 0, max: 51, help: 'Holidays, public holidays and sick days' },
    { key: 'margin', label: 'Safety margin (optional)', type: 'number', default: '', min: 0, unit: '%', optional: true, help: 'Extra for quiet months and savings' },
  ],
  compute(v) {
    const income = num(v.income)
    const expenses = num(v.expenses)
    const taxRate = num(v.taxRate)
    const hoursPerWeek = num(v.hoursPerWeek)
    const billable = num(v.billable)
    const weeksOff = num(v.weeksOff)
    const margin = isBlank(v.margin) ? 0 : num(v.margin)
    if (!(income >= 0) || !(expenses >= 0)) return { error: 'Income and costs cannot be negative.' }
    if (!(taxRate >= 0) || taxRate >= 100) return { error: 'Enter a tax rate from 0 to 99%.' }
    if (!(hoursPerWeek > 0) || hoursPerWeek > 100) return { error: 'Enter working hours per week (more than 0, at most 100).' }
    if (!(billable > 0) || billable > 100) return { error: 'Enter a billable share above 0% and at most 100%.' }
    if (!(weeksOff >= 0) || weeksOff >= 52) return { error: 'Weeks off must be from 0 to 51.' }
    if (!(margin >= 0)) return { error: 'The safety margin cannot be negative.' }
    const workWeeks = 52 - weeksOff
    const billableHours = workWeeks * hoursPerWeek * (billable / 100)
    const beforeTax = income / (1 - taxRate / 100)
    const revenue = (beforeTax + expenses) * (1 + margin / 100)
    const hourly = revenue / billableHours
    return {
      results: [
        { label: 'Hourly rate', value: money(hourly), primary: true },
        { label: 'Day rate (8 hours)', value: money(hourly * 8), primary: true },
        { label: 'Revenue needed per year', value: money(revenue) },
        { label: 'Revenue needed per month', value: money(revenue / 12) },
        { label: 'Billable hours per year', value: formatNumber(roundTo(billableHours, 1)) },
        { label: 'Tax set aside', value: money(beforeTax - income) },
      ],
    }
  },
  notes: 'Revenue = (take-home pay ÷ (1 − tax rate) + business costs) × (1 + margin); hourly rate = revenue ÷ billable hours, where billable hours = (52 − weeks off) × hours per week × billable share. Tax is simplified to one flat rate on profit.',
}
