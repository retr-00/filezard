// JSON formatter and validator.
// A small parser of our own (instead of JSON.parse + JSON.stringify) so that
//   - errors point at a line and column with a plain explanation, the same in every browser;
//   - numbers are printed exactly as written (12345678901234567890 is not rounded, 1.50 stays 1.50);
//   - strings keep their escapes, keys keep their order, and duplicate keys are reported.
// Nesting is capped (MAX_DEPTH) so pathological input gives an error, not a stack overflow.
import { formatCount, plural } from '../text/spec-utils.js'
import { locate, lineColumn, describeChar, sizeChange, indentUnit, INDENT_CHOICES } from './dev-web-common.js'

export const MAX_DEPTH = 1000

export class JsonSyntaxError extends Error {
  constructor(message, offset) {
    super(message)
    this.name = 'JsonSyntaxError'
    this.offset = offset
  }
}

const STRING = /"(?:[^"\\\u0000-\u001F]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const WORD = /[A-Za-z_$][\w$]*/y

/**
 * Parses JSON text into a tree that keeps the source spelling of strings and numbers:
 *   { type: 'object', members: [{ rawKey, key, value }] } | { type: 'array', items }
 *   { type: 'string' | 'number' | 'literal', raw }
 * Options: allowComments (JSONC: // and /* *\/ comments and trailing commas).
 * Returns { tree, stats: { objects, arrays, keys, depth, comments }, duplicates: [{ key, offset }] }.
 * Throws JsonSyntaxError with an offset.
 */
