// JSON parsing with exact error positions, and lossless printing.
//
// parseJsonAst() is a small recursive-descent parser that keeps every token's
// position, explains mistakes in plain words (single quotes, trailing commas,
// comments, unquoted names…), and notes repeated property names and numbers
// that JavaScript cannot hold exactly. printJson() re-indents from that tree
// using the original text of every number and string, so formatting, minifying
// and sorting never change a value (12345678901234567890 stays as written).
// parseJson() is the fast path for tools that need plain values: JSON.parse
// first, and the detailed parser only to explain a failure.
import { setOwn } from './objects.js'

export class JsonError extends Error {
  constructor(message, offset, text) {
    super(message)
    this.name = 'JsonError'
    this.reason = message
    this.offset = offset
    const { line, column } = locate(text, offset)
    this.line = line
    this.column = column
  }

  /** "Line 3, column 12: …" */
  describe() {
    return `Line ${this.line}, column ${this.column}: ${this.reason}`
  }
}

/** 1-based line and column of an offset (\r\n, \r and \n all end a line). */
export function locate(text, offset) {
  let line = 1
  let lineStart = 0
  const re = /\r\n|\r|\n/g
  let m
  while ((m = re.exec(text)) && m.index < offset) {
    line++
    lineStart = m.index + m[0].length
  }
  return { line, column: offset - lineStart + 1 }
}

/** A fast offset → { line, column } lookup for many positions in the same text. */
export function makeLocator(text) {
  const starts = [0]
  const re = /\r\n|\r|\n/g
  let m
  while ((m = re.exec(text))) starts.push(m.index + m[0].length)
  return offset => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= offset) lo = mid
      else hi = mid - 1
    }
    return { line: lo + 1, column: offset - starts[lo] + 1 }
  }
}

/**
 * A few lines around a position with a caret under it. Very long lines (minified
 * JSON) are cut to a window around the column.
 */
export function codeFrame(text, offset, { context = 2, width = 80 } = {}) {
  const { line, column } = locate(text, offset)
  const lines = text.split(/\r\n|\r|\n/)
  const first = Math.max(1, line - context)
  const last = Math.min(lines.length, line + context)
  const gutter = String(last).length
  const out = []
  for (let n = first; n <= last; n++) {
    let content = (lines[n - 1] ?? '').replace(/\t/g, ' ')
    let caret = column - 1
    if (content.length > width) {
      const start = Math.max(0, Math.min(caret - Math.floor(width / 2), content.length - width))
      const end = start + width
      const prefix = start > 0 ? '…' : ''
      content = prefix + content.slice(start, end) + (end < content.length ? '…' : '')
      caret = caret - start + prefix.length
    }
    out.push(`${n === line ? '>' : ' '} ${String(n).padStart(gutter)} | ${content}`)
    if (n === line) out.push(`  ${' '.repeat(gutter)} | ${' '.repeat(Math.max(0, caret))}^`)
  }
  return out.join('\n')
}

const isDigit = c => c >= 48 && c <= 57
const NAMED = { 0x00a0: 'a no-break space', 0x200b: 'a zero-width space', 0xfeff: 'a byte order mark', 0x2028: 'a line separator', 0x2029: 'a paragraph separator', 0x201c: 'a curly quote “', 0x201d: 'a curly quote ”', 0x2018: 'a curly quote ‘', 0x2019: 'a curly quote ’' }

function describeChar(ch) {
  if (ch === undefined) return 'the end of the text'
  const cp = ch.codePointAt(0)
  if (NAMED[cp]) return `${NAMED[cp]} (U+${cp.toString(16).toUpperCase().padStart(4, '0')})`
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0) || /\s/u.test(ch)) return `an invisible character (U+${cp.toString(16).toUpperCase().padStart(4, '0')})`
  return `“${ch}”`
}

/** Whether a number literal loses digits as a JavaScript number. */
export function isUnsafeNumber(raw) {
  const plain = /^-?\d+$/.test(raw)
  if (plain) return !Number.isSafeInteger(Number(raw))
  const digits = raw.replace(/^-/, '').replace(/[eE].*$/, '').replace('.', '').replace(/^0+/, '')
  return digits.replace(/0+$/, '').length > 17
}

