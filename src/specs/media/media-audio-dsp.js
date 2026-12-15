// Sample-level audio processing for the media-audio tools. DOM-free.
// Audio is an array of Float32Array channels (samples from -1 to 1), all the same length.
// Functions that say "in place" change the arrays they are given.
import { dbToGain, gainToDb } from './media-audio-common.js'

export const frameCount = channels => (channels.length ? channels[0].length : 0)

/** Largest absolute sample value in one channel (sample peak, not true peak). */
export function peakOf(channel) {
  let max = 0
  for (let i = 0; i < channel.length; i++) {
    const a = Math.abs(channel[i])
    if (a > max) max = a
  }
  return max
}

export const peak = channels => channels.reduce((max, channel) => Math.max(max, peakOf(channel)), 0)

/** Root-mean-square level of one channel. */
export function rmsOf(channel) {
  if (!channel.length) return 0
  let sum = 0
  for (let i = 0; i < channel.length; i++) sum += channel[i] * channel[i]
  return Math.sqrt(sum / channel.length)
}

/** RMS over all channels together. */
export function rms(channels) {
  const n = frameCount(channels)
  if (!n) return 0
  let sum = 0
  for (const channel of channels) for (let i = 0; i < n; i++) sum += channel[i] * channel[i]
  return Math.sqrt(sum / (n * channels.length))
}

/** Average sample value (a constant offset from zero, usually from a faulty recorder). */
export function dcOffsetOf(channel) {
  if (!channel.length) return 0
  let sum = 0
  for (let i = 0; i < channel.length; i++) sum += channel[i]
  return sum / channel.length
}

/** Multiplies every sample by `gain` (in place). */
export function applyGain(channels, gain) {
  for (const channel of channels) for (let i = 0; i < channel.length; i++) channel[i] *= gain
  return channels
}

export const FADE_CURVES = [
  { value: 'linear', label: 'Linear' },
  { value: 'smooth', label: 'Smooth (S-curve)' },
  { value: 'exponential', label: 'Exponential (even to the ear)' },
  { value: 'logarithmic', label: 'Logarithmic (quick change)' },
]

const EXP_FLOOR = 1e-3 // the exponential curve spans 60 dB

/** Fade-in gain at position t (0 = start, 1 = end of the fade) for a curve. */
export function fadeShape(curve, t) {
  const x = Math.min(1, Math.max(0, t))
  switch (curve) {
    case 'smooth': return 0.5 - 0.5 * Math.cos(Math.PI * x)
    case 'exponential': return (10 ** (3 * (x - 1)) - EXP_FLOOR) / (1 - EXP_FLOOR)
    case 'logarithmic': return 1 - (10 ** (-3 * x) - EXP_FLOOR) / (1 - EXP_FLOOR)
    default: return x
  }
}

/**
 * Fades the start and end (in place). If the two fades are longer than the audio,
 * both are shortened in proportion. Returns the fade lengths used, in samples.
 */
export function applyFades(channels, sampleRate, { fadeIn = 0, fadeOut = 0, curve = 'linear' } = {}) {
  const n = frameCount(channels)
  let fi = Math.max(0, Math.round(fadeIn * sampleRate))
  let fo = Math.max(0, Math.round(fadeOut * sampleRate))
  if (fi + fo > n) {
    const total = fi + fo
    fi = Math.floor((n * fi) / total)
    fo = n - fi
  }
  for (const channel of channels) {
    for (let i = 0; i < fi; i++) channel[i] *= fadeShape(curve, i / fi)
    for (let i = n - fo; i < n; i++) channel[i] *= fadeShape(curve, (n - 1 - i) / fo)
  }
  return { fadeIn: fi, fadeOut: fo }
}

/** Plays the audio backwards (in place). */
export function reverseChannels(channels) {
  for (const channel of channels) channel.reverse()
  return channels
}

/** Average of all channels. */
export function mixdown(channels) {
  const n = frameCount(channels)
  const out = new Float32Array(n)
  if (!channels.length) return out
  const scale = 1 / channels.length
  for (const channel of channels) for (let i = 0; i < n; i++) out[i] += channel[i] * scale
  return out
}

const HALF_POWER = Math.SQRT1_2

/**
 * Up- or down-mixes to 1 or 2 channels (new arrays unless the count already matches).
 * Mono becomes two identical channels; surround follows the usual WAV channel order
 * (front left, front right, centre, LFE, rear left, rear right) and the Web Audio
 * down-mix weights; the LFE channel is left out.
 */
