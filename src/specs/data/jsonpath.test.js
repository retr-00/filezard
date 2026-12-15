import { test } from 'node:test'
import assert from 'node:assert/strict'
import { queryJsonPath, parseJsonPath, sliceIndices, normalizedPath, jsonPathTester, JsonPathError } from './jsonpath.js'
import { specValues } from '../util.js'

const DATA = JSON.parse(jsonPathTester.input.sample)
const values = expr => queryJsonPath(DATA, expr).map(m => m.value)

test('steps, wildcards, descendants, indexes, slices and unions', () => {
  assert.deepEqual(values('$.shop.name'), ['Corner Supplies'])
  assert.deepEqual(values("$['shop']['address']['city']"), ['Leeds'])
  assert.deepEqual(values('shop.name'), ['Corner Supplies'], '$ is optional')
  assert.deepEqual(values('$..price'), [4.5, 24.99, 6, 39.95])
  assert.deepEqual(values('$.shop.address.*'), ['Leeds', 'LS1 4AP'])
  assert.deepEqual(values('$.shop.products[-1].name'), ['Backpack'])
  assert.deepEqual(values('$.shop.products[0:2].name'), ['Notebook', 'Desk lamp'])
  assert.deepEqual(values('$.shop.products[::2].name'), ['Notebook', 'Pencil set'])
  assert.deepEqual(values('$.shop.products[::-1].name'), ['Backpack', 'Pencil set', 'Desk lamp', 'Notebook'])
  assert.deepEqual(values('$.shop.products[0,2].name'), ['Notebook', 'Pencil set'])
  assert.deepEqual(values('$.shop.products[*].tags[0]'), ['paper', 'light', 'bags'])
  assert.deepEqual(values('$..tags[*]'), ['paper', 'light', 'office', 'bags'])
  assert.deepEqual(values('$.missing'), [])
  assert.deepEqual(values('$'), [DATA])
  assert.equal(values('$..*').length, 29, 'every node below the root')
})