/**
 * Parses JSON into a tree with positions.
 *   object: { type, start, end, members: [{ key, keyStart, keyEnd, value }] }
 *   array:  { type, start, end, items }
 *   string: { type, value, start, end }   number: { type, raw, value, start, end }
 *   boolean / null: { type, value, start, end }
 * Options: comments, trailingCommas (JSONC), maxDepth.
 * Returns { ast, warnings } where warnings are
 *   { type: 'duplicate', key, offset, firstOffset } and { type: 'number', raw, offset }.
 * Throws JsonError with a plain-words message.
 */
export function parseJsonAst(text, { comments = false, trailingCommas = false, maxDepth = 1000 } = {}) {
  const n = text.length
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  const warnings = []
  const open = []
  const fail = (message, at = i) => { throw new JsonError(message, Math.min(at, n), text) }

  const endMessage = () => {
    const top = open[open.length - 1]
    if (!top) return 'The JSON ends too early.'
    const { line } = locate(text, top.at)
    return top.ch === '}'
      ? `The JSON ends too early: the object opened on line ${line} needs a closing }.`
      : `The JSON ends too early: the list opened on line ${line} needs a closing ].`
  }

  const word = () => (text.slice(i).match(/^[A-Za-z_$][\w$]*/) || [''])[0]

  function skip() {
    for (;;) {
      const c = text.charCodeAt(i)
      if (c === 32 || c === 9 || c === 10 || c === 13) { i++; continue }
      if (c === 47) {
        const next = text.charCodeAt(i + 1)
        if (next === 47 || next === 42) {
          if (!comments) fail('Comments are not allowed in JSON. Remove them, or allow comments (JSONC) if your tool reads them.')
          if (next === 47) {
            const end = text.slice(i).search(/\r|\n/)
            i = end === -1 ? n : i + end
          } else {
            const end = text.indexOf('*/', i + 2)
            if (end === -1) fail('This comment is never closed with */.')
            i = end + 2
          }
          continue
        }
      }
      return
    }
  }

  function unexpected(context) {
    if (i >= n) fail(endMessage())
    const ch = text[i]
    if (ch === "'") fail(`${context === 'key' ? 'Property names' : 'Text values'} must use double quotes ("), not single quotes.`)
    if (ch === '“' || ch === '”') fail('This is a curly quote. JSON needs straight double quotes (").')
    const w = word()
    if (w === 'NaN' || w === 'Infinity' || w === 'undefined') fail(`${w} is not allowed in JSON; use null or a number.`)
    if (context === 'key' && w) fail(`Property names must be in double quotes: write "${w}" instead of ${w}.`)
    if (context === 'value' && w) fail(`Unexpected word “${w}”. Text values must be in double quotes, and true, false and null are written in lowercase.`)
    fail(`Unexpected ${describeChar(ch)}${context === 'key' ? ' where a property name in double quotes should be' : ''}.`)
  }

  function string() {
    const start = i
    i++
    let out = ''
    let from = i
    for (;;) {
      if (i >= n) fail('This text value is never closed: a closing " is missing.', start)
      const c = text.charCodeAt(i)
      if (c === 34) { out += text.slice(from, i); i++; break }
      if (c === 92) {
        out += text.slice(from, i)
        const e = text[i + 1]
        switch (e) {
          case '"': out += '"'; break
          case '\\': out += '\\'; break
          case '/': out += '/'; break
          case 'b': out += '\b'; break
          case 'f': out += '\f'; break
          case 'n': out += '\n'; break
          case 'r': out += '\r'; break
          case 't': out += '\t'; break
          case 'u': {
            const hex = text.slice(i + 2, i + 6)
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('\\u must be followed by four hexadecimal digits, like \\u00e9.')
            out += String.fromCharCode(parseInt(hex, 16))
            i += 4
            break
          }
          case undefined: fail('This text value is never closed: a closing " is missing.', start); break
          default: fail(`\\${e} is not a valid escape. Write a backslash itself as \\\\.`)
        }
        i += 2
        from = i
        continue
      }
      if (c < 32) {
        fail(c === 10 || c === 13
          ? 'A text value cannot contain a line break; write it as \\n (or the closing " is missing).'
          : c === 9 ? 'A text value cannot contain a tab; write it as \\t.' : 'A text value contains a control character; write it as a \\u escape.')
      }
      i++
    }
    return { type: 'string', value: out, start, end: i }
  }

  function number() {
    const start = i
    if (text[i] === '-') i++
    const c = text.charCodeAt(i)
    if (c === 48) {
      i++
      if (isDigit(text.charCodeAt(i))) fail('Numbers cannot start with 0 (write 7, not 07). Put codes like ZIP codes in quotes.', start)
      if (text[i] === 'x' || text[i] === 'X') fail('Hexadecimal numbers (0x…) are not allowed in JSON.', start)
    } else if (isDigit(c)) {
      while (isDigit(text.charCodeAt(i))) i++
    } else if (text.startsWith('Infinity', i)) fail('-Infinity is not allowed in JSON; use null or a number.', start)
    else fail('A minus sign must be followed by digits.', start)
    if (text[i] === '.') {
      i++
      if (!isDigit(text.charCodeAt(i))) fail('A decimal point must be followed by digits (write 1.0 or 1, not 1.).')
      while (isDigit(text.charCodeAt(i))) i++
    }
    if (text[i] === 'e' || text[i] === 'E') {
      i++
      if (text[i] === '+' || text[i] === '-') i++
      if (!isDigit(text.charCodeAt(i))) fail('An exponent (e) must be followed by digits.')
      while (isDigit(text.charCodeAt(i))) i++
    }
    const raw = text.slice(start, i)
    if (raw.length > 15 && isUnsafeNumber(raw)) warnings.push({ type: 'number', raw, offset: start })
    return { type: 'number', raw, value: Number(raw), start, end: i }
  }

  function literal(name, type, value) {
    const start = i
    if (!text.startsWith(name, i) || /[\w$]/.test(text[i + name.length] || '')) unexpected('value')
    i += name.length
    return { type, value, start, end: i }
  }

  function value(depth) {
    skip()
    const ch = text[i]
    if (ch === '{') return object(depth + 1)
    if (ch === '[') return array(depth + 1)
    if (ch === '"') return string()
    if (ch === '-' || isDigit(text.charCodeAt(i))) return number()
    if (ch === 't') return literal('true', 'boolean', true)
    if (ch === 'f') return literal('false', 'boolean', false)
    if (ch === 'n') return literal('null', 'null', null)
    if (ch === ']' || ch === '}' || ch === ',') {
      if (i >= n) fail(endMessage())
      fail(ch === ',' ? 'There is an extra comma, or a value is missing before it.' : `A value is missing before ${ch}.`)
    }
    return unexpected('value')
  }

  function object(depth) {
    if (depth > maxDepth) fail(`The JSON is nested more than ${maxDepth.toLocaleString('en-US')} levels deep.`)
    const start = i
    open.push({ ch: '}', at: i })
    i++
    const members = []
    const seen = new Map()
    skip()
    if (text[i] === '}') { i++; open.pop(); return { type: 'object', start, end: i, members } }
    let comma = -1
    for (;;) {
      skip()
      if (text[i] === '}' && comma !== -1) {
        if (!trailingCommas) fail('Remove this comma: JSON does not allow a comma before }.', comma)
        i++
        break
      }
      if (text[i] !== '"') unexpected('key')
      const key = string()
      skip()
      if (text[i] !== ':') {
        if (i >= n) fail(endMessage())
        fail(`A colon (:) is missing after the property name ${text.slice(key.start, key.end)}.`)
      }
      i++
      const member = { key: key.value, keyStart: key.start, keyEnd: key.end, value: value(depth) }
      if (seen.has(key.value)) warnings.push({ type: 'duplicate', key: key.value, offset: key.start, firstOffset: seen.get(key.value) })
      else seen.set(key.value, key.start)
      members.push(member)
      skip()
      if (text[i] === ',') { comma = i; i++; continue }
      if (text[i] === '}') { i++; break }
      if (i >= n) fail(endMessage())
      if (text[i] === '"') fail('A comma is missing between two properties.')
      fail(`Expected a comma or } after the value of ${text.slice(key.start, key.end)}, but found ${describeChar(text[i])}.`)
    }
    open.pop()
    return { type: 'object', start, end: i, members }
  }

  function array(depth) {
    if (depth > maxDepth) fail(`The JSON is nested more than ${maxDepth.toLocaleString('en-US')} levels deep.`)
    const start = i
    open.push({ ch: ']', at: i })
    i++
    const items = []
    skip()
    if (text[i] === ']') { i++; open.pop(); return { type: 'array', start, end: i, items } }
    let comma = -1
    for (;;) {
      skip()
      if (text[i] === ']' && comma !== -1) {
        if (!trailingCommas) fail('Remove this comma: JSON does not allow a comma before ].', comma)
        i++
        break
      }
      items.push(value(depth))
      skip()
      if (text[i] === ',') { comma = i; i++; continue }
      if (text[i] === ']') { i++; break }
      if (i >= n) fail(endMessage())
      if (text[i] === '}') fail('This } does not match: the list needs a closing ] first.')
      fail(`Expected a comma or ] after a list item, but found ${describeChar(text[i])}. Is a comma missing?`)
    }
    open.pop()
    return { type: 'array', start, end: i, items }
  }

  skip()
  if (i >= n) fail('The input is empty.', 0)
  const ast = value(0)
  skip()
  if (i < n) {
    if (/[{["]/.test(text[i]) || (text[i] === ',' && /^,\s*[{["\d-]/.test(text.slice(i, i + 64)))) fail('There is more after the end of the JSON. Several values must go inside one list [ … ], or be written as JSON Lines (one per line).')
    fail(`Unexpected ${describeChar(text[i])} after the end of the JSON.`)
  }
  return { ast, warnings }
}

/** Plain JavaScript value for a tree (repeated names: the last one wins, as in JSON.parse). */
export function astToValue(node) {
  switch (node.type) {
    case 'object': {
      const out = {}
      for (const m of node.members) setOwn(out, m.key, astToValue(m.value))
      return out
    }
    case 'array': return node.items.map(astToValue)
    default: return node.value
  }
}

const naturalCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/** Key comparers: alpha (A–Z, case-insensitive, 2 before 10) or code (exact character order). */
export function keyComparer(method = 'alpha', descending = false) {
  const base = method === 'code'
    ? (a, b) => (a < b ? -1 : a > b ? 1 : 0)
    : (a, b) => naturalCollator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0)
  return descending ? (a, b) => base(b, a) : base
}

