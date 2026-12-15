// Tempo and pitch changes that keep the other one fixed. DOM-free.
//
// timeStretch() uses WSOLA (waveform-similarity overlap-add): the audio is cut into
// 50 ms frames with Hann windows that overlap by half. Frames are read from the input
// at a different pace than they are written, and each one is nudged (by up to about
// 12 ms) to where it best lines up with the previous frame's natural continuation,
// so waveforms join without phase jumps. The best position is found on a coarse,
// decimated mono mix first and then refined sample by sample. All channels use the
// same positions, which keeps the stereo image intact.
//
// pitchShift() combines a resample (which moves every frequency by the pitch ratio and
// changes the length) with a time-stretch that brings the length back. It always does the
// shortening step first, so the audio in between is never longer than the original.
import { createPacer, progressSlice } from './media-audio-common.js'
import { frameCount } from './media-audio-dsp.js'
import { changeSpeed } from './media-audio-resample.js'

/**
 * Changes the tempo without changing the pitch (new arrays).
 * tempo > 1 is faster (shorter), tempo < 1 slower (longer).
 * Options: { signal, progress(fraction), frameMs = 50, searchMs = 12 }.
 */
export async function timeStretch(channels, sampleRate, tempo, { signal, progress, frameMs = 50, searchMs = 12 } = {}) {
  const inLen = frameCount(channels)
  if (tempo === 1 || !inLen) return channels.map(c => c.slice())
  const outLen = Math.max(1, Math.round(inLen / tempo))
  const pacer = createPacer(signal)
  const hop = Math.max(16, Math.round((frameMs / 2000) * sampleRate)) // synthesis hop = half a frame
  const size = 2 * hop
  const analysisHop = hop * tempo
  const window = new Float32Array(size)
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)

  // Decimated mono guide for the coarse search.
  const step = Math.max(1, Math.round(sampleRate / 8000))
  const guideLength = Math.ceil(inLen / step)
  const guide = new Float32Array(guideLength)
  for (const channel of channels) for (let i = 0; i < inLen; i++) guide[(i / step) | 0] += channel[i]
  const g = i => (i >= 0 && i < guideLength ? guide[i] : 0)
  const mixAt = i => {
    if (i < 0 || i >= inLen) return 0
    let s = 0
    for (let c = 0; c < channels.length; c++) s += channels[c][i]
    return s
  }
  const span = Math.max(step, Math.round((searchMs / 1000) * sampleRate))
  const compare = hop // length of the stretch that is compared (the overlap)
  const compareCoarse = Math.max(1, Math.floor(compare / step))
  const natural = new Float64Array(compare)

  function bestPosition(nat, target) {
    // Coarse search on the guide, scored by normalised cross-correlation.
    const natCoarse = Math.floor(nat / step)
    const centre = Math.floor(target / step)
    const reach = Math.ceil(span / step)
    const lo = Math.max(0, centre - reach)
    const hi = Math.max(lo, centre + reach)
    let energy = 0
    for (let i = 0; i < compareCoarse; i++) energy += g(lo + i) ** 2
    let bestStart = lo
    let bestScore = -Infinity
    for (let s = lo; s <= hi; s++) {
      if (s > lo) {
        const leaving = g(s - 1)
        const entering = g(s + compareCoarse - 1)
        energy += entering * entering - leaving * leaving
      }
      let dot = 0
      for (let i = 0; i < compareCoarse; i++) dot += g(natCoarse + i) * g(s + i)
      const score = dot / Math.sqrt(Math.max(energy, 0) + 1e-9)
      if (score > bestScore || (score === bestScore && Math.abs(s - centre) < Math.abs(bestStart - centre))) {
        bestScore = score
        bestStart = s
      }
    }
    // Fine search around it, nearest offsets first so ties keep the smaller nudge.
    for (let i = 0; i < compare; i++) natural[i] = mixAt(nat + i)
    const coarse = bestStart * step
    let best = Math.max(0, coarse)
    let bestFine = -Infinity
    for (let k = 0; k <= 2 * step; k++) {
      const d = k % 2 ? (k + 1) / 2 : -k / 2
      const candidate = coarse + d
      if (candidate < 0) continue
      let dot = 0
      let e = 0
      for (let i = 0; i < compare; i++) {
        const v = mixAt(candidate + i)
        dot += natural[i] * v
        e += v * v
      }
      const score = dot / Math.sqrt(e + 1e-9)
      if (score > bestFine) { bestFine = score; best = candidate }
    }
    return best
  }

  const out = channels.map(() => new Float32Array(outLen))
  const frames = Math.ceil(outLen / hop) + 1
  let previous = 0
  for (let k = 0; k < frames; k++) {
    const position = k === 0 ? 0 : bestPosition(previous + hop, Math.round(k * analysisHop))
    const at = k * hop
    for (let c = 0; c < channels.length; c++) {
      const src = channels[c]
      const dst = out[c]
      for (let i = 0; i < size; i++) {
        const o = at + i
        const j = position + i
        if (o >= outLen || j >= inLen) break
        // The first frame has nothing before it to overlap, so its rising half is flat.
        dst[o] += (k === 0 && i < hop ? 1 : window[i]) * src[j]
      }
    }
    previous = position
    if ((k & 31) === 31) {
      progress?.(k / frames)
      await pacer.tick()
    }
  }
  progress?.(1)
  return out
}

/**
 * Shifts the pitch by `semitones` (fractions allowed: 0.5 = 50 cents) and keeps the length.
 */
export async function pitchShift(channels, sampleRate, semitones, { signal, progress } = {}) {
  const n = frameCount(channels)
  if (!semitones || !n) return channels.map(c => c.slice())
  const ratio = 2 ** (semitones / 12)
  let shifted
  if (ratio > 1) {
    // Up: play it faster (higher and shorter), then stretch it back to its length.
    const faster = await changeSpeed(channels, ratio, { signal, progress: progressSlice(progress, 0, 0.4) })
    shifted = await timeStretch(faster, sampleRate, 1 / ratio, { signal, progress: progressSlice(progress, 0.4, 1) })
  } else {
    // Down: squeeze it shorter at the same pitch, then play it slower (lower and back to its length).
    const shorter = await timeStretch(channels, sampleRate, 1 / ratio, { signal, progress: progressSlice(progress, 0, 0.6) })
    shifted = await changeSpeed(shorter, ratio, { signal, progress: progressSlice(progress, 0.6, 1) })
  }
  // Rounding can leave the length a few samples off; make it exact.
  return shifted.map((channel) => {
    if (channel.length === n) return channel
    const exact = new Float32Array(n)
    exact.set(channel.subarray(0, n))
    return exact
  })
}
