// Sound generators for the media-audio tools: telephone keypad (DTMF) tones,
// binaural beats and background noise. DOM-free. Randomness here is sound, not
// security, so Math.random is fine; tests pass a seeded source.
import { dbToGain } from './media-audio-common.js'

// ── DTMF ────────────────────────────────────────────────────────────────

/** The two frequencies (Hz) of each key, as in ITU-T Q.23: a row tone and a column tone. */
export const DTMF_ROWS = [697, 770, 852, 941]
export const DTMF_COLUMNS = [1209, 1336, 1477, 1633]
const KEYPAD = ['123A', '456B', '789C', '*0#D']
export const DTMF_KEYS = {}
KEYPAD.forEach((row, r) => [...row].forEach((key, c) => { DTMF_KEYS[key] = [DTMF_ROWS[r], DTMF_COLUMNS[c]] }))

/**
 * Reads a dialling string: 0–9, *, # and A–D are keys, a comma is a pause, and
 * spaces, dashes, dots, slashes, brackets and + are skipped (phone number formatting).
 * Returns { keys: ['5', ',', '#', …], invalid: [characters that are none of these] }.
 */
export function parseDialString(text) {
  const keys = []
  const invalid = new Set()
  for (const ch of String(text ?? '').toUpperCase()) {
    if (DTMF_KEYS[ch]) keys.push(ch)
    else if (ch === ',') keys.push(',')
    else if (!/[\s\-./()+]/.test(ch)) invalid.add(ch)
  }
  return { keys, invalid: [...invalid] }
}

/**
 * When each tone plays. Every key gets `toneMs` of sound followed by `gapMs` of
 * silence (none after the last); a comma adds `pauseMs` of silence.
 * Returns { tones: [{ key, low, high, start, duration }], duration } in seconds.
 */
export function dtmfPlan(keys, { toneMs = 100, gapMs = 100, pauseMs = 1000 } = {}) {
  const tones = []
  let t = 0
  const lastTone = keys.reduce((last, key, i) => (key === ',' ? last : i), -1)
  keys.forEach((key, i) => {
    if (key === ',') { t += pauseMs / 1000; return }
    const [low, high] = DTMF_KEYS[key]
    tones.push({ key, low, high, start: t, duration: toneMs / 1000 })
    t += toneMs / 1000
    if (i !== lastTone) t += gapMs / 1000
  })
  return { tones, duration: t }
}

/**
 * Renders a plan as mono samples. Each tone is the sum of its two sines at equal
 * level, `levelDb` at the peak, with short raised-cosine ramps so it does not click.
 */
export function renderDtmf(plan, sampleRate, { levelDb = -6, rampMs = 3 } = {}) {
  const out = new Float32Array(Math.max(1, Math.round(plan.duration * sampleRate)))
  const amp = dbToGain(levelDb) / 2
  for (const tone of plan.tones) {
    const start = Math.round(tone.start * sampleRate)
    const length = Math.min(out.length - start, Math.round(tone.duration * sampleRate))
    const ramp = Math.max(1, Math.min(Math.floor(length / 2), Math.round((rampMs / 1000) * sampleRate)))
    const wl = (2 * Math.PI * tone.low) / sampleRate
    const wh = (2 * Math.PI * tone.high) / sampleRate
    for (let i = 0; i < length; i++) {
      let env = 1
      if (i < ramp) env = 0.5 - 0.5 * Math.cos((Math.PI * i) / ramp)
      else if (i >= length - ramp) env = 0.5 - 0.5 * Math.cos((Math.PI * (length - 1 - i)) / ramp)
      out[start + i] = amp * env * (Math.sin(wl * i) + Math.sin(wh * i))
    }
  }
  return out
}

// ── Noise ───────────────────────────────────────────────────────────────

export const NOISE_CHOICES = [
  { value: 'none', label: 'None' },
  { value: 'pink', label: 'Pink noise (soft, like rain)' },
  { value: 'brown', label: 'Brown noise (deep, like surf)' },
  { value: 'white', label: 'White noise (bright hiss)' },
]

