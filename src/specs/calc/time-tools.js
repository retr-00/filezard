// Time calculators: time zone conversion, durations, adding times, relative
// times ("in 3 days") and ISO 8601 formatting. Clock maths uses the browser's
// time zone data through ./zones.js.
import { formatNumber, clock, durationWords, durationShort, formatSig } from './format.js'
import { evaluateTimes, TimeError } from './durations.js'
import { dayNumber, fromDayNumber, isoWeek, dayOfYear, isoWeekMonday, isoWeeksInYear, isLeapYear, daysInMonth, MONTHS, WEEKDAYS, weekday, todayISO } from './dates.js'
import {
  resolveZone, localTimeZone, wallClock, wallToUtcMs, offsetMs, zonedTimeToInstant, isoOffset, utcLabel, zoneAbbreviation,
  timeZoneChoices, isValidTimeZone, zoneLabel,
} from './zones.js'

const pad = (n, width = 2) => String(n).padStart(width, '0')

/** "Kolkata", "New York" or "UTC". */
const placeName = zone => (zone === 'UTC' ? 'UTC' : zoneLabel(zone).replace(/ \(.*$/, ''))

/** Reads "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss" (what datetime inputs give). */
export function parseDateTime(text) {
  const match = /^\s*(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*$/.exec(String(text ?? ''))
  if (!match) return null
  const [year, month, day, hour, minute, second = 0] = match.slice(1).map(x => (x === undefined ? 0 : Number(x)))
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month) || hour > 23 || minute > 59 || second > 59) return null
  return { year, month, day, hour, minute, second }
}

/** Reads "HH:mm" or "HH:mm:ss" (what time inputs give); returns seconds after midnight or null. */
export function parseClockTime(text) {
  const match = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(String(text ?? ''))
  if (!match) return null
  const [h, m, s = 0] = match.slice(1).map(x => (x === undefined ? 0 : Number(x)))
  if (h > 23 || m > 59 || s > 59) return null
  return h * 3600 + m * 60 + s
}

/** "Tue 8 Dec 2026, 14:30" from wall-clock fields. */
export function formatWall(w, { seconds = false } = {}) {
  const day = WEEKDAYS[weekday(dayNumber(w))].slice(0, 3)
  return `${day} ${w.day} ${MONTHS[w.month - 1].slice(0, 3)} ${w.year}, ${pad(w.hour)}:${pad(w.minute)}${seconds || w.second ? `:${pad(w.second)}` : ''}`
}

const twelveHour = w => `${((w.hour + 11) % 12) + 1}:${pad(w.minute)} ${w.hour < 12 ? 'AM' : 'PM'}`

function nowInput() {
  const now = new Date()
  return `${todayISO(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

const NOW = nowInput()
const ZONES = timeZoneChoices()

// ── Time zone converter ──────────────────────────────────────────────────────

const WORLD = ['UTC', 'America/Los_Angeles', 'America/New_York', 'America/Sao_Paulo', 'Europe/London', 'Europe/Paris', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland']

/** "New York is 9 h 30 min behind Kolkata" */
function describeShift(ms, to, from) {
  const minutes = Math.round(Math.abs(ms) / 60000)
  const text = minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`
  return `${placeName(to)} is ${text} ${ms > 0 ? 'ahead of' : 'behind'} ${placeName(from)}`
}

