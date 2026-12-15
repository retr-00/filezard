// Time helpers for the video tools: reading times people type ("1:23.5", "90s",
// "1h 2m"), showing them back, and choosing the moments to take frames from.
// DOM-free so it runs in Node tests.

const UNIT_TIME = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?|s)?)?(?!s))?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?|s)?)?)?\s*(?:(\d+(?:\.\d+)?)\s*ms)?$/i

/**
 * Reads a time in seconds from text. Accepts plain seconds ("83.5"), clock times
 * ("1:23.5", "01:02:03.25") and units ("90s", "1m 30s", "1h2m", "500ms"). A comma
 * may be used as the decimal mark. Returns null for empty or malformed text.
 */
export function parseTime(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null
  const text = String(value ?? '').trim().replace(/,/g, '.')
  if (!text) return null
  if (/^\d*\.?\d+$/.test(text)) return Number(text)
  if (text.includes(':')) {
    const parts = text.split(':')
    if (parts.length > 3 || parts.some(p => p === '')) return null
    const last = parts[parts.length - 1]
    if (!/^\d+(?:\.\d+)?$/.test(last) || parts.slice(0, -1).some(p => !/^\d+$/.test(p))) return null
    const nums = parts.map(Number)
    const seconds = nums[nums.length - 1]
    if (seconds >= 60) return null
    if (nums.length === 3 && nums[1] >= 60) return null
    return nums.length === 3 ? nums[0] * 3600 + nums[1] * 60 + seconds : nums[0] * 60 + seconds
  }
  const m = UNIT_TIME.exec(text)
  if (!m || !(m[1] || m[2] || m[3] || m[4])) return null
  const [h, min, s, ms] = [m[1], m[2], m[3], m[4]].map(v => (v ? Number(v) : 0))
  return h * 3600 + min * 60 + s + ms / 1000
}

const pad = (n, width = 2) => String(n).padStart(width, '0')

/**
 * "1:23.500" or "1:02:03.250": minutes and seconds, with hours only when needed.
 * The value is rounded first, so 59.9996 shows as "1:00.000", never "0:60.000".
 */
export function formatTime(seconds, decimals = 3) {
  const scale = 10 ** decimals
  const total = Math.round(Math.max(0, Number(seconds) || 0) * scale)
  const whole = Math.floor(total / scale)
  const fraction = total % scale
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  const sec = decimals > 0 ? `${pad(s)}.${pad(fraction, decimals)}` : pad(s)
  return h > 0 ? `${h}:${pad(m)}:${sec}` : `${m}:${sec}`
}

/** "45.2 s", "2 min 5 s", "1 h 2 min": a length for people to read. */
export function formatDuration(seconds) {
  const s = Math.max(0, Number(seconds) || 0)
  if (s < 10) return `${Math.round(s * 100) / 100} s`
  if (s < 60) return `${Math.round(s * 10) / 10} s`
  const total = Math.round(s)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const rest = total % 60
  if (h > 0) return m ? `${h} h ${m} min` : `${h} h`
  return rest ? `${m} min ${rest} s` : `${m} min`
}

/** "00-01-23-500" for file names: sorts in time order and is safe on every system. */
export function fileTimestamp(seconds) {
  const totalMs = Math.round(Math.max(0, Number(seconds) || 0) * 1000)
  const h = Math.floor(totalMs / 3600000)
  const m = Math.floor((totalMs % 3600000) / 60000)
  const s = Math.floor((totalMs % 60000) / 1000)
  return `${pad(h)}-${pad(m)}-${pad(s)}-${pad(totalMs % 1000, 3)}`
}

/**
 * `count` moments spread evenly over [start, end): the middle of each of `count` equal
 * slices, so the very first and last frames (often black) are avoided.
 */
export function evenlySpacedTimes(start, end, count) {
  const n = Math.floor(count)
  if (!(n > 0) || !(end > start)) return []
  const span = end - start
  return Array.from({ length: n }, (_, i) => start + span * (i + 0.5) / n)
}

/**
 * start, start + interval, … while before `end`, at most `max` of them.
 * Computed by multiplication so long runs do not drift. Returns { times, truncated }.
 */
export function intervalTimes(start, end, interval, max = Infinity) {
  const times = []
  if (!(interval > 0) || !(end > start)) return { times, truncated: false }
  for (let i = 0; ; i++) {
    const t = start + i * interval
    if (t >= end - 1e-9) return { times, truncated: false }
    if (times.length >= max) return { times, truncated: true }
    times.push(t)
  }
}

/**
 * A list of times typed by a person, separated by commas, semicolons or new lines
 * (so decimals in a list need a dot: "1:02.5, 1:30").
 * Returns { times (sorted, without repeats), bad (the parts that could not be read) }.
 */
export function parseTimeList(text) {
  const bad = []
  const found = new Set()
  for (const part of String(text ?? '').split(/[,;\n]+/)) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const t = parseTime(trimmed)
    if (t === null) bad.push(trimmed)
    else found.add(Math.round(t * 1000) / 1000)
  }
  return { times: [...found].sort((a, b) => a - b), bad }
}

/**
 * Checks a start/end pair typed for a clip of `duration` seconds. `end` may be null
 * (meaning "to the end"). Returns { start, end } or { error } in plain words.
 */
export function checkRange(start, end, duration) {
  const s = start ?? 0
  const e = end ?? duration
  if (!(duration > 0)) return { error: 'The length of this video could not be read.' }
  if (s < 0 || s >= duration) return { error: `The start must be before the end of the video (${formatTime(duration)}).` }
  if (e <= s) return { error: 'The end must be after the start.' }
  return { start: s, end: Math.min(e, duration) }
}
