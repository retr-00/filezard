import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  sortedOrder, matchingRows, columnKinds, setCell, insertRow, deleteRows, renameColumn, insertColumn, deleteColumn, moveColumn,
  sortTable, replaceAll, exportTable, exportFileName,
} from './csv-table.js'
import { chartData, thinIndexes, numericColumns } from './csv-chart.js'

const TABLE = { header: ['name', 'score', 'when'], rows: [['Bob', '2', '2024-01-02'], ['ada', '10', ''], ['Cy', '', '2023-05-06']] }

test('sorting and searching return row indexes', () => {
  assert.deepEqual(sortedOrder(TABLE.rows, 1), [0, 1, 2])
  assert.deepEqual(sortedOrder(TABLE.rows, 1, { descending: true }), [1, 0, 2], 'empty values stay last')
  assert.deepEqual(sortedOrder(TABLE.rows, 0), [1, 0, 2], 'case-insensitive A to Z')
  assert.deepEqual(sortedOrder(TABLE.rows, -1), [0, 1, 2])
  assert.deepEqual(matchingRows(TABLE.rows, 'A'), [1])
  assert.deepEqual(matchingRows(TABLE.rows, '2024'), [0])
  assert.deepEqual(matchingRows(TABLE.rows, 'b', { column: 0 }), [0])
  assert.deepEqual(matchingRows(TABLE.rows, 'B', { matchCase: true }), [0])
  assert.deepEqual(matchingRows(TABLE.rows, ''), [0, 1, 2])
  assert.deepEqual(columnKinds(TABLE.rows, 3), ['Text', 'Number', 'Date'])
  assert.deepEqual(columnKinds([['1', 'x'], ['a', '']], 3), ['Mixed', 'Text', 'Empty'])
})

test('editing returns new tables and leaves the old ones alone', () => {
  const edited = setCell(TABLE, 0, 1, '3')
  assert.equal(edited.rows[0][1], '3')
  assert.equal(TABLE.rows[0][1], '2')
  assert.equal(edited.rows[1], TABLE.rows[1], 'untouched rows are shared')
  assert.deepEqual(setCell(TABLE, 1, 4, 'x').rows[1], ['ada', '10', '', '', 'x'])
  assert.deepEqual(insertRow(TABLE, 1).rows[1], ['', '', ''])
  assert.equal(insertRow(TABLE).rows.length, 4)
  assert.deepEqual(deleteRows(TABLE, [0, 2]).rows, [['ada', '10', '']])
  assert.deepEqual(renameColumn(TABLE, 2, 'date').header, ['name', 'score', 'date'])
  const added = insertColumn(TABLE, 1, 'id')
  assert.deepEqual(added.header, ['name', 'id', 'score', 'when'])
  assert.deepEqual(added.rows[0], ['Bob', '', '2', '2024-01-02'])
  assert.deepEqual(insertColumn(TABLE).header, ['name', 'score', 'when', 'column_4'])
  assert.deepEqual(deleteColumn(TABLE, 0).rows[0], ['2', '2024-01-02'])
  assert.deepEqual(moveColumn(TABLE, 0, 1).header, ['score', 'name', 'when'])
  assert.equal(moveColumn(TABLE, 0, -1), TABLE)
  assert.deepEqual(sortTable(TABLE, 1, true).rows.map(r => r[0]), ['ada', 'Bob', 'Cy'])
  const replaced = replaceAll(TABLE, 'B', 'R', { matchCase: true })
  assert.equal(replaced.count, 1)
  assert.equal(replaced.table.rows[0][0], 'Rob')
  const anyCase = replaceAll(TABLE, 'B', 'R')
  assert.equal(anyCase.count, 2)
  assert.equal(anyCase.table.rows[0][0], 'RoR')
  assert.equal(replaceAll(TABLE, '.', '!').count, 0, 'the search text is not a pattern')
  assert.equal(replaceAll(TABLE, '0', '#', { column: 2 }).count, 6, 'three zeros in each date of the third column')
})

test('export', () => {
  assert.equal(exportTable({ header: ['a', 'b'], rows: [['1', 'x,y']] }), 'a,b\n1,"x,y"\n')
  assert.equal(exportTable({ header: ['a'], rows: [['1', 'extra']] }, 'tsv', { eol: '\r\n' }), 'a\tcolumn_2\r\n1\textra\r\n')
  assert.deepEqual(JSON.parse(exportTable({ header: ['a', 'a'], rows: [['1', 'true']] }, 'json')), [{ a: 1, a_2: true }])
  assert.deepEqual(JSON.parse(exportTable({ header: ['a'], rows: [['1']] }, 'json', { types: false })), [{ a: '1' }])
})

