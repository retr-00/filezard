// Time zone helpers built on Intl.DateTimeFormat, so they use the time zone data that
// ships with the browser. Instants are milliseconds since 1970-01-01T00:00:00Z; a wall
// time is { year, month, day, hour, minute, second } as a clock in that zone shows it.

const formatters = new Map()

function formatterFor(timeZone) {
  let formatter = formatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    })
    formatters.set(timeZone, formatter)
  }
  return formatter
}

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone) return false
  try {
    formatterFor(timeZone)
    return true
  } catch {
    return false
  }
}

export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** 'local' → the device's zone; anything else is passed through. */
export const resolveZone = zone => (!zone || zone === 'local' ? localTimeZone() : zone)

/** Wall-clock milliseconds as if the wall time were UTC (years 1–99 are not shifted to 19xx). */
export function wallToUtcMs({ year, month, day, hour = 0, minute = 0, second = 0, millisecond = 0 }) {
  const date = new Date(Date.UTC(2000, 0, 1, hour, minute, second, millisecond))
  date.setUTCFullYear(year, month - 1, day)
  return date.getTime()
}

/** The wall time in a zone at an instant (whole seconds). */
export function wallClock(ms, timeZone) {
  const values = {}
  for (const part of formatterFor(timeZone).formatToParts(new Date(ms))) values[part.type] = part.value
  let year = Number(values.year)
  if (values.era && /^b/i.test(values.era)) year = 1 - year
  return {
    year,
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
  }
}

/** The zone's offset from UTC at an instant, in milliseconds (positive east of Greenwich). */
export function offsetMs(ms, timeZone) {
  const floored = Math.floor(ms / 1000) * 1000
  return wallToUtcMs(wallClock(floored, timeZone)) - floored
}

/**
 * The instant at which a zone's clocks show `wall`.
 *   status 'ok'       one instant
 *   status 'overlap'  the time happens twice (clocks went back); the earlier instant is
 *                     returned and `later` holds the second one
 *   status 'gap'      the time is skipped (clocks went forward); like a clock, the result is
 *                     moved forward by the length of the gap
 */
export function zonedTimeToInstant(wall, timeZone) {
  const local = wallToUtcMs(wall)
  const before = offsetMs(local - 86400000, timeZone)
  const after = offsetMs(local + 86400000, timeZone)
  const candidates = [...new Set([before, after])]
    .map(offset => local - offset)
    .filter(ms => offsetMs(ms, timeZone) === local - ms)
    .sort((a, b) => a - b)
  if (candidates.length > 1) return { ms: candidates[0], later: candidates[candidates.length - 1], status: 'overlap' }
  if (candidates.length === 1) return { ms: candidates[0], status: 'ok' }
  return { ms: local - before, status: 'gap', gapMs: Math.abs(after - before) }
}

/** "+05:30", "-04:00", "+05:53:28" (ISO style, ASCII sign). */
export function isoOffset(ms, { basic = false } = {}) {
  const sign = ms < 0 ? '-' : '+'
  const total = Math.round(Math.abs(ms) / 1000)
  const h = String(Math.floor(total / 3600)).padStart(2, '0')
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
  const s = total % 60
  const sep = basic ? '' : ':'
  return `${sign}${h}${sep}${m}${s ? `${sep}${String(s).padStart(2, '0')}` : ''}`
}

/** "UTC+05:30", "UTC−04:00", "UTC" for display. */
export function utcLabel(ms) {
  if (ms === 0) return 'UTC'
  return `UTC${isoOffset(ms).replace('-', '−')}`
}

/** Short zone name such as "EST", "CET" or "GMT+5:30", as the browser names it. */
export function zoneAbbreviation(ms, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(new Date(ms))
    return parts.find(p => p.type === 'timeZoneName')?.value || ''
  } catch {
    return ''
  }
}

