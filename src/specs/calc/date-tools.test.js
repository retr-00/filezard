import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues, visibleOptions } from '../util.js'

// Run in a zone with daylight saving time: calendar-date results must not change.
process.env.TZ = 'America/New_York'
const { dateDifference, addSubtractDays, workingDays, weekNumber, ageCalculator } = await import('./date-tools.js')

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value
const utcDiff = (a, b) => Math.round((Date.UTC(...b) - Date.UTC(...a)) / 86400000)

test('the test zone really has daylight saving time', () => {
  assert.notEqual(new Date(2026, 0, 15).getTimezoneOffset(), new Date(2026, 6, 15).getTimezoneOffset())
})

test('date difference', () => {
  const year = run(dateDifference, { start: '2026-01-01', end: '2026-12-31' })
  assert.equal(result(year, 'Days'), '364')
  assert.equal(result(year, 'Years, months and days'), '11 months 30 days')
  const inclusive = run(dateDifference, { start: '2026-01-01', end: '2026-12-31', includeEnd: true })
  assert.equal(result(inclusive, 'Days'), '365')
  assert.equal(result(inclusive, 'Years, months and days'), '1 year')
  assert.equal(result(inclusive, 'Weekdays (Mon–Fri)'), '261')
  assert.equal(result(inclusive, 'Weeks and days'), '52 weeks 1 day')
  // Leap years
  assert.equal(result(run(dateDifference, { start: '2024-02-28', end: '2024-03-01' }), 'Days'), '2')
  assert.equal(result(run(dateDifference, { start: '2023-02-28', end: '2023-03-01' }), 'Days'), '1')
  assert.equal(result(run(dateDifference, { start: '1900-01-01', end: '2000-01-01' }), 'Days'), '36,524')
  // Across the US and EU clock changes (in a DST zone): still whole days.
  assert.equal(result(run(dateDifference, { start: '2026-03-07', end: '2026-03-09' }), 'Days'), '2')
  assert.equal(result(run(dateDifference, { start: '2026-10-31', end: '2026-11-02' }), 'Days'), '2')
  assert.equal(result(run(dateDifference, { start: '2026-03-28', end: '2026-03-30' }), 'Days'), '2')
  assert.equal(result(run(dateDifference, { start: '2026-03-01', end: '2026-04-01' }), 'Days'), String(utcDiff([2026, 2, 1], [2026, 3, 1])))
  const swapped = run(dateDifference, { start: '2026-12-31', end: '2026-01-01' })
  assert.equal(result(swapped, 'Days'), '364')
  assert.equal(swapped.results[0].hint, 'The end date is before the start date')
  assert.equal(run(dateDifference, { start: '2026-02-30' }).error, 'Enter a valid start date (YYYY-MM-DD).')
})

test('add and subtract', () => {
  assert.equal(run(addSubtractDays, { start: '2026-12-08', days: 100 }).results[0].value, 'Thursday, 18 March 2027')
  const month = run(addSubtractDays, { start: '2024-01-31', days: 0, months: 1 })
  assert.equal(month.results[0].value, 'Thursday, 29 February 2024')
  assert.match(month.note, /31 Feb does not exist/)
  assert.equal(run(addSubtractDays, { start: '2024-02-29', days: 0, years: 1 }).results[0].value, 'Friday, 28 February 2025')
  assert.equal(run(addSubtractDays, { start: '2026-03-31', days: 0, months: 1, operation: 'subtract' }).results[0].value, 'Saturday, 28 February 2026')
  const mixed = run(addSubtractDays, { start: '2026-12-08', years: 1, months: 2, weeks: 3, days: 4 })
  assert.equal(result(mixed, 'As YYYY-MM-DD'), '2028-03-04') // 2028-02-08 + 25 days
  assert.equal(result(run(addSubtractDays, { start: '2026-12-08', days: 7, operation: 'subtract' }), 'Days from the start date'), '-7')
  assert.equal(run(addSubtractDays, { days: '' }).results[0].value.length > 0, true, 'blank amounts count as 0')
  assert.equal(run(addSubtractDays, { days: 1.5 }).error, 'Use whole numbers of years, months, weeks and days.')
  assert.equal(run(addSubtractDays, { start: '9999-12-01', months: 1 }).error, 'The result is outside the years 1 to 9999.')
})

