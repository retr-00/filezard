// Sample-rate conversion and speed change (pitch changes with speed, like a tape
// played faster). Band-limited interpolation with a Kaiser-windowed sinc filter,
// precomputed for every phase of a rational ratio p/q, so each output sample is
// one short dot product. Every phase is normalised to a gain of exactly 1, so a
// constant input stays constant. Long jobs yield to the page (see createPacer). DOM-free.
import { createPacer } from './media-audio-common.js'

const ZERO_CROSSINGS = 32 // filter half-length, in zero crossings of the sinc
const ROLLOFF = 0.92 // cutoff as a share of the lower Nyquist frequency
const BETA = 8 // Kaiser window shape: about 80 dB of alias rejection
const MAX_PHASES = 8192

function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return a
}

/** Best fraction p/q for x with q ≤ maxDen (continued fractions). */
export function rationalApprox(x, maxDen = 4096) {
  let h0 = 0
  let h1 = 1
  let k0 = 1
  let k1 = 0
  let v = x
  for (let iter = 0; iter < 64; iter++) {
    const a = Math.floor(v)
    const h2 = a * h1 + h0
    const k2 = a * k1 + k0
    if (k2 > maxDen) break
    h0 = h1; h1 = h2; k0 = k1; k1 = k2
    const frac = v - a
    if (frac < 1e-12) break
    v = 1 / frac
  }
  return [h1, k1]
}

/** The ratio output/input as p/q: exact for whole-number sample rates, approximated otherwise. */
export function ratioOf(toRate, fromRate) {
  if (Number.isInteger(toRate) && Number.isInteger(fromRate) && toRate > 0 && fromRate > 0) {
    const g = gcd(toRate, fromRate)
    const p = toRate / g
    const q = fromRate / g
    if (p <= MAX_PHASES) return [p, q]
  }
  return rationalApprox(toRate / fromRate, MAX_PHASES)
}

/** Modified Bessel function of the first kind, order 0 (for the Kaiser window). */
function besselI0(x) {
  let sum = 1
  let term = 1
  const half = x / 2
  for (let k = 1; k < 50; k++) {
    term *= (half / k) * (half / k)
    sum += term
    if (term < sum * 1e-12) break
  }
  return sum
}

/** Precomputes the filter for output/input = p/q. */
export function planResample(p, q, { zeroCrossings = ZERO_CROSSINGS, rolloff = ROLLOFF, beta = BETA } = {}) {
  const fc = rolloff * Math.min(1, p / q) // cutoff relative to the input Nyquist frequency
  const half = zeroCrossings / fc // filter half-length in input samples
  const H = Math.ceil(half)
  const taps = 2 * H
  const table = new Float32Array(p * taps)
  const norm = besselI0(beta)
  for (let phase = 0; phase < p; phase++) {
    const frac = phase / p
    let sum = 0
    const row = phase * taps
    for (let j = 0; j < taps; j++) {
      const x = frac + H - 1 - j // distance from the output instant, in input samples
      let w = 0
      if (Math.abs(x) < half) {
        const u = x * fc
        const sinc = u === 0 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u)
        const r = x / half
        w = sinc * (besselI0(beta * Math.sqrt(1 - r * r)) / norm)
      }
      table[row + j] = w
      sum += w
    }
    for (let j = 0; j < taps; j++) table[row + j] /= sum
  }
  return { p, q, H, taps, table }
}

async function resampleOne(input, plan, outLength, pacer, report) {
  const { p, q, H, taps, table } = plan
  const n = input.length
  const out = new Float32Array(outLength)
  for (let o = 0; o < outLength; o++) {
    const acc = o * q
    const i0 = Math.floor(acc / p)
    const row = (acc - i0 * p) * taps
    const k0 = i0 - H + 1
    let s = 0
    if (k0 >= 0 && k0 + taps <= n) {
      for (let j = 0; j < taps; j++) s += table[row + j] * input[k0 + j]
    } else {
      for (let j = 0; j < taps; j++) {
        const k = k0 + j
        if (k >= 0 && k < n) s += table[row + j] * input[k]
      }
    }
    out[o] = s
    if ((o & 8191) === 8191) {
      report(o / outLength)
      await pacer.tick()
    }
  }
  return out
}

/**
 * Resamples channels by output/input = p/q (new arrays).
 * Options: { signal, progress(fraction) }.
 */
export async function resampleByRatio(channels, p, q, { signal, progress } = {}) {
  const pacer = createPacer(signal)
  const plan = planResample(p, q)
  const n = channels.length ? channels[0].length : 0
  const outLength = Math.round((n * p) / q)
  const out = []
  for (let c = 0; c < channels.length; c++) {
    out.push(await resampleOne(channels[c], plan, outLength, pacer, f => progress?.((c + f) / channels.length)))
  }
  progress?.(1)
  return out
}

/** Converts channels from one sample rate to another (returns the same arrays if the rates match). */
export async function resampleChannels(channels, fromRate, toRate, options = {}) {
  if (fromRate === toRate) return channels
  const [p, q] = ratioOf(toRate, fromRate)
  return resampleByRatio(channels, p, q, options)
}

/**
 * Plays the audio `speed` times faster (2 = twice as fast and an octave higher,
 * 0.5 = half speed and an octave lower), keeping the sample rate.
 */
export async function changeSpeed(channels, speed, options = {}) {
  if (speed === 1) return channels.map(c => c.slice())
  const [p, q] = rationalApprox(1 / speed, MAX_PHASES)
  return resampleByRatio(channels, p, q, options)
}
