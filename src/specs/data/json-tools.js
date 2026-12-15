// JSON text tools (TextTool specs): validator, minifier, key sorter,
// flatten / unflatten, and string escape / unescape.
import { preset, formatNumber, formatBytes } from '../util.js'
import {
  parseJsonAst, JsonError, codeFrame, makeLocator, printJson, keyComparer, parseJson, unsafeNote, guardDepth,
  INDENT_CHOICES, indentUnit,
} from './json-core.js'
import { setOwn, hasOwn, isPlainObject } from './objects.js'

const count = n => formatNumber(n, 0)
const bytes = text => new TextEncoder().encode(text).length
const JSON_ACCEPT = '.json,.jsonc,.geojson,.jsonl,.txt,application/json,text/plain'

const SAMPLE_OBJECT = `{
  "name": "Filezard",
  "version": 2,
  "private": false,
  "tags": ["csv", "json", "privacy"],
  "owner": { "team": "Data tools", "contact": null },
  "limits": { "maxFileMB": 50, "ratio": 0.75 }
}`

/** Parses with the detailed parser; returns { ast, warnings } or an error result with a code frame. */
function parseOrExplain(input, options) {
  try {
    return parseJsonAst(input, options)
  } catch (e) {
    if (!(e instanceof JsonError)) throw e
    return { failure: { error: e.describe(), output: codeFrame(input, e.offset) } }
  }
}

/** Counts objects, lists, names and depth without recursion. */
export function measureAst(ast) {
  const counts = { objects: 0, arrays: 0, properties: 0, values: 0, depth: 0 }
  const stack = [[ast, 1]]
  while (stack.length) {
    const [node, depth] = stack.pop()
    if (depth > counts.depth) counts.depth = depth
    if (node.type === 'object') {
      counts.objects++
      counts.properties += node.members.length
      for (const m of node.members) stack.push([m.value, depth + 1])
    } else if (node.type === 'array') {
      counts.arrays++
      for (const item of node.items) stack.push([item, depth + 1])
    } else counts.values++
  }
  return counts
}

const TOP_LEVEL = { object: 'Object', array: 'List', string: 'Text', number: 'Number', boolean: 'True/false', null: 'null' }

// ── Validator ──────────────────────────────────────────────────────────────

