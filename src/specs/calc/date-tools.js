// Date calculators: date difference, adding and subtracting, working days,
// week numbers and age. All work on calendar dates (see ./dates.js), so time
// zones and daylight saving changes do not affect them.
import { formatNumber } from './format.js'
import {
  parseDate, dayNumber, fromDayNumber, weekday, addDays, addMonths, addYears, diffYMD, dayOfYear, isoWeek,
  isoWeekMonday, isoWeeksInYear, usWeekNumber, isLeapYear, formatISODate, formatLongDate, todayISO,
  ymdWords, WEEKDAYS, WEEKENDS, parseHolidays, countWorkdays, addWorkdays,
} from './dates.js'

const TODAY = todayISO()
const THIS_YEAR = Number(TODAY.slice(0, 4))
const days = n => `${formatNumber(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`
const isBlank = value => value === '' || value === undefined || value === null
const intOr = (value, fallback) => (isBlank(value) ? fallback : value)
const inRange = date => date.year >= 1 && date.year <= 9999

function readDate(value, label) {
  const date = parseDate(value)
  return date ? { date } : { error: `Enter a valid ${label} (YYYY-MM-DD).` }
}

// ── Date difference ──────────────────────────────────────────────────────────

export const dateDifference = {
  inputs: [
    { key: 'start', label: 'Start date', type: 'date', default: TODAY },
    { key: 'end', label: 'End date', type: 'date', default: formatISODate(addDays(parseDate(TODAY), 100)) },
    { key: 'includeEnd', label: 'Count the end date too (+1 day)', type: 'toggle', default: false, wide: true },
  ],
  required: ['start', 'end'],
  compute(v) {
    const a = readDate(v.start, 'start date')
    if (a.error) return a
    const b = readDate(v.end, 'end date')
    if (b.error) return b
    const swapped = dayNumber(b.date) < dayNumber(a.date)
    const first = swapped ? b.date : a.date
    const last = swapped ? a.date : b.date
    const lastCounted = v.includeEnd ? addDays(last, 1) : last
    const total = dayNumber(lastCounted) - dayNumber(first)
    const ymd = diffYMD(first, lastCounted)
    const counted = total > 0 ? countWorkdays(dayNumber(first), dayNumber(lastCounted) - 1) : { workdays: 0, weekendDays: 0 }
    return {
      results: [
        { label: 'Days', value: formatNumber(total), primary: true, hint: swapped ? 'The end date is before the start date' : undefined },
        { label: 'Years, months and days', value: ymdWords(ymd), primary: true },
        { label: 'Weeks and days', value: `${formatNumber(Math.floor(total / 7))} weeks ${days(total % 7)}` },
        { label: 'Complete months', value: `${formatNumber(ymd.totalMonths)} (and ${days(ymd.days)})` },
        { label: 'Weekdays (Mon–Fri)', value: formatNumber(counted.workdays) },
        { label: 'Weekend days', value: formatNumber(counted.weekendDays) },
      ],
    }
  },
  notes: 'Counts calendar days from the start date up to the end date. Turn on "Count the end date too" to include both days, for example when counting days of a trip.',
}

// ── Add or subtract ──────────────────────────────────────────────────────────

export const addSubtractDays = {
  inputs: [
    { key: 'start', label: 'Start date', type: 'date', default: TODAY },
    { key: 'operation', label: 'Operation', type: 'select', default: 'add', choices: [{ value: 'add', label: 'Add' }, { value: 'subtract', label: 'Subtract' }] },
    { key: 'years', label: 'Years', type: 'number', default: 0, min: 0, optional: true },
    { key: 'months', label: 'Months', type: 'number', default: 0, min: 0, optional: true },
    { key: 'weeks', label: 'Weeks', type: 'number', default: 0, min: 0, optional: true },
    { key: 'days', label: 'Days', type: 'number', default: 30, min: 0, optional: true },
  ],
  required: ['start'],
  compute(v) {
    const a = readDate(v.start, 'start date')
    if (a.error) return a
    const amounts = ['years', 'months', 'weeks', 'days'].map(key => intOr(v[key], 0))
    if (amounts.some(n => !Number.isInteger(n))) return { error: 'Use whole numbers of years, months, weeks and days.' }
    if (amounts.some(n => Math.abs(n) > 3650000)) return { error: 'That is too far from the start date.' }
    const [years, months, weeks, dayCount] = amounts
    const sign = v.operation === 'subtract' ? -1 : 1
    const totalMonths = sign * (years * 12 + months)
    const yearIndex = a.date.year + totalMonths / 12
    if (yearIndex < 1 || yearIndex > 10000) return { error: 'The result is outside the years 1 to 9999.' }
    const afterMonths = addMonths(a.date, totalMonths)
    const result = addDays(afterMonths, sign * (weeks * 7 + dayCount))
    if (!inRange(result)) return { error: 'The result is outside the years 1 to 9999.' }
    const net = dayNumber(result) - dayNumber(a.date)
    const week = isoWeek(result)
    const clamped = totalMonths !== 0 && afterMonths.day !== a.date.day
    return {
      results: [
        { label: 'Date', value: formatLongDate(result), primary: true },
        { label: 'As YYYY-MM-DD', value: formatISODate(result), copy: true },
        { label: 'Days from the start date', value: `${net > 0 ? '+' : ''}${formatNumber(net)}` },
        { label: 'Day of the year', value: formatNumber(dayOfYear(result)) },
        { label: 'ISO week', value: `Week ${week.week} of ${week.year}` },
      ],
      note: clamped ? `${a.date.day} ${['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][afterMonths.month]} does not exist, so the last day of that month was used.` : undefined,
    }
  },
  notes: 'Years and months are added first, keeping the day of the month (31 January + 1 month = 28 or 29 February), then weeks and days.',
}