const PINK_ROWS = 16
const PINK_SCALE = 1 / Math.sqrt((PINK_ROWS + 1) / 3)
const BROWN_A = 1 / 1.02
const BROWN_B = 0.02 / 1.02
const BROWN_SCALE = 1 / Math.sqrt((BROWN_B * BROWN_B) / 3 / (1 - BROWN_A * BROWN_A))

/**
 * A noise source with an RMS level of about 1: call it for one sample at a time.
 * Pink noise uses the Voss–McCartney method (16 random rows, row k redrawn every
 * 2^k samples, plus white noise); brown noise is leaky-integrated white noise.
 */
export function createNoise(type, random = Math.random) {
  const white = () => random() * 2 - 1
  if (type === 'white') return () => white() * Math.sqrt(3) // uniform noise has an RMS of 1/√3
  if (type === 'brown') {
    let level = 0
    return () => {
      level = BROWN_A * level + BROWN_B * white()
      return level * BROWN_SCALE
    }
  }
  const rows = new Float64Array(PINK_ROWS)
  let sum = 0
  for (let k = 0; k < PINK_ROWS; k++) { rows[k] = white(); sum += rows[k] }
  let counter = 0
  return () => {
    counter = (counter + 1) >>> 0
    const k = counter ? Math.min(PINK_ROWS - 1, 31 - Math.clz32(counter & -counter)) : PINK_ROWS - 1
    sum -= rows[k]
    rows[k] = white()
    sum += rows[k]
    return (sum + white()) * PINK_SCALE
  }
}

// ── Binaural beats ──────────────────────────────────────────────────────

/** Left and right frequencies for a base tone and a beat: the beat is their difference. */
export function binauralFrequencies(carrier, beat) {
  return { left: carrier - beat / 2, right: carrier + beat / 2 }
}

/**
 * A reader (see media-audio-wav.js) that makes binaural beats piece by piece, so a long
 * session never has to be held in memory as samples. It must be read in order.
 */
export function binauralReader({
  sampleRate = 44100, seconds = 300, carrier = 200, beat = 10, levelDb = -12,
  noise = 'none', noiseDb = -24, fade = 10, random = Math.random,
} = {}) {
  const length = Math.max(1, Math.round(seconds * sampleRate))
  const { left, right } = binauralFrequencies(carrier, beat)
  const amp = dbToGain(levelDb)
  const noiseAmp = noise && noise !== 'none' ? dbToGain(noiseDb) : 0
  const noiseLeft = noiseAmp ? createNoise(noise, random) : null
  const noiseRight = noiseAmp ? createNoise(noise, random) : null
  const fadeLength = Math.min(Math.floor(length / 2), Math.round(fade * sampleRate))
  const wl = (2 * Math.PI * left) / sampleRate
  const wr = (2 * Math.PI * right) / sampleRate
  let next = 0
  return {
    sampleRate,
    numberOfChannels: 2,
    length,
    read(start, count) {
      if (start !== next) throw new Error('binauralReader must be read from start to end, in order')
      const n = Math.max(0, Math.min(count, length - start))
      const outLeft = new Float32Array(n)
      const outRight = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        const t = start + i
        let env = 1
        if (t < fadeLength) env = 0.5 - 0.5 * Math.cos((Math.PI * t) / fadeLength)
        const fromEnd = length - 1 - t
        if (fromEnd < fadeLength) env *= 0.5 - 0.5 * Math.cos((Math.PI * fromEnd) / fadeLength)
        let l = amp * Math.sin(wl * t)
        let r = amp * Math.sin(wr * t)
        if (noiseAmp) { l += noiseAmp * noiseLeft(); r += noiseAmp * noiseRight() }
        outLeft[i] = env * l
        outRight[i] = env * r
      }
      next = start + n
      return [outLeft, outRight]
    },
  }
}
