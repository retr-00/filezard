// World clock maths: time, date and UTC offset in any IANA time zone, using only
// the browser's built-in Intl time-zone data (nothing is fetched).
// DOM-free; every function takes the instant to show, so tests use fixed dates.

// Curated cities. Where a zone was renamed, the older id is used because every
// browser accepts it (Europe/Kiev is still Kyiv).
export const CITIES = [
  { city: 'UTC', country: 'Coordinated Universal Time', zone: 'UTC' },
  { city: 'Honolulu', country: 'United States', zone: 'Pacific/Honolulu' },
  { city: 'Anchorage', country: 'United States', zone: 'America/Anchorage' },
  { city: 'Los Angeles', country: 'United States', zone: 'America/Los_Angeles' },
  { city: 'San Francisco', country: 'United States', zone: 'America/Los_Angeles' },
  { city: 'Seattle', country: 'United States', zone: 'America/Los_Angeles' },
  { city: 'Vancouver', country: 'Canada', zone: 'America/Vancouver' },
  { city: 'Phoenix', country: 'United States', zone: 'America/Phoenix' },
  { city: 'Denver', country: 'United States', zone: 'America/Denver' },
  { city: 'Mexico City', country: 'Mexico', zone: 'America/Mexico_City' },
  { city: 'Chicago', country: 'United States', zone: 'America/Chicago' },
  { city: 'Houston', country: 'United States', zone: 'America/Chicago' },
  { city: 'Dallas', country: 'United States', zone: 'America/Chicago' },
  { city: 'Winnipeg', country: 'Canada', zone: 'America/Winnipeg' },
  { city: 'New York', country: 'United States', zone: 'America/New_York' },
  { city: 'Washington, D.C.', country: 'United States', zone: 'America/New_York' },
  { city: 'Boston', country: 'United States', zone: 'America/New_York' },
  { city: 'Atlanta', country: 'United States', zone: 'America/New_York' },
  { city: 'Miami', country: 'United States', zone: 'America/New_York' },
  { city: 'Toronto', country: 'Canada', zone: 'America/Toronto' },
  { city: 'Montreal', country: 'Canada', zone: 'America/Toronto' },
  { city: 'Halifax', country: 'Canada', zone: 'America/Halifax' },
  { city: "St. John's", country: 'Canada', zone: 'America/St_Johns' },
  { city: 'Bogotá', country: 'Colombia', zone: 'America/Bogota' },
  { city: 'Lima', country: 'Peru', zone: 'America/Lima' },
  { city: 'Caracas', country: 'Venezuela', zone: 'America/Caracas' },
  { city: 'Santiago', country: 'Chile', zone: 'America/Santiago' },
  { city: 'Buenos Aires', country: 'Argentina', zone: 'America/Argentina/Buenos_Aires' },
  { city: 'São Paulo', country: 'Brazil', zone: 'America/Sao_Paulo' },
  { city: 'Rio de Janeiro', country: 'Brazil', zone: 'America/Sao_Paulo' },
  { city: 'Reykjavík', country: 'Iceland', zone: 'Atlantic/Reykjavik' },
  { city: 'London', country: 'United Kingdom', zone: 'Europe/London' },
  { city: 'Dublin', country: 'Ireland', zone: 'Europe/Dublin' },
  { city: 'Lisbon', country: 'Portugal', zone: 'Europe/Lisbon' },
  { city: 'Madrid', country: 'Spain', zone: 'Europe/Madrid' },
  { city: 'Paris', country: 'France', zone: 'Europe/Paris' },
  { city: 'Brussels', country: 'Belgium', zone: 'Europe/Brussels' },
  { city: 'Amsterdam', country: 'Netherlands', zone: 'Europe/Amsterdam' },
  { city: 'Berlin', country: 'Germany', zone: 'Europe/Berlin' },
  { city: 'Zurich', country: 'Switzerland', zone: 'Europe/Zurich' },
  { city: 'Rome', country: 'Italy', zone: 'Europe/Rome' },
  { city: 'Vienna', country: 'Austria', zone: 'Europe/Vienna' },
  { city: 'Prague', country: 'Czechia', zone: 'Europe/Prague' },
  { city: 'Warsaw', country: 'Poland', zone: 'Europe/Warsaw' },
  { city: 'Stockholm', country: 'Sweden', zone: 'Europe/Stockholm' },
  { city: 'Oslo', country: 'Norway', zone: 'Europe/Oslo' },
  { city: 'Copenhagen', country: 'Denmark', zone: 'Europe/Copenhagen' },
  { city: 'Helsinki', country: 'Finland', zone: 'Europe/Helsinki' },
  { city: 'Athens', country: 'Greece', zone: 'Europe/Athens' },
  { city: 'Bucharest', country: 'Romania', zone: 'Europe/Bucharest' },
  { city: 'Kyiv', country: 'Ukraine', zone: 'Europe/Kiev' },
  { city: 'Istanbul', country: 'Türkiye', zone: 'Europe/Istanbul' },
  { city: 'Moscow', country: 'Russia', zone: 'Europe/Moscow' },
  { city: 'Casablanca', country: 'Morocco', zone: 'Africa/Casablanca' },
  { city: 'Accra', country: 'Ghana', zone: 'Africa/Accra' },
  { city: 'Lagos', country: 'Nigeria', zone: 'Africa/Lagos' },
  { city: 'Cairo', country: 'Egypt', zone: 'Africa/Cairo' },
  { city: 'Johannesburg', country: 'South Africa', zone: 'Africa/Johannesburg' },
  { city: 'Nairobi', country: 'Kenya', zone: 'Africa/Nairobi' },
  { city: 'Addis Ababa', country: 'Ethiopia', zone: 'Africa/Addis_Ababa' },
  { city: 'Tel Aviv', country: 'Israel', zone: 'Asia/Jerusalem' },
  { city: 'Riyadh', country: 'Saudi Arabia', zone: 'Asia/Riyadh' },
  { city: 'Dubai', country: 'United Arab Emirates', zone: 'Asia/Dubai' },
  { city: 'Tehran', country: 'Iran', zone: 'Asia/Tehran' },
  { city: 'Karachi', country: 'Pakistan', zone: 'Asia/Karachi' },
  { city: 'Tashkent', country: 'Uzbekistan', zone: 'Asia/Tashkent' },
  { city: 'Mumbai', country: 'India', zone: 'Asia/Kolkata' },
  { city: 'New Delhi', country: 'India', zone: 'Asia/Kolkata' },
  { city: 'Bengaluru', country: 'India', zone: 'Asia/Kolkata' },
  { city: 'Kolkata', country: 'India', zone: 'Asia/Kolkata' },
  { city: 'Colombo', country: 'Sri Lanka', zone: 'Asia/Colombo' },
  { city: 'Kathmandu', country: 'Nepal', zone: 'Asia/Kathmandu' },
  { city: 'Dhaka', country: 'Bangladesh', zone: 'Asia/Dhaka' },
  { city: 'Yangon', country: 'Myanmar', zone: 'Asia/Yangon' },
  { city: 'Bangkok', country: 'Thailand', zone: 'Asia/Bangkok' },
  { city: 'Ho Chi Minh City', country: 'Vietnam', zone: 'Asia/Ho_Chi_Minh' },
  { city: 'Jakarta', country: 'Indonesia', zone: 'Asia/Jakarta' },
  { city: 'Singapore', country: 'Singapore', zone: 'Asia/Singapore' },
  { city: 'Kuala Lumpur', country: 'Malaysia', zone: 'Asia/Kuala_Lumpur' },
  { city: 'Manila', country: 'Philippines', zone: 'Asia/Manila' },
  { city: 'Hong Kong', country: 'Hong Kong', zone: 'Asia/Hong_Kong' },
  { city: 'Shanghai', country: 'China', zone: 'Asia/Shanghai' },
  { city: 'Beijing', country: 'China', zone: 'Asia/Shanghai' },
  { city: 'Taipei', country: 'Taiwan', zone: 'Asia/Taipei' },
  { city: 'Seoul', country: 'South Korea', zone: 'Asia/Seoul' },
  { city: 'Tokyo', country: 'Japan', zone: 'Asia/Tokyo' },
  { city: 'Perth', country: 'Australia', zone: 'Australia/Perth' },
  { city: 'Darwin', country: 'Australia', zone: 'Australia/Darwin' },
  { city: 'Adelaide', country: 'Australia', zone: 'Australia/Adelaide' },
  { city: 'Brisbane', country: 'Australia', zone: 'Australia/Brisbane' },
  { city: 'Sydney', country: 'Australia', zone: 'Australia/Sydney' },
  { city: 'Melbourne', country: 'Australia', zone: 'Australia/Melbourne' },
  { city: 'Auckland', country: 'New Zealand', zone: 'Pacific/Auckland' },
  { city: 'Suva', country: 'Fiji', zone: 'Pacific/Fiji' },
]

