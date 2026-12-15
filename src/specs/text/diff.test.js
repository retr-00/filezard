import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linesOf, compareLines, collapseRows, compareInline, unifiedPatch, percent } from './diff.js'

test('linesOf ignores one final line break and handles every line ending', () => {
  assert.deepEqual(linesOf(''), [])
  assert.deepEqual(linesOf('a\nb\n'), ['a', 'b'])
  assert.deepEqual(linesOf('a\r\nb\rc'), ['a', 'b', 'c'])
  assert.deepEqual(linesOf('a\n\n'), ['a', ''])
})

test('compareLines rows, numbering and pairing', () => {
  const { rows, stats } = compareLines('one\ntwo\nthree\nfour\n', 'one\ntwo 2\nthree\nfive\nsix\n')
  assert.deepEqual(rows.map(r => [r.type, r.oldNo, r.newNo, r.text]), [
    ['same', 1, 1, 'one'],
    ['removed', 2, null, 'two'],
    ['added', null, 2, 'two 2'],
    ['same', 3, 3, 'three'],
    ['removed', 4, null, 'four'],
    ['added', null, 4, 'five'],
    ['added', null, 5, 'six'],
  ])
  // "two" → "two 2": only the added " 2" is marked on the new line.
  assert.deepEqual(rows[2].parts, [{ value: 'two', changed: false }, { value: ' 2', changed: true }])
  assert.deepEqual(rows[1].parts, [{ value: 'two', changed: false }])
  assert.equal(rows[6].parts, undefined, 'an extra added line has no counterpart')
  assert.deepEqual({ added: stats.added, removed: stats.removed, same: stats.same }, { added: 3, removed: 2, same: 2 })
  assert.equal(percent(stats.similarity), '44.4%')
})

test('compareLines options', () => {
  assert.equal(compareLines('Hello\nWorld', 'hello\nworld', { ignoreCase: true }).stats.similarity, 1)
  assert.equal(compareLines('a  b\n c', 'a b\nc ', { ignoreWhitespace: true }).stats.similarity, 1)
  assert.equal(compareLines('a\r\nb\r\n', 'a\nb').stats.similarity, 1, 'line endings do not count as changes')
  assert.equal(compareLines('', '').stats.similarity, 1)
  assert.deepEqual(compareLines('', 'new').rows.map(r => r.type), ['added'])
  assert.deepEqual(compareLines('old', '').rows.map(r => r.type), ['removed'])
})

test('collapseRows keeps context around changes', () => {
  const a = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n')
  const b = a.replace('line 10', 'line ten')
  const rows = collapseRows(compareLines(a, b).rows, 2)
  assert.deepEqual(rows.map(r => (r.type === 'skip' ? `skip ${r.count}` : `${r.type} ${r.text}`)), [
    'skip 7', 'same line 8', 'same line 9', 'removed line 10', 'added line ten', 'same line 11', 'same line 12', 'skip 8',
  ])
  assert.deepEqual(collapseRows([]), [])
})

test('compareInline by words and characters', () => {
  const words = compareInline('the cat sat', 'the dog sat down')
  assert.deepEqual(words.parts.map(p => [p.value, p.added, p.removed]), [
    ['the ', false, false], ['cat', false, true], ['dog', true, false], [' sat', false, false], [' down', true, false],
  ])
  assert.deepEqual({ added: words.stats.added, removed: words.stats.removed, same: words.stats.same }, { added: 2, removed: 1, same: 2 })
  const chars = compareInline('colour', 'color', { mode: 'chars' })
  assert.deepEqual(chars.parts.map(p => [p.value, p.removed]), [['colo', false], ['u', true], ['r', false]])
  assert.equal(chars.stats.removed, 1)
  assert.equal(compareInline('Cat', 'cat', { mode: 'chars', ignoreCase: true }).stats.similarity, 1)
})

test('unifiedPatch', () => {
  const patch = unifiedPatch('a\nb\n', 'a\nc\n')
  assert.match(patch, /--- original\.txt/)
  assert.match(patch, /\+\+\+ changed\.txt/)
  assert.match(patch, /@@ -1,2 \+1,2 @@\n a\n-b\n\+c/)
})

test('large but similar inputs compare quickly', () => {
  const a = Array.from({ length: 20000 }, (_, i) => `row ${i}`).join('\n')
  const b = a.replace('row 10000', 'row ten thousand')
  const started = Date.now()
  const { stats } = compareLines(a, b)
  assert.equal(stats.added, 1)
  assert.ok(Date.now() - started < 3000)
})
