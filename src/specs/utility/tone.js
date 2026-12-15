// Tone generator maths: notes and frequencies (equal temperament), and the
// logarithmic frequency slider. DOM-free; the Web Audio part lives in the component.

export const MIN_FREQ = 20
export const MAX_FREQ = 20000
export const SLIDER_STEPS = 1000

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** Frequency of a MIDI note number (A4 = 69 = 440 Hz by default). */
export function noteToFrequency(midi, a4 = 440) {
  return a4 * 2 ** ((midi - 69) / 12)
}

/** Nearest note to a frequency: { name, octave, label, midi, cents } (cents from −50 to +50). */
export function frequencyToNote(freq, a4 = 440) {
  if (!(freq > 0)) return null
  const exact = 69 + 12 * Math.log2(freq / a4)
  const midi = Math.round(exact)
  const cents = Math.round((exact - midi) * 100)
  const name = NOTE_NAMES[((midi % 12) + 12) % 12]
  const octave = Math.floor(midi / 12) - 1
  return { name, octave, label: `${name}${octave}`, midi, cents: cents === 0 ? 0 : cents }
}

/** "A4", "C#5" or "Bb3" to a MIDI note number, or null. */
export function parseNote(text) {
  const m = String(text ?? '').trim().match(/^([A-Ga-g])([#b]?)(-?\d)$/)
  if (!m) return null
  const base = NOTE_NAMES.indexOf(m[1].toUpperCase())
  const shift = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0
  return (Number(m[3]) + 1) * 12 + base + shift
}

export const clampFrequency = f => Math.min(MAX_FREQ, Math.max(MIN_FREQ, Number(f) || MIN_FREQ))

/** Slider position (0 to 1000) to frequency on a log scale, so every octave gets the same width. */
export function sliderToFrequency(position) {
  const t = Math.min(SLIDER_STEPS, Math.max(0, Number(position) || 0)) / SLIDER_STEPS
  return MIN_FREQ * (MAX_FREQ / MIN_FREQ) ** t
}

export function frequencyToSlider(freq) {
  return (Math.log(clampFrequency(freq) / MIN_FREQ) / Math.log(MAX_FREQ / MIN_FREQ)) * SLIDER_STEPS
}

/** Frequencies shown with sensible precision: "440 Hz", "261.63 Hz", "12,000 Hz". */
export function formatFrequency(freq) {
  const digits = freq >= 1000 ? 0 : 2
  return `${Number(freq.toFixed(digits)).toLocaleString('en-US', { maximumFractionDigits: digits })} Hz`
}

/** Text like "A4, 20 cents sharp" for a frequency. */
export function describeNote(freq) {
  const note = frequencyToNote(freq)
  if (!note) return ''
  if (note.cents === 0) return `${note.label} (in tune)`
  return `${note.label}, ${Math.abs(note.cents)} cent${Math.abs(note.cents) === 1 ? '' : 's'} ${note.cents > 0 ? 'sharp' : 'flat'}`
}

export const WAVEFORMS = [
  { value: 'sine', label: 'Sine (pure tone)' },
  { value: 'triangle', label: 'Triangle (soft)' },
  { value: 'square', label: 'Square (buzzy)' },
  { value: 'sawtooth', label: 'Sawtooth (bright)' },
]

// Square and sawtooth waves carry strong harmonics and sound much louder than a
// sine at the same peak level, so they get less gain.
const WAVE_LOUDNESS = { sine: 1, triangle: 0.9, square: 0.45, sawtooth: 0.55 }

/**
 * Gain for a volume slider (0–100). Squared, because loudness is not linear,
 * and capped at `max` so full volume is never full scale.
 */
export function volumeToGain(percent, { max = 0.5, waveform = 'sine' } = {}) {
  const v = Math.min(100, Math.max(0, Number(percent) || 0)) / 100
  return v * v * max * (WAVE_LOUDNESS[waveform] ?? 1)
}

export const TONE_PRESETS = [
  { label: 'A4 (440 Hz)', freq: 440 },
  { label: 'Middle C', freq: noteToFrequency(60) },
  { label: '1 kHz test tone', freq: 1000 },
  { label: '100 Hz bass', freq: 100 },
  { label: '50 Hz hum', freq: 50 },
  { label: '10 kHz', freq: 10000 },
]

/**
 * A sweep from one frequency to another: exponential, as Web Audio ramps it,
 * so each octave takes the same time. frequencyAt(t) gives the frequency t seconds in.
 */
export function sweep(from, to, seconds) {
  const a = clampFrequency(from)
  const b = clampFrequency(to)
  const d = Math.max(0.1, Number(seconds) || 0.1)
  return { from: a, to: b, seconds: d, frequencyAt: t => a * (b / a) ** (Math.min(d, Math.max(0, t)) / d) }
}
