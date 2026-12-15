import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  countdownSeconds, formatCountdown, formatStopwatch, durationFromParts, partsFromDuration,
  createTimer, startTimer, pauseTimer, resetTimer, remainingAt, tickTimer, addTime, progressOf,
  createStopwatch, startStopwatch, stopStopwatch, addLap, elapsedAt, lapRows, lapsCsv,
  POMODORO_DEFAULTS, pomodoroSettings, phaseMs, nextPhase, sessionLabel,
  parseLocalDateTime, toLocalInputValue, nextAnnual, timeUntil, spanTotals, localDateFrom,
} from './timing.js'

test('countdowns round up, so zero shows only at the end', () => {
  assert.equal(countdownSeconds(300000), 300)
  assert.equal(countdownSeconds(299001), 300)
  assert.equal(countdownSeconds(299000), 299)
  assert.equal(countdownSeconds(1), 1)
  assert.equal(countdownSeconds(0), 0)
  assert.equal(countdownSeconds(-50), 0)
  assert.equal(formatCountdown(300000), '05:00')
  assert.equal(formatCountdown(299999), '05:00')
  assert.equal(formatCountdown(59999), '01:00')
  assert.equal(formatCountdown(3600000), '1:00:00')
  assert.equal(formatCountdown(3599001), '1:00:00')
  assert.equal(formatCountdown(3599000), '59:59')
  assert.equal(formatCountdown(65000, { forceHours: true }), '0:01:05')
  assert.equal(formatCountdown(0), '00:00')
})

test('the stopwatch rounds down to hundredths', () => {
  assert.equal(formatStopwatch(0), '00:00.00')
  assert.equal(formatStopwatch(1234.9), '00:01.23')
  assert.equal(formatStopwatch(59999), '00:59.99')
  assert.equal(formatStopwatch(60000), '01:00.00')
  assert.equal(formatStopwatch(3600000), '1:00:00.00')
  assert.equal(formatStopwatch(36000000 + 61010), '10:01:01.01')
  assert.equal(formatStopwatch(-5), '00:00.00')
})

test('timer durations from fields', () => {
  assert.deepEqual(durationFromParts({ minutes: 5 }), { ms: 300000 })
  assert.deepEqual(durationFromParts({ hours: 1, minutes: 30, seconds: 15 }), { ms: 5415000 })
  assert.deepEqual(durationFromParts({ hours: '', minutes: 0, seconds: 90 }), { ms: 90000 })
  assert.match(durationFromParts({}).error, /longer than zero/)
  assert.match(durationFromParts({ minutes: -1 }).error, /positive numbers/)
  assert.match(durationFromParts({ hours: 101 }).error, /100 hours/)
  assert.deepEqual(partsFromDuration(5415000), { hours: 1, minutes: 30, seconds: 15 })
})

test('timer: start, pause, resume and finish from timestamps', () => {
  let t = createTimer(60000)
  assert.equal(remainingAt(t, 0), 60000)
  t = startTimer(t, 1000)
  assert.deepEqual(t, { status: 'running', durationMs: 60000, remainingMs: 60000, endsAt: 61000 })
  assert.equal(remainingAt(t, 11000), 50000)
  assert.equal(progressOf(t, 31000), 0.5)
  t = pauseTimer(t, 21000)
  assert.deepEqual(t, { status: 'paused', durationMs: 60000, remainingMs: 40000, endsAt: null })
  assert.equal(remainingAt(t, 999999), 40000, 'paused time does not move')
  t = startTimer(t, 100000)
  assert.equal(t.endsAt, 140000)
  assert.equal(tickTimer(t, 139999).status, 'running')
  // A late tick (throttled tab) still finishes at the right moment, with nothing left over.
  const done = tickTimer(t, 500000)
  assert.deepEqual(done, { status: 'done', durationMs: 60000, remainingMs: 0, endsAt: null })
  assert.deepEqual(resetTimer(done), createTimer(60000))
  assert.deepEqual(resetTimer(done, 5000), createTimer(5000))
})

test('timer: adding time', () => {
  const running = startTimer(createTimer(60000), 0)
  assert.equal(addTime(running, 60000, 30000).endsAt, 120000)
  const paused = pauseTimer(running, 10000)
  assert.equal(addTime(paused, 60000, 0).remainingMs, 110000)
  const done = tickTimer(running, 70000)
  const again = addTime(done, 60000, 70000)
  assert.equal(again.status, 'running')
  assert.equal(again.endsAt, 130000)
})

test('stopwatch: elapsed time and laps from timestamps', () => {
  let w = startStopwatch(createStopwatch(), 1000)
  assert.equal(elapsedAt(w, 3500), 2500)
  w = addLap(w, 3500)
  w = stopStopwatch(w, 5000)
  assert.equal(elapsedAt(w, 999999), 4000)
  w = startStopwatch(w, 10000)
  w = addLap(w, 11000)
  assert.deepEqual(w.laps, [2500, 5000])
  const rows = lapRows([2500, 5000, 6000, 9000])
  assert.deepEqual(rows.map(r => r.splitMs), [2500, 2500, 1000, 3000])
  assert.deepEqual(rows.map(r => [r.fastest, r.slowest]), [[false, false], [false, false], [true, false], [false, true]])
  assert.deepEqual(lapRows([1000, 2000]).map(r => [r.fastest, r.slowest]), [[false, false], [false, false]], 'equal laps are neither')
  assert.deepEqual(lapRows([1234]), [{ lap: 1, splitMs: 1234, totalMs: 1234, fastest: false, slowest: false }])
  assert.equal(lapsCsv([1234, 3000]), 'Lap,Lap time,Total time\n1,00:01.23,00:01.23\n2,00:01.76,00:03.00')
})

