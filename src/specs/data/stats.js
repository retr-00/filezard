// Descriptive statistics for a list of numbers (TextTool specs): the full
// summary, a step-by-step standard deviation, and percentiles. The standard
// deviation and percentile pages are presets of the same engine.
import { preset, formatNumber } from '../util.js'

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

/**
 * Reads numbers from text.
 *   auto          spaces, commas, semicolons, tabs, pipes or new lines separate numbers
 *   lines         new lines, tabs, semicolons or pipes separate numbers; 1,234 keeps its thousands comma
 *   decimalComma  spaces, semicolons, tabs or new lines separate numbers; 1,5 is one and a half (1.234,5 too)
 * Currency signs and a trailing % are ignored. Returns { numbers, ignored }.
 */
export function parseNumbers(text, mode = 'auto') {
  const split = mode === 'lines' ? /[\r\n\t;|]+/ : mode === 'decimalComma' ? /[\s;|]+/ : /[\s,;|]+/
  const numbers = []
  const ignored = []
  for (const raw of String(text).split(split)) {
    let token = raw.trim().replace(/^[+-]?[$€£¥₹]/, m => m.replace(/[$€£¥₹]/, '')).replace(/%$/, '')
    if (!token) continue
    if (mode === 'lines') {
      token = token.replace(/\s+/g, '')
      if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(token)) token = token.replace(/,/g, '')
    } else if (mode === 'decimalComma') {
      if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(token)) token = token.replace(/\./g, '')
      token = token.replace(',', '.')
    }
    if (NUMBER.test(token) && Number.isFinite(Number(token))) numbers.push(Number(token))
    else ignored.push(raw.trim())
  }
  return { numbers, ignored }
}

/** Sum with compensation for rounding (Neumaier), so 0.1 + 0.2 + … stays accurate. */
export function preciseSum(values) {
  let sum = 0
  let c = 0
  for (const x of values) {
    const t = sum + x
    c += Math.abs(sum) >= Math.abs(x) ? (sum - t) + x : (x - t) + sum
    sum = t
  }
  return sum + c
}

/**
 * Percentile of sorted values.
 *   inclusive  linear interpolation between closest ranks, rank = p(n − 1) (Excel PERCENTILE.INC, NumPy's default)
 *   exclusive  rank = p(n + 1) (Excel PERCENTILE.EXC); NaN when p is too close to 0 or 100 for n values
 *   nearest    the value at rank ⌈p·n⌉ (nearest-rank method)
 */
export function percentile(sorted, p, method = 'inclusive') {
  const n = sorted.length
  if (!n || !(p >= 0 && p <= 100)) return NaN
  if (method === 'nearest') return sorted[Math.min(n, Math.max(1, Math.ceil((p / 100) * n))) - 1]
  if (method === 'exclusive') {
    const h = (p / 100) * (n + 1)
    if (h < 1 || h > n) return NaN
    const lo = Math.floor(h)
    return lo >= n ? sorted[n - 1] : sorted[lo - 1] + (h - lo) * (sorted[lo] - sorted[lo - 1])
  }
  const h = (p / 100) * (n - 1)
  const lo = Math.floor(h)
  return lo + 1 >= n ? sorted[n - 1] : sorted[lo] + (h - lo) * (sorted[lo + 1] - sorted[lo])
}

/** Share of values below a value, counting equal values as half (the usual percentile rank). */
export function percentileRank(sorted, value) {
  let below = 0
  let equal = 0
  for (const x of sorted) {
    if (x < value) below++
    else if (x === value) equal++
  }
  return { below, equal, rank: sorted.length ? ((below + 0.5 * equal) / sorted.length) * 100 : NaN }
}