export const timeZoneConverter = {
  inputs: [
    { key: 'datetime', label: 'Date and time', type: 'datetime', default: NOW, wide: true },
    { key: 'from', label: 'From time zone', type: 'select', default: 'local', choices: ZONES },
    { key: 'to', label: 'To time zone', type: 'select', default: 'UTC', choices: ZONES },
  ],
  required: ['datetime'],
  compute(v) {
    const wall = parseDateTime(v.datetime)
    if (!wall) return { error: 'Enter a valid date and time.' }
    const from = resolveZone(v.from)
    const to = resolveZone(v.to)
    if (!isValidTimeZone(from) || !isValidTimeZone(to)) return { error: 'Choose two time zones.' }
    const instant = zonedTimeToInstant(wall, from)
    const fromOffset = offsetMs(instant.ms, from)
    const toOffset = offsetMs(instant.ms, to)
    const target = wallClock(instant.ms, to)
    const source = wallClock(instant.ms, from)
    const dayShift = dayNumber(target) - dayNumber(source)
    const abbreviation = zoneAbbreviation(instant.ms, to)
    const results = [
      {
        label: `In ${placeName(to)}`,
        value: formatWall(target),
        primary: true,
        hint: `${utcLabel(toOffset)}${abbreviation && !abbreviation.startsWith('GMT') ? ` (${abbreviation})` : ''}${dayShift ? `, ${dayShift > 0 ? 'next day' : 'previous day'}` : ''}`,
      },
      { label: '12-hour clock', value: twelveHour(target) },
      { label: `In ${placeName(from)}`, value: `${formatWall(source)} ${utcLabel(fromOffset)}` },
      { label: 'Time difference', value: toOffset === fromOffset ? 'None at this moment' : describeShift(toOffset - fromOffset, to, from) },
      { label: 'UTC', value: new Date(instant.ms).toISOString().replace(/\.000Z$/, 'Z'), copy: true },
    ]
    let note
    if (instant.status === 'gap') note = `${pad(wall.hour)}:${pad(wall.minute)} does not exist on that day in ${from} because the clocks go forward; the time after the change is used.`
    if (instant.status === 'overlap') note = `${pad(wall.hour)}:${pad(wall.minute)} happens twice on that day in ${from} because the clocks go back; the first one (${utcLabel(fromOffset)}) is used.`
    const table = {
      columns: ['Place', 'Time', 'Offset'],
      rows: WORLD.filter(isValidTimeZone).map(zone => [placeName(zone), formatWall(wallClock(instant.ms, zone)), utcLabel(offsetMs(instant.ms, zone))]),
    }
    return { results, table, note }
  },
  notes: 'Uses the time zone rules built into your browser, including daylight saving time. "Your time zone" is the one your device is set to.',
}

// ── Duration between two times ───────────────────────────────────────────────

export const durationCalculator = {
  inputs: [
    { key: 'mode', label: 'Between', type: 'select', default: 'clock', choices: [{ value: 'clock', label: 'Two clock times (same or next day)' }, { value: 'dates', label: 'Two dates and times' }], wide: true },
    { key: 'startTime', label: 'Start time', type: 'time', default: '09:00', show: v => v.mode !== 'dates' },
    { key: 'endTime', label: 'End time', type: 'time', default: '17:30', show: v => v.mode !== 'dates' },
    { key: 'start', label: 'Start', type: 'datetime', default: `${todayISO()}T09:00`, show: v => v.mode === 'dates' },
    { key: 'end', label: 'End', type: 'datetime', default: `${todayISO()}T17:30`, show: v => v.mode === 'dates' },
    { key: 'zone', label: 'Time zone (for daylight saving changes)', type: 'select', default: 'local', choices: ZONES, show: v => v.mode === 'dates', wide: true },
  ],
  required: ['startTime', 'endTime', 'start', 'end'],
  compute(v) {
    let seconds
    let note
    if (v.mode === 'dates') {
      const a = parseDateTime(v.start)
      const b = parseDateTime(v.end)
      if (!a || !b) return { error: 'Enter a valid start and end.' }
      const zone = resolveZone(v.zone)
      if (!isValidTimeZone(zone)) return { error: 'Choose a time zone.' }
      const start = zonedTimeToInstant(a, zone)
      const end = zonedTimeToInstant(b, zone)
      seconds = (end.ms - start.ms) / 1000
      const wallSeconds = (dayNumber(b) - dayNumber(a)) * 86400 + (b.hour - a.hour) * 3600 + (b.minute - a.minute) * 60 + (b.second - a.second)
      if (Math.abs(wallSeconds - seconds) >= 1) {
        const shift = durationShort(Math.abs(wallSeconds - seconds))
        note = `The clocks change in between, so the time that actually passes is ${shift} ${seconds < wallSeconds ? 'less' : 'more'} than the clock times suggest.`
      }
    } else {
      const a = parseClockTime(v.startTime)
      const b = parseClockTime(v.endTime)
      if (a === null || b === null) return { error: 'Enter a valid start and end time.' }
      seconds = b - a
      if (seconds < 0) {
        seconds += 86400
        note = 'The end time is earlier than the start time, so it is taken as the next day.'
      }
    }
    const negative = seconds < 0
    const abs = Math.abs(seconds)
    return {
      results: [
        { label: negative ? 'Duration (the end is before the start)' : 'Duration', value: `${negative ? '−' : ''}${durationShort(abs)}`, primary: true },
        { label: 'Hours and minutes', value: `${negative ? '−' : ''}${clock(abs, { showSeconds: abs % 60 !== 0 })}` },
        { label: 'Decimal hours', value: formatSig((negative ? -abs : abs) / 3600, 8) },
        { label: 'Total minutes', value: formatSig((negative ? -abs : abs) / 60, 10) },
        { label: 'Total seconds', value: formatNumber(negative ? -abs : abs) },
      ],
      note,
    }
  },
  notes: 'Between two dates and times, the result is the time that actually passes, so a night when the clocks change is an hour shorter or longer.',
}

