import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  floorDiv, guessUnit, isNumeric, parseTimestamp, nsToMs, timeZones, isTimeZone, zoneParts, wallToUtcMs, zoneOffset, formatOffset,
  zonedWallToMs, parseDateTime, isoInZone, calendarInfo, relativeTo, epochValues, describeInstant, convertInput, convertLines,
  zoneSearchText,
} from './dev-encode-timestamp.js'

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)
const row = (rows, label) => rows.find(r => r.label === label)?.value

test('floor division for dates before 1970', () => {
  assert.equal(floorDiv(7n, 2n), 3n)
  assert.equal(floorDiv(-7n, 2n), -4n)
  assert.equal(floorDiv(-8n, 2n), -4n)
})

test('the unit is guessed from the number of digits', () => {
  assert.equal(guessUnit('1700000000'), 's')
  assert.equal(guessUnit('99999999999'), 's', '11 digits are still seconds (year 5138)')
  assert.equal(guessUnit('100000000000'), 'ms', '12 digits are milliseconds (1973)')
  assert.equal(guessUnit('1700000000000'), 'ms')
  assert.equal(guessUnit('1700000000000000'), 'us')
  assert.equal(guessUnit('1700000000000000000'), 'ns')
  assert.equal(guessUnit('-86400'), 's')
  assert.equal(guessUnit('0'), 's')
  assert.equal(isNumeric('1,700,000,000'), true)
  assert.equal(isNumeric('2024-05-01'), false)
})

test('timestamps in every unit, kept exact', () => {
  assert.deepEqual(parseTimestamp('1700000000'), { ns: 1700000000000000000n, unit: 's' })
  assert.deepEqual(parseTimestamp('1700000000123'), { ns: 1700000000123000000n, unit: 'ms' })
  assert.deepEqual(parseTimestamp('1700000000123456'), { ns: 1700000000123456000n, unit: 'us' })
  assert.deepEqual(parseTimestamp('1700000000123456789'), { ns: 1700000000123456789n, unit: 'ns' })
  assert.deepEqual(parseTimestamp('1700000000.5'), { ns: 1700000000500000000n, unit: 's' })
  assert.deepEqual(parseTimestamp('1_700_000_000'), { ns: 1700000000000000000n, unit: 's' })
  assert.deepEqual(parseTimestamp('1700000000', 'ms'), { ns: 1700000000000000n, unit: 'ms' })
  assert.deepEqual(parseTimestamp('-1'), { ns: -1000000000n, unit: 's' })
  assert.throws(() => parseTimestamp('12abc'), /whole number of seconds/)
  assert.throws(() => parseTimestamp('9999999999999999999', 's'), /outside the range/)
  assert.equal(nsToMs(-1n), -1, 'one nanosecond before 1970 is in the millisecond before it')
})

test('epoch values', () => {
  assert.deepEqual(epochValues(1700000000123456789n), {
    seconds: '1700000000.123456789', milliseconds: '1700000000123', microseconds: '1700000000123456', nanoseconds: '1700000000123456789',
  })
  assert.equal(epochValues(-1500000000n).seconds, '-2.5')
  assert.equal(epochValues(-1500000000n).milliseconds, '-1500')
})

test('time zones come from Intl', () => {
  const zones = timeZones()
  assert.equal(zones[0], 'UTC')
  assert.ok(zones.length > 300)
  assert.ok(zones.includes('America/New_York'))
  assert.equal(isTimeZone('Asia/Kolkata'), true)
  assert.equal(isTimeZone('Mars/Olympus'), false)
})

test('zones can be found by their newer names and with spaces', () => {
  assert.equal(zoneSearchText('Asia/Calcutta'), 'Asia/Calcutta Asia/Calcutta Kolkata')
  assert.match(zoneSearchText('Europe/Kiev'), /Kyiv/)
  assert.equal(zoneSearchText('America/New_York'), 'America/New_York America/New York')
  assert.equal(zoneSearchText('UTC'), 'UTC UTC')
  // Every zone the engine lists can be found by the name itself.
  for (const zone of timeZones()) assert.ok(zoneSearchText(zone).startsWith(zone), zone)
})