/**
 * Prints a tree from parseJsonAst using the original text of every string and number.
 *   indent      '' for minified output, otherwise the indent unit ('  ', '\t')
 *   sortKeys    a key comparer (see keyComparer) or null
 *   sortDepth   how many levels of objects to sort (Infinity = all)
 *   sortArrays  sort lists whose items are all numbers or all strings
 */
export function printJson(ast, text, { indent = '  ', sortKeys = null, sortDepth = Infinity, sortArrays = false } = {}) {
  const raw = node => text.slice(node.start, node.end)
  const sep = indent ? ': ' : ':'
  const print = (node, level) => {
    switch (node.type) {
      case 'object': {
        if (!node.members.length) return '{}'
        let members = node.members
        if (sortKeys && level < sortDepth) members = [...members].sort((a, b) => sortKeys(a.key, b.key))
        const parts = members.map(m => text.slice(m.keyStart, m.keyEnd) + sep + print(m.value, level + 1))
        if (!indent) return `{${parts.join(',')}}`
        const pad = indent.repeat(level + 1)
        return `{\n${pad}${parts.join(`,\n${pad}`)}\n${indent.repeat(level)}}`
      }
      case 'array': {
        if (!node.items.length) return '[]'
        let items = node.items
        if (sortArrays && items.every(n => n.type === 'number')) items = [...items].sort((a, b) => a.value - b.value)
        else if (sortArrays && items.every(n => n.type === 'string')) items = [...items].sort((a, b) => (sortKeys || keyComparer())(a.value, b.value))
        const parts = items.map(item => print(item, level + 1))
        if (!indent) return `[${parts.join(',')}]`
        const pad = indent.repeat(level + 1)
        return `[\n${pad}${parts.join(`,\n${pad}`)}\n${indent.repeat(level)}]`
      }
      case 'number': return node.raw
      case 'string': return raw(node)
      case 'boolean': return node.value ? 'true' : 'false'
      default: return 'null'
    }
  }
  return print(ast, 0)
}

