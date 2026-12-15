// Pricing and sales calculators (CalcTool specs): discount, margin, markup,
// profit margin, break-even, revenue and commission.
//
// Margin and markup are easy to mix up, so every page that shows one also shows the other:
//   margin = profit ÷ selling price   (a share of what the customer pays)
//   markup = profit ÷ cost            (a share of what you paid)
// Cost 60, price 100: profit 40, margin 40%, markup 66.67%.
import { amount, percent, count, ceilWhole, isBlank } from './calc-format.js'

const MARGIN_VS_MARKUP = 'Margin is profit as a share of the selling price; markup is profit as a share of the cost. Cost 60 and price 100 give a profit of 40: a 40% margin, but a 66.67% markup.'

// ── Formulas (plain numbers in, plain numbers out; null when undefined) ─────────

/** Price after taking `percentOff` percent off. */
export const priceAfterDiscount = (price, percentOff) => price - (price * percentOff) / 100

/** The percentage taken off when `original` becomes `sale`, or null when original is 0. */
export const discountPercent = (original, sale) => (original === 0 ? null : ((original - sale) / original) * 100)

/** Two discounts applied one after the other, as one percentage: 20% then 10% is 28%. */
export const stackedDiscount = (first, second) => 100 - ((100 - first) * (100 - second)) / 100

/** The price before a `percentOff` discount, or null when the discount is 100% or more. */
export const priceBeforeDiscount = (sale, percentOff) => (percentOff >= 100 ? null : sale / (1 - percentOff / 100))

/** Profit as a percentage of the selling price, or null when the price is 0. */
export const marginPercent = (cost, price) => (price === 0 ? null : ((price - cost) / price) * 100)

/** Profit as a percentage of the cost, or null when the cost is 0. */
export const markupPercent = (cost, price) => (cost === 0 ? null : ((price - cost) / cost) * 100)

/** Selling price that gives `margin` percent margin on `cost`, or null for a margin of 100% or more. */
export const priceFromMargin = (cost, margin) => (margin >= 100 ? null : cost / (1 - margin / 100))

/** Selling price after adding `markup` percent to `cost`. */
export const priceFromMarkup = (cost, markup) => cost + (cost * markup) / 100

/** Highest cost that still leaves `margin` percent margin at `price`. */
export const costFromMargin = (price, margin) => price - (price * margin) / 100

/** Cost that a `markup` percent markup turns into `price`, or null for a markup of −100% or less. */
export const costFromMarkup = (price, markup) => (markup <= -100 ? null : price / (1 + markup / 100))

/** The margin that a markup gives: a 50% markup is a 33.33% margin. */
export const markupToMargin = markup => (markup <= -100 ? null : (markup / (100 + markup)) * 100)

/** The markup that a margin needs: a 25% margin is a 33.33% markup. */
export const marginToMarkup = margin => (margin >= 100 ? null : (margin / (100 - margin)) * 100)

/**
 * Break-even point for a product: fixed costs ÷ contribution per unit.
 * Returns null when each unit does not earn more than it costs.
 */
export function breakEven(fixedCosts, price, variableCost) {
  const contribution = price - variableCost
  if (!(contribution > 0) || !(price > 0)) return null
  const units = fixedCosts / contribution
  return {
    units,
    wholeUnits: ceilWhole(units),
    revenue: (fixedCosts * price) / contribution,
    contribution,
    contributionRatio: (contribution / price) * 100,
  }
}

/** Commission on a sale with a lower rate up to `threshold` and a higher rate above it. */
export function tieredCommission(sale, threshold, lowerRate, upperRate, method = 'split') {
  if (method === 'whole') return (sale * (sale > threshold ? upperRate : lowerRate)) / 100
  const lower = Math.min(sale, threshold)
  const upper = Math.max(sale - threshold, 0)
  return (lower * lowerRate + upper * upperRate) / 100
}

/** Revenue per period for `periods` periods, growing by `growth` percent each period. */
export function growthSeries(start, growth, periods) {
  const rows = []
  let value = start
  for (let i = 1; i <= periods; i++) {
    value *= 1 + growth / 100
    rows.push(value)
  }
  return rows
}

// ── Discount calculator ──────────────────────────────────────────────────────────