test('Pomodoro: phases, long breaks and labels', () => {
  const s = POMODORO_DEFAULTS
  assert.equal(phaseMs('focus', s), 25 * 60000)
  let state = { phase: 'focus', completedFocus: 0 }
  const order = []
  for (let i = 0; i < 9; i++) {
    state = nextPhase(state.phase, state.completedFocus, s)
    order.push(state.phase)
  }
  assert.deepEqual(order, ['short', 'focus', 'short', 'focus', 'short', 'focus', 'long', 'focus', 'short'])
  assert.equal(state.completedFocus, 5)
  assert.equal(sessionLabel('focus', 0, s), 'Session 1 of 4')
  assert.equal(sessionLabel('focus', 5, s), 'Session 2 of 4')
  assert.equal(sessionLabel('short', 1, s), 'Break after session 1 of 4')
  assert.equal(sessionLabel('long', 4, s), 'Long break after 4 sessions')
  assert.deepEqual(nextPhase('focus', 0, { ...s, longEvery: 1 }), { phase: 'long', completedFocus: 1 })
})

test('Pomodoro settings are checked', () => {
  assert.deepEqual(pomodoroSettings({ focus: '50', short: 10, long: 30, longEvery: 3 }), { focus: 50, short: 10, long: 30, longEvery: 3 })
  assert.match(pomodoroSettings({ ...POMODORO_DEFAULTS, focus: 0 }).error, /Focus sessions/)
  assert.match(pomodoroSettings({ ...POMODORO_DEFAULTS, short: 'x' }).error, /Short breaks/)
  assert.match(pomodoroSettings({ ...POMODORO_DEFAULTS, longEvery: 13 }).error, /long break/)
})

test('date countdown: parsing and next yearly date', () => {
  assert.deepEqual(parseLocalDateTime('2026-12-25T18:30'), { year: 2026, month: 12, day: 25, hour: 18, minute: 30, second: 0 })
  assert.deepEqual(parseLocalDateTime('2027-01-01T00:00:05'), { year: 2027, month: 1, day: 1, hour: 0, minute: 0, second: 5 })
  assert.equal(parseLocalDateTime('2026-13-01T00:00'), null)
  assert.equal(parseLocalDateTime('25/12/2026'), null)
  assert.equal(parseLocalDateTime(''), null)
  assert.equal(toLocalInputValue(new Date(2026, 0, 5, 7, 3)), '2026-01-05T07:03')
  const christmas = nextAnnual(12, 25, new Date(2026, 11, 8, 12))
  assert.deepEqual([christmas.getFullYear(), christmas.getMonth(), christmas.getDate(), christmas.getHours()], [2026, 11, 25, 0])
  assert.equal(nextAnnual(12, 25, new Date(2026, 11, 26)).getFullYear(), 2027)
  assert.equal(nextAnnual(1, 1, new Date(2026, 11, 8)).getFullYear(), 2027)
  assert.equal(nextAnnual(12, 25, new Date(2026, 11, 25, 0, 0, 0)).getFullYear(), 2027, 'on the day itself it counts to next year')
})

test('date countdown: local dates from typed parts, two-digit years included', () => {
  const typed = localDateFrom(parseLocalDateTime('2026-12-25T18:30:15'))
  assert.equal(typed.getTime(), new Date(2026, 11, 25, 18, 30, 15).getTime())
  // Typing a year into a date field passes through 0002, 0020, 0202: not 1902 or 1920.
  const early = localDateFrom(parseLocalDateTime('0020-12-25T18:30'))
  assert.deepEqual([early.getFullYear(), early.getMonth(), early.getDate(), early.getHours(), early.getMinutes()], [20, 11, 25, 18, 30])
  assert.equal(localDateFrom(parseLocalDateTime('0002-02-28T00:00')).getFullYear(), 2)
  assert.equal(localDateFrom(parseLocalDateTime('0100-01-01T00:00')).getFullYear(), 100)
})

test('date countdown: time left and time since', () => {
  const day = 86400000
  assert.deepEqual(timeUntil(2 * day + 3 * 3600000 + 4 * 60000 + 5000, 0), { past: false, totalMs: 183845000, days: 2, hours: 3, minutes: 4, seconds: 5 })
  assert.deepEqual(timeUntil(1500, 1000), { past: false, totalMs: 500, days: 0, hours: 0, minutes: 0, seconds: 1 }, 'half a second left shows 1')
  assert.deepEqual(timeUntil(1000, 1000), { past: true, totalMs: 0, days: 0, hours: 0, minutes: 0, seconds: 0 })
  assert.deepEqual(timeUntil(0, 90500), { past: true, totalMs: 90500, days: 0, hours: 0, minutes: 1, seconds: 30 })
  assert.deepEqual(spanTotals(17 * day + 5000), { weeksText: '2 weeks and 3 days', hours: 408, minutes: 24480 })
  assert.equal(spanTotals(7 * day).weeksText, '1 week')
  assert.equal(spanTotals(day).weeksText, '1 day')
  assert.equal(spanTotals(3600000).weeksText, '0 days')
})