// Old spellings that browsers still report for some zones.
const RENAMED = {
  Calcutta: 'Kolkata', Kiev: 'Kyiv', Saigon: 'Ho Chi Minh City', Ho_Chi_Minh: 'Ho Chi Minh City', Rangoon: 'Yangon',
  Katmandu: 'Kathmandu', Asmera: 'Asmara', Godthab: 'Nuuk', Ulaanbaatar: 'Ulaanbaatar', Faeroe: 'Faroe',
}

/** Readable name for a zone id: "America/Argentina/Buenos_Aires" → { city: "Buenos Aires", region: "America" }. */
export function zoneLabel(zone) {
  if (zone === 'UTC' || zone === 'Etc/UTC') return { city: 'UTC', region: 'Coordinated Universal Time' }
  const parts = zone.split('/')
  const last = parts[parts.length - 1]
  const city = RENAMED[last] || last.replace(/_/g, ' ')
  return { city, region: parts.length > 1 ? parts[0] : '' }
}

/** True when this browser knows the zone. */
export function isValidZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** Every zone the browser knows (plus UTC, which some browsers leave out of the list). */
export function allZoneIds() {
  const list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  return list.includes('UTC') ? list : ['UTC', ...list]
}

/** The browser's own zone, or UTC if it cannot tell. */
export function localZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