// ── Working days ─────────────────────────────────────────────────────────────

export const workingDays = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'count', choices: [{ value: 'count', label: 'Working days between two dates' }, { value: 'add', label: 'The date after a number of working days' }], wide: true },
    { key: 'start', label: 'Start date', type: 'date', default: TODAY },
    { key: 'end', label: 'End date', type: 'date', default: formatISODate(addDays(parseDate(TODAY), 30)), show: v => v.mode !== 'add' },
    { key: 'days', label: 'Working days to add', type: 'number', default: 10, help: 'Use a negative number to count back', show: v => v.mode === 'add' },
    { key: 'weekend', label: 'Weekend', type: 'select', default: 'sat-sun', choices: Object.entries(WEEKENDS).map(([value, w]) => ({ value, label: w.label })) },
    { key: 'holidays', label: 'Holidays to skip (optional)', type: 'textarea', default: '', rows: 2, placeholder: '2026-12-25, 2027-01-01', help: 'Dates as YYYY-MM-DD, separated by commas or new lines' },
  ],
  required: ['start', 'end', 'days'],
  compute(v) {
    const a = readDate(v.start, 'start date')
    if (a.error) return a
    const weekend = WEEKENDS[v.weekend] || WEEKENDS['sat-sun']
    const holidays = parseHolidays(v.holidays)
    if (holidays.error) return { error: holidays.error }
    const start = dayNumber(a.date)

    if (v.mode === 'add') {
      const count = v.days
      if (!Number.isInteger(count)) return { error: 'Enter a whole number of working days.' }
      if (Math.abs(count) > 100000) return { error: 'Enter at most 100,000 working days.' }
      const { day, skippedWeekend, skippedHolidays } = addWorkdays(start, count, weekend.days, holidays.days)
      const result = fromDayNumber(day)
      if (!inRange(result)) return { error: 'The result is outside the years 1 to 9999.' }
      return {
        results: [
          { label: 'Date', value: formatLongDate(result), primary: true },
          { label: 'As YYYY-MM-DD', value: formatISODate(result), copy: true },
          { label: 'Calendar days', value: formatNumber(day - start) },
          { label: 'Weekend days skipped', value: formatNumber(skippedWeekend) },
          { label: 'Holidays skipped', value: formatNumber(skippedHolidays) },
        ],
      }
    }

    const b = readDate(v.end, 'end date')
    if (b.error) return b
    const end = dayNumber(b.date)
    const swapped = end < start
    const counted = countWorkdays(Math.min(start, end), Math.max(start, end), weekend.days, holidays.days)
    return {
      results: [
        { label: 'Working days', value: formatNumber(counted.workdays), primary: true, hint: swapped ? 'The end date is before the start date' : 'Start and end dates included' },
        { label: 'Calendar days', value: formatNumber(counted.total) },
        { label: 'Weekend days', value: formatNumber(counted.weekendDays) },
        { label: 'Holidays on working days', value: formatNumber(counted.holidaysOff) },
      ],
    }
  },
  notes: 'Counting includes both the start and the end date, like NETWORKDAYS in spreadsheets. Adding starts counting on the day after the start date, like WORKDAY. Public holidays are not built in: add the ones that apply to you.',
}

// ── Week numbers ─────────────────────────────────────────────────────────────

