import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues, visibleOptions } from '../util.js'

// A device zone with daylight saving time, so "local" results are predictable.
process.env.TZ = 'Europe/London'
const {
  timeZoneConverter, durationCalculator, timeCalculator, relativeTime, iso8601Formatter, evaluateTimes, relativeUnit,
  parseIso8601, parseDateTime, parseClockTime,
} = await import('./time-tools.js')

const run = (spec, overrides = {}, ...extra) => spec.compute(specValues(spec, overrides), ...extra)
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('input parsing', () => {
  assert.deepEqual(parseDateTime('2026-12-08T14:30'), { year: 2026, month: 12, day: 8, hour: 14, minute: 30, second: 0 })
  assert.equal(parseDateTime('2026-02-30T10:00'), null)
  assert.equal(parseDateTime('Hello world 123'), null)
  assert.equal(parseClockTime('09:15'), 33300)
  assert.equal(parseClockTime('24:00'), null)
})

test('time zone conversion', () => {
  const out = run(timeZoneConverter, { datetime: '2026-12-08T14:30', from: 'Asia/Kolkata', to: 'UTC' })
  assert.equal(out.results[0].label, 'In UTC')
  assert.equal(out.results[0].value, 'Tue 8 Dec 2026, 09:00')
  assert.equal(result(out, '12-hour clock'), '9:00 AM')
  assert.equal(result(out, 'Time difference'), 'UTC is 5 h 30 min behind Kolkata')
  assert.equal(out.table.rows.length, 13)

  const tokyo = run(timeZoneConverter, { datetime: '2026-07-04T12:00', from: 'America/New_York', to: 'Asia/Tokyo' })
  assert.equal(tokyo.results[0].value, 'Sun 5 Jul 2026, 01:00')
  assert.equal(tokyo.results[0].hint, 'UTC+09:00, next day')
  assert.equal(result(tokyo, 'Time difference'), 'Tokyo is 13 h ahead of New York')
  assert.equal(result(tokyo, 'UTC'), '2026-07-04T16:00:00Z')

  assert.equal(run(timeZoneConverter, { datetime: '2026-12-08T12:00', from: 'UTC', to: 'Asia/Kathmandu' }).results[0].value, 'Tue 8 Dec 2026, 17:45')
  assert.equal(run(timeZoneConverter, { datetime: '2026-12-08T12:00', from: 'UTC', to: 'local' }).results[0].value, 'Tue 8 Dec 2026, 12:00')

  const gap = run(timeZoneConverter, { datetime: '2026-03-08T02:30', from: 'America/New_York', to: 'UTC' })
  assert.equal(gap.results[0].value, 'Sun 8 Mar 2026, 07:30')
  assert.match(gap.note, /does not exist/)
  const overlap = run(timeZoneConverter, { datetime: '2026-11-01T01:30', from: 'America/New_York', to: 'UTC' })
  assert.equal(overlap.results[0].value, 'Sun 1 Nov 2026, 05:30')
  assert.match(overlap.note, /happens twice.*UTC−04:00/)
})

test('durations between clock times and across clock changes', () => {
  const day = run(durationCalculator)
  assert.equal(day.results[0].value, '8 h 30 min')
  assert.equal(result(day, 'Decimal hours'), '8.5')
  assert.equal(result(day, 'Total minutes'), '510')
  const night = run(durationCalculator, { startTime: '22:00', endTime: '06:30' })
  assert.equal(night.results[0].value, '8 h 30 min')
  assert.match(night.note, /next day/)
  // New York, 8 March 2026: midnight to 04:00 is only 3 hours.
  const spring = run(durationCalculator, { mode: 'dates', start: '2026-03-08T00:00', end: '2026-03-08T04:00', zone: 'America/New_York' })
  assert.equal(spring.results[0].value, '3 h')
  assert.match(spring.note, /1 h less/)
  // London, 25 October 2026: midnight to 03:00 is 4 hours.
  const autumn = run(durationCalculator, { mode: 'dates', start: '2026-10-25T00:00', end: '2026-10-25T03:00', zone: 'local' })
  assert.equal(autumn.results[0].value, '4 h')
  assert.match(autumn.note, /1 h more/)
  const days = run(durationCalculator, { mode: 'dates', start: '2026-12-08T09:00', end: '2026-12-10T17:30', zone: 'UTC' })
  assert.equal(days.results[0].value, '2 d 8 h 30 min')
  assert.equal(result(days, 'Decimal hours'), '56.5')
  assert.equal(days.note, undefined)
  const backwards = run(durationCalculator, { mode: 'dates', start: '2026-12-08T10:00', end: '2026-12-08T09:00', zone: 'UTC' })
  assert.equal(backwards.results[0].label, 'Duration (the end is before the start)')
  assert.equal(backwards.results[0].value, '−1 h')
})

