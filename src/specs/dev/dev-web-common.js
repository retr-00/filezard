// Small DOM-free helpers shared by the dev-web specs (formatters, parsers, generators).
import { formatBytes } from '../util.js'

/** 1-based line and column of a character offset. Columns count UTF-16 code units, as editors do. */
export function lineColumn(text, offset) {
  const end = Math.max(0, Math.min(offset, text.length))
  let line = 1
  let lineStart = 0
  for (let i = text.indexOf('\n'); i !== -1 && i < end; i = text.indexOf('\n', i + 1)) {
    line++
    lineStart = i + 1
  }
  return { line, column: end - lineStart + 1 }
}

/** "Line 3, column 7: message" for an offset in text. */
export function locate(text, offset, message) {
  const { line, column } = lineColumn(text, offset)
  return `Line ${line}, column ${column}: ${message}`
}

// Characters that are easy to paste by accident and hard to see.
const NAMED_CHARS = {
  0x00a0: 'a no-break space (U+00A0)',
  0x200b: 'a zero-width space (U+200B)',
  0x200c: 'a zero-width non-joiner (U+200C)',
  0x200d: 'a zero-width joiner (U+200D)',
  0x2028: 'a line separator (U+2028)',
  0x2029: 'a paragraph separator (U+2029)',
  0xfeff: 'a byte order mark (U+FEFF)',
  0x201c: 'a curly quote “ (U+201C)',
  0x201d: 'a curly quote ” (U+201D)',
  0x2018: 'a curly quote ‘ (U+2018)',
  0x2019: 'a curly quote ’ (U+2019)',
  0x09: 'a tab',
  0x0a: 'a line break',
  0x0d: 'a carriage return',
}

/** Human description of one character for error messages: "x", a tab, a no-break space (U+00A0)… */
export function describeChar(ch) {
  if (ch === undefined || ch === '') return 'the end of the text'
  const cp = ch.codePointAt(0)
  if (NAMED_CHARS[cp]) return NAMED_CHARS[cp]
  if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) return `control character U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  return `"${String.fromCodePoint(cp)}"`
}

/** UTF-8 size of a string in bytes. */
export function byteLength(text) {
  return new TextEncoder().encode(text).length
}

/** "1.2 KB → 840 B (−30%)" for before/after sizes of a formatter or minifier. */
export function sizeChange(before, after) {
  const a = byteLength(before)
  const b = byteLength(after)
  if (!a) return formatBytes(b)
  const pct = Math.round(((b - a) / a) * 100)
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '±'
  return `${formatBytes(a)} → ${formatBytes(b)} (${sign}${Math.abs(pct)}%)`
}

/** Indent unit from an option value: '2', '4', 'tab'. */
export function indentUnit(value) {
  if (value === 'tab') return '\t'
  const n = Number(value)
  return ' '.repeat(Number.isFinite(n) && n >= 0 && n <= 8 ? n : 2)
}

export const INDENT_CHOICES = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
  { value: 'tab', label: 'Tabs' },
]

/** Message of anything thrown (some libraries throw strings). */
export function errorMessage(e) {
  if (typeof e === 'string') return e.replace(/^Error:\s*/, '')
  return e?.message || String(e)
}