test('working days', () => {
  const december = run(workingDays, { start: '2026-12-01', end: '2026-12-31' })
  assert.equal(december.results[0].value, '23')
  assert.equal(result(december, 'Weekend days'), '8')
  assert.equal(run(workingDays, { start: '2026-12-01', end: '2026-12-31', holidays: '2026-12-25' }).results[0].value, '22')
  assert.equal(run(workingDays, { start: '2026-12-01', end: '2026-12-31', weekend: 'sun' }).results[0].value, '27')
  assert.equal(run(workingDays, { mode: 'add', start: '2026-12-24', days: 1 }).results[0].value, 'Friday, 25 December 2026')
  const holiday = run(workingDays, { mode: 'add', start: '2026-12-24', days: 1, holidays: '2026-12-25' })
  assert.equal(holiday.results[0].value, 'Monday, 28 December 2026')
  assert.equal(result(holiday, 'Holidays skipped'), '1')
  assert.match(run(workingDays, { holidays: 'tomorrow' }).error, /YYYY-MM-DD/)
  assert.deepEqual(visibleOptions(workingDays, specValues(workingDays, { mode: 'add' })).map(o => o.key), ['mode', 'start', 'days', 'weekend', 'holidays'])
})

test('week numbers', () => {
  const out = run(weekNumber, { date: '2026-12-08' })
  assert.equal(out.results[0].value, 'Week 50')
  assert.equal(result(out, 'ISO week date'), '2026-W50-2')
  assert.equal(result(out, 'Week runs'), 'Monday, 7 December 2026 – Sunday, 13 December 2026')
  assert.equal(result(out, 'US week number (weeks start on Sunday)'), '50')
  assert.equal(result(out, 'Day of the year'), '342 of 365')
  assert.equal(result(out, 'Weeks in ISO year 2026'), '53')
  assert.equal(run(weekNumber, { date: '2021-01-01' }).results[0].hint, 'This day belongs to week 53 of 2020')
  const week = run(weekNumber, { mode: 'week', year: 2026, week: 53 })
  assert.equal(week.results[0].value, 'Monday, 28 December 2026')
  assert.equal(week.results[1].value, 'Sunday, 3 January 2027')
  assert.equal(run(weekNumber, { mode: 'week', year: 2025, week: 53 }).error, '2025 has 52 ISO weeks; enter a week from 1 to 52.')
})

test('age', () => {
  const out = run(ageCalculator, { birth: '1990-05-15', asOf: '2026-12-08' })
  assert.equal(out.results[0].value, '36 years')
  assert.equal(out.results[0].hint, 'and 6 months 23 days')
  assert.equal(result(out, 'Exact age'), '36 years 6 months 23 days')
  assert.equal(result(out, 'In days'), utcDiff([1990, 4, 15], [2026, 11, 8]).toLocaleString('en-US'))
  assert.equal(result(out, 'In months'), '438 months 23 days')
  assert.equal(result(out, 'Next birthday'), 'Saturday, 15 May 2027 (in 158 days)')
  assert.equal(result(out, 'Born on a'), ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(Date.UTC(1990, 4, 15)).getUTCDay()])
  const leap = run(ageCalculator, { birth: '2000-02-29', asOf: '2001-02-28' })
  assert.equal(leap.results[0].value, '1 year')
  assert.equal(leap.results[0].hint, 'Happy birthday!')
  const before = run(ageCalculator, { birth: '2000-02-29', asOf: '2001-02-27' })
  assert.equal(result(before, 'Exact age'), '11 months 29 days')
  assert.match(before.note, /28 February/)
  assert.equal(run(ageCalculator, { birth: '2030-01-01', asOf: '2026-12-08' }).error, 'The date of birth is after the "age on" date.')
})

test('copy buttons on the dates and week codes people paste elsewhere', () => {
  // CalcTool shows a copy button on primary results and on rows with copy: true.
  const copyable = out => out.results.filter(r => r.primary || r.copy).map(r => [r.label, r.value])
  assert.deepEqual(copyable(run(addSubtractDays, { start: '2026-12-08', days: 100 })), [['Date', 'Thursday, 18 March 2027'], ['As YYYY-MM-DD', '2027-03-18']])
  assert.deepEqual(copyable(run(workingDays, { mode: 'add', start: '2026-12-24', days: 1 })), [['Date', 'Friday, 25 December 2026'], ['As YYYY-MM-DD', '2026-12-25']])
  assert.deepEqual(copyable(run(workingDays, { start: '2026-12-01', end: '2026-12-31' })), [['Working days', '23']], 'counts keep no extra buttons')
  assert.deepEqual(copyable(run(weekNumber, { date: '2026-12-08' })), [['ISO week', 'Week 50'], ['ISO week date', '2026-W50-2']])
  assert.deepEqual(copyable(run(weekNumber, { mode: 'week', year: 2026, week: 53 })).map(r => r[0]), ['Starts', 'Ends', 'ISO week'])
  assert.equal(result(run(weekNumber, { mode: 'week', year: 2026, week: 53 }), 'ISO week'), '2026-W53')
  assert.deepEqual(copyable(run(dateDifference, { start: '2026-01-01', end: '2026-03-01' })).map(r => r[0]), ['Days', 'Years, months and days'])
})
