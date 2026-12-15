import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseDate, dayNumber, fromDayNumber, weekday, addMonths, addYears, diffYMD, isoWeek, isoWeekMonday, isoWeeksInYear,
  usWeekNumber, dayOfYear, formatISODate, formatLongDate, countWorkdays, addWorkdays, parseHolidays, ymdWords, todayISO,
} from './dates.js'

const d = text => parseDate(text)
const utcDays = (y, m, day) => {
  const date = new Date(Date.UTC(2000, m - 1, day))
  date.setUTCFullYear(y)
  return Math.round(date.getTime() / 86400000)
}

test('day numbers match Date.UTC and round-trip', () => {
  for (const [y, m, day] of [[1970, 1, 1], [1969, 12, 31], [2000, 2, 29], [1900, 3, 1], [1, 1, 1], [9999, 12, 31], [2026, 12, 8], [1582, 10, 15], [50, 6, 30]]) {
    assert.equal(dayNumber({ year: y, month: m, day }), utcDays(y, m, day), `${y}-${m}-${day}`)
  }
  for (let n = -719162; n <= 2932896; n += 997) assert.equal(dayNumber(fromDayNumber(n)), n)
  assert.deepEqual(fromDayNumber(0), { year: 1970, month: 1, day: 1 })
})

test('parsing rejects impossible dates', () => {
  assert.deepEqual(d('2024-02-29'), { year: 2024, month: 2, day: 29 })
  assert.equal(d('2026-02-29'), null)
  assert.equal(d('2026-13-01'), null)
  assert.equal(d('2026-04-31'), null)
  assert.equal(d('Hello world 123'), null)
  assert.equal(d(''), null)
  assert.equal(d('26-1-1'), null)
})

test('weekdays', () => {
  assert.equal(weekday(0), 4, '1970-01-01 was a Thursday')
  assert.equal(weekday(dayNumber(d('2026-12-08'))), 2, 'Tuesday')
  assert.equal(weekday(dayNumber(d('2000-01-01'))), 6, 'Saturday')
  assert.equal(weekday(dayNumber(d('1900-01-01'))), 1, 'Monday')
  assert.equal(formatLongDate(d('2026-12-08')), 'Tuesday, 8 December 2026')
})

test('adding months keeps the day or uses the last day of the month', () => {
  assert.equal(formatISODate(addMonths(d('2024-01-31'), 1)), '2024-02-29')
  assert.equal(formatISODate(addMonths(d('2023-01-31'), 1)), '2023-02-28')
  assert.equal(formatISODate(addMonths(d('2026-03-31'), -1)), '2026-02-28')
  assert.equal(formatISODate(addMonths(d('2026-12-15'), 1)), '2027-01-15')
  assert.equal(formatISODate(addMonths(d('2026-01-15'), -13)), '2024-12-15')
  assert.equal(formatISODate(addYears(d('2024-02-29'), 1)), '2025-02-28')
  assert.equal(formatISODate(addYears(d('2024-02-29'), 4)), '2028-02-29')
})

test('years, months and days between dates', () => {
  const ymd = (a, b) => { const r = diffYMD(d(a), d(b)); return [r.years, r.months, r.days] }
  assert.deepEqual(ymd('2023-01-31', '2023-03-01'), [0, 1, 1])
  assert.deepEqual(ymd('2024-01-31', '2024-02-29'), [0, 1, 0])
  assert.deepEqual(ymd('1990-05-15', '2026-12-08'), [36, 6, 23])
  assert.deepEqual(ymd('2000-02-29', '2001-02-28'), [1, 0, 0])
  assert.deepEqual(ymd('2000-02-29', '2001-02-27'), [0, 11, 29])
  assert.deepEqual(ymd('2026-12-08', '2026-12-08'), [0, 0, 0])
  assert.deepEqual(ymd('2026-01-01', '2026-12-31'), [0, 11, 30])
  assert.equal(ymdWords({ years: 1, months: 0, days: 2 }), '1 year 2 days')
  assert.equal(ymdWords({ years: 0, months: 0, days: 0 }), '0 days')
})

