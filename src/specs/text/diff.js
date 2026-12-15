// Comparing two texts with jsdiff (the "diff" package). The Text Diff and
// Markdown Diff pages render what these functions return.
import { diffArrays, diffWordsWithSpace, diffWords, diffChars, createTwoFilesPatch } from 'diff'
import { graphemes } from './spec-utils.js'
import { countWords } from './stats.js'

const TIMEOUT_MS = 2500

export class TooDifferentError extends Error {
  constructor() {
    super('These texts are too different to compare in detail in a reasonable time. Try comparing by line, or compare smaller parts.')
    this.name = 'TooDifferentError'
  }
}

/** Lines of a text; a final line break does not add an empty line. */
export function linesOf(text) {
  if (!text) return []
  const lines = text.split(/\r\n|\r|\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

function normaliser({ ignoreCase = false, ignoreWhitespace = false }) {
  return line => {
    let s = ignoreWhitespace ? line.trim().replace(/\s+/g, ' ') : line
    if (ignoreCase) s = s.toLowerCase()
    return s
  }
}

/** Word-level parts for one changed line, split into what the old and the new line should highlight. */
function inlineParts(oldLine, newLine, options) {
  const parts = (options.ignoreWhitespace ? diffWords : diffWordsWithSpace)(oldLine, newLine, { ignoreCase: options.ignoreCase, timeout: TIMEOUT_MS })
  if (!parts) return null
  const kept = parts.filter(p => p.value)
  return {
    old: kept.filter(p => !p.added).map(p => ({ value: p.value, changed: p.removed })),
    new: kept.filter(p => !p.removed).map(p => ({ value: p.value, changed: p.added })),
  }
}

/**
 * Line-by-line comparison.
 * Returns rows of { type: 'same' | 'removed' | 'added', oldNo, newNo, text, parts? }
 * where parts (on changed lines that have a counterpart) mark the words that changed.
 */
export function compareLines(a, b, options = {}) {
  const oldLines = linesOf(a)
  const newLines = linesOf(b)
  const norm = normaliser(options)
  const changes = diffArrays(oldLines, newLines, { comparator: (x, y) => norm(x) === norm(y), timeout: TIMEOUT_MS })
  if (!changes) throw new TooDifferentError()
  const rows = []
  let oldNo = 1
  let newNo = 1
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i]
    if (!change.added && !change.removed) {
      // jsdiff reports the new side's value for lines it considers equal; take the old side from oldLines.
      change.value.forEach((text, k) => rows.push({ type: 'same', oldNo: oldNo + k, newNo: newNo + k, text, oldText: oldLines[oldNo - 1 + k] }))
      oldNo += change.count
      newNo += change.count
      continue
    }
    const next = changes[i + 1]
    if (change.removed && next?.added) {
      // A changed block: pair old and new lines to show word-level changes.
      const removed = change.value
      const added = next.value
      const pairs = Math.min(removed.length, added.length)
      const inline = []
      for (let k = 0; k < pairs; k++) inline.push(inlineParts(removed[k], added[k], options))
      removed.forEach((text, k) => rows.push({ type: 'removed', oldNo: oldNo + k, newNo: null, text, parts: inline[k]?.old }))
      added.forEach((text, k) => rows.push({ type: 'added', oldNo: null, newNo: newNo + k, text, parts: inline[k]?.new }))
      oldNo += removed.length
      newNo += added.length
      i++
      continue
    }
    for (const text of change.value) {
      if (change.removed) rows.push({ type: 'removed', oldNo: oldNo++, newNo: null, text })
      else rows.push({ type: 'added', oldNo: null, newNo: newNo++, text })
    }
  }
  const same = rows.filter(r => r.type === 'same').length
  const stats = {
    added: rows.filter(r => r.type === 'added').length,
    removed: rows.filter(r => r.type === 'removed').length,
    same,
    oldLines: oldLines.length,
    newLines: newLines.length,
    similarity: oldLines.length + newLines.length ? (2 * same) / (oldLines.length + newLines.length) : 1,
  }
  return { rows, stats }
}

/**
 * Keeps `context` unchanged lines around each change and replaces longer
 * unchanged runs with { type: 'skip', count } rows.
 */
export function collapseRows(rows, context = 3) {
  const keep = rows.map(r => r.type !== 'same')
  rows.forEach((r, i) => {
    if (r.type === 'same') return
    for (let k = Math.max(0, i - context); k <= Math.min(rows.length - 1, i + context); k++) keep[k] = true
  })
  const out = []
  let skipped = 0
  rows.forEach((r, i) => {
    if (keep[i]) {
      if (skipped) out.push({ type: 'skip', count: skipped })
      skipped = 0
      out.push(r)
    } else skipped++
  })
  if (skipped) out.push({ type: 'skip', count: skipped })
  return out
}

/** Word or character comparison: parts of { value, added, removed } covering both texts. */
export function compareInline(a, b, { mode = 'words', ignoreCase = false, ignoreWhitespace = false } = {}) {
  const parts = mode === 'chars'
    ? diffChars(a, b, { ignoreCase, timeout: TIMEOUT_MS })
    : (ignoreWhitespace ? diffWords : diffWordsWithSpace)(a, b, { ignoreCase, timeout: TIMEOUT_MS })
  if (!parts) throw new TooDifferentError()
  const measure = mode === 'chars' ? s => graphemes(s.replace(/\s/g, '')).length : countWords
  const stats = { added: 0, removed: 0, same: 0 }
  for (const p of parts) stats[p.added ? 'added' : p.removed ? 'removed' : 'same'] += measure(p.value)
  const total = stats.same * 2 + stats.added + stats.removed
  stats.similarity = total ? (2 * stats.same) / total : 1
  return { parts, stats }
}

/** A unified diff (.patch) of the two texts. */
export function unifiedPatch(a, b, { oldName = 'original.txt', newName = 'changed.txt', context = 3 } = {}) {
  return createTwoFilesPatch(oldName, newName, a, b, '', '', { context, stripTrailingCr: true })
}

export const percent = ratio => `${Math.round(ratio * 1000) / 10}%`