export const INDENT_CHOICES = [
  { value: '2', label: '2 spaces' },
  { value: '4', label: '4 spaces' },
  { value: 'tab', label: 'Tabs' },
  { value: 'none', label: 'None (one line)' },
]
export const indentUnit = choice => ({ 2: '  ', 4: '    ', tab: '\t', none: '' })[choice] ?? '  '

/** Counts number literals that JavaScript cannot hold exactly (only scans when long digit runs exist). */
export function countUnsafeNumbers(text) {
  if (!/\d{16,}|\d\.\d{17,}/.test(text)) return { count: 0, example: '' }
  try {
    const numbers = parseJsonAst(text).warnings.filter(w => w.type === 'number')
    return { count: numbers.length, example: numbers[0]?.raw || '' }
  } catch {
    return { count: 0, example: '' }
  }
}

export function unsafeNote({ count, example }) {
  if (!count) return ''
  return `${count === 1 ? '1 number has' : `${count} numbers have`} more digits than JavaScript can hold exactly (for example ${example.length > 30 ? `${example.slice(0, 29)}…` : example}), so ${count === 1 ? 'it' : 'they'} may be rounded in the result. Put such numbers in quotes to keep every digit.`
}

/**
 * Parses JSON for tools that need plain values.
 * Returns { value, unsafe } or { error, line, column, offset } with a plain-words error.
 * lines: also accept JSON Lines (one value per line) and return them as a list.
 */