test('ISO and US week numbers', () => {
  assert.deepEqual(isoWeek(d('2026-12-08')), { year: 2026, week: 50, day: 2 })
  assert.deepEqual(isoWeek(d('2021-01-01')), { year: 2020, week: 53, day: 5 })
  assert.deepEqual(isoWeek(d('2024-12-30')), { year: 2025, week: 1, day: 1 })
  assert.deepEqual(isoWeek(d('2008-12-29')), { year: 2009, week: 1, day: 1 })
  assert.deepEqual(isoWeek(d('2027-01-03')), { year: 2026, week: 53, day: 7 })
  assert.equal(isoWeeksInYear(2026), 53)
  assert.equal(isoWeeksInYear(2025), 52)
  assert.equal(isoWeeksInYear(2020), 53)
  assert.equal(isoWeeksInYear(2015), 53)
  assert.equal(formatISODate(fromDayNumber(isoWeekMonday(2026, 1))), '2025-12-29')
  assert.equal(formatISODate(fromDayNumber(isoWeekMonday(2026, 53))), '2026-12-28')
  assert.equal(usWeekNumber(d('2026-12-08')), 50)
  assert.equal(usWeekNumber(d('2026-01-01')), 1)
  assert.equal(usWeekNumber(d('2026-01-04')), 2, 'Sunday starts week 2')
  assert.equal(usWeekNumber(d('2026-12-31')), 53)
  assert.equal(dayOfYear(d('2026-12-08')), 342)
  assert.equal(dayOfYear(d('2024-12-31')), 366)
})

test('working days: December 2026', () => {
  const a = dayNumber(d('2026-12-01'))
  const b = dayNumber(d('2026-12-31'))
  assert.equal(countWorkdays(a, b).workdays, 23)
  assert.equal(countWorkdays(a, b, [6, 0], new Set([dayNumber(d('2026-12-25'))])).workdays, 22)
  assert.equal(countWorkdays(a, b, [6, 0], new Set([dayNumber(d('2026-12-26'))])).workdays, 23, 'a Saturday holiday is not counted twice')
  assert.equal(countWorkdays(a, b, [5, 6]).workdays, 23)
  assert.equal(countWorkdays(a, b, [0]).workdays, 27)
  assert.equal(countWorkdays(a, b, []).workdays, 31)
  assert.equal(countWorkdays(a, a).workdays, 1)
  // The closed form agrees with a plain day-by-day count.
  for (let start = -400; start < 400; start += 37) {
    for (const length of [0, 1, 5, 6, 7, 13, 100]) {
      let loop = 0
      for (let n = start; n <= start + length; n++) if (![5, 6].includes(weekday(n))) loop++
      assert.equal(countWorkdays(start, start + length, [5, 6]).workdays, loop)
    }
  }
})

test('adding working days', () => {
  const day = text => dayNumber(d(text))
  const iso = n => formatISODate(fromDayNumber(n))
  assert.equal(iso(addWorkdays(day('2026-12-24'), 1).day), '2026-12-25')
  assert.equal(iso(addWorkdays(day('2026-12-24'), 1, [6, 0], new Set([day('2026-12-25')])).day), '2026-12-28')
  assert.equal(iso(addWorkdays(day('2026-12-31'), 5).day), '2027-01-07')
  assert.equal(iso(addWorkdays(day('2026-12-28'), -1).day), '2026-12-25')
  assert.equal(iso(addWorkdays(day('2026-12-26'), 0).day), '2026-12-26')
  assert.deepEqual(addWorkdays(day('2026-12-24'), 1, [6, 0], new Set([day('2026-12-25')])), { day: day('2026-12-28'), skippedWeekend: 2, skippedHolidays: 1 })
})

test('holiday lists', () => {
  assert.equal(parseHolidays('2026-12-25, 2027-01-01\n2026-12-25').days.size, 2)
  assert.equal(parseHolidays('').days.size, 0)
  assert.match(parseHolidays('2026-12-25 christmas').error, /"christmas" is not a date/)
})

test('today uses the device date', () => {
  assert.equal(todayISO(new Date(2026, 11, 8, 23, 59)), '2026-12-08')
  assert.match(todayISO(), /^\d{4}-\d{2}-\d{2}$/)
})
