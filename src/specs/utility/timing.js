// Time maths for the countdown timer, stopwatch, Pomodoro timer and date countdown.
// DOM-free and clock-free: every function takes "now" as an argument, so the
// components can use Date.now() or performance.now() and tests can use fixed numbers.
// Displays are derived from timestamps on every frame, so a throttled background
// tab or a late timer callback never makes the time drift.

const pad = n => String(n).padStart(2, '0')

/** Whole seconds a countdown shows: rounded up, so 00:00 appears only when time is up. */
export function countdownSeconds(remainingMs) {
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0
}

/** "05:00", "1:02:03" — hours appear only when needed (or always with forceHours). */
export function formatCountdown(remainingMs, { forceHours = false } = {}) {
  const total = countdownSeconds(remainingMs)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 || forceHours ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

/** Stopwatch time cut down (never rounded up) to hundredths: "00:01.23", "1:00:00.00". */
export function formatStopwatch(elapsedMs) {
  const cs = Math.floor(Math.max(0, elapsedMs) / 10)
  const h = Math.floor(cs / 360000)
  const m = Math.floor(cs / 6000) % 60
  const s = Math.floor(cs / 100) % 60
  const c = cs % 100
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}.${pad(c)}` : `${pad(m)}:${pad(s)}.${pad(c)}`
}

// ── Countdown timer ───────────────────────────────────────────────────────

export const MAX_TIMER_MS = 100 * 3600 * 1000

/** Hours, minutes and seconds fields to milliseconds, or { error }. */
export function durationFromParts({ hours = 0, minutes = 0, seconds = 0 } = {}) {
  const parts = [hours, minutes, seconds].map(v => (v === '' || v === undefined || v === null ? 0 : Number(v)))
  if (parts.some(v => !Number.isFinite(v) || v < 0)) return { error: 'Use positive numbers for hours, minutes and seconds.' }
  const ms = Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000)
  if (ms <= 0) return { error: 'Set a time longer than zero.' }
  if (ms > MAX_TIMER_MS) return { error: 'Timers can run for up to 100 hours.' }
  return { ms }
}

/** Milliseconds back to whole { hours, minutes, seconds } fields. */
export function partsFromDuration(ms) {
  const total = Math.round(ms / 1000)
  return { hours: Math.floor(total / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60 }
}

/**
 * Timer state: { status: 'idle' | 'running' | 'paused' | 'done', durationMs, remainingMs, endsAt }.
 * endsAt is set only while running; remaining time is always endsAt − now.
 */
export function createTimer(durationMs) {
  return { status: 'idle', durationMs, remainingMs: durationMs, endsAt: null }
}

export function startTimer(timer, now) {
  if (timer.status === 'running') return timer
  const remaining = timer.status === 'paused' ? timer.remainingMs : timer.durationMs
  return { ...timer, status: 'running', remainingMs: remaining, endsAt: now + remaining }
}

export function pauseTimer(timer, now) {
  if (timer.status !== 'running') return timer
  return { ...timer, status: 'paused', remainingMs: Math.max(0, timer.endsAt - now), endsAt: null }
}

export function resetTimer(timer, durationMs = timer.durationMs) {
  return createTimer(durationMs)
}

export function remainingAt(timer, now) {
  return timer.status === 'running' ? Math.max(0, timer.endsAt - now) : timer.remainingMs
}

/** Marks a running timer done once its end time has passed. */
export function tickTimer(timer, now) {
  if (timer.status !== 'running' || now < timer.endsAt) return timer
  return { ...timer, status: 'done', remainingMs: 0, endsAt: null }
}

/** Adds time (e.g. +1 minute). A finished timer restarts with the added time. */
export function addTime(timer, ms, now) {
  if (timer.status === 'running') return { ...timer, durationMs: timer.durationMs + ms, endsAt: timer.endsAt + ms }
  if (timer.status === 'done') return { ...timer, status: 'running', durationMs: ms, remainingMs: ms, endsAt: now + ms }
  return { ...timer, durationMs: timer.durationMs + ms, remainingMs: timer.remainingMs + ms }
}

/** Fraction of the timer used, 0 to 1. */
export function progressOf(timer, now) {
  if (!timer.durationMs) return 0
  return Math.min(1, Math.max(0, 1 - remainingAt(timer, now) / timer.durationMs))
}

// ── Stopwatch ─────────────────────────────────────────────────────────────

/** Stopwatch state: { running, startedAt, accumulatedMs, laps: cumulative times in ms }. */
export function createStopwatch() {
  return { running: false, startedAt: null, accumulatedMs: 0, laps: [] }
}

export function elapsedAt(watch, now) {
  return watch.accumulatedMs + (watch.running ? now - watch.startedAt : 0)
}

export function startStopwatch(watch, now) {
  return watch.running ? watch : { ...watch, running: true, startedAt: now }
}

export function stopStopwatch(watch, now) {
  return watch.running ? { ...watch, running: false, startedAt: null, accumulatedMs: elapsedAt(watch, now) } : watch
}

export function addLap(watch, now) {
  return { ...watch, laps: [...watch.laps, elapsedAt(watch, now)] }
}

/**
 * Lap table rows from cumulative lap times: { lap, splitMs, totalMs, fastest, slowest }.
 * Fastest and slowest are marked once there are at least two laps (ties mark every match).
 */
export function lapRows(laps) {
  const rows = laps.map((total, i) => ({ lap: i + 1, splitMs: total - (i ? laps[i - 1] : 0), totalMs: total }))
  if (rows.length < 2) return rows.map(r => ({ ...r, fastest: false, slowest: false }))
  const min = Math.min(...rows.map(r => r.splitMs))
  const max = Math.max(...rows.map(r => r.splitMs))
  return rows.map(r => ({ ...r, fastest: min !== max && r.splitMs === min, slowest: min !== max && r.splitMs === max }))
}

/** Laps as CSV with a header row. */
export function lapsCsv(laps) {
  return ['Lap,Lap time,Total time', ...lapRows(laps).map(r => `${r.lap},${formatStopwatch(r.splitMs)},${formatStopwatch(r.totalMs)}`)].join('\n')
}

// ── Pomodoro ──────────────────────────────────────────────────────────────

export const POMODORO_DEFAULTS = { focus: 25, short: 5, long: 15, longEvery: 4 }

export const PHASE_LABELS = { focus: 'Focus', short: 'Short break', long: 'Long break' }

/** Checks Pomodoro settings (minutes) and returns clean whole numbers or { error }. */
export function pomodoroSettings(input = {}) {
  const value = (key, min, max) => {
    const n = Math.round(Number(input[key]))
    return Number.isFinite(n) && n >= min && n <= max ? n : null
  }
  const focus = value('focus', 1, 180)
  const short = value('short', 1, 60)
  const long = value('long', 1, 120)
  const longEvery = value('longEvery', 1, 12)
  if (focus === null) return { error: 'Focus sessions can be 1 to 180 minutes.' }
  if (short === null) return { error: 'Short breaks can be 1 to 60 minutes.' }
  if (long === null) return { error: 'Long breaks can be 1 to 120 minutes.' }
  if (longEvery === null) return { error: 'A long break can come after every 1 to 12 focus sessions.' }
  return { focus, short, long, longEvery }
}

export function phaseMs(phase, settings) {
  return settings[phase] * 60 * 1000
}

/**
 * What comes after a phase. After a focus session the count of finished sessions
 * goes up, and every `longEvery`-th one earns a long break.
 */
export function nextPhase(phase, completedFocus, settings) {
  if (phase === 'focus') {
    const done = completedFocus + 1
    return { phase: done % settings.longEvery === 0 ? 'long' : 'short', completedFocus: done }
  }
  return { phase: 'focus', completedFocus }
}

/** "Session 2 of 4" during focus; which session a break follows otherwise. */
export function sessionLabel(phase, completedFocus, settings) {
  if (phase === 'focus') return `Session ${(completedFocus % settings.longEvery) + 1} of ${settings.longEvery}`
  if (phase === 'long') return `Long break after ${settings.longEvery} session${settings.longEvery === 1 ? '' : 's'}`
  return `Break after session ${((completedFocus - 1) % settings.longEvery) + 1} of ${settings.longEvery}`
}

// ── Countdown to a date ───────────────────────────────────────────────────

/** "2026-12-25T18:30" (a datetime-local value) to its parts, or null. */
export function parseLocalDateTime(value) {
  const m = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (!m) return null
  const [year, month, day, hour, minute, second] = m.slice(1).map(v => (v === undefined ? 0 : Number(v)))
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null
  return { year, month, day, hour, minute, second }
}

/**
 * The local Date for parseLocalDateTime parts. Years 0 to 99 stay as typed: new Date(y, …)
 * would read them as 1900 to 1999 (date inputs pass through such years while one is typed).
 */
export function localDateFrom({ year, month, day, hour = 0, minute = 0, second = 0 }) {
  const date = new Date(year, month - 1, day, hour, minute, second)
  if (year < 100) date.setFullYear(year)
  return date
}

/** A Date's local time as a datetime-local value ("2026-01-05T07:03"). */
export function toLocalInputValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** The next midnight (local time) on a given month and day after `now`. */
export function nextAnnual(month, day, now) {
  let year = now.getFullYear()
  let date = new Date(year, month - 1, day)
  if (date <= now) date = new Date(++year, month - 1, day)
  return date
}

/**
 * Time between now and a target: { past, totalMs, days, hours, minutes, seconds }.
 * Before the target the seconds round up (it reaches 0 exactly on time); after it, they round down.
 */
export function timeUntil(targetMs, nowMs) {
  const diff = targetMs - nowMs
  const past = diff <= 0
  const totalSeconds = past ? Math.floor(Math.abs(diff) / 1000) : Math.ceil(diff / 1000)
  return {
    past,
    totalMs: Math.abs(diff),
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  }
}

/** The same span in other units: "3 weeks and 2 days", total hours and total minutes. */
export function spanTotals(totalMs) {
  const days = Math.floor(totalMs / 86400000)
  const weeks = Math.floor(days / 7)
  const rest = days % 7
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`
  const weeksText = weeks ? `${plural(weeks, 'week')}${rest ? ` and ${plural(rest, 'day')}` : ''}` : plural(rest, 'day')
  return { weeksText, hours: Math.floor(totalMs / 3600000), minutes: Math.floor(totalMs / 60000) }
}
