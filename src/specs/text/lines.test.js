import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  sortLines, dedupeLines, reverseText, removeEmpty, randomInt, shuffle, addLineNumbers, removeLineNumbers,
  sortLinesSpec, removeDuplicateLines, reverseLines, removeEmptyLines, shuffleLines, lineNumbers,
} from './lines.js'
import { optionDefaults, splitLines, joinLines } from './spec-utils.js'

const run = (spec, input, overrides = {}) => {
  const result = spec.run(input, { ...optionDefaults(spec.options), ...overrides })
  return typeof result === 'string' ? result : result.output
}

test('splitLines and joinLines round-trip line endings', () => {
  for (const text of ['a\nb', 'a\nb\n', 'a\r\nb\r\n', 'a\rb', '', '\n', 'x']) {
    const { lines, eol, trailing } = splitLines(text)
    assert.equal(joinLines(lines, eol, trailing), text, JSON.stringify(text))
  }
  assert.deepEqual(splitLines('a\r\nb\nc\r\n'), { lines: ['a', 'b', 'c'], eol: '\r\n', trailing: true })
})

test('sortLines', () => {
  assert.deepEqual(sortLines(['banana', 'Apple', 'cherry', 'apple']), ['Apple', 'apple', 'banana', 'cherry'])
  assert.deepEqual(sortLines(['b', 'a', 'c'], { descending: true }), ['c', 'b', 'a'])
  assert.deepEqual(sortLines(['Item 10', 'Item 2', 'Item 1']), ['Item 1', 'Item 10', 'Item 2'])
  assert.deepEqual(sortLines(['Item 10', 'Item 2', 'Item 1'], { by: 'natural' }), ['Item 1', 'Item 2', 'Item 10'])
  assert.deepEqual(sortLines(['ccc', 'a', 'bb'], { by: 'length' }), ['a', 'bb', 'ccc'])
  assert.deepEqual(sortLines(['x 10', 'no number', 'y -2', 'z 3.5'], { by: 'numeric' }), ['y -2', 'z 3.5', 'x 10', 'no number'])
  assert.deepEqual(sortLines(['  b', 'a'], { trim: true }), ['a', '  b'])
  assert.deepEqual(sortLines(['b', 'B', 'a'], { caseSensitive: true }), ['a', 'B', 'b'])
})

test('sort lines spec drops empty lines and keeps CRLF', () => {
  assert.equal(run(sortLinesSpec, 'b\r\n\r\na\r\n'), 'a\r\nb\r\n')
  assert.equal(run(sortLinesSpec, 'b\na\nb', { dedupe: true }), 'a\nb')
  assert.equal(run(sortLinesSpec, ''), '')
})

test('dedupeLines modes', () => {
  const lines = ['a', 'b', 'A', 'a', '', 'c', 'b', '', ' c ']
  assert.deepEqual(dedupeLines(lines).lines, ['a', 'b', 'A', '', 'c', ''])
  assert.deepEqual(dedupeLines(lines, { caseSensitive: false }).lines, ['a', 'b', '', 'c', ''])
  assert.deepEqual(dedupeLines(lines, { trim: false }).lines, ['a', 'b', 'A', '', 'c', '', ' c '])
  assert.deepEqual(dedupeLines(lines, { mode: 'last' }).lines, ['A', 'a', '', 'b', '', ' c '])
  assert.deepEqual(dedupeLines(lines, { mode: 'repeats' }).lines, ['a', 'b', 'c'])
  assert.deepEqual(dedupeLines(lines, { mode: 'single' }).lines, ['A'])
  assert.deepEqual(dedupeLines(lines, { includeBlank: true }).lines, ['a', 'b', 'A', '', 'c'])
  assert.equal(dedupeLines(lines).duplicates, 3)
})

test('remove duplicate lines spec', () => {
  assert.equal(run(removeDuplicateLines, 'x\ny\nx\n'), 'x\ny\n')
  assert.equal(run(removeDuplicateLines, 'x\r\nX\r\nx', { caseSensitive: false }), 'x')
  assert.equal(run(removeDuplicateLines, ''), '')
})

