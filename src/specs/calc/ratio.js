// Ratios: simplify a ratio, split an amount in a ratio, and solve proportions
// (A : B = C : D with one unknown). The proportion calculator is a preset.
import { preset } from '../util.js'
import { formatSig, pct } from './format.js'
import { parseExactDecimal, gcd } from './integers.js'

const show = value => formatSig(value, 12)
const isBlank = value => value === '' || value === undefined || value === null

/** Reads "16:9", "2 : 3 : 5", "1.5 to 2.25" or "3/4". Returns { parts: [{ int, scale }] } or { error }. */
export function parseRatio(text) {
  const pieces = String(text ?? '').trim().split(/\s*(?::|\/|\bto\b|∶)\s*/i).filter(p => p !== '')
  if (pieces.length < 2) return { error: 'Enter a ratio with at least two parts, such as 16:9 or 2:3:5.' }
  if (pieces.length > 20) return { error: 'Use at most 20 parts.' }
  const parts = []
  for (const piece of pieces) {
    const value = parseExactDecimal(piece)
    if (!value) return { error: `"${piece.slice(0, 20)}" is not a number.` }
    if (value.int < 0n) return { error: 'Ratio parts cannot be negative.' }
    if (value.int.toString().length > 30) return { error: 'Use numbers with at most 30 digits.' }
    parts.push(value)
  }
  if (parts.every(p => p.int === 0n)) return { error: 'At least one part must be more than 0.' }
  return { parts }
}

/** Lowest whole-number terms: 1.5 : 2.25 → 2 : 3. Returns BigInts. */
export function simplifyRatio(parts) {
  const scale = Math.max(...parts.map(p => p.scale))
  const ints = parts.map(p => p.int * 10n ** BigInt(scale - p.scale))
  const g = ints.reduce((acc, n) => gcd(acc, n), 0n) || 1n
  return ints.map(n => n / g)
}

const MODES = [
  { value: 'simplify', label: 'Simplify a ratio' },
  { value: 'split', label: 'Split an amount in a ratio' },
  { value: 'proportion', label: 'Solve a proportion (A : B = C : D)' },
]

export const ratioCalculator = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'simplify', choices: MODES, wide: true },
    { key: 'ratio', label: 'Ratio', type: 'text', default: '12:18:24', placeholder: '16:9 or 2:3:5', show: v => v.mode !== 'proportion' },
    { key: 'total', label: 'Amount to split', type: 'number', default: 1000, show: v => v.mode === 'split' },
    { key: 'a', label: 'A', type: 'number', default: 2, optional: true, show: v => v.mode === 'proportion' },
    { key: 'b', label: 'B', type: 'number', default: 3, optional: true, show: v => v.mode === 'proportion' },
    { key: 'c', label: 'C', type: 'number', default: 10, optional: true, show: v => v.mode === 'proportion' },
    { key: 'd', label: 'D', type: 'number', default: '', optional: true, show: v => v.mode === 'proportion', help: 'Leave the unknown one empty' },
  ],
  required: ['ratio', 'total'],
  compute(v) {
    if (v.mode === 'proportion') return solveProportion(v)
    const parsed = parseRatio(v.ratio)
    if (parsed.error) return { error: parsed.error }
    const simple = simplifyRatio(parsed.parts)
    const values = simple.map(Number)
    const sumValue = values.reduce((s, x) => s + x, 0)
    if (v.mode === 'split') {
      const total = v.total
      if (typeof total !== 'number' || !Number.isFinite(total)) return { error: 'Enter the amount to split.' }
      const shares = values.map(x => (total * x) / sumValue)
      return {
        results: [
          { label: `Shares of ${show(total)} in ${simple.join(' : ')}`, value: shares.map(show).join(' : '), primary: true },
          { label: 'One part is worth', value: show(total / sumValue) },
          { label: 'Total parts', value: show(sumValue) },
        ],
        table: { columns: ['Part', 'Ratio', 'Share', 'Percent'], rows: shares.map((s, i) => [String(i + 1), String(simple[i]), show(s), pct((values[i] / sumValue) * 100)]) },
      }
    }
    const first = values[0]
    return {
      results: [
        { label: 'Simplest form', value: simple.join(' : '), primary: true },
        { label: 'As 1 : n', value: first ? values.map(x => show(x / first)).join(' : ') : '—' },
        { label: 'As percentages', value: values.map(x => pct((x / sumValue) * 100)).join(' : ') },
        { label: 'As a decimal (first ÷ second)', value: values[1] ? show(values[0] / values[1]) : '—' },
      ],
    }
  },
  notes: 'A ratio keeps its meaning when every part is multiplied or divided by the same number; the simplest form uses the smallest whole numbers. Decimals are scaled up first (1.5 : 2.25 = 150 : 225 = 2 : 3).',
}

function solveProportion(v) {
  const keys = ['a', 'b', 'c', 'd']
  const blanks = keys.filter(k => isBlank(v[k]))
  if (keys.some(k => !isBlank(v[k]) && !Number.isFinite(v[k]))) return { error: 'Enter numbers only.' }
  if (blanks.length > 1) return { note: 'Fill in three of the four boxes; the empty one is worked out.' }
  const { a, b, c, d } = v
  if (blanks.length === 0) {
    const left = a * d
    const right = b * c
    const equal = Math.abs(left - right) <= 1e-12 * Math.max(Math.abs(left), Math.abs(right), 1)
    return {
      results: [
        { label: `${show(a)} : ${show(b)} = ${show(c)} : ${show(d)}`, value: equal ? 'In proportion' : 'Not in proportion', primary: true },
        { label: 'Cross products (A × D and B × C)', value: `${show(left)} and ${show(right)}` },
        { label: 'A ÷ B and C ÷ D', value: `${b ? show(a / b) : '—'} and ${d ? show(c / d) : '—'}` },
      ],
    }
  }
  const missing = blanks[0]
  // Cross-multiplication: A × D = B × C
  const formulas = {
    a: [b * c, d, 'A = B × C ÷ D'],
    b: [a * d, c, 'B = A × D ÷ C'],
    c: [a * d, b, 'C = A × D ÷ B'],
    d: [b * c, a, 'D = B × C ÷ A'],
  }
  const [top, bottom, formula] = formulas[missing]
  if (bottom === 0) return { error: `That needs dividing by ${missing === 'a' ? 'D' : missing === 'b' ? 'C' : missing === 'c' ? 'B' : 'A'}, which is 0.` }
  const value = top / bottom
  const filled = { a, b, c, d, [missing]: value }
  return {
    results: [
      { label: missing.toUpperCase(), value: show(value), primary: true },
      { label: 'Proportion', value: `${show(filled.a)} : ${show(filled.b)} = ${show(filled.c)} : ${show(filled.d)}` },
      { label: 'Formula', value: formula },
    ],
  }
}

export const proportionCalculator = preset(ratioCalculator, {
  fixed: { mode: 'proportion' },
  notes: 'In a proportion A : B = C : D (or A/B = C/D) the cross products are equal: A × D = B × C. Leave one box empty and it is solved from the other three; fill all four to check whether they are in proportion.',
})