test('adding and subtracting times', () => {
  const out = run(timeCalculator)
  assert.equal(out.results[0].value, '3:55:15') // 2:45:00 + 1:30:15 − 0:20:00
  assert.equal(result(out, 'Total seconds'), '14,115')
  assert.equal(result(out, 'Decimal hours'), '3.920833333')
  assert.equal(result(out, 'In words'), '3 hours 55 minutes 15 seconds')
  assert.equal(evaluateTimes('45m * 4').seconds, 10800)
  assert.equal(evaluateTimes('(1:30 + 50m) / 2').seconds, 4200)
  assert.equal(evaluateTimes('1:30 - 2h').seconds, -1800)
  assert.equal(run(timeCalculator, { expression: '1:30 - 2h' }).results[0].value, '−0:30:00')
  assert.equal(evaluateTimes('1 day 2 hours').seconds, 93600)
  assert.equal(evaluateTimes('1.5h + 90 min').seconds, 10800)
  assert.equal(evaluateTimes('2 * 1:15').seconds, 9000)
  assert.equal(evaluateTimes('3h / 45m').ratio, 4)
  assert.equal(evaluateTimes('25:30', { twoPart: 'ms' }).seconds, 1530)
  assert.equal(evaluateTimes('1:02:03.5').seconds, 3723.5)
  assert.equal(run(timeCalculator, { expression: '1 day 2 hours' }).results.at(-1).value, '1 d 2:00:00')
  const errors = {
    '1:75': /below 60/,
    5: /Add units/,
    '5 + 2h': /Add a unit to 5/,
    '2h * 3h': /cannot be multiplied/,
    '2h / 0': /divide by zero/,
    'Hello world 123': /"Hello" is not a time unit/,
    '(1h + 2h': /closing bracket/,
    '1h )': /without a matching/,
    h: /Put a number before/,
  }
  for (const [expression, pattern] of Object.entries(errors)) assert.match(run(timeCalculator, { expression: String(expression) }).error, pattern, expression)
})

test('relative time wording', () => {
  const H = 3600000
  assert.deepEqual(relativeUnit(0), [0, 'second'])
  assert.deepEqual(relativeUnit(30000), [30, 'second'])
  assert.deepEqual(relativeUnit(-50 * 60000), [-1, 'hour'])
  assert.deepEqual(relativeUnit(23 * H), [1, 'day'])
  assert.deepEqual(relativeUnit(10 * 24 * H), [1, 'week'])
  assert.deepEqual(relativeUnit(-60 * 24 * H), [-2, 'month'])
  assert.deepEqual(relativeUnit(400 * 24 * H), [1, 'year'])
  const at = (target, extra = {}) => run(relativeTime, { target, reference: 'custom', referenceTime: '2026-12-08T12:00', ...extra })
  assert.equal(at('2026-12-11T12:00').results[0].value, 'in 3 days')
  assert.equal(at('2026-12-07T12:00').results[0].value, 'yesterday')
  assert.equal(at('2026-12-07T12:00', { numeric: 'always' }).results[0].value, '1 day ago')
  assert.equal(at('2026-12-08T12:02').results[0].value, 'in 2 minutes')
  assert.equal(at('2026-12-11T12:00', { locale: 'es' }).results[0].value, 'dentro de 3 días')
  assert.equal(at('2026-12-11T12:00', { locale: 'de' }).results[0].value, 'in 3 Tagen')
  assert.equal(at('2026-12-08T12:00').results[0].label, 'Same moment')
  // London, 29 March 2026: one calendar day is 23 hours.
  const dst = run(relativeTime, { target: '2026-03-29T12:00', reference: 'custom', referenceTime: '2026-03-28T12:00' })
  assert.equal(dst.results[0].value, 'tomorrow')
  assert.equal(result(dst, 'Exact difference'), '23 hours')
  const now = Date.UTC(2026, 11, 8, 12, 0)
  assert.equal(run(relativeTime, { target: '2026-12-08T10:00' }, now).results[0].value, '2 hours ago')
  assert.deepEqual(at('2026-12-11T12:00').table.rows[2], ['hour', 'in 72 hours'])
  assert.deepEqual(at('2026-11-20T12:00').table.rows[6], ['year', '0 years ago'], 'a past date is never worded as future')
  assert.deepEqual(at('2026-12-26T12:00').table.rows[6], ['year', 'in 0 years'])
  assert.deepEqual(visibleOptions(relativeTime).map(o => o.key), ['target', 'reference', 'locale', 'numeric', 'style'])
})