// ── Adding and subtracting times ─────────────────────────────────────────────

// The parser lives in ./durations.js (shared with the pace calculator).
export { evaluateTimes }

export const timeCalculator = {
  inputs: [
    { key: 'expression', label: 'Times to add or subtract', type: 'text', default: '2h 45m + 1:30:15 - 20m', wide: true, placeholder: '1:30 + 2h 15m - 45s', help: 'Use h:mm or h:mm:ss, or units: d, h, m, s. Multiply or divide by a number with * and /.' },
  ],
  required: ['expression'],
  compute(v) {
    let out
    try {
      out = evaluateTimes(v.expression)
    } catch (e) {
      if (e instanceof TimeError) return { error: e.message }
      throw e
    }
    if (out.ratio !== undefined) {
      return { results: [{ label: 'Ratio of the times', value: `${formatSig(out.ratio, 10)}×`, primary: true }] }
    }
    const s = out.seconds
    if (Math.abs(s) > 1e12) return { error: 'That is too long to show.' }
    const sign = s < 0 ? -1 : 1
    return {
      results: [
        { label: 'Total (h:mm:ss)', value: clock(s), primary: true },
        { label: 'In words', value: durationWords(s) },
        { label: 'Decimal hours', value: formatSig(s / 3600, 10) },
        { label: 'Total minutes', value: formatSig(s / 60, 12) },
        { label: 'Total seconds', value: formatSig(s, 12) },
        { label: 'Days and time', value: `${sign < 0 ? '−' : ''}${formatNumber(Math.floor(Math.abs(s) / 86400))} d ${clock(Math.abs(s) % 86400)}` },
      ],
    }
  },
  notes: 'A two-part time like 1:30 is hours and minutes. Results are rounded to whole seconds in the h:mm:ss form.',
}

// ── Relative time ────────────────────────────────────────────────────────────

const LOCALES = [
  ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'],
  ['nl', 'Nederlands'], ['pl', 'Polski'], ['tr', 'Türkçe'], ['ru', 'Русский'], ['hi', 'हिन्दी'], ['ar', 'العربية'],
  ['zh', '中文'], ['ja', '日本語'], ['ko', '한국어'], ['id', 'Bahasa Indonesia'],
]

const UNIT_MS = { second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000, month: 2629746000, year: 31556952000 }

/**
 * The unit and rounded value a person would use, with the usual cut-offs: under 45 s in
 * seconds, under 45 min in minutes, under 22 h in hours, then days, weeks (from 6.5 days),
 * months (from 26 days) and years (from 320 days). A 23-hour day across a clock change is "1 day".
 */
export function relativeUnit(diffMs) {
  const sign = diffMs < 0 ? -1 : 1
  const abs = Math.abs(diffMs)
  const as = unit => {
    const value = Math.round(abs / UNIT_MS[unit])
    return [sign * (unit === 'second' ? value : Math.max(1, value)) || 0, unit]
  }
  if (abs < 45000) return as('second')
  if (abs < 45 * UNIT_MS.minute) return as('minute')
  if (abs < 22 * UNIT_MS.hour) return as('hour')
  if (abs < 6.5 * UNIT_MS.day) return as('day')
  if (abs < 26 * UNIT_MS.day) return as('week')
  if (abs < 320 * UNIT_MS.day) return as('month')
  return as('year')
}

