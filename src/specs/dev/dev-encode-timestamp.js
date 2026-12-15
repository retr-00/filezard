// Unix timestamps and dates, for the Unix Timestamp Converter page. DOM-free.
// Time zones come from Intl, so every IANA zone the browser knows can be used.
// Timestamps are kept as BigInt nanoseconds, so microsecond and nanosecond
// values from logs stay exact; Date (millisecond precision) is used only to show dates.

const NS_PER = { s: 1000000000n, ms: 1000000n, us: 1000n, ns: 1n }
export const UNIT_LABELS = { s: 'seconds', ms: 'milliseconds', us: 'microseconds', ns: 'nanoseconds' }
const FRACTION_DIGITS = { s: 9, ms: 6, us: 3, ns: 0 }
// The range of JavaScript dates: ±100,000,000 days around 1970.
const MAX_MS = 8640000000000000
const OUT_OF_RANGE = 'This is outside the range of dates a computer calendar can show (about 271,821 BC to AD 275,760).'

/** Floor division for BigInt (rounds towards minus infinity, as dates before 1970 need). */
export function floorDiv(a, b) {
  const q = a / b
  return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q
}

/**
 * Guesses the unit from the number of digits: up to 11 digits are seconds (which
 * reach the year 5138), up to 14 milliseconds, up to 17 microseconds, then nanoseconds.
 */
export function guessUnit(digits) {
  const n = digits.replace(/^[+-]/, '').split('.')[0].replace(/^0+(?=\d)/, '').length
  if (n <= 11) return 's'
  if (n <= 14) return 'ms'
  if (n <= 17) return 'us'
  return 'ns'
}

/** True when the text looks like a number rather than a date. */
export function isNumeric(text) {
  return /^[+-]?\d[\d_,]*(?:\.\d+)?$/.test(text.trim())
}

/**
 * Reads a Unix timestamp ("1700000000", "1700000000123", "1700000000.5", "1_700_000_000").
 * unit is 'auto', 's', 'ms', 'us' or 'ns'. Returns { ns: BigInt, unit }. Throws plain-words errors.
 */
export function parseTimestamp(text, unit = 'auto') {
  const s = text.trim().replace(/[_,]/g, '')
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s)
  if (!m) throw new Error('A Unix timestamp is a whole number of seconds or milliseconds, such as 1700000000.')
  const u = unit === 'auto' ? guessUnit(s) : unit
  const [, sign, whole, fraction = ''] = m
  const digits = FRACTION_DIGITS[u]
  const frac = BigInt(fraction.slice(0, digits).padEnd(digits, '0') || '0')
  let ns = BigInt(whole) * NS_PER[u] + frac
  if (sign === '-') ns = -ns
  if (ns > BigInt(MAX_MS) * 1000000n || ns < -BigInt(MAX_MS) * 1000000n) throw new Error(OUT_OF_RANGE)
  return { ns, unit: u }
}

/** Milliseconds (for Date) from nanoseconds. */
export const nsToMs = ns => Number(floorDiv(ns, 1000000n))

// ── Time zones ────────────────────────────────────────────────────────────

const FALLBACK_ZONES = [
  'UTC', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow', 'Africa/Cairo', 'Africa/Johannesburg', 'Asia/Dubai',
  'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'America/Sao_Paulo', 'America/New_York',
  'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Pacific/Honolulu',
]

/** Every time zone the engine knows, with UTC first. */
export function timeZones() {
  let zones = []
  try {
    zones = Intl.supportedValuesOf('timeZone')
  } catch {
    zones = FALLBACK_ZONES
  }
  return ['UTC', ...zones.filter(z => z !== 'UTC' && z !== 'Etc/UTC')]
}

// Browsers built on ICU (Chrome, Edge) list some zones by their old names; people search for the new ones.
const RENAMED_ZONES = {
  'Asia/Calcutta': 'Kolkata', 'Asia/Katmandu': 'Kathmandu', 'Asia/Saigon': 'Ho Chi Minh', 'Asia/Rangoon': 'Yangon',
  'Europe/Kiev': 'Kyiv', 'America/Godthab': 'Nuuk', 'Atlantic/Faeroe': 'Faroe', 'Pacific/Ponape': 'Pohnpei',
  'Pacific/Truk': 'Chuuk', 'Pacific/Enderbury': 'Kanton', 'Africa/Asmera': 'Asmara', 'America/Coral_Harbour': 'Atikokan',
}

/** The text a zone is searched by: its name, the name with spaces for "_", and its newer name if it has one. */
export function zoneSearchText(zone) {
  return [zone, zone.replace(/_/g, ' '), RENAMED_ZONES[zone]].filter(Boolean).join(' ')
}