test('filters', () => {
  assert.deepEqual(values('$.shop.products[?(@.price < 20)].name'), ['Notebook', 'Pencil set'])
  assert.deepEqual(values('$.shop.products[?(@.stock == 0)].name'), ['Pencil set'])
  assert.deepEqual(values('$.shop.products[?@.tags && @.price > 20].name'), ['Desk lamp', 'Backpack'])
  assert.deepEqual(values('$.shop.products[?(!@.tags)].name'), ['Pencil set'])
  assert.deepEqual(values("$.shop.products[?(@.name == 'Notebook' || @.price >= 39)].name"), ['Notebook', 'Backpack'])
  assert.deepEqual(values('$..products[?(length(@.tags) > 1)].name'), ['Desk lamp'])
  assert.deepEqual(values('$.shop.products[?(@.tags[0] == "bags")].price'), [39.95])
  assert.deepEqual(values('$.shop.products[?(@.price > 5 && (@.stock < 10 || @.stock > 100))].name'), ['Desk lamp', 'Pencil set'])
  assert.deepEqual(values('$.shop.products[?((@.price > 5 && @.stock < 10) || @.stock > 100)].name'), ['Notebook', 'Desk lamp', 'Pencil set'])
  assert.deepEqual(queryJsonPath({ limit: 10, items: [{ p: 5 }, { p: 15 }] }, '$.items[?(@.p < $.limit)].p').map(m => m.value), [5])
  assert.throws(() => queryJsonPath({ a: [] }, '$.a[?(@.x == {"y":1})]'), /Unexpected “\{” in the filter/, 'object literals are not part of the syntax')
  assert.deepEqual(queryJsonPath([1, '1', null, true], '$[?(@ == 1)]').map(m => m.value), [1], 'no type juggling')
  assert.deepEqual(queryJsonPath([3, 1, 2], '$[?(@ >= 2)]').map(m => m.value), [3, 2])
})

test('paths and slices', () => {
  assert.deepEqual(queryJsonPath(DATA, '$..price').slice(0, 2).map(m => normalizedPath(m.path)), ["$['shop']['products'][0]['price']", "$['shop']['products'][1]['price']"])
  assert.equal(normalizedPath(["it's", 0]), "$['it\\'s'][0]")
  assert.deepEqual(sliceIndices(5, null, null, 1), [0, 1, 2, 3, 4])
  assert.deepEqual(sliceIndices(5, -2, null, 1), [3, 4])
  assert.deepEqual(sliceIndices(5, null, null, -1), [4, 3, 2, 1, 0])
  assert.deepEqual(sliceIndices(5, 3, 0, -1), [3, 2, 1])
  assert.deepEqual(sliceIndices(5, 1, 100, 2), [1, 3])
  assert.deepEqual(sliceIndices(5, 0, 5, 0), [])
  assert.deepEqual(queryJsonPath({ a: 1 }, "$['__proto__']").length, 0, 'the inherited __proto__ is never matched')
  assert.deepEqual(queryJsonPath({ a: 1 }, '$.constructor').length, 0)
  assert.deepEqual(queryJsonPath(JSON.parse('{"__proto__": 7}'), "$['__proto__']").map(m => m.value), [7])
})

test('syntax errors are explained', () => {
  const err = expr => { try { parseJsonPath(expr) } catch (e) { assert.ok(e instanceof JsonPathError); return e.message } return assert.fail(`no error for ${expr}`) }
  assert.match(err('$.shop['), /closing \] is missing/)
  assert.match(err('$.a[(@.length-1)]'), /Script expressions/)
  assert.match(err('$.a[?(@.price < )]'), /Unexpected “\)” in the filter/)
  assert.match(err('$.a[?(@.p = 1)]'), /Use == to compare/)
  assert.match(err("$.a[?(@.n =~ /x/)]"), /Use == to compare|Regular-expression/)
  assert.match(err('$.a[?(match(@.n, "x"))]'), /Regular-expression filters are not supported/)
  assert.match(err('$.'), /name is missing after the dot \(at character 3\)/)
  assert.match(err('$.a b'), /Unexpected “ ”|Unexpected “b”/)
  assert.match(err('  '), /Type a JSONPath expression/)
})

test('tester spec', () => {
  const result = jsonPathTester.run(jsonPathTester.input.sample, specValues(jsonPathTester))
  assert.deepEqual(JSON.parse(result.output), ['Notebook', 'Pencil set'])
  assert.equal(result.stats[0].value, '2')
  assert.deepEqual(result.table.rows[0], ["$['shop']['products'][0]['name']", '"Notebook"'])
  const paths = jsonPathTester.run(jsonPathTester.input.sample, specValues(jsonPathTester, { path: '$..city', show: 'paths', indent: 'none' }))
  assert.equal(paths.output, `["$['shop']['address']['city']"]`)
  assert.match(jsonPathTester.run('{"a":1}', specValues(jsonPathTester, { path: '$.A' })).note, /case-sensitive/)
  assert.match(jsonPathTester.run('{"a":1}', specValues(jsonPathTester, { path: '$[' })).error, /closing \]/)
  assert.match(jsonPathTester.run('Hello world 123', specValues(jsonPathTester)).error, /^Line 1, column 1/)
})

test('wildcards on very long lists', () => {
  // out.push(...children) used to overflow, which was reported as "nested too deeply".
  const big = Array.from({ length: 150000 }, (_, i) => ({ id: i }))
  const all = queryJsonPath(big, '$[*]')
  assert.equal(all.length, 150000)
  assert.equal(queryJsonPath(big, '$[*].id').at(-1).value, 149999)
  const result = jsonPathTester.run(JSON.stringify(big), specValues(jsonPathTester, { path: '$[*].id' }))
  assert.equal(result.error, undefined)
})