export function remix(channels, count) {
  const have = channels.length
  if (have === count || !have) return channels
  if (count === 1) return [mixdown(channels)]
  if (count !== 2) throw new Error(`remix to ${count} channels is not supported`)
  if (have === 1) return [channels[0].slice(), channels[0].slice()]
  const n = frameCount(channels)
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  const mix = (target, sources) => {
    for (const [channel, weight] of sources) for (let i = 0; i < n; i++) target[i] += channel[i] * weight
  }
  const ch = channels
  if (have === 3) {
    // FL, FR, FC
    mix(left, [[ch[0], 1], [ch[2], HALF_POWER]])
    mix(right, [[ch[1], 1], [ch[2], HALF_POWER]])
  } else if (have === 4) {
    // Quad: FL, FR, BL, BR
    mix(left, [[ch[0], 0.5], [ch[2], 0.5]])
    mix(right, [[ch[1], 0.5], [ch[3], 0.5]])
  } else if (have === 5) {
    // FL, FR, FC, BL, BR
    mix(left, [[ch[0], 1], [ch[2], HALF_POWER], [ch[3], HALF_POWER]])
    mix(right, [[ch[1], 1], [ch[2], HALF_POWER], [ch[4], HALF_POWER]])
  } else if (have === 6) {
    // 5.1: FL, FR, FC, LFE, BL, BR (the LFE channel is left out)
    mix(left, [[ch[0], 1], [ch[2], HALF_POWER], [ch[4], HALF_POWER]])
    mix(right, [[ch[1], 1], [ch[2], HALF_POWER], [ch[5], HALF_POWER]])
  } else {
    // Any other layout: even channels to the left, odd channels to the right.
    const evens = channels.filter((_, k) => k % 2 === 0)
    const odds = channels.filter((_, k) => k % 2 === 1)
    mix(left, evens.map(ch => [ch, 1 / evens.length]))
    mix(right, odds.map(ch => [ch, 1 / odds.length]))
  }
  return [left, right]
}

// A gain below this (about 0.1 dB of cut) counts as "limiting" in the report.
const NOTICEABLE = 0.99

/**
 * Look-ahead peak limiter (in place): keeps every sample at or below `ceilingDb`
 * while changing the level smoothly. The gain falls over `lookaheadMs` before a
 * loud peak and recovers over about `releaseMs` after it. Memory use does not
 * grow with the length of the audio.
 * Returns { reductionDb: the deepest gain cut, limitedSeconds: time with more than 0.1 dB of cut }.
 */
export function limitPeaks(channels, sampleRate, { ceilingDb = -1, lookaheadMs = 5, releaseMs = 100 } = {}) {
  const n = frameCount(channels)
  const ceiling = dbToGain(ceilingDb)
  const look = Math.max(1, Math.round((lookaheadMs / 1000) * sampleRate))
  const release = 1 - Math.exp(-1 / Math.max(1, (releaseMs / 1000) * sampleRate))
  const size = look + 1
  const queueValue = new Float64Array(size)
  const queueIndex = new Float64Array(size)
  let head = 0
  let length = 0
  const box = new Float64Array(look).fill(1)
  let boxSum = look
  let boxPos = 0
  let gain = 1
  let lowest = 1
  let limited = 0
  for (let j = 0; j < n + look - 1; j++) {
    // Gain needed so that sample j stays under the ceiling.
    let need = 1
    if (j < n) {
      let loudest = 0
      for (let c = 0; c < channels.length; c++) {
        const a = Math.abs(channels[c][j])
        if (a > loudest) loudest = a
      }
      if (loudest > ceiling) need = ceiling / loudest
    }
    // Sliding minimum of the needed gain over the next `look` samples.
    while (length > 0 && queueValue[(head + length - 1) % size] >= need) length--
    queueValue[(head + length) % size] = need
    queueIndex[(head + length) % size] = j
    length++
    // `i` is the sample whose gain is decided now. It starts `look - 1` places before
    // the audio, so a peak right at the start still gets a full-length ramp down.
    const i = j - look + 1
    while (queueIndex[head] < i) { head = (head + 1) % size; length-- }
    // Averaging the minimum over the look-ahead turns the drop into a ramp that
    // still reaches the needed gain by the time the peak arrives.
    const windowMin = queueValue[head]
    boxSum += windowMin - box[boxPos]
    box[boxPos] = windowMin
    boxPos = (boxPos + 1) % look
    const smooth = Math.min(1, boxSum / look)
    if (smooth < gain) gain = smooth
    else {
      gain += (smooth - gain) * release
      // The recovery is exponential and would never quite reach full gain; the last
      // 0.0001 dB is inaudible, so it snaps there.
      if (smooth - gain < 1e-5) gain = smooth
    }
    if (i >= 0 && gain < 1) {
      for (let c = 0; c < channels.length; c++) channels[c][i] *= gain
      if (gain < NOTICEABLE) limited++
      if (gain < lowest) lowest = gain
    }
  }
  return { reductionDb: lowest < 1 ? -gainToDb(lowest) : 0, limitedSeconds: limited / sampleRate }
}

