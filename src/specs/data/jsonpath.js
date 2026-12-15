// JSONPath tester (TextTool spec). A hand-written subset of JSONPath (RFC 9535
// with the common older spellings): $ and @, .name and ['name'], * wildcards,
// .. descendants, [0] and [-1] indexes, [start:end:step] slices, unions like
// [0,2] and filters like [?(@.price < 10 && @.tags)] with ==, !=, <, <=, >, >=,
// &&, ||, !, parentheses and length(). Filters are parsed into a tree and
// evaluated directly: nothing is ever run as code. Regular-expression filters
// are left out on purpose (a bad pattern could freeze the page).
import { formatNumber } from '../util.js'
import { parseJson, guardDepth, INDENT_CHOICES, indentUnit } from './json-core.js'
import { hasOwn, isPlainObject } from './objects.js'

export class JsonPathError extends Error {}

const fail = (message, at) => { throw new JsonPathError(at === undefined ? message : `${message} (at character ${at + 1})`) }

/** Parses a path into segments: [{ descendant, selectors: [{ type, … }] }]. */
export function parseJsonPath(source) {
  let s = String(source ?? '').trim()
  if (!s) fail('Type a JSONPath expression, for example $.items[0].name.')
  if (s[0] !== '$') s = s[0] === '.' || s[0] === '[' ? `$${s}` : `$.${s}`
  const p = { s, i: 1 }
  const segments = readSegments(p, false)
  if (p.i < s.length) fail(`Unexpected “${s[p.i]}”`, p.i)
  return segments
}

const space = p => { while (/\s/.test(p.s[p.i] || '')) p.i++ }

function readName(p, inFilter) {
  // Inside filters a name ends at the first character that is not a letter, digit, _ or $ (operators follow).
  const re = inFilter ? /^[\p{L}_$][\p{L}\p{N}_$]*/u : /^[^.[\]()\s]+/
  const m = re.exec(p.s.slice(p.i))
  if (!m) fail('A name is missing after the dot', p.i)
  p.i += m[0].length
  return { type: 'name', name: m[0] }
}

function readString(p) {
  const quote = p.s[p.i]
  let out = ''
  p.i++
  while (p.i < p.s.length) {
    const ch = p.s[p.i]
    if (ch === quote) { p.i++; return out }
    if (ch === '\\') {
      const e = p.s[p.i + 1]
      if (e === 'u') {
        const hex = p.s.slice(p.i + 2, p.i + 6)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('\\u needs four hexadecimal digits', p.i)
        out += String.fromCharCode(parseInt(hex, 16))
        p.i += 6
        continue
      }
      out += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[e] ?? e
      p.i += 2
      continue
    }
    out += ch
    p.i++
  }
  return fail('A quoted name is never closed')
}

function readInteger(p) {
  const m = /^-?\d+/.exec(p.s.slice(p.i))
  if (!m) return null
  p.i += m[0].length
  return Number(m[0])
}

function readBracket(p) {
  const selectors = []
  p.i++
  for (;;) {
    space(p)
    const ch = p.s[p.i]
    if (ch === undefined) fail('A closing ] is missing')
    if (ch === "'" || ch === '"') selectors.push({ type: 'name', name: readString(p) })
    else if (ch === '*') { p.i++; selectors.push({ type: 'wildcard' }) } else if (ch === '?') {
      p.i++
      selectors.push({ type: 'filter', expr: readOr(p) })
    } else if (ch === '(') fail('Script expressions like (@.length-1) are not supported; use [-1] for the last item', p.i)
    else if (/[-\d:]/.test(ch)) {
      const start = readInteger(p)
      space(p)
      if (p.s[p.i] === ':') {
        p.i++
        space(p)
        const end = readInteger(p)
        space(p)
        let step = null
        if (p.s[p.i] === ':') {
          p.i++
          space(p)
          step = readInteger(p)
        }
        selectors.push({ type: 'slice', start, end, step: step ?? 1 })
      } else if (start === null) fail('Expected an index', p.i)
      else selectors.push({ type: 'index', index: start })
    } else fail(`Unexpected “${ch}” inside [ ]`, p.i)
    space(p)
    if (p.s[p.i] === ',') { p.i++; continue }
    if (p.s[p.i] === ']') { p.i++; return selectors }
    fail(p.s[p.i] === undefined ? 'A closing ] is missing' : `Expected , or ] but found “${p.s[p.i]}”`, p.i)
  }
}

