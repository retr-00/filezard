// Advertising and marketing calculators (CalcTool specs): ROAS, conversion rate,
// click-through rate, cost per thousand impressions and cost per click.
// Each one can be solved for any of its values, chosen with a "mode" select.
import { amount, percent, count, multiple, ceilWhole, isBlank } from './calc-format.js'

// ── Formulas ─────────────────────────────────────────────────────────────────────

/** Return on ad spend as a multiple (revenue ÷ spend), or null when nothing was spent. */
export const roas = (revenue, spend) => (spend === 0 ? null : revenue / spend)

/** The ROAS at which ad sales exactly pay for the ads: 1 ÷ gross margin. */
export const breakEvenRoas = marginPercent => (marginPercent > 0 ? 100 / marginPercent : null)

/** Conversions as a percentage of visitors (or clicks, or sessions). */
export const conversionRate = (conversions, visitors) => (visitors === 0 ? null : (conversions / visitors) * 100)

/** Clicks as a percentage of impressions. */
export const clickThroughRate = (clicks, impressions) => (impressions === 0 ? null : (clicks / impressions) * 100)

/** Cost per thousand impressions. */
export const costPerMille = (cost, impressions) => (impressions === 0 ? null : (cost / impressions) * 1000)

/** Cost per click. */
export const costPerClick = (cost, clicks) => (clicks === 0 ? null : cost / clicks)

/** Cost per click implied by a CPM and a click-through rate (in percent). */
export const cpcFromCpm = (cpm, ctrPercent) => (ctrPercent === 0 ? null : cpm / (10 * ctrPercent))

const negative = (...values) => values.some(x => typeof x === 'number' && x < 0)

// ── ROAS ─────────────────────────────────────────────────────────────────────────

const ROAS_MODES = [
  { value: 'roas', label: 'Ad revenue and ad spend → ROAS' },
  { value: 'revenue', label: 'Ad spend and target ROAS → revenue needed' },
  { value: 'spend', label: 'Revenue goal and target ROAS → highest ad spend' },
]