export const jsonValidator = {
  input: {
    label: 'JSON',
    placeholder: 'Paste JSON to check…',
    accept: JSON_ACCEPT,
    sample: '{\n  "name": "Filezard",\n  "tools": ["csv", "json"],\n  "active": true,\n  "count": 3,\n}',
  },
  options: [
    {
      key: 'mode', label: 'Rules', type: 'select', default: 'strict',
      choices: [{ value: 'strict', label: 'Strict JSON (RFC 8259)' }, { value: 'jsonc', label: 'Allow comments and trailing commas (JSONC)' }],
    },
    { key: 'duplicates', label: 'Warn about repeated property names', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'Formatted JSON, or where the problem is', filename: 'checked.json', type: 'application/json' },
  run(input, options) {
    const jsonc = options.mode === 'jsonc'
    const parsed = parseOrExplain(input, { comments: jsonc, trailingCommas: jsonc })
    // The output is then a report of where the problem is, not JSON, so it is not saved as .json.
    if (parsed.failure) return { ...parsed.failure, filename: 'json-error.txt', type: 'text/plain', stats: [{ label: 'Valid', value: 'No' }] }
    const { ast, warnings } = parsed
    const shown = warnings.filter(w => w.type === 'number' || options.duplicates)
    const where = makeLocator(input)
    const rows = shown.slice(0, 500).map(w => {
      const { line, column } = where(w.offset)
      const text = w.type === 'duplicate'
        ? `The name "${w.key}" appears more than once in this object (first on line ${where(w.firstOffset).line}); most programs keep only the last one.`
        : `${w.raw.length > 40 ? `${w.raw.slice(0, 39)}…` : w.raw} has more digits than JavaScript numbers hold; many programs will round it.`
      return [count(line), count(column), text]
    })
    const m = measureAst(ast)
    return {
      output: printJson(ast, input, { indent: '  ' }),
      filename: 'checked.json',
      type: 'application/json',
      note: shown.length ? `Valid JSON, with ${shown.length === 1 ? '1 warning' : `${count(shown.length)} warnings`} below.` : 'Valid JSON.',
      stats: [
        { label: 'Valid', value: 'Yes' },
        { label: 'Top level', value: TOP_LEVEL[ast.type] },
        { label: 'Objects', value: count(m.objects) },
        { label: 'Lists', value: count(m.arrays) },
        { label: 'Property names', value: count(m.properties) },
        { label: 'Deepest level', value: count(m.depth) },
        { label: 'Size', value: formatBytes(bytes(input)) },
      ],
      table: rows.length ? { columns: ['Line', 'Column', 'Warning'], rows } : undefined,
    }
  },
}

// ── Minifier ───────────────────────────────────────────────────────────────

export const jsonMinifier = {
  input: { label: 'JSON', placeholder: 'Paste JSON to minify…', accept: JSON_ACCEPT, sample: SAMPLE_OBJECT },
  options: [
    { key: 'jsonc', label: 'Input may have comments and trailing commas (they are removed)', type: 'toggle', default: false },
  ],
  monospace: true,
  output: { label: 'Minified JSON', filename: 'minified.json', type: 'application/json' },
  run(input, options) {
    const parsed = parseOrExplain(input, { comments: options.jsonc, trailingCommas: options.jsonc })
    if (parsed.failure) return { error: parsed.failure.error }
    const output = printJson(parsed.ast, input, { indent: '' })
    const before = bytes(input)
    const after = bytes(output)
    return {
      output,
      stats: [
        { label: 'Before', value: formatBytes(before) },
        { label: 'After', value: formatBytes(after) },
        { label: 'Saved', value: `${before ? formatNumber(Math.max(0, (1 - after / before) * 100), 1) : 0}%` },
      ],
    }
  },
}

// ── Sort keys ──────────────────────────────────────────────────────────────

export const jsonSortKeys = {
  input: { label: 'JSON', placeholder: 'Paste JSON whose keys you want in order…', accept: JSON_ACCEPT, sample: SAMPLE_OBJECT },
  options: [
    {
      key: 'method', label: 'Order', type: 'select', default: 'alpha',
      choices: [{ value: 'alpha', label: 'A to Z, ignoring case (a2 before a10)' }, { value: 'code', label: 'Exact character order (capitals first)' }],
    },
    { key: 'descending', label: 'Reverse (Z to A)', type: 'toggle', default: false },
    { key: 'deep', label: 'Sort nested objects too', type: 'toggle', default: true },
    { key: 'arrays', label: 'Also sort lists of plain numbers or text', type: 'toggle', default: false, help: 'This changes the order of list items, which can change their meaning.' },
    { key: 'indent', label: 'Indentation', type: 'select', default: '2', choices: INDENT_CHOICES },
  ],
  monospace: true,
  output: { label: 'Sorted JSON', filename: 'sorted.json', type: 'application/json' },
  run(input, options) {
    const parsed = parseOrExplain(input, {})
    if (parsed.failure) return { error: parsed.failure.error }
    const output = printJson(parsed.ast, input, {
      indent: indentUnit(options.indent),
      sortKeys: keyComparer(options.method, options.descending),
      sortDepth: options.deep ? Infinity : 1,
      sortArrays: options.arrays,
    })
    const m = measureAst(parsed.ast)
    return { output, stats: [{ label: 'Objects sorted', value: count(options.deep ? m.objects : Math.min(1, m.objects)) }, { label: 'Property names', value: count(m.properties) }] }
  },
}

// ── Flatten and unflatten ──────────────────────────────────────────────────

/**
 * Flattens nested objects (and lists) into one level of path keys.
 * arrays: 'index' (items.0.name) | 'brackets' (items[0].name) | 'keep' (lists stay as they are).
 * Empty objects and lists are kept as values so unflattening can restore them.
 */
export function flattenValue(value, { separator = '.', arrays = 'index' } = {}) {
  const out = {}
  const walk = (node, path) => {
    if (isPlainObject(node) && Object.keys(node).length) {
      for (const key of Object.keys(node)) walk(node[key], path === null ? key : `${path}${separator}${key}`)
    } else if (Array.isArray(node) && node.length && arrays !== 'keep') {
      node.forEach((item, i) => {
        const step = arrays === 'brackets' ? `[${i}]` : String(i)
        walk(item, path === null ? step : arrays === 'brackets' ? `${path}${step}` : `${path}${separator}${step}`)
      })
    } else setOwn(out, path ?? '', node)
  }
  walk(value, null)
  return out
}

/** Splits a flat key into steps; numbers become list positions when lists is true. */
export function parsePath(key, separator = '.', lists = true) {
  const steps = []
  for (const piece of separator ? key.split(separator) : [key]) {
    const bracketed = lists ? piece.match(/^([^[\]]*)((?:\[\d+\])+)$/) : null
    if (bracketed) {
      if (bracketed[1] !== '') steps.push(bracketed[1])
      for (const m of bracketed[2].matchAll(/\[(\d+)\]/g)) steps.push(Number(m[1]))
    } else steps.push(lists && /^(?:0|[1-9]\d{0,5})$/.test(piece) ? Number(piece) : piece)
  }
  return steps
}

/** Puts value at steps inside root. Returns false, changing nothing, when an existing value is in the way. */
function place(root, steps, value) {
  let node = root
  for (let k = 0; k < steps.length - 1; k++) {
    const step = steps[k]
    const wantList = typeof steps[k + 1] === 'number'
    const current = Array.isArray(node) ? node[step] : (hasOwn(node, String(step)) ? node[String(step)] : undefined)
    if (current === undefined) {
      const created = wantList ? [] : {}
      if (Array.isArray(node)) node[step] = created
      else setOwn(node, String(step), created)
      node = created
    } else if (current !== null && typeof current === 'object' && Array.isArray(current) === wantList) node = current
    else return false
  }
  // A slot that is already filled means two keys lead to the same place ("a.0" and "a[0]").
  const last = steps[steps.length - 1]
  if (Array.isArray(node)) {
    if (typeof last !== 'number' || node[last] !== undefined) return false
    node[last] = value
  } else {
    const key = String(last)
    if (hasOwn(node, key)) return false
    setOwn(node, key, value)
  }
  return true
}

/**
 * Rebuilds nested objects from path keys. A key whose path runs through another
 * key ("a.b" when "a" is also a key) stays flat, whatever their order, and so
 * does a key whose path clashes with a list/object already built. Both are counted.
 * List positions above 10,000 (or far beyond the number of keys) stay object keys.
 */
export function unflattenValue(flat, { separator = '.', lists = true } = {}) {
  const keys = Object.keys(flat)
  const maxIndex = Math.min(10000, Math.max(100, keys.length * 10))
  const paths = keys.map(key => {
    const steps = parsePath(key, separator, lists).map(s => (typeof s === 'number' && s > maxIndex ? String(s) : s))
    return steps.length < 2 ? [key] : steps
  })
  const canon = steps => steps.map(s => (typeof s === 'number' ? `#${s}` : `:${s}`)).join('\u0001')
  const whole = new Set(paths.map(canon))
  const root = {}
  let conflicts = 0
  keys.forEach((key, index) => {
    const steps = paths[index]
    let keepFlat = false
    for (let k = 1; k < steps.length && !keepFlat; k++) if (whole.has(canon(steps.slice(0, k)))) keepFlat = true
    if (!keepFlat && !place(root, steps, flat[key])) keepFlat = true
    if (keepFlat) {
      conflicts++
      setOwn(root, key, flat[key])
    }
  })
  // Positions that were never filled become null (JSON has no holes).
  const fill = node => {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (!(i in node)) node[i] = null
        else fill(node[i])
      }
    } else if (isPlainObject(node)) for (const k of Object.keys(node)) fill(node[k])
  }
  fill(root)
  return { value: root, conflicts }
}

