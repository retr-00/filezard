// Line tools: sort, remove duplicates, reverse, remove empty lines, shuffle
// and line numbers. Every tool keeps the input's line endings (LF or CRLF)
// and its final line break.
import { splitLines, joinLines, numberOption, graphemes, formatCount } from './spec-utils.js'

const LIST_SAMPLE = 'banana\nApple\ncherry\napple\n\nbanana\nItem 10\nItem 2\n  date\nElderberry'

// ── Sort ──────────────────────────────────────────────────────────────────

const firstNumber = line => {
  const match = line.match(/-?\d+(?:[.,]\d+)?/)
  return match ? Number(match[0].replace(',', '.')) : NaN
}

/** Sorts lines. by: alpha | natural | length | numeric. Stable, so equal lines keep their order. */
export function sortLines(lines, { by = 'alpha', descending = false, caseSensitive = false, trim = false } = {}) {
  const key = trim ? line => line.trim() : line => line
  const collator = new Intl.Collator(undefined, {
    numeric: by === 'natural',
    sensitivity: caseSensitive ? 'variant' : 'accent',
    caseFirst: caseSensitive ? 'upper' : 'false',
  })
  let compare
  if (by === 'length') compare = (a, b) => graphemes(key(a)).length - graphemes(key(b)).length || collator.compare(key(a), key(b))
  else if (by === 'numeric') {
    compare = (a, b) => {
      const x = firstNumber(a)
      const y = firstNumber(b)
      // Lines without a number go last.
      if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) - Number.isNaN(y) || collator.compare(key(a), key(b))
      return x - y || collator.compare(key(a), key(b))
    }
  } else compare = (a, b) => collator.compare(key(a), key(b))
  const sorted = [...lines].sort(compare)
  return descending ? sorted.reverse() : sorted
}

export const sortLinesSpec = {
  input: { label: 'Lines to sort', placeholder: 'One item per line…', sample: LIST_SAMPLE },
  options: [
    {
      key: 'by', label: 'Sort by', type: 'select', default: 'alpha', choices: [
        { value: 'alpha', label: 'Alphabetical (A–Z)' },
        { value: 'natural', label: 'Natural (Item 2 before Item 10)' },
        { value: 'numeric', label: 'First number in the line' },
        { value: 'length', label: 'Line length' },
      ],
    },
    { key: 'descending', label: 'Reverse order (Z–A, longest first)', type: 'toggle', default: false },
    { key: 'caseSensitive', label: 'Case-sensitive (capitals first)', type: 'toggle', default: false },
    { key: 'trim', label: 'Ignore spaces at the start of lines', type: 'toggle', default: true },
    { key: 'dropEmpty', label: 'Remove empty lines', type: 'toggle', default: true },
    { key: 'dedupe', label: 'Remove duplicate lines', type: 'toggle', default: false },
  ],
  output: { label: 'Sorted lines', filename: 'sorted.txt' },
  run(input, options) {
    const { lines, eol, trailing } = splitLines(input)
    let kept = options.dropEmpty ? lines.filter(line => line.trim() !== '') : lines
    if (options.dedupe) kept = dedupeLines(kept, { caseSensitive: options.caseSensitive, trim: options.trim }).lines
    const sorted = sortLines(kept, options)
    return {
      output: joinLines(sorted, eol, trailing),
      stats: [{ label: 'Lines sorted', value: formatCount(sorted.length) }, { label: 'Lines removed', value: formatCount(lines.length - sorted.length) }],
    }
  },
}

// ── Duplicates ────────────────────────────────────────────────────────────

/**
 * mode: first   keep the first copy of each line
 *       last    keep the last copy
 *       repeats only lines that appear more than once (one copy each)
 *       single  only lines that appear exactly once
 * Empty lines are left alone unless includeBlank is true.
 */
export function dedupeLines(lines, { mode = 'first', caseSensitive = true, trim = true, includeBlank = false } = {}) {
  const keyOf = line => {
    const k = trim ? line.trim() : line
    return caseSensitive ? k : k.toLocaleLowerCase()
  }
  const isBlank = line => line.trim() === ''
  const counts = new Map()
  for (const line of lines) if (includeBlank || !isBlank(line)) counts.set(keyOf(line), (counts.get(keyOf(line)) || 0) + 1)
  const out = []
  const seen = new Set()
  if (mode === 'last') {
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]
      if (!includeBlank && isBlank(line)) { out.push(line); continue }
      const k = keyOf(line)
      if (!seen.has(k)) { seen.add(k); out.push(line) }
    }
    out.reverse()
  } else {
    for (const line of lines) {
      if (!includeBlank && isBlank(line)) { if (mode === 'first') out.push(line); continue }
      const k = keyOf(line)
      const count = counts.get(k)
      if (mode === 'repeats' && count < 2) continue
      if (mode === 'single' && count !== 1) continue
      if (!seen.has(k)) { seen.add(k); out.push(line) }
    }
  }
  const duplicates = [...counts.values()].reduce((sum, n) => sum + n - 1, 0)
  return { lines: out, duplicates, repeated: [...counts.values()].filter(n => n > 1).length }
}