/** The browser's own time zone. */
export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** True when Intl accepts the zone name. */
export function isTimeZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const partFormatters = new Map()
function partFormatter(timeZone) {
  if (!partFormatters.has(timeZone)) {
    partFormatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'long',
    }))
  }
  return partFormatters.get(timeZone)
}

/** The wall-clock date and time in a zone: { year, month, day, hour, minute, second, weekday } (year 0 = 1 BC). */
export function zoneParts(ms, timeZone) {
  const parts = {}
  for (const { type, value } of partFormatter(timeZone).formatToParts(new Date(ms))) parts[type] = value
  const year = Number(parts.year)
  return {
    year: /^B/i.test(parts.era || '') ? 1 - year : year,
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: parts.weekday,
  }
}

/** Milliseconds for a wall-clock time read as UTC (works for years 0–99 and before year 0 too). */
export function wallToUtcMs({ year, month, day, hour = 0, minute = 0, second = 0, millisecond = 0 }) {
  const date = new Date(Date.UTC(2000, 0, 1, hour, minute, second, millisecond))
  date.setUTCFullYear(year, month - 1, day)
  return date.getTime()
}

/** Offset of a zone from UTC at an instant, in minutes (east of Greenwich is positive). */
export function zoneOffset(ms, timeZone) {
  const wall = wallToUtcMs(zoneParts(ms, timeZone))
  return Math.round((wall - Math.floor(ms / 1000) * 1000) / 60000)
}

/** "+05:30" / "-05:00" / "Z" for an offset in minutes. */
export function formatOffset(minutes, z = false) {
  if (minutes === 0 && z) return 'Z'
  const sign = minutes < 0 ? '-' : '+'
  const abs = Math.abs(minutes)
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
}

/**
 * The instant for a wall-clock time in a zone. Like Temporal's "compatible" rule:
 * a time that happens twice (clocks go back) gives the earlier one, and a time
 * that is skipped (clocks go forward) moves forward by the size of the gap.
 * Returns { ms, ambiguous, skipped }.
 */
export function zonedWallToMs(fields, timeZone) {
  const wall = wallToUtcMs(fields)
  const before = zoneOffset(wall - 86400000, timeZone)
  const after = zoneOffset(wall + 86400000, timeZone)
  const candidates = [...new Set([before, after])]
    .map(offset => wall - offset * 60000)
    .filter(ms => zoneOffset(ms, timeZone) * 60000 === wall - ms)
    .sort((a, b) => a - b)
  if (candidates.length) return { ms: candidates[0], ambiguous: candidates.length > 1, skipped: false }
  return { ms: wall - before * 60000, ambiguous: false, skipped: true }
}

// ── Reading dates ─────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const RFC_ZONES = { ut: 0, utc: 0, gmt: 0, z: 0, est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420 }

const ISO = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i
const RFC2822 = /^(?:[a-z]{3},?\s+)?(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([a-z]{1,3}|[+-]\d{4})?$/i
const JS_DATE = /^(?:[a-z]{3}\s+)?([a-z]{3})\s+(\d{1,2})\s+(\d{4})\s+(\d{2}):(\d{2}):(\d{2})\s+GMT([+-]\d{4})(?:\s*\(.*\))?$/i

function offsetMinutes(text) {
  if (/^z$/i.test(text)) return 0
  const m = /^([+-])(\d{2}):?(\d{2})?$/.exec(text)
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0))
}

function checkFields(f) {
  if (f.month < 1 || f.month > 12) throw new Error(`There is no month ${f.month}.`)
  const days = new Date(Date.UTC(2000, f.month, 0)).getUTCDate()
  const leapOk = f.month !== 2 || f.day < 29 || new Date(wallToUtcMs({ year: f.year, month: 2, day: 29 })).getUTCMonth() === 1
  if (f.day < 1 || f.day > days || !leapOk) throw new Error(`${f.year} has no day ${f.day} in month ${f.month}.`)
  if (f.hour > 23 || f.minute > 59 || f.second > 60) throw new Error('That time of day does not exist.')
}

/**
 * Reads a date: ISO 8601 (2024-05-01, 2024-05-01T12:30:00.250+02:00, a space instead of T),
 * RFC 2822 / HTTP dates (Tue, 14 Nov 2023 22:13:20 GMT) and JavaScript's Date#toString.
 * A date without an offset is read in `timeZone`. Returns { ms, ambiguous, skipped, hadOffset }.
 */
export function parseDateTime(text, timeZone = 'UTC') {
  let result
  try {
    result = readDateTime(text, timeZone)
  } catch (e) {
    // A year such as +275761 is past the end of the calendar: Date gives NaN and Intl throws RangeError.
    if (e instanceof RangeError && isTimeZone(timeZone)) throw new Error(OUT_OF_RANGE)
    throw e
  }
  if (!(Math.abs(result.ms) <= MAX_MS)) throw new Error(OUT_OF_RANGE)
  return result
}

