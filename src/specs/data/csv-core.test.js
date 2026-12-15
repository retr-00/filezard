import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  readCsv, readAllRows, detectFormat, sniffEncoding, csvField, csvLine, createOutput, uniqueNames, resolveColumns,
  splitList, valueType, mergeTypes, outputName, lineEndingFor, outDelimiterFor, readingNotes,
} from './csv-core.js'

const rowsOf = async (source, options = {}) => (await readAllRows(source, options)).rows

test('reads quoted values, escaped quotes and newlines inside quotes', async () => {
  const text = 'name,notes,city\r\n"Ada","line one\r\nline two",London\r\nBob,"say ""hi""",Paris\r\n'
  const { rows, info } = await readAllRows(text)
  assert.deepEqual(rows, [['name', 'notes', 'city'], ['Ada', 'line one\nline two', 'London'], ['Bob', 'say "hi"', 'Paris']])
  assert.equal(info.delimiter, ',')
  assert.equal(info.linebreak, '\r\n')
  assert.equal(info.rows, 3)
  assert.equal(info.detected, true)
})

test('chunk boundaries never split characters, CRLF pairs or quoted values', async () => {
  const text = 'name;city;note\r\n"Zoë";Köln;"two\r\nlines"\r\nŁukasz;Kraków;😀 ok\r\nX;Y;"a;b"\r\n'
  const expected = [['name', 'city', 'note'], ['Zoë', 'Köln', 'two\nlines'], ['Łukasz', 'Kraków', '😀 ok'], ['X', 'Y', 'a;b']]
  const blob = new Blob([text])
  for (const chunkSize of [1, 2, 3, 5, 7, 13, 64]) {
    const { rows, info } = await readAllRows(blob, { chunkSize })
    assert.deepEqual(rows, expected, `chunk size ${chunkSize}`)
    assert.equal(info.replaced, 0, `no replacement characters at chunk size ${chunkSize}`)
    assert.equal(info.delimiter, ';')
  }
})

test('files: BOM, empty input, Windows-1252 and UTF-16', async () => {
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('a,b\n1,2\n')])
  const { rows, info } = await readAllRows(new File([bom], 'x.csv'))
  assert.deepEqual(rows, [['a', 'b'], ['1', '2']])
  assert.equal(info.bom, true)

  const empty = await readAllRows(new File([], 'empty.csv'))
  assert.deepEqual(empty.rows, [])
  assert.equal(empty.info.rows, 0)

  // "café,crème" in Windows-1252 (é = 0xE9, è = 0xE8): not valid UTF-8.
  const latin = new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x2c, 0x63, 0x72, 0xe8, 0x6d, 0x65, 0x0a])
  const latinRead = await readAllRows(new Blob([latin]))
  assert.deepEqual(latinRead.rows, [['café', 'crème']])
  assert.equal(latinRead.info.encoding, 'windows-1252')
  assert.match(readingNotes(latinRead.info).join(' '), /Windows-1252/)

  const utf16 = new Uint8Array([0xff, 0xfe, ...[...'x\ty\n1\t2\n'].flatMap(c => [c.charCodeAt(0), 0])])
  const wide = await readAllRows(new Blob([utf16]), { chunkSize: 3 })
  assert.deepEqual(wide.rows, [['x', 'y'], ['1', '2']])
  assert.equal(wide.info.encoding, 'utf-16le')
  assert.equal(wide.info.delimiter, '\t')
})

test('delimiter detection and explicit delimiters', async () => {
  assert.equal(detectFormat('a;b;c\n1;2;3\n').delimiter, ';')
  assert.equal(detectFormat('a\tb\n1\t2\n').delimiter, '\t')
  assert.equal(detectFormat('a|b\n1|2\n').delimiter, '|')
  const single = detectFormat('just one column\nanother\n')
  assert.equal(single.delimiter, ',')
  assert.equal(single.detected, false)
  assert.equal(detectFormat('a,b\r1,2\r').linebreak, '\r')
  assert.deepEqual(await rowsOf('a;b,c\n1;2,3', { delimiter: 'semicolon' }), [['a', 'b,c'], ['1', '2,3']])
})