test('ISO 8601 formatting', () => {
  const out = run(iso8601Formatter, { datetime: '2026-12-08T14:30', zone: 'Asia/Kolkata' })
  assert.equal(out.results[0].value, '2026-12-08T14:30:00+05:30')
  assert.equal(result(out, 'UTC'), '2026-12-08T09:00:00Z')
  assert.equal(result(out, 'UTC with milliseconds'), '2026-12-08T09:00:00.000Z')
  assert.equal(result(out, 'Date'), '2026-12-08')
  assert.equal(result(out, 'Time with offset'), '14:30:00+05:30')
  assert.equal(result(out, 'Basic format'), '20261208T143000+0530')
  assert.equal(result(out, 'Week date'), '2026-W50-2')
  assert.equal(result(out, 'Ordinal date'), '2026-342')
  assert.equal(result(out, 'With zone name (RFC 9557)'), '2026-12-08T14:30:00+05:30[Asia/Kolkata]')
  assert.equal(result(out, 'Unix time (seconds)'), String(Date.UTC(2026, 11, 8, 9, 0) / 1000))
  assert.equal(run(iso8601Formatter, { datetime: '2026-07-01T12:00', zone: 'local' }).results[0].value, '2026-07-01T12:00:00+01:00')
  assert.equal(run(iso8601Formatter, { datetime: '2027-01-01T00:00', zone: 'UTC' }).results[0].value, '2027-01-01T00:00:00+00:00')
  assert.equal(result(run(iso8601Formatter, { datetime: '2027-01-01T00:00', zone: 'UTC' }), 'Week date'), '2026-W53-5')
})