export function parseJson(text, { lines = false, comments = false } = {}) {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  if (!source.trim()) return { error: 'The input is empty.' }
  if (!comments) {
    try {
      return { value: JSON.parse(source), unsafe: countUnsafeNumbers(source) }
    } catch {
      // Fall through to the detailed parser for a precise message.
    }
  }
  try {
    const { ast, warnings } = parseJsonAst(source, { comments, trailingCommas: comments })
    const numbers = warnings.filter(w => w.type === 'number')
    return { value: astToValue(ast), unsafe: { count: numbers.length, example: numbers[0]?.raw || '' } }
  } catch (e) {
    if (!(e instanceof JsonError)) throw e
    if (lines && /more after the end of the JSON/.test(e.reason)) {
      const fromLines = parseJsonLines(source)
      if (fromLines) return fromLines
    }
    return { error: e.describe(), line: e.line, column: e.column, offset: e.offset }
  }
}

/** JSON Lines: every non-empty line is one JSON value. Returns null when the text is not JSON Lines. */
export function parseJsonLines(text) {
  const rows = []
  const lines = text.split(/\r\n|\r|\n/)
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k].trim()
    if (!line) continue
    try {
      rows.push(JSON.parse(line))
    } catch {
      try {
        parseJsonAst(line)
      } catch (e) {
        if (e instanceof JsonError) return { error: `Line ${k + 1}, column ${e.column}: ${e.reason}`, line: k + 1, column: e.column }
      }
      return null
    }
  }
  return rows.length > 1 ? { value: rows, unsafe: countUnsafeNumbers(text), jsonLines: true } : null
}

/** Runs fn and turns "too deeply nested" stack overflows into a plain error result. */
export function guardDepth(fn) {
  try {
    return fn()
  } catch (e) {
    if (e instanceof RangeError) return { error: 'The JSON is nested too deeply to process here.' }
    throw e
  }
}

/** Type name of a JSON value in plain words. */
export function jsonType(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'list'
  if (typeof value === 'object') return 'object'
  if (typeof value === 'string') return 'text'
  return typeof value
}