export const relativeTime = {
  inputs: [
    { key: 'target', label: 'Date and time', type: 'datetime', default: `${Number(NOW.slice(0, 4)) + 1}-01-01T00:00` },
    { key: 'reference', label: 'Compared with', type: 'select', default: 'now', choices: [{ value: 'now', label: 'Now' }, { value: 'custom', label: 'Another date and time' }] },
    { key: 'referenceTime', label: 'Other date and time', type: 'datetime', default: NOW, show: v => v.reference === 'custom' },
    { key: 'locale', label: 'Language', type: 'select', default: 'en', choices: LOCALES.map(([value, label]) => ({ value, label })) },
    { key: 'numeric', label: 'Wording', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Natural ("yesterday")' }, { value: 'always', label: 'Always a number ("1 day ago")' }] },
    { key: 'style', label: 'Length', type: 'select', default: 'long', choices: [{ value: 'long', label: 'Long' }, { value: 'short', label: 'Short' }, { value: 'narrow', label: 'Narrow' }] },
  ],
  required: ['target', 'referenceTime'],
  compute(v, now = Date.now()) {
    const zone = localTimeZone()
    const target = parseDateTime(v.target)
    if (!target) return { error: 'Enter a valid date and time.' }
    let reference = now
    if (v.reference === 'custom') {
      const other = parseDateTime(v.referenceTime)
      if (!other) return { error: 'Enter a valid date and time to compare with.' }
      reference = zonedTimeToInstant(other, zone).ms
    }
    const diff = zonedTimeToInstant(target, zone).ms - reference
    let rtf
    try {
      rtf = new Intl.RelativeTimeFormat(v.locale || 'en', { numeric: v.numeric === 'always' ? 'always' : 'auto', style: ['short', 'narrow'].includes(v.style) ? v.style : 'long' })
    } catch {
      return { error: 'This browser cannot format relative times.' }
    }
    const [value, unit] = relativeUnit(diff)
    const style = ['short', 'narrow'].includes(v.style) ? v.style : 'long'
    const always = new Intl.RelativeTimeFormat(v.locale || 'en', { numeric: 'always', style })
    const seconds = Math.round(diff / 1000)
    return {
      results: [
        { label: diff === 0 ? 'Same moment' : diff > 0 ? 'In the future' : 'In the past', value: rtf.format(value, unit), primary: true },
        { label: 'Exact difference', value: durationWords(Math.abs(seconds)) },
        { label: 'In days', value: formatSig(diff / UNIT_MS.day, 8) },
        { label: 'In hours', value: formatSig(diff / UNIT_MS.hour, 10) },
        { label: 'In seconds', value: formatNumber(seconds) },
        // The copied code gives the same wording as shown, so it names a short or narrow style too ('long' is the default).
        { label: 'JavaScript', value: `new Intl.RelativeTimeFormat('${v.locale || 'en'}', { numeric: '${v.numeric === 'always' ? 'always' : 'auto'}'${style === 'long' ? '' : `, style: '${style}'`} }).format(${value}, '${unit}')`, copy: true },
      ],
      table: {
        columns: ['Unit', 'Wording'],
        // Math.round keeps −0 for a past time, which Intl words as past ("0 years ago").
        rows: Object.keys(UNIT_MS).map(u => [u, always.format(Math.round(diff / UNIT_MS[u]), u)]),
      },
    }
  },
  notes: 'Times are read in your device’s time zone. The wording rounds to the nearest whole unit, as apps do for "3 days ago" (months and years are averages of 30.44 and 365.24 days); the exact difference is the time that actually passes.',
}

// ── ISO 8601 ─────────────────────────────────────────────────────────────────

const DATE_FORMS = [
  { re: /^(\d{4})-(\d{2})-(\d{2})/, kind: 'calendar', basic: false },
  { re: /^(\d{4})-W(\d{2})(?:-(\d))?/, kind: 'week', basic: false },
  { re: /^(\d{4})-(\d{3})(?!\d)/, kind: 'ordinal', basic: false },
  { re: /^(\d{4})W(\d{2})(\d)?/, kind: 'week', basic: true },
  { re: /^(\d{4})(\d{2})(\d{2})(?!\d)/, kind: 'calendar', basic: true },
  { re: /^(\d{4})(\d{3})(?!\d)/, kind: 'ordinal', basic: true },
  { re: /^(\d{4})-(\d{2})(?![\d-])/, kind: 'month', basic: false },
  { re: /^(\d{4})(?![\dW-])/, kind: 'year', basic: false },
]

const DURATION = /^P(?=\d|T\d)(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?=\d)(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i

function parseTime(text) {
  const extended = /^(\d{2})(?::(\d{2})(?::(\d{2}))?)?(?:[.,](\d+))?/.exec(text)
  const basic = /^(\d{2})(\d{2})?(\d{2})?(?:[.,](\d+))?/.exec(text)
  const match = text.length > 2 && text[2] === ':' ? extended : basic
  if (!match) return null
  const [all, hh, mm, ss, fraction] = match
  return { length: all.length, hour: Number(hh), minute: mm ? Number(mm) : 0, second: ss ? Number(ss) : 0, fraction: fraction ? Number(`0.${fraction}`) : 0 }
}

/**
 * Parses an ISO 8601 date, date-time, week date, ordinal date or duration, with an
 * optional offset (Z, ±hh:mm) and RFC 9557 zone suffix ([Europe/Paris]).
 * Returns a description object or { error }.
 */
export function parseIso8601(input) {
  const text = String(input ?? '').trim()
  if (!text) return { error: 'Enter an ISO 8601 date, time or duration.' }
  const duration = DURATION.exec(text)
  if (duration) {
    const [years, months, weeks, days, hours, minutes, seconds] = duration.slice(1).map(x => (x === undefined ? 0 : Number(x.replace(',', '.'))))
    return { kind: 'duration', years, months, weeks, days, hours, minutes, seconds }
  }
  let rest = text
  let date = null
  let form = null
  for (const f of DATE_FORMS) {
    const match = f.re.exec(rest)
    if (!match) continue
    form = f
    const year = Number(match[1])
    if (f.kind === 'calendar') date = { year, month: Number(match[2]), day: Number(match[3]) }
    else if (f.kind === 'month') date = { year, month: Number(match[2]), day: 1 }
    else if (f.kind === 'year') date = { year, month: 1, day: 1 }
    else if (f.kind === 'ordinal') {
      const ordinal = Number(match[2])
      const length = isLeapYear(year) ? 366 : 365
      if (ordinal < 1 || ordinal > length) return { error: `Day ${ordinal} does not exist in ${year} (it has ${length} days).` }
      date = fromDayNumber(dayNumber({ year, month: 1, day: 1 }) + ordinal - 1)
    } else {
      const week = Number(match[2])
      const day = match[3] ? Number(match[3]) : 1
      if (week < 1 || week > isoWeeksInYear(year)) return { error: `${year} has ${isoWeeksInYear(year)} ISO weeks; week ${week} does not exist.` }
      if (day < 1 || day > 7) return { error: 'The day of an ISO week goes from 1 (Monday) to 7 (Sunday).' }
      date = fromDayNumber(isoWeekMonday(year, week) + day - 1)
    }
    rest = rest.slice(match[0].length)
    break
  }
  if (!date) return { error: 'This does not start with an ISO 8601 date such as 2026-12-08, 2026-W50-2 or 2026-342, or a duration such as P1DT2H.' }
  if (date.month < 1 || date.month > 12 || date.day < 1 || date.day > daysInMonth(date.year, date.month)) return { error: 'That date does not exist.' }

  let time = null
  let separator = null
  if (rest[0] === 'T' || rest[0] === 't' || rest[0] === ' ') {
    if (form.kind === 'month' || form.kind === 'year') return { error: 'A time needs a full date in front of it.' }
    separator = rest[0]
    time = parseTime(rest.slice(1))
    if (!time) return { error: 'After "T" there should be a time such as 14:30 or 14:30:00.' }
    rest = rest.slice(1 + time.length)
    if (time.hour > 24 || time.minute > 59 || time.second > 59) return { error: 'Hours go up to 23, and minutes and seconds up to 59.' }
    if (time.hour === 24 && (time.minute || time.second || time.fraction)) return { error: '24:00 is allowed only as 24:00:00, the end of the day.' }
  }

  let offset = null
  const offsetMatch = /^(?:(Z)|([+-])(\d{2})(?::?(\d{2}))?)/i.exec(rest)
  if (offsetMatch && time) {
    offset = offsetMatch[1] ? 0 : (offsetMatch[2] === '-' ? -1 : 1) * (Number(offsetMatch[3]) * 3600000 + Number(offsetMatch[4] || 0) * 60000)
    if (!offsetMatch[1] && (Number(offsetMatch[3]) > 23 || Number(offsetMatch[4] || 0) > 59)) return { error: 'That UTC offset is not valid.' }
    rest = rest.slice(offsetMatch[0].length)
  }
  let zone = null
  const zoneMatch = /^\[!?([^\]]+)\]/.exec(rest)
  if (zoneMatch && time) {
    zone = zoneMatch[1]
    if (!isValidTimeZone(zone) && !/^[+-]\d{2}:?\d{2}$/.test(zone)) return { error: `"${zone}" is not a time zone this browser knows.` }
    rest = rest.slice(zoneMatch[0].length)
  }
  if (rest) return { error: `Unexpected "${rest.slice(0, 20)}" at the end.` }
  return { kind: time ? 'datetime' : 'date', dateForm: form.kind, basic: form.basic, date, time, offset, zone, separator }
}

function isoParts(ms, zone) {
  const w = wallClock(ms, zone)
  const off = offsetMs(ms, zone)
  const date = `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`
  const time = `${pad(w.hour)}:${pad(w.minute)}:${pad(w.second)}`
  return { w, off, date, time }
}

export const iso8601Formatter = {
  inputs: [
    { key: 'mode', label: 'Mode', type: 'select', default: 'format', choices: [{ value: 'format', label: 'Format a date and time' }, { value: 'parse', label: 'Check and read an ISO 8601 string' }], wide: true },
    { key: 'datetime', label: 'Date and time', type: 'datetime', default: NOW, show: v => v.mode !== 'parse' },
    { key: 'zone', label: 'Time zone', type: 'select', default: 'local', choices: ZONES, show: v => v.mode !== 'parse' },
    { key: 'text', label: 'ISO 8601 text', type: 'text', default: '2026-12-08T14:30:00+05:30', wide: true, show: v => v.mode === 'parse', placeholder: '2026-12-08T14:30:00Z, 2026-W50-2, P1DT2H30M' },
  ],
  required: ['datetime', 'text'],
  compute(v) {
    if (v.mode === 'parse') return describeIso(v.text)
    const wall = parseDateTime(v.datetime)
    if (!wall) return { error: 'Enter a valid date and time.' }
    const zone = resolveZone(v.zone)
    if (!isValidTimeZone(zone)) return { error: 'Choose a time zone.' }
    const instant = zonedTimeToInstant(wall, zone)
    const { w, off, date, time } = isoParts(instant.ms, zone)
    const week = isoWeek(w)
    const withOffset = `${date}T${time}${isoOffset(off)}`
    const utc = new Date(instant.ms).toISOString()
    return {
      results: [
        { label: 'Date and time with offset', value: withOffset, primary: true },
        { label: 'UTC', value: utc.replace(/\.\d{3}Z$/, 'Z'), primary: true },
        // Every row is a format to paste somewhere, so each gets a copy button.
        { label: 'UTC with milliseconds', value: utc, copy: true },
        { label: 'Date', value: date, copy: true },
        { label: 'Time with offset', value: `${time}${isoOffset(off)}`, copy: true },
        { label: 'Basic format', value: `${date.replace(/-/g, '')}T${time.replace(/:/g, '')}${isoOffset(off, { basic: true })}`, copy: true },
        { label: 'Week date', value: `${week.year}-W${pad(week.week)}-${week.day}`, copy: true },
        { label: 'Ordinal date', value: `${pad(w.year, 4)}-${pad(dayOfYear(w), 3)}`, copy: true },
        { label: 'With zone name (RFC 9557)', value: zone === 'UTC' ? `${withOffset}[UTC]` : `${withOffset}[${zone}]`, copy: true },
        { label: 'Unix time (seconds)', value: String(Math.floor(instant.ms / 1000)), copy: true },
      ],
      note: instant.status === 'gap' ? 'That time is skipped when the clocks go forward, so the time after the change is shown.' : instant.status === 'overlap' ? 'That time happens twice when the clocks go back; the first one is shown.' : undefined,
    }
  },
  notes: 'ISO 8601 writes dates biggest unit first (2026-12-08) with "T" before the time. The offset is the difference from UTC; "Z" means UTC.',
}

function durationText(p) {
  const parts = []
  for (const [n, one] of [[p.years, 'year'], [p.months, 'month'], [p.weeks, 'week'], [p.days, 'day'], [p.hours, 'hour'], [p.minutes, 'minute'], [p.seconds, 'second']]) {
    if (n) parts.push(`${formatSig(n, 10)} ${n === 1 ? one : `${one}s`}`)
  }
  return parts.join(', ') || '0 seconds'
}

export function describeIso(text) {
  const parsed = parseIso8601(text)
  if (parsed.error) return { error: parsed.error }
  if (parsed.kind === 'duration') {
    const fixedSeconds = parsed.weeks * 604800 + parsed.days * 86400 + parsed.hours * 3600 + parsed.minutes * 60 + parsed.seconds
    const results = [
      { label: 'Valid ISO 8601 duration', value: durationText(parsed), primary: true },
    ]
    if (parsed.years || parsed.months) results.push({ label: 'Note', value: 'Years and months vary in length, so the exact time depends on the start date' })
    else results.push({ label: 'Total seconds', value: formatSig(fixedSeconds, 12) }, { label: 'h:mm:ss', value: clock(fixedSeconds) })
    return { results }
  }
  const { date, time, offset, zone } = parsed
  const formName = { calendar: 'Calendar date', week: 'Week date', ordinal: 'Ordinal date', month: 'Year and month', year: 'Year' }[parsed.dateForm]
  const results = [
    { label: parsed.kind === 'datetime' ? 'Valid ISO 8601 date and time' : 'Valid ISO 8601 date', value: `${formName}${parsed.basic ? ' (basic format)' : ''}`, primary: true },
    { label: 'Date', value: `${WEEKDAYS[weekday(dayNumber(date))]}, ${date.day} ${MONTHS[date.month - 1]} ${date.year}` },
  ]
  if (!time) return { results }
  const hour = time.hour === 24 ? 0 : time.hour
  const day = time.hour === 24 ? fromDayNumber(dayNumber(date) + 1) : date
  const wall = { ...day, hour, minute: time.minute, second: time.second }
  results.push({ label: 'Time', value: `${pad(time.hour)}:${pad(time.minute)}:${pad(time.second)}${time.fraction ? String(time.fraction).slice(1) : ''}` })
  let instant = null
  let note
  if (offset !== null) {
    instant = wallToUtcMs(wall) - offset + time.fraction * 1000
    results.push({ label: 'Offset', value: offset === 0 ? 'UTC (Z or +00:00)' : utcLabel(offset) })
    if (zone && isValidTimeZone(zone) && offsetMs(instant, zone) !== offset) note = `The offset ${isoOffset(offset)} is not what ${zone} uses at that moment (${isoOffset(offsetMs(instant, zone))}).`
  } else if (zone && isValidTimeZone(zone)) {
    instant = zonedTimeToInstant(wall, zone).ms + time.fraction * 1000
    results.push({ label: 'Time zone', value: zone })
  } else {
    note = 'There is no offset, so this is a local time: the moment it refers to depends on the time zone. It is read here in your time zone.'
    instant = zonedTimeToInstant(wall, localTimeZone()).ms + time.fraction * 1000
  }
  if (zone) results.push({ label: 'Zone suffix', value: `[${zone}]` })
  if (Number.isFinite(instant)) {
    const local = localTimeZone()
    results.push({ label: 'Same moment in UTC', value: new Date(instant).toISOString(), copy: true })
    results.push({ label: `In your time zone (${local})`, value: `${formatWall(wallClock(instant, local), { seconds: true })} ${utcLabel(offsetMs(instant, local))}` })
    results.push({ label: 'Unix time (seconds)', value: formatSig(instant / 1000, 15).replace(/,/g, ''), copy: true })
  }
  if (parsed.separator === ' ') note = `${note ? `${note} ` : ''}A space between date and time is allowed by RFC 3339 but strict ISO 8601 uses "T".`
  return { results, note }
}