function readDateTime(text, timeZone) {
  const s = text.trim()
  let m = ISO.exec(s)
  if (m) {
    const fraction = (m[7] || '').padEnd(3, '0').slice(0, 3)
    const fields = {
      year: Number(m[1]), month: Number(m[2]), day: Number(m[3]),
      hour: Number(m[4] || 0), minute: Number(m[5] || 0), second: Number(m[6] || 0), millisecond: Number(fraction),
    }
    checkFields(fields)
    if (fields.second === 60) fields.second = 59
    if (m[8]) return { ms: wallToUtcMs(fields) - offsetMinutes(m[8]) * 60000, ambiguous: false, skipped: false, hadOffset: true }
    return { ...zonedWallToMs(fields, timeZone), hadOffset: false }
  }
  m = RFC2822.exec(s)
  if (m && MONTHS.includes(m[2].toLowerCase())) {
    const fields = { year: Number(m[3]), month: MONTHS.indexOf(m[2].toLowerCase()) + 1, day: Number(m[1]), hour: Number(m[4]), minute: Number(m[5]), second: Number(m[6] || 0) }
    checkFields(fields)
    const zone = m[7]
    if (zone) {
      const offset = /^[+-]/.test(zone) ? offsetMinutes(zone) : RFC_ZONES[zone.toLowerCase()]
      if (offset === undefined) throw new Error(`“${zone}” is not a time zone this tool knows; use a number such as +0200.`)
      return { ms: wallToUtcMs(fields) - offset * 60000, ambiguous: false, skipped: false, hadOffset: true }
    }
    return { ...zonedWallToMs(fields, timeZone), hadOffset: false }
  }
  m = JS_DATE.exec(s)
  if (m && MONTHS.includes(m[1].toLowerCase())) {
    const fields = { year: Number(m[3]), month: MONTHS.indexOf(m[1].toLowerCase()) + 1, day: Number(m[2]), hour: Number(m[4]), minute: Number(m[5]), second: Number(m[6]) }
    checkFields(fields)
    return { ms: wallToUtcMs(fields) - offsetMinutes(m[7]) * 60000, ambiguous: false, skipped: false, hadOffset: true }
  }
  if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(s)) throw new Error('Write the date as 2024-05-01 (year-month-day), so day and month cannot be mixed up.')
  throw new Error('Enter a Unix timestamp (1700000000), an ISO date (2024-05-01T12:00:00Z) or an email-style date (Tue, 14 Nov 2023 22:13:20 GMT).')
}

// ── Showing an instant ────────────────────────────────────────────────────

const pad = (n, width = 2) => String(n).padStart(width, '0')
const isoYear = year => (year >= 0 && year <= 9999 ? pad(year, 4) : `${year < 0 ? '-' : '+'}${pad(Math.abs(year), 6)}`)

/** ISO 8601 with the zone's offset: 2023-11-14T17:13:20-05:00 (milliseconds only when not zero). */
export function isoInZone(ms, timeZone) {
  const p = zoneParts(ms, timeZone)
  const millis = ((ms % 1000) + 1000) % 1000
  return `${isoYear(p.year)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${millis ? `.${pad(millis, 3)}` : ''}${formatOffset(zoneOffset(ms, timeZone), true)}`
}

/** Day of the year (1–366) and ISO week ("2023-W46") of a calendar date. */
export function calendarInfo({ year, month, day }) {
  const date = new Date(wallToUtcMs({ year, month, day }))
  const start = new Date(wallToUtcMs({ year, month: 1, day: 1 }))
  const dayOfYear = Math.round((date - start) / 86400000) + 1
  // An ISO week belongs to the year that holds its Thursday; week 1 holds the first Thursday.
  const weekday = (date.getUTCDay() + 6) % 7
  const thursday = date.getTime() + (3 - weekday) * 86400000
  const weekYear = new Date(thursday).getUTCFullYear()
  const week = Math.floor((thursday - wallToUtcMs({ year: weekYear, month: 1, day: 1 })) / (7 * 86400000)) + 1
  return { dayOfYear, week, weekYear, isoWeek: `${isoYear(weekYear)}-W${pad(week)}` }
}

const RELATIVE_UNITS = [['year', 31536000000], ['month', 2592000000], ['week', 604800000], ['day', 86400000], ['hour', 3600000], ['minute', 60000], ['second', 1000]]

/** "3 days ago" / "in 2 hours", in the given locale. */
export function relativeTo(ms, now, locale) {
  const diff = ms - now
  const [unit, size] = RELATIVE_UNITS.find(([, s]) => Math.abs(diff) >= s) || ['second', 1000]
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(diff / size), unit)
}

