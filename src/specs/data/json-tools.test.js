import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  jsonValidator, jsonMinifier, jsonSortKeys, jsonFlattener, jsonFlatten, jsonUnflatten, flattenValue, unflattenValue, parsePath,
  jsonEscaper, jsonEscape, jsonUnescape, escapeJsonString, unescapeJsonString, measureAst,
} from './json-tools.js'
import { parseJsonAst } from './json-core.js'
import { specValues, visibleOptions } from '../util.js'

const run = (spec, input, overrides = {}) => spec.run(input, specValues(spec, overrides))

test('validator reports the first problem with a frame', () => {
  const result = run(jsonValidator, jsonValidator.input.sample)
  assert.equal(result.error, 'Line 5, column 13: Remove this comma: JSON does not allow a comma before }.')
  assert.match(result.output, /> 5 \|   "count": 3,\n {4}\| {13}\^/)
  assert.deepEqual(result.stats, [{ label: 'Valid', value: 'No' }])
  const jsonc = run(jsonValidator, jsonValidator.input.sample, { mode: 'jsonc' })
  assert.equal(jsonc.error, undefined)
  assert.equal(jsonc.note, 'Valid JSON.')
})

test('validator summarises valid JSON and lists warnings', () => {
  const result = run(jsonValidator, '{"a": 1, "b": {"c": [1, 2, {"d": null}]}, "a": 2, "id": 12345678901234567890}')
  assert.equal(result.note, 'Valid JSON, with 2 warnings below.')
  assert.deepEqual(result.table.rows.map(r => r.slice(0, 2)), [['1', '43'], ['1', '57']])
  assert.match(result.table.rows[0][2], /The name "a" appears more than once/)
  assert.match(result.table.rows[1][2], /more digits than JavaScript numbers hold/)
  const stat = label => result.stats.find(s => s.label === label).value
  assert.equal(stat('Valid'), 'Yes')
  assert.equal(stat('Top level'), 'Object')
  assert.equal(stat('Objects'), '3')
  assert.equal(stat('Lists'), '1')
  assert.equal(stat('Property names'), '6', 'a, b, c, d, the repeated a, id')
  assert.equal(stat('Deepest level'), '5')
  assert.match(result.output, /^\{\n {2}"a": 1,\n/)
  const quiet = run(jsonValidator, '{"a": 1, "a": 2}', { duplicates: false })
  assert.equal(quiet.table, undefined)
  assert.equal(run(jsonValidator, 'Hello world 123').error, 'Line 1, column 1: Unexpected word “Hello”. Text values must be in double quotes, and true, false and null are written in lowercase.')
})

test('validator: an error report downloads as text, valid JSON as .json', () => {
  const failed = run(jsonValidator, jsonValidator.input.sample)
  assert.ok(failed.error && failed.output, 'the output holds the problem report')
  assert.deepEqual([failed.filename, failed.type], ['json-error.txt', 'text/plain'])
  assert.deepEqual([run(jsonValidator, 'Hello world 123').filename, run(jsonValidator, 'Hello world 123').type], ['json-error.txt', 'text/plain'])
  const valid = run(jsonValidator, jsonValidator.input.sample, { mode: 'jsonc' })
  assert.equal(valid.error, undefined)
  assert.deepEqual([valid.filename, valid.type], ['checked.json', 'application/json'])
  assert.doesNotThrow(() => JSON.parse(valid.output), 'comments and trailing commas are gone, so the file is plain JSON')
  assert.deepEqual([jsonValidator.output.filename, jsonValidator.output.type], ['checked.json', 'application/json'])
})

test('measureAst counts without recursion', () => {
  const { ast } = parseJsonAst('[[1, [2]], {"x": {}}]')
  assert.deepEqual(measureAst(ast), { objects: 2, arrays: 3, properties: 1, values: 2, depth: 4 })
})

test('minifier removes whitespace and keeps every value as written', () => {
  const input = '{\n  "big": 12345678901234567890,\n  "text": "a  b \\u00e9",\n  "list": [ 1.50 , 2 ]\n}'
  const result = run(jsonMinifier, input)
  assert.equal(result.output, '{"big":12345678901234567890,"text":"a  b \\u00e9","list":[1.50,2]}')
  assert.equal(result.stats[2].label, 'Saved')
  assert.equal(run(jsonMinifier, '{"a": 1, // c\n}', { jsonc: true }).output, '{"a":1}')
  assert.match(run(jsonMinifier, '{"a": 1, // c\n}').error, /Comments are not allowed/)
})

test('key sorter', () => {
  const input = '{"b": 1, "a": {"z": 1, "y": [3, 1, 2]}, "A10": 0, "A2": 0}'
  assert.equal(run(jsonSortKeys, input, { indent: 'none' }).output, '{"a":{"y":[3,1,2],"z":1},"A2":0,"A10":0,"b":1}')
  assert.equal(run(jsonSortKeys, input, { indent: 'none', method: 'code' }).output, '{"A10":0,"A2":0,"a":{"y":[3,1,2],"z":1},"b":1}')
  assert.equal(run(jsonSortKeys, input, { indent: 'none', deep: false }).output, '{"a":{"z":1,"y":[3,1,2]},"A2":0,"A10":0,"b":1}')
  assert.equal(run(jsonSortKeys, input, { indent: 'none', arrays: true, descending: true }).output, '{"b":1,"A10":0,"A2":0,"a":{"z":1,"y":[1,2,3]}}')
  assert.match(run(jsonSortKeys, '{"a":}').error, /^Line 1, column 6: /)
})

test('flattenValue and parsePath', () => {
  const value = { user: { name: 'Ada', tags: ['x', 'y'], empty: {}, none: [] }, n: 1 }
  assert.deepEqual(flattenValue(value), { 'user.name': 'Ada', 'user.tags.0': 'x', 'user.tags.1': 'y', 'user.empty': {}, 'user.none': [], n: 1 })
  assert.deepEqual(flattenValue(value, { arrays: 'brackets', separator: '/' }), { 'user/name': 'Ada', 'user/tags[0]': 'x', 'user/tags[1]': 'y', 'user/empty': {}, 'user/none': [], n: 1 })
  assert.deepEqual(flattenValue(value, { arrays: 'keep' }), { 'user.name': 'Ada', 'user.tags': ['x', 'y'], 'user.empty': {}, 'user.none': [], n: 1 })
  assert.deepEqual(flattenValue([{ a: 1 }]), { '0.a': 1 })
  assert.deepEqual(parsePath('a.b[0][1].c', '.'), ['a', 'b', 0, 1, 'c'])
  assert.deepEqual(parsePath('a.01.2', '.'), ['a', '01', 2])
  assert.deepEqual(parsePath('a.0', '.', false), ['a', '0'])
})

test('unflattenValue rebuilds structure and keeps clashes flat', () => {
  assert.deepEqual(unflattenValue({ 'user.name': 'Ada', 'user.tags.0': 'x', 'user.tags.1': 'y', n: 1 }).value, { user: { name: 'Ada', tags: ['x', 'y'] }, n: 1 })
  assert.deepEqual(unflattenValue({ 'a[0].b': 1, 'a[2].b': 2 }).value, { a: [{ b: 1 }, null, { b: 2 }] })
  // Either order: "a" stays a value and "a.b" stays flat.
  assert.deepEqual(unflattenValue({ 'a.b': 2, a: 1 }), { value: { 'a.b': 2, a: 1 }, conflicts: 1 })
  assert.deepEqual(unflattenValue({ a: 1, 'a.b': 2 }), { value: { a: 1, 'a.b': 2 }, conflicts: 1 })
  assert.deepEqual(unflattenValue({ 'x.0': 1, 'x.y': 2 }), { value: { x: [1], 'x.y': 2 }, conflicts: 1 })
  assert.deepEqual(unflattenValue({ 'a.0': 1, 'a[0]': 2 }), { value: { a: [1], 'a[0]': 2 }, conflicts: 1 })
  assert.deepEqual(unflattenValue({ 'big.99999999': 1 }).value, { big: { 99999999: 1 } }, 'huge positions stay keys')
  assert.deepEqual(unflattenValue({ 'a.0': 1 }, { lists: false }).value, { a: { 0: 1 } })
  const safe = unflattenValue({ '__proto__.polluted': true, 'constructor.prototype.x': 1 }).value
  assert.equal({}.polluted, undefined)
  assert.equal(Object.prototype.hasOwnProperty.call(safe, '__proto__'), true)
  assert.equal(safe.__proto__.polluted, true) // eslint-disable-line no-proto
})

test('flatten and unflatten specs', () => {
  const flat = run(jsonFlatten, jsonFlatten.input.sample)
  const parsed = JSON.parse(flat.output)
  assert.equal(parsed['owner.team'], 'Data tools')
  assert.equal(parsed['tags.2'], 'privacy')
  assert.equal(visibleOptions(jsonFlatten).some(o => o.key === 'mode'), false)
  const back = run(jsonUnflatten, flat.output)
  assert.deepEqual(JSON.parse(back.output), JSON.parse(jsonFlatten.input.sample), 'flatten then unflatten round-trips')
  const sample = JSON.parse(run(jsonUnflatten, jsonUnflatten.input.sample).output)
  assert.deepEqual(sample.limits, [{ type: 'file size', mb: 50 }])
  assert.deepEqual(JSON.parse(run(jsonFlatten, '[{"a":{"b":1}},{"a":{"b":2}}]', { indent: 'none' }).output), [{ 'a.b': 1 }, { 'a.b': 2 }])
  assert.deepEqual(JSON.parse(run(jsonFlatten, '[{"a":{"b":1}}]', { records: false }).output), { '0.a.b': 1 })
  assert.match(run(jsonFlatten, '{"a.b": {"c": 1}}').note, /1 original key contains “\.”/)
  assert.match(run(jsonUnflatten, '{"a.b": 1, "a": 2}').note, /1 key clashed/)
  assert.match(run(jsonUnflatten, '[1, 2]').error, /needs a JSON object/)
  assert.equal(run(jsonFlatten, '42').output, '42')
  assert.match(run(jsonFlatten, '{"id": 12345678901234567890}').note, /more digits than JavaScript can hold/)
  assert.match(run(jsonFlattener, 'Hello world 123').error, /^Line 1, column 1: /)
})

test('escape and unescape', () => {
  assert.equal(escapeJsonString('She said "hi"\n\tC:\\x'), 'She said \\"hi\\"\\n\\tC:\\\\x')
  assert.equal(escapeJsonString('café 😀', { ascii: true }), 'caf\\u00e9 \\ud83d\\ude00')
  assert.equal(escapeJsonString('</script>', { slash: true, quotes: true }), '"<\\/script>"')
  assert.equal(escapeJsonString('\u0001'), '\\u0001')
  assert.equal(unescapeJsonString('"a\\"b\\nc"'), 'a"b\nc')
  assert.equal(unescapeJsonString('K\\u00f6ln \\ud83d\\ude00'), 'Köln 😀')
  assert.equal(unescapeJsonString('raw\nline'), 'raw\nline')
  assert.throws(() => unescapeJsonString('bad \\x escape'), /Character 5: \\x is not a JSON escape/)
  assert.throws(() => unescapeJsonString('end\\'), /single backslash/)
  for (const text of ['plain', 'quote " and \\ backslash', 'line\nbreak\ttab', 'émoji 😀 \u2028', '']) {
    assert.equal(unescapeJsonString(escapeJsonString(text)), text, JSON.stringify(text))
    assert.equal(unescapeJsonString(escapeJsonString(text, { ascii: true, quotes: true })), text)
  }
})

test('escape and unescape specs', () => {
  assert.equal(run(jsonEscape, 'a "b"').output, 'a \\"b\\"')
  assert.equal(run(jsonEscape, 'a', { quotes: true }).output, '"a"')
  const unescaped = run(jsonUnescape, jsonUnescape.input.sample)
  assert.deepEqual(JSON.parse(unescaped.output), { name: 'Ada', note: 'line one\nline two', city: 'Köln' })
  assert.match(unescaped.note, /shown formatted/)
  assert.equal(run(jsonUnescape, '{\\"a\\":1}', { pretty: false }).output, '{"a":1}')
  assert.equal(run(jsonUnescape, 'bad \\q').error, 'Character 5: \\q is not a JSON escape.')
  assert.equal(run(jsonEscaper, 'x', { mode: 'unescape' }).output, 'x')
})

test('flatten: a list of 150,000 records', () => {
  // stack.push(...list) used to overflow, which was reported as "nested too deeply".
  const input = JSON.stringify(Array.from({ length: 150000 }, (_, i) => ({ id: i, user: { name: `n${i}` } })))
  const result = run(jsonFlatten, input)
  assert.equal(result.error, undefined)
  const out = JSON.parse(result.output)
  assert.equal(out.length, 150000)
  assert.deepEqual(out[149999], { id: 149999, 'user.name': 'n149999' })
})