/** Every summary statistic for a list of numbers. */
export function describe(numbers) {
  const n = numbers.length
  const sorted = Float64Array.from(numbers).sort()
  const sum = preciseSum(numbers)
  const mean = sum / n
  const squares = preciseSum(numbers.map(x => (x - mean) ** 2))
  const varianceSample = n > 1 ? squares / (n - 1) : NaN
  const variancePopulation = squares / n
  const sdSample = Math.sqrt(varianceSample)
  const counts = new Map()
  let top = 0
  // A loop rather than Math.max(...counts.values()): spreading 125,000+ values overflows the stack.
  for (const x of numbers) {
    const c = (counts.get(x) || 0) + 1
    counts.set(x, c)
    if (c > top) top = c
  }
  const modes = top > 1 ? [...counts.entries()].filter(([, c]) => c === top).map(([x]) => x).sort((a, b) => a - b) : []
  const positive = numbers.every(x => x > 0)
  let skewness = NaN
  if (n > 2 && sdSample > 0) skewness = (n / ((n - 1) * (n - 2))) * preciseSum(numbers.map(x => ((x - mean) / sdSample) ** 3))
  return {
    n, sorted, sum, mean, squares, varianceSample, variancePopulation, sdSample, sdPopulation: Math.sqrt(variancePopulation),
    min: sorted[0], max: sorted[n - 1], range: sorted[n - 1] - sorted[0],
    median: percentile(sorted, 50), q1: percentile(sorted, 25), q3: percentile(sorted, 75),
    modes, modeCount: top,
    geometricMean: positive ? Math.exp(preciseSum(numbers.map(Math.log)) / n) : NaN,
    harmonicMean: positive ? n / preciseSum(numbers.map(x => 1 / x)) : NaN,
    standardError: sdSample / Math.sqrt(n),
    skewness,
  }
}

const METHOD_LABELS = {
  inclusive: 'Linear, inclusive (Excel PERCENTILE.INC)',
  exclusive: 'Linear, exclusive (Excel PERCENTILE.EXC)',
  nearest: 'Nearest rank',
}

const SAMPLE = '12, 15, 18, 22, 22, 25, 30, 41'

