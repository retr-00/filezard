import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseJsonAst, astToValue, printJson, keyComparer, codeFrame, locate, parseJson, parseJsonLines, isUnsafeNumber,
  countUnsafeNumbers, unsafeNote, JsonError, guardDepth, jsonType,
} from './json-core.js'

const errorOf = (text, options) => {
  try {
    parseJsonAst(text, options)
  } catch (e) {
    assert.ok(e instanceof JsonError, `expected a JsonError, got ${e}`)
    return e
  }
  assert.fail(`no error for ${JSON.stringify(text)}`)
}

test('parses values with positions', () => {
  const text = '{"a": [1, -2.5e3, "x\\n\\u00e9"], "b": {"c": null, "d": true}}'
  const { ast, warnings } = parseJsonAst(text)
  assert.deepEqual(astToValue(ast), JSON.parse(text))
  assert.deepEqual(warnings, [])
  assert.equal(ast.members[0].key, 'a')
  assert.equal(text.slice(ast.members[0].keyStart, ast.members[0].keyEnd), '"a"')
  assert.equal(ast.members[0].value.items[1].raw, '-2.5e3')
  assert.deepEqual(astToValue(parseJsonAst('\uFEFF[1]').ast), [1], 'a byte order mark is skipped')
  for (const sample of ['0', '"x"', 'true', 'null', '[]', '{}', '[[[]]]', '-0.0e-0', '"\\/\\b\\f\\r\\t"']) {
    assert.deepEqual(astToValue(parseJsonAst(sample).ast), JSON.parse(sample), sample)
  }
})

test('explains common mistakes with line and column', () => {
  const cases = [
    ['{"a": 1,}', 1, 8, /Remove this comma/],
    ['[1, 2,]', 1, 6, /Remove this comma/],
    ["{'a': 1}", 1, 2, /Property names must use double quotes/],
    ['{"a": \'x\'}', 1, 7, /Text values must use double quotes/],
    ['{a: 1}', 1, 2, /write "a" instead of a/],
    ['{"a": 1 "b": 2}', 1, 9, /comma is missing between two properties/],
    ['{"a" 1}', 1, 6, /colon \(:\) is missing after the property name "a"/],
    ['[1 2]', 1, 4, /Is a comma missing/],
    ['{"a": NaN}', 1, 7, /NaN is not allowed/],
    ['[undefined]', 1, 2, /undefined is not allowed/],
    ['{"a": True}', 1, 7, /lowercase/],
    ['[007]', 1, 2, /cannot start with 0/],
    ['[0x1F]', 1, 2, /Hexadecimal/],
    ['[1.]', 1, 4, /decimal point must be followed by digits/],
    ['["a\nb"]', 1, 4, /cannot contain a line break/],
    ['["a\\x"]', 1, 4, /\\x is not a valid escape/],
    ['["\\u12"]', 1, 3, /four hexadecimal digits/],
    ['// note\n{}', 1, 1, /Comments are not allowed/],
    ['{\n  "a": [1, 2\n}', 3, 1, /This \} does not match: the list needs a closing \] first/],
    ['[1 2]', 1, 4, /Expected a comma or \] after a list item/],
    ['{\n  "a": {\n', 3, 1, /object opened on line 2 needs a closing \}/],
    ['["open', 1, 2, /never closed/],
    ['{} {}', 1, 4, /more after the end of the JSON/],
    ['{"a":1},{"b":2}', 1, 8, /more after the end of the JSON/],
    ['[1] x', 1, 5, /Unexpected “x” after the end/],
    ['', 1, 1, /empty/],
    ['   ', 1, 1, /empty/],
    ['[,1]', 1, 2, /extra comma/],
    ['{"a":}', 1, 6, /value is missing before \}/],
    ['{“a”: 1}', 1, 2, /curly quote/],
    ['[1,\u00A02]', 1, 4, /no-break space \(U\+00A0\)/],
  ]
  for (const [text, line, column, pattern] of cases) {
    const e = errorOf(text)
    assert.match(e.reason, pattern, `${JSON.stringify(text)} → ${e.reason}`)
    assert.deepEqual([e.line, e.column], [line, column], `${JSON.stringify(text)} → ${e.describe()}`)
  }
  assert.match(errorOf('{"a": 1,}').describe(), /^Line 1, column 8: /)
})

