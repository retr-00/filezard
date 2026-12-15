// Calendar arithmetic on plain dates: no time of day and no time zone, so daylight
// saving changes can never shift a result. A date is { year, month, day } (month 1–12);
// a day number counts days since 1970-01-01 (proleptic Gregorian calendar).

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const isLeapYear = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

export function daysInMonth(year, month) {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

/** Reads "YYYY-MM-DD" (what date inputs give). Returns null for anything else or an impossible date. */
export function parseDate(text) {
  const match = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(String(text ?? ''))
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  return { year, month, day }
}

/** Days since 1970-01-01 (integer arithmetic, valid for any year). */
export function dayNumber({ year, month, day }) {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yoe = y - era * 400
  const mp = (month + 9) % 12 // March = 0
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

/** Inverse of dayNumber. */
export function fromDayNumber(n) {
  const z = n + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1
  const month = mp < 10 ? mp + 3 : mp - 9
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day }
}

/** 0 = Sunday … 6 = Saturday. 1970-01-01 was a Thursday. */
export const weekday = n => (((n % 7) + 7 + 4) % 7)

export const addDays = (date, days) => fromDayNumber(dayNumber(date) + days)

/** Adds whole months; a day that does not exist in the target month becomes its last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date, months) {
  const index = date.year * 12 + (date.month - 1) + months
  const year = Math.floor(index / 12)
  const month = index - year * 12 + 1
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) }
}

export const addYears = (date, years) => addMonths(date, years * 12)

export const compareDates = (a, b) => dayNumber(a) - dayNumber(b)

/**
 * Whole years, months and days from a to b (a ≤ b): the largest number of months
 * that can be added to a without passing b, then the days left over.
 * 31 Jan → 1 Mar 2023 is 1 month 1 day (31 Jan + 1 month = 28 Feb).
 */
export function diffYMD(a, b) {
  let months = (b.year - a.year) * 12 + (b.month - a.month)
  let anchor = addMonths(a, months)
  if (dayNumber(anchor) > dayNumber(b)) {
    months--
    anchor = addMonths(a, months)
  }
  return { years: Math.floor(months / 12), months: months % 12, days: dayNumber(b) - dayNumber(anchor), totalMonths: months }
}

export const dayOfYear = date => dayNumber(date) - dayNumber({ year: date.year, month: 1, day: 1 }) + 1

/** ISO 8601 week: weeks start on Monday; week 1 contains the year's first Thursday. */
export function isoWeek(date) {
  const n = dayNumber(date)
  const isoDay = ((weekday(n) + 6) % 7) + 1 // Monday 1 … Sunday 7
  const thursday = n - isoDay + 4
  const { year } = fromDayNumber(thursday)
  const week = Math.floor((thursday - dayNumber({ year, month: 1, day: 1 })) / 7) + 1
  return { year, week, day: isoDay }
}

/** Day number of the Monday that starts ISO week `week` of `year`. */
export function isoWeekMonday(year, week) {
  const jan4 = dayNumber({ year, month: 1, day: 4 })
  return jan4 - ((weekday(jan4) + 6) % 7) + (week - 1) * 7
}

export const isoWeeksInYear = year => isoWeek({ year, month: 12, day: 28 }).week

/** Week number with weeks starting on Sunday and week 1 holding 1 January (US style, like Excel WEEKNUM). */
export function usWeekNumber(date) {
  const jan1 = dayNumber({ year: date.year, month: 1, day: 1 })
  return Math.floor((dayOfYear(date) - 1 + weekday(jan1)) / 7) + 1
}

const pad = (n, width = 2) => String(n).padStart(width, '0')

export const formatISODate = ({ year, month, day }) => `${pad(year, 4)}-${pad(month)}-${pad(day)}`

/** "Tuesday, 8 December 2026" */
export const formatLongDate = date => `${WEEKDAYS[weekday(dayNumber(date))]}, ${date.day} ${MONTHS[date.month - 1]} ${date.year}`

/** "8 Dec 2026" */
export const formatShortDate = date => `${date.day} ${MONTHS[date.month - 1].slice(0, 3)} ${date.year}`

/** Today's date on this device, as "YYYY-MM-DD". */
export function todayISO(now = new Date()) {
  return formatISODate({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() })
}

/** "2 years 3 months 4 days" (zero parts left out; "0 days" when equal). */
export function ymdWords({ years, months, days }) {
  const parts = []
  const add = (n, one, many) => { if (n) parts.push(`${n.toLocaleString('en-US')} ${n === 1 ? one : many}`) }
  add(years, 'year', 'years')
  add(months, 'month', 'months')
  add(days, 'day', 'days')
  return parts.length ? parts.join(' ') : '0 days'
}

// ── Working days ────────────────────────────────────────────────────────────

export const WEEKENDS = {
  'sat-sun': { label: 'Saturday and Sunday', days: [6, 0] },
  'fri-sat': { label: 'Friday and Saturday', days: [5, 6] },
  'thu-fri': { label: 'Thursday and Friday', days: [4, 5] },
  sun: { label: 'Sunday only', days: [0] },
  fri: { label: 'Friday only', days: [5] },
  sat: { label: 'Saturday only', days: [6] },
  none: { label: 'None (every day is a working day)', days: [] },
}

/**
 * Reads a holiday list: dates as YYYY-MM-DD separated by commas, semicolons, spaces
 * or new lines. Returns { days: Set of day numbers } or { error }.
 */
export function parseHolidays(text) {
  const days = new Set()
  const tokens = String(text ?? '').split(/[\s,;]+/).filter(Boolean)
  if (tokens.length > 5000) return { error: 'Enter at most 5,000 holidays.' }
  for (const token of tokens) {
    const date = parseDate(token)
    if (!date) return { error: `"${token.slice(0, 40)}" is not a date. Write holidays as YYYY-MM-DD, for example 2026-12-25.` }
    days.add(dayNumber(date))
  }
  return { days }
}

/** Working days from day number a to b, both included (like NETWORKDAYS). a ≤ b. */
export function countWorkdays(a, b, weekendDays = [6, 0], holidays = new Set()) {
  const weekend = new Set(weekendDays)
  const total = b - a + 1
  const fullWeeks = Math.floor(total / 7)
  let workdays = fullWeeks * (7 - weekend.size)
  for (let n = a + fullWeeks * 7; n <= b; n++) if (!weekend.has(weekday(n))) workdays++
  let holidaysOff = 0
  for (const h of holidays) if (h >= a && h <= b && !weekend.has(weekday(h))) holidaysOff++
  return { workdays: workdays - holidaysOff, holidaysOff, weekendDays: total - workdays, total }
}

/** The day `count` working days after day number `start` (before it when negative), like WORKDAY. */
export function addWorkdays(start, count, weekendDays = [6, 0], holidays = new Set()) {
  const weekend = new Set(weekendDays)
  if (weekend.size >= 7) throw new Error('Every day is a weekend day.')
  const step = count < 0 ? -1 : 1
  let remaining = Math.abs(count)
  let n = start
  let skippedWeekend = 0
  let skippedHolidays = 0
  while (remaining > 0) {
    n += step
    if (weekend.has(weekday(n))) skippedWeekend++
    else if (holidays.has(n)) skippedHolidays++
    else remaining--
  }
  return { day: n, skippedWeekend, skippedHolidays }
}