// Readable names for zones whose identifiers kept an old spelling, and the
// countries or regions people search for.
const RENAMED = {
  Calcutta: 'Kolkata', Saigon: 'Ho Chi Minh', Kiev: 'Kyiv', Katmandu: 'Kathmandu', Rangoon: 'Yangon',
  Godthab: 'Nuuk', Asmera: 'Asmara', Faeroe: 'Faroe', Truk: 'Chuuk', Ponape: 'Pohnpei', Enderbury: 'Kanton', Uzhgorod: 'Uzhhorod',
}
const HINTS = {
  'America/New_York': 'US Eastern', 'America/Chicago': 'US Central', 'America/Denver': 'US Mountain', 'America/Phoenix': 'Arizona',
  'America/Los_Angeles': 'US Pacific', 'America/Anchorage': 'Alaska', 'Pacific/Honolulu': 'Hawaii', 'America/Toronto': 'Canada Eastern',
  'America/Vancouver': 'Canada Pacific', 'America/Mexico_City': 'Mexico', 'America/Sao_Paulo': 'Brazil', 'America/Argentina/Buenos_Aires': 'Argentina',
  'America/Bogota': 'Colombia', 'America/Lima': 'Peru', 'America/Santiago': 'Chile',
  'Europe/London': 'UK', 'Europe/Dublin': 'Ireland', 'Europe/Paris': 'France', 'Europe/Berlin': 'Germany', 'Europe/Madrid': 'Spain',
  'Europe/Rome': 'Italy', 'Europe/Amsterdam': 'Netherlands', 'Europe/Zurich': 'Switzerland', 'Europe/Stockholm': 'Sweden', 'Europe/Warsaw': 'Poland',
  'Europe/Athens': 'Greece', 'Europe/Istanbul': 'Turkey', 'Europe/Moscow': 'Russia', 'Europe/Kiev': 'Ukraine', 'Europe/Kyiv': 'Ukraine',
  'Africa/Cairo': 'Egypt', 'Africa/Lagos': 'Nigeria', 'Africa/Nairobi': 'Kenya', 'Africa/Johannesburg': 'South Africa', 'Africa/Casablanca': 'Morocco',
  'Asia/Dubai': 'UAE', 'Asia/Riyadh': 'Saudi Arabia', 'Asia/Tehran': 'Iran', 'Asia/Karachi': 'Pakistan', 'Asia/Kolkata': 'India',
  'Asia/Calcutta': 'India', 'Asia/Kathmandu': 'Nepal', 'Asia/Katmandu': 'Nepal', 'Asia/Dhaka': 'Bangladesh', 'Asia/Colombo': 'Sri Lanka',
  'Asia/Bangkok': 'Thailand', 'Asia/Ho_Chi_Minh': 'Vietnam', 'Asia/Saigon': 'Vietnam', 'Asia/Jakarta': 'Indonesia', 'Asia/Singapore': 'Singapore',
  'Asia/Kuala_Lumpur': 'Malaysia', 'Asia/Manila': 'Philippines', 'Asia/Shanghai': 'China', 'Asia/Hong_Kong': 'Hong Kong', 'Asia/Taipei': 'Taiwan',
  'Asia/Seoul': 'South Korea', 'Asia/Tokyo': 'Japan', 'Australia/Sydney': 'NSW', 'Australia/Melbourne': 'Victoria', 'Australia/Brisbane': 'Queensland',
  'Australia/Perth': 'Western Australia', 'Australia/Adelaide': 'South Australia', 'Pacific/Auckland': 'New Zealand',
}

// Used when the browser cannot list its zones (Intl.supportedValuesOf is missing).
const FALLBACK_ZONES = [
  ...Object.keys(HINTS).filter(z => !['Asia/Calcutta', 'Asia/Katmandu', 'Asia/Saigon', 'Europe/Kiev'].includes(z)),
  'Atlantic/Reykjavik', 'Atlantic/Azores', 'America/Halifax', 'America/St_Johns', 'America/Caracas', 'Asia/Kabul', 'Asia/Yangon',
  'Asia/Tashkent', 'Asia/Almaty', 'Australia/Darwin', 'Australia/Lord_Howe', 'Pacific/Chatham', 'Pacific/Fiji', 'Pacific/Kiritimati', 'Pacific/Pago_Pago',
]

export function zoneLabel(zone) {
  const parts = zone.split('/')
  if (parts.length === 1) return zone
  const city = parts.pop().replace(/_/g, ' ')
  const name = RENAMED[city] || city
  const hint = HINTS[zone]
  return `${name} (${parts.join('/')}${hint ? ` · ${hint}` : ''})`
}

let cachedChoices = null

/** Select choices: the device's zone, UTC, then every IANA zone sorted by city. */
export function timeZoneChoices() {
  if (cachedChoices) return cachedChoices
  let zones
  try {
    zones = Intl.supportedValuesOf('timeZone')
  } catch {
    zones = FALLBACK_ZONES
  }
  const list = [...new Set(zones)]
    .filter(zone => zone.includes('/') && !zone.startsWith('Etc/'))
    .map(zone => ({ value: zone, label: zoneLabel(zone) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'))
  cachedChoices = [
    { value: 'local', label: `Your time zone (${localTimeZone()})` },
    { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
    ...list.filter(choice => choice.value !== 'UTC'),
  ]
  return cachedChoices
}
