import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  csvCleaner, cleanValue, cleanHeader, snakeName, csvDuplicateRemover, csvMissingValues, csvSplitColumn, splitValue,
  csvMergeColumns, csvSortFilter, compareCells, compareKeys, sortKey, matchesFilter, toNumber,
} from './csv-clean.js'
import { specValues } from '../util.js'

const run = (spec, text, overrides = {}, name = 'data.csv') => spec.run([new File([text], name)], specValues(spec, overrides))
const output = async (spec, text, overrides) => {
  const result = await run(spec, text, overrides)
  assert.ok(!result.error, result.error)
  return result.outputs[0].data.text()
}

test('cleanValue and header styles', () => {
  assert.equal(cleanValue('  a\u200Bb\u00A0c  '), 'ab c')
  assert.equal(cleanValue('a  b', { collapse: true }), 'a b')
  assert.equal(cleanValue('line1 \n line2', { lineBreaks: true }), 'line1 line2')
  assert.equal(cleanValue(' x ', { trim: false }), ' x ')
  assert.equal(snakeName('First Name'), 'first_name')
  assert.equal(snakeName('lastName'), 'last_name')
  assert.equal(snakeName('Été Value!'), 'ete_value')
  assert.equal(snakeName('Имя клиента'), 'имя_клиента')
  assert.deepEqual(cleanHeader([' Name ', 'Name', ''], 'tidy', {}), ['Name', 'Name_2', 'column_3'])
  assert.deepEqual(cleanHeader(['First Name', 'first name'], 'snake', {}), ['first_name', 'first_name_2'])
  assert.deepEqual(cleanHeader(['A B'], 'lower', {}), ['a b'])
  assert.deepEqual(cleanHeader([' A '], 'keep', {}), [' A '])
})

test('cleaner: trims, removes empty rows, fixes row widths and names', async () => {
  const text = ' Name ,Name,\u200Bcity\n Ada  Lovelace , x ,London\n,,\n Bob,y,Paris,,\nAda Lovelace,x,London\n'
  assert.equal(await output(csvCleaner, text), 'Name,Name_2,city\nAda  Lovelace,x,London\nBob,y,Paris\nAda Lovelace,x,London\n')
  assert.equal(await output(csvCleaner, text, { collapse: true, dedupe: true }), 'Name,Name_2,city\nAda Lovelace,x,London\nBob,y,Paris\n')
  const result = await run(csvCleaner, text, { collapse: true, dedupe: true })
  const stat = label => result.stats.find(s => s.label === label).value
  assert.equal(stat('Rows in'), '4')
  assert.equal(stat('Rows out'), '2')
  assert.equal(stat('Empty rows removed'), '1')
  assert.equal(stat('Duplicates removed'), '1')
  assert.equal(result.outputs[0].name, 'data-clean.csv')
})

test('cleaner: empty columns, short rows, line endings and output choices', async () => {
  assert.equal(await output(csvCleaner, 'a,b,c\r\n1,,3\r\n4,,6\r\n', { emptyColumns: true }), 'a,c\r\n1,3\r\n4,6\r\n')
  assert.equal(await output(csvCleaner, 'a,b,c\n1\n'), 'a,b,c\n1,,\n')
  assert.equal(await output(csvCleaner, 'First Name,lastName\nx,y\n', { headers: 'snake', outDelimiter: 'semicolon', lineEnding: 'crlf' }), 'first_name;last_name\r\nx;y\r\n')
  assert.equal(await output(csvCleaner, '" a ",b\n', { header: false, trim: false }), '" a ",b\n')
  assert.equal(await output(csvCleaner, '"line1\nline2",b\n', { header: false, lineBreaks: true }), 'line1 line2,b\n')
})