function readSegments(p, inFilter) {
  const segments = []
  for (;;) {
    const before = p.i
    if (inFilter) space(p)
    const ch = p.s[p.i]
    if (ch === '.' && p.s[p.i + 1] === '.') {
      p.i += 2
      if (p.s[p.i] === '[') segments.push({ descendant: true, selectors: readBracket(p) })
      else if (p.s[p.i] === '*') { p.i++; segments.push({ descendant: true, selectors: [{ type: 'wildcard' }] }) } else segments.push({ descendant: true, selectors: [readName(p, inFilter)] })
    } else if (ch === '.') {
      p.i++
      if (p.s[p.i] === '*') { p.i++; segments.push({ descendant: false, selectors: [{ type: 'wildcard' }] }) } else segments.push({ descendant: false, selectors: [readName(p, inFilter)] })
    } else if (ch === '[') segments.push({ descendant: false, selectors: readBracket(p) })
    else {
      p.i = before
      return segments
    }
  }
}

// ── Filter expressions ─────────────────────────────────────────────────────

function readOr(p) {
  let left = readAnd(p)
  for (;;) {
    space(p)
    if (p.s.startsWith('||', p.i)) { p.i += 2; left = { type: 'or', left, right: readAnd(p) } } else return left
  }
}

function readAnd(p) {
  let left = readNot(p)
  for (;;) {
    space(p)
    if (p.s.startsWith('&&', p.i)) { p.i += 2; left = { type: 'and', left, right: readNot(p) } } else return left
  }
}

function readNot(p) {
  space(p)
  if (p.s[p.i] === '!' && p.s[p.i + 1] !== '=') { p.i++; return { type: 'not', expr: readNot(p) } }
  return readComparison(p)
}

const OPERATORS = ['==', '!=', '<=', '>=', '<', '>']

function readComparison(p) {
  const left = readOperand(p)
  space(p)
  const op = OPERATORS.find(o => p.s.startsWith(o, p.i))
  if (!op) {
    if (p.s[p.i] === '=' ) fail('Use == to compare (a single = is not a comparison)', p.i)
    return left
  }
  p.i += op.length
  return { type: 'compare', op, left, right: readOperand(p) }
}

