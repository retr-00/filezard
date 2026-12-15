// Cron expression helper: our own parser for the standard five-field crontab
// format and a next-run calculator that works in any IANA time zone, plus
// cronstrue for the plain-English description (only for expressions we accept).
//
// Day matching follows Vixie cron and cronie: when both day-of-month and
// day-of-week are restricted, a day matches if EITHER does; when either field
// starts with *, both must match.
//
// Daylight saving, as Vixie cron 4 and cronie handle it: a job at a fixed time that
// falls in the hour skipped when clocks go forward runs when the clocks change; a
// fixed time in the hour repeated when clocks go back runs once. Jobs whose minute
// or hour field starts with * (cron's "wildcard" jobs) follow the clock: skipped
// times are skipped and repeated times run again.
import cronstrueModule from 'cronstrue'
import { formatCount } from '../text/spec-utils.js'
import { errorMessage } from './dev-web-common.js'

// cronstrue is CommonJS: depending on the bundler the default import is either its
// exports object or the class itself. Every object inherits toString, so check own properties.
function cronstrue() {
  const mod = cronstrueModule
  if (mod && Object.hasOwn(mod, 'toString')) return mod
  if (mod?.default && Object.hasOwn(mod.default, 'toString')) return mod.default
  throw new Error('The cron description library could not be loaded.')
}

export const FIELDS = [
  { key: 'minute', label: 'Minute', min: 0, max: 59 },
  { key: 'hour', label: 'Hour', min: 0, max: 23 },
  { key: 'dom', label: 'Day of month', min: 1, max: 31 },
  { key: 'month', label: 'Month', min: 1, max: 12, names: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] },
  { key: 'dow', label: 'Day of week', min: 0, max: 7, names: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
]

export const MACROS = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export class CronError extends Error {}

function readNumber(text, field) {
  const lower = text.toLowerCase()
  if (field.names) {
    const index = field.names.indexOf(lower)
    if (index !== -1) return index + (field.key === 'month' ? 1 : 0)
  }
  if (!/^\d+$/.test(text)) {
    if (/^[lw#]|[lw#]/i.test(text) && (field.key === 'dom' || field.key === 'dow')) {
      throw new CronError(`"${text}" uses L, W or #, which are Quartz extensions that standard cron does not support.`)
    }
    throw new CronError(`"${text}" is not a valid ${field.label.toLowerCase()}${field.names ? ` (use a number or a name like ${field.names[1].toUpperCase()})` : ''}.`)
  }
  const n = Number(text)
  if (n < field.min || n > field.max) throw new CronError(`${field.label} must be between ${field.min} and ${field.max}; "${text}" is out of range.`)
  return n
}

/** Parses one field into a sorted array of allowed values. */
export function parseField(text, field) {
  const values = new Set()
  for (const item of text.split(',')) {
    if (!item) throw new CronError(`The ${field.label.toLowerCase()} field has an empty item (check for a doubled or trailing comma).`)
    const [range, stepText, extra] = item.split('/')
    if (extra !== undefined) throw new CronError(`"${item}" has more than one "/".`)
    let step = 1
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText) || Number(stepText) === 0) throw new CronError(`The step in "${item}" must be a whole number of 1 or more.`)
      step = Number(stepText)
    }
    let from
    let to
    if (range === '*' || range === '?') {
      if (range === '?' && field.key !== 'dom' && field.key !== 'dow') throw new CronError('"?" is only allowed in the day-of-month and day-of-week fields.')
      from = field.min
      to = field.key === 'dow' ? 6 : field.max
    } else if (range.includes('-')) {
      const [a, b, more] = range.split('-')
      if (more !== undefined || !a || !b) throw new CronError(`"${range}" is not a valid range; write it as start-end, like 1-5.`)
      from = readNumber(a, field)
      to = readNumber(b, field)
      if (from > to) throw new CronError(`The range "${range}" runs backwards; cron ranges cannot wrap around (use two ranges, like 22-23,0-2).`)
    } else {
      from = readNumber(range, field)
      // "5/15" means from 5 to the end in steps of 15.
      to = stepText !== undefined ? (field.key === 'dow' ? 6 : field.max) : from
    }
    for (let v = from; v <= to; v += step) values.add(field.key === 'dow' && v === 7 ? 0 : v)
  }
  return [...values].sort((a, b) => a - b)
}

