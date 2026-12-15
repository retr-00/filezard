import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  quoteName, quoteTable, sqlString, cellKind, columnTracker, sqlType, sqlLiteral, sqlColumnNames, rowsFromJson, readRows,
  csvToSql, jsonToSql, sqlInsertGenerator,
} from './sql.js'
import { specValues } from '../util.js'

test('names are quoted only when needed (or always)', () => {
  assert.equal(quoteName('price', 'mysql'), 'price')
  assert.equal(quoteName('unit price', 'mysql'), '`unit price`')
  assert.equal(quoteName('order', 'postgres'), '"order"')
  assert.equal(quoteName('Price', 'postgres'), '"Price"', 'PostgreSQL folds unquoted names to lowercase')
  assert.equal(quoteName('Price', 'mysql'), 'Price')
  assert.equal(quoteName('a]b', 'sqlserver'), '[a]]b]')
  assert.equal(quoteName('we"ird', 'sqlite'), '"we""ird"')
  assert.equal(quoteName('x', 'mysql', true), '`x`')
  assert.equal(quoteTable('sales.orders', 'postgres'), 'sales.orders')
  assert.equal(quoteTable('sales.order', 'postgres'), 'sales."order"')
  assert.equal(quoteTable('My Schema.t', 'mysql'), '`My Schema`.t')
})

test('string literals per dialect', () => {
  assert.equal(sqlString("O'Neil", 'postgres'), "'O''Neil'")
  assert.equal(sqlString('C:\\temp', 'mysql'), "'C:\\\\temp'")
  assert.equal(sqlString('C:\\temp', 'postgres'), "'C:\\temp'")
  assert.equal(sqlString('Köln', 'sqlserver'), "N'Köln'")
  assert.equal(sqlString('plain', 'sqlserver'), "'plain'")
  assert.equal(sqlString('two\nlines', 'sqlite'), "'two\nlines'")
})

test('cell kinds and SQL types', () => {
  assert.equal(cellKind('42'), 'integer')
  assert.equal(cellKind('00123'), 'text', 'leading zeros stay text')
  assert.equal(cellKind('12', true), 'text', 'a JSON string stays text')
  assert.equal(cellKind(12, true), 'integer')
  assert.equal(cellKind(1.5, true), 'decimal')
  assert.equal(cellKind({ a: 1 }, true), 'json')
  assert.equal(cellKind(null, true), 'empty')
  assert.equal(cellKind('2024-01-02', true), 'date')
  const t = columnTracker()
  t.add(['1', '9.50', 'true', '2024-01-02', 'Ada', '', '12345678901', '2024-01-02T10:00:00Z', '1e3'])
  t.add(['22', '-1234.5', 'FALSE', '2023-12-31', 'Bob the Builder', '', '5', '2024-01-02T11:00:00+02:00', '2'])
  const [id, price, flag, day, name, empty, big, stamp, sci] = t.columns
  assert.equal(sqlType(id, 'mysql'), 'INT')
  assert.equal(sqlType(price, 'mysql'), 'DECIMAL(6,2)')
  assert.equal(sqlType(price, 'postgres'), 'NUMERIC(6,2)')
  assert.equal(sqlType(price, 'sqlite'), 'REAL')
  assert.equal(sqlType(flag, 'sqlserver'), 'BIT')
  assert.equal(sqlType(day, 'postgres'), 'DATE')
  assert.equal(sqlType(name, 'mysql'), 'VARCHAR(20)')
  assert.equal(sqlType(name, 'sqlserver'), 'NVARCHAR(20)')
  assert.equal(sqlType(name, 'postgres'), 'TEXT')
  assert.equal(sqlType(empty, 'mysql'), 'VARCHAR(255)')
  assert.equal(sqlType(big, 'mysql'), 'BIGINT')
  assert.equal(sqlType(stamp, 'postgres'), 'TIMESTAMPTZ')
  assert.equal(sqlType(stamp, 'mysql'), 'VARCHAR(35)')
  assert.equal(sqlType(sci, 'postgres'), 'DOUBLE PRECISION')
  assert.equal(sqlType(id, 'mysql', false), 'VARCHAR(10)', 'with type detection off everything is text')
  const huge = columnTracker()
  huge.add(['123456789012345678901234'])
  assert.equal(sqlType(huge.columns[0], 'mysql'), 'DECIMAL(24,0)')
})

