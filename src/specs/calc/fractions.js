// Fraction calculator with exact BigInt arithmetic. Reads fractions (3/4), mixed
// numbers (1 1/2), whole numbers, decimals (0.75) and repeating decimals (0.1(6)).
import { gcd, absBig } from './integers.js'
import { groupDigits } from './format.js'

/** A reduced fraction { n, d } with d > 0. Throws on a zero denominator. */
export function fraction(n, d = 1n) {
  if (d === 0n) throw new Error('zero denominator')
  if (d < 0n) { n = -n; d = -d }
  const g = gcd(n, d) || 1n
  return { n: n / g, d: d / g }
}

export const add = (a, b) => fraction(a.n * b.d + b.n * a.d, a.d * b.d)
export const subtract = (a, b) => fraction(a.n * b.d - b.n * a.d, a.d * b.d)
export const multiply = (a, b) => fraction(a.n * b.n, a.d * b.d)
export const divide = (a, b) => fraction(a.n * b.d, a.d * b.n)

const MAX_DIGITS = 60

/**
 * Parses "3/4", "-1 1/2", "5", "0.75", "-2.5", "0.(3)", "1.2(34)".
 * Returns { value: { n, d } } or { error }.
 */
export function parseFraction(text) {
  const t = String(text ?? '').trim().replace(/−/g, '-').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ')
  if (!t) return { error: 'empty' }
  if ((t.match(/\d/g) || []).length > MAX_DIGITS) return { error: `Use at most ${MAX_DIGITS} digits.` }
  let m = /^([+-]?)(\d+) (\d+)\/(\d+)$/.exec(t)
  if (m) {
    const d = BigInt(m[4])
    if (d === 0n) return { error: 'A denominator cannot be 0.' }
    const value = fraction(BigInt(m[2]) * d + BigInt(m[3]), d)
    return { value: m[1] === '-' ? fraction(-value.n, value.d) : value }
  }
  m = /^([+-]?\d+)\/([+-]?\d+)$/.exec(t)
  if (m) {
    const d = BigInt(m[2])
    if (d === 0n) return { error: 'A denominator cannot be 0.' }
    return { value: fraction(BigInt(m[1]), d) }
  }
  m = /^([+-]?)(\d*)(?:\.(\d*)(?:\((\d+)\))?)?$/.exec(t)
  if (m && (m[2] || m[3] || m[4])) {
    const sign = m[1] === '-' ? -1n : 1n
    const whole = m[2] || '0'
    const fixed = m[3] || ''
    const repeat = m[4] || ''
    let value
    if (repeat) {
      // x = whole.fixed(repeat): (whole fixed repeat − whole fixed) ÷ (10^|fixed| × (10^|repeat| − 1))
      const all = BigInt(whole + fixed + repeat)
      const head = BigInt(whole + fixed)
      value = fraction(all - head, 10n ** BigInt(fixed.length) * (10n ** BigInt(repeat.length) - 1n))
    } else {
      value = fraction(BigInt(whole + fixed), 10n ** BigInt(fixed.length))
    }
    return { value: fraction(sign * value.n, value.d) }
  }
  return { error: `"${t.slice(0, 30)}" is not a fraction. Write 3/4, 1 1/2, 0.75 or 0.(3).` }
}

const big = n => groupDigits(n.toString())

export const formatFraction = ({ n, d }) => (d === 1n ? big(n) : `${big(n)}/${big(d)}`)

/** "1 1/4", "-2 1/3", or the plain fraction when it is less than 1. */
export function formatMixed({ n, d }) {
  if (d === 1n || absBig(n) < d) return formatFraction({ n, d })
  const whole = absBig(n) / d
  const rest = absBig(n) % d
  return `${n < 0n ? '-' : ''}${big(whole)}${rest ? ` ${big(rest)}/${big(d)}` : ''}`
}

/**
 * Exact decimal by long division, with the repeating part in brackets: 1/6 → "0.1(6)".
 * Stops after `maxDigits` digits after the point (then `exact` is false).
 */
export function toDecimal({ n, d }, maxDigits = 60) {
  const negative = n < 0n
  let remainder = absBig(n) % d
  const whole = absBig(n) / d
  const digits = []
  const seen = new Map()
  let repeatAt = -1
  while (remainder !== 0n && digits.length < maxDigits) {
    if (seen.has(remainder)) { repeatAt = seen.get(remainder); break }
    seen.set(remainder, digits.length)
    remainder *= 10n
    digits.push(String(remainder / d))
    remainder %= d
  }
  const exact = remainder === 0n || repeatAt >= 0
  let fractionText = digits.join('')
  if (repeatAt >= 0) fractionText = `${fractionText.slice(0, repeatAt)}(${fractionText.slice(repeatAt)})`
  const text = `${negative && (whole !== 0n || digits.length) ? '-' : ''}${big(whole)}${fractionText ? `.${fractionText}` : ''}${exact ? '' : '…'}`
  return { text, exact, repeating: repeatAt >= 0 }
}