const DISCOUNT_MODES = [
  { value: 'percent', label: 'Price and percentage off' },
  { value: 'amount', label: 'Price and amount off' },
  { value: 'find', label: 'Original and sale price (find the discount)' },
  { value: 'stacked', label: 'Two discounts on top of each other' },
  { value: 'original', label: 'Sale price and discount (find the original price)' },
]

const withTax = (price, tax, results) => {
  if (isBlank(tax) || tax === 0) return results
  const taxAmount = (price * tax) / 100
  return [...results, { label: `Sales tax (${percent(tax)})`, value: amount(taxAmount) }, { label: 'Price with tax', value: amount(price + taxAmount) }]
}

export const discountCalculator = {
  inputs: [
    { key: 'mode', label: 'What do you know?', type: 'select', default: 'percent', choices: DISCOUNT_MODES, wide: true },
    { key: 'price', label: 'Original price', type: 'number', default: 80, min: 0, show: v => v.mode !== 'original' },
    { key: 'percentOff', label: 'Discount', type: 'number', default: 25, unit: '%', show: v => v.mode === 'percent' || v.mode === 'original' },
    { key: 'amountOff', label: 'Amount off', type: 'number', default: 15, min: 0, show: v => v.mode === 'amount' },
    { key: 'salePrice', label: 'Sale price', type: 'number', default: 60, min: 0, show: v => v.mode === 'find' || v.mode === 'original' },
    { key: 'first', label: 'First discount', type: 'number', default: 20, unit: '%', show: v => v.mode === 'stacked' },
    { key: 'second', label: 'Extra discount', type: 'number', default: 10, unit: '%', show: v => v.mode === 'stacked' },
    { key: 'tax', label: 'Sales tax (optional)', type: 'number', default: '', unit: '%', optional: true, help: 'Added after the discount', show: v => v.mode !== 'find' && v.mode !== 'original' },
  ],
  compute(v) {
    const badPercent = p => p < 0 || p > 100
    if (v.mode !== 'original' && v.price < 0) return { error: 'The original price cannot be negative.' }
    if (!isBlank(v.tax) && v.tax < 0) return { error: 'Sales tax cannot be negative.' }
    switch (v.mode) {
      case 'percent': {
        if (badPercent(v.percentOff)) return { error: 'The discount must be between 0% and 100%.' }
        const sale = priceAfterDiscount(v.price, v.percentOff)
        return {
          results: withTax(sale, v.tax, [
            { label: 'Sale price', value: amount(sale), primary: true },
            { label: 'You save', value: amount(v.price - sale), primary: true },
          ]),
        }
      }
      case 'amount': {
        if (v.amountOff > v.price) return { error: 'The amount off is more than the original price.' }
        const sale = v.price - v.amountOff
        const pct = discountPercent(v.price, sale)
        return {
          results: withTax(sale, v.tax, [
            { label: 'Sale price', value: amount(sale), primary: true },
            { label: 'Discount', value: pct === null ? '—' : percent(pct), primary: true },
          ]),
        }
      }
      case 'find': {
        if (v.price === 0) return { error: 'The original price must be more than 0.' }
        if (v.salePrice < 0) return { error: 'The sale price cannot be negative.' }
        const pct = discountPercent(v.price, v.salePrice)
        if (pct < 0) return { error: `The sale price is higher than the original: that is a ${percent(-pct)} increase, not a discount.` }
        return {
          results: [
            { label: 'Discount', value: percent(pct), primary: true },
            { label: 'You save', value: amount(v.price - v.salePrice), primary: true },
          ],
        }
      }
      case 'stacked': {
        if (badPercent(v.first) || badPercent(v.second)) return { error: 'Each discount must be between 0% and 100%.' }
        const total = stackedDiscount(v.first, v.second)
        const sale = priceAfterDiscount(v.price, total)
        return {
          results: withTax(sale, v.tax, [
            { label: 'Final price', value: amount(sale), primary: true },
            { label: 'Total discount', value: percent(total), primary: true, hint: v.first > 0 && v.second > 0 && v.first < 100 ? `Not ${percent(v.first + v.second)}: the extra discount comes off the already reduced price` : undefined },
            { label: 'After the first discount', value: amount(priceAfterDiscount(v.price, v.first)) },
            { label: 'You save', value: amount(v.price - sale) },
          ]),
        }
      }
      case 'original': {
        if (v.salePrice < 0) return { error: 'The sale price cannot be negative.' }
        if (v.percentOff < 0 || v.percentOff >= 100) return { error: 'The discount must be at least 0% and less than 100%.' }
        const original = priceBeforeDiscount(v.salePrice, v.percentOff)
        return {
          results: [
            { label: 'Original price', value: amount(original), primary: true },
            { label: 'Amount taken off', value: amount(original - v.salePrice) },
          ],
        }
      }
      default:
        return { error: 'Choose what you know.' }
    }
  },
  notes: 'Sale price = original price × (1 − discount ÷ 100). Two discounts multiply: 20% off and then 10% off is 28% off in total.',
}

