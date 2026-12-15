// Random number generator (TextTool spec, no input).
// Numbers are drawn with crypto.getRandomValues and rejection sampling (random.js).
// Decimals are drawn as whole numbers on a 10^d grid, so every value with d
// decimal places in the range is equally likely and printed exactly.
import { formatNumber } from '../util.js'
import { randomBelow, uniqueInts, MAX_SPAN, defaultSource } from './random.js'

export const MAX_COUNT = 10000
export const MAX_ABS = 1e15

/**
 * x × scale as a whole number, rounded up or down. Only the rounding error of the
 * multiplication itself (a couple of units in the last place) is treated as noise,
 * so 0.3 × 10 = 3.0000000000000004 counts as 3, but 2000000000.2 is never taken for 2000000000.
 */
export function toGrid(x, scale, direction) {
  const v = x * scale
  const r = Math.round(v)
  const noise = scale === 1 ? 0 : 2 * Number.EPSILON * Math.max(1, Math.abs(v))
  if (Math.abs(v - r) <= noise) return r
  return direction === 'up' ? Math.ceil(v) : Math.floor(v)
}

/** A whole number on the 10^d grid printed with exactly d decimals (−123, 2 → "−1.23" with an ASCII minus). */
export function formatGrid(n, decimals) {
  if (!decimals) return String(n)
  const digits = String(Math.abs(n)).padStart(decimals + 1, '0')
  const sign = n < 0 ? '-' : ''
  return `${sign}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`
}

/**
 * Draws `count` numbers between min and max (both included).
 * Returns { numbers: string[], grid: number[] } or { error }.
 */
export function drawNumbers({ min, max, count = 1, decimals = 0, unique = false, sort = 'none' } = {}, next = defaultSource) {
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max)) return { error: 'Enter a minimum and a maximum.' }
  if (min > max) return { error: 'The minimum is larger than the maximum. Swap the two numbers.' }
  if (Math.abs(min) > MAX_ABS || Math.abs(max) > MAX_ABS) return { error: `Keep both limits between -${formatNumber(MAX_ABS)} and ${formatNumber(MAX_ABS)}.` }
  const d = Math.max(0, Math.min(10, Math.round(Number(decimals) || 0)))
  const n = Math.max(1, Math.min(MAX_COUNT, Math.round(Number(count) || 1)))
  const scale = 10 ** d
  const lo = toGrid(min, scale, 'up')
  const hi = toGrid(max, scale, 'down')
  if (lo > hi) return { error: `There is no number with ${d} decimal place${d === 1 ? '' : 's'} between these limits.` }
  const span = hi - lo + 1
  if (span > MAX_SPAN) return { error: 'This range has too many possible values. Narrow it or use fewer decimal places.' }
  if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi)) return { error: 'Numbers this large cannot have that many decimal places. Use fewer decimals.' }
  if (unique && n > span) {
    return { error: `This range holds only ${formatNumber(span)} different value${span === 1 ? '' : 's'}, so ${formatNumber(n)} numbers cannot all be different.` }
  }
  const grid = unique ? uniqueInts(lo, hi, n, next) : Array.from({ length: n }, () => lo + randomBelow(span, next))
  if (sort === 'asc') grid.sort((a, b) => a - b)
  else if (sort === 'desc') grid.sort((a, b) => b - a)
  return { grid, numbers: grid.map(v => formatGrid(v, d)), decimals: d }
}

const SEPARATORS = { newline: '\n', comma: ', ', space: ' ' }
const many = v => Number(v.count) > 1

export const randomNumberGenerator = {
  input: false,
  options: [
    { key: 'min', label: 'Minimum', type: 'number', default: 1 },
    { key: 'max', label: 'Maximum', type: 'number', default: 100 },
    { key: 'count', label: 'How many numbers', type: 'number', min: 1, max: MAX_COUNT, step: 1, default: 1, help: `Up to ${formatNumber(MAX_COUNT)} at a time.` },
    { key: 'decimals', label: 'Decimal places', type: 'number', min: 0, max: 10, step: 1, default: 0 },
    { key: 'unique', label: 'No repeats (every number different)', type: 'toggle', default: false, show: many },
    {
      key: 'sort', label: 'Order', type: 'select', default: 'none', show: many,
      choices: [{ value: 'none', label: 'As drawn' }, { value: 'asc', label: 'Smallest first' }, { value: 'desc', label: 'Largest first' }],
    },
    {
      key: 'separator', label: 'Separate numbers with', type: 'select', default: 'newline', show: many,
      choices: [{ value: 'newline', label: 'New lines' }, { value: 'comma', label: 'Commas' }, { value: 'space', label: 'Spaces' }],
    },
  ],
  regenerate: 'Generate again',
  output: { label: 'Random numbers', rows: 4, filename: 'random-numbers.txt' },
  monospace: true,
  run(_input, o) {
    const out = drawNumbers(o)
    if (out.error) return { output: '', error: out.error }
    const { numbers, grid, decimals } = out
    const text = numbers.join(SEPARATORS[o.separator] ?? '\n')
    if (numbers.length === 1) return { output: text, stats: [{ label: 'Your number', value: numbers[0] }] }
    const lowest = Math.min(...grid)
    const highest = Math.max(...grid)
    return {
      output: text,
      stats: [
        { label: 'Numbers', value: formatNumber(numbers.length) },
        { label: 'Lowest', value: formatGrid(lowest, decimals) },
        { label: 'Highest', value: formatGrid(highest, decimals) },
      ],
    }
  },
}