export function parseJson(text, { allowComments = false, maxDepth = MAX_DEPTH } = {}) {
  const n = text.length
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  const stats = { objects: 0, arrays: 0, keys: 0, depth: 0, comments: 0 }
  const duplicates = []

  const fail = (message, at = i) => { throw new JsonSyntaxError(message, at) }

  function skip() {
    for (;;) {
      const c = text.charCodeAt(i)
      if (c === 32 || c === 9 || c === 10 || c === 13) { i++; continue }
      if (allowComments && c === 47 /* / */) {
        const next = text[i + 1]
        if (next === '/') {
          stats.comments++
          const end = text.indexOf('\n', i + 2)
          i = end === -1 ? n : end + 1
          continue
        }
        if (next === '*') {
          stats.comments++
          const end = text.indexOf('*/', i + 2)
          if (end === -1) fail('This /* comment is never closed with */.')
          i = end + 2
          continue
        }
      }
      return
    }
  }

  function string() {
    STRING.lastIndex = i
    const m = STRING.exec(text)
    if (m) {
      i += m[0].length
      return m[0]
    }
    // Find exactly what is wrong.
    for (let j = i + 1; j < n; j++) {
      const c = text[j]
      if (c === '"') break
      if (c === '\\') {
        const e = text[j + 1]
        if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(j + 2, j + 6))) fail('A \\u escape needs exactly four hexadecimal digits, like \\u00e9.', j)
          j += 5
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) j++
        else fail(`"\\${e ?? ''}" is not a valid escape in JSON. Use \\" \\\\ \\/ \\b \\f \\n \\r \\t or \\uXXXX.`, j)
      } else if (c.charCodeAt(0) < 0x20) {
        fail(c === '\n' || c === '\r'
          ? 'A string is not closed before the end of the line (or contains a line break: write it as \\n).'
          : `Strings cannot contain ${describeChar(c)}; write it as an escape such as \\t.`, j)
      }
    }
    fail('A string is never closed: a double quote " is missing.', i)
  }

  function number() {
    NUMBER.lastIndex = i
    const m = NUMBER.exec(text)
    const at = i
    if (!m) {
      if (text[i] === '-') fail(text.startsWith('-Infinity', i) ? '-Infinity is not allowed in JSON.' : 'A minus sign must be followed by digits.', at)
      fail('Invalid number.', at)
    }
    i += m[0].length
    const next = text[i]
    if (next !== undefined && /[0-9.eE+\-a-zA-Z_]/.test(next)) {
      if (/^-?0\d/.test(text.slice(at, at + 3))) fail('Numbers cannot start with a zero unless they are 0 or a decimal like 0.5.', at)
      if (next === '.') fail('A decimal point must be followed by digits (write 1.0, not 1.).', at)
      if (next === 'e' || next === 'E') fail('An exponent must be followed by digits, like 1e5.', at)
      fail(`Invalid number "${text.slice(at, i + 1)}".`, at)
    }
    return m[0]
  }

  function word() {
    WORD.lastIndex = i
    const m = WORD.exec(text)
    const at = i
    if (!m) return null
    const w = m[0]
    if (w === 'true' || w === 'false' || w === 'null') { i += w.length; return w }
    if (w === 'True' || w === 'False' || w === 'None' || w === 'TRUE' || w === 'FALSE' || w === 'NULL' || w === 'Null') {
      fail(`"${w}" is not valid JSON: write true, false and null in lowercase.`, at)
    }
    if (w === 'undefined' || w === 'NaN' || w === 'Infinity') fail(`${w} is not allowed in JSON. Use null or a number instead.`, at)
    fail(`Unexpected text "${w.length > 20 ? `${w.slice(0, 20)}…` : w}". Text values must be in double quotes.`, at)
  }

  function value(depth) {
    skip()
    if (i >= n) fail('The JSON ends too early: a value is missing.')
    const c = text[i]
    if (c === '{') return object(depth + 1)
    if (c === '[') return array(depth + 1)
    if (c === '"') return { type: 'string', raw: string() }
    if (c === '-' || (c >= '0' && c <= '9')) return { type: 'number', raw: number() }
    const w = word()
    if (w) return { type: 'literal', raw: w }
    if (c === "'") fail('Strings must use double quotes ("like this"), not single quotes.')
    if (c === '.' || c === '+') fail('Numbers must start with a digit or a minus sign (write 0.5, not .5 or +5).')
    if (c === '/') fail('Comments are not allowed in JSON. Turn on "Allow comments" to accept JSONC.')
    if (c === '}' || c === ']') fail(`Unexpected "${c}": a value is missing here (or there is an extra comma before it).`)
    if (c === ',') fail('Unexpected comma: a value is missing here.')
    fail(`Unexpected ${describeChar(c)}.`)
  }

  function object(depth) {
    if (depth > maxDepth) fail(`Nesting deeper than ${formatCount(maxDepth)} levels is not supported.`)
    stats.objects++
    if (depth > stats.depth) stats.depth = depth
    const open = i
    i++
    const members = []
    const seen = new Set()
    skip()
    if (text[i] === '}') { i++; return { type: 'object', members } }
    for (;;) {
      skip()
      if (i >= n) fail('The JSON ends inside an object: a closing } is missing.', open)
      const c = text[i]
      if (c !== '"') {
        if (c === "'") fail('Property names must use double quotes, not single quotes.')
        if (c === '}' || c === ',') fail('Expected a property name in double quotes.')
        WORD.lastIndex = i
        const bare = WORD.exec(text)
        if (bare) fail(`Property names must be in double quotes: write "${bare[0]}".`)
        fail(`Expected a property name in double quotes, found ${describeChar(c)}.`)
      }
      const keyAt = i
      const rawKey = string()
      const key = JSON.parse(rawKey)
      if (seen.has(key)) duplicates.push({ key, offset: keyAt })
      else seen.add(key)
      skip()
      if (text[i] !== ':') fail(i >= n ? 'The JSON ends after a property name: ":" and a value are missing.' : `Expected ":" after the property name ${rawKey}.`)
      i++
      members.push({ rawKey, key, value: value(depth) })
      stats.keys++
      skip()
      const after = text[i]
      if (after === '}') { i++; return { type: 'object', members } }
      if (after === ',') {
        const comma = i
        i++
        skip()
        if (text[i] === '}') {
          if (!allowComments) fail('Remove this comma: JSON does not allow a comma before }.', comma)
          i++
          return { type: 'object', members }
        }
        continue
      }
      if (i >= n) fail('The JSON ends inside an object: a closing } is missing.', open)
      if (after === '"') fail('A comma is missing between two properties.')
      fail(`Expected "," or "}" after a property value, found ${describeChar(after)}.`)
    }
  }

  function array(depth) {
    if (depth > maxDepth) fail(`Nesting deeper than ${formatCount(maxDepth)} levels is not supported.`)
    stats.arrays++
    if (depth > stats.depth) stats.depth = depth
    const open = i
    i++
    const items = []
    skip()
    if (text[i] === ']') { i++; return { type: 'array', items } }
    for (;;) {
      skip()
      if (i >= n) fail('The JSON ends inside an array: a closing ] is missing.', open)
      items.push(value(depth))
      skip()
      const after = text[i]
      if (after === ']') { i++; return { type: 'array', items } }
      if (after === ',') {
        const comma = i
        i++
        skip()
        if (text[i] === ']') {
          if (!allowComments) fail('Remove this comma: JSON does not allow a comma before ].', comma)
          i++
          return { type: 'array', items }
        }
        continue
      }
      if (i >= n) fail('The JSON ends inside an array: a closing ] is missing.', open)
      fail(`Expected "," or "]" after an array item, found ${describeChar(after)}.`)
    }
  }

  skip()
  if (i >= n) fail('There is no JSON here: the input is empty or only whitespace.', 0)
  const tree = value(0)
  skip()
  if (i < n) {
    fail(text[i] === ',' || text[i] === '{' || text[i] === '['
      ? 'Unexpected text after the end of the JSON: only one top-level value is allowed (wrap several in [ ]).'
      : `Unexpected ${describeChar(text[i])} after the end of the JSON.`)
  }
  return { tree, stats, duplicates }
}