// ── Margin calculator (pricing a product) ────────────────────────────────────────

const MARGIN_MODES = [
  { value: 'costPrice', label: 'Cost and selling price → margin' },
  { value: 'costMargin', label: 'Cost and target margin → selling price' },
  { value: 'priceMargin', label: 'Selling price and target margin → highest cost' },
]

function pricingResults(cost, price, first) {
  const profit = price - cost
  const margin = marginPercent(cost, price)
  const markup = markupPercent(cost, price)
  const results = [
    { label: 'Gross margin', value: margin === null ? '—' : percent(margin), primary: first === 'margin', hint: 'Profit ÷ selling price' },
    { label: 'Markup', value: markup === null ? '—' : percent(markup), primary: first === 'markup', hint: 'Profit ÷ cost' },
    { label: profit < 0 ? 'Loss per unit' : 'Profit per unit', value: amount(Math.abs(profit)), primary: true },
  ]
  return first === 'markup' ? [results[1], results[0], results[2]] : results
}

export const marginCalculator = {
  inputs: [
    { key: 'mode', label: 'What do you know?', type: 'select', default: 'costPrice', choices: MARGIN_MODES, wide: true },
    { key: 'cost', label: 'Cost', type: 'number', default: 60, min: 0, show: v => v.mode !== 'priceMargin' },
    { key: 'price', label: 'Selling price', type: 'number', default: 100, min: 0, show: v => v.mode !== 'costMargin' },
    { key: 'margin', label: 'Target margin', type: 'number', default: 40, unit: '%', max: 99.99, show: v => v.mode !== 'costPrice' },
  ],
  compute(v) {
    if ((v.mode !== 'priceMargin' && v.cost < 0) || (v.mode !== 'costMargin' && v.price < 0)) return { error: 'Cost and price cannot be negative.' }
    switch (v.mode) {
      case 'costPrice':
        if (v.price === 0) return { error: 'The selling price must be more than 0 to work out a margin.' }
        return { results: pricingResults(v.cost, v.price, 'margin') }
      case 'costMargin': {
        if (v.margin >= 100) return { error: 'A margin must be below 100%: at 100% the cost would have to be zero.' }
        const price = priceFromMargin(v.cost, v.margin)
        return { results: [{ label: 'Selling price', value: amount(price), primary: true }, ...pricingResults(v.cost, price, 'margin').map(r => ({ ...r, primary: false }))] }
      }
      case 'priceMargin': {
        if (v.margin >= 100) return { error: 'A margin must be below 100%.' }
        const cost = costFromMargin(v.price, v.margin)
        return { results: [{ label: 'Highest cost', value: amount(cost), primary: true, hint: 'Pay more than this and the margin drops below target' }, ...pricingResults(cost, v.price, 'margin').map(r => ({ ...r, primary: false }))] }
      }
      default:
        return { error: 'Choose what you know.' }
    }
  },
  notes: `Gross margin = (price − cost) ÷ price × 100. ${MARGIN_VS_MARKUP}`,
}

// ── Markup calculator ────────────────────────────────────────────────────────────

const MARKUP_MODES = [
  { value: 'costMarkup', label: 'Cost and markup → selling price' },
  { value: 'costPrice', label: 'Cost and selling price → markup' },
  { value: 'priceMarkup', label: 'Selling price and markup → cost' },
]

