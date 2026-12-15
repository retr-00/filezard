import { test } from 'node:test'
import assert from 'node:assert/strict'
import { csvToJson, jsonCell, nestedPaths, csvDelimiterConverter, tsvToCsv, csvToTsv, csvFormatter, formatRows } from './csv-convert.js'
import { specValues, visibleOptions } from '../util.js'

const file = (text, name = 'data.csv') => new File([text], name)
const run = (spec, text, overrides = {}, name) => spec.run([file(text, name)], specValues(spec, overrides))
const outputText = async result => result.outputs[0].data.text()
const json = async (text, overrides) => JSON.parse(await outputText(await run(csvToJson, text, overrides)))

test('CSV to JSON: objects with detected types', async () => {
  const data = await json('id,name,price,active,zip\n1,Ada,9.5,true,02134\n2,Bob,,FALSE,10001\n')
  assert.deepEqual(data, [
    { id: 1, name: 'Ada', price: 9.5, active: true, zip: '02134' },
    { id: 2, name: 'Bob', price: '', active: false, zip: 10001 },
  ])
  assert.deepEqual(await json('a,b\n1,x\n', { types: false }), [{ a: '1', b: 'x' }])
})

test('CSV to JSON: empty cells, trimming and the null word', async () => {
  const text = 'a,b,c,d\n 1 ,, null,  \n'
  // Like padded numbers, a padded null word is still read as null; spaces-only text stays text unless trimmed.
  assert.deepEqual(await json(text), [{ a: 1, b: '', c: null, d: '  ' }])
  assert.deepEqual(await json(text, { trim: true }), [{ a: 1, b: '', c: null, d: '' }])
  assert.deepEqual(await json(text, { empty: 'null' }), [{ a: 1, b: null, c: null, d: '  ' }])
  assert.deepEqual(await json(text, { empty: 'omit', trim: true }), [{ a: 1, c: null }])
  assert.deepEqual(await json(text, { types: false }), [{ a: ' 1 ', b: '', c: ' null', d: '  ' }])
})

test('CSV to JSON: nested names, conflicts and unsafe keys', async () => {
  assert.deepEqual(await json('id,address.city,address.zip\n1,London,N1\n', { nested: true }), [{ id: 1, address: { city: 'London', zip: 'N1' } }])
  assert.deepEqual(await json('a,a.b\n1,2\n', { nested: true }), [{ a: 1, 'a.b': 2 }])
  assert.deepEqual(nestedPaths(['x.y', 'x', 'p.q.r', '.bad', 'ok']), [['x.y'], ['x'], ['p', 'q', 'r'], ['.bad'], ['ok']])
  const result = await run(csvToJson, '__proto__,constructor.prototype.x\n1,2\n', { nested: true })
  const text = await outputText(result)
  assert.match(text, /"__proto__": 1/)
  const parsed = JSON.parse(text)
  assert.equal(Object.getPrototypeOf(parsed[0]), Object.prototype)
  assert.equal({}.x, undefined, 'Object.prototype is untouched')
  assert.equal(Object.prototype.hasOwnProperty.call(parsed[0], '__proto__'), true)
})

test('CSV to JSON: layouts and indentation', async () => {
  const text = 'a,b\n1,2\n3,4\n'
  assert.deepEqual(await json(text, { shape: 'arrays' }), [['a', 'b'], [1, 2], [3, 4]])
  const lines = await outputText(await run(csvToJson, text, { shape: 'lines' }))
  assert.equal(lines, '{"a":1,"b":2}\n{"a":3,"b":4}\n')
  assert.equal(await outputText(await run(csvToJson, text, { indent: 'none' })), '[{"a":1,"b":2},{"a":3,"b":4}]\n')
  assert.equal(await outputText(await run(csvToJson, 'a\n1\n', { indent: '2' })), '[\n  {\n    "a": 1\n  }\n]\n')
  assert.equal(await outputText(await run(csvToJson, 'a,b\n')), '[]\n')
  const result = await run(csvToJson, text, { shape: 'lines' }, 'people.csv')
  assert.equal(result.outputs[0].name, 'people.jsonl')
  assert.equal(result.stats[0].value, '2')
  assert.equal(visibleOptions(csvToJson, specValues(csvToJson, { shape: 'arrays' })).some(o => o.key === 'header'), false)
})

test('CSV to JSON: ragged rows, big numbers, renamed headers and no header row', async () => {
  const result = await run(csvToJson, 'id,,id\n1,2,3,4\n5\n12345678901234567890,x,y\n')
  const data = JSON.parse(await outputText(result))
  assert.deepEqual(data[0], { id: 1, column_2: 2, id_2: 3, column_4: 4 })
  assert.deepEqual(data[1], { id: 5, column_2: '', id_2: '', column_4: '' })
  assert.equal(data[2].id, '12345678901234567890')
  assert.match(result.note, /2 column names were empty or repeated/)
  assert.match(result.note, /1 row has more values/)
  assert.match(result.note, /1 row has fewer values/)
  assert.match(result.note, /too large for an exact JSON number/)
  assert.deepEqual(await json('1,2\n3,4\n', { header: false }), [{ 'Column 1': 1, 'Column 2': 2 }, { 'Column 1': 3, 'Column 2': 4 }])
})