test('old Mac line endings, blank lines and quotes read as text', async () => {
  assert.deepEqual(await rowsOf('a,b\r1,2\r'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(await rowsOf('a,b\n\n1,2\n\n'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(await rowsOf('a,b\n\n1,2\n', { skipEmptyLines: false }), [['a', 'b'], [''], ['1', '2']])
  assert.deepEqual(await rowsOf('size\tname\n5" screen\t"quoted"\n', { quotes: false, delimiter: 'tab' }), [['size', 'name'], ['5" screen', '"quoted"']])
})

test('unterminated quotes are reported with the row', async () => {
  const { rows, info } = await readAllRows('a,b\n1,"open\n2,3\n')
  assert.equal(rows.length, 2)
  assert.equal(info.errorCount, 1)
  assert.equal(info.errors[0].row, 2)
  assert.equal(info.errors[0].code, 'MissingQuotes')
  assert.match(readingNotes(info).join(' '), /Row 2 has a quote that is never closed/)
})

test('stopping early, limits and errors thrown while reading', async () => {
  const text = Array.from({ length: 50 }, (_, i) => `${i},x`).join('\n')
  const capped = await readAllRows(text, { limit: 10 })
  assert.equal(capped.rows.length, 10)
  assert.equal(capped.info.rows, 50, 'the rest is still counted')
  const stopped = await readAllRows(text, { limit: 10, stopAtLimit: true })
  assert.equal(stopped.rows.length, 10)
  assert.equal(stopped.info.stopped, true)
  await assert.rejects(readCsv(new Blob([text]), { chunkSize: 16, onRow: (f, n) => { if (n === 20) throw new Error('boom') } }), /boom/)
  const seen = []
  await readCsv(new Blob([text]), { chunkSize: 32, progress: f => seen.push(f) })
  assert.ok(seen.length > 3 && seen.every((f, i) => f >= 0 && f <= 1 && (i === 0 || f >= seen[i - 1])))
  assert.equal(seen.at(-1), 1)
})

test('sniffEncoding', () => {
  assert.deepEqual(sniffEncoding(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])), { encoding: 'utf-8', bom: true })
  assert.deepEqual(sniffEncoding(new TextEncoder().encode('héllo')), { encoding: 'utf-8', bom: false })
  // A character cut off at the end of the sample is not a reason to give up on UTF-8.
  assert.deepEqual(sniffEncoding(new TextEncoder().encode('hé').slice(0, 2)), { encoding: 'utf-8', bom: false })
  assert.equal(sniffEncoding(new Uint8Array([0x41, 0xe9, 0x41])).encoding, 'windows-1252')
})

test('writing CSV values', () => {
  assert.equal(csvField('plain'), 'plain')
  assert.equal(csvField('a,b'), '"a,b"')
  assert.equal(csvField('say "hi"'), '"say ""hi"""')
  assert.equal(csvField('two\nlines'), '"two\nlines"')
  assert.equal(csvField(' padded'), '" padded"')
  assert.equal(csvField('a;b', { delimiter: ';' }), '"a;b"')
  assert.equal(csvField('a,b', { delimiter: ';' }), 'a,b')
  assert.equal(csvField('x', { quoting: 'all' }), '"x"')
  assert.equal(csvField('12.5', { quoting: 'text' }), '12.5')
  assert.equal(csvField('abc', { quoting: 'text' }), '"abc"')
  assert.equal(csvField('', { quoting: 'text' }), '')
  assert.equal(csvField(null), '')
  assert.equal(csvField('=SUM(A1)', { formulaSafe: true }), '"\'=SUM(A1)"')
  assert.equal(csvField('-12', { formulaSafe: true }), '-12')
  assert.equal(csvLine(['a', 'b,c', ''], { delimiter: ',' }), 'a,"b,c",')
  assert.equal(csvLine(['a', 'b'], { delimiter: '\t' }), 'a\tb')
  assert.equal(lineEndingFor('same', '\r\n'), '\r\n')
  assert.equal(lineEndingFor('same', '\r'), '\n')
  assert.equal(lineEndingFor('lf', '\r\n'), '\n')
  assert.equal(outDelimiterFor('same', ';'), ';')
  assert.equal(outDelimiterFor('tab', ';'), '\t')
})

test('output collector keeps a preview and the whole text', async () => {
  const out = createOutput({ previewLines: 2, flushAt: 8 })
  out.write('\uFEFF')
  for (let i = 1; i <= 5; i++) out.write(`line ${i}\n`)
  assert.equal(out.preview, 'line 1\nline 2\n')
  assert.equal(out.truncated, true)
  assert.equal(out.text(), '\uFEFFline 1\nline 2\nline 3\nline 4\nline 5\n')
  const blob = out.blob('text/csv')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'the BOM is kept in the file')
  assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), '\uFEFFline 1\nline 2\nline 3\nline 4\nline 5\n')
  const small = createOutput()
  small.write('a\nb')
  assert.equal(small.preview, 'a\nb')
  assert.equal(small.truncated, false)
  const wide = createOutput({ previewChars: 5 })
  wide.write('abcdefghij')
  assert.equal(wide.preview, 'abcde')
  assert.equal(wide.truncated, true)
})

