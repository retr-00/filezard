import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateTimes, readDuration, TimeError } from './durations.js'

test('durations in clock form and with units', () => {
  assert.deepEqual(evaluateTimes('1:30'), { seconds: 5400 }, 'two parts are hours and minutes by default')
  assert.deepEqual(evaluateTimes('1:30', { twoPart: 'ms' }), { seconds: 90 }, 'or minutes and seconds for race times')
  assert.deepEqual(evaluateTimes('1:02:03'), { seconds: 3723 })
  assert.deepEqual(evaluateTimes('2h 45m 10s'), { seconds: 9910 })
  assert.deepEqual(evaluateTimes('1 week 2 days'), { seconds: 777600 })
  assert.deepEqual(evaluateTimes('1.5 hours'), { seconds: 5400 })
  assert.deepEqual(evaluateTimes('250ms * 4'), { seconds: 1 })
})

test('adding, subtracting, scaling and ratios', () => {
  assert.deepEqual(evaluateTimes('2h 45m + 1:30:15 - 20m'), { seconds: 14115 }) // 9,900 + 5,415 − 1,200
  assert.deepEqual(evaluateTimes('-(1h + 30m)'), { seconds: -5400 })
  assert.deepEqual(evaluateTimes('(1:30 + 50m) / 2'), { seconds: 4200 })
  assert.deepEqual(evaluateTimes('3 * (10m + 5s)'), { seconds: 1815 })
  assert.deepEqual(evaluateTimes('1h / 15m'), { ratio: 4 })
})

test('errors are TimeErrors with plain messages', () => {
  const cases = {
    '': /Enter some times/,
    '1:60': /below 60/,
    '90': /Add units/,
    '1h + 5': /Add a unit to 5/,
    '1h 30': /Add a unit to 30/,
    '1h * 2h': /cannot be multiplied/,
    '5 / 1h': /cannot be divided by a time/,
    '1h / 0': /divide by zero/,
    'soon': /"soon" is not a time unit/,
    '1h @ 2h': /not understood/,
  }
  for (const [text, pattern] of Object.entries(cases)) {
    assert.throws(() => evaluateTimes(text), err => err instanceof TimeError && pattern.test(err.message), text)
  }
  assert.throws(() => evaluateTimes('1h+'.repeat(400)), /under 1000 characters/)
})

test('readDuration returns seconds or an error', () => {
  assert.deepEqual(readDuration('25:30', { twoPart: 'ms' }), { seconds: 1530 })
  assert.deepEqual(readDuration('45 min'), { seconds: 2700 })
  assert.match(readDuration('3h / 1h', { label: 'finish time' }).error, /finish time as a time/)
  assert.match(readDuration('fast').error, /not a time unit/)
})