export const roasCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'roas', choices: ROAS_MODES, wide: true },
    { key: 'revenue', label: 'Revenue from ads', type: 'number', default: 8400, min: 0, show: v => v.mode === 'roas' || v.mode === 'spend' },
    { key: 'spend', label: 'Ad spend', type: 'number', default: 2000, min: 0, show: v => v.mode !== 'spend' },
    { key: 'target', label: 'Target ROAS', type: 'number', default: 4, min: 0, unit: 'x', show: v => v.mode !== 'roas' },
    { key: 'margin', label: 'Gross margin (optional)', type: 'number', default: 40, unit: '%', min: 0, max: 100, optional: true, help: 'Share of revenue left after product costs; shows your break-even ROAS', show: v => v.mode === 'roas' },
  ],
  compute(v) {
    if (negative(v.revenue, v.spend, v.target)) return { error: 'Values cannot be negative.' }
    switch (v.mode) {
      case 'roas': {
        if (v.spend === 0) return { error: 'Ad spend must be more than 0.' }
        const r = roas(v.revenue, v.spend)
        const results = [
          { label: 'ROAS', value: multiple(r), primary: true, hint: `${percent(r * 100, 1)} · ${amount(r)} back for every 1 spent` },
        ]
        if (!isBlank(v.margin)) {
          if (!(v.margin > 0) || v.margin > 100) return { error: 'The gross margin must be more than 0% and at most 100%.' }
          const breakEven = breakEvenRoas(v.margin)
          const profit = (v.revenue * v.margin) / 100 - v.spend
          results.push(
            { label: 'Break-even ROAS', value: multiple(breakEven), primary: true, hint: r >= breakEven ? 'The ads pay for themselves' : 'Below break-even: the ads lose money' },
            { label: profit < 0 ? 'Loss after ad spend' : 'Profit after ad spend', value: amount(Math.abs(profit)) },
            { label: 'Gross profit from ad sales', value: amount((v.revenue * v.margin) / 100) },
          )
        }
        return { results }
      }
      case 'revenue':
        return { results: [{ label: 'Revenue needed', value: amount(v.spend * v.target), primary: true }] }
      case 'spend':
        if (v.target === 0) return { error: 'The target ROAS must be more than 0.' }
        return { results: [{ label: 'Highest ad spend', value: amount(v.revenue / v.target), primary: true, hint: 'Spend more and ROAS drops below target' }] }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'ROAS = revenue from ads ÷ ad spend. Break-even ROAS = 1 ÷ gross margin: with a 40% margin the ads must bring in 2.5 times what they cost.',
}

// ── Conversion rate ──────────────────────────────────────────────────────────────

const CONVERSION_MODES = [
  { value: 'rate', label: 'Visitors and conversions → conversion rate' },
  { value: 'conversions', label: 'Visitors and rate → expected conversions' },
  { value: 'visitors', label: 'Conversions wanted and rate → visitors needed' },
]

export const conversionRateCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'rate', choices: CONVERSION_MODES, wide: true },
    { key: 'visitors', label: 'Visitors (or clicks, sessions)', type: 'number', default: 5000, min: 0, show: v => v.mode !== 'visitors' },
    { key: 'conversions', label: 'Conversions', type: 'number', default: 150, min: 0, show: v => v.mode !== 'conversions' },
    { key: 'rate', label: 'Conversion rate', type: 'number', default: 3, unit: '%', min: 0, show: v => v.mode !== 'rate' },
    { key: 'revenue', label: 'Revenue from conversions (optional)', type: 'number', default: '', min: 0, optional: true, show: v => v.mode === 'rate' },
  ],
  compute(v) {
    if (negative(v.visitors, v.conversions, v.rate, v.revenue)) return { error: 'Values cannot be negative.' }
    switch (v.mode) {
      case 'rate': {
        if (v.visitors === 0) return { error: 'Visitors must be more than 0.' }
        const rate = conversionRate(v.conversions, v.visitors)
        const results = [{ label: 'Conversion rate', value: percent(rate), primary: true, hint: v.conversions > 0 ? `1 in ${count(v.visitors / v.conversions, 1)} visitors converts` : undefined }]
        if (!isBlank(v.revenue)) {
          results.push(
            { label: 'Revenue per visitor', value: amount(v.revenue / v.visitors) },
            { label: 'Average value per conversion', value: v.conversions > 0 ? amount(v.revenue / v.conversions) : '—' },
          )
        }
        return { results, note: v.conversions > v.visitors ? 'There are more conversions than visitors, so some visitors converted more than once. Count each visitor once for a true rate.' : undefined }
      }
      case 'conversions':
        return { results: [{ label: 'Expected conversions', value: count((v.visitors * v.rate) / 100), primary: true }] }
      case 'visitors':
        if (v.rate === 0) return { error: 'The conversion rate must be more than 0%.' }
        return { results: [{ label: 'Visitors needed', value: count(ceilWhole((v.conversions * 100) / v.rate), 0), primary: true, hint: 'Rounded up to whole visitors' }] }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'Conversion rate = conversions ÷ visitors × 100. Use the same unit on both sides: visitors with visitors who bought, or sessions with sessions that converted.',
}

// ── Click-through rate ───────────────────────────────────────────────────────────

const CTR_MODES = [
  { value: 'ctr', label: 'Impressions and clicks → CTR' },
  { value: 'clicks', label: 'Impressions and CTR → expected clicks' },
  { value: 'impressions', label: 'Clicks wanted and CTR → impressions needed' },
]

export const ctrCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'ctr', choices: CTR_MODES, wide: true },
    { key: 'impressions', label: 'Impressions', type: 'number', default: 48000, min: 0, show: v => v.mode !== 'impressions' },
    { key: 'clicks', label: 'Clicks', type: 'number', default: 960, min: 0, show: v => v.mode !== 'clicks' },
    { key: 'ctr', label: 'Click-through rate', type: 'number', default: 2, unit: '%', min: 0, max: 100, show: v => v.mode !== 'ctr' },
  ],
  compute(v) {
    if (negative(v.impressions, v.clicks, v.ctr)) return { error: 'Values cannot be negative.' }
    switch (v.mode) {
      case 'ctr':
        if (v.impressions === 0) return { error: 'Impressions must be more than 0.' }
        if (v.clicks > v.impressions) return { error: 'Clicks cannot be more than impressions.' }
        return { results: [{ label: 'Click-through rate', value: percent(clickThroughRate(v.clicks, v.impressions), 3), primary: true, hint: v.clicks > 0 ? `1 click every ${count(v.impressions / v.clicks, 1)} impressions` : undefined }] }
      case 'clicks':
        if (v.ctr > 100) return { error: 'The click-through rate cannot be more than 100%.' }
        return { results: [{ label: 'Expected clicks', value: count((v.impressions * v.ctr) / 100), primary: true }] }
      case 'impressions':
        if (!(v.ctr > 0) || v.ctr > 100) return { error: 'The click-through rate must be more than 0% and at most 100%.' }
        return { results: [{ label: 'Impressions needed', value: count(ceilWhole((v.clicks * 100) / v.ctr), 0), primary: true, hint: 'Rounded up to whole impressions' }] }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'CTR = clicks ÷ impressions × 100. An impression is one showing of an ad or a search result.',
}

// ── CPM ──────────────────────────────────────────────────────────────────────────

const CPM_MODES = [
  { value: 'cpm', label: 'Cost and impressions → CPM' },
  { value: 'cost', label: 'CPM and impressions → cost' },
  { value: 'impressions', label: 'Budget and CPM → impressions you can buy' },
]

export const cpmCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'cpm', choices: CPM_MODES, wide: true },
    { key: 'cost', label: 'Campaign cost (or budget)', type: 'number', default: 1500, min: 0, show: v => v.mode !== 'cost' },
    { key: 'impressions', label: 'Impressions', type: 'number', default: 250000, min: 0, show: v => v.mode !== 'impressions' },
    { key: 'cpm', label: 'CPM', type: 'number', default: 6, min: 0, help: 'Cost per 1,000 impressions', show: v => v.mode !== 'cpm' },
  ],
  compute(v) {
    if (negative(v.cost, v.impressions, v.cpm)) return { error: 'Values cannot be negative.' }
    switch (v.mode) {
      case 'cpm':
        if (v.impressions === 0) return { error: 'Impressions must be more than 0.' }
        // A single impression costs a fraction of a cent, so it is not rounded to two decimals.
        return { results: [{ label: 'CPM', value: amount(costPerMille(v.cost, v.impressions)), primary: true, hint: `${count(v.cost / v.impressions, 6)} per impression` }] }
      case 'cost':
        return { results: [{ label: 'Campaign cost', value: amount((v.cpm * v.impressions) / 1000), primary: true }] }
      case 'impressions':
        if (v.cpm === 0) return { error: 'The CPM must be more than 0.' }
        return { results: [{ label: 'Impressions', value: count(Math.floor(Number(((v.cost / v.cpm) * 1000).toPrecision(12))), 0), primary: true, hint: 'Whole impressions the budget covers' }] }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'CPM (cost per mille) = cost ÷ impressions × 1,000. It is the usual price unit for display, video and social ads.',
}

// ── CPC ──────────────────────────────────────────────────────────────────────────

const CPC_MODES = [
  { value: 'cpc', label: 'Cost and clicks → CPC' },
  { value: 'cost', label: 'CPC and clicks → cost' },
  { value: 'clicks', label: 'Budget and CPC → clicks you can buy' },
  { value: 'fromCpm', label: 'CPM and CTR → CPC' },
]

export const cpcCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'cpc', choices: CPC_MODES, wide: true },
    { key: 'cost', label: 'Campaign cost (or budget)', type: 'number', default: 900, min: 0, show: v => v.mode === 'cpc' || v.mode === 'clicks' },
    { key: 'clicks', label: 'Clicks', type: 'number', default: 750, min: 0, show: v => v.mode === 'cpc' || v.mode === 'cost' },
    { key: 'cpc', label: 'Cost per click', type: 'number', default: 1.2, min: 0, show: v => v.mode === 'cost' || v.mode === 'clicks' },
    { key: 'cpm', label: 'CPM', type: 'number', default: 8, min: 0, help: 'Cost per 1,000 impressions', show: v => v.mode === 'fromCpm' },
    { key: 'ctr', label: 'Click-through rate', type: 'number', default: 0.9, unit: '%', min: 0, max: 100, show: v => v.mode === 'fromCpm' },
  ],
  compute(v) {
    if (negative(v.cost, v.clicks, v.cpc, v.cpm, v.ctr)) return { error: 'Values cannot be negative.' }
    switch (v.mode) {
      case 'cpc':
        if (v.clicks === 0) return { error: 'Clicks must be more than 0.' }
        return { results: [{ label: 'Cost per click', value: amount(costPerClick(v.cost, v.clicks)), primary: true }] }
      case 'cost':
        return { results: [{ label: 'Campaign cost', value: amount(v.cpc * v.clicks), primary: true }] }
      case 'clicks':
        if (v.cpc === 0) return { error: 'The cost per click must be more than 0.' }
        return { results: [{ label: 'Clicks', value: count(Math.floor(Number((v.cost / v.cpc).toPrecision(12))), 0), primary: true, hint: 'Whole clicks the budget covers' }] }
      case 'fromCpm':
        if (!(v.ctr > 0) || v.ctr > 100) return { error: 'The click-through rate must be more than 0% and at most 100%.' }
        return { results: [{ label: 'Cost per click', value: amount(cpcFromCpm(v.cpm, v.ctr)), primary: true, hint: `${count((1000 * v.ctr) / 100)} clicks per 1,000 impressions` }] }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'CPC = cost ÷ clicks. From CPM and CTR: CPC = CPM ÷ (1,000 × CTR), so an 8.00 CPM with a 0.9% CTR costs about 0.89 per click.',
}