export const jsonFlattener = {
  input: { label: 'JSON', placeholder: 'Paste nested JSON…', accept: JSON_ACCEPT, sample: SAMPLE_OBJECT },
  options: [
    {
      key: 'mode', label: 'Direction', type: 'select', default: 'flatten',
      choices: [{ value: 'flatten', label: 'Flatten nested JSON' }, { value: 'unflatten', label: 'Unflatten path keys into nested JSON' }],
    },
    { key: 'separator', label: 'Separator between key parts', type: 'text', default: '.', placeholder: '.' },
    {
      key: 'arrays', label: 'Lists', type: 'select', default: 'index', show: v => v.mode === 'flatten',
      choices: [{ value: 'index', label: 'Number the items (tags.0)' }, { value: 'brackets', label: 'Brackets (tags[0])' }, { value: 'keep', label: 'Keep lists as they are' }],
    },
    { key: 'lists', label: 'Turn numbered parts (tags.0, tags[0]) into lists', type: 'toggle', default: true, show: v => v.mode === 'unflatten' },
    { key: 'records', label: 'If the JSON is a list, handle each item on its own', type: 'toggle', default: true },
    { key: 'indent', label: 'Indentation', type: 'select', default: '2', choices: INDENT_CHOICES },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'result.json', type: 'application/json' },
  run(input, options) {
    const parsed = parseJson(input)
    if (parsed.error) return { error: parsed.error }
    const separator = options.separator ?? '.'
    if (options.mode === 'unflatten' && separator === '' && !options.lists) return { error: 'Type a separator, such as a full stop.' }
    return guardDepth(() => {
      const value = parsed.value
      const each = options.records && Array.isArray(value)
      const items = each ? value : [value]
      const notes = []
      let changed = 0
      const results = items.map(item => {
        if (options.mode === 'unflatten') {
          if (!isPlainObject(item)) return item
          const { value: nested, conflicts } = unflattenValue(item, { separator, lists: options.lists })
          changed += Object.keys(item).length
          if (conflicts) notes.push(conflicts)
          return nested
        }
        if (item === null || typeof item !== 'object') return item
        const flat = flattenValue(item, { separator, arrays: options.arrays })
        changed += Object.keys(flat).length
        return flat
      })
      const result = each ? results : results[0]
      if (options.mode === 'unflatten' && !items.some(isPlainObject)) return { error: 'Unflattening needs a JSON object whose keys are paths, like {"user.name": "Ada"}.' }
      const conflicts = notes.reduce((a, b) => a + b, 0)
      const separatorInKeys = options.mode === 'flatten' && separator && countKeysWith(value, separator)
      return {
        output: JSON.stringify(result, null, indentUnit(options.indent)) ?? '',
        stats: [{ label: options.mode === 'unflatten' ? 'Keys read' : 'Keys written', value: count(changed) }],
        note: [
          unsafeNote(parsed.unsafe),
          conflicts ? `${count(conflicts)} key${conflicts === 1 ? '' : 's'} clashed with another key's path and stayed flat.` : '',
          separatorInKeys ? `${count(separatorInKeys)} original key${separatorInKeys === 1 ? ' contains' : 's contain'} “${separator}”, so unflattening the result will split ${separatorInKeys === 1 ? 'it' : 'them'}. Choose another separator to avoid that.` : '',
        ].filter(Boolean).join(' '),
      }
    })
  },
}

