import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseJson, printJson, formatJson, jsonFormatter, JsonSyntaxError, MAX_DEPTH } from './dev-web-json.js'
import { lineColumn, locate, describeChar, sizeChange, indentUnit } from './dev-web-common.js'
import { specValues } from '../util.js'

const run = (input, overrides = {}) => jsonFormatter.run(input, specValues(jsonFormatter, overrides))

function errorAt(text, options) {
  try {
    parseJson(text, options)
  } catch (e) {
    assert.ok(e instanceof JsonSyntaxError, `expected JsonSyntaxError, got ${e}`)
    return { message: e.message, ...lineColumn(text, e.offset) }
  }
  assert.fail(`expected an error for ${JSON.stringify(text)}`)
}

test('common helpers', () => {
  assert.deepEqual(lineColumn('ab\ncd\nef', 0), { line: 1, column: 1 })
  assert.deepEqual(lineColumn('ab\ncd\nef', 4), { line: 2, column: 2 })
  assert.deepEqual(lineColumn('ab\ncd\nef', 99), { line: 3, column: 3 })
  assert.equal(locate('a\nb', 2, 'oops'), 'Line 2, column 1: oops')
  assert.equal(describeChar('\u00A0'), 'a no-break space (U+00A0)')
  assert.equal(describeChar('x'), '"x"')
  assert.equal(describeChar(undefined), 'the end of the text')
  assert.equal(describeChar('\u0007'), 'control character U+0007')
  assert.equal(indentUnit('4'), '    ')
  assert.equal(indentUnit('tab'), '\t')
  assert.equal(sizeChange('aaaa', 'aa'), '4 B → 2 B (−50%)')
})

test('beautify with 2 and 4 spaces, tabs and minify', () => {
  const src = '{"a":1,"b":[true,false,null],"c":{"d":"e"},"e":[],"f":{}}'
  assert.equal(formatJson(src).output, '{\n  "a": 1,\n  "b": [\n    true,\n    false,\n    null\n  ],\n  "c": {\n    "d": "e"\n  },\n  "e": [],\n  "f": {}\n}')
  assert.equal(formatJson(src, { indent: '    ' }).output.split('\n')[1], '    "a": 1,')
  assert.equal(formatJson(src, { indent: '\t' }).output.split('\n')[3], '\t\ttrue,')
  assert.equal(formatJson(src, { indent: '' }).output, src)
  assert.equal(formatJson(' [ 1 , 2 ] ', { indent: '' }).output, '[1,2]')
  assert.equal(formatJson('"just a string"').output, '"just a string"')
  assert.equal(formatJson('  42 ').output, '42')
})

test('numbers and strings are printed exactly as written', () => {
  const src = '{"big":12345678901234567890,"dec":1.50,"exp":-2.5E+10,"esc":"caf\\u00e9 \\"q\\" \\/","emoji":"😀"}'
  const out = formatJson(src, { indent: '' }).output
  assert.equal(out, src)
  // JSON.parse would round the big number; we keep it.
  assert.ok(out.includes('12345678901234567890'))
  assert.notEqual(JSON.stringify(JSON.parse(src)), src)
})

test('the result is identical to JSON.parse for ordinary documents', () => {
  const doc = { a: [1, 2, { b: 'x y', c: [] }], d: { e: null, f: true, g: -0.25, h: 'línea\nnueva' }, '': 'empty key' }
  const out = formatJson(JSON.stringify(doc)).output
  assert.deepEqual(JSON.parse(out), doc)
  assert.equal(out, JSON.stringify(doc, null, 2))
})

test('sort keys is recursive and stable, and formatting is idempotent', () => {
  const src = '{"b":1,"a":{"z":1,"y":[{"d":1,"c":2}]},"B":2}'
  const sorted = formatJson(src, { indent: '', sortKeys: true }).output
  assert.equal(sorted, '{"B":2,"a":{"y":[{"c":2,"d":1}],"z":1},"b":1}')
  const pretty = formatJson(src).output
  assert.equal(formatJson(pretty).output, pretty)
  assert.equal(formatJson(formatJson(src, { indent: '' }).output, { indent: '' }).output, formatJson(src, { indent: '' }).output)
})

