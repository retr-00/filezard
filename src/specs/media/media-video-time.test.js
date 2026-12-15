import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTime, formatTime, formatDuration, fileTimestamp, evenlySpacedTimes, intervalTimes, parseTimeList, checkRange } from './media-video-time.js'

test('parseTime reads seconds, clock times and units', () => {
  assert.equal(parseTime('83.5'), 83.5)
  assert.equal(parseTime('.5'), 0.5)
  assert.equal(parseTime('0'), 0)
  assert.equal(parseTime('1:23.5'), 83.5)
  assert.equal(parseTime('01:02:03.25'), 3723.25)
  assert.equal(parseTime('1:02:03'), 3723)
  assert.equal(parseTime('90:00'), 5400, 'a leading part may be large')
  assert.equal(parseTime('1:23,5'), 83.5, 'decimal comma')
  assert.equal(parseTime('90s'), 90)
  assert.equal(parseTime('1m 30s'), 90)
  assert.equal(parseTime('1m30s'), 90)
  assert.equal(parseTime('1h2m'), 3720)
  assert.equal(parseTime('1 h 2 min 3.5 s'), 3723.5)
  assert.equal(parseTime('2mins'), 120)
  assert.equal(parseTime('500ms'), 0.5)
  assert.equal(parseTime('1s 250ms'), 1.25)
  assert.equal(parseTime('  12  '), 12)
  assert.equal(parseTime(7.5), 7.5)
})

test('parseTime rejects malformed and impossible times', () => {
  for (const bad of ['', '   ', 'abc', '1:', ':30', '1::2', '1:60', '1:75:00', '1:2:3:4', '-5', '1m 30', 'h', '1.2.3', '1:2a', null, undefined]) {
    assert.equal(parseTime(bad), null, `"${bad}" should not parse`)
  }
  assert.equal(parseTime(-1), null)
  assert.equal(parseTime(Infinity), null)
})

test('formatTime shows minutes and seconds, with hours only when needed', () => {
  assert.equal(formatTime(0), '0:00.000')
  assert.equal(formatTime(83.5), '1:23.500')
  assert.equal(formatTime(3723.25), '1:02:03.250')
  assert.equal(formatTime(5, 0), '0:05')
  assert.equal(formatTime(59.9996), '1:00.000', 'rounding carries into the minutes')
  assert.equal(formatTime(3599.9999, 2), '1:00:00.00', 'and into the hours')
  assert.equal(formatTime(-3), '0:00.000')
  assert.equal(formatTime(61.04, 1), '1:01.0')
  assert.equal(parseTime(formatTime(4321.123)), 4321.123, 'round-trips')
})

test('formatDuration reads naturally', () => {
  assert.equal(formatDuration(4.256), '4.26 s')
  assert.equal(formatDuration(45.25), '45.3 s')
  assert.equal(formatDuration(125), '2 min 5 s')
  assert.equal(formatDuration(120), '2 min')
  assert.equal(formatDuration(3720), '1 h 2 min')
  assert.equal(formatDuration(7200), '2 h')
})

test('fileTimestamp is file-safe and sorts in time order', () => {
  assert.equal(fileTimestamp(83.5), '00-01-23-500')
  assert.equal(fileTimestamp(3723.004), '01-02-03-004')
  assert.equal(fileTimestamp(0.0004), '00-00-00-000')
  const names = [0.5, 9.25, 61, 3600].map(fileTimestamp)
  assert.deepEqual([...names].sort(), names)
})

test('evenlySpacedTimes takes the middle of equal slices', () => {
  assert.deepEqual(evenlySpacedTimes(0, 10, 5), [1, 3, 5, 7, 9])
  assert.deepEqual(evenlySpacedTimes(10, 20, 2), [12.5, 17.5])
  assert.deepEqual(evenlySpacedTimes(0, 10, 1), [5])
  assert.deepEqual(evenlySpacedTimes(0, 10, 0), [])
  assert.deepEqual(evenlySpacedTimes(5, 5, 3), [])
})

test('intervalTimes steps without drift and reports truncation', () => {
  assert.deepEqual(intervalTimes(0, 3, 1), { times: [0, 1, 2], truncated: false })
  assert.deepEqual(intervalTimes(1, 2.01, 0.5), { times: [1, 1.5, 2], truncated: false })
  assert.deepEqual(intervalTimes(0, 100, 1, 3), { times: [0, 1, 2], truncated: true })
  assert.deepEqual(intervalTimes(0, 3, 0), { times: [], truncated: false })
  const { times } = intervalTimes(0, 1000, 0.1)
  assert.equal(times.length, 10000)
  assert.ok(Math.abs(times[9999] - 999.9) < 1e-9, 'no accumulated floating-point drift')
})

test('parseTimeList sorts, removes repeats and reports bad parts', () => {
  assert.deepEqual(parseTimeList('1:30, 5; 0:05\n90s, oops, , 2:00.5'), { times: [5, 90, 120.5], bad: ['oops'] })
  assert.deepEqual(parseTimeList(''), { times: [], bad: [] })
})

test('checkRange validates a start and end against the length', () => {
  assert.deepEqual(checkRange(2, 5, 10), { start: 2, end: 5 })
  assert.deepEqual(checkRange(null, null, 10), { start: 0, end: 10 })
  assert.deepEqual(checkRange(2, 50, 10), { start: 2, end: 10 }, 'an end past the video is clamped')
  assert.match(checkRange(12, null, 10).error, /before the end of the video \(0:10\.000\)/)
  assert.match(checkRange(5, 5, 10).error, /end must be after the start/)
  assert.match(checkRange(0, 1, 0).error, /length/)
})