export const statisticsCalculator = {
  input: { label: 'Numbers', placeholder: 'Type or paste numbers, separated by commas, spaces or new lines…', sample: SAMPLE, accept: '.txt,.csv,.tsv,text/plain,text/csv' },
  options: [
    {
      key: 'report', label: 'Show', type: 'select', default: 'summary',
      choices: [{ value: 'summary', label: 'Every statistic' }, { value: 'sd', label: 'Standard deviation, step by step' }, { value: 'percentile', label: 'Percentiles' }],
    },
    {
      key: 'separator', label: 'Numbers are separated by', type: 'select', default: 'auto',
      choices: [
        { value: 'auto', label: 'Commas, spaces, semicolons or new lines' },
        { value: 'lines', label: 'New lines (1,234 keeps its thousands comma)' },
        { value: 'decimalComma', label: 'Spaces or new lines, with decimal commas (1,5)' },
      ],
    },
    {
      key: 'sdKind', label: 'The numbers are', type: 'select', default: 'sample', show: v => v.report === 'sd',
      choices: [{ value: 'sample', label: 'A sample (divide by n − 1)' }, { value: 'population', label: 'The whole population (divide by n)' }],
    },
    { key: 'p', label: 'Percentile', type: 'number', default: 90, min: 0, max: 100, unit: '%', show: v => v.report === 'percentile' },
    {
      key: 'method', label: 'Method', type: 'select', default: 'inclusive', show: v => v.report === 'percentile',
      choices: Object.entries(METHOD_LABELS).map(([value, label]) => ({ value, label })),
    },
    { key: 'value', label: 'Percentile rank of this value', type: 'number', default: '', help: 'Optional: what share of the numbers lies below it.', show: v => v.report === 'percentile' },
    { key: 'decimals', label: 'Decimal places', type: 'number', default: 4, min: 0, max: 10, step: 1 },
  ],
  output: { label: 'Summary', rows: 10, filename: 'statistics.txt' },
  run(input, options) {
    const { numbers, ignored } = parseNumbers(input, options.separator)
    const skippedNote = ignored.length ? `Skipped ${ignored.length === 1 ? '1 entry that is' : `${formatNumber(ignored.length, 0)} entries that are`} not a number: ${ignored.slice(0, 5).map(t => `“${t.length > 20 ? `${t.slice(0, 19)}…` : t}”`).join(', ')}${ignored.length > 5 ? '…' : ''}.` : ''
    if (!numbers.length) return { error: 'No numbers were found. Separate them with commas, spaces or new lines.', note: skippedNote }
    const d = Number.isFinite(options.decimals) ? Math.max(0, Math.min(10, Math.round(options.decimals))) : 4
    const f = value => formatNumber(value, d)
    const s = describe(numbers)
    const note = skippedNote
    if (options.report === 'sd') return standardDeviationReport(s, options.sdKind, f, note)
    if (options.report === 'percentile') return percentileReport(s, options, f, note)

    const modeText = s.modes.length ? `${s.modes.slice(0, 5).map(f).join(', ')}${s.modes.length > 5 ? '…' : ''} (${formatNumber(s.modeCount, 0)}×)` : 'None (no value repeats)'
    const rows = [
      ['Count', formatNumber(s.n, 0)],
      ['Sum', f(s.sum)],
      ['Mean (average)', f(s.mean)],
      ['Median', f(s.median)],
      ['Mode', modeText],
      ['Minimum', f(s.min)],
      ['Maximum', f(s.max)],
      ['Range', f(s.range)],
      ['Standard deviation (sample)', s.n > 1 ? f(s.sdSample) : 'Needs 2 or more numbers'],
      ['Standard deviation (population)', f(s.sdPopulation)],
      ['Variance (sample)', s.n > 1 ? f(s.varianceSample) : 'Needs 2 or more numbers'],
      ['Variance (population)', f(s.variancePopulation)],
      ['First quartile (Q1)', f(s.q1)],
      ['Third quartile (Q3)', f(s.q3)],
      ['Interquartile range', f(s.q3 - s.q1)],
      ['Geometric mean', Number.isNaN(s.geometricMean) ? 'Only for positive numbers' : f(s.geometricMean)],
      ['Harmonic mean', Number.isNaN(s.harmonicMean) ? 'Only for positive numbers' : f(s.harmonicMean)],
      ['Standard error of the mean', s.n > 1 ? f(s.standardError) : 'Needs 2 or more numbers'],
      ['Skewness', Number.isNaN(s.skewness) ? 'Needs 3 or more different numbers' : f(s.skewness)],
    ]
    return {
      stats: rows.slice(0, 12).map(([label, value]) => ({ label, value })),
      output: rows.map(([label, value]) => `${label}: ${value}`).join('\n'),
      note: [note, 'Quartiles use linear interpolation (as Excel QUARTILE.INC does). Sample statistics divide by n − 1, population ones by n.'].filter(Boolean).join(' '),
    }
  },
}