export const markupCalculator = {
  inputs: [
    { key: 'mode', label: 'What do you know?', type: 'select', default: 'costMarkup', choices: MARKUP_MODES, wide: true },
    { key: 'cost', label: 'Cost', type: 'number', default: 60, min: 0, show: v => v.mode !== 'priceMarkup' },
    { key: 'price', label: 'Selling price', type: 'number', default: 100, min: 0, show: v => v.mode !== 'costMarkup' },
    { key: 'markup', label: 'Markup', type: 'number', default: 50, unit: '%', show: v => v.mode !== 'costPrice' },
  ],
  compute(v) {
    if ((v.mode !== 'priceMarkup' && v.cost < 0) || (v.mode !== 'costMarkup' && v.price < 0)) return { error: 'Cost and price cannot be negative.' }
    switch (v.mode) {
      case 'costMarkup': {
        if (v.markup <= -100) return { error: 'A markup of −100% or less would make the price zero or negative.' }
        const price = priceFromMarkup(v.cost, v.markup)
        return { results: [{ label: 'Selling price', value: amount(price), primary: true }, ...pricingResults(v.cost, price, 'markup').map(r => ({ ...r, primary: false }))] }
      }
      case 'costPrice':
        if (v.cost === 0) return { error: 'The cost must be more than 0 to work out a markup.' }
        return { results: pricingResults(v.cost, v.price, 'markup') }
      case 'priceMarkup': {
        if (v.markup <= -100) return { error: 'The markup must be more than −100%.' }
        const cost = costFromMarkup(v.price, v.markup)
        return { results: [{ label: 'Cost', value: amount(cost), primary: true }, ...pricingResults(cost, v.price, 'markup').map(r => ({ ...r, primary: false }))] }
      }
      default:
        return { error: 'Choose what you know.' }
    }
  },
  notes: `Selling price = cost × (1 + markup ÷ 100). ${MARGIN_VS_MARKUP}`,
}

// ── Profit margin calculator (a business's gross, operating and net margin) ──────

export function profitMargins(revenue, cogs, operating = 0, other = 0) {
  const gross = revenue - cogs
  const operatingProfit = gross - operating
  const net = operatingProfit - other
  const of = x => (revenue === 0 ? null : (x / revenue) * 100)
  return { gross, operatingProfit, net, grossMargin: of(gross), operatingMargin: of(operatingProfit), netMargin: of(net) }
}

export const profitMarginCalculator = {
  inputs: [
    { key: 'revenue', label: 'Revenue (sales)', type: 'number', default: 250000, min: 0 },
    { key: 'cogs', label: 'Cost of goods sold', type: 'number', default: 150000, min: 0, help: 'What the things you sold cost you to make or buy' },
    { key: 'operating', label: 'Operating expenses (optional)', type: 'number', default: 60000, min: 0, optional: true, help: 'Rent, wages, marketing, software…' },
    { key: 'other', label: 'Interest and taxes (optional)', type: 'number', default: 12000, min: 0, optional: true, help: 'Everything else below operating profit' },
  ],
  compute(v) {
    if (!(v.revenue > 0)) return { error: 'Revenue must be more than 0.' }
    if (v.cogs < 0 || (!isBlank(v.operating) && v.operating < 0) || (!isBlank(v.other) && v.other < 0)) return { error: 'Costs cannot be negative.' }
    const hasOperating = !isBlank(v.operating)
    const hasOther = !isBlank(v.other)
    const m = profitMargins(v.revenue, v.cogs, hasOperating ? v.operating : 0, hasOther ? v.other : 0)
    const results = [{ label: 'Gross margin', value: percent(m.grossMargin), primary: true, hint: `Gross profit ${amount(m.gross)}` }]
    if (hasOperating) results.push({ label: 'Operating margin', value: percent(m.operatingMargin), primary: true, hint: `Operating profit ${amount(m.operatingProfit)}` })
    if (hasOperating || hasOther) results.push({ label: 'Net profit margin', value: percent(m.netMargin), primary: true, hint: `Net profit ${amount(m.net)}` })
    const share = x => percent((x / v.revenue) * 100)
    const rows = [['Revenue', amount(v.revenue), '100%'], ['− Cost of goods sold', amount(v.cogs), share(v.cogs)], ['= Gross profit', amount(m.gross), share(m.gross)]]
    if (hasOperating) rows.push(['− Operating expenses', amount(v.operating), share(v.operating)], ['= Operating profit', amount(m.operatingProfit), share(m.operatingProfit)])
    if (hasOther) rows.push(['− Interest and taxes', amount(v.other), share(v.other)])
    if (hasOperating || hasOther) rows.push(['= Net profit', amount(m.net), share(m.net)])
    return { results, table: { columns: ['', 'Amount', '% of revenue'], rows } }
  },
  notes: 'Each margin is that profit ÷ revenue × 100: gross after the cost of goods, operating after running costs too, net after everything. For one product\'s cost and price, use the Margin Calculator.',
}

