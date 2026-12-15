import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FIELDS, parseField, parseCron, dayMatches, neverRuns, nextWallTime, wallClock, offsetMinutes, instantsFor,
  firstInstantAtOrAfter, nextRuns, formatOffset, formatClock, relativeTime, describeField, describeCron, startFrom, cronHelper, CronError,
  looksLikeCommand, stepNotes, dayRuleNote,
} from './dev-web-cron.js'
import { specValues } from '../util.js'

const field = key => FIELDS.find(f => f.key === key)
const iso = ms => new Date(ms).toISOString().slice(0, 16)
const runs = (expr, from, count, timeZone) => nextRuns(parseCron(expr), { from: Date.parse(from), count, timeZone })
const isoRuns = (...args) => runs(...args).runs.map(r => iso(r.at))

test('fields: lists, ranges, steps, names', () => {
  assert.deepEqual(parseField('*/15', field('minute')), [0, 15, 30, 45])
  assert.deepEqual(parseField('5/20', field('minute')), [5, 25, 45])
  assert.deepEqual(parseField('1-10/3,30', field('minute')), [1, 4, 7, 10, 30])
  assert.deepEqual(parseField('MON-FRI', field('dow')), [1, 2, 3, 4, 5])
  assert.deepEqual(parseField('sun,7', field('dow')), [0])
  assert.deepEqual(parseField('5-7', field('dow')), [0, 5, 6])
  assert.deepEqual(parseField('jan,Mar,dec', field('month')), [1, 3, 12])
  assert.deepEqual(parseField('*', field('dow')), [0, 1, 2, 3, 4, 5, 6])
  assert.deepEqual(parseField('?', field('dom')).length, 31)
  const bad = [['60', 'minute', /between 0 and 59/], ['5-1', 'hour', /runs backwards/], ['*/0', 'minute', /step/], ['L', 'dom', /Quartz/],
    ['1#2', 'dow', /Quartz/], ['15W', 'dom', /Quartz/], ['1,,2', 'minute', /empty item/], ['?', 'minute', /only allowed/], ['abc', 'month', /not a valid month/], ['1-2-3', 'hour', /not a valid range/]]
  for (const [text, key, message] of bad) assert.throws(() => parseField(text, field(key)), message, text)
})

test('expressions, macros and unsupported formats', () => {
  const s = parseCron(' 30  9 * *   1-5 ')
  assert.equal(s.normalized, '30 9 * * 1-5')
  assert.deepEqual([s.domStar, s.dowStar, s.wild], [true, false, false])
  assert.equal(parseCron('@daily').normalized, '0 0 * * *')
  assert.equal(parseCron('@HOURLY').wild, true)
  assert.equal(parseCron('@reboot').reboot, true)
  assert.throws(() => parseCron('0 0 12 * * ?'), /6 fields/)
  assert.throws(() => parseCron('0 0 12 * * ? 2026'), /7 fields/)
  assert.throws(() => parseCron('* * *'), /has 3/)
  assert.throws(() => parseCron('@sometimes'), /not a cron shortcut/)
  assert.throws(() => parseCron(''), CronError)
  assert.throws(() => parseCron('Hello world 123'), /has 3/)
})