test('jsonCell', () => {
  assert.equal(jsonCell('42'), 42)
  assert.equal(jsonCell('-0.5'), -0.5)
  assert.equal(jsonCell('007'), '007')
  assert.equal(jsonCell('True'), true)
  assert.equal(jsonCell('1e3'), 1000)
  assert.equal(jsonCell(''), '')
  assert.equal(jsonCell('', { empty: 'null' }), null)
  assert.equal(jsonCell('x', { types: false }), 'x')
})

test('delimiter converter keeps values intact', async () => {
  const result = await run(csvDelimiterConverter, 'a,b\r\n"x;y",2\r\n"say ""hi""",3\r\n')
  assert.equal(await outputText(result), 'a;b\r\n"x;y";2\r\n"say ""hi""";3\r\n', 'line endings follow the file')
  assert.equal(result.outputs[0].name, 'data-converted.csv')
  const lf = await run(csvDelimiterConverter, 'a,b\r\n1,2\r\n', { lineEnding: 'lf', quoting: 'all' })
  assert.equal(await outputText(lf), '"a";"b"\n"1";"2"\n')
  const bom = await run(csvDelimiterConverter, 'a,b\n', { bom: true })
  assert.deepEqual([...new Uint8Array(await bom.outputs[0].data.arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf])
})

test('TSV to CSV and CSV to TSV presets', async () => {
  assert.deepEqual(tsvToCsv.fixed, { delimiter: 'tab', outDelimiter: 'comma' })
  assert.equal(tsvToCsv.options.some(o => o.key === 'delimiter' || o.key === 'outDelimiter'), false)
  const toCsv = await run(tsvToCsv, 'name\tnote\nAda\thas, comma\n', {}, 'list.tsv')
  assert.equal(await outputText(toCsv), 'name,note\nAda,"has, comma"\n')
  assert.equal(toCsv.outputs[0].name, 'list.csv')
  const plain = await run(tsvToCsv, 'size\tname\n5" screen\tTV\n', { quotes: false })
  assert.equal(await outputText(plain), 'size,name\n"5"" screen",TV\n')
  const toTsv = await run(csvToTsv, 'a,b\n"x\ty",2\n', {}, 'list.csv')
  assert.equal(await outputText(toTsv), 'a\tb\n"x\ty"\t2\n')
  assert.equal(toTsv.outputs[0].name, 'list.tsv')
  assert.equal(toTsv.outputs[0].type, 'text/tab-separated-values')
})

test('formatter: tidy CSV, padding rows and Markdown tables', async () => {
  assert.equal(await outputText(await run(csvFormatter, ' a , b \n1,  2\n')), 'a,b\n1,2\n')
  assert.equal(await outputText(await run(csvFormatter, 'a,b,c\n1\n')), 'a,b,c\n1,,\n')
  const md = await run(csvFormatter, 'name,qty\nApple,3\nPear|x,12\n', { style: 'markdown' })
  assert.equal(await outputText(md), [
    '| name    | qty |',
    '| ------- | --: |',
    '| Apple   |   3 |',
    '| Pear\\|x |  12 |',
    '',
  ].join('\n'))
  assert.equal(md.outputs[0].name, 'data.md')
})

test('formatter: aligned columns line up', async () => {
  const text = await outputText(await run(csvFormatter, 'id,name,city\n1,Ada Lovelace,London\n', { style: 'aligned' }))
  const [first, second] = text.split('\n')
  assert.equal(first, 'id, name,         city')
  assert.equal(second, '1,  Ada Lovelace, London')
  assert.equal(first.indexOf('city'), second.indexOf('London'))
  assert.equal(await formatRows([['a', 'b'], ['1', '2']], { style: 'csv', delimiter: ';', eol: '\r\n' }), 'a;b\r\n1;2\r\n')
})

test('no file and empty files give plain messages', async () => {
  assert.deepEqual(await csvToJson.run([], specValues(csvToJson)), { error: 'Add a CSV file first.' })
  assert.match((await run(csvFormatter, '')).error, /no rows/)
  const empty = await run(csvDelimiterConverter, '')
  assert.deepEqual(empty.outputs, [])
  assert.match(empty.note, /no rows/)
})

test('formatter: aligned and Markdown styles on very long files', async () => {
  // Math.max(...cells) used to throw "Maximum call stack size exceeded" past ~125,000 rows.
  const rows = [['id', 'name'], ...Array.from({ length: 150000 }, (_, i) => [String(i), `n${i}`])]
  const aligned = (await formatRows(rows, { style: 'aligned' })).split('\n')
  assert.equal(aligned[0], 'id,     name')
  assert.equal(aligned[1], '0,      n0')
  assert.equal(aligned[150000], '149999, n149999')
  const markdown = (await formatRows(rows, { style: 'markdown' })).split('\n')
  assert.deepEqual(markdown.slice(0, 3), ['| id     | name    |', '| ------ | ------- |', '| 0      | n0      |'])
})