// ── Break-even calculator ────────────────────────────────────────────────────────

const BREAK_EVEN_MODES = [
  { value: 'units', label: 'Per-unit price and costs' },
  { value: 'ratio', label: 'Fixed costs and margin only (break-even sales)' },
]

export const breakEvenCalculator = {
  inputs: [
    { key: 'mode', label: 'What do you know?', type: 'select', default: 'units', choices: BREAK_EVEN_MODES, wide: true },
    { key: 'fixed', label: 'Fixed costs', type: 'number', default: 12000, min: 0, help: 'Costs that stay the same however much you sell (rent, salaries)' },
    { key: 'price', label: 'Price per unit', type: 'number', default: 50, min: 0, show: v => v.mode === 'units' },
    { key: 'variable', label: 'Variable cost per unit', type: 'number', default: 20, min: 0, help: 'What each extra unit costs (materials, shipping, fees)', show: v => v.mode === 'units' },
    { key: 'target', label: 'Target profit (optional)', type: 'number', default: '', min: 0, optional: true, show: v => v.mode === 'units' },
    { key: 'expected', label: 'Expected unit sales (optional)', type: 'number', default: '', min: 0, optional: true, help: 'Shows your margin of safety', show: v => v.mode === 'units' },
    { key: 'ratio', label: 'Contribution margin', type: 'number', default: 60, unit: '%', help: 'Share of each sale left after variable costs', show: v => v.mode === 'ratio' },
  ],
  compute(v) {
    if (v.fixed < 0) return { error: 'Fixed costs cannot be negative.' }
    if (v.mode === 'ratio') {
      if (!(v.ratio > 0) || v.ratio > 100) return { error: 'The contribution margin must be more than 0% and at most 100%.' }
      return { results: [{ label: 'Break-even sales', value: amount(v.fixed / (v.ratio / 100)), primary: true, hint: 'Revenue at which profit is zero' }] }
    }
    if (v.price < 0 || v.variable < 0) return { error: 'Price and costs cannot be negative.' }
    const be = breakEven(v.fixed, v.price, v.variable)
    if (!be) return { error: 'The price must be higher than the variable cost per unit, or no amount of sales will ever break even.' }
    const results = [
      { label: 'Break-even point', value: `${count(be.wholeUnits, 0)} units`, primary: true, hint: be.wholeUnits !== be.units ? `${count(be.units)} exactly, rounded up to whole units` : undefined },
      { label: 'Break-even sales', value: amount(be.revenue), primary: true },
      { label: 'Contribution per unit', value: amount(be.contribution) },
      { label: 'Contribution margin', value: percent(be.contributionRatio) },
    ]
    if (!isBlank(v.target) && v.target > 0) {
      const units = (v.fixed + v.target) / be.contribution
      results.push({ label: `Units for ${amount(v.target)} profit`, value: count(ceilWhole(units), 0) }, { label: 'Sales for that profit', value: amount(ceilWhole(units) * v.price) })
    }
    if (!isBlank(v.expected) && v.expected > 0) {
      const safety = ((v.expected - be.units) / v.expected) * 100
      const profit = v.expected * be.contribution - v.fixed
      results.push({ label: 'Margin of safety', value: percent(safety), hint: safety < 0 ? 'Expected sales are below break-even' : 'How far sales can fall before a loss' }, { label: profit < 0 ? 'Expected loss' : 'Expected profit', value: amount(Math.abs(profit)) })
    }
    return { results }
  },
  notes: 'Break-even units = fixed costs ÷ (price − variable cost per unit). Break-even sales = fixed costs ÷ contribution margin.',
}

// ── Revenue calculator ───────────────────────────────────────────────────────────

const REVENUE_MODES = [
  { value: 'units', label: 'Price × units sold' },
  { value: 'customers', label: 'Customers × order value × orders' },
  { value: 'growth', label: 'Project revenue with a growth rate' },
]

export const MAX_PERIODS = 120