test('a crontab line with a command, or a TZ= prefix, says what to remove', () => {
  const command = 'The text after "0 9 * * *" looks like a command. Paste only the five schedule fields, without the command.'
  // The form offers the device's time zone and UTC only, so the message must not send people to pick the prefix's zone
  // (and must stay true for TZ=UTC, a zone the form does offer).
  const prefix = name => `Remove the ${name}= prefix: paste only the five schedule fields. The prefix is not read: run times are listed in your own time zone or in UTC (see "Show run times in").`
  assert.throws(() => parseCron('0 9 * * * /usr/bin/backup.sh'), { message: command })
  assert.throws(() => parseCron('  0  9 * * *   /usr/bin/backup.sh --full > /dev/null 2>&1 '), { message: command })
  assert.throws(() => parseCron('0 9 * * * ./backup.sh'), { message: command })
  assert.throws(() => parseCron('0 9 * * * ~/bin/backup'), { message: command })
  assert.throws(() => parseCron('0 9 * * * backup.sh'), { message: command })
  assert.throws(() => parseCron('0 9 * * * [ -x /usr/sbin/tidy ] && /usr/sbin/tidy'), { message: command }, 'a later token gives the command away')
  assert.throws(() => parseCron('17 * * * MON-FRI root run-parts /etc/cron.hourly'), { message: /^The text after "17 \* \* \* MON-FRI" looks like a command\./ }, 'system crontab: user name and command')
  assert.throws(() => parseCron('TZ=UTC 0 9 * * *'), { message: prefix('TZ') })
  assert.throws(() => parseCron('CRON_TZ=Asia/Tokyo 0 6 * * *'), { message: prefix('CRON_TZ') })
  assert.deepEqual(cronHelper.options.find(o => o.key === 'zone').choices.map(c => c.value), ['local', 'UTC'], 'the zones the message names are the ones on offer')
  assert.throws(() => parseCron('TZ=UTC @daily'), /Remove the TZ= prefix/)
  assert.throws(() => parseCron('TZ=UTC 0 9 * * * /usr/bin/backup.sh'), /Remove the TZ= prefix/, 'the prefix is reported first')
  assert.throws(() => parseCron('MAILTO=me@example.com 0 9 * * * /usr/bin/backup.sh'), { message: 'Remove the MAILTO= setting: paste only the five schedule fields.' })
  assert.throws(() => parseCron('@daily /usr/bin/backup.sh'), { message: 'The text after "@daily" looks like a command. Paste only the schedule, without the command.' })
  assert.throws(() => parseCron('@REBOOT /usr/bin/start.sh'), /The text after "@REBOOT" looks like a command/)
  assert.throws(() => parseCron('@sometimes /usr/bin/backup.sh'), /"@sometimes" is not a cron shortcut/)
  // Six or seven schedule fields (Quartz, Spring, AWS) still get the message about formats.
  for (const schedule of ['0 0 9 * * MON-FRI', '0 15 10 ? * 6L', '0 15 10 ? * FRIL', '0 0 0 ? * THUL 2026', '0 15 10 ? * 6#3', '0 0 12 ? JAN,FEB WED 2026', '0 0 12 LW * ?', '0 18 ? * MON-FRI *', '0 0 12 * * ?']) {
    assert.throws(() => parseCron(schedule), { message: /^This has [67] fields\. Formats with seconds or years/ }, schedule)
  }
  assert.deepEqual(['/x', '.x', '~/x', 'echo', 'run_backup', 'café', '$HOME/x', 'monday'].map(looksLikeCommand), [true, true, true, true, true, true, true, true])
  assert.deepEqual(['*', '?', '*/5', '1-5', '2026', 'MON-FRI', 'jan,Feb', '6L', 'L', '15W', 'LW', '6#3', 'FRIL', 'thuL', 'FRI#3', '[', '&&', '2>&1'].map(looksLikeCommand), Array(18).fill(false))
  const options = specValues(cronHelper, { zone: 'UTC' })
  assert.equal(cronHelper.run('0 9 * * * /usr/bin/backup.sh', options).error, command)
  assert.equal(cronHelper.run('TZ=UTC 0 9 * * *', options).error, prefix('TZ'))
})

test('day-of-month and day-of-week: OR when both are set, AND when one starts with *', () => {
  const or = parseCron('0 0 1,15 * 3')
  assert.equal(dayMatches(or, 2026, 1, 1), true, 'the 1st (a Thursday)')
  assert.equal(dayMatches(or, 2026, 1, 7), true, 'a Wednesday')
  assert.equal(dayMatches(or, 2026, 1, 2), false)
  const and = parseCron('0 0 */2 * 1')
  assert.equal(dayMatches(and, 2026, 1, 5), true, 'Monday the 5th: odd day and Monday')
  assert.equal(dayMatches(and, 2026, 1, 12), false, 'Monday the 12th: even day')
  assert.equal(dayMatches(and, 2026, 1, 7), false)
})