test('duplicate remover modes', async () => {
  const text = 'id,name\n1,Ada\n2,Bob\n1,Ada\n3,ada\n1,Ada \n'
  assert.equal(await output(csvDuplicateRemover, text), 'id,name\n1,Ada\n2,Bob\n3,ada\n')
  assert.equal(await output(csvDuplicateRemover, text, { columns: 'name', ignoreCase: true }), 'id,name\n1,Ada\n2,Bob\n')
  assert.equal(await output(csvDuplicateRemover, text, { keep: 'last' }), 'id,name\n2,Bob\n3,ada\n1,"Ada "\n')
  assert.equal(await output(csvDuplicateRemover, text, { keep: 'unique' }), 'id,name\n2,Bob\n3,ada\n')
  assert.equal(await output(csvDuplicateRemover, text, { keep: 'repeats' }), 'id,name\n1,Ada\n1,Ada\n1,"Ada "\n')
  assert.equal(await output(csvDuplicateRemover, text, { trim: false }), 'id,name\n1,Ada\n2,Bob\n3,ada\n1,"Ada "\n')
  const result = await run(csvDuplicateRemover, text)
  assert.deepEqual(result.table.rows, [['3', '2', '1 | Ada']])
  assert.deepEqual(result.stats.map(s => s.value), ['5', '2', '1', '3'])
  assert.match((await run(csvDuplicateRemover, text, { columns: 'email' })).error, /no column called “email”/)
  assert.match((await run(csvDuplicateRemover, 'a\n1\n2\n')).note, /No duplicate rows/)
})

test('missing values: report', async () => {
  const text = 'name,age,city\nAda,36,London\nBob,,N/A\n,41,Paris\nEve,NA,\n'
  const result = await run(csvMissingValues, text)
  assert.equal(result.outputs, undefined)
  assert.deepEqual(result.table.rows, [['name', '1', '25%', '4'], ['age', '2', '50%', '3, 5'], ['city', '2', '50%', '3, 5']])
  assert.deepEqual(result.stats.map(s => s.value), ['4', '5 (41.7%)', '3', '1'])
  const ageOnly = await run(csvMissingValues, text, { columns: 'age' })
  assert.deepEqual(ageOnly.table.rows, [['age', '2', '50%', '3, 5']])
  const markers = await run(csvMissingValues, text, { markers: '' })
  assert.equal(markers.table.rows[2][1], '1', 'only the empty city counts without markers')
})

test('missing values: removing and filling', async () => {
  const text = 'name,age,city\nAda,36,London\nBob,,N/A\n,41,Paris\nEve,NA,\n'
  assert.equal(await output(csvMissingValues, text, { action: 'drop' }), 'name,age,city\nAda,36,London\n')
  assert.equal(await output(csvMissingValues, text, { action: 'fill', fillValue: 'X' }), 'name,age,city\nAda,36,London\nBob,X,X\nX,41,Paris\nEve,X,X\n')
  assert.equal(await output(csvMissingValues, text, { action: 'previous' }), 'name,age,city\nAda,36,London\nBob,36,London\nBob,41,Paris\nEve,41,Paris\n')
  assert.equal(await output(csvMissingValues, text, { action: 'mean' }), 'name,age,city\nAda,36,London\nBob,38.5,N/A\n,41,Paris\nEve,38.5,\n')
  assert.equal(await output(csvMissingValues, 'v\n1\n\n2\n10\nNA\n', { action: 'median' }), 'v\n1\n2\n10\n2\n')
  assert.equal(await output(csvMissingValues, text, { action: 'mode' }), 'name,age,city\nAda,36,London\nBob,36,London\nAda,41,Paris\nEve,36,London\n')
  assert.equal(await output(csvMissingValues, text, { action: 'clear' }), 'name,age,city\nAda,36,London\nBob,,\n,41,Paris\nEve,,\n')
  const mean = await run(csvMissingValues, text, { action: 'mean' })
  assert.match(mean.note, /not number columns: name, city/)
  assert.deepEqual(await run(csvMissingValues, text, { action: 'fill' }), { error: 'Type the value to fill the gaps with.' })
})

test('splitValue', () => {
  assert.deepEqual(splitValue('a, b,c', ','), ['a', 'b', 'c'])
  assert.deepEqual(splitValue('a,,b', ',', 2), ['a', ',b'])
  assert.deepEqual(splitValue('  x   y  ', ' '), ['x', 'y'])
  assert.deepEqual(splitValue('x   y z', ' ', 2), ['x', 'y z'])
  assert.deepEqual(splitValue('', ','), [''])
  assert.deepEqual(splitValue(' a | b ', '|', Infinity, false), [' a ', ' b '])
  assert.deepEqual(splitValue('a--b--c', '--'), ['a', 'b', 'c'])
})

