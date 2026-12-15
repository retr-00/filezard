import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  offsetMs, wallClock, wallToUtcMs, zonedTimeToInstant, isoOffset, utcLabel, zoneLabel, timeZoneChoices, isValidTimeZone, resolveZone,
  zoneAbbreviation,
} from './zones.js'
import { dayNumber } from './dates.js'

const H = 3600000
const M = 60000
const at = iso => Date.parse(iso)
const wall = (year, month, day, hour = 0, minute = 0) => ({ year, month, day, hour, minute, second: 0 })

test('offsets, including half-hour and 45-minute zones', () => {
  assert.equal(offsetMs(at('2026-07-01T12:00:00Z'), 'America/New_York'), -4 * H)
  assert.equal(offsetMs(at('2026-01-15T12:00:00Z'), 'America/New_York'), -5 * H)
  assert.equal(offsetMs(at('2026-07-01T12:00:00Z'), 'Asia/Kolkata'), 5.5 * H)
  assert.equal(offsetMs(at('2026-07-01T12:00:00Z'), 'Asia/Kathmandu'), 5 * H + 45 * M)
  assert.equal(offsetMs(at('2026-01-15T12:00:00Z'), 'Pacific/Chatham'), 13 * H + 45 * M, 'southern summer')
  assert.equal(offsetMs(at('2026-07-15T12:00:00Z'), 'Pacific/Chatham'), 12 * H + 45 * M)
  assert.equal(offsetMs(at('2026-01-15T12:00:00Z'), 'Australia/Lord_Howe'), 11 * H, 'half-hour daylight saving')
  assert.equal(offsetMs(at('2026-07-15T12:00:00Z'), 'Australia/Lord_Howe'), 10.5 * H)
  assert.equal(offsetMs(at('2026-07-01T12:00:00Z'), 'UTC'), 0)
})

test('wall clocks', () => {
  assert.deepEqual(wallClock(at('2026-12-08T09:00:00Z'), 'Asia/Kolkata'), { year: 2026, month: 12, day: 8, hour: 14, minute: 30, second: 0 })
  assert.deepEqual(wallClock(at('2026-12-31T23:30:00Z'), 'Asia/Tokyo'), { year: 2027, month: 1, day: 1, hour: 8, minute: 30, second: 0 })
  assert.equal(wallClock(at('2026-06-01T00:00:00Z'), 'UTC').hour, 0, 'midnight is 0, not 24')
  assert.equal(wallToUtcMs({ year: 50, month: 1, day: 1 }), dayNumber({ year: 50, month: 1, day: 1 }) * 86400000, 'year 50 is not 1950')
})

test('wall time to instant: ordinary times', () => {
  assert.deepEqual(zonedTimeToInstant(wall(2026, 7, 4, 12), 'America/New_York'), { ms: at('2026-07-04T16:00:00Z'), status: 'ok' })
  assert.deepEqual(zonedTimeToInstant(wall(2026, 12, 8, 14, 30), 'Asia/Kolkata'), { ms: at('2026-12-08T09:00:00Z'), status: 'ok' })
  assert.deepEqual(zonedTimeToInstant(wall(2026, 1, 15, 12), 'Pacific/Chatham'), { ms: at('2026-01-14T22:15:00Z'), status: 'ok' })
})

test('wall time to instant: the spring-forward gap', () => {
  // 8 March 2026, New York: clocks jump from 02:00 EST to 03:00 EDT, so 02:30 does not exist.
  const ny = zonedTimeToInstant(wall(2026, 3, 8, 2, 30), 'America/New_York')
  assert.equal(ny.status, 'gap')
  assert.equal(ny.ms, at('2026-03-08T07:30:00Z'))
  assert.equal(wallClock(ny.ms, 'America/New_York').hour, 3, 'moved forward to 03:30 EDT')
  // 29 March 2026, London: 01:00 GMT → 02:00 BST.
  const london = zonedTimeToInstant(wall(2026, 3, 29, 1, 30), 'Europe/London')
  assert.equal(london.status, 'gap')
  assert.equal(london.ms, at('2026-03-29T01:30:00Z'))
  // 4 October 2026, Lord Howe Island: 02:00 → 02:30, a 30-minute gap.
  const lordHowe = zonedTimeToInstant(wall(2026, 10, 4, 2, 15), 'Australia/Lord_Howe')
  assert.equal(lordHowe.status, 'gap')
  assert.equal(lordHowe.gapMs, 30 * M)
  assert.deepEqual(wallClock(lordHowe.ms, 'Australia/Lord_Howe'), { year: 2026, month: 10, day: 4, hour: 2, minute: 45, second: 0 })
})

test('wall time to instant: the autumn overlap', () => {
  // 1 November 2026, New York: 01:30 happens in EDT and again in EST.
  const ny = zonedTimeToInstant(wall(2026, 11, 1, 1, 30), 'America/New_York')
  assert.deepEqual(ny, { ms: at('2026-11-01T05:30:00Z'), later: at('2026-11-01T06:30:00Z'), status: 'overlap' })
  // 25 October 2026, London: 01:30 BST, then 01:30 GMT.
  const london = zonedTimeToInstant(wall(2026, 10, 25, 1, 30), 'Europe/London')
  assert.deepEqual(london, { ms: at('2026-10-25T00:30:00Z'), later: at('2026-10-25T01:30:00Z'), status: 'overlap' })
})

test('offset formatting and zone names', () => {
  assert.equal(isoOffset(5.5 * H), '+05:30')
  assert.equal(isoOffset(-4 * H), '-04:00')
  assert.equal(isoOffset(5.5 * H, { basic: true }), '+0530')
  assert.equal(isoOffset(0), '+00:00')
  assert.equal(isoOffset(5 * H + 53 * M + 28000), '+05:53:28')
  assert.equal(utcLabel(0), 'UTC')
  assert.equal(utcLabel(-4 * H), 'UTC−04:00')
  assert.equal(zoneLabel('America/New_York'), 'New York (America · US Eastern)')
  assert.equal(zoneLabel('Asia/Calcutta'), 'Kolkata (Asia · India)')
  assert.equal(zoneLabel('America/Argentina/Buenos_Aires'), 'Buenos Aires (America/Argentina · Argentina)')
  assert.equal(zoneAbbreviation(at('2026-07-01T12:00:00Z'), 'America/New_York'), 'EDT')
  assert.equal(isValidTimeZone('Asia/Kolkata'), true)
  assert.equal(isValidTimeZone('Mars/Olympus_Mons'), false)
  assert.equal(resolveZone('UTC'), 'UTC')
  assert.ok(isValidTimeZone(resolveZone('local')))
})

test('zone choices are unique and valid', () => {
  const choices = timeZoneChoices()
  const values = choices.map(c => c.value)
  assert.equal(new Set(values).size, values.length)
  assert.deepEqual(values.slice(0, 2), ['local', 'UTC'])
  assert.ok(values.length > 300)
  for (const value of values.slice(1)) assert.ok(isValidTimeZone(value), value)
})