function readOperand(p) {
  space(p)
  const ch = p.s[p.i]
  if (ch === '(') {
    p.i++
    const expr = readOr(p)
    space(p)
    if (p.s[p.i] !== ')') fail('A closing ) is missing', p.i)
    p.i++
    return expr
  }
  if (ch === '@' || ch === '$') {
    p.i++
    return { type: 'path', root: ch === '$', segments: readSegments(p, true) }
  }
  if (ch === "'" || ch === '"') return { type: 'literal', value: readString(p) }
  const number = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(p.s.slice(p.i))
  if (number) { p.i += number[0].length; return { type: 'literal', value: Number(number[0]) } }
  for (const [word, value] of [['true', true], ['false', false], ['null', null]]) {
    if (p.s.startsWith(word, p.i) && !/[\w$]/.test(p.s[p.i + word.length] || '')) { p.i += word.length; return { type: 'literal', value } }
  }
  const fn = /^(length|count)\s*\(/.exec(p.s.slice(p.i))
  if (fn) {
    p.i += fn[0].length
    const arg = readOperand(p)
    space(p)
    if (p.s[p.i] !== ')') fail('A closing ) is missing', p.i)
    p.i++
    return { type: 'function', name: fn[1], arg }
  }
  if (/^(match|search)\s*\(/.test(p.s.slice(p.i)) || p.s.startsWith('=~', p.i)) fail('Regular-expression filters are not supported here', p.i)
  return fail(ch === undefined ? 'The filter ends too early' : `Unexpected “${ch}” in the filter`, p.i)
}

// ── Evaluation ─────────────────────────────────────────────────────────────

function children(node) {
  const { value, path } = node
  if (Array.isArray(value)) return value.map((v, i) => ({ value: v, path: [...path, i] }))
  if (isPlainObject(value)) return Object.keys(value).map(k => ({ value: value[k], path: [...path, k] }))
  return []
}

function descendants(node, out = []) {
  out.push(node)
  for (const child of children(node)) descendants(child, out)
  return out
}

export function sliceIndices(length, start, end, step = 1) {
  const out = []
  if (step === 0) return out
  const norm = i => (i >= 0 ? i : length + i)
  if (step > 0) {
    const lower = Math.min(Math.max(norm(start ?? 0), 0), length)
    const upper = Math.min(Math.max(norm(end ?? length), 0), length)
    for (let i = lower; i < upper; i += step) out.push(i)
  } else {
    const upper = Math.min(Math.max(norm(start ?? length - 1), -1), length - 1)
    const lower = Math.min(Math.max(end === null || end === undefined ? -1 : norm(end), -1), length - 1)
    for (let i = upper; i > lower; i += step) out.push(i)
  }
  return out
}

function deepEqual(a, b) {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length && ka.every(k => hasOwn(b, k) && deepEqual(a[k], b[k]))
}

const NOTHING = Symbol('nothing')

function operandValue(expr, current, root) {
  if (expr.type === 'literal') return expr.value
  if (expr.type === 'path') {
    const nodes = run(expr.segments, expr.root ? root : current, root)
    return nodes.length ? nodes[0].value : NOTHING
  }
  if (expr.type === 'function') {
    const v = operandValue(expr.arg, current, root)
    if (expr.name === 'count') return expr.arg.type === 'path' ? run(expr.arg.segments, expr.arg.root ? root : current, root).length : NOTHING
    if (typeof v === 'string') return [...v].length
    if (Array.isArray(v)) return v.length
    if (isPlainObject(v)) return Object.keys(v).length
    return NOTHING
  }
  return test(expr, current, root)
}

function compare(op, a, b) {
  if (op === '==') return a === NOTHING || b === NOTHING ? a === b : deepEqual(a, b)
  if (op === '!=') return !compare('==', a, b)
  const comparable = (typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string')
  if (!comparable) return op.includes('=') ? compare('==', a, b) : false
  if (op === '<') return a < b
  if (op === '<=') return a <= b
  if (op === '>') return a > b
  return a >= b
}

function test(expr, current, root) {
  switch (expr.type) {
    case 'or': return test(expr.left, current, root) || test(expr.right, current, root)
    case 'and': return test(expr.left, current, root) && test(expr.right, current, root)
    case 'not': return !test(expr.expr, current, root)
    case 'compare': return compare(expr.op, operandValue(expr.left, current, root), operandValue(expr.right, current, root))
    case 'path': return run(expr.segments, expr.root ? root : current, root).length > 0
    case 'literal': return expr.value !== false && expr.value !== null
    case 'function': { const v = operandValue(expr, current, root); return v !== NOTHING && v !== 0 }
    default: return false
  }
}

function apply(selector, node, root, out) {
  const { value, path } = node
  switch (selector.type) {
    case 'name':
      if (isPlainObject(value) && hasOwn(value, selector.name)) out.push({ value: value[selector.name], path: [...path, selector.name] })
      break
    case 'wildcard':
      for (const child of children(node)) out.push(child) // push(...) overflows on lists of 125,000+ items
      break
    case 'index':
      if (Array.isArray(value)) {
        const i = selector.index < 0 ? value.length + selector.index : selector.index
        if (i >= 0 && i < value.length) out.push({ value: value[i], path: [...path, i] })
      }
      break
    case 'slice':
      if (Array.isArray(value)) for (const i of sliceIndices(value.length, selector.start, selector.end, selector.step)) out.push({ value: value[i], path: [...path, i] })
      break
    case 'filter':
      for (const child of children(node)) if (test(selector.expr, child, root)) out.push(child)
      break
    default:
  }
}

/** Evaluates segments from a starting node. Nodes are { value, path }. */
function run(segments, start, root) {
  let nodes = [start]
  for (const segment of segments) {
    const next = []
    for (const node of nodes) {
      const targets = segment.descendant ? descendants(node) : [node]
      for (const target of targets) for (const selector of segment.selectors) apply(selector, target, root, next)
    }
    nodes = next
  }
  return nodes
}

/** All matches of a path in a value: [{ value, path }]. */
export function queryJsonPath(value, expression) {
  const segments = parseJsonPath(expression)
  const root = { value, path: [] }
  return run(segments, root, root)
}

/** $['store']['book'][0] */
export function normalizedPath(steps) {
  return `$${steps.map(s => (typeof s === 'number' ? `[${s}]` : `['${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`)).join('')}`
}

const SAMPLE = `{
  "shop": {
    "name": "Corner Supplies",
    "products": [
      { "name": "Notebook", "price": 4.5, "tags": ["paper"], "stock": 120 },
      { "name": "Desk lamp", "price": 24.99, "tags": ["light", "office"], "stock": 8 },
      { "name": "Pencil set", "price": 6, "stock": 0 },
      { "name": "Backpack", "price": 39.95, "tags": ["bags"], "stock": 15 }
    ],
    "address": { "city": "Leeds", "postcode": "LS1 4AP" }
  }
}`

const MAX_SHOWN = 10000

export const jsonPathTester = {
  input: { label: 'JSON', placeholder: 'Paste the JSON to search…', sample: SAMPLE, accept: '.json,.txt,application/json' },
  options: [
    {
      key: 'path', label: 'JSONPath expression', type: 'text', default: '$.shop.products[?(@.price < 20)].name', wide: true,
      help: 'Steps: .name, [\'name\'], [0], [-1], [1:3], [0,2], * (every item), .. (search at any depth), [?(@.price < 20 && @.tags)] filters with == != < <= > >= && || ! and length().',
    },
    { key: 'show', label: 'Show', type: 'select', default: 'values', choices: [{ value: 'values', label: 'Matching values' }, { value: 'paths', label: 'Paths of the matches' }] },
    { key: 'indent', label: 'Indentation', type: 'select', default: '2', choices: INDENT_CHOICES },
  ],
  monospace: true,
  output: { label: 'Matches', filename: 'matches.json', type: 'application/json' },
  run(input, options) {
    const parsed = parseJson(input)
    if (parsed.error) return { error: parsed.error }
    let matches
    try {
      matches = guardDepth(() => queryJsonPath(parsed.value, options.path))
    } catch (e) {
      if (e instanceof JsonPathError) return { error: e.message }
      throw e
    }
    if (matches.error) return matches
    const shown = matches.slice(0, MAX_SHOWN)
    const list = options.show === 'paths' ? shown.map(m => normalizedPath(m.path)) : shown.map(m => m.value)
    const compact = v => {
      const text = JSON.stringify(v) ?? 'null'
      return text.length > 100 ? `${text.slice(0, 99)}…` : text
    }
    return {
      output: JSON.stringify(list, null, indentUnit(options.indent)),
      stats: [{ label: 'Matches', value: formatNumber(matches.length, 0) }],
      table: shown.length ? { columns: ['Path', 'Value'], rows: shown.slice(0, 200).map(m => [normalizedPath(m.path), compact(m.value)]) } : undefined,
      note: !matches.length
        ? 'No matches. Names are case-sensitive; check them against the JSON.'
        : matches.length > MAX_SHOWN ? `Showing the first ${formatNumber(MAX_SHOWN, 0)} matches.` : (shown.length > 200 ? 'The table lists the first 200 matches; the result has them all.' : ''),
    }
  },
}