test('split column', async () => {
  const text = 'id,Full Name\n1,Ada King Lovelace\n2,Bob\n'
  assert.equal(await output(csvSplitColumn, text, { column: 'full name' }), 'id,Full Name 1,Full Name 2,Full Name 3\n1,Ada,King,Lovelace\n2,Bob,,\n')
  assert.equal(await output(csvSplitColumn, text, { column: '2', parts: 2 }), 'id,Full Name 1,Full Name 2\n1,Ada,King Lovelace\n2,Bob,\n')
  assert.equal(await output(csvSplitColumn, text, { column: 'Full Name', parts: 2, names: 'First, Last', keep: true }),
    'id,Full Name,First,Last\n1,Ada King Lovelace,Ada,King Lovelace\n2,Bob,Bob,\n')
  assert.equal(await output(csvSplitColumn, 'email\nada@example.com\n', { column: 'email', separator: 'at' }), 'email 1,email 2\nada,example.com\n')
  assert.equal(await output(csvSplitColumn, '1;a|b\n', { header: false, column: '2', separator: 'custom', custom: '|', delimiter: 'semicolon' }), '1;a;b\n')
  assert.deepEqual(await run(csvSplitColumn, text), { error: 'Type the name or number of the column to split.' })
  assert.match((await run(csvSplitColumn, text, { column: 'Surname' })).error, /no column called “Surname”/)
})

test('merge columns', async () => {
  const text = 'first,last,age\nAda,Lovelace,36\nBob,,40\n'
  assert.equal(await output(csvMergeColumns, text, { columns: 'first, last' }), 'first last,age\nAda Lovelace,36\nBob,40\n')
  assert.equal(await output(csvMergeColumns, text, { columns: 'first, last', name: 'Full Name', keep: true }), 'first,last,Full Name,age\nAda,Lovelace,Ada Lovelace,36\nBob,,Bob,40\n')
  assert.equal(await output(csvMergeColumns, text, { columns: 'last, first', separator: 'comma' }), '"last, first",age\n"Lovelace, Ada",36\nBob,40\n')
  assert.equal(await output(csvMergeColumns, text, { columns: '1,2', skipEmpty: false, separator: 'dash' }), 'first - last,age\nAda - Lovelace,36\n"Bob - ",40\n')
  assert.equal(await output(csvMergeColumns, 'a,b,c\n1,2,3\n', { columns: 'a,c', separator: 'none' }), 'a c,b\n13,2\n', 'the new name keeps a space when values are joined directly')
  assert.deepEqual(await run(csvMergeColumns, text, { columns: 'first' }), { error: 'Choose at least two different columns to merge.' })
})

test('compareCells, toNumber and matchesFilter', () => {
  assert.equal(toNumber('1,234.5'), 1234.5)
  assert.equal(toNumber(' -3 '), -3)
  assert.equal(toNumber('12a'), null)
  assert.ok(compareCells('9', '10') < 0)
  assert.ok(compareCells('9', '10', { descending: true }) > 0)
  assert.ok(compareCells('', '1') > 0 && compareCells('', '1', { descending: true }) > 0, 'empty values go last both ways')
  assert.ok(compareCells('Item 2', 'Item 10') < 0, 'natural order for text')
  assert.ok(compareCells('abc', '5', { mode: 'number' }) > 0, 'text after numbers in number mode')
  assert.ok(compareCells('abc', '5', { mode: 'number', descending: true }) > 0)
  assert.ok(compareCells('abc', 'xyz', { mode: 'number', descending: true }) > 0, 'text still follows the chosen order among itself')
  assert.ok(compareCells('9', '10', { mode: 'text' }) < 0, 'text mode still puts 9 before 10 (natural order)')
  assert.ok(compareCells('b', 'A', { mode: 'text' }) > 0, 'text mode ignores case')
  assert.deepEqual(sortKey(' 1,234 '), { empty: false, text: '1,234', number: 1234 })
  assert.deepEqual(sortKey('  '), { empty: true, text: '' })
  assert.deepEqual(sortKey('42', 'text'), { empty: false, text: '42' })
  const values = ['b', '10', '', '9', 'A', '2.5']
  const sorted = [...values].sort((x, y) => compareKeys(sortKey(x), sortKey(y)))
  assert.deepEqual(sorted, ['2.5', '9', '10', 'A', 'b', ''])
  const numberDesc = [...values].sort((x, y) => compareKeys(sortKey(x, 'number'), sortKey(y, 'number'), { mode: 'number', descending: true }))
  assert.deepEqual(numberDesc, ['10', '9', '2.5', 'b', 'A', ''])
  assert.equal(matchesFilter('Hello World', 'contains', 'world'), true)
  assert.equal(matchesFilter('Hello World', 'contains', 'world', { matchCase: true }), false)
  assert.equal(matchesFilter('10', 'gt', '9'), true)
  assert.equal(matchesFilter('2024-02-01', 'gte', '2024-01-31'), true)
  assert.equal(matchesFilter('', 'lt', '5'), false)
  // Text such as N/A is not counted as greater or less than a number (it used to be compared as text: "N/A" > "10").
  assert.equal(matchesFilter('N/A', 'gt', '10'), false)
  assert.equal(matchesFilter('unknown', 'lte', '10'), false)
  assert.equal(matchesFilter('1,200', 'gt', '999'), true)
  assert.equal(matchesFilter('beta', 'gt', 'alpha'), true)
  assert.equal(matchesFilter(' x ', 'equals', 'X'), true)
  assert.equal(matchesFilter('  ', 'empty', ''), true)
})