const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/**
 * Prints a tree from parseJson. indent '' minifies.
 * sortKeys sorts object keys by code unit (stable, so duplicate keys keep their order).
 */
export function printJson(tree, { indent = '  ', sortKeys = false } = {}) {
  const out = []
  const newline = indent ? '\n' : ''
  const colon = indent ? ': ' : ':'
  const pads = ['']
  const pad = level => {
    while (pads.length <= level) pads.push(pads[pads.length - 1] + indent)
    return pads[level]
  }
  function write(node, level) {
    if (node.type === 'object') {
      if (!node.members.length) { out.push('{}'); return }
      const members = sortKeys ? [...node.members].sort(byKey) : node.members
      out.push('{')
      for (let k = 0; k < members.length; k++) {
        if (k) out.push(',')
        out.push(newline, pad(level + 1), members[k].rawKey, colon)
        write(members[k].value, level + 1)
      }
      out.push(newline, pad(level), '}')
    } else if (node.type === 'array') {
      if (!node.items.length) { out.push('[]'); return }
      out.push('[')
      for (let k = 0; k < node.items.length; k++) {
        if (k) out.push(',')
        out.push(newline, pad(level + 1))
        write(node.items[k], level + 1)
      }
      out.push(newline, pad(level), ']')
    } else {
      out.push(node.raw)
    }
  }
  write(tree, 0)
  return out.join('')
}

/** Formats or minifies JSON text. Throws JsonSyntaxError. */
export function formatJson(text, { indent = '  ', sortKeys = false, allowComments = false } = {}) {
  const parsed = parseJson(text, { allowComments })
  return { ...parsed, output: printJson(parsed.tree, { indent, sortKeys }) }
}

const SAMPLE = '{"name":"Filezard","version":"2.0.0","private":true,"tags":["pdf","image","text"],"limits":{"maxFiles":50,"maxSizeMb":2048,"ratio":1.50},"bigId":12345678901234567890,"owner":null,"nested":{"empty":{},"list":[]}}'

export const jsonFormatter = {
  input: { label: 'JSON', placeholder: 'Paste JSON here…', sample: SAMPLE, accept: '.json,.jsonc,.geojson,.map,.txt,application/json,text/plain' },
  options: [
    { key: 'mode', label: 'Output', type: 'select', default: 'pretty', choices: [{ value: 'pretty', label: 'Beautify (indented)' }, { value: 'minify', label: 'Minify (one line)' }] },
    { key: 'indent', label: 'Indent', type: 'select', default: '2', choices: INDENT_CHOICES, show: v => v.mode === 'pretty' },
    { key: 'sortKeys', label: 'Sort keys alphabetically', type: 'toggle', default: false },
    { key: 'allowComments', label: 'Allow comments and trailing commas (JSONC)', type: 'toggle', default: false, help: 'For files such as tsconfig.json. Comments are removed from the result.' },
  ],
  output: { label: 'Formatted JSON', filename: 'formatted.json', type: 'application/json' },
  monospace: true,
  run(input, options) {
    let result
    try {
      result = formatJson(input, {
        indent: options.mode === 'minify' ? '' : indentUnit(options.indent),
        sortKeys: options.sortKeys,
        allowComments: options.allowComments,
      })
    } catch (e) {
      if (e instanceof JsonSyntaxError) return { error: locate(input, e.offset, e.message) }
      return { error: `This JSON could not be read: ${e?.message || e}` }
    }
    const { stats, duplicates, output } = result
    const notes = []
    if (duplicates.length) {
      const shown = duplicates.slice(0, 3).map(d => {
        const { line, column } = lineColumn(input, d.offset)
        return `"${d.key}" (line ${line}, column ${column})`
      })
      notes.push(`Valid JSON, but ${duplicates.length === 1 ? 'a key is' : `${formatCount(duplicates.length)} keys are`} repeated in the same object: ${shown.join(', ')}${duplicates.length > 3 ? ', …' : ''}. Most programs keep only the last value.`)
    }
    if (stats.comments) notes.push(`${plural(stats.comments, 'comment')} removed.`)
    return {
      output,
      stats: [
        { label: 'Valid', value: 'Yes' },
        { label: 'Objects', value: formatCount(stats.objects) },
        { label: 'Arrays', value: formatCount(stats.arrays) },
        { label: 'Keys', value: formatCount(stats.keys) },
        { label: 'Depth', value: formatCount(stats.depth) },
        { label: 'Size', value: sizeChange(input, output) },
      ],
      note: notes.join(' '),
    }
  },
}