test('literals follow the column type', () => {
  const num = { kind: 'integer' }
  const bool = { kind: 'boolean' }
  const text = { kind: 'text' }
  assert.equal(sqlLiteral(' 42 ', num), '42')
  assert.equal(sqlLiteral('+7', num), '7')
  assert.equal(sqlLiteral('', num), 'NULL')
  assert.equal(sqlLiteral('', num, 'mysql', { emptyAs: 'text' }), 'NULL', 'number columns always use NULL')
  assert.equal(sqlLiteral('', text, 'mysql', { emptyAs: 'text' }), "''")
  assert.equal(sqlLiteral('', { kind: 'date' }, 'postgres', { emptyAs: 'text' }), 'NULL', 'date columns always use NULL')
  assert.equal(sqlLiteral('', { kind: 'datetime' }, 'mysql', { emptyAs: 'text' }), 'NULL')
  assert.equal(sqlLiteral('', { kind: 'json' }, 'postgres', { emptyAs: 'text' }, true), 'NULL', 'JSON columns always use NULL')
  assert.equal(sqlLiteral('', { kind: 'boolean' }, 'sqlite', { emptyAs: 'text' }), 'NULL')
  assert.equal(sqlLiteral('', { kind: 'integer' }, 'mysql', { types: false, emptyAs: 'text' }), "''", 'with types off every column is text')
  assert.equal(sqlLiteral('True', bool, 'postgres'), 'TRUE')
  assert.equal(sqlLiteral('false', bool, 'sqlite'), '0')
  assert.equal(sqlLiteral('42', num, 'mysql', { types: false }), "'42'")
  assert.equal(sqlLiteral(null, text, 'mysql', { emptyAs: 'text' }, true), 'NULL', 'JSON null stays NULL')
  assert.equal(sqlLiteral({ a: [1] }, { kind: 'json' }, 'postgres', {}, true), `'{"a":[1]}'`)
  assert.equal(sqlLiteral(2.5, { kind: 'decimal' }, 'mysql', {}, true), '2.5')
})

test('column names', () => {
  assert.deepEqual(sqlColumnNames(['First Name', '', 'first name']), ['First Name', 'column_2', 'first name_2'])
  assert.deepEqual(sqlColumnNames(['First Name', 'lastName'], 'snake'), ['first_name', 'last_name'])
})

test('rows from JSON shapes', () => {
  assert.deepEqual(rowsFromJson([{ a: 1 }, { b: 2, a: 3 }]), { header: ['a', 'b'], rows: [[1, undefined], [3, 2]], picked: '' })
  assert.deepEqual(rowsFromJson({ data: [{ a: 1 }], meta: { page: 1 } }).picked, 'data')
  assert.deepEqual(rowsFromJson({ a: 1 }).rows, [[1]])
  assert.deepEqual(rowsFromJson([[1, 2], [3]]).header, ['column_1', 'column_2'])
  assert.deepEqual(rowsFromJson([1, 'x']), { header: ['value'], rows: [[1], ['x']], picked: '' })
})

test('CSV to SQL reads the file twice and writes typed statements', async () => {
  const csv = "id,name,price,active,joined\n1,Ada,9.5,true,2024-01-05\n2,O'Neil,,false,2023-12-31\n3,Cy,12,true,\n"
  const result = await csvToSql.run([new File([csv], 'People List.csv')], specValues(csvToSql, { batch: 2 }))
  const sql = await result.outputs[0].data.text()
  assert.equal(sql, [
    '-- 3 rows from People List.csv',
    'CREATE TABLE people_list (',
    '  id     INT,',
    '  name   VARCHAR(10),',
    '  price  DECIMAL(3,1),',
    '  active BOOLEAN,',
    '  joined DATE',
    ');',
    '',
    'INSERT INTO people_list (id, name, price, active, joined) VALUES',
    "  (1, 'Ada', 9.5, TRUE, '2024-01-05'),",
    "  (2, 'O''Neil', NULL, FALSE, '2023-12-31');",
    'INSERT INTO people_list (id, name, price, active, joined) VALUES',
    "  (3, 'Cy', 12, TRUE, NULL);",
    '',
  ].join('\n'))
  assert.equal(result.outputs[0].name, 'People List.sql')
  assert.deepEqual(result.stats.slice(0, 3).map(s => s.value), ['3', '5', 'people_list'])
})