test('ISO 8601 parsing', () => {
  const parse = text => run(iso8601Formatter, { mode: 'parse', text })
  const full = parse('2026-12-08T14:30:00+05:30')
  assert.equal(full.results[0].label, 'Valid ISO 8601 date and time')
  assert.equal(result(full, 'Same moment in UTC'), '2026-12-08T09:00:00.000Z')
  assert.equal(result(full, 'In your time zone (Europe/London)'), 'Tue 8 Dec 2026, 09:00:00 UTC')
  assert.equal(result(full, 'Offset'), 'UTC+05:30')
  assert.equal(result(parse('2026-W50-2'), 'Date'), 'Tuesday, 8 December 2026')
  assert.equal(parse('2026-W50-2').results[0].value, 'Week date')
  assert.equal(result(parse('2026-342'), 'Date'), 'Tuesday, 8 December 2026')
  assert.equal(result(parse('20261208T143000Z'), 'Same moment in UTC'), '2026-12-08T14:30:00.000Z')
  assert.equal(parse('20261208T143000Z').results[0].value, 'Calendar date (basic format)')
  assert.equal(result(parse('2026-12-08T14:30:00.5Z'), 'Same moment in UTC'), '2026-12-08T14:30:00.500Z')
  assert.equal(result(parse('2026-12-08T24:00:00Z'), 'Same moment in UTC'), '2026-12-09T00:00:00.000Z')
  assert.match(parse('2026-12-08T14:30').note, /no offset/)
  assert.match(parse('2026-12-08 14:30:00Z').note, /RFC 3339/)
  assert.equal(parse('2026-12-08T14:30:00+01:00[Europe/Paris]').note, undefined)
  assert.match(parse('2026-12-08T14:30:00+01:00[Asia/Tokyo]').note, /not what Asia\/Tokyo uses/)
  assert.equal(result(parse('2026-12-08T14:30[America/New_York]'), 'Same moment in UTC'), '2026-12-08T19:30:00.000Z')
  const duration = parse('P1DT2H30M')
  assert.equal(duration.results[0].value, '1 day, 2 hours, 30 minutes')
  assert.equal(result(duration, 'Total seconds'), '95,400')
  assert.equal(result(duration, 'h:mm:ss'), '26:30:00')
  assert.match(result(parse('P1Y2M'), 'Note'), /depends on the start date/)
  assert.equal(parse('2026-02-30').error, 'That date does not exist.')
  assert.match(parse('2025-W53').error, /52 ISO weeks/)
  assert.match(parse('2026-366').error, /365 days/)
  assert.match(parse('Hello world 123').error, /does not start with/)
  assert.match(parse('2026-12-08T25:00Z').error, /Hours go up to 23/)
  assert.match(parse('2026-12-08Tfoo').error, /After "T"/)
  assert.equal(parseIso8601('2026-12').dateForm, 'month')
  assert.equal(parseIso8601('P').error !== undefined, true, 'a bare P is not a duration')
})

// CalcTool shows a copy button on primary results and on rows with copy: true.
const copyable = out => out.results.filter(r => r.primary || r.copy).map(r => r.label)

test('copy buttons: every ISO 8601 format, and the machine-readable values elsewhere', () => {
  const formatted = run(iso8601Formatter, { datetime: '2026-12-08T14:30', zone: 'Asia/Kolkata' })
  assert.deepEqual(copyable(formatted), formatted.results.map(r => r.label), 'every format row')
  assert.equal(iso8601Formatter.copyResults, undefined, 'not copyResults: the parse mode has explanatory rows')
  const parsed = run(iso8601Formatter, { mode: 'parse', text: '2026-12-08T14:30:00+05:30' })
  assert.deepEqual(copyable(parsed), ['Valid ISO 8601 date and time', 'Same moment in UTC', 'Unix time (seconds)'])
  assert.deepEqual(copyable(run(iso8601Formatter, { mode: 'parse', text: 'P1Y2M' })), ['Valid ISO 8601 duration'], 'no button on the note')
  assert.deepEqual(copyable(run(timeZoneConverter, { datetime: '2026-12-08T09:00', from: 'UTC', to: 'Asia/Kolkata' })), ['In Kolkata', 'UTC'])
  const relative = run(relativeTime, { target: '2026-12-11T12:00', reference: 'custom', referenceTime: '2026-12-08T12:00' })
  assert.deepEqual(copyable(relative), ['In the future', 'JavaScript'])
  assert.equal(result(relative, 'JavaScript'), "new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(3, 'day')")
  // The copied code says what is shown, for every wording, length and language.
  for (const numeric of ['auto', 'always']) {
    for (const style of ['long', 'short', 'narrow']) {
      for (const locale of ['en', 'de', 'ja']) {
        const out = run(relativeTime, { target: '2026-12-11T12:00', reference: 'custom', referenceTime: '2026-12-08T12:00', numeric, style, locale })
        const code = result(out, 'JavaScript')
        // eslint-disable-next-line no-new-func
        assert.equal(new Function(`return ${code}`)(), out.results[0].value, code)
      }
    }
  }
  assert.equal(result(run(relativeTime, { target: '2026-12-11T12:00', reference: 'custom', referenceTime: '2026-12-08T12:00', style: 'short' }), 'JavaScript'),
    "new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' }).format(3, 'day')")
  assert.deepEqual(copyable(run(durationCalculator)), ['Duration'], 'plain numbers keep no button')
})