test('reverse', () => {
  assert.equal(reverseText('a\nb\nc\n'), 'c\nb\na\n')
  assert.equal(reverseText('one two  three', 'words'), 'three  two one')
  assert.equal(reverseText('abc 👋🏽\nxy', 'chars'), '👋🏽 cba\nyx')
  assert.equal(run(reverseLines, 'a\r\nb'), 'b\r\na')
})

test('remove empty lines', () => {
  assert.deepEqual(removeEmpty(['a', '', ' ', 'b']), ['a', 'b'])
  assert.deepEqual(removeEmpty(['a', '', ' ', 'b'], { whitespace: false }), ['a', ' ', 'b'])
  assert.deepEqual(removeEmpty(['', 'a', '', '', 'b', '', ''], { keepOne: true }), ['a', '', 'b'])
  assert.equal(run(removeEmptyLines, 'a\n\n\nb\n'), 'a\nb\n')
  assert.equal(run(removeEmptyLines, '\n\n'), '')
})

test('randomInt is unbiased: values above the cut-off are rejected', () => {
  // For n = 3 the cut-off is 2^32 - (2^32 % 3) = 4294967295; 4294967295 itself must be rejected.
  const values = [4294967295, 4294967294, 7]
  const fake = buffer => { buffer[0] = values.shift() }
  assert.equal(randomInt(3, fake), 4294967294 % 3)
  assert.deepEqual(values, [7])
  assert.throws(() => randomInt(0))
  for (let i = 0; i < 200; i++) {
    const n = randomInt(5)
    assert.ok(n >= 0 && n < 5 && Number.isInteger(n))
  }
})

test('shuffle is a permutation and follows the random source', () => {
  const items = ['a', 'b', 'c', 'd']
  // random always picks 0: i=3 swaps with 0, i=2 with 0, i=1 with 0.
  assert.deepEqual(shuffle(items, () => 0), ['b', 'c', 'd', 'a'])
  // random always picks i: nothing moves.
  assert.deepEqual(shuffle(items, n => n - 1), items)
  const shuffled = shuffle(Array.from({ length: 100 }, (_, i) => i))
  assert.deepEqual([...shuffled].sort((a, b) => a - b), Array.from({ length: 100 }, (_, i) => i))
  assert.deepEqual(items, ['a', 'b', 'c', 'd'], 'input is not changed')
})

test('shuffle lines spec', () => {
  const out = run(shuffleLines, 'a\nb\n\nc\n')
  assert.deepEqual(out.split('\n').filter(Boolean).sort(), ['a', 'b', 'c'])
  assert.ok(out.endsWith('\n'))
  assert.equal(shuffleLines.live, false)
  assert.equal(shuffleLines.run('  ', { dropEmpty: true }).output, '')
})

test('line numbers', () => {
  assert.deepEqual(addLineNumbers(['a', 'b']), ['1. a', '2. b'])
  assert.deepEqual(addLineNumbers(['a', '', 'b'], { skipEmpty: true, separator: 'paren' }), ['1) a', '', '2) b'])
  assert.deepEqual(addLineNumbers(Array(10).fill('x'), { pad: 'zeros' }).slice(0, 2), ['01. x', '02. x'])
  assert.deepEqual(addLineNumbers(['a', 'b'], { start: 9, pad: 'spaces', separator: 'colon' }), [' 9: a', '10: b'])
  assert.deepEqual(addLineNumbers(['a', 'b'], { start: 10, step: 10, separator: 'tab' }), ['10\ta', '20\tb'])
  assert.deepEqual(removeLineNumbers(['1. a', '  2) b', '3: c', '4 | d', '5\te', '6 - f', '2024 was good', '3.14 is pi', 'plain']),
    ['a', 'b', 'c', 'd', 'e', 'f', '2024 was good', '3.14 is pi', 'plain'])
  assert.equal(run(lineNumbers, 'a\r\nb\r\n'), '1. a\r\n2. b\r\n')
  assert.equal(run(lineNumbers, '1. a\n2. b', { mode: 'remove' }), 'a\nb')
  assert.equal(run(lineNumbers, 'a\nb', { start: '', step: '' }), '1. a\n2. b')
})