/**
 * Marks 10 ms windows whose level (RMS, loudest channel) is below `thresholdDb`.
 * Returns { silent: Uint8Array (1 = silent), windowSize }.
 */
export function silentWindows(channels, sampleRate, thresholdDb, windowMs = 10) {
  const n = frameCount(channels)
  const windowSize = Math.max(1, Math.round((windowMs / 1000) * sampleRate))
  const count = Math.ceil(n / windowSize)
  const silent = new Uint8Array(count)
  const limit = dbToGain(thresholdDb) ** 2
  for (let k = 0; k < count; k++) {
    const start = k * windowSize
    const end = Math.min(n, start + windowSize)
    let loudest = 0
    for (const channel of channels) {
      let sum = 0
      for (let i = start; i < end; i++) sum += channel[i] * channel[i]
      const meanSquare = sum / (end - start)
      if (meanSquare > loudest) loudest = meanSquare
    }
    silent[k] = loudest < limit ? 1 : 0
  }
  return { silent, windowSize }
}

/**
 * Silence at the start and end, in seconds, judged on 10 ms windows.
 * Returns { start, end, allSilent }.
 */
export function edgeSilence(channels, sampleRate, thresholdDb = -60) {
  const n = frameCount(channels)
  const { silent, windowSize } = silentWindows(channels, sampleRate, thresholdDb)
  const first = silent.indexOf(0)
  if (first < 0) return { start: n / sampleRate, end: n / sampleRate, allSilent: true }
  const last = silent.lastIndexOf(0)
  return {
    start: (first * windowSize) / sampleRate,
    end: Math.max(0, n - Math.min(n, (last + 1) * windowSize)) / sampleRate,
    allSilent: false,
  }
}

/**
 * Removes silence (returns new channels).
 *   mode 'edges'  trims silence at the start and end only
 *   mode 'all'    also shortens every pause of at least `minSilence` seconds
 * `keep` seconds of silence stay at each trimmed edge, and each shortened pause
 * becomes `keep` seconds long. Cuts get a few milliseconds of fade so they do not click.
 * Returns { channels, removed (samples), pauses (number shortened), allSilent }.
 */
export function removeSilence(channels, sampleRate, { mode = 'all', thresholdDb = -40, minSilence = 0.5, keep = 0.2, fadeMs = 5 } = {}) {
  const n = frameCount(channels)
  const { silent, windowSize } = silentWindows(channels, sampleRate, thresholdDb)
  const first = silent.indexOf(0)
  if (first < 0) return { channels, removed: 0, pauses: 0, allSilent: true }
  const last = silent.lastIndexOf(0)
  const keepSamples = Math.max(0, Math.round(keep * sampleRate))
  const soundStart = first * windowSize
  const soundEnd = Math.min(n, (last + 1) * windowSize)
  const segments = []
  let cursor = Math.max(0, soundStart - keepSamples)
  let pauses = 0
  if (mode === 'all') {
    const minWindows = Math.max(1, Math.ceil((minSilence * sampleRate) / windowSize))
    let k = first
    while (k <= last) {
      if (!silent[k]) { k++; continue }
      let r = k
      while (r <= last && silent[r]) r++
      const runStart = k * windowSize
      const runEnd = r * windowSize
      if (r - k >= minWindows && runEnd - runStart > keepSamples) {
        const before = Math.floor(keepSamples / 2)
        segments.push([cursor, runStart + before])
        cursor = runEnd - (keepSamples - before)
        pauses++
      }
      k = r
    }
  }
  segments.push([cursor, Math.min(n, soundEnd + keepSamples)])
  const total = segments.reduce((sum, [a, b]) => sum + (b - a), 0)
  const fade = Math.max(0, Math.round((fadeMs / 1000) * sampleRate))
  const out = channels.map(() => new Float32Array(total))
  let pos = 0
  for (const [a, b] of segments) {
    const len = b - a
    const f = Math.min(fade, Math.floor(len / 2))
    for (let c = 0; c < channels.length; c++) {
      const target = out[c]
      target.set(channels[c].subarray(a, b), pos)
      if (f > 0 && a > 0) for (let i = 0; i < f; i++) target[pos + i] *= i / f
      if (f > 0 && b < n) for (let i = 0; i < f; i++) target[pos + len - 1 - i] *= i / f
    }
    pos += len
  }
  return { channels: out, removed: n - total, pauses, allSilent: false }
}

