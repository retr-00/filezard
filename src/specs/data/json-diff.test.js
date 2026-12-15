import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deepEqual, canonical, alignLists, diffJson, displayPath, jsonPointer, toJsonPatch, applyJsonPatch, summarize } from './json-diff.js'

const brief = changes => changes.map(c => [c.type, displayPath(c.path), c.before, c.after].filter(v => v !== undefined))

test('equality and canonical form ignore key order', () => {
  assert.equal(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }), true)
  assert.equal(deepEqual([1, 2], [2, 1]), false)
  assert.equal(deepEqual({ a: undefined }, {}), false)
  assert.equal(canonical({ b: 1, a: [true, null] }), '{"a":[true,null],"b":1}')
})

test('objects: added, removed and changed keys', () => {
  const a = { name: 'Ada', age: 36, address: { city: 'London', zip: 'N1' }, tags: ['x'] }
  const b = { name: 'Ada', age: 37, address: { city: 'Paris' }, tags: ['x'], email: 'ada@example.com' }
  assert.deepEqual(brief(diffJson(a, b)), [
    ['changed', '$.age', 36, 37],
    ['changed', '$.address.city', 'London', 'Paris'],
    ['removed', '$.address.zip', 'N1'],
    ['added', '$.email', 'ada@example.com'],
  ])
  assert.deepEqual(diffJson({ a: 1 }, { a: 1 }), [])
  assert.deepEqual(brief(diffJson({ a: [1] }, { a: { 0: 1 } })), [['changed', '$.a', [1], { 0: 1 }]])
  assert.deepEqual(brief(diffJson(1, '1')), [['changed', '$', 1, '1']])
  assert.deepEqual(brief(diffJson({ 'odd key': 1 }, { 'odd key': 2 })), [['changed', '$["odd key"]', 1, 2]])
})

test('lists are aligned, not compared position by position', () => {
  assert.deepEqual(brief(diffJson(['a', 'b', 'c'], ['x', 'a', 'b', 'c'])), [['added', '$[0]', 'x']])
  assert.deepEqual(brief(diffJson(['a', 'b', 'c'], ['a', 'c'])), [['removed', '$[1]', 'b']])
  assert.deepEqual(brief(diffJson(['a', 'b', 'c'], ['a', 'B', 'c'])), [['changed', '$[1]', 'b', 'B']])
  const people = diffJson([{ id: 1, n: 'Ada' }, { id: 2, n: 'Bob' }], [{ id: 1, n: 'Ada' }, { id: 2, n: 'Rob' }, { id: 3, n: 'Cy' }])
  assert.deepEqual(brief(people), [['changed', '$[1].n', 'Bob', 'Rob'], ['added', '$[2]', { id: 3, n: 'Cy' }]])
  assert.deepEqual(alignLists([1, 2], [2]).map(o => o.op), ['remove', 'same'])
})

test('lists compared ignoring order', () => {
  assert.deepEqual(diffJson([1, 2, 3], [3, 1, 2], { arrays: 'unordered' }), [])
  assert.deepEqual(brief(diffJson([1, 2, 2], [2, 3], { arrays: 'unordered' })), [['removed', '$[0]', 1], ['removed', '$[2]', 2], ['added', '$[1]', 3]])
})

test('pointers and paths', () => {
  assert.equal(jsonPointer(['a/b', 'm~n', 0]), '/a~1b/m~0n/0')
  assert.equal(jsonPointer([]), '')
  assert.equal(displayPath(['items', 2, 'name']), '$.items[2].name')
})

test('JSON Patch turns the first document into the second', () => {
  const cases = [
    [{ a: 1, b: { c: [1, 2] } }, { a: 2, b: { c: [1, 2, 3] }, d: null }],
    [{ list: ['a', 'b', 'c'] }, { list: ['x', 'a', 'c'] }],
    [{ list: [1, 2, 3, 4] }, { list: [1, 2] }],
    [[{ id: 1 }, { id: 2 }], [{ id: 1, x: true }, { id: 2 }]],
    [{ 'a/b': { '~': 1 } }, { 'a/b': { '~': 2 } }],
    [{ a: 1 }, [1, 2]],
    [{ keep: 1, drop: 2 }, { keep: 1 }],
  ]
  for (const [a, b] of cases) {
    const patch = toJsonPatch(a, b)
    assert.deepEqual(applyJsonPatch(a, patch), b, JSON.stringify(patch))
  }
  assert.deepEqual(toJsonPatch({ l: [1] }, { l: [1, 2] }), [{ op: 'add', path: '/l/1', value: 2 }])
  assert.deepEqual(toJsonPatch({ l: [1, 2, 3] }, { l: [1] }), [{ op: 'remove', path: '/l/2' }, { op: 'remove', path: '/l/1' }])
  assert.deepEqual(toJsonPatch({ l: ['a', 'b'] }, { l: ['b', 'a', 'c'] }), [{ op: 'replace', path: '/l', value: ['b', 'a', 'c'] }])
  assert.deepEqual(toJsonPatch([3, 1], [1, 3], { arrays: 'unordered' }), [{ op: 'replace', path: '', value: [1, 3] }])
  assert.deepEqual(summarize(diffJson({ a: 1, b: 2 }, { b: 3, c: 4 })), { added: 1, removed: 1, changed: 1 })
})

test('large lists stay fast', () => {
  const a = Array.from({ length: 1500 }, (_, i) => ({ id: i, v: i % 7 }))
  const b = a.map(o => (o.id === 700 ? { ...o, v: 99 } : o))
  b.splice(10, 0, { id: -1, v: 0 })
  const started = Date.now()
  const changes = diffJson(a, b)
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`)
  assert.deepEqual(brief(changes), [['added', '$[10]', { id: -1, v: 0 }], ['changed', '$[701].v', 0, 99]])
  const big = Array.from({ length: 3000 }, (_, i) => i)
  assert.deepEqual(brief(diffJson(big, big.map(v => (v === 5 ? -5 : v)))), [['changed', '$[5]', 5, -5]], 'very long lists compare by position')
  assert.deepEqual(brief(diffJson(big, [...big, 3000])), [['added', '$[3000]', 3000]])
})