test('zone offsets, including half hours and daylight saving', () => {
  assert.equal(zoneOffset(Date.UTC(2024, 0, 15), 'America/New_York'), -300)
  assert.equal(zoneOffset(Date.UTC(2024, 6, 15), 'America/New_York'), -240)
  assert.equal(zoneOffset(Date.UTC(2024, 0, 15), 'Asia/Kolkata'), 330)
  assert.equal(zoneOffset(Date.UTC(2024, 0, 15), 'Asia/Kathmandu'), 345)
  assert.equal(zoneOffset(Date.UTC(2024, 0, 15), 'UTC'), 0)
  assert.equal(formatOffset(330), '+05:30')
  assert.equal(formatOffset(-300), '-05:00')
  assert.equal(formatOffset(0, true), 'Z')
  assert.deepEqual(zoneParts(Date.UTC(2024, 1, 29, 23, 30), 'Asia/Tokyo'), { year: 2024, month: 3, day: 1, hour: 8, minute: 30, second: 0, weekday: 'Friday' })
})

test('wall-clock times in a zone, with the DST gap and overlap', () => {
  const ny = fields => zonedWallToMs(fields, 'America/New_York')
  assert.deepEqual(ny({ year: 2024, month: 1, day: 15, hour: 12 }), { ms: Date.UTC(2024, 0, 15, 17), ambiguous: false, skipped: false })
  const gap = ny({ year: 2024, month: 3, day: 10, hour: 2, minute: 30 })
  assert.equal(gap.skipped, true)
  assert.equal(gap.ms, Date.UTC(2024, 2, 10, 7, 30), '02:30 does not exist; it becomes 03:30 EDT')
  const overlap = ny({ year: 2024, month: 11, day: 3, hour: 1, minute: 30 })
  assert.equal(overlap.ambiguous, true)
  assert.equal(overlap.ms, Date.UTC(2024, 10, 3, 5, 30), 'the first 01:30 (EDT)')
  // Date.UTC would read year 50 as 1950; wallToUtcMs keeps it as year 50.
  const year50 = new Date(Date.UTC(2000, 5, 1))
  year50.setUTCFullYear(50)
  assert.equal(wallToUtcMs({ year: 50, month: 6, day: 1 }), year50.getTime())
  assert.equal(new Date(wallToUtcMs({ year: 50, month: 6, day: 1 })).getUTCFullYear(), 50)
})

test('reading dates', () => {
  const utc = text => parseDateTime(text, 'UTC').ms
  assert.equal(utc('2024-05-01'), Date.UTC(2024, 4, 1))
  assert.equal(utc('2024-05-01T12:30'), Date.UTC(2024, 4, 1, 12, 30))
  assert.equal(utc('2024-05-01 12:30:15.25'), Date.UTC(2024, 4, 1, 12, 30, 15, 250))
  assert.equal(utc('2024-05-01T12:30:00Z'), Date.UTC(2024, 4, 1, 12, 30))
  assert.equal(utc('2024-05-01T12:30:00+02:00'), Date.UTC(2024, 4, 1, 10, 30))
  assert.equal(utc('2024-05-01T12:30:00-0530'), Date.UTC(2024, 4, 1, 18, 0))
  assert.equal(parseDateTime('2024-05-01T12:00', 'Asia/Tokyo').ms, Date.UTC(2024, 4, 1, 3))
  assert.equal(parseDateTime('2024-05-01T12:00Z', 'Asia/Tokyo').hadOffset, true)
  assert.equal(utc('Tue, 14 Nov 2023 22:13:20 GMT'), 1700000000000)
  assert.equal(utc('14 Nov 2023 17:13:20 -0500'), 1700000000000)
  assert.equal(utc('Tue, 14 Nov 2023 14:13:20 PST'), 1700000000000)
  assert.equal(utc('Tue Nov 14 2023 17:13:20 GMT-0500 (Eastern Standard Time)'), 1700000000000)
  assert.equal(utc('+012345-01-01'), wallToUtcMs({ year: 12345, month: 1, day: 1 }))
  assert.throws(() => utc('2023-02-29'), /2023 has no day 29 in month 2/)
  assert.equal(utc('2024-02-29'), Date.UTC(2024, 1, 29))
  assert.throws(() => utc('2024-13-01'), /no month 13/)
  assert.throws(() => utc('2024-05-01T25:00'), /does not exist/)
  assert.throws(() => utc('05/01/2024'), /year-month-day/)
  assert.throws(() => utc('next tuesday'), /Enter a Unix timestamp/)
  assert.throws(() => utc('14 Nov 2023 10:00 XYZ'), /“XYZ” is not a time zone/)
})