export const revenueCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'units', choices: REVENUE_MODES, wide: true },
    { key: 'price', label: 'Price per unit', type: 'number', default: 25, min: 0, show: v => v.mode === 'units' },
    { key: 'units', label: 'Units sold', type: 'number', default: 1200, min: 0, show: v => v.mode === 'units' },
    { key: 'returns', label: 'Returns and refunds (optional)', type: 'number', default: '', unit: '%', min: 0, max: 100, optional: true, show: v => v.mode === 'units' },
    { key: 'customers', label: 'Customers', type: 'number', default: 400, min: 0, show: v => v.mode === 'customers' },
    { key: 'orderValue', label: 'Average order value', type: 'number', default: 45, min: 0, show: v => v.mode === 'customers' },
    { key: 'orders', label: 'Orders per customer', type: 'number', default: 2.5, min: 0, show: v => v.mode === 'customers' },
    { key: 'start', label: 'Revenue this period', type: 'number', default: 10000, min: 0, show: v => v.mode === 'growth' },
    { key: 'growth', label: 'Growth per period', type: 'number', default: 5, unit: '%', help: 'Negative for a decline', show: v => v.mode === 'growth' },
    { key: 'periods', label: 'Periods ahead', type: 'number', default: 12, min: 1, max: MAX_PERIODS, step: 1, help: 'Months, quarters or years', show: v => v.mode === 'growth' },
  ],
  compute(v) {
    switch (v.mode) {
      case 'units': {
        if (v.price < 0 || v.units < 0) return { error: 'Price and units cannot be negative.' }
        const hasReturns = !isBlank(v.returns)
        if (hasReturns && (v.returns < 0 || v.returns > 100)) return { error: 'Returns must be between 0% and 100%.' }
        const gross = v.price * v.units
        if (!hasReturns || v.returns === 0) return { results: [{ label: 'Revenue', value: amount(gross), primary: true }] }
        const lost = (gross * v.returns) / 100
        return {
          results: [
            { label: 'Net revenue', value: amount(gross - lost), primary: true },
            { label: 'Gross revenue', value: amount(gross) },
            { label: 'Returned or refunded', value: amount(lost) },
          ],
        }
      }
      case 'customers': {
        if (v.customers < 0 || v.orderValue < 0 || v.orders < 0) return { error: 'Values cannot be negative.' }
        const orders = v.customers * v.orders
        return {
          results: [
            { label: 'Revenue', value: amount(orders * v.orderValue), primary: true },
            { label: 'Total orders', value: count(orders) },
            { label: 'Revenue per customer', value: amount(v.orders * v.orderValue) },
          ],
        }
      }
      case 'growth': {
        if (v.start < 0) return { error: 'Revenue cannot be negative.' }
        if (v.growth <= -100) return { error: 'A decline of 100% or more would leave nothing to project.' }
        if (!Number.isInteger(v.periods) || v.periods < 1 || v.periods > MAX_PERIODS) return { error: `Enter a whole number of periods from 1 to ${MAX_PERIODS}.` }
        const series = growthSeries(v.start, v.growth, v.periods)
        let running = 0
        const rows = series.map((x, i) => {
          running += x
          return [String(i + 1), amount(x), amount(running)]
        })
        const last = series[series.length - 1]
        return {
          results: [
            { label: `Revenue in period ${v.periods}`, value: amount(last), primary: true },
            { label: `Total over ${v.periods} periods`, value: amount(running), primary: true },
            { label: 'Change from now', value: percent(v.start === 0 ? 0 : ((last - v.start) / v.start) * 100) },
          ],
          table: { columns: ['Period', 'Revenue', 'Running total'], rows },
        }
      }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'Revenue is money from sales before any costs are taken off. Growth compounds: each period grows from the one before it.',
}

// ── Commission calculator ────────────────────────────────────────────────────────

const COMMISSION_MODES = [
  { value: 'rate', label: 'Sale amount and commission rate' },
  { value: 'tiered', label: 'Two rates with a threshold (tiered)' },
  { value: 'target', label: 'Sales needed to earn a commission' },
  { value: 'findRate', label: 'Find the rate from a commission paid' },
]

const TIER_METHODS = [
  { value: 'split', label: 'Higher rate only on the part above the threshold' },
  { value: 'whole', label: 'Higher rate on the whole sale once it passes the threshold' },
]

export const commissionCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'rate', choices: COMMISSION_MODES, wide: true },
    { key: 'sale', label: 'Sale amount', type: 'number', default: 25000, min: 0, show: v => v.mode !== 'target' },
    { key: 'rate', label: 'Commission rate', type: 'number', default: 5, unit: '%', min: 0, show: v => v.mode === 'rate' || v.mode === 'target' },
    { key: 'base', label: 'Base pay (optional)', type: 'number', default: '', min: 0, optional: true, show: v => v.mode === 'rate' || v.mode === 'tiered' },
    { key: 'threshold', label: 'Threshold', type: 'number', default: 10000, min: 0, show: v => v.mode === 'tiered' },
    { key: 'lowerRate', label: 'Rate up to the threshold', type: 'number', default: 4, unit: '%', min: 0, show: v => v.mode === 'tiered' },
    { key: 'upperRate', label: 'Rate above the threshold', type: 'number', default: 7, unit: '%', min: 0, show: v => v.mode === 'tiered' },
    { key: 'method', label: 'How the higher rate applies', type: 'select', default: 'split', choices: TIER_METHODS, wide: true, show: v => v.mode === 'tiered' },
    { key: 'goal', label: 'Commission you want to earn', type: 'number', default: 2000, min: 0, show: v => v.mode === 'target' },
    { key: 'earned', label: 'Commission paid', type: 'number', default: 1250, min: 0, show: v => v.mode === 'findRate' },
  ],
  compute(v) {
    if (v.mode !== 'target' && v.sale < 0) return { error: 'The sale amount cannot be negative.' }
    const usesBase = v.mode === 'rate' || v.mode === 'tiered'
    if (usesBase && !isBlank(v.base) && v.base < 0) return { error: 'Base pay cannot be negative.' }
    const withBase = (commission, results) => {
      if (!usesBase || isBlank(v.base) || v.base === 0) return results
      return [...results, { label: 'Total pay (base + commission)', value: amount(v.base + commission), primary: true }]
    }
    switch (v.mode) {
      case 'rate': {
        if (v.rate < 0) return { error: 'The rate cannot be negative.' }
        const commission = (v.sale * v.rate) / 100
        return {
          results: withBase(commission, [
            { label: 'Commission', value: amount(commission), primary: true },
            { label: 'Sale after commission', value: amount(v.sale - commission), hint: 'What the seller keeps' },
          ]),
        }
      }
      case 'tiered': {
        if (v.threshold < 0 || v.lowerRate < 0 || v.upperRate < 0) return { error: 'Threshold and rates cannot be negative.' }
        const commission = tieredCommission(v.sale, v.threshold, v.lowerRate, v.upperRate, v.method)
        const lower = Math.min(v.sale, v.threshold)
        const upper = Math.max(v.sale - v.threshold, 0)
        const table = v.method === 'whole'
          ? null
          : { columns: ['Band', 'Amount in band', 'Rate', 'Commission'], rows: [[`Up to ${amount(v.threshold)}`, amount(lower), percent(v.lowerRate), amount((lower * v.lowerRate) / 100)], [`Above ${amount(v.threshold)}`, amount(upper), percent(v.upperRate), amount((upper * v.upperRate) / 100)]] }
        return {
          results: withBase(commission, [
            { label: 'Commission', value: amount(commission), primary: true },
            { label: 'Effective rate', value: v.sale === 0 ? '—' : percent((commission / v.sale) * 100) },
          ]),
          table,
        }
      }
      case 'target': {
        if (!(v.rate > 0)) return { error: 'The commission rate must be more than 0%.' }
        if (v.goal < 0) return { error: 'The commission cannot be negative.' }
        return { results: [{ label: 'Sales needed', value: amount((v.goal * 100) / v.rate), primary: true }] }
      }
      case 'findRate': {
        if (!(v.sale > 0)) return { error: 'The sale amount must be more than 0.' }
        if (v.earned < 0) return { error: 'The commission cannot be negative.' }
        return { results: [{ label: 'Commission rate', value: percent((v.earned / v.sale) * 100, 3), primary: true }] }
      }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'Commission = sale amount × rate ÷ 100. In a tiered plan the lower rate usually applies up to the threshold and the higher rate only to the part above it.',
}
