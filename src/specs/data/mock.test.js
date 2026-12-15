import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  hashSeed, seededRandom, parseFields, generateRows, formatMock, FIELD_TYPES, mockDataGenerator, mockCsvGenerator, mockJsonGenerator,
} from './mock.js'
import { readAllRows } from './csv-core.js'
import { specValues, visibleOptions } from '../util.js'

const run = (spec, overrides = {}) => spec.run('', specValues(spec, overrides))

test('seeds and the seeded generator', () => {
  assert.equal(hashSeed(''), 2166136261)
  assert.equal(hashSeed('a'), 0xe40c292c)
  const a = seededRandom(42)
  const b = seededRandom(42)
  const first = Array.from({ length: 1000 }, () => a())
  assert.deepEqual(first, Array.from({ length: 1000 }, () => b()))
  assert.ok(first.every(x => x >= 0 && x < 1))
  const mean = first.reduce((s, x) => s + x, 0) / first.length
  assert.ok(Math.abs(mean - 0.5) < 0.05, `mean ${mean}`)
  assert.notDeepEqual(first.slice(0, 5), Array.from({ length: 5 }, seededRandom(43)))
})

test('column list parsing', () => {
  const { fields } = parseFields('id: row\n# a comment\n\nAge: Integer(18, 90) ?10%\nstatus: one of (new, "in, progress", done)\nmail: E-Mail')
  assert.deepEqual(fields, [
    { name: 'id', type: 'row', args: [], blank: 0 },
    { name: 'Age', type: 'integer', args: ['18', '90'], blank: 10 },
    { name: 'status', type: 'pick', args: ['new', 'in, progress', 'done'], blank: 0 },
    { name: 'mail', type: 'email', args: [], blank: 0 },
  ])
  assert.match(parseFields('email: emial').error, /^Line 1: there is no type called “emial”\. Types: row number, uuid/)
  assert.match(parseFields('just words').error, /^Line 1: write a column as “name: type”/)
  assert.match(parseFields('n: integer(1, 5').error, /closing bracket/)
  assert.equal(parseFields('  \n# only comments').error, 'Add at least one column, for example “name: full name”.')
  const started = Date.now()
  parseFields(`${'x'.repeat(100000)}: ${'y'.repeat(100000)}`)
  assert.ok(Date.now() - started < 500, 'long lines are parsed in linear time')
})