test('schedules that can never run are recognised', () => {
  assert.equal(neverRuns(parseCron('0 0 31 2 *')), true)
  assert.equal(neverRuns(parseCron('0 0 30 2 *')), true)
  assert.equal(neverRuns(parseCron('0 0 31 4,6,9,11 *')), true)
  assert.equal(neverRuns(parseCron('0 0 31 4,5 *')), false)
  assert.equal(neverRuns(parseCron('0 0 29 2 *')), false)
  assert.equal(neverRuns(parseCron('0 0 31 2 1')), false, 'with both day fields set, every Monday in February matches')
})

test('wall-clock walking', () => {
  const s = parseCron('30 9 * * 1-5')
  assert.deepEqual(nextWallTime(s, { year: 2026, month: 12, day: 11, hour: 10, minute: 0 }, 2030), { year: 2026, month: 12, day: 14, hour: 9, minute: 30 })
  assert.deepEqual(nextWallTime(parseCron('0 0 1 1 *'), { year: 2026, month: 1, day: 1, hour: 0, minute: 1 }, 2030), { year: 2027, month: 1, day: 1, hour: 0, minute: 0 })
  assert.equal(nextWallTime(parseCron('0 0 30 2 *'), { year: 2026, month: 1, day: 1, hour: 0, minute: 0 }, 2040), null)
})

test('next runs in UTC, from a fixed instant, strictly after it', () => {
  assert.deepEqual(isoRuns('30 9 * * 1-5', '2026-12-08T10:00Z', 3, 'UTC'), ['2026-12-09T09:30', '2026-12-10T09:30', '2026-12-11T09:30'])
  assert.deepEqual(isoRuns('30 9 * * 1-5', '2026-12-08T09:30Z', 1, 'UTC'), ['2026-12-09T09:30'])
  assert.deepEqual(isoRuns('*/20 * * * *', '2026-01-01T00:05Z', 4, 'UTC'), ['2026-01-01T00:20', '2026-01-01T00:40', '2026-01-01T01:00', '2026-01-01T01:20'])
  assert.deepEqual(isoRuns('@monthly', '2026-01-15T00:00Z', 2, 'UTC'), ['2026-02-01T00:00', '2026-03-01T00:00'])
})

test('29 February and rare combinations are found quickly', () => {
  const start = Date.now()
  assert.deepEqual(isoRuns('0 0 29 2 *', '2026-01-01T00:00Z', 2, 'UTC'), ['2028-02-29T00:00', '2032-02-29T00:00'])
  // 29 February on a Sunday (day-of-week starts with *, so both must match).
  const sundays = isoRuns('0 0 29 2 */7', '2026-01-01T00:00Z', 2, 'UTC')
  assert.deepEqual(sundays, ['2032-02-29T00:00', '2060-02-29T00:00'])
  for (const s of sundays) assert.equal(new Date(`${s}Z`).getUTCDay(), 0)
  const never = runs('0 0 30 2 *', '2026-01-01T00:00Z', 3, 'UTC')
  assert.deepEqual([never.runs.length, never.exhausted], [0, true])
  assert.ok(Date.now() - start < 2000)
})