/** Seconds, milliseconds, microseconds and nanoseconds, written exactly from nanoseconds. */
export function epochValues(ns) {
  const seconds = floorDiv(ns, 1000000000n)
  const rest = ns - seconds * 1000000000n
  const secondsText = rest === 0n ? String(seconds) : `${seconds}.${String(rest).padStart(9, '0').replace(/0+$/, '')}`
  return { seconds: secondsText, milliseconds: String(floorDiv(ns, 1000000n)), microseconds: String(floorDiv(ns, 1000n)), nanoseconds: String(ns) }
}

/**
 * Everything shown for one instant: a list of { label, value } rows.
 * `ns` is the instant in nanoseconds; `now` and `locale` are for the relative time and the readable date.
 */
export function describeInstant(ns, timeZone, { now = Date.now(), locale } = {}) {
  const ms = nsToMs(ns)
  if (Math.abs(ms) > MAX_MS) throw new Error('This is outside the range of dates a computer calendar can show.')
  const epoch = epochValues(ns)
  const p = zoneParts(ms, timeZone)
  const info = calendarInfo(p)
  const date = new Date(ms)
  const iso = date.toISOString()
  const serial = (wallToUtcMs({ ...p, millisecond: ((ms % 1000) + 1000) % 1000 }) / 86400000) + 25569
  return [
    { label: 'Unix time (seconds)', value: epoch.seconds },
    { label: 'Milliseconds', value: epoch.milliseconds },
    { label: 'Microseconds', value: epoch.microseconds },
    { label: 'Nanoseconds', value: epoch.nanoseconds },
    { label: 'ISO 8601 in UTC', value: iso.endsWith('.000Z') ? `${iso.slice(0, -5)}Z` : iso },
    ...(timeZone === 'UTC' ? [] : [{ label: `ISO 8601 in ${timeZone}`, value: isoInZone(ms, timeZone) }]),
    { label: 'Readable', value: new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'full', timeStyle: 'long' }).format(date) },
    { label: 'Email and HTTP (RFC 2822)', value: date.toUTCString() },
    { label: 'Relative to now', value: relativeTo(ms, now, locale) },
    { label: 'Day of the week', value: p.weekday },
    { label: 'Day of the year', value: String(info.dayOfYear) },
    { label: 'ISO week', value: info.isoWeek },
    { label: 'Spreadsheet date number', value: String(Math.round(serial * 1e6) / 1e6) },
  ]
}

/**
 * Converts one input: a timestamp (numbers) or a date (anything else).
 * Returns { ns, unit, kind, rows, note } or throws a plain-words error.
 */
export function convertInput(text, { unit = 'auto', timeZone = 'UTC', now = Date.now(), locale } = {}) {
  if (isNumeric(text)) {
    const parsed = parseTimestamp(text, unit)
    const note = unit === 'auto' ? `Read as ${UNIT_LABELS[parsed.unit]} (from the number of digits). Choose the unit if that is wrong.` : ''
    return { ns: parsed.ns, unit: parsed.unit, kind: 'timestamp', rows: describeInstant(parsed.ns, timeZone, { now, locale }), note }
  }
  const parsed = parseDateTime(text, timeZone)
  let note = parsed.hadOffset ? '' : `Read as a time in ${timeZone}.`
  if (parsed.ambiguous) note += ' That time happens twice there (the clocks go back), so the first one is used.'
  if (parsed.skipped) note += ' That time is skipped there (the clocks go forward), so it moves forward by the gap.'
  const ns = BigInt(parsed.ms) * 1000000n
  return { ns, unit: 'ms', kind: 'date', rows: describeInstant(ns, timeZone, { now, locale }), note: note.trim() }
}

/**
 * Converts many lines (for a list of timestamps). Returns a table: columns Input, UTC,
 * the zone (left out when it is UTC) and Unix seconds; a line that cannot be read
 * shows its error in the UTC column.
 */
export function convertLines(lines, { unit = 'auto', timeZone = 'UTC', limit = 1000 } = {}) {
  const withZone = timeZone !== 'UTC'
  const rows = lines.filter(line => line.trim()).slice(0, limit).map(line => {
    let cells
    try {
      const ns = isNumeric(line) ? parseTimestamp(line, unit).ns : BigInt(parseDateTime(line, timeZone).ms) * 1000000n
      const ms = nsToMs(ns)
      cells = [line.trim(), new Date(ms).toISOString(), isoInZone(ms, timeZone), epochValues(ns).seconds]
    } catch (e) {
      cells = [line.trim(), e.message, '', '']
    }
    return withZone ? cells : [cells[0], cells[1], cells[3]]
  })
  return { columns: withZone ? ['Input', 'UTC', timeZone, 'Unix seconds'] : ['Input', 'UTC', 'Unix seconds'], rows }
}