test('sort and filter', async () => {
  const text = 'name,score,date\nAda,9,2024-03-01\nBob,10,2024-01-15\nCy,,2023-12-31\nDee,2.5,2024-01-02\n'
  assert.equal(await output(csvSortFilter, text, { sortBy: 'score' }), 'name,score,date\nDee,2.5,2024-01-02\nAda,9,2024-03-01\nBob,10,2024-01-15\nCy,,2023-12-31\n')
  assert.equal(await output(csvSortFilter, text, { sortBy: 'score', order: 'desc' }), 'name,score,date\nBob,10,2024-01-15\nAda,9,2024-03-01\nDee,2.5,2024-01-02\nCy,,2023-12-31\n')
  assert.equal(await output(csvSortFilter, text, { sortBy: 'date', order: 'desc', limit: 2 }), 'name,score,date\nAda,9,2024-03-01\nBob,10,2024-01-15\n')
  assert.equal(await output(csvSortFilter, 'team,name\nB,Zed\nA,Amy\nB,Al\nA,Bo\n', { sortBy: 'team', thenBy: 'name', thenOrder: 'desc' }), 'team,name\nA,Bo\nA,Amy\nB,Zed\nB,Al\n')
  assert.equal(await output(csvSortFilter, text, { filterOp: 'gt', filterColumn: 'score', filterValue: '5' }), 'name,score,date\nAda,9,2024-03-01\nBob,10,2024-01-15\n')
  assert.equal(await output(csvSortFilter, text, { filterOp: 'contains', filterValue: 'BO' }), 'name,score,date\nBob,10,2024-01-15\n')
  assert.equal(await output(csvSortFilter, text, { filterOp: 'notContains', filterValue: 'a' }), 'name,score,date\nBob,10,2024-01-15\nCy,,2023-12-31\nDee,2.5,2024-01-02\n')
  assert.equal(await output(csvSortFilter, text, { filterOp: 'empty', filterColumn: 'score' }), 'name,score,date\nCy,,2023-12-31\n')
  const limited = await run(csvSortFilter, text, { limit: 2 })
  assert.equal(await limited.outputs[0].data.text(), 'name,score,date\nAda,9,2024-03-01\nBob,10,2024-01-15\n')
  assert.match(limited.note, /stopped after the first 2 matching rows/)
  assert.deepEqual(limited.stats.map(s => s.value), ['2', '2 or more', '2'], 'reading stops at the 2nd match')
  const sortedLimit = await run(csvSortFilter, text, { sortBy: 'score', limit: 2 })
  assert.deepEqual(sortedLimit.stats.map(s => s.value), ['4', '4', '2'], 'with sorting every row is read')
  assert.match((await run(csvSortFilter, text, { filterOp: 'equals', filterValue: 'x' })).error, /Choose the column/)
  assert.match((await run(csvSortFilter, text, { filterOp: 'gt', filterColumn: 'score' })).error, /Type the value/)
  assert.match((await run(csvSortFilter, text, { sortBy: 'points' })).error, /no column called “points”/)
})

test('cleaner: removing empty columns from a very long file', async () => {
  // Math.max(...buffer) used to throw "Maximum call stack size exceeded" past ~125,000 rows.
  const text = ['id,empty,name', ...Array.from({ length: 150000 }, (_, i) => `${i},,n${i}`)].join('\n')
  const result = await run(csvCleaner, text, { emptyColumns: true })
  assert.equal(result.error, undefined)
  const out = await result.outputs[0].data.text()
  assert.ok(out.startsWith('id,name\n0,n0\n1,n1\n'))
  assert.ok(out.endsWith('149999,n149999\n'))
})
