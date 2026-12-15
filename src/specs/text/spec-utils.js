// Small DOM-free helpers shared by the text specs.
// The option and preset helpers live in ../util.js (shared by every group).
export { optionDefaults, withDefaults, preset, numberOption, specValues, visibleOptions } from '../util.js'

const EOL = /\r\n|\r|\n/

/**
 * Splits text into lines and remembers how to put it back together:
 * the line ending used most (\n, \r\n or \r) and whether the text ended with one.
 */
export function splitLines(text) {
  if (!text) return { lines: [], eol: '\n', trailing: false }
  const crlf = (text.match(/\r\n/g) || []).length
  const lf = (text.match(/(?<!\r)\n/g) || []).length
  const cr = (text.match(/\r(?!\n)/g) || []).length
  const eol = crlf >= lf && crlf >= cr && crlf > 0 ? '\r\n' : cr > lf ? '\r' : '\n'
  const lines = text.split(EOL)
  const trailing = lines.length > 1 && lines[lines.length - 1] === ''
  if (trailing) lines.pop()
  return { lines, eol, trailing }
}

/** Inverse of splitLines. */
export function joinLines(lines, eol = '\n', trailing = false) {
  if (!lines.length) return ''
  return lines.join(eol) + (trailing ? eol : '')
}

/** Applies fn to every line, keeping each original line ending exactly. */
export function mapLines(text, fn) {
  const parts = text.split(/(\r\n|\r|\n)/)
  let index = 0
  for (let i = 0; i < parts.length; i += 2) parts[i] = fn(parts[i], index++)
  return parts.join('')
}

const graphemeSegmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

/** User-perceived characters (an emoji with a skin tone is one). Falls back to code points. */
export function graphemes(text) {
  if (!text) return []
  if (graphemeSegmenter) return Array.from(graphemeSegmenter.segment(text), s => s.segment)
  return Array.from(text)
}

/** Escapes text for use inside a RegExp. */
export function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** "1,234" style formatting that does not depend on the runtime's locale. */
export function formatCount(n) {
  if (!Number.isFinite(n)) return String(n)
  const [whole, fraction] = String(Math.abs(n)).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (n < 0 ? '-' : '') + grouped + (fraction ? `.${fraction}` : '')
}

/** "s" when n is not 1. */
export function plural(n, word, many = `${word}s`) {
  return `${formatCount(n)} ${n === 1 ? word : many}`
}