function countKeysWith(value, separator) {
  let n = 0
  const stack = [value]
  while (stack.length) {
    const node = stack.pop()
    if (Array.isArray(node)) { for (const item of node) stack.push(item) } // push(...node) overflows on 125,000+ items
    else if (isPlainObject(node)) {
      for (const key of Object.keys(node)) {
        if (key.includes(separator)) n++
        stack.push(node[key])
      }
    }
  }
  return n
}

export const jsonFlatten = preset(jsonFlattener, { fixed: { mode: 'flatten' } })

export const jsonUnflatten = preset(jsonFlattener, {
  fixed: { mode: 'unflatten' },
  input: {
    label: 'Flat JSON',
    placeholder: 'Paste JSON with path keys, like {"user.name": "Ada"}…',
    accept: JSON_ACCEPT,
    sample: '{\n  "name": "Filezard",\n  "owner.team": "Data tools",\n  "owner.contact": null,\n  "tags.0": "csv",\n  "tags.1": "json",\n  "limits[0].type": "file size",\n  "limits[0].mb": 50\n}',
  },
})

// ── Escape and unescape ────────────────────────────────────────────────────

/** Text → the inside of a JSON string literal. */
export function escapeJsonString(text, { ascii = false, quotes = false, slash = false } = {}) {
  let out = JSON.stringify(text).slice(1, -1)
  if (ascii) out = out.replace(/[\u0080-\uffff]/g, ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)
  if (slash) out = out.replace(/\//g, '\\/')
  return quotes ? `"${out}"` : out
}

/**
 * The inside of a JSON string literal → text. Surrounding quotes are optional.
 * Raw line breaks and tabs are accepted as they are. Throws with the position of a bad escape.
 */
export function unescapeJsonString(input) {
  let s = input
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1)
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch !== '\\') { out += ch; continue }
    const e = s[i + 1]
    const simple = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e]
    if (simple !== undefined) { out += simple; i++; continue }
    if (e === 'u') {
      const hex = s.slice(i + 2, i + 6)
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error(`Character ${i + 1}: \\u must be followed by four hexadecimal digits.`)
      out += String.fromCharCode(parseInt(hex, 16))
      i += 5
      continue
    }
    throw new Error(e === undefined ? 'The text ends with a single backslash.' : `Character ${i + 1}: \\${e} is not a JSON escape.`)
  }
  return out
}

