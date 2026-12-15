// Display helpers for the business calculators (DOM-free).
// Calculator results are plain text: amounts always show two decimals ("1,234.50"),
// percentages and counts drop trailing zeros (formatNumber in ../util.js).
import { formatNumber } from '../util.js'

const AMOUNT = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * A number in the form people expect from a 15-digit calculator: 0.1 + 0.2 is 0.3 and
 * 1.005 rounds to 1.01. The value is turned into its 15-significant-digit decimal
 * string first, which removes binary noise; Intl then rounds that decimal exactly.
 */
function cleanDecimal(value) {
  return Number(value.toPrecision(15))
}

/** Money with exactly two decimals and digit grouping: 1234.5 → "1,234.50". */
export function amount(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—'
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '−∞'
  if (Math.abs(value) >= 1e15) return formatNumber(value, 2)
  const text = AMOUNT.format(value.toPrecision(15))
  // "-0.00" after rounding a tiny negative number is shown as "0.00".
  return /^-0(\.0+)?$/.test(text) ? text.slice(1) : text
}

/** A percentage with up to `decimals` decimals: 33.3333 → "33.33%". */
export function percent(value, decimals = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return formatNumber(value)
  return `${formatNumber(cleanDecimal(value), decimals)}%`
}

/** A plain number (counts, units) with up to `decimals` decimals. */
export function count(value, decimals = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return formatNumber(value)
  return formatNumber(cleanDecimal(value), decimals)
}

/** A multiple such as a return on ad spend: 4.256 → "4.26x". */
export function multiple(value, decimals = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return formatNumber(value)
  return `${formatNumber(cleanDecimal(value), decimals)}x`
}

/** Rounds up to a whole number, ignoring floating-point noise (100.00000000001 → 100). */
export function ceilWhole(value) {
  return Math.ceil(Number(value.toPrecision(12)))
}

/** True for '' or undefined (an empty optional calculator input). */
export const isBlank = value => value === '' || value === undefined || value === null || Number.isNaN(value)
