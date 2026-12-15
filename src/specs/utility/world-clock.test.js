import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CITIES, zoneLabel, isValidZone, allZoneIds, zoneParts, zoneOffsetMinutes, formatOffset, formatDifference,
  formatClock, formatZoneDate, dayRelation, isNight, placeList, searchPlaces, placeKey,
} from './world-clock.js'

const at = (...args) => new Date(Date.UTC(...args))

test('every curated city uses a zone the runtime knows', () => {
  for (const c of CITIES) assert.ok(isValidZone(c.zone), `${c.city}: ${c.zone}`)
  assert.equal(new Set(CITIES.map(placeKey)).size, CITIES.length, 'duplicate city')
  assert.equal(isValidZone('Mars/Olympus_Mons'), false)
  assert.ok(allZoneIds().includes('UTC'))
  assert.ok(allZoneIds().length > 300)
})

test('UTC offsets, including half and quarter hours and daylight saving', () => {
  assert.equal(zoneOffsetMinutes('UTC', at(2026, 0, 15)), 0)
  assert.equal(zoneOffsetMinutes('America/New_York', at(2026, 0, 15)), -300)
  assert.equal(zoneOffsetMinutes('America/New_York', at(2026, 6, 15)), -240)
  assert.equal(zoneOffsetMinutes('Europe/London', at(2026, 0, 15)), 0)
  assert.equal(zoneOffsetMinutes('Europe/London', at(2026, 6, 15)), 60)
  assert.equal(zoneOffsetMinutes('Asia/Kolkata', at(2026, 6, 15)), 330)
  assert.equal(zoneOffsetMinutes('Asia/Kathmandu', at(2026, 6, 15)), 345)
  assert.equal(zoneOffsetMinutes('Australia/Adelaide', at(2026, 0, 15)), 630)
  assert.equal(zoneOffsetMinutes('Pacific/Chatham', at(2026, 0, 15)), 825)
  assert.equal(zoneOffsetMinutes('America/St_Johns', at(2026, 0, 15)), -210)
  // US clocks go forward at 02:00 local (07:00 UTC) on 8 March 2026.
  assert.equal(zoneOffsetMinutes('America/New_York', at(2026, 2, 8, 6, 59, 59, 999)), -300)
  assert.equal(zoneOffsetMinutes('America/New_York', at(2026, 2, 8, 7, 0)), -240)
})

test('years 0 to 99 keep their year (a compared time in year 0020 is not read as 1920)', () => {
  // An instant in year 20: Date.UTC alone would put it in 1920.
  const year20 = new Date(Date.UTC(2000, 0, 1, 18, 30))
  year20.setUTCFullYear(20, 11, 24)
  assert.equal(zoneParts(year20, 'UTC').year, 20)
  assert.equal(zoneOffsetMinutes('UTC', year20), 0)
  // Etc/GMT-5 is a fixed UTC+5 with no history, so the answer does not depend on tz data.
  assert.equal(zoneOffsetMinutes('Etc/GMT-5', year20), 300)
  assert.equal(zoneOffsetMinutes('Etc/GMT+10', year20), -600)
  assert.equal(formatOffset(zoneOffsetMinutes('Etc/GMT-5', year20)), 'UTC+5')
  // Real zones used local mean time then: whatever the tz data says, it is under a day.
  for (const zone of ['Asia/Kolkata', 'Asia/Tokyo', 'America/New_York']) {
    assert.ok(Math.abs(zoneOffsetMinutes(zone, year20)) < 24 * 60, zone)
  }
  assert.equal(dayRelation(zoneParts(year20, 'Etc/GMT-10'), zoneParts(year20, 'UTC')), 'Tomorrow')
  assert.equal(dayRelation({ year: 20, month: 12, day: 25 }, { year: 20, month: 12, day: 24 }), 'Tomorrow')
  // Across the year 99/100 boundary (1999 against 100 before the fix).
  assert.equal(dayRelation({ year: 99, month: 12, day: 31 }, { year: 100, month: 1, day: 1 }), 'Yesterday')
  // 29 February in year 0 and year 4 (leap years; 1900 is not).
  assert.equal(dayRelation({ year: 0, month: 3, day: 1 }, { year: 0, month: 2, day: 29 }), 'Tomorrow')
  assert.equal(dayRelation({ year: 4, month: 2, day: 29 }, { year: 4, month: 2, day: 28 }), 'Tomorrow')
})

