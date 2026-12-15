// Percentage calculator (CalcTool spec) and its "percentage change" preset.
// Maintainer exemplar for the calc shell: modes chosen with a select, inputs shown
// per mode with show(), a preset made with preset(), results formatted as text.
import { preset, formatNumber } from '../util.js'

const MODES = [
  { value: 'of', label: 'What is X% of Y?' },
  { value: 'whatPercent', label: 'X is what percent of Y?' },
  { value: 'change', label: 'Percentage change from X to Y' },
  { value: 'adjust', label: 'Increase or decrease Y by X%' },
]

const pct = n => `${formatNumber(n, 4)}%`

/** X% of Y. Multiplying first keeps whole-number answers exact (15% of 80 = 12). */
export const percentOf = (percent, value) => (percent * value) / 100

/** What percent X is of Y, or null when Y is 0. */
export const whatPercent = (part, whole) => (whole === 0 ? null : (part / whole) * 100)

/** Change from `from` to `to` as a percentage of |from|, or null when from is 0. */
export const percentChange = (from, to) => (from === 0 ? null : ((to - from) / Math.abs(from)) * 100)

/** Y changed by X percent (negative X decreases). */
export const adjustBy = (value, percent) => value + (value * percent) / 100

export const percentageCalculator = {
  inputs: [
    { key: 'mode', label: 'Calculation', type: 'select', default: 'of', choices: MODES, wide: true },
    { key: 'ofPercent', label: 'Percentage (X)', type: 'number', default: 15, unit: '%', show: v => v.mode === 'of' },
    { key: 'ofValue', label: 'Of value (Y)', type: 'number', default: 80, show: v => v.mode === 'of' },
    { key: 'part', label: 'Value (X)', type: 'number', default: 12, show: v => v.mode === 'whatPercent' },
    { key: 'whole', label: 'Total (Y)', type: 'number', default: 80, show: v => v.mode === 'whatPercent' },
    { key: 'from', label: 'Starting value (X)', type: 'number', default: 80, show: v => v.mode === 'change' },
    { key: 'to', label: 'New value (Y)', type: 'number', default: 100, show: v => v.mode === 'change' },
    { key: 'base', label: 'Value (Y)', type: 'number', default: 80, show: v => v.mode === 'adjust' },
    { key: 'by', label: 'Change by (X)', type: 'number', default: 15, unit: '%', help: 'Use a negative number to decrease', show: v => v.mode === 'adjust' },
  ],
  compute(v) {
    switch (v.mode) {
      case 'of': {
        const result = percentOf(v.ofPercent, v.ofValue)
        return {
          results: [
            { label: `${pct(v.ofPercent)} of ${formatNumber(v.ofValue)}`, value: formatNumber(result), primary: true },
            { label: 'Remaining', value: formatNumber(v.ofValue - result) },
          ],
        }
      }
      case 'whatPercent': {
        const result = whatPercent(v.part, v.whole)
        if (result === null) return { error: 'The total (Y) cannot be 0.' }
        return { results: [{ label: `${formatNumber(v.part)} of ${formatNumber(v.whole)}`, value: pct(result), primary: true }] }
      }
      case 'change': {
        const result = percentChange(v.from, v.to)
        if (result === null) return { error: 'A change from 0 cannot be shown as a percentage.' }
        const direction = result > 0 ? 'Increase' : result < 0 ? 'Decrease' : 'No change'
        return {
          results: [
            { label: direction, value: pct(Math.abs(result)), primary: true },
            { label: 'Difference', value: formatNumber(v.to - v.from) },
            { label: 'New value as % of start', value: pct((v.to / v.from) * 100) },
          ],
        }
      }
      case 'adjust': {
        const result = adjustBy(v.base, v.by)
        return {
          results: [
            { label: `${formatNumber(v.base)} ${v.by < 0 ? '−' : '+'} ${pct(Math.abs(v.by))}`, value: formatNumber(result), primary: true },
            { label: 'Amount of change', value: formatNumber(result - v.base) },
          ],
        }
      }
      default:
        return { error: 'Choose a calculation.' }
    }
  },
  notes: 'Percentage change is measured against the starting value: from 80 to 100 is a 25% increase, and from 100 back to 80 is a 20% decrease.',
}

export const percentageChange = preset(percentageCalculator, {
  fixed: { mode: 'change' },
  notes: 'Change = (new − start) ÷ |start| × 100. From 80 to 100 is a 25% increase; from 100 back to 80 is a 20% decrease.',
})