// Words a schedule field may contain: month and day names, and Quartz's L and W,
// also after a day name (FRIL: the last Friday of the month).
const FIELD_WORDS = new Set([...FIELDS[3].names, ...FIELDS[4].names, ...FIELDS[4].names.map(day => `${day}l`), 'l', 'w', 'lw'])

/**
 * True for a token that cannot be a schedule field in cron, Quartz or AWS: a path
 * (starts with / . or ~) or a word that is not a month or day name. It tells a
 * crontab line with a command from a schedule with six or seven fields.
 */
export function looksLikeCommand(token) {
  if (/^[/.~]/.test(token)) return true
  return (token.toLowerCase().match(/\p{L}+/gu) || []).some(word => !FIELD_WORDS.has(word))
}

/**
 * Parses a crontab schedule: five fields or a macro (@daily…). Returns
 * { minute, hour, dom, month, dow (arrays), domStar, dowStar, wild, normalized, macro, reboot }.
 * Throws CronError with a plain message.
 */
export function parseCron(expression) {
  const text = expression.trim().replace(/\s+/g, ' ')
  if (!text) throw new CronError('Enter a cron expression such as "30 9 * * 1-5".')
  const parts = text.split(' ')
  // A setting in front of the schedule: "TZ=UTC 0 9 * * *", or a MAILTO= line pasted with it.
  const setting = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(parts[0])
  if (setting) {
    if (/^(?:CRON_)?TZ$/i.test(setting[1])) throw new CronError(`Remove the ${setting[1]}= prefix: paste only the five schedule fields. The prefix is not read: run times are listed in your own time zone or in UTC (see "Show run times in").`)
    throw new CronError(`Remove the ${setting[1]}= setting: paste only the five schedule fields.`)
  }
  if (text.startsWith('@')) {
    const macro = parts[0].toLowerCase()
    if (macro !== '@reboot' && !MACROS[macro]) throw new CronError(`"${parts[0]}" is not a cron shortcut. Use @yearly, @monthly, @weekly, @daily, @hourly or @reboot.`)
    if (parts.length > 1) throw new CronError(`The text after "${parts[0]}" looks like a command. Paste only the schedule, without the command.`)
    if (macro === '@reboot') return { reboot: true, macro, normalized: '@reboot' }
    return { ...parseCron(MACROS[macro]), macro }
  }
  // A whole crontab line: the five fields, then the command (or a user name and the command).
  if (parts.length > 5 && parts.slice(5).some(looksLikeCommand)) {
    throw new CronError(`The text after "${parts.slice(0, 5).join(' ')}" looks like a command. Paste only the five schedule fields, without the command.`)
  }
  if (parts.length === 6 || parts.length === 7) {
    throw new CronError(`This has ${parts.length} fields. Formats with seconds or years (Quartz, Spring, AWS) are not supported here: use the five crontab fields minute, hour, day of month, month and day of week.`)
  }
  if (parts.length !== 5) throw new CronError(`A cron expression has five fields (minute hour day-of-month month day-of-week); this has ${parts.length}.`)
  const schedule = { normalized: parts.join(' '), macro: null, reboot: false }
  FIELDS.forEach((field, i) => { schedule[field.key] = parseField(parts[i], field) })
  schedule.domStar = /^[*?]/.test(parts[2])
  schedule.dowStar = /^[*?]/.test(parts[4])
  schedule.wild = parts[0].startsWith('*') || parts[1].startsWith('*')
  schedule.fields = parts
  return schedule
}

const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const weekday = (year, month, day) => new Date(Date.UTC(year, month - 1, day)).getUTCDay()

/** Whether a calendar day matches the day-of-month / day-of-week rules. */
export function dayMatches(schedule, year, month, day) {
  const domOk = schedule.dom.includes(day)
  const dowOk = schedule.dow.includes(weekday(year, month, day))
  return schedule.domStar || schedule.dowStar ? domOk && dowOk : domOk || dowOk
}

/**
 * True when the day fields can never match, such as 30 February. Only possible when the
 * day of month must match (a field starts with *); with both day fields set, any weekday will do.
 */
export function neverRuns(schedule) {
  if (schedule.reboot || !(schedule.domStar || schedule.dowStar)) return false
  const longest = { 1: 31, 2: 29, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31 }
  return schedule.month.every(m => schedule.dom[0] > longest[m])
}

const nextIn = (list, value) => list.find(v => v >= value)