/** About 12 significant digits, for a quick read. */
export function approximate({ n, d }) {
  const scale = 10n ** 15n
  const scaled = (absBig(n) * scale) / d
  const value = Number(scaled) / 1e15
  const rounded = Number(value.toPrecision(12))
  return `${n < 0n && rounded !== 0 ? '-' : ''}${rounded.toLocaleString('en-US', { maximumFractionDigits: 12 })}`
}

const OPS = {
  add: { symbol: '+', fn: add },
  subtract: { symbol: '−', fn: subtract },
  multiply: { symbol: '×', fn: multiply },
  divide: { symbol: '÷', fn: divide },
}

/** "3/4 + 1/6 = 9/12 + 2/12 = 11/12", "3/4 ÷ 1/6 = 3/4 × 6/1 = 18/4 = 9/2" */
function working(op, a, b, result) {
  const symbol = OPS[op].symbol
  const steps = [`${formatFraction(a)} ${symbol} ${formatFraction(b)}`]
  if (op === 'add' || op === 'subtract') {
    const common = (a.d / gcd(a.d, b.d)) * b.d // least common denominator
    const an = a.n * (common / a.d)
    const bn = b.n * (common / b.d)
    if (a.d !== common || b.d !== common) steps.push(`${big(an)}/${big(common)} ${symbol} ${big(bn)}/${big(common)}`)
    steps.push(`${big(op === 'add' ? an + bn : an - bn)}/${big(common)}`)
  } else {
    let n2 = b.n
    let d2 = b.d
    if (op === 'divide') {
      n2 = b.n < 0n ? -b.d : b.d
      d2 = absBig(b.n)
      steps.push(`${formatFraction(a)} × ${big(n2)}/${big(d2)}`)
    }
    steps.push(`${big(a.n * n2)}/${big(a.d * d2)}`)
  }
  const last = formatFraction(result)
  if (steps[steps.length - 1] !== last) steps.push(last)
  return steps.join(' = ')
}

function describe(value, results) {
  const decimal = toDecimal(value)
  results.push({ label: 'Mixed number', value: formatMixed(value) })
  results.push({ label: decimal.repeating ? 'Decimal (bracketed digits repeat)' : 'Decimal', value: decimal.text })
  if (decimal.repeating || !decimal.exact) results.push({ label: 'Approximately', value: approximate(value) })
  results.push({ label: 'Percent', value: `${toDecimal(fraction(value.n * 100n, value.d), 12).text}%` })
  return results
}

export const fractionCalculator = {
  inputs: [
    { key: 'mode', label: 'Mode', type: 'select', default: 'calc', choices: [{ value: 'calc', label: 'Add, subtract, multiply or divide' }, { value: 'simplify', label: 'Simplify or convert one value' }], wide: true },
    { key: 'a', label: 'First fraction', type: 'text', default: '3/4', placeholder: '3/4, 1 1/2, 0.75', show: v => v.mode !== 'simplify' },
    { key: 'op', label: 'Operation', type: 'select', default: 'add', choices: Object.entries(OPS).map(([value, o]) => ({ value, label: `${o.symbol}  ${value[0].toUpperCase()}${value.slice(1)}` })), show: v => v.mode !== 'simplify' },
    { key: 'b', label: 'Second fraction', type: 'text', default: '1/6', placeholder: '1/6', show: v => v.mode !== 'simplify' },
    { key: 'value', label: 'Fraction, mixed number or decimal', type: 'text', default: '18/24', placeholder: '18/24, 2 3/4, 0.125, 0.(3)', wide: true, show: v => v.mode === 'simplify' },
  ],
  required: ['a', 'b', 'value'],
  columns: 3,
  compute(v) {
    if (v.mode === 'simplify') {
      const parsed = parseFraction(v.value)
      if (parsed.error) return { error: parsed.error === 'empty' ? 'Enter a value.' : parsed.error }
      const raw = /^\s*([+-]?\d+)\s*\/\s*([+-]?\d+)\s*$/.exec(v.value)
      const results = [{ label: 'Simplest form', value: formatFraction(parsed.value), primary: true }]
      if (raw && BigInt(raw[2]) !== 0n) results.push({ label: 'Divided top and bottom by', value: big(gcd(BigInt(raw[1]), BigInt(raw[2]))) })
      return { results: describe(parsed.value, results) }
    }
    const a = parseFraction(v.a)
    if (a.error) return { error: a.error === 'empty' ? 'Enter the first fraction.' : a.error }
    const b = parseFraction(v.b)
    if (b.error) return { error: b.error === 'empty' ? 'Enter the second fraction.' : b.error }
    const op = OPS[v.op] ? v.op : 'add'
    if (op === 'divide' && b.value.n === 0n) return { error: 'Cannot divide by zero.' }
    const result = OPS[op].fn(a.value, b.value)
    return {
      results: describe(result, [
        { label: `${formatFraction(a.value)} ${OPS[op].symbol} ${formatFraction(b.value)}`, value: formatFraction(result), primary: true },
        { label: 'Working', value: working(op, a.value, b.value, result) },
      ]),
    }
  },
  notes: 'Answers are exact and always in lowest terms. To add or subtract, both fractions are written over their least common denominator; to divide, multiply by the flipped second fraction. In decimals, digits in brackets repeat forever: 0.1(6) = 0.1666…',
}