test('wall-clock parts in a zone', () => {
  const p = zoneParts(at(2026, 0, 15, 23, 30, 9), 'Asia/Tokyo')
  assert.deepEqual(p, { weekday: 'Fri', year: 2026, month: 1, day: 16, hour: 8, minute: 30, second: 9 })
  assert.equal(zoneParts(at(2026, 0, 15, 0, 0, 0), 'UTC').hour, 0, 'midnight is hour 0, not 24')
})

test('offset and difference labels', () => {
  assert.equal(formatOffset(0), 'UTC')
  assert.equal(formatOffset(330), 'UTC+5:30')
  assert.equal(formatOffset(-300), 'UTC−5')
  assert.equal(formatOffset(825), 'UTC+13:45')
  assert.equal(formatOffset(-210), 'UTC−3:30')
  assert.equal(formatDifference(0), 'Same time')
  assert.equal(formatDifference(330), '5 h 30 min ahead')
  assert.equal(formatDifference(-180), '3 h behind')
  assert.equal(formatDifference(45), '45 min ahead')
})

test('clock text in 24-hour and 12-hour styles', () => {
  const p = { hour: 14, minute: 5, second: 9 }
  assert.equal(formatClock(p), '14:05')
  assert.equal(formatClock(p, { seconds: true }), '14:05:09')
  assert.equal(formatClock(p, { hour12: true }), '2:05 PM')
  assert.equal(formatClock({ hour: 0, minute: 0, second: 0 }, { hour12: true }), '12:00 AM')
  assert.equal(formatClock({ hour: 12, minute: 30, second: 0 }, { hour12: true, seconds: true }), '12:30:00 PM')
  assert.equal(formatClock({ hour: 7, minute: 3, second: 0 }), '07:03')
})

test('dates and day relations across the date line', () => {
  const instant = at(2026, 0, 15, 23, 0)
  assert.equal(formatZoneDate(instant, 'UTC'), 'Thu 15 Jan')
  assert.equal(formatZoneDate(instant, 'Pacific/Auckland'), 'Fri 16 Jan')
  const utc = zoneParts(instant, 'UTC')
  assert.equal(dayRelation(zoneParts(instant, 'Pacific/Auckland'), utc), 'Tomorrow')
  assert.equal(dayRelation(zoneParts(instant, 'Pacific/Honolulu'), utc), 'Today')
  const early = at(2026, 0, 15, 2, 0)
  assert.equal(dayRelation(zoneParts(early, 'Pacific/Honolulu'), zoneParts(early, 'UTC')), 'Yesterday')
  // Across a month end: 31 Jan in one place, 1 Feb in the other.
  assert.equal(dayRelation({ year: 2026, month: 2, day: 1 }, { year: 2026, month: 1, day: 31 }), 'Tomorrow')
  assert.equal(isNight(5), true)
  assert.equal(isNight(6), false)
  assert.equal(isNight(17), false)
  assert.equal(isNight(18), true)
})

test('zone names and search', () => {
  assert.deepEqual(zoneLabel('America/Argentina/Buenos_Aires'), { city: 'Buenos Aires', region: 'America' })
  assert.deepEqual(zoneLabel('Asia/Calcutta'), { city: 'Kolkata', region: 'Asia' })
  assert.deepEqual(zoneLabel('Europe/Kiev'), { city: 'Kyiv', region: 'Europe' })
  assert.deepEqual(zoneLabel('UTC'), { city: 'UTC', region: 'Coordinated Universal Time' })
  const places = placeList(['UTC', 'Asia/Tokyo', 'America/Argentina/Ushuaia', 'Africa/Asmera'])
  assert.equal(places.length, CITIES.length + 2, 'zones already in the city list are not repeated')
  assert.deepEqual(searchPlaces('sao paulo', places).map(p => p.city), ['São Paulo', 'Rio de Janeiro'], 'accents ignored; Rio shares the zone')
  assert.deepEqual(searchPlaces('ushuaia', places).map(p => p.zone), ['America/Argentina/Ushuaia'])
  assert.deepEqual(searchPlaces('asmara', places).map(p => p.zone), ['Africa/Asmera'])
  assert.ok(searchPlaces('india', places).length >= 4)
  assert.deepEqual(searchPlaces('new york', places).map(p => p.city), ['New York', 'Washington, D.C.', 'Boston', 'Atlanta', 'Miami'], 'name match first, then cities on the same zone')
  assert.deepEqual(searchPlaces('kolkata', places).map(p => p.city), ['Kolkata', 'Mumbai', 'New Delhi', 'Bengaluru'])
  assert.equal(searchPlaces('', places, 5).length, 5)
  assert.deepEqual(searchPlaces('zzzz', places), [])
})