test('CSV to SQL options: dialect, one row per statement, transaction, drop', async () => {
  const csv = 'Order ID,Total\n7,3.25\n'
  const result = await csvToSql.run([new File([csv], 'x.csv')], specValues(csvToSql, {
    dialect: 'sqlserver', batch: 1, transaction: true, drop: true, table: 'dbo.orders', names: 'snake',
  }))
  const sql = await result.outputs[0].data.text()
  assert.match(sql, /^-- 1 rows from x\.csv\nBEGIN TRANSACTION;\nDROP TABLE IF EXISTS dbo\.orders;\nCREATE TABLE dbo\.orders \(\n {2}order_id INT,\n {2}total {4}DECIMAL\(3,2\)\n\);\n\nINSERT INTO dbo\.orders \(order_id, total\) VALUES \(7, 3\.25\);\nCOMMIT;\n$/)
  assert.deepEqual(await csvToSql.run([new File(['a,b\n'], 'x.csv')], specValues(csvToSql)), { error: 'The file has column names but no rows to insert.' })
})

test('JSON to SQL and the INSERT generator', async () => {
  const result = await jsonToSql.run(jsonToSql.input.sample, specValues(jsonToSql, { dialect: 'postgres' }))
  assert.match(result.output, /^CREATE TABLE my_table \(\n {2}id {5}INTEGER,\n {2}name {3}TEXT,\n {2}email {2}TEXT,\n {2}born {3}DATE,\n {2}active BOOLEAN,\n {2}score {2}NUMERIC\(3,1\)\n\);/)
  assert.match(result.output, /\(2, 'Grace O''Neil', 'grace@example\.com', '1906-12-09', FALSE, 87\)/)
  assert.match(result.output, /\(3, 'Alan Turing', NULL, '1912-06-23', TRUE, NULL\);\n$/)
  const inserts = await sqlInsertGenerator.run(sqlInsertGenerator.input.sample, specValues(sqlInsertGenerator))
  assert.equal(inserts.output, [
    'INSERT INTO my_table (id, product, price, in_stock) VALUES',
    "  (1, 'Desk lamp', 24.99, TRUE),",
    "  (2, 'Chair, oak', 89, FALSE),",
    "  (3, 'Notebook', 3.5, TRUE);",
    '',
  ].join('\n'))
  assert.equal(inserts.stats[2].value, 'CSV')
  const nested = await jsonToSql.run('{"items": [{"a": {"x": 1}}, {"a": [1, 2]}]}', specValues(jsonToSql, { create: false }))
  assert.match(nested.output, /\('\{"x":1\}'\),\n {2}\('\[1,2\]'\);/)
  assert.match(nested.note, /Used the list under “items”.*stored as JSON text/)
  assert.match((await jsonToSql.run('{"a": }', specValues(jsonToSql))).error, /^Line 1, column 7: /)
  assert.deepEqual(await jsonToSql.run('   ', specValues(jsonToSql)), { error: 'The input is empty.' })
  assert.deepEqual((await readRows('a;b\n1;2\n')).header, ['a', 'b'])
})

test('JSON lists of lists: very long input', async () => {
  // Math.max(...list) used to throw "Maximum call stack size exceeded" past ~125,000 rows.
  const input = JSON.stringify(Array.from({ length: 150000 }, (_, i) => [i, `n${i}`]))
  assert.deepEqual(rowsFromJson(JSON.parse(input)).header, ['column_1', 'column_2'])
  const result = await jsonToSql.run(input, specValues(jsonToSql))
  assert.equal(result.error, undefined)
  assert.match(result.output, /column_2/)
  assert.match(result.output, /'n149999'/)
})