test('errors name the problem and its line and column', () => {
  assert.deepEqual(errorAt('{"a": 1,}'), { message: 'Remove this comma: JSON does not allow a comma before }.', line: 1, column: 8 })
  assert.equal(errorAt('[1,2,]').message, 'Remove this comma: JSON does not allow a comma before ].')
  assert.equal(errorAt("{'a': 1}").message, 'Property names must use double quotes, not single quotes.')
  assert.equal(errorAt('{a: 1}').message, 'Property names must be in double quotes: write "a".')
  assert.equal(errorAt('{"a" 1}').message, 'Expected ":" after the property name "a".')
  assert.deepEqual(errorAt('{\n  "a": 1\n  "b": 2\n}'), { message: 'A comma is missing between two properties.', line: 3, column: 3 })
  assert.equal(errorAt('{"a": 1').message, 'The JSON ends inside an object: a closing } is missing.')
  assert.equal(errorAt('[1, 2').message, 'The JSON ends inside an array: a closing ] is missing.')
  assert.equal(errorAt('{"a": True}').message, '"True" is not valid JSON: write true, false and null in lowercase.')
  assert.equal(errorAt('{"a": undefined}').message, 'undefined is not allowed in JSON. Use null or a number instead.')
  assert.equal(errorAt('[NaN]').message, 'NaN is not allowed in JSON. Use null or a number instead.')
  assert.equal(errorAt('[01]').message, 'Numbers cannot start with a zero unless they are 0 or a decimal like 0.5.')
  assert.equal(errorAt('[1.]').message, 'A decimal point must be followed by digits (write 1.0, not 1.).')
  assert.equal(errorAt('[.5]').message, 'Numbers must start with a digit or a minus sign (write 0.5, not .5 or +5).')
  assert.equal(errorAt('["a\\x"]').message, '"\\x" is not a valid escape in JSON. Use \\" \\\\ \\/ \\b \\f \\n \\r \\t or \\uXXXX.')
  assert.equal(errorAt('["a\\u12"]').message, 'A \\u escape needs exactly four hexadecimal digits, like \\u00e9.')
  assert.deepEqual(errorAt('["line\nbreak"]'), { message: 'A string is not closed before the end of the line (or contains a line break: write it as \\n).', line: 1, column: 7 })
  assert.equal(errorAt('["tab\there"]').message, 'Strings cannot contain a tab; write it as an escape such as \\t.')
  assert.equal(errorAt('["open').message, 'A string is never closed: a double quote " is missing.')
  assert.equal(errorAt('{"a":1}{"b":2}').message, 'Unexpected text after the end of the JSON: only one top-level value is allowed (wrap several in [ ]).')
  assert.equal(errorAt('{"a":\u00A01}').message, 'Unexpected a no-break space (U+00A0).')
  assert.equal(errorAt('').message, 'There is no JSON here: the input is empty or only whitespace.')
  assert.equal(errorAt('   \n ').message, 'There is no JSON here: the input is empty or only whitespace.')
  assert.equal(errorAt('// hi\n{}').message, 'Comments are not allowed in JSON. Turn on "Allow comments" to accept JSONC.')
  assert.equal(errorAt('Hello world 123').message, 'Unexpected text "Hello". Text values must be in double quotes.')
  assert.equal(errorAt("['a']").message, 'Strings must use double quotes ("like this"), not single quotes.')
})

test('JSONC: comments and trailing commas are accepted and removed', () => {
  const src = '// settings\n{\n  /* compiler */ "strict": true, // on\n  "paths": ["a", "b",],\n}\n'
  const { output, stats } = formatJson(src, { allowComments: true })
  assert.equal(output, '{\n  "strict": true,\n  "paths": [\n    "a",\n    "b"\n  ]\n}')
  assert.equal(stats.comments, 3)
  assert.throws(() => parseJson('{"a": 1 /* open', { allowComments: true }), /never closed/)
})

test('a byte order mark at the start is ignored', () => {
  assert.equal(formatJson('\uFEFF{"a":1}', { indent: '' }).output, '{"a":1}')
})

test('deep nesting gives an error instead of a stack overflow', () => {
  const deep = '['.repeat(100000)
  assert.match(errorAt(deep).message, /Nesting deeper than 1,000 levels/)
  const ok = '['.repeat(MAX_DEPTH) + ']'.repeat(MAX_DEPTH)
  assert.equal(formatJson(ok, { indent: '' }).output, ok)
})

test('long input is handled quickly', () => {
  const big = JSON.stringify(Array.from({ length: 20000 }, (_, i) => ({ id: i, name: `item ${i}`, tags: ['a', 'b'], score: i / 7 })))
  const start = Date.now()
  const { output } = formatJson(big)
  assert.ok(Date.now() - start < 3000)
  assert.deepEqual(JSON.parse(output), JSON.parse(big))
})

test('the spec reports stats, duplicates and errors', () => {
  const ok = run('{"a":1,"b":{"c":[1,2]}}')
  assert.equal(ok.error, undefined)
  // Two objects, one array, three keys; the array sits three levels deep.
  assert.deepEqual(ok.stats.slice(0, 5).map(s => s.value), ['Yes', '2', '1', '3', '3'])
  const dup = run('{\n"id": 1,\n"id": 2\n}')
  assert.match(dup.note, /"id" \(line 3, column 1\)/)
  assert.equal(run('{"a":1,}').error, 'Line 1, column 7: Remove this comma: JSON does not allow a comma before }.')
  assert.equal(run('{"b":2,"a":1}', { mode: 'minify', sortKeys: true }).output, '{"a":1,"b":2}')
  assert.equal(run('[1]', { indent: '4' }).output, '[\n    1\n]')
  assert.match(run('{"a":1 // c\n}', { allowComments: true }).note, /1 comment removed/)
  const sample = run(jsonFormatter.input.sample)
  assert.ok(sample.output.includes('"bigId": 12345678901234567890'))
  assert.ok(sample.output.includes('"ratio": 1.50'))
  assert.equal(printJson(parseJson(sample.output).tree, { indent: '  ' }), sample.output)
})
