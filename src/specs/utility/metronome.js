// Metronome maths: tempo, tap tempo and a drift-free click schedule.
// Click n plays at anchor + n × interval on the audio clock, computed directly
// rather than by adding the interval again and again, so rounding never builds up.
// When the tempo changes, the anchor moves so the next click keeps its time.

export const MIN_BPM = 20
export const MAX_BPM = 300

export const clampBpm = bpm => Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(Number(bpm) || 120)))

export const SUBDIVISIONS = [
  { value: 1, label: 'Beats only' },
  { value: 2, label: 'Eighth notes (2 per beat)' },
  { value: 3, label: 'Triplets (3 per beat)' },
  { value: 4, label: 'Sixteenth notes (4 per beat)' },
]

/** Seconds between clicks. */
export function clickInterval(bpm, subdivision = 1) {
  return 60 / clampBpm(bpm) / Math.max(1, Math.round(subdivision) || 1)
}

// Common Italian tempo markings, by beats per minute. Books disagree on the
// edges; these are the usual middle ground.
const MARKINGS = [
  [25, 'Larghissimo'], [45, 'Grave'], [60, 'Largo'], [66, 'Larghetto'], [76, 'Adagio'],
  [108, 'Andante'], [120, 'Moderato'], [156, 'Allegro'], [176, 'Vivace'], [200, 'Presto'],
]

export function tempoMarking(bpm) {
  const b = clampBpm(bpm)
  for (const [below, name] of MARKINGS) if (b < below) return name
  return 'Prestissimo'
}

/** A schedule: { anchor, index, interval }. Click `index` is the next one to play. */
export function createSchedule(startTime, interval) {
  return { anchor: startTime, index: 0, interval }
}

export const nextClickTime = schedule => schedule.anchor + schedule.index * schedule.interval

/**
 * Every click due before `horizon` (audio-clock seconds): returns { clicks: [{ index, time }], schedule }
 * with the schedule moved past them.
 */
export function dueClicks(schedule, horizon) {
  const clicks = []
  let index = schedule.index
  for (let time = schedule.anchor + index * schedule.interval; time < horizon; time = schedule.anchor + index * schedule.interval) {
    clicks.push({ index, time })
    index++
  }
  return { clicks, schedule: { ...schedule, index } }
}

/** New tempo: the next click keeps its time and later clicks follow the new interval. */
export function retime(schedule, interval) {
  const next = nextClickTime(schedule)
  return { anchor: next - schedule.index * interval, index: schedule.index, interval }
}

/** Where a click falls: beat in the bar (0-based), part of the beat, and whether it is accented. */
export function clickPosition(index, subdivision, beatsPerBar) {
  const sub = index % subdivision
  const beat = Math.floor(index / subdivision) % beatsPerBar
  return { beat, sub, downbeat: beat === 0 && sub === 0, onBeat: sub === 0 }
}

/**
 * Tap tempo from tap times in milliseconds. Taps more than `maxGap` apart start a
 * new count; the tempo is the average of the last `keep` intervals.
 * Returns { taps, bpm } where bpm is null until there are two taps.
 */
export function tapTempo(taps, { maxGap = 2000, keep = 8 } = {}) {
  let start = 0
  for (let i = 1; i < taps.length; i++) if (taps[i] - taps[i - 1] > maxGap) start = i
  const recent = taps.slice(start).slice(-(keep + 1))
  if (recent.length < 2) return { taps: recent, bpm: null }
  const average = (recent[recent.length - 1] - recent[0]) / (recent.length - 1)
  return { taps: recent, bpm: clampBpm(60000 / average) }
}