function standardDeviationReport(s, kind, f, note) {
  const population = kind === 'population'
  if (!population && s.n < 2) return { error: 'A sample standard deviation needs at least 2 numbers.', note }
  const variance = population ? s.variancePopulation : s.varianceSample
  const sd = Math.sqrt(variance)
  const divisor = population ? s.n : s.n - 1
  const shown = Math.min(500, s.n)
  return {
    stats: [
      { label: population ? 'Population standard deviation (σ)' : 'Sample standard deviation (s)', value: f(sd) },
      { label: population ? 'Population variance (σ²)' : 'Sample variance (s²)', value: f(variance) },
      { label: 'Mean', value: f(s.mean) },
      { label: 'Count (n)', value: formatNumber(s.n, 0) },
      { label: 'Sum of squared differences', value: f(s.squares) },
    ],
    table: {
      columns: ['Value (x)', 'x − mean', '(x − mean)²'],
      rows: Array.from(s.sorted.subarray(0, shown), x => [f(x), f(x - s.mean), f((x - s.mean) ** 2)]),
    },
    output: [
      `1. Mean = sum ÷ n = ${f(s.sum)} ÷ ${formatNumber(s.n, 0)} = ${f(s.mean)}`,
      `2. Subtract the mean from each value and square the result (table above).`,
      `3. Sum of squared differences = ${f(s.squares)}`,
      `4. ${population ? 'Population' : 'Sample'} variance = ${f(s.squares)} ÷ ${population ? 'n' : '(n − 1)'} = ${f(s.squares)} ÷ ${formatNumber(divisor, 0)} = ${f(variance)}`,
      `5. ${population ? 'Population' : 'Sample'} standard deviation = √${f(variance)} = ${f(sd)}`,
    ].join('\n'),
    note: [
      note,
      population ? 'Population: use it when the numbers are every member of the group.' : 'Sample: use it when the numbers are a sample from a larger group (Excel STDEV.S). Choose “whole population” for STDEV.P.',
      s.n > shown ? `The table shows the first ${shown} of ${formatNumber(s.n, 0)} values in order.` : 'The table lists the values in order.',
    ].filter(Boolean).join(' '),
  }
}

function percentileReport(s, options, f, note) {
  const method = METHOD_LABELS[options.method] ? options.method : 'inclusive'
  const p = Number.isFinite(options.p) ? options.p : 90
  const value = percentile(s.sorted, p, method)
  const stats = [
    { label: `${formatNumber(p, 4)}th percentile`, value: Number.isNaN(value) ? 'Not defined' : f(value) },
    { label: 'Count (n)', value: formatNumber(s.n, 0) },
    { label: 'Minimum', value: f(s.min) },
    { label: 'Median', value: f(s.median) },
    { label: 'Maximum', value: f(s.max) },
  ]
  const lines = [`Method: ${METHOD_LABELS[method]}.`]
  if (Number.isNaN(value)) lines.push(`The exclusive method needs a percentile between ${formatNumber(100 / (s.n + 1), 2)}% and ${formatNumber((100 * s.n) / (s.n + 1), 2)}% for ${formatNumber(s.n, 0)} values.`)
  else lines.push(`${formatNumber(p, 4)}% of the numbers are at or below about ${f(value)}.`)
  if (options.value !== '' && Number.isFinite(options.value)) {
    const r = percentileRank(s.sorted, options.value)
    stats.splice(1, 0, { label: `Percentile rank of ${f(options.value)}`, value: `${formatNumber(r.rank, 2)}%` })
    lines.push(`${f(options.value)}: ${formatNumber(r.below, 0)} of ${formatNumber(s.n, 0)} numbers are below it and ${formatNumber(r.equal, 0)} equal it, so its percentile rank is (${formatNumber(r.below, 0)} + ½ × ${formatNumber(r.equal, 0)}) ÷ ${formatNumber(s.n, 0)} = ${formatNumber(r.rank, 2)}%.`)
  }
  const common = [1, 5, 10, 25, 50, 75, 90, 95, 99]
  return {
    stats,
    table: { columns: ['Percentile', 'Value'], rows: common.map(q => { const v = percentile(s.sorted, q, method); return [`P${q}`, Number.isNaN(v) ? 'Not defined' : f(v)] }) },
    output: lines.join('\n'),
    note,
  }
}

export const standardDeviation = preset(statisticsCalculator, {
  fixed: { report: 'sd' },
  input: { ...statisticsCalculator.input, sample: '2, 4, 4, 4, 5, 5, 7, 9' },
  output: { label: 'Working', rows: 6, filename: 'standard-deviation.txt' },
})

export const percentileCalculator = preset(statisticsCalculator, {
  fixed: { report: 'percentile' },
  input: { ...statisticsCalculator.input, sample: '55, 61, 64, 68, 70, 72, 75, 78, 81, 84, 88, 93', sampleOptions: { value: 75 } },
  output: { label: 'Explanation', rows: 4, filename: 'percentile.txt' },
})