export const removeDuplicateLines = {
  input: { label: 'Lines', placeholder: 'One item per line…', sample: 'apple\nbanana\nApple\napple\n\ncherry\nbanana\n  cherry' },
  options: [
    {
      key: 'mode', label: 'Keep', type: 'select', default: 'first', choices: [
        { value: 'first', label: 'First copy of each line' },
        { value: 'last', label: 'Last copy of each line' },
        { value: 'repeats', label: 'Only lines that repeat' },
        { value: 'single', label: 'Only lines that appear once' },
      ],
    },
    { key: 'caseSensitive', label: 'Case-sensitive (Apple ≠ apple)', type: 'toggle', default: true },
    { key: 'trim', label: 'Ignore spaces at the start and end of lines', type: 'toggle', default: true },
    { key: 'includeBlank', label: 'Remove repeated empty lines too', type: 'toggle', default: false },
  ],
  output: { label: 'Result', filename: 'unique-lines.txt' },
  run(input, options) {
    const { lines, eol, trailing } = splitLines(input)
    const result = dedupeLines(lines, options)
    return {
      output: joinLines(result.lines, eol, trailing && result.lines.length > 0),
      stats: [
        { label: 'Lines before', value: formatCount(lines.length) },
        { label: 'Lines after', value: formatCount(result.lines.length) },
        { label: 'Duplicate copies', value: formatCount(result.duplicates) },
        { label: 'Lines that repeat', value: formatCount(result.repeated) },
      ],
    }
  },
}

// ── Reverse ───────────────────────────────────────────────────────────────

export function reverseText(text, mode = 'lines') {
  const { lines, eol, trailing } = splitLines(text)
  if (mode === 'lines') return joinLines([...lines].reverse(), eol, trailing)
  if (mode === 'words') return joinLines(lines.map(line => line.split(/(\s+)/).reverse().join('')), eol, trailing)
  return joinLines(lines.map(line => graphemes(line).reverse().join('')), eol, trailing)
}

export const reverseLines = {
  input: { label: 'Text', placeholder: 'Paste lines to reverse…', sample: 'first line\nsecond line\nthird line 👋🏽' },
  options: [
    {
      key: 'mode', label: 'Reverse', type: 'select', default: 'lines', choices: [
        { value: 'lines', label: 'Order of lines (last line first)' },
        { value: 'words', label: 'Order of words in each line' },
        { value: 'chars', label: 'Letters in each line (mirror text)' },
      ],
    },
  ],
  output: { label: 'Reversed text', filename: 'reversed.txt' },
  run(input, options) {
    return reverseText(input, options.mode)
  },
}

// ── Empty lines ───────────────────────────────────────────────────────────

export function removeEmpty(lines, { whitespace = true, keepOne = false } = {}) {
  const blank = line => (whitespace ? line.trim() === '' : line === '')
  const out = []
  for (const line of lines) {
    if (!blank(line)) out.push(line)
    else if (keepOne && out.length && !blank(out[out.length - 1])) out.push(whitespace ? '' : line)
  }
  while (keepOne && out.length && blank(out[out.length - 1])) out.pop()
  return out
}

export const removeEmptyLines = {
  input: { label: 'Text', sample: 'First paragraph line\n\n\n   \nSecond paragraph\n\nThird\n\n' },
  options: [
    { key: 'whitespace', label: 'Treat lines with only spaces or tabs as empty', type: 'toggle', default: true },
    { key: 'keepOne', label: 'Keep one empty line between blocks', type: 'toggle', default: false, help: 'Squeezes runs of empty lines into one instead of removing them all.' },
  ],
  output: { label: 'Result', filename: 'no-empty-lines.txt' },
  run(input, options) {
    const { lines, eol, trailing } = splitLines(input)
    const out = removeEmpty(lines, options)
    return { output: joinLines(out, eol, trailing && out.length > 0), stats: [{ label: 'Lines removed', value: formatCount(lines.length - out.length) }] }
  },
}

// ── Shuffle ───────────────────────────────────────────────────────────────

/** Unbiased integer in [0, n) from crypto.getRandomValues, rejecting values that would skew the result. */
export function randomInt(n, getRandomValues = buffer => globalThis.crypto.getRandomValues(buffer)) {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new RangeError('n must be an integer between 1 and 2^32')
  const limit = 2 ** 32 - (2 ** 32 % n)
  const buffer = new Uint32Array(1)
  for (;;) {
    getRandomValues(buffer)
    if (buffer[0] < limit) return buffer[0] % n
  }
}