export const weekNumber = {
  inputs: [
    { key: 'mode', label: 'Find', type: 'select', default: 'date', choices: [{ value: 'date', label: 'The week number of a date' }, { value: 'week', label: 'The dates of a week number' }], wide: true },
    { key: 'date', label: 'Date', type: 'date', default: TODAY, show: v => v.mode !== 'week' },
    { key: 'year', label: 'Year', type: 'number', default: THIS_YEAR, min: 1, max: 9999, show: v => v.mode === 'week' },
    { key: 'week', label: 'ISO week number', type: 'number', default: 1, min: 1, max: 53, show: v => v.mode === 'week' },
  ],
  required: ['date', 'year', 'week'],
  compute(v) {
    if (v.mode === 'week') {
      const { year, week } = v
      if (!Number.isInteger(year) || year < 2 || year > 9998) return { error: 'Enter a year from 2 to 9998.' }
      const weeks = isoWeeksInYear(year)
      if (!Number.isInteger(week) || week < 1 || week > weeks) return { error: `${year} has ${weeks} ISO weeks; enter a week from 1 to ${weeks}.` }
      const monday = fromDayNumber(isoWeekMonday(year, week))
      const sunday = fromDayNumber(isoWeekMonday(year, week) + 6)
      return {
        results: [
          { label: 'Starts', value: formatLongDate(monday), primary: true },
          { label: 'Ends', value: formatLongDate(sunday), primary: true },
          { label: 'ISO week', value: `${year}-W${String(week).padStart(2, '0')}`, copy: true },
          { label: `Weeks in ${year}`, value: String(weeks) },
        ],
      }
    }
    const a = readDate(v.date, 'date')
    if (a.error) return a
    const iso = isoWeek(a.date)
    const n = dayNumber(a.date)
    const monday = fromDayNumber(n - iso.day + 1)
    const sunday = fromDayNumber(n - iso.day + 7)
    const yearDays = isLeapYear(a.date.year) ? 366 : 365
    return {
      results: [
        { label: 'ISO week', value: `Week ${iso.week}`, primary: true, hint: iso.year !== a.date.year ? `This day belongs to week ${iso.week} of ${iso.year}` : undefined },
        { label: 'ISO week date', value: `${iso.year}-W${String(iso.week).padStart(2, '0')}-${iso.day}`, copy: true },
        { label: 'Week runs', value: `${formatLongDate(monday)} – ${formatLongDate(sunday)}` },
        { label: 'Day', value: WEEKDAYS[weekday(n)] },
        { label: 'US week number (weeks start on Sunday)', value: String(usWeekNumber(a.date)) },
        { label: 'Day of the year', value: `${dayOfYear(a.date)} of ${yearDays}` },
        { label: `Weeks in ISO year ${iso.year}`, value: String(isoWeeksInYear(iso.year)) },
      ],
    }
  },
  notes: 'ISO 8601 weeks start on Monday, and week 1 is the week with the year’s first Thursday, so 1–3 January can fall in the last week of the year before. The US count starts weeks on Sunday with 1 January in week 1.',
}

// ── Age ──────────────────────────────────────────────────────────────────────

export const ageCalculator = {
  inputs: [
    { key: 'birth', label: 'Date of birth', type: 'date', default: '1990-05-15' },
    { key: 'asOf', label: 'Age on', type: 'date', default: TODAY },
  ],
  required: ['birth', 'asOf'],
  compute(v) {
    const b = readDate(v.birth, 'date of birth')
    if (b.error) return b
    const a = readDate(v.asOf, '"age on" date')
    if (a.error) return a
    const birth = b.date
    const on = a.date
    if (dayNumber(on) < dayNumber(birth)) return { error: 'The date of birth is after the "age on" date.' }
    const age = diffYMD(birth, on)
    const totalDays = dayNumber(on) - dayNumber(birth)
    const birthdayToday = age.months === 0 && age.days === 0 && age.years > 0
    const next = addYears(birth, age.years + 1)
    const untilNext = dayNumber(next) - dayNumber(on)
    const leapling = birth.month === 2 && birth.day === 29
    const rest = age.months || age.days ? `and ${ymdWords({ years: 0, months: age.months, days: age.days })}` : undefined
    return {
      results: [
        { label: 'Age', value: `${formatNumber(age.years)} ${age.years === 1 ? 'year' : 'years'}`, primary: true, hint: birthdayToday ? 'Happy birthday!' : rest },
        { label: 'Exact age', value: ymdWords(age) },
        { label: 'In months', value: `${formatNumber(age.totalMonths)} months ${days(age.days)}` },
        { label: 'In weeks', value: `${formatNumber(Math.floor(totalDays / 7))} weeks ${days(totalDays % 7)}` },
        { label: 'In days', value: formatNumber(totalDays) },
        { label: 'Next birthday', value: `${formatLongDate(next)} (in ${days(untilNext)})` },
        { label: 'Born on a', value: WEEKDAYS[weekday(dayNumber(birth))] },
      ],
      note: leapling && !isLeapYear(next.year) ? 'Born on 29 February: in years without one, the birthday is counted on 28 February.' : undefined,
    }
  },
  notes: 'Age counts completed years, then months, then days. Someone born on 29 February turns a year older on 28 February in common years (some countries use 1 March instead).',
}