test('export file names say when only the first rows are included', () => {
  assert.equal(exportFileName('big-120k.csv', 'csv', { firstRows: 100000 }), 'big-120k-first-100000-rows.csv')
  assert.equal(exportFileName('big-120k.csv', 'tsv', { firstRows: 100000 }), 'big-120k-first-100000-rows.tsv')
  assert.equal(exportFileName('big-120k.csv', 'json', { firstRows: 100000 }), 'big-120k-first-100000-rows.json')
  assert.equal(exportFileName(undefined, 'csv', { firstRows: 100000 }), 'data-first-100000-rows.csv', 'pasted text')
  assert.equal(exportFileName('sales.csv', 'csv'), 'sales.csv')
  assert.equal(exportFileName('sales.csv', 'json', { firstRows: 0 }), 'sales.json')
  assert.equal(exportFileName('sales.csv', 'csv', { edited: true }), 'sales-edited.csv')
  assert.equal(exportFileName('report.2024.txt', 'tsv'), 'report.2024.tsv')
  assert.equal(exportFileName('.csv', 'csv'), 'data.csv')
  assert.equal(exportFileName('', 'json'), 'data.json')
})

const HEADER = ['region', 'sales', 'units']
const ROWS = [['North', '10', '1'], ['South', '5', '2'], ['North', '7', '3'], ['East', 'x', '4']]

test('chart data: one point per row', () => {
  const plain = chartData(HEADER, ROWS, { x: 0, ys: [1, 2] })
  assert.deepEqual(plain.labels, ['North', 'South', 'North', 'East'])
  assert.deepEqual(plain.datasets, [{ label: 'sales', data: [10, 5, 7, null] }, { label: 'units', data: [1, 2, 3, 4] }])
  const sorted = chartData(HEADER, ROWS, { x: 0, ys: [1], sort: 'value-desc' })
  assert.deepEqual(sorted.labels, ['North', 'North', 'South'])
  assert.match(sorted.note, /1 rows without numbers were left out/)
})

test('chart data: grouped', () => {
  const sum = chartData(HEADER, ROWS, { x: 0, ys: [1], aggregate: 'sum' })
  assert.deepEqual(sum.labels, ['North', 'South', 'East'])
  assert.deepEqual(sum.datasets, [{ label: 'Total sales', data: [17, 5, null] }])
  assert.deepEqual(chartData(HEADER, ROWS, { x: 0, ys: [2], aggregate: 'avg' }).datasets[0].data, [2, 2, 4])
  assert.deepEqual(chartData(HEADER, ROWS, { x: 0, ys: [], aggregate: 'count' }).datasets, [{ label: 'Number of rows', data: [2, 1, 1] }])
  assert.deepEqual(chartData(HEADER, ROWS, { x: 0, ys: [2], aggregate: 'max', sort: 'label' }).labels, ['East', 'North', 'South'])
  const many = Array.from({ length: 60 }, (_, i) => [`g${i}`, String(i)])
  const pie = chartData(['g', 'v'], many, { x: 0, ys: [1], aggregate: 'sum', type: 'pie', limit: 5 })
  assert.deepEqual(pie.labels, ['g59', 'g58', 'g57', 'g56', 'g55', 'Other'])
  assert.equal(pie.datasets[0].data[5], (54 * 55) / 2)
  assert.match(pie.note, /combined as “Other”/)
  const bars = chartData(['g', 'v'], many, { x: 0, ys: [1], aggregate: 'sum', limit: 10 })
  assert.equal(bars.labels.length, 10)
  assert.match(bars.note, /10 largest of 60 groups/)
})

test('chart data: scatter, thinning and errors', () => {
  const scatter = chartData(['x', 'y'], [['1', '2'], ['3', 'n/a'], ['5', '6']], { x: 0, ys: [1], type: 'scatter' })
  assert.deepEqual(scatter.datasets[0].data, [{ x: 1, y: 2 }, { x: 5, y: 6 }])
  assert.equal(scatter.skipped, 1)
  assert.deepEqual(thinIndexes(10, 4), [0, 3, 6, 9])
  assert.equal(thinIndexes(3).length, 3)
  const long = Array.from({ length: 5000 }, (_, i) => [String(i), String(i * 2)])
  const thinned = chartData(['i', 'v'], long, { x: 0, ys: [1] })
  assert.equal(thinned.labels.length, 2000)
  assert.equal(thinned.labels.at(-1), '4999')
  assert.match(thinned.note, /Showing 2,000 of 5,000 rows/)
  assert.deepEqual(numericColumns(ROWS, 3), [false, false, true])
  assert.equal(chartData(HEADER, [], {}).error, 'There are no rows to chart.')
  assert.equal(chartData(HEADER, ROWS, { x: 0, ys: [0] }).error, 'The chosen columns have no numbers.')
  assert.match(chartData(['x', 'y'], [['a', 'b']], { x: 0, ys: [1], type: 'scatter' }).error, /No row has numbers in both/)
})

test('export: very long tables', () => {
  // Math.max(...rows) needs one argument per row; Safari allows at most 65,536.
  const rows = Array.from({ length: 150000 }, (_, i) => [String(i)])
  const csv = exportTable({ header: ['n'], rows }, 'csv')
  assert.ok(csv.startsWith('n\n0\n1\n'))
  assert.ok(csv.endsWith('\n149999\n'))
})