/** The first wall-clock time (year, month, day, hour, minute) at or after `w` that matches. */
export function nextWallTime(schedule, w, maxYear) {
  let { year, month, day, hour, minute } = w
  for (let guard = 0; guard < 200000; guard++) {
    if (year > maxYear) return null
    if (!schedule.month.includes(month)) {
      const m = nextIn(schedule.month, month)
      if (m === undefined) { year++; month = schedule.month[0] } else month = m
      day = 1; hour = 0; minute = 0
      continue
    }
    if (day > daysInMonth(year, month)) {
      month++
      if (month > 12) { month = 1; year++ }
      day = 1; hour = 0; minute = 0
      continue
    }
    if (!dayMatches(schedule, year, month, day)) { day++; hour = 0; minute = 0; continue }
    const h = nextIn(schedule.hour, hour)
    if (h === undefined) { day++; hour = 0; minute = 0; continue }
    if (h !== hour) { hour = h; minute = 0 }
    const mi = nextIn(schedule.minute, minute)
    if (mi === undefined) {
      hour++
      minute = 0
      if (hour > 23) { day++; hour = 0 }
      continue
    }
    return { year, month, day, hour, minute: mi }
  }
  return null
}

// ── Time zones ──────────────────────────────────────────────────────────

const formatters = new Map()
function zoneFormatter(timeZone) {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    formatters.set(timeZone, f)
  }
  return f
}

/** Checks an IANA time zone name ("Europe/Paris", "UTC"). */
export function isTimeZone(timeZone) {
  try { zoneFormatter(timeZone); return true } catch { return false }
}

/** The time zone of this device, or UTC. */
export function deviceTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

/** Wall-clock fields of an instant in a time zone. */
export function wallClock(ms, timeZone) {
  const out = {}
  for (const part of zoneFormatter(timeZone).formatToParts(ms)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value)
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour % 24, minute: out.minute, second: out.second }
}

const wallUtc = w => Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second || 0)

/** Offset from UTC in minutes at an instant (+60 for UTC+01:00). */
export function offsetMinutes(ms, timeZone) {
  return Math.round((wallUtc(wallClock(ms, timeZone)) - Math.floor(ms / 1000) * 1000) / 60000)
}

const sameWall = (a, b) => a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute
const compareWall = (a, b) => wallUtc({ ...a, second: 0 }) - wallUtc({ ...b, second: 0 })

/**
 * The instants at which a time zone's clocks show a wall-clock time:
 * one normally, none in a spring-forward gap, two in a fall-back overlap.
 */
export function instantsFor(w, timeZone) {
  const u = wallUtc({ ...w, second: 0 })
  // Fast path: the same offset a few hours either side means no clock change nearby.
  const offset = offsetMinutes(u, timeZone)
  const t = u - offset * 60000
  if (offsetMinutes(t - 3 * 3600000, timeZone) === offset && offsetMinutes(t + 3 * 3600000, timeZone) === offset && sameWall(wallClock(t, timeZone), w)) return [t]
  const found = new Set()
  for (const probe of [u - 86400000, u - 3 * 3600000, u, u + 3 * 3600000, u + 86400000]) {
    const candidate = u - offsetMinutes(probe, timeZone) * 60000
    if (sameWall(wallClock(candidate, timeZone), w)) found.add(candidate)
  }
  return [...found].sort((a, b) => a - b)
}

/** The first instant at which the clocks show `w` or later (the moment clocks change, inside a gap). */
export function firstInstantAtOrAfter(w, timeZone) {
  const u = wallUtc({ ...w, second: 0 })
  let lo = u - 15 * 3600000
  let hi = u + 15 * 3600000
  // Invariant: wall(lo) < w <= wall(hi). Minute precision is enough.
  while (hi - lo > 60000) {
    const mid = Math.floor((lo + hi) / 120000) * 60000
    if (compareWall(wallClock(mid, timeZone), w) < 0) lo = mid
    else hi = mid
  }
  return hi
}

/**
 * The next `count` runs strictly after `from` (ms) in `timeZone`. `count` is rounded down to a whole number, at least 1.
 * Returns { runs: [{ at, wall, kind }], events: [{ kind, wall, at }], exhausted }.
 * kind: 'normal' | 'gap' (fixed job moved to when the clocks change) | 'repeat' (second pass of a repeated hour).
 */