test('JSONC mode accepts comments and trailing commas', () => {
  const text = '{\n  // name\n  "a": 1, /* block */\n  "b": [1, 2,],\n}'
  assert.deepEqual(astToValue(parseJsonAst(text, { comments: true, trailingCommas: true }).ast), { a: 1, b: [1, 2] })
  assert.match(errorOf('/* open', { comments: true }).reason, /never closed with \*\//)
})

test('warns about repeated names and numbers that lose digits', () => {
  const { ast, warnings } = parseJsonAst('{"id": 12345678901234567890, "x": 1, "x": 2, "pi": 3.14159265358979323846}')
  assert.deepEqual(warnings.map(w => w.type), ['number', 'duplicate', 'number'])
  assert.equal(warnings[1].key, 'x')
  assert.deepEqual(astToValue(ast).x, 2, 'the last repeated name wins, as in JSON.parse')
  assert.equal(isUnsafeNumber('9007199254740991'), false)
  assert.equal(isUnsafeNumber('9007199254740993'), true)
  assert.equal(isUnsafeNumber('0.1'), false)
  assert.equal(isUnsafeNumber('1.000000000000000000'), false, 'trailing zeros are not lost digits')
  assert.deepEqual(countUnsafeNumbers('{"a": "12345678901234567890"}'), { count: 0, example: '' }, 'digits inside strings are fine')
  assert.deepEqual(countUnsafeNumbers('[12345678901234567890]'), { count: 1, example: '12345678901234567890' })
  assert.match(unsafeNote({ count: 1, example: '12345678901234567890' }), /1 number has more digits/)
})

test('unsafe keys become ordinary properties', () => {
  const value = astToValue(parseJsonAst('{"__proto__": {"polluted": true}, "constructor": 1}').ast)
  assert.equal(Object.prototype.hasOwnProperty.call(value, '__proto__'), true)
  assert.equal(Object.getPrototypeOf(value), Object.prototype)
  assert.equal({}.polluted, undefined)
})

test('printing keeps numbers and escapes exactly', () => {
  const text = '{"z": 12345678901234567890, "a": "caf\\u00e9 \\"q\\"", "m": [1.50, {"y": 1, "b": 2}], "e": {}, "l": []}'
  const { ast } = parseJsonAst(text)
  assert.equal(printJson(ast, text, { indent: '' }), '{"z":12345678901234567890,"a":"caf\\u00e9 \\"q\\"","m":[1.50,{"y":1,"b":2}],"e":{},"l":[]}')
  assert.equal(printJson(ast, text, { indent: '  ', sortKeys: keyComparer() }), [
    '{',
    '  "a": "caf\\u00e9 \\"q\\"",',
    '  "e": {},',
    '  "l": [],',
    '  "m": [',
    '    1.50,',
    '    {',
    '      "b": 2,',
    '      "y": 1',
    '    }',
    '  ],',
    '  "z": 12345678901234567890',
    '}',
  ].join('\n'))
  const top = printJson(ast, text, { indent: '', sortKeys: keyComparer(), sortDepth: 1 })
  assert.equal(top, '{"a":"caf\\u00e9 \\"q\\"","e":{},"l":[],"m":[1.50,{"y":1,"b":2}],"z":12345678901234567890}')
  const arrays = parseJsonAst('[10, 9, 1.5]')
  assert.equal(printJson(arrays.ast, '[10, 9, 1.5]', { indent: '', sortArrays: true }), '[1.5,9,10]')
})

test('key comparers', () => {
  const keys = ['b', 'a10', 'A2', 'a2', 'B']
  assert.deepEqual([...keys].sort(keyComparer('alpha')), ['A2', 'a2', 'a10', 'B', 'b'])
  assert.deepEqual([...keys].sort(keyComparer('code')), ['A2', 'B', 'a10', 'a2', 'b'])
  assert.deepEqual([...keys].sort(keyComparer('alpha', true)), ['b', 'B', 'a10', 'a2', 'A2'])
})

test('code frames point at the problem', () => {
  const text = '{\n  "a": 1,\n  "b": 2,\n}'
  const e = errorOf(text)
  assert.equal(codeFrame(text, e.offset), [
    '  1 | {',
    '  2 |   "a": 1,',
    '> 3 |   "b": 2,',
    '    |         ^',
    '  4 | }',
  ].join('\n'))
  assert.deepEqual(locate('a\r\nb\rc\nd', 7), { line: 4, column: 1 })
  const long = `[${'1,'.repeat(200)}x]`
  const wide = codeFrame(long, long.indexOf('x'), { width: 40 }).split('\n')
  assert.ok(wide[0].length < 60 && wide[0].startsWith('> 1 | …') && wide[0].endsWith('x]'), wide[0])
  assert.equal(wide[1].indexOf('^') - wide[0].indexOf('x'), 0, 'the caret sits under the cut-down line')
})

test('parseJson fast path, JSON Lines and errors', () => {
  assert.deepEqual(parseJson('{"a":[1,2]}').value, { a: [1, 2] })
  assert.deepEqual(parseJson('\uFEFF{"a":1}').value, { a: 1 })
  assert.deepEqual(parseJson('  '), { error: 'The input is empty.' })
  const bad = parseJson('{"a": 1,}')
  assert.equal(bad.error, 'Line 1, column 8: Remove this comma: JSON does not allow a comma before }.')
  assert.deepEqual(parseJson('{"a":1}\n{"a":2}\n', { lines: true }).value, [{ a: 1 }, { a: 2 }])
  assert.match(parseJson('{"a":1}\n{"a":2}\n').error, /more after the end/)
  assert.match(parseJson('{"a":1}\n{"a":}\n', { lines: true }).error, /^Line 2, column 6: /)
  assert.equal(parseJsonLines('{"a":1}'), null, 'one line is not JSON Lines')
  assert.deepEqual(parseJson('{"a": 1, // x\n}', { comments: true }).value, { a: 1 })
  assert.equal(parseJson('[12345678901234567890]').unsafe.count, 1)
})

test('depth limits and helpers', () => {
  const deep = `${'['.repeat(1001)}${']'.repeat(1001)}`
  assert.match(errorOf(deep).reason, /nested more than 1,000 levels/)
  assert.deepEqual(guardDepth(() => { throw new RangeError('Maximum call stack size exceeded') }), { error: 'The JSON is nested too deeply to process here.' })
  assert.equal(guardDepth(() => 5), 5)
  assert.equal(jsonType([]), 'list')
  assert.equal(jsonType(null), 'null')
  assert.equal(jsonType('x'), 'text')
  assert.equal(jsonType({}), 'object')
})

test('parsing stays fast on large and hostile input', () => {
  const big = JSON.stringify(Array.from({ length: 20000 }, (_, i) => ({ id: i, name: `item ${i}`, tags: ['a', 'b'], price: i / 7 })))
  let started = Date.now()
  const { ast } = parseJsonAst(big)
  assert.equal(printJson(ast, big, { indent: '' }), big)
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`)
  started = Date.now()
  errorOf(`[${'"a",'.repeat(50000)}`)
  errorOf(`{"a":${'1'.repeat(100000)}`)
  assert.ok(Date.now() - started < 3000)
})