/**
 * Clipping: stretches of at least `minRun` samples in a row at or beyond `level`
 * (same sign), the flat tops a waveform gets when it was too loud for the recorder.
 */
export function clippingOf(channel, { level = 0.998, minRun = 3 } = {}) {
  let stretches = 0
  let samples = 0
  let run = 0
  let sign = 0
  const close = () => { if (run >= minRun) { stretches++; samples += run } }
  for (let i = 0; i < channel.length; i++) {
    const v = channel[i]
    const s = v >= level ? 1 : v <= -level ? -1 : 0
    if (s !== 0 && s === sign) run++
    else { close(); run = s ? 1 : 0; sign = s }
  }
  close()
  return { stretches, samples }
}

/** Correlation of two channels from -1 (opposite) through 0 (unrelated) to 1 (same). */
export function correlation(a, b) {
  let ab = 0
  let aa = 0
  let bb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i] }
  if (aa === 0 || bb === 0) return aa === bb ? 1 : 0
  return ab / Math.sqrt(aa * bb)
}

/** True when two channels hold exactly the same samples (a mono recording saved as stereo). */
export function identicalChannels(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return false
  return true
}

export const TRANSITIONS = [
  { value: 'none', label: 'None: one straight after the other' },
  { value: 'gap', label: 'Silence between clips' },
  { value: 'crossfade', label: 'Crossfade (blend into each other)' },
]

/**
 * Joins clips (each an array of channels, same rate and channel count) into one.
 * transition 'gap' puts `seconds` of silence between clips; 'crossfade' blends
 * each join over `seconds` with an equal-power curve (never more than half of
 * the shorter clip). Returns { channels, joins: [overlap or gap in samples] }.
 */
export function joinClips(clips, { transition = 'none', seconds = 0, sampleRate }) {
  const channelCount = clips[0]?.length || 0
  const lengths = clips.map(frameCount)
  const wanted = Math.max(0, Math.round(seconds * sampleRate))
  const joins = []
  for (let k = 1; k < clips.length; k++) {
    if (transition === 'gap') joins.push(wanted)
    else if (transition === 'crossfade') joins.push(-Math.min(wanted, Math.floor(lengths[k - 1] / 2), Math.floor(lengths[k] / 2)))
    else joins.push(0)
  }
  const total = lengths.reduce((a, b) => a + b, 0) + joins.reduce((a, b) => a + b, 0)
  const out = Array.from({ length: channelCount }, () => new Float32Array(total))
  let pos = 0
  for (let k = 0; k < clips.length; k++) {
    const overlap = k > 0 && joins[k - 1] < 0 ? -joins[k - 1] : 0
    if (k > 0 && joins[k - 1] > 0) pos += joins[k - 1]
    const start = pos - overlap
    for (let c = 0; c < channelCount; c++) {
      const src = clips[k][c]
      const target = out[c]
      if (overlap > 0) {
        // The earlier clip's tail is already in `target`: fade it out while this one fades in.
        for (let i = 0; i < overlap; i++) {
          const x = (i + 0.5) / overlap
          target[start + i] = target[start + i] * Math.cos((Math.PI / 2) * x) + src[i] * Math.sin((Math.PI / 2) * x)
        }
        target.set(src.subarray(overlap), start + overlap)
      } else {
        target.set(src, start)
      }
    }
    pos = start + lengths[k]
  }
  return { channels: out, joins }
}

/** Squared magnitude of one frequency in a block of samples (Goertzel algorithm). */
export function goertzel(samples, start, length, frequency, sampleRate) {
  const coeff = 2 * Math.cos((2 * Math.PI * frequency) / sampleRate)
  let s1 = 0
  let s2 = 0
  for (let i = 0; i < length; i++) {
    const s = samples[start + i] + coeff * s1 - s2
    s2 = s1
    s1 = s
  }
  return s1 * s1 + s2 * s2 - coeff * s1 * s2
}

/** Amplitude (0–1) of a sine at `frequency` in a block, from goertzel(). */
export function toneAmplitude(samples, start, length, frequency, sampleRate) {
  return (2 * Math.sqrt(Math.max(0, goertzel(samples, start, length, frequency, sampleRate)))) / length
}