export function nextRuns(schedule, { from, count = 10, timeZone = 'UTC', years = 100 } = {}) {
  if (schedule.reboot) return { runs: [], events: [], exhausted: true }
  // A typed "2.5" reaches us as 2.5: the number field is clamped, not rounded.
  count = Number.isFinite(Number(count)) ? Math.max(1, Math.floor(Number(count))) : 10
  const start = wallClock(from - 3 * 3600000, timeZone) // look back to catch a repeated hour that began earlier
  const maxYear = wallClock(from, timeZone).year + years
  let w = { year: start.year, month: start.month, day: start.day, hour: start.hour, minute: start.minute }
  const candidates = []
  const events = []
  const seen = new Set()
  for (let guard = 0; guard < 100000; guard++) {
    const match = nextWallTime(schedule, w, maxYear)
    if (!match) break
    // Later wall times cannot happen before (their reading as UTC) − (the offset now + 3 h):
    // once that is after the last run we need, no earlier run can still turn up.
    if (candidates.length >= count) {
      candidates.sort((a, b) => a.at - b.at)
      const last = candidates[count - 1].at
      if (wallUtc({ ...match, second: 0 }) - (offsetMinutes(last, timeZone) + 180) * 60000 > last) break
    }
    const instants = instantsFor(match, timeZone)
    let list
    if (instants.length === 0) {
      const at = firstInstantAtOrAfter(match, timeZone)
      events.push({ kind: schedule.wild ? 'skipped' : 'moved', wall: match, at })
      list = schedule.wild ? [] : [{ at, wall: match, kind: 'gap' }]
    } else if (instants.length > 1) {
      // A job that runs in both passes is reported while its second run is still to come.
      events.push({ kind: schedule.wild ? 'twice' : 'once', wall: match, at: schedule.wild ? instants[instants.length - 1] : instants[0] })
      list = schedule.wild ? instants.map((at, k) => ({ at, wall: match, kind: k ? 'repeat' : 'normal' })) : [{ at: instants[0], wall: match, kind: 'normal' }]
    } else list = [{ at: instants[0], wall: match, kind: 'normal' }]
    for (const run of list) {
      if (run.at > from && !seen.has(run.at)) {
        seen.add(run.at)
        candidates.push(run)
      }
    }
    // Advance one minute of wall-clock time.
    const next = new Date(Date.UTC(match.year, match.month - 1, match.day, match.hour, match.minute + 1))
    w = { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: next.getUTCHours(), minute: next.getUTCMinutes() }
  }
  candidates.sort((a, b) => a.at - b.at)
  const runs = candidates.slice(0, count)
  const last = runs[runs.length - 1]?.at ?? Infinity
  return { runs, events: events.filter(e => e.at > from && e.at <= last + 3600000), exhausted: runs.length < count }
}

// ── Text ────────────────────────────────────────────────────────────────

const pad2 = n => String(n).padStart(2, '0')

export function formatOffset(minutes) {
  const sign = minutes < 0 ? '−' : '+'
  const abs = Math.abs(minutes)
  return `UTC${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`
}

export function formatClock(hour, minute, clock = '24') {
  if (clock === '24') return `${pad2(hour)}:${pad2(minute)}`
  const h = hour % 12 === 0 ? 12 : hour % 12
  return `${h}:${pad2(minute)} ${hour < 12 ? 'AM' : 'PM'}`
}

export function formatWallDate(w) {
  return `${w.year}-${pad2(w.month)}-${pad2(w.day)}`
}

/** "in 45 min", "in 3 h 5 min", "in 12 days". */
export function relativeTime(ms) {
  const minutes = Math.round(ms / 60000)
  if (minutes < 1) return 'in less than a minute'
  if (minutes < 60) return `in ${minutes} min`
  if (minutes < 48 * 60) {
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    return `in ${h} h${m ? ` ${m} min` : ''}`
  }
  const days = Math.round(minutes / 1440)
  if (days < 730) return `in ${formatCount(days)} days`
  return `in ${formatCount(Math.round(days / 365.25))} years`
}

/** Plain description of one field value. */
export function describeField(text, field) {
  if (text === '*' || text === '?') return { minute: 'every minute', hour: 'every hour', dom: 'every day', month: 'every month', dow: 'any day of the week' }[field.key]
  const values = parseField(text, field)
  const name = v => (field.key === 'month' ? MONTH_NAMES[v - 1] : field.key === 'dow' ? DAY_NAMES[v] : String(v))
  const prefix = { minute: 'minute ', hour: 'hour ', dom: 'day ' }[field.key] || ''
  if (values.length > 8) return `${values.length} values: ${prefix}${values.slice(0, 6).map(name).join(', ')}, …`
  return prefix + values.map(name).join(', ')
}