export const jsonEscaper = {
  input: { label: 'Text', placeholder: 'Paste text…', sample: 'She said "hello"\nPath: C:\\Users\\Ada\tTab → done' },
  options: [
    { key: 'mode', label: 'Direction', type: 'select', default: 'escape', choices: [{ value: 'escape', label: 'Escape text for a JSON string' }, { value: 'unescape', label: 'Unescape a JSON string' }] },
    { key: 'quotes', label: 'Wrap the result in double quotes', type: 'toggle', default: false, show: v => v.mode === 'escape' },
    { key: 'ascii', label: 'Escape non-ASCII characters (é → \\u00e9)', type: 'toggle', default: false, show: v => v.mode === 'escape' },
    { key: 'slash', label: 'Escape forward slashes (safe inside HTML <script>)', type: 'toggle', default: false, show: v => v.mode === 'escape' },
    { key: 'pretty', label: 'If the result is JSON, format it', type: 'toggle', default: true, show: v => v.mode === 'unescape' },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'result.txt' },
  run(input, options) {
    if (options.mode === 'unescape') {
      let text
      try {
        text = unescapeJsonString(input)
      } catch (e) {
        return { error: e.message }
      }
      if (options.pretty && /^\s*[[{]/.test(text)) {
        try {
          return { output: JSON.stringify(JSON.parse(text), null, 2), note: 'The unescaped text is JSON, so it is shown formatted.' }
        } catch {
          // Not JSON after all: show the plain text.
        }
      }
      return { output: text, stats: [{ label: 'Characters', value: count(text.length) }] }
    }
    const output = escapeJsonString(input, options)
    return { output, stats: [{ label: 'Characters', value: count(output.length) }] }
  },
}

export const jsonEscape = preset(jsonEscaper, { fixed: { mode: 'escape' } })

export const jsonUnescape = preset(jsonEscaper, {
  fixed: { mode: 'unescape' },
  input: { label: 'Escaped JSON string', placeholder: 'Paste an escaped string, with or without its quotes…', sample: '"{\\"name\\":\\"Ada\\",\\"note\\":\\"line one\\\\nline two\\",\\"city\\":\\"K\\u00f6ln\\"}"' },
})