/** Fisher–Yates shuffle into a new array. */
export function shuffle(items, random = randomInt) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = random(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export const shuffleLines = {
  input: { label: 'Lines to shuffle', placeholder: 'One item per line…', sample: 'Alice\nBob\nCharlie\nDiana\nEthan\nFatima\nGeorge' },
  options: [{ key: 'dropEmpty', label: 'Remove empty lines', type: 'toggle', default: true }],
  live: false,
  actionLabel: 'Shuffle lines',
  output: { label: 'Shuffled lines', filename: 'shuffled.txt' },
  run(input, options) {
    if (!input.trim()) return { output: '', note: 'Add some lines first, then shuffle.' }
    const { lines, eol, trailing } = splitLines(input)
    const kept = options.dropEmpty ? lines.filter(line => line.trim() !== '') : lines
    return { output: joinLines(shuffle(kept), eol, trailing), stats: [{ label: 'Lines shuffled', value: formatCount(kept.length) }] }
  },
}

// ── Line numbers ──────────────────────────────────────────────────────────

const SEPARATORS = { dot: '. ', paren: ') ', colon: ': ', pipe: ' | ', tab: '\t', space: ' ' }

export function addLineNumbers(lines, { start = 1, step = 1, separator = 'dot', pad = 'none', skipEmpty = false } = {}) {
  const sep = SEPARATORS[separator] ?? separator
  const numbered = lines.filter(line => !skipEmpty || line.trim() !== '').length
  const widest = String(start + Math.max(0, numbered - 1) * step).length
  let n = start
  return lines.map(line => {
    if (skipEmpty && line.trim() === '') return line
    let label = String(n)
    if (pad === 'zeros') label = (n < 0 ? '-' : '') + String(Math.abs(n)).padStart(widest - (n < 0 ? 1 : 0), '0')
    else if (pad === 'spaces') label = label.padStart(widest, ' ')
    n += step
    return label + sep + line
  })
}

/**
 * Removes a leading number and the separator after it ("12. ", "3) ", "  7: ", "4 | ", "10<tab>", "5 - ").
 * A number followed only by a space is left alone, so "2024 was a good year" keeps its year.
 */
export function removeLineNumbers(lines) {
  return lines.map(line => line.replace(/^\s*\d+(?:\s*[.):|](?:[ \t]|$)|\t|\s+-\s)/, ''))
}

export const lineNumbers = {
  input: { label: 'Text', sample: 'Preheat the oven\nMix the flour and sugar\n\nAdd the eggs\nBake for 25 minutes' },
  options: [
    {
      key: 'mode', label: 'Action', type: 'select', default: 'add',
      choices: [{ value: 'add', label: 'Add line numbers' }, { value: 'remove', label: 'Remove line numbers' }],
      help: 'Removing strips a number followed by . ) : | - or a tab at the start of each line.',
    },
    { key: 'start', label: 'Start at', type: 'number', default: 1, step: 1, show: v => v.mode === 'add' },
    { key: 'step', label: 'Count by', type: 'number', default: 1, min: 1, step: 1, show: v => v.mode === 'add' },
    {
      key: 'separator', label: 'After the number', type: 'select', default: 'dot', show: v => v.mode === 'add', choices: [
        { value: 'dot', label: '1. Full stop' }, { value: 'paren', label: '1) Bracket' }, { value: 'colon', label: '1: Colon' },
        { value: 'pipe', label: '1 | Bar' }, { value: 'tab', label: 'Tab' }, { value: 'space', label: 'Space' },
      ],
    },
    { key: 'pad', label: 'Line up numbers', type: 'select', default: 'none', show: v => v.mode === 'add', choices: [{ value: 'none', label: 'No padding' }, { value: 'spaces', label: 'Pad with spaces' }, { value: 'zeros', label: 'Pad with zeros (01, 02)' }] },
    { key: 'skipEmpty', label: 'Skip empty lines', type: 'toggle', default: false, show: v => v.mode === 'add' },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'numbered.txt' },
  run(input, options) {
    const { lines, eol, trailing } = splitLines(input)
    if (options.mode === 'remove') return joinLines(removeLineNumbers(lines), eol, trailing)
    const start = Math.trunc(numberOption(options.start, 1))
    const step = Math.trunc(numberOption(options.step, 1, 1))
    const out = addLineNumbers(lines, { ...options, start, step })
    return { output: joinLines(out, eol, trailing), stats: [{ label: 'Lines numbered', value: formatCount(options.skipEmpty ? lines.filter(l => l.trim()).length : lines.length) }] }
  },
}