/** cronstrue's description of a schedule we accepted. */
export function describeCron(schedule, { clock = '24' } = {}) {
  if (schedule.reboot) return 'Once, each time the system starts (@reboot).'
  let text
  try {
    text = cronstrue().toString(schedule.normalized, { use24HourTimeFormat: clock === '24', throwExceptionOnParseError: true, verbose: false })
  } catch (e) {
    return `(No description: ${errorMessage(e)})`
  }
  return /[.!?]$/.test(text) ? text : `${text}.`
}

// Fields whose steps cronstrue words as "every N minutes / hours / months".
const STEP_PERIODS = { minute: { size: 60, unit: 'minute', per: 'hour' }, hour: { size: 24, unit: 'hour', per: 'day' }, month: { size: 12, unit: 'month', per: 'year' } }

/**
 * Lines for steps that do not divide their range evenly. A step starts again with every
 * hour, day or year, so "*\/45" in the minute field is minute 0 and 45 (15 minutes apart
 * across the hour) and "*\/90" is minute 0 only, whatever "every 45 minutes" suggests.
 */
export function stepNotes(schedule) {
  const lines = []
  if (schedule.reboot) return lines
  FIELDS.forEach((field, i) => {
    const period = STEP_PERIODS[field.key]
    if (!period) return
    for (const item of schedule.fields[i].split(',')) {
      // Open-ended steps only (a star or a start value before the slash): a range with a step ("10-50/20") is described with its limits.
      const m = /^([^-/]+)\/(\d+)$/.exec(item)
      if (!m) continue
      const step = Number(m[2])
      if (step === 1) continue // "7/1" is every minute from 7, and is described that way
      const values = parseField(item, field)
      const even = values.every((v, k) => (k + 1 < values.length ? values[k + 1] - v : values[0] + period.size - v) === step)
      if (even) continue
      const name = v => (field.key === 'month' ? MONTH_NAMES[v - 1] : String(v))
      const list = values.length > 8 ? `${values.slice(0, 6).map(name).join(', ')}, …` : values.map(name).join(', ')
      const line = `Steps start again every ${period.per}: ${item} in the ${field.key} field means ${field.key === 'month' ? '' : `${field.key} `}${list}, not every ${m[2].replace(/^0+(?=\d)/, '')} ${period.unit}s.`
      if (!lines.includes(line)) lines.push(line)
    }
  })
  return lines
}

/**
 * The line that says how the two day fields combine, or '' when only one of them limits the days.
 * Both set: either may match. One starting with * (such as *\/2): both must match.
 */
export function dayRuleNote(schedule) {
  if (schedule.reboot) return ''
  if (!schedule.domStar && !schedule.dowStar) return 'Both day fields are set, so it runs on days that match either of them.'
  if (schedule.dom.length === 31 || schedule.dow.length === 7) return ''
  const starred = [schedule.domStar && 'day-of-month', schedule.dowStar && 'day-of-week'].filter(Boolean)
  const star = [schedule.fields[2], schedule.fields[4]].some(text => text.startsWith('?')) ? '* or ?' : '*'
  return `The ${starred.join(' and ')} field${starred.length > 1 ? 's start' : ' starts'} with ${star}, so it runs only on days that match both day fields.`
}

const SAMPLE = '30 9 * * 1-5'

function tzChoices() {
  const local = deviceTimeZone()
  return [
    { value: 'local', label: `Your time zone (${local})` },
    { value: 'UTC', label: 'UTC' },
  ]
}

/**
 * "2026-03-08T01:30" (a datetime-local value) read as wall-clock time in a zone: the first
 * time the clocks show it (a repeated hour starts at its first pass), or the moment the
 * clocks change when they skip it.
 */
export function startFrom(value, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || '')
  if (!m) return null
  const w = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]), hour: Number(m[4]), minute: Number(m[5]) }
  const instants = instantsFor(w, timeZone)
  return instants.length ? instants[0] : firstInstantAtOrAfter(w, timeZone)
}

