import { test } from 'node:test'
import assert from 'node:assert/strict'
import { csvAnalyzer, columnProfile, summarizeColumn, csvValidator, lineEndingCounter, describeLineEndings } from './csv-inspect.js'
import { specValues } from '../util.js'

const run = (spec, text, overrides = {}) => spec.run([new File([text], 'data.csv')], specValues(spec, overrides))

const SAMPLE = [
  'id,name,score,joined,active,notes',
  '1,Ada,90,2024-01-05,true,x',
  '2,Bob,85.5,2023-12-31,false,',
  '3,Cy,,2024-02-10,true,longer note',
  '4,Ada,70,2024-01-05,TRUE,x',
  '',
].join('\n')

test('analyzer profiles every column', async () => {
  const result = await run(csvAnalyzer, SAMPLE)
  const byName = Object.fromEntries(result.table.rows.map(r => [r[0], r]))
  assert.deepEqual(byName.id, ['id', 'Whole number', '4', '0', '4', '1', '4', '2.5', '2.5', '—'])
  assert.deepEqual(byName.name, ['name', 'Text', '4', '0', '3', '2 chars', '3 chars', '—', '—', 'Ada (2)'])
  assert.deepEqual(byName.score, ['score', 'Decimal number', '3', '1', '3', '70', '90', '81.8333', '85.5', '—'])
  assert.deepEqual(byName.joined, ['joined', 'Date', '4', '0', '3', '2023-12-31', '2024-02-10', '—', '—', '2024-01-05 (2)'])
  assert.deepEqual(byName.active, ['active', 'True/false', '4', '0', '3', '—', '—', '75% true', '—', 'true (2)'])
  assert.deepEqual(byName.notes, ['notes', 'Text', '3', '1', '2', '1 char', '11 chars', '—', '—', 'x (2)'])
  assert.deepEqual(result.stats.slice(0, 4).map(s => s.value), ['4', '6', '2', '2 (8.3%)'])
  const report = await result.outputs[0].data.text()
  const lines = report.trim().split('\n')
  assert.equal(lines[0], 'column,type,filled,empty,distinct,min,max,mean,median,std_dev,sum,most_common')
  assert.equal(lines[1], 'id,integer,4,0,4,1,4,2.5,2.5,1.290994,10,')
  assert.equal(result.outputs[0].name, 'data-profile.csv')
})

test('analyzer details: mixed columns, no header, empty files', async () => {
  const mixed = columnProfile()
  for (const v of ['1', '2', '3', '4', 'n/a']) mixed.add(v)
  assert.equal(summarizeColumn('m', mixed).cells[1], 'Mixed (mostly numbers)')
  const result = await run(csvAnalyzer, '5,x\n7,y\n', { header: false })
  assert.equal(result.table.rows[0][0], 'Column 1')
  assert.equal(result.table.rows[0][7], '6')
  assert.deepEqual(await run(csvAnalyzer, 'a,b\n'), { error: 'The file has column names but no rows of data.' })
  // Medians of long columns come from a sample; the profile still counts every value.
  const long = columnProfile(() => 0)
  for (let i = 1; i <= 60001; i++) long.add(String(i))
  const summary = summarizeColumn('n', long)
  assert.equal(summary.sampled, true)
  assert.match(summary.cells[8], /^≈ /)
  assert.equal(summary.cells[2], '60,001')
  assert.equal(summary.cells[7], '30,001')
})

test('line ending counter ignores line breaks inside quotes', () => {
  const counter = lineEndingCounter()
  counter.feed('a,"x\r\ny"\r')
  counter.feed('\nb,c\n')
  assert.deepEqual(counter.finish(), { crlf: 1, lf: 1, cr: 0 })
  assert.equal(describeLineEndings({ crlf: 1, lf: 1, cr: 0 }), 'Mixed')
  assert.equal(describeLineEndings({ crlf: 0, lf: 3, cr: 0 }), 'Unix (LF)')
  assert.equal(describeLineEndings({ crlf: 0, lf: 0, cr: 0 }), 'None (one line)')
})

test('validator passes a clean file', async () => {
  const result = await run(csvValidator, 'a,b\r\n1,2\r\n3,4\r\n')
  assert.equal(result.note, 'No problems found: every row has 2 values and every quote is closed.')
  assert.equal(result.table, undefined)
  const stat = label => result.stats.find(s => s.label === label).value
  assert.equal(stat('Errors'), '0')
  assert.equal(stat('Line endings'), 'Windows (CRLF)')
  assert.equal(stat('Encoding'), 'UTF-8')
})

test('validator lists structural problems with row numbers', async () => {
  const result = await run(csvValidator, 'id,name,id\n1,Ada\n2,Bob,x,y\n\n3," spaced",z\n4,"open,z\n')
  const rows = result.table.rows
  const has = (level, row, pattern) => rows.some(r => r[0] === level && r[1] === row && pattern.test(r[2]))
  assert.ok(has('Warning', '1', /“id” is used by columns 1 and 3/))
  assert.ok(has('Error', '2', /has 2 values; expected 3/))
  assert.ok(has('Error', '3', /has 4 values; expected 3/))
  assert.ok(has('Warning', '4', /blank/))
  assert.ok(has('Warning', '5', /“name” starts or ends with spaces/))
  assert.ok(has('Error', '6', /closing quote is missing/))
  const stat = label => result.stats.find(s => s.label === label).value
  assert.equal(stat('Rows of data'), '4')
  assert.match(result.note, /^Found \d+ errors and \d+ warnings\./)
  assert.match(result.note, /blank row/)
  const report = await result.outputs[0].data.text()
  assert.match(report, /^type,row,problem\n/)
  assert.match(report, /Error,2,This row has 2 values; expected 3\./)
})

test('validator options and edge cases', async () => {
  const expected = await run(csvValidator, 'a,b\n1,2\n', { expected: 3 })
  assert.ok(expected.table.rows.some(r => r[1] === '1' && /header has 2 names; expected 3/.test(r[2])))
  const mixed = await run(csvValidator, 'a,b\r\n1,2\n3,4\r\n')
  assert.ok(mixed.table.rows.some(r => /mixes line endings \(2 CRLF, 1 LF, 0 CR\)/.test(r[2])))
  const trailing = await run(csvValidator, 'a,b\n1,2\n\n\n')
  assert.match(trailing.note, /No problems found/, 'blank lines at the very end are not reported')
  const noSpaces = await run(csvValidator, 'a,b\n x ,2\n', { spaces: false })
  assert.match(noSpaces.note, /No problems found/)
  assert.deepEqual(await csvValidator.run([new File([], 'x.csv')], specValues(csvValidator)), { error: 'The file is empty.' })
})