test('column names and references', () => {
  assert.deepEqual(uniqueNames(['id', ' Name ', '', 'name', 'id']), { names: ['id', 'Name', 'column_3', 'name_2', 'id_2'], changed: 4 })
  assert.deepEqual(splitList('Name, "City, State", 3'), ['Name', 'City, State', '3'])
  assert.deepEqual(splitList('  '), [])
  assert.deepEqual(splitList('a,,b ,'), ['a', 'b'])
  assert.deepEqual(splitList('"say ""hi""", x'), ['say "hi"', 'x'])
  assert.deepEqual(splitList('5" screen, b'), ['5" screen', 'b'])
  const header = ['id', 'Full Name', 'City, State']
  assert.deepEqual(resolveColumns('full name, 1, "City, State"', header), { indexes: [1, 0, 2] })
  assert.match(resolveColumns('Emial', header).error, /There is no column called “Emial”.*“id”, “Full Name”/)
  assert.match(resolveColumns('9', header).error, /no column called “9”/)
})

test('value types', () => {
  const cases = {
    '': 'empty', '  ': 'empty', 42: 'integer', '-7': 'integer', '007': 'text', '0': 'integer', '3.14': 'decimal', '-.5': 'decimal',
    '1e5': 'decimal', '1.': 'text', '.': 'text', '00.5': 'text', '12345678901234567890': 'bigint', true: 'boolean', FALSE: 'boolean',
    '2024-02-29': 'date', '2023-02-29': 'text', '2024-01-02T10:30:00Z': 'datetime', '2024-01-02 10:30': 'datetime',
    '2024-01-02T25:00': 'text', 'hello 1': 'text', '1,234': 'text', NaN: 'text', Infinity: 'text',
  }
  for (const [text, type] of Object.entries(cases)) assert.equal(valueType(String(text)), type, JSON.stringify(text))
  assert.equal(mergeTypes('integer', 'decimal'), 'decimal')
  assert.equal(mergeTypes('integer', 'empty'), 'integer')
  assert.equal(mergeTypes(undefined, 'date'), 'date')
  assert.equal(mergeTypes('date', 'datetime'), 'datetime')
  assert.equal(mergeTypes('integer', 'text'), 'text')
  assert.equal(mergeTypes('integer', 'bigint'), 'bigint')
})

test('output names', () => {
  assert.equal(outputName('sales.csv', { suffix: '-clean' }), 'sales-clean.csv')
  assert.equal(outputName('sales.csv', { ext: '.json' }), 'sales.json')
  assert.equal(outputName('report.final.tsv', { ext: 'csv' }), 'report.final.csv')
  assert.equal(outputName('', { ext: '.sql' }), 'data.sql')
})
