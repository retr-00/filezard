// Averages: mean, median, mode and spread of a list, and weighted averages.
import { formatSig, formatNumber, pct } from './format.js'

const MAX_VALUES = 100000
const show = value => formatSig(value, 12)

/** Sum with Neumaier compensation, so long lists of decimals do not drift. */
export function sum(values) {
  let total = 0
  let compensation = 0
  for (const v of values) {
    const t = total + v
    compensation += Math.abs(total) >= Math.abs(v) ? (total - t) + v : (v - t) + total
    total = t
  }
  return total + compensation
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i

/**
 * Reads numbers separated by spaces, commas, semicolons or new lines. Commas are
 * separators, so write 1234.5 rather than 1,234.5. Returns { values } or { error }.
 */
export function parseNumberList(text) {
  const tokens = String(text ?? '').replace(/−/g, '-').split(/[\s,;]+/).filter(Boolean)
  if (!tokens.length) return { error: 'Enter some numbers.' }
  if (tokens.length > MAX_VALUES) return { error: `Enter at most ${formatNumber(MAX_VALUES)} numbers.` }
  const values = []
  for (const token of tokens) {
    if (!NUMBER.test(token)) return { error: `"${token.slice(0, 30)}" is not a number. Separate numbers with spaces, commas or new lines.` }
    const n = Number(token)
    if (!Number.isFinite(n)) return { error: `${token.slice(0, 30)} is too large.` }
    values.push(n)
  }
  return { values }
}

export function median(sorted) {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Every value that appears most often; [] when all appear once. */
export function modes(values) {
  const counts = new Map()
  let top = 0
  for (const v of values) {
    const c = (counts.get(v) || 0) + 1
    counts.set(v, c)
    if (c > top) top = c
  }
  if (top === 1 && values.length > 1) return { values: [], count: 1 }
  return { values: [...counts.entries()].filter(([, c]) => c === top).map(([v]) => v).sort((a, b) => a - b), count: top }
}

export function describe(values) {
  const n = values.length
  const total = sum(values)
  const mean = total / n
  const sorted = [...values].sort((a, b) => a - b)
  const squares = sum(values.map(v => (v - mean) ** 2))
  const positive = values.every(v => v > 0)
  return {
    n,
    total,
    mean,
    median: median(sorted),
    min: sorted[0],
    max: sorted[n - 1],
    mode: modes(values),
    populationSd: Math.sqrt(squares / n),
    sampleSd: n > 1 ? Math.sqrt(squares / (n - 1)) : NaN,
    geometric: positive ? Math.exp(sum(values.map(Math.log)) / n) : NaN,
    harmonic: positive ? n / sum(values.map(v => 1 / v)) : NaN,
  }
}

export const averageCalculator = {
  inputs: [
    { key: 'numbers', label: 'Numbers', type: 'textarea', rows: 4, default: '4, 8, 15, 16, 23, 42', placeholder: '12, 15, 9, 20 or one number per line', help: 'Separate with spaces, commas or new lines (write 1234.5, not 1,234.5)' },
  ],
  required: ['numbers'],
  columns: 1,
  compute(v) {
    const parsed = parseNumberList(v.numbers)
    if (parsed.error) return { error: parsed.error }
    const s = describe(parsed.values)
    if (!Number.isFinite(s.total)) return { error: 'The total is too large to work with.' }
    const modeText = s.mode.values.length === 0 ? 'None (every value appears once)' : `${s.mode.values.slice(0, 10).map(show).join(', ')}${s.mode.values.length > 10 ? ', …' : ''}${s.n > 1 ? ` (${s.mode.count} times)` : ''}`
    return {
      results: [
        { label: 'Mean (average)', value: show(s.mean), primary: true },
        { label: 'Median', value: show(s.median), primary: true },
        { label: 'Mode', value: modeText },
        { label: 'Count', value: formatNumber(s.n) },
        { label: 'Sum', value: show(s.total) },
        { label: 'Smallest', value: show(s.min) },
        { label: 'Largest', value: show(s.max) },
        { label: 'Range', value: show(s.max - s.min) },
        { label: 'Standard deviation (population)', value: show(s.populationSd) },
        { label: 'Standard deviation (sample)', value: s.n > 1 ? show(s.sampleSd) : 'Needs 2 or more numbers' },
        { label: 'Geometric mean', value: Number.isNaN(s.geometric) ? 'Only for positive numbers' : show(s.geometric) },
        { label: 'Harmonic mean', value: Number.isNaN(s.harmonic) ? 'Only for positive numbers' : show(s.harmonic) },
      ],
    }
  },
  notes: 'Mean = sum ÷ count. The median is the middle value once sorted (the mean of the two middle values for an even count). The sample standard deviation divides by n − 1, the population one by n.',
}

/**
 * Reads "value weight" pairs, one per line; the last two numbers on each line are used,
 * so labels are fine ("Midterm 85 30%"). Returns { rows } or { error }.
 */
export function parseWeightedLines(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const rows = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const numbers = [...line.replace(/−/g, '-').matchAll(/[+-]?(?:\d+\.?\d*|\.\d+)(%?)/g)]
    if (numbers.length < 2) return { error: `Line ${i + 1} needs a value and a weight, like "85 30%" or "85, 0.3".` }
    const [valueMatch, weightMatch] = numbers.slice(-2)
    const value = parseFloat(valueMatch[0])
    const weight = parseFloat(weightMatch[0])
    if (weight < 0) return { error: `The weight on line ${i + 1} is negative; weights must be 0 or more.` }
    rows.push({ value, weight, label: line.slice(0, valueMatch.index).replace(/[:\-–,]+\s*$/, '').trim() })
    if (rows.length > 10000) return { error: 'Enter at most 10,000 lines.' }
  }
  if (!rows.length) return { error: 'Enter at least one value and weight.' }
  return { rows }
}

export const weightedAverage = {
  inputs: [
    { key: 'lines', label: 'Values and weights (one pair per line)', type: 'textarea', rows: 5, default: 'Homework 90 20%\nMidterm 75 30%\nFinal exam 84 50%', placeholder: '90 20%\n75 30%\n84 50%', help: 'Value first, then weight. Labels before them are fine.' },
  ],
  required: ['lines'],
  columns: 1,
  compute(v) {
    const parsed = parseWeightedLines(v.lines)
    if (parsed.error) return { error: parsed.error }
    const { rows } = parsed
    const totalWeight = sum(rows.map(r => r.weight))
    if (totalWeight === 0) return { error: 'The weights add up to 0, so there is nothing to average.' }
    const weighted = sum(rows.map(r => r.value * r.weight)) / totalWeight
    const plain = sum(rows.map(r => r.value)) / rows.length
    return {
      results: [
        { label: 'Weighted average', value: show(weighted), primary: true },
        { label: 'Total weight', value: show(totalWeight) },
        { label: 'Plain average (unweighted)', value: show(plain) },
        { label: 'Number of values', value: formatNumber(rows.length) },
      ],
      table: {
        columns: ['Item', 'Value', 'Weight', 'Share of weight', 'Contributes'],
        rows: rows.slice(0, 500).map((r, i) => [r.label || `#${i + 1}`, show(r.value), show(r.weight), pct((r.weight / totalWeight) * 100), show((r.value * r.weight) / totalWeight)]),
      },
      note: rows.length > 500 ? 'The table shows the first 500 lines.' : undefined,
    }
  },
  notes: 'Weighted average = Σ(value × weight) ÷ Σ(weight). Weights do not need to add up to 100: 2, 3 and 5 work the same as 20%, 30% and 50%.',
}
