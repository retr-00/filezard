// Noise generator maths: white, pink and brown noise samples for a looping
// Web Audio buffer. DOM-free; the component copies the samples into an AudioBuffer.
// Randomness here is sound, not security, so Math.random is fine; tests pass a seeded source.

export const NOISE_TYPES = [
  { value: 'white', label: 'White', help: 'Equal energy at every frequency: a bright hiss, like a detuned radio.' },
  { value: 'pink', label: 'Pink', help: 'Softer highs: steady rain or wind. Often used for focus and sleep.' },
  { value: 'brown', label: 'Brown', help: 'Deep and rumbly: a waterfall or distant surf.' },
]

/** Uniform white noise in [−1, 1). */
export function whiteNoise(length, random = Math.random) {
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) out[i] = random() * 2 - 1
  return out
}

/**
 * Pink noise (power falls 3 dB per octave) by the Voss–McCartney method:
 * 16 random rows, row k redrawn every 2^k samples, summed with a little white noise.
 */
export function pinkNoise(length, random = Math.random) {
  const ROWS = 16
  const rows = new Float64Array(ROWS)
  let sum = 0
  for (let k = 0; k < ROWS; k++) {
    rows[k] = random() * 2 - 1
    sum += rows[k]
  }
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    // The row to redraw is the number of trailing zero bits of the sample counter.
    const n = i + 1
    const k = Math.min(ROWS - 1, 31 - Math.clz32(n & -n))
    sum -= rows[k]
    rows[k] = random() * 2 - 1
    sum += rows[k]
    out[i] = sum + (random() * 2 - 1)
  }
  return out
}

/** Brown (red) noise: white noise run through a slightly leaky integrator, so it wanders but stays centred. */
export function brownNoise(length, random = Math.random) {
  const out = new Float32Array(length)
  let level = 0
  for (let i = 0; i < length; i++) {
    level = level * 0.998 + (random() * 2 - 1) * 0.05
    out[i] = level
  }
  return out
}

export function rms(samples) {
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / (samples.length || 1))
}

/**
 * Removes any offset from zero, then scales to a target loudness (RMS) so the
 * three colours sound about equally loud, limiting peaks to ±peak.
 */
export function normalize(samples, { target = 0.18, peak = 0.98 } = {}) {
  let mean = 0
  for (let i = 0; i < samples.length; i++) mean += samples[i]
  mean /= samples.length || 1
  let max = 0
  for (let i = 0; i < samples.length; i++) {
    samples[i] -= mean
    max = Math.max(max, Math.abs(samples[i]))
  }
  const level = rms(samples)
  if (!level) return samples
  const gain = Math.min(target / level, peak / max)
  for (let i = 0; i < samples.length; i++) samples[i] *= gain
  return samples
}

/**
 * Makes `length` samples that loop without a click: the extra `fade` samples at
 * the end are blended into the start with an equal-power crossfade, so the last
 * sample flows straight into the first one.
 */
export function makeLoop(samples, length, fade) {
  if (samples.length < length + fade) throw new RangeError('The loop needs length + fade samples.')
  const out = samples.slice(0, length)
  for (let i = 0; i < fade; i++) {
    const t = (i / fade) * (Math.PI / 2)
    out[i] = samples[i] * Math.sin(t) + samples[length + i] * Math.cos(t)
  }
  return out
}

const GENERATORS = { white: whiteNoise, pink: pinkNoise, brown: brownNoise }

/** A loudness-matched, seamlessly looping noise buffer of `seconds` at `sampleRate`. */
export function makeNoise(type, seconds, sampleRate, random = Math.random) {
  const length = Math.round(seconds * sampleRate)
  const fade = Math.round(sampleRate * 0.5)
  const generate = GENERATORS[type] || whiteNoise
  return normalize(makeLoop(generate(length + fade, random), length, fade))
}

export const SLEEP_TIMERS = [
  { value: 0, label: 'Off' },
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 45, label: '45 minutes' },
  { value: 60, label: '1 hour' },
  { value: 90, label: '1 hour 30 minutes' },
  { value: 120, label: '2 hours' },
  { value: 480, label: '8 hours' },
]