const partFormats = new Map()
function partsFormat(zone) {
  if (!partFormats.has(zone)) {
    partFormats.set(zone, new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', weekday: 'short',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }))
  }
  return partFormats.get(zone)
}

/** Wall-clock parts of an instant in a zone: { year, month, day, hour, minute, second, weekday }. */
export function zoneParts(date, zone) {
  const out = {}
  for (const { type, value } of partsFormat(zone).formatToParts(date)) {
    if (type === 'weekday') out.weekday = value
    else if (type !== 'literal' && type !== 'dayPeriod' && type !== 'era') out[type] = Number(value)
  }
  if (out.hour === 24) out.hour = 0
  return out
}

// Date.UTC reads years 0 to 99 as 1900 to 1999 (0020 became 1920, and the offset of a compared
// time in year 20 read "UTC+16655045:53"). setUTCFullYear takes every year as given.
function utcTime(year, monthIndex, day, hour = 0, minute = 0, second = 0) {
  const date = new Date(Date.UTC(2000, 0, 1, hour, minute, second))
  date.setUTCFullYear(year, monthIndex, day)
  return date.getTime()
}

/** Minutes the zone is ahead of UTC at that instant (negative when behind). */
export function zoneOffsetMinutes(zone, date) {
  const p = zoneParts(date, zone)
  const asUtc = utcTime(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  const instant = Math.floor(date.getTime() / 1000) * 1000
  return Math.round((asUtc - instant) / 60000)
}

const MINUS = '−'

/** "UTC", "UTC+5:30", "UTC−3" (with a real minus sign). */
export function formatOffset(minutes) {
  if (!minutes) return 'UTC'
  const sign = minutes > 0 ? '+' : MINUS
  const abs = Math.abs(minutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`
}

/** "Same time", "5 h 30 min ahead", "3 h behind". */
export function formatDifference(minutes) {
  if (!minutes) return 'Same time'
  const abs = Math.abs(minutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  const span = [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')
  return `${span} ${minutes > 0 ? 'ahead' : 'behind'}`
}

const pad = n => String(n).padStart(2, '0')

/** "14:05", "2:05 PM", with ":09" seconds when asked. Built from parts, so it reads the same in every browser. */
export function formatClock(parts, { hour12 = false, seconds = false } = {}) {
  const tail = seconds ? `:${pad(parts.second)}` : ''
  if (!hour12) return `${pad(parts.hour)}:${pad(parts.minute)}${tail}`
  const h = parts.hour % 12 || 12
  return `${h}:${pad(parts.minute)}${tail} ${parts.hour < 12 ? 'AM' : 'PM'}`
}

const dateFormats = new Map()

/** "Tue 8 Dec" in the zone. */
export function formatZoneDate(date, zone) {
  if (!dateFormats.has(zone)) dateFormats.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }))
  const parts = Object.fromEntries(dateFormats.get(zone).formatToParts(date).map(p => [p.type, p.value]))
  return `${parts.weekday} ${parts.day} ${parts.month}`
}

/** "Today", "Tomorrow" or "Yesterday" for a zone's date compared with another zone's date. */
export function dayRelation(parts, referenceParts) {
  const a = utcTime(parts.year, parts.month - 1, parts.day)
  const b = utcTime(referenceParts.year, referenceParts.month - 1, referenceParts.day)
  const days = Math.round((a - b) / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  return days > 0 ? `${days} days ahead` : `${-days} days behind`
}

/** Night between 18:00 and 06:00 local time (used only for the sun or moon icon). */
export const isNight = hour => hour < 6 || hour >= 18

const normalise = text => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '')

/** Places to offer when adding a clock: curated cities first, then every other zone id. */
export function placeList(zones = allZoneIds()) {
  const curatedZones = new Set(CITIES.map(c => c.zone))
  const extra = zones.filter(z => !curatedZones.has(z)).map(zone => ({ ...zoneLabel(zone), zone })).map(({ city, region, zone }) => ({ city, country: region, zone }))
  return [...CITIES, ...extra]
}

/**
 * Places whose city, country or zone id contains every word of the query (accents ignored).
 * Matches on the city or country come first; places that only share the zone id follow.
 */
export function searchPlaces(query, places, limit = 50) {
  const words = normalise(String(query ?? '').trim()).split(/\s+/).filter(Boolean)
  if (!words.length) return places.slice(0, limit)
  const byName = []
  const byZone = []
  for (const place of places) {
    const name = normalise(`${place.city} ${place.country}`)
    if (words.every(w => name.includes(w))) byName.push(place)
    else if (words.every(w => `${name} ${normalise(place.zone.replace(/_/g, ' '))}`.includes(w))) byZone.push(place)
  }
  return [...byName, ...byZone].slice(0, limit)
}

/** Stable key for a saved clock. */
export const placeKey = place => `${place.zone}|${place.city}`