test('dates past the end of the calendar give the plain range message, not a raw error', () => {
  for (const text of ['+275761-01-01T00:00:00Z', '+275761-01-01', '-271822-01-01T00:00Z', '+275760-09-13T00:00:00-01:00']) {
    assert.throws(() => parseDateTime(text, 'America/New_York'), /outside the range of dates/, text)
    assert.throws(() => convertInput(text, { timeZone: 'America/New_York', now: NOW }), /outside the range of dates/, text)
  }
  assert.equal(parseDateTime('+275760-09-13T00:00:00Z', 'UTC').ms, 8640000000000000, 'the last instant a Date can hold still works')
  assert.match(convertLines(['+275761-01-01T00:00:00Z', '+275761-01-01'], { timeZone: 'Asia/Kolkata' }).rows[1][1], /outside the range of dates/)
})

test('ISO strings in a zone and calendar facts', () => {
  assert.equal(isoInZone(1700000000000, 'America/New_York'), '2023-11-14T17:13:20-05:00')
  assert.equal(isoInZone(1700000000123, 'Asia/Kolkata'), '2023-11-15T03:43:20.123+05:30')
  assert.equal(isoInZone(1700000000000, 'UTC'), '2023-11-14T22:13:20Z')
  assert.equal(isoInZone(-62198755200000, 'UTC'), '-000001-01-01T00:00:00Z', '2 BC is year -1')
  assert.deepEqual(calendarInfo({ year: 2023, month: 11, day: 14 }), { dayOfYear: 318, week: 46, weekYear: 2023, isoWeek: '2023-W46' })
  assert.equal(calendarInfo({ year: 2021, month: 1, day: 3 }).isoWeek, '2020-W53', 'early January can belong to the last week of the year before')
  assert.equal(calendarInfo({ year: 2024, month: 12, day: 30 }).isoWeek, '2025-W01')
  assert.equal(calendarInfo({ year: 2024, month: 12, day: 31 }).dayOfYear, 366)
  assert.equal(calendarInfo({ year: 2026, month: 1, day: 1 }).isoWeek, '2026-W01', 'a Thursday starts week 1')
  assert.equal(calendarInfo({ year: 2027, month: 1, day: 1 }).isoWeek, '2026-W53', '2026 has 53 weeks')
  assert.equal(calendarInfo({ year: 2023, month: 1, day: 1 }).isoWeek, '2022-W52')
  assert.equal(calendarInfo({ year: 2023, month: 1, day: 2 }).isoWeek, '2023-W01')
})

test('relative time', () => {
  assert.equal(relativeTo(NOW - 3 * 86400000, NOW, 'en'), '3 days ago')
  assert.equal(relativeTo(NOW + 2 * 3600000, NOW, 'en'), 'in 2 hours')
  assert.equal(relativeTo(NOW - 86400000, NOW, 'en'), 'yesterday')
  assert.equal(relativeTo(NOW, NOW, 'en'), 'now')
})