test('generated values follow their types', () => {
  const { fields } = parseFields([
    'id: row(100)', 'uid: uuid', 'first: first name', 'email: email', 'phone: phone', 'ip: ip', 'n: integer(5, 7)', 'd: decimal(1, 2, 3)',
    'p: price(10, 20)', 'day: date(2024-02-01, 2024-02-29)', 'when: datetime(2024-01-01, 2024-01-01)', 't: time', 'flag: boolean',
    'c: color', 'lat: latitude', 'city: city', 'country: country', 'cc: country code', 'pick: pick(a, b)', 'web: url',
  ].join('\n'))
  const rows = generateRows(fields, 200, 7)
  assert.deepEqual(rows, generateRows(fields, 200, 7), 'the same seed gives the same rows')
  rows.forEach((r, i) => {
    const [id, uid, first, email, phone, ip, n, d, p, dayValue, when, t, flag, color, lat, city, country, cc, pick, web] = r
    assert.equal(id, 100 + i)
    assert.match(uid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.equal(typeof first, 'string')
    assert.match(email, /^[a-z0-9._]+@example\.(?:com|org|net)$/)
    assert.match(phone, /^\+1 \d{3}-555-01\d{2}$/)
    assert.match(ip, /^(?:192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/)
    assert.ok(n >= 5 && n <= 7 && Number.isInteger(n))
    assert.ok(d >= 1 && d <= 2 && String(d).replace(/^\d+\.?/, '').length <= 3)
    assert.ok(p >= 10 && p <= 20 && /^\d+(?:\.\d{1,2})?$/.test(String(p)), String(p))
    assert.ok(dayValue >= '2024-02-01' && dayValue <= '2024-02-29', dayValue)
    assert.match(when, /^2024-01-01T\d{2}:\d{2}:\d{2}$/)
    assert.match(t, /^\d{2}:\d{2}$/)
    assert.equal(typeof flag, 'boolean')
    assert.match(color, /^#[0-9a-f]{6}$/)
    assert.ok(Math.abs(lat) <= 90)
    assert.ok(typeof city === 'string' && typeof country === 'string' && /^[A-Z]{2}$/.test(cc))
    assert.ok(pick === 'a' || pick === 'b')
    assert.match(web, /^https:\/\/[a-z.]+example\.(?:com|org|net)\//)
  })
  // City, country and code come from the same place in a row.
  const place = generateRows(parseFields('city: city\ncountry: country').fields, 50, 3)
  assert.ok(place.every(([city, country]) => !(city === 'Paris' && country !== 'France')))
  const blanks = generateRows(parseFields('x: word ?50%').fields, 2000, 11).filter(r => r[0] === null).length
  assert.ok(blanks > 850 && blanks < 1150, `${blanks} blanks of 2000`)
  assert.ok(Object.keys(FIELD_TYPES).length >= 30)
})

test('output formats', async () => {
  const { fields } = parseFields('id: row\nname: full name\nscore: decimal(0, 10, 1)\nok: boolean\nnote: word ?100%')
  const names = fields.map(f => f.name)
  const rows = generateRows(fields, 5, 1)
  const csv = formatMock(names, fields, rows, { format: 'csv' })
  const parsed = await readAllRows(csv)
  assert.equal(parsed.rows.length, 6)
  assert.deepEqual(parsed.rows[0], names)
  assert.equal(parsed.rows[1][4], '')
  assert.match(formatMock(names, fields, rows, { format: 'tsv' }).split('\n')[0], /^id\tname\tscore\tok\tnote$/)
  const json = JSON.parse(formatMock(names, fields, rows, { format: 'json' }))
  assert.equal(json.length, 5)
  assert.equal(json[0].id, 1)
  assert.equal(json[0].note, null)
  assert.equal(typeof json[0].ok, 'boolean')
  assert.equal(formatMock(names, fields, rows, { format: 'jsonl' }).trim().split('\n').length, 5)
  const sql = formatMock(names, fields, rows, { format: 'sql', table: 'people', dialect: 'postgres' })
  assert.match(sql, /^CREATE TABLE people \(\n {2}id {4}INTEGER,\n {2}name {2}TEXT,\n {2}score NUMERIC\(\d+,1\),\n {2}ok {4}BOOLEAN,\n {2}note {2}TEXT\n\);/)
  assert.match(sql, /INSERT INTO people \(id, name, score, ok, note\) VALUES\n {2}\(1, '[^']+(?:''[^']+)*', [\d.]+, (?:TRUE|FALSE), NULL\)/)
})

test('generator spec: seeds, limits and presets', () => {
  const a = run(mockDataGenerator, { seed: 'demo' })
  const b = run(mockDataGenerator, { seed: 'demo' })
  assert.equal(a.output, b.output)
  assert.equal(a.output.split('\n')[0], 'id,first_name,last_name,email,city,country,signup_date,plan,monthly_spend,active')
  assert.equal(a.output.trim().split('\n').length, 26)
  assert.equal(a.stats.find(s => s.label === 'Seed').value, 'demo')
  const random = run(mockDataGenerator)
  assert.match(random.stats.find(s => s.label === 'Seed').value, /^\d+$/)
  assert.match(random.note, /Type the seed shown above/)
  assert.notEqual(run(mockDataGenerator, { seed: 'other' }).output, a.output)
  assert.equal(run(mockDataGenerator, { count: 50000, seed: 'x', fields: 'n: row' }).output.trim().split('\n').length, 10001, 'at most 10,000 rows')
  assert.match(run(mockDataGenerator, { fields: 'a: nope' }).error, /no type called “nope”/)
  assert.deepEqual(mockCsvGenerator.fixed, { format: 'csv' })
  assert.equal(visibleOptions(mockCsvGenerator).some(o => o.key === 'format'), false)
  const json = JSON.parse(run(mockJsonGenerator, { seed: 's', count: 3 }).output)
  assert.equal(json.length, 3)
  assert.equal(mockJsonGenerator.output.filename, 'mock-data.json')
})

test('the note above New data says how to get new rows while a seed is set', () => {
  // A seed repeats the rows, so pressing New data changes nothing until the seed is cleared.
  assert.equal(run(mockDataGenerator, { seed: 'demo' }).output, run(mockDataGenerator, { seed: 'demo' }).output)
  for (const spec of [mockDataGenerator, mockCsvGenerator, mockJsonGenerator]) {
    assert.equal(spec.regenerate, 'New data')
    assert.match(spec.notes, /Clear the seed to get new data\./)
  }
})

test('the download is named after the format', () => {
  const expected = {
    csv: ['mock-data.csv', 'text/csv'],
    tsv: ['mock-data.tsv', 'text/tab-separated-values'],
    json: ['mock-data.json', 'application/json'],
    jsonl: ['mock-data.jsonl', 'application/x-ndjson'],
    sql: ['mock-data.sql', 'application/sql'],
  }
  assert.deepEqual(Object.keys(expected), mockDataGenerator.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(expected)) {
    const out = run(mockDataGenerator, { format, seed: 's', count: 2 })
    assert.deepEqual([out.filename, out.type], file, format)
  }
  // The presets name their downloads as their own output settings do.
  for (const spec of [mockCsvGenerator, mockJsonGenerator]) {
    const out = run(spec, { seed: 's', count: 2 })
    assert.deepEqual([out.filename, out.type], [spec.output.filename, spec.output.type])
  }
  assert.equal(run(mockDataGenerator, { fields: 'a: nope' }).filename, undefined, 'an error has nothing to download')
})