test('time zone helpers', () => {
  assert.deepEqual(wallClock(Date.UTC(2026, 0, 1, 12, 0), 'Asia/Kolkata'), { year: 2026, month: 1, day: 1, hour: 17, minute: 30, second: 0 })
  assert.equal(offsetMinutes(Date.UTC(2026, 6, 1), 'America/New_York'), -240)
  assert.equal(offsetMinutes(Date.UTC(2026, 0, 1), 'America/New_York'), -300)
  assert.equal(offsetMinutes(Date.UTC(2026, 0, 1), 'Asia/Kathmandu'), 345)
  assert.equal(formatOffset(-300), 'UTC−05:00')
  assert.equal(formatOffset(345), 'UTC+05:45')
  assert.equal(formatClock(0, 5, '12'), '12:05 AM')
  assert.equal(formatClock(13, 0, '12'), '1:00 PM')
  assert.equal(formatClock(9, 5), '09:05')
  assert.equal(relativeTime(30 * 60000), 'in 30 min')
  assert.equal(relativeTime(125 * 60000), 'in 2 h 5 min')
  assert.equal(relativeTime(5 * 86400000), 'in 5 days')
})

test('New York, clocks go forward (8 March 2026, 02:00 → 03:00)', () => {
  assert.deepEqual(instantsFor({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, 'America/New_York'), [])
  assert.equal(iso(firstInstantAtOrAfter({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, 'America/New_York')), '2026-03-08T07:00')
  // A fixed-time job in the skipped hour runs when the clocks change (03:00 EDT = 07:00 UTC).
  const fixed = runs('30 2 * * *', '2026-03-07T17:00Z', 2, 'America/New_York')
  assert.deepEqual(fixed.runs.map(r => [iso(r.at), r.kind]), [['2026-03-08T07:00', 'gap'], ['2026-03-09T06:30', 'normal']])
  assert.equal(fixed.events[0].kind, 'moved')
  // Two fixed times in the gap still run once.
  assert.deepEqual(isoRuns('0,30 2 * * *', '2026-03-08T05:00Z', 2, 'America/New_York'), ['2026-03-08T07:00', '2026-03-09T06:00'])
  // Jobs that run every half hour follow the clock: 02:00 and 02:30 are skipped.
  assert.deepEqual(isoRuns('*/30 * * * *', '2026-03-08T06:00Z', 3, 'America/New_York'), ['2026-03-08T06:30', '2026-03-08T07:00', '2026-03-08T07:30'])
})

test('New York, clocks go back (1 November 2026, 02:00 → 01:00)', () => {
  assert.deepEqual(instantsFor({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, 'America/New_York').map(iso), ['2026-11-01T05:30', '2026-11-01T06:30'])
  // A fixed time in the repeated hour runs once, at its first occurrence.
  assert.deepEqual(isoRuns('30 1 * * *', '2026-10-31T16:00Z', 2, 'America/New_York'), ['2026-11-01T05:30', '2026-11-02T06:30'])
  // An hourly job runs in both passes.
  const hourly = runs('30 * * * *', '2026-11-01T04:00Z', 4, 'America/New_York')
  assert.deepEqual(hourly.runs.map(r => [iso(r.at), r.kind]), [['2026-11-01T04:30', 'normal'], ['2026-11-01T05:30', 'normal'], ['2026-11-01T06:30', 'repeat'], ['2026-11-01T07:30', 'normal']])
  // Starting inside the second pass still finds the remaining repeated times.
  assert.deepEqual(isoRuns('*/20 * * * *', '2026-11-01T06:10Z', 3, 'America/New_York'), ['2026-11-01T06:20', '2026-11-01T06:40', '2026-11-01T07:00'])
  // ...and still explains the † marks on them (their first pass is already over).
  const second = runs('*/20 * * * *', '2026-11-01T06:10Z', 3, 'America/New_York')
  assert.deepEqual(second.runs.map(r => r.kind), ['repeat', 'repeat', 'normal'])
  assert.deepEqual(second.events.map(e => [e.kind, e.wall.hour, e.wall.minute]), [['twice', 1, 20], ['twice', 1, 40]])
  const legend = cronHelper.run('*/20 * * * *', specValues(cronHelper, { zone: 'America/New_York', count: 3 }), Date.parse('2026-11-01T06:10Z'))
  assert.match(legend.output, /Sun 2026-11-01 01:20 {2}UTC−05:00 †\n/)
  assert.match(legend.note, /^† 01:20 on 2026-11-01 happens twice/)
})

test('the number of runs is a whole number, whatever is typed', () => {
  // The shell clamps a number to 1-100 but does not round it: 2.5 used to throw a TypeError.
  assert.equal(runs('* * * * *', '2026-01-01T00:00Z', 2.5, 'UTC').runs.length, 2)
  assert.equal(runs('* * * * *', '2026-01-01T00:00Z', 0.4, 'UTC').runs.length, 1)
  assert.equal(runs('* * * * *', '2026-01-01T00:00Z', '3', 'UTC').runs.length, 3)
  assert.equal(runs('* * * * *', '2026-01-01T00:00Z', NaN, 'UTC').runs.length, 10)
  assert.equal(runs('0 0 29 2 *', '2026-01-01T00:00Z', 24.9, 'UTC').exhausted, false, '24 leap days in 100 years')
  const out = cronHelper.run('* * * * *', specValues(cronHelper, { zone: 'UTC', count: 2.5 }), Date.UTC(2026, 0, 1))
  assert.equal(out.error, undefined)
  assert.match(out.output, /Next 2 runs \(UTC\):/)
  assert.equal(out.table.rows.length, 2)
})

test('steps that do not fit their range are explained', () => {
  const notes = expr => stepNotes(parseCron(expr))
  assert.deepEqual(notes('*/45 * * * *'), ['Steps start again every hour: */45 in the minute field means minute 0, 45, not every 45 minutes.'])
  assert.deepEqual(notes('*/90 * * * *'), ['Steps start again every hour: */90 in the minute field means minute 0, not every 90 minutes.'])
  assert.deepEqual(notes('30/20 * * * *'), ['Steps start again every hour: 30/20 in the minute field means minute 30, 50, not every 20 minutes.'])
  assert.deepEqual(notes('*/7 * * * *'), ['Steps start again every hour: */7 in the minute field means minute 0, 7, 14, 21, 28, 35, …, not every 7 minutes.'])
  assert.deepEqual(notes('0 */5 * * *'), ['Steps start again every day: */5 in the hour field means hour 0, 5, 10, 15, 20, not every 5 hours.'])
  assert.deepEqual(notes('0 */25 * * *'), ['Steps start again every day: */25 in the hour field means hour 0, not every 25 hours.'])
  assert.deepEqual(notes('0 0 1 */5 *'), ['Steps start again every year: */5 in the month field means January, June, November, not every 5 months.'])
  assert.deepEqual(notes('*/45,*/45 */7 * * *').length, 2, 'one line for each different step')
  assert.deepEqual(notes('*/045 * * * *'), ['Steps start again every hour: */045 in the minute field means minute 0, 45, not every 45 minutes.'])
  assert.deepEqual(notes('*/99999999999999999999999 * * * *'), ['Steps start again every hour: */99999999999999999999999 in the minute field means minute 0, not every 99999999999999999999999 minutes.'])
  // Steps that divide the range, ranges with a step, and the day fields (described as "in a month", "of the week") need no line.
  for (const even of ['*/15 * * * *', '5/20 * * * *', '*/60 * * * *', '0 */6 * * *', '0 */24 * * *', '0 0 1 */3 *', '0 0 1 */12 *', '10-50/45 * * * *', '7/1 * * * *', '0 0 */10 * */2', '30 9 * * 1-5', '@hourly']) {
    assert.deepEqual(notes(even), [], even)
  }
  assert.deepEqual(stepNotes(parseCron('@reboot')), [])
  // The headline alone would mislead: the run list is hourly.
  const out = cronHelper.run('*/90 * * * *', specValues(cronHelper, { zone: 'UTC', count: 3 }), Date.UTC(2026, 11, 14, 6, 0))
  assert.match(out.output, /^Every 90 minutes\.\n/)
  assert.match(out.output, /\n\nSteps start again every hour: \*\/90 in the minute field means minute 0, not every 90 minutes\.\n\nNext 3 runs/)
  assert.deepEqual(out.table.rows.map(r => r[2]), ['07:00', '08:00', '09:00'])
})

test('how the two day fields combine is always said', () => {
  const either = 'Both day fields are set, so it runs on days that match either of them.'
  assert.equal(dayRuleNote(parseCron('0 0 1,15 * 3')), either)
  assert.equal(dayRuleNote(parseCron('0 0 13 * FRI')), either)
  assert.equal(dayRuleNote(parseCron('0 0 */2 * 1')), 'The day-of-month field starts with *, so it runs only on days that match both day fields.')
  assert.equal(dayRuleNote(parseCron('0 0 29 2 */7')), 'The day-of-week field starts with *, so it runs only on days that match both day fields.')
  assert.equal(dayRuleNote(parseCron('0 0 */2 * */2')), 'The day-of-month and day-of-week fields start with *, so it runs only on days that match both day fields.')
  assert.equal(dayRuleNote(parseCron('0 0 ?/2 * 1')), 'The day-of-month field starts with * or ?, so it runs only on days that match both day fields.')
  for (const one of ['30 9 * * 1-5', '0 0 1 * *', '0 0 * * *', '0 0 ? * 1', '0 0 1 * ?', '0 0 */1 * 1', '@weekly', '@reboot']) assert.equal(dayRuleNote(parseCron(one)), '', one)
  // "every 2 days in a month, and on Monday" reads like either; the runs are Mondays on odd days only.
  const out = cronHelper.run('0 0 */2 * 1', specValues(cronHelper, { zone: 'UTC', count: 3 }), Date.UTC(2026, 11, 14, 6, 0))
  assert.match(out.output, /\n\nThe day-of-month field starts with \*, so it runs only on days that match both day fields\.\n\nNext 3 runs/)
  assert.deepEqual(out.table.rows.map(r => [r[1], r[3]]), [['2026-12-21', 'Monday'], ['2027-01-11', 'Monday'], ['2027-01-25', 'Monday']])
})

test('"Start from" includes a run at that very minute and reads a repeated hour as its first pass', () => {
  const run = (input, o) => cronHelper.run(input, specValues(cronHelper, o), Date.UTC(2026, 11, 14, 6, 0))
  const rows = (input, o) => run(input, o).table.rows.map(r => `${r[1]} ${r[2]} ${r[5]}`)
  // Every shortcut runs at 00:00, the time a date picked for a check usually has.
  assert.deepEqual(rows('@monthly', { zone: 'UTC', from: '2027-03-01T00:00', count: 2 }), ['2027-03-01 00:00 at the start', '2027-04-01 00:00 in 31 days'])
  assert.deepEqual(rows('0 0 * * *', { zone: 'America/New_York', from: '2027-03-14T00:00', count: 2 }), ['2027-03-14 00:00 at the start', '2027-03-15 00:00 in 23 h'])
  assert.deepEqual(rows('30 9 * * 1-5', { zone: 'UTC', from: '2027-03-01T09:31', count: 1 }), ['2027-03-02 09:30 in 23 h 59 min'], 'a minute later, that run is over')
  // With no start chosen the list is still strictly after now.
  assert.deepEqual(rows('0 6 * * *', { zone: 'UTC', count: 1 }), ['2026-12-15 06:00 in 24 h'])
  // A start in the skipped hour is the moment the clocks change, and the run at that moment is listed.
  assert.deepEqual(rows('0 * * * *', { zone: 'America/New_York', from: '2027-03-14T02:30', count: 2 }), ['2027-03-14 03:00 at the start', '2027-03-14 04:00 in 1 h'])
  // A start in the repeated hour (New York, 7 November 2027, 01:00-01:59 twice) is its first pass, at any minute.
  assert.equal(iso(startFrom('2027-11-07T01:00', 'America/New_York')), '2027-11-07T05:00')
  assert.equal(iso(startFrom('2027-11-07T01:30', 'America/New_York')), '2027-11-07T05:30')
  assert.equal(iso(startFrom('2027-11-07T01:59', 'America/New_York')), '2027-11-07T05:59')
  assert.equal(iso(startFrom('2027-11-07T02:00', 'America/New_York')), '2027-11-07T07:00')
  assert.deepEqual(rows('*/20 * * * *', { zone: 'America/New_York', from: '2027-11-07T01:30', count: 4 }),
    ['2027-11-07 01:40 in 10 min', '2027-11-07 01:00 † in 30 min', '2027-11-07 01:20 † in 50 min', '2027-11-07 01:40 † in 1 h 10 min'])
})

test('a long list of clock-change notes is counted, not cut off', () => {
  const out = cronHelper.run('* * * * *', specValues(cronHelper, { zone: 'America/New_York', from: '2027-03-14T01:58', count: 4 }), 0)
  assert.deepEqual(out.table.rows.map(r => r[2]), ['01:58', '01:59', '03:00', '03:01'])
  assert.equal(out.note.match(/does not exist/g).length, 4)
  assert.match(out.note, /^02:00 on 2027-03-14 does not exist/)
  assert.match(out.note, /it is skipped, as in cronie\. 56 more times are affected by a clock change in the same way\. Other schedulers can treat daylight-saving changes differently\.$/)
  const quarter = cronHelper.run('*/15 * * * *', specValues(cronHelper, { zone: 'America/New_York', from: '2027-03-14T01:58', count: 2 }), 0)
  assert.equal(quarter.note.match(/does not exist/g).length, 4)
  assert.doesNotMatch(quarter.note, /more time/)
  // Two kinds of change in one list: each kind is counted on its own, so every mark in the table keeps its explanation.
  const sentences = note => note.split(/(?<=\.) /)
  const wild = cronHelper.run('*/10 1-2 * 3,11 0', specValues(cronHelper, { zone: 'America/New_York', from: '2027-01-01T00:00', count: 100 }), 0)
  assert.ok(wild.table.rows.some(r => r[1] === '2027-11-07' && r[2] === '01:00 †'), 'a second pass is in the list')
  assert.deepEqual(sentences(wild.note).map(s => s.slice(0, 27)), [
    '02:00 on 2027-03-14 does no', '02:10 on 2027-03-14 does no', '02:20 on 2027-03-14 does no', '02:30 on 2027-03-14 does no', '2 more times are affected b',
    '† 01:00 on 2027-11-07 happe', '† 01:10 on 2027-11-07 happe', '† 01:20 on 2027-11-07 happe', '† 01:30 on 2027-11-07 happe', '2 more times are affected b',
    'Other schedulers can treat ',
  ])
  const fixed = cronHelper.run('0,10,20,30,40,50 1,2 * 3,11 0', specValues(cronHelper, { zone: 'America/New_York', from: '2027-11-01T00:00', count: 100 }), 0)
  assert.ok(fixed.table.rows.some(r => r[1] === '2028-03-12' && r[2] === '03:00 *'), 'a moved run is in the list')
  // The 100 runs end on 5 November 2028, when 01:00-01:50 repeat again: 12 repeated times in all, 4 shown.
  assert.deepEqual(sentences(fixed.note).map(s => s.slice(0, 27)), [
    '01:00 on 2027-11-07 happens', '01:10 on 2027-11-07 happens', '01:20 on 2027-11-07 happens', '01:30 on 2027-11-07 happens', '8 more times are affected b',
    '* 02:00 on 2028-03-12 does ', '* 02:10 on 2028-03-12 does ', '* 02:20 on 2028-03-12 does ', '* 02:30 on 2028-03-12 does ', '2 more times are affected b',
    'Other schedulers can treat ',
  ])
})

test('half-hour offsets: Lord Howe Island moves its clocks by 30 minutes (4 October 2026, 02:00 → 02:30)', () => {
  const tz = 'Australia/Lord_Howe'
  assert.deepEqual(instantsFor({ year: 2026, month: 10, day: 4, hour: 2, minute: 15 }, tz), [])
  assert.deepEqual(isoRuns('15 2 * * *', '2026-10-03T12:00Z', 2, tz), ['2026-10-03T15:30', '2026-10-04T15:15'])
  assert.deepEqual(isoRuns('*/15 * * * *', '2026-10-03T15:00Z', 3, tz), ['2026-10-03T15:15', '2026-10-03T15:30', '2026-10-03T15:45'])
  assert.deepEqual(isoRuns('0 9 * * *', '2026-01-01T00:00Z', 1, 'Asia/Kolkata'), ['2026-01-01T03:30'])
})

test('descriptions and field explanations', () => {
  assert.equal(describeCron(parseCron('30 9 * * 1-5')), 'At 09:30, Monday through Friday.')
  assert.equal(describeCron(parseCron('*/15 * * * *'), { clock: '12' }), 'Every 15 minutes.')
  assert.equal(describeCron(parseCron('@reboot')), 'Once, each time the system starts (@reboot).')
  assert.equal(describeField('1-5', field('dow')), 'Monday, Tuesday, Wednesday, Thursday, Friday')
  assert.equal(describeField('*', field('month')), 'every month')
  assert.equal(describeField('*/5', field('minute')), '12 values: minute 0, 5, 10, 15, 20, 25, …')
  assert.equal(describeField('1,15', field('dom')), 'day 1, 15')
  assert.equal(describeField('*', field('dow')), 'any day of the week')
  assert.equal(iso(startFrom('2026-03-08T02:30', 'America/New_York')), '2026-03-08T07:00')
  assert.equal(startFrom('', 'UTC'), null)
})

test('the spec', () => {
  const now = Date.UTC(2026, 11, 8, 10, 0)
  const run = (input, o = {}) => cronHelper.run(input, specValues(cronHelper, { zone: 'UTC', ...o }), now)
  const out = run('30 9 * * 1-5', { count: 3 })
  assert.match(out.output, /^At 09:30, Monday through Friday\.\n/)
  assert.match(out.output, /\nMinute {8}30 {9}minute 30\nHour {10}9 {10}hour 9\n/)
  assert.match(out.output, /Day of week {3}1-5 {8}Monday, Tuesday, Wednesday, Thursday, Friday/)
  assert.match(out.output, /Next 3 runs \(UTC\):\nWed 2026-12-09 09:30 {2}UTC\+00:00/)
  assert.deepEqual(out.table.rows[0], ['1', '2026-12-09', '09:30', 'Wednesday', 'UTC+00:00', 'in 23 h 30 min'])
  assert.match(run('0 0 1,15 * 3').output, /runs on days that match either of them/)
  assert.equal(run('0 0 31 2 *').error, 'This schedule never runs: no month has that day.')
  assert.match(run('0 0 * * * *').error, /6 fields/)
  assert.match(run('@reboot').output, /at start-up/)
  assert.match(run('Hello world 123').error, /five fields/)
  const dst = cronHelper.run('30 2 * * *', specValues(cronHelper, { zone: 'America/New_York', from: '2026-03-07T12:00', count: 2 }), now)
  assert.match(dst.output, /Sun 2026-03-08 03:00 {2}UTC−04:00 \*/)
  assert.match(dst.note, /does not exist \(the clocks go forward\), so this fixed-time run is shown when they change, as cronie runs it\./)
  assert.match(dst.note, /Other schedulers can treat daylight-saving changes differently\./)
  assert.doesNotMatch(run('30 9 * * 1-5').note, /schedulers/, 'no daylight-saving note when no change is involved')
  assert.match(run('30 9 * * 1-5', { clock: '12', count: 1 }).table.rows[0][2], /^9:30 AM$/)
  assert.ok(cronHelper.run('*/5 * * * *', specValues(cronHelper)).table.rows.length === 10, 'default options work in the device time zone')
})
