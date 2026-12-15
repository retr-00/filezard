// Number and duration formatting shared by the calc specs. DOM-free.
// Everything builds on formatNumber from ../util.js (fixed en-US output).
import { formatNumber } from '../util.js'

export { formatNumber }

/** Rounds half away from zero at `decimals` places, using the decimal digits people see (1.005 → 1.01). */
export function roundTo(value, decimals = 2) {
  if (!Number.isFinite(value)) return value
  const abs = Math.abs(value)
  // From 1e15 a double has no digits left after the point to round.
  if (abs >= 1e15) return value
  let rounded
  if (abs < 1e-6) {
    // String(abs) would be in e-notation here, so shift with plain arithmetic.
    rounded = Math.round(abs * 10 ** decimals) / 10 ** decimals
  } else {
    rounded = Number(`${Math.round(Number(`${abs}e${decimals}`))}e-${decimals}`)
  }
  const result = value < 0 ? -rounded : rounded
  return Object.is(result, -0) ? 0 : result
}

/**
 * Up to `sig` significant digits with digit grouping. Values below 1e-6 or from 1e21
 * use e-notation (formatNumber would show values below 1e-12 as 0, which is wrong
 * for unit conversions such as 1 byte in petabytes).
 */
export function formatSig(value, sig = 10) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—'
  if (!Number.isFinite(value)) return formatNumber(value)
  if (value === 0) return '0'
  const abs = Math.abs(value)
  if (abs < 1e-6 || abs >= 1e21) return value.toExponential(sig - 1).replace(/\.?0+e/, 'e')
  const rounded = Number(value.toPrecision(sig))
  const magnitude = Math.floor(Math.log10(Math.abs(rounded)))
  return formatNumber(rounded, Math.min(20, Math.max(0, sig - 1 - magnitude)))
}

/** Money: digit grouping and exactly two decimals ("1,234.50"). No currency symbol. */
export function money(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return formatNumber(value)
  const text = formatNumber(roundTo(value, 2), 2)
  if (/e/i.test(text)) return text
  const [whole, fraction = ''] = text.split('.')
  return `${whole}.${(fraction + '00').slice(0, 2)}`
}

/** "12.5%" with up to `decimals` decimals. */
export const pct = (value, decimals = 2) => `${formatNumber(value, decimals)}%`

/** Groups a string of digits (optional leading "-") in threes: "-1234567" → "-1,234,567". */
export function groupDigits(text) {
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(String(text))
  if (!match) return String(text)
  return match[1] + match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (match[3] || '')
}

/** Indian grouping: the last three digits, then pairs: "1234567" → "12,34,567". */
export function groupIndian(text) {
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(String(text))
  if (!match) return String(text)
  const digits = match[2]
  if (digits.length <= 3) return match[0]
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${match[1]}${head},${digits.slice(-3)}${match[3] || ''}`
}

const plural = (n, one, many) => `${formatNumber(n)} ${n === 1 ? one : many}`

/** "3:05:09" (h:mm:ss) from seconds, rounded to whole seconds. Hours are not rolled into days. */
export function clock(seconds, { showSeconds = true } = {}) {
  const sign = seconds < 0 ? '−' : ''
  let total = Math.round(Math.abs(seconds))
  if (!showSeconds) total = Math.round(total / 60) * 60
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const hh = formatNumber(h)
  return showSeconds
    ? `${sign}${hh}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${sign}${hh}:${String(m).padStart(2, '0')}`
}

/** "2 days 3 hours 5 minutes 9 seconds" from seconds (whole seconds; zero parts left out). */
export function durationWords(seconds, { days = true } = {}) {
  const sign = seconds < 0 ? '−' : ''
  let total = Math.round(Math.abs(seconds))
  if (total === 0) return '0 seconds'
  const parts = []
  if (days) {
    const d = Math.floor(total / 86400)
    total %= 86400
    if (d) parts.push(plural(d, 'day', 'days'))
  }
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h) parts.push(plural(h, 'hour', 'hours'))
  if (m) parts.push(plural(m, 'minute', 'minutes'))
  if (s) parts.push(plural(s, 'second', 'seconds'))
  return sign + parts.join(' ')
}

/** Short form of durationWords: "2 d 3 h 5 min 9 s". */
export function durationShort(seconds, { days = true } = {}) {
  const sign = seconds < 0 ? '−' : ''
  let total = Math.round(Math.abs(seconds))
  if (total === 0) return '0 s'
  const parts = []
  if (days) {
    const d = Math.floor(total / 86400)
    total %= 86400
    if (d) parts.push(`${formatNumber(d)} d`)
  }
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h) parts.push(`${formatNumber(h)} h`)
  if (m) parts.push(`${m} min`)
  if (s) parts.push(`${s} s`)
  return sign + parts.join(' ')
}

/** "1 apple" / "3 apples" with grouping. */
export { plural }

/**
 * Reads a decimal number typed as text: "1,234.5", " -0.25 ", "1e3". Commas are
 * thousands separators. Returns NaN for anything else.
 */
export function parseDecimal(text) {
  const t = String(text ?? '').trim().replace(/[\s,_]/g, '').replace(/^−/, '-')
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return NaN
  return Number(t)
}