export const cronHelper = {
  input: { label: 'Cron expression', placeholder: '*/15 * * * *', rows: 2, sample: SAMPLE },
  options: [
    { key: 'zone', label: 'Show run times in', type: 'select', default: 'local', choices: tzChoices() },
    { key: 'clock', label: 'Clock', type: 'select', default: '24', choices: [{ value: '24', label: '24-hour (14:30)' }, { value: '12', label: '12-hour (2:30 PM)' }] },
    { key: 'count', label: 'Number of runs to list', type: 'number', default: 10, min: 1, max: 100, step: 1 },
    { key: 'from', label: 'Start from (blank = now)', type: 'datetime', default: '', help: 'Useful to check a date such as a daylight-saving change.' },
  ],
  output: { label: 'Explanation', filename: 'cron.txt', rows: 12 },
  monospace: true,
  run(input, options, now = Date.now()) {
    let schedule
    try {
      schedule = parseCron(input)
    } catch (e) {
      return { error: e instanceof CronError ? e.message : `This expression could not be read: ${errorMessage(e)}` }
    }
    const timeZone = options.zone === 'local' || !options.zone ? deviceTimeZone() : options.zone
    if (!isTimeZone(timeZone)) return { error: `Unknown time zone "${timeZone}".` }
    const description = describeCron(schedule, { clock: options.clock })
    if (schedule.reboot) return { output: `${description}\n\nThere are no clock times to list: it runs at start-up.` }
    const lines = [description, '']
    FIELDS.forEach((field, i) => lines.push(`${field.label.padEnd(13)} ${schedule.fields[i].padEnd(10)} ${describeField(schedule.fields[i], field)}`))
    for (const line of [dayRuleNote(schedule), ...stepNotes(schedule)]) if (line) lines.push('', line)
    if (neverRuns(schedule)) return { output: lines.join('\n'), error: 'This schedule never runs: no month has that day.' }
    // A chosen start is included (a run at exactly that minute is listed); "now" is not.
    const start = startFrom(options.from, timeZone)
    const from = start ?? now
    const { runs, events, exhausted } = nextRuns(schedule, { from: start === null ? now : start - 1, count: options.count, timeZone })
    if (!runs.length) return { output: lines.join('\n'), error: 'This schedule does not run in the next 100 years.' }
    lines.push('', `Next ${runs.length === 1 ? 'run' : `${runs.length} runs`} (${timeZone}):`)
    const rows = runs.map((run, i) => {
      const wall = wallClock(run.at, timeZone)
      const day = DAY_NAMES[weekday(wall.year, wall.month, wall.day)]
      const time = formatClock(wall.hour, wall.minute, options.clock)
      const offset = formatOffset(offsetMinutes(run.at, timeZone))
      const mark = run.kind === 'gap' ? ' *' : run.kind === 'repeat' ? ' †' : ''
      lines.push(`${day.slice(0, 3)} ${formatWallDate(wall)} ${time}  ${offset}${mark}`)
      return [String(i + 1), formatWallDate(wall), time + mark, day, offset, run.at === start ? 'at the start' : relativeTime(run.at - from)]
    })
    // One list for each kind of change, in the order the kinds first happen.
    const notes = new Map()
    for (const e of events) {
      const at = `${formatClock(e.wall.hour, e.wall.minute, options.clock)} on ${formatWallDate(e.wall)}`
      const text = {
        moved: `* ${at} does not exist (the clocks go forward), so this fixed-time run is shown when they change, as cronie runs it.`,
        skipped: `${at} does not exist (the clocks go forward); because the minute or hour field starts with *, it is skipped, as in cronie.`,
        once: `${at} happens twice (the clocks go back); a fixed-time job runs only the first time, as in cronie.`,
        twice: `† ${at} happens twice (the clocks go back); because the minute or hour field starts with *, the job runs both times, as in cronie.`,
      }[e.kind]
      if (!notes.has(e.kind)) notes.set(e.kind, [])
      if (!notes.get(e.kind).includes(text)) notes.get(e.kind).push(text)
    }
    // A job that runs every minute can have sixty of one kind: show the first few of each kind
    // and count the rest, so that every * and † in the list keeps its explanation.
    const shown = []
    for (const list of notes.values()) {
      const more = list.length - 4
      shown.push(...list.slice(0, 4))
      if (more > 0) shown.push(`${formatCount(more)} more time${more === 1 ? ' is' : 's are'} affected by a clock change in the same way.`)
    }
    if (events.length) shown.push('Other schedulers can treat daylight-saving changes differently.')
    if (exhausted) shown.push(`Only ${formatCount(runs.length)} run${runs.length === 1 ? '' : 's'} in the next 100 years.`)
    return {
      output: lines.join('\n'),
      table: { columns: ['#', 'Date', 'Time', 'Day', 'UTC offset', 'From the start'], rows },
      note: shown.join(' '),
    }
  },
}