test('describing an instant', () => {
  const rows = describeInstant(1700000000000000000n, 'America/New_York', { now: NOW, locale: 'en-US' })
  assert.equal(row(rows, 'Unix time (seconds)'), '1700000000')
  assert.equal(row(rows, 'Milliseconds'), '1700000000000')
  assert.equal(row(rows, 'ISO 8601 in UTC'), '2023-11-14T22:13:20Z')
  assert.equal(row(rows, 'ISO 8601 in America/New_York'), '2023-11-14T17:13:20-05:00')
  assert.equal(row(rows, 'Readable'), 'Tuesday, November 14, 2023 at 5:13:20 PM EST')
  assert.equal(row(rows, 'Email and HTTP (RFC 2822)'), 'Tue, 14 Nov 2023 22:13:20 GMT')
  assert.equal(row(rows, 'Relative to now'), '3 years ago')
  assert.equal(row(rows, 'Day of the week'), 'Tuesday')
  assert.equal(row(rows, 'Day of the year'), '318')
  assert.equal(row(rows, 'ISO week'), '2023-W46')
  assert.equal(row(rows, 'Spreadsheet date number'), '45244.717593')
  assert.equal(row(describeInstant(0n, 'UTC', { now: NOW, locale: 'en-US' }), 'Spreadsheet date number'), '25569')
})

test('converting input: seconds versus milliseconds, dates and notes', () => {
  const seconds = convertInput('1700000000', { timeZone: 'UTC', now: NOW, locale: 'en-US' })
  const millis = convertInput('1700000000000', { timeZone: 'UTC', now: NOW, locale: 'en-US' })
  assert.equal(row(seconds.rows, 'ISO 8601 in UTC'), row(millis.rows, 'ISO 8601 in UTC'))
  assert.match(seconds.note, /Read as seconds/)
  assert.match(millis.note, /Read as milliseconds/)
  assert.equal(row(convertInput('1700000000', { unit: 'ms', timeZone: 'UTC', now: NOW }).rows, 'ISO 8601 in UTC'), '1970-01-20T16:13:20Z')
  assert.equal(convertInput('1700000000', { unit: 's', timeZone: 'UTC', now: NOW }).note, '')
  const date = convertInput('2024-11-03 01:30', { timeZone: 'America/New_York', now: NOW })
  assert.match(date.note, /Read as a time in America\/New_York. That time happens twice/)
  assert.equal(row(date.rows, 'Unix time (seconds)'), String(Date.UTC(2024, 10, 3, 5, 30) / 1000))
  assert.match(convertInput('2024-03-10 02:30', { timeZone: 'America/New_York', now: NOW }).note, /skipped there/)
  assert.equal(convertInput('2024-05-01T00:00:00Z', { timeZone: 'UTC', now: NOW }).note, '')
  assert.throws(() => convertInput('banana', { timeZone: 'UTC' }), /Enter a Unix timestamp/)
})

test('every row has its own label, also in UTC (the page keys rows by them)', () => {
  for (const timeZone of ['UTC', 'America/New_York']) {
    const labels = describeInstant(1700000000000000000n, timeZone, { now: NOW, locale: 'en-US' }).map(r => r.label)
    assert.equal(new Set(labels).size, labels.length, timeZone)
  }
  assert.equal(describeInstant(0n, 'UTC', { now: NOW }).some(r => r.label === 'ISO 8601 in UTC'), true)
})

test('converting a list of lines', () => {
  const { columns, rows } = convertLines(['1700000000', '', '1700000000123', 'oops', '2024-05-01T12:00:00+02:00'], { timeZone: 'Asia/Kolkata' })
  assert.deepEqual(columns, ['Input', 'UTC', 'Asia/Kolkata', 'Unix seconds'])
  assert.equal(rows.length, 4)
  assert.deepEqual(rows[0], ['1700000000', '2023-11-14T22:13:20.000Z', '2023-11-15T03:43:20+05:30', '1700000000'])
  assert.deepEqual(rows[1].slice(2), ['2023-11-15T03:43:20.123+05:30', '1700000000.123'])
  assert.match(rows[2][1], /Enter a Unix timestamp/)
  assert.equal(rows[3][3], '1714557600')
  assert.ok(rows.every(r => r.length === columns.length))
  const utc = convertLines(['1700000000', 'oops'], { timeZone: 'UTC' })
  assert.deepEqual(utc.columns, ['Input', 'UTC', 'Unix seconds'], 'no second UTC column')
  assert.deepEqual(utc.rows[0], ['1700000000', '2023-11-14T22:13:20.000Z', '1700000000'])
  assert.equal(utc.rows[1].length, 3)
  assert.equal(convertLines(Array(1500).fill('1'), { limit: 1000 }).rows.length, 1000)
})
