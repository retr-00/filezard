import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  peak, peakOf, rms, rmsOf, dcOffsetOf, applyGain, fadeShape, applyFades, reverseChannels, mixdown, remix,
  limitPeaks, silentWindows, edgeSilence, removeSilence, clippingOf, correlation, identicalChannels, joinClips,
  goertzel, toneAmplitude, FADE_CURVES,
} from './media-audio-dsp.js'
import { dbToGain, gainToDb, seededRandom } from './media-audio-common.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const sine = (freq, rate, seconds, amp = 1, phase = 0) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / rate + phase))

test('levels: peak, RMS and DC offset', () => {
  const s = sine(100, 8000, 1, 0.5) // whole number of cycles
  close(peakOf(s), 0.5, 1e-6)
  close(rmsOf(s), 0.5 / Math.SQRT2, 1e-6)
  close(peak([s, new Float32Array([-0.9])]), 0.9, 1e-7)
  close(rms([new Float32Array([1, 1]), new Float32Array([0, 0])]), Math.SQRT1_2, 1e-12)
  assert.equal(dcOffsetOf(new Float32Array([1, 1, 1, -1])), 0.5)
  assert.equal(rmsOf(new Float32Array(0)), 0)
  assert.equal(peak([]), 0)
  close(gainToDb(0.5), -6.0206, 1e-4)
  close(dbToGain(-6.0206), 0.5, 1e-5)
  assert.equal(gainToDb(0), -Infinity)
})

test('gain multiplies every sample in place', () => {
  const a = new Float32Array([0.1, -0.2])
  applyGain([a], 2)
  assert.deepEqual([...a].map(v => Math.round(v * 1e6) / 1e6), [0.2, -0.4])
})

test('fade curves start at 0, end at 1 and only rise', () => {
  for (const { value } of FADE_CURVES) {
    assert.equal(Math.round(fadeShape(value, 0) * 1e9) / 1e9, 0, value)
    close(fadeShape(value, 1), 1, 1e-12, value)
    let prev = -1
    for (let t = 0; t <= 1; t += 0.01) {
      const g = fadeShape(value, t)
      assert.ok(g >= prev - 1e-12, `${value} falls at ${t}`)
      prev = g
    }
  }
  assert.equal(fadeShape('linear', 0.5), 0.5)
  close(fadeShape('smooth', 0.5), 0.5, 1e-12)
  close(fadeShape('exponential', 0.5), (10 ** -1.5 - 0.001) / 0.999, 1e-12)
  close(fadeShape('logarithmic', 0.5), 1 - (10 ** -1.5 - 0.001) / 0.999, 1e-12)
})

test('fades shape the start and end', () => {
  const a = new Float32Array(100).fill(1)
  const used = applyFades([a], 100, { fadeIn: 0.1, fadeOut: 0.2 })
  assert.deepEqual(used, { fadeIn: 10, fadeOut: 20 })
  assert.equal(a[0], 0)
  assert.equal(a[5], 0.5)
  assert.equal(a[10], 1)
  assert.equal(a[50], 1)
  assert.equal(a[99], 0)
  assert.equal(a[89], 0.5) // shape(10 / 20)
  // Fades longer than the audio are shortened in proportion.
  const b = new Float32Array(30).fill(1)
  assert.deepEqual(applyFades([b], 10, { fadeIn: 2, fadeOut: 4 }), { fadeIn: 10, fadeOut: 20 })
})

test('reverse and mixdown', () => {
  const l = new Float32Array([1, 2, 3])
  const r = new Float32Array([0, 0, 1])
  reverseChannels([l, r])
  assert.deepEqual([...l], [3, 2, 1])
  assert.deepEqual([...r], [1, 0, 0])
  assert.deepEqual([...mixdown([new Float32Array([1, 0.5]), new Float32Array([0, -0.5])])], [0.5, 0])
})

test('remix: mono to stereo makes independent copies; surround uses the standard weights', () => {
  const mono = new Float32Array([0.5, -0.5])
  const [a, b] = remix([mono], 2)
  assert.deepEqual([...a], [0.5, -0.5])
  a[0] = 0
  assert.equal(b[0], 0.5, 'channels are separate arrays')
  assert.equal(mono[0], 0.5)
  const one = new Float32Array([1])
  const zero = new Float32Array([0])
  // 5.1: FL, FR, FC, LFE, BL, BR
  const [l, r] = remix([zero, zero, one, one, one, zero], 2)
  close(l[0], 2 * Math.SQRT1_2, 1e-6, 'centre and rear left reach the left')
  close(r[0], Math.SQRT1_2, 1e-6, 'only the centre reaches the right; LFE is left out')
  const [ql, qr] = remix([one, zero, zero, one], 2) // quad FL, FR, BL, BR
  assert.deepEqual([ql[0], qr[0]], [0.5, 0.5])
  assert.deepEqual([...remix([new Float32Array([1]), new Float32Array([0])], 1)[0]], [0.5])
  const same = [one, zero]
  assert.equal(remix(same, 2), same)
})

test('the limiter keeps peaks under the ceiling and leaves quiet parts alone', () => {
  const rate = 8000
  const s = sine(200, rate, 2, 0.5)
  for (let i = 8000; i < 8400; i++) s[i] *= 4 // a 50 ms burst at amplitude 2
  const before = s.slice()
  const result = limitPeaks([s], rate, { ceilingDb: -1, lookaheadMs: 5, releaseMs: 50 })
  const ceiling = dbToGain(-1)
  assert.ok(peakOf(s) <= ceiling + 1e-6, `peak ${peakOf(s)}`)
  close(result.reductionDb, gainToDb(2 / ceiling), 0.05)
  // Far from the burst nothing changes.
  for (const i of [100, 4000, 7000, 14000, 15999]) assert.equal(s[i], before[i])
  assert.ok(result.limitedSeconds > 0.05 && result.limitedSeconds < 0.5, `limited for ${result.limitedSeconds} s`)
  // The gain moves smoothly: no sample-to-sample jump in the gain larger than the ramp allows.
  let worstJump = 0
  for (let i = 7900; i < 8600; i++) {
    if (Math.abs(before[i]) > 0.05 && Math.abs(before[i - 1]) > 0.05) worstJump = Math.max(worstJump, Math.abs(s[i] / before[i] - s[i - 1] / before[i - 1]))
  }
  assert.ok(worstJump < 0.05, `gain jumps by ${worstJump}`)
  // Already quiet audio is untouched.
  const quiet = sine(200, rate, 0.5, 0.5)
  const copy = quiet.slice()
  assert.deepEqual(limitPeaks([quiet], rate), { reductionDb: 0, limitedSeconds: 0 })
  assert.deepEqual(quiet, copy)
})

test('the limiter also catches a peak in the very first samples', () => {
  const s = Float32Array.from({ length: 8000 }, (_, i) => 1.99 * Math.sin(2 * Math.PI * 100 * i / 8000))
  limitPeaks([s], 8000, { ceilingDb: -1 })
  assert.ok(peakOf(s) <= dbToGain(-1) + 1e-6, `peak ${peakOf(s)}`)
  const spike = new Float32Array(100)
  spike[0] = 3
  limitPeaks([spike], 8000, { ceilingDb: 0 })
  assert.ok(spike[0] <= 1 + 1e-9, `first sample ${spike[0]}`)
})

test('the limiter works on every channel together', () => {
  const l = new Float32Array(1000).fill(0.5)
  const r = new Float32Array(1000).fill(0.5)
  r[500] = 1.5
  limitPeaks([l, r], 1000, { ceilingDb: 0, lookaheadMs: 10, releaseMs: 10 })
  assert.ok(Math.abs(r[500]) <= 1 + 1e-9)
  close(l[500] / 0.5, r[500] / 1.5, 1e-6, 'both channels get the same gain')
})

/** 0.5 s silence, 1 s tone, 1 s silence, 1 s tone, 0.5 s silence at 8 kHz. */
function speechLike() {
  const rate = 8000
  const parts = [0.5, 1, 1, 1, 0.5]
  const out = new Float32Array(rate * 4)
  let pos = 0
  parts.forEach((sec, k) => {
    const len = Math.round(sec * rate)
    if (k % 2 === 1) for (let i = 0; i < len; i++) out[pos + i] = 0.5 * Math.sin(2 * Math.PI * 300 * i / rate)
    pos += len
  })
  return { rate, out }
}

test('silence detection on 10 ms windows', () => {
  const { rate, out } = speechLike()
  const { silent, windowSize } = silentWindows([out], rate, -40)
  assert.equal(windowSize, 80)
  assert.equal(silent.length, 400)
  assert.equal(silent[0], 1)
  assert.equal(silent[49], 1)
  assert.equal(silent[50], 0)
  assert.equal(silent[200], 1)
  const edges = edgeSilence([out], rate, -40)
  close(edges.start, 0.5, 1e-9)
  close(edges.end, 0.5, 1e-9)
  assert.equal(edgeSilence([new Float32Array(800)], rate).allSilent, true)
})

test('remove silence: edges only, or every long pause', () => {
  const { rate, out } = speechLike()
  const edges = removeSilence([out], rate, { mode: 'edges', thresholdDb: -40, keep: 0.1 })
  close(edges.channels[0].length / rate, 3.2, 0.011)
  assert.equal(edges.pauses, 0)
  const all = removeSilence([out], rate, { mode: 'all', thresholdDb: -40, minSilence: 0.5, keep: 0.2 })
  close(all.channels[0].length / rate, 2.6, 0.011) // 0.2 + 1 + 0.2 + 1 + 0.2
  assert.equal(all.pauses, 1)
  close(all.removed / rate, 1.4, 0.011)
  // A pause shorter than the minimum stays.
  const short = removeSilence([out], rate, { mode: 'all', thresholdDb: -40, minSilence: 1.5, keep: 0.2 })
  assert.equal(short.pauses, 0)
  // Nothing above the threshold: nothing is removed and the caller is told.
  const quiet = removeSilence([new Float32Array(800)], rate, { thresholdDb: -40 })
  assert.equal(quiet.allSilent, true)
})

test('removed pauses fade instead of clicking', () => {
  const rate = 8000
  const out = new Float32Array(rate * 3)
  for (let i = 0; i < rate; i++) out[i] = 0.5
  for (let i = 2 * rate; i < 3 * rate; i++) out[i] = 0.5
  // A steady level cut straight to silence would click; with keep = 0 the join is faded.
  const result = removeSilence([out], rate, { mode: 'all', thresholdDb: -40, minSilence: 0.5, keep: 0 })
  const joined = result.channels[0]
  const join = rate
  assert.ok(Math.abs(joined[join - 1]) < 0.01 && Math.abs(joined[join]) < 0.01, 'both sides of the join are faded')
})

test('clipping is found as flat runs at full scale', () => {
  const c = new Float32Array([0, 1, 1, 1, 0.5, -1, -1, -1, -1, 0, 1, -1, 1])
  assert.deepEqual(clippingOf(c), { stretches: 2, samples: 7 })
  assert.deepEqual(clippingOf(new Float32Array([0.999, 0.9995, 1.2])), { stretches: 1, samples: 3 })
  assert.deepEqual(clippingOf(new Float32Array([0.9, 0.9, 0.9])), { stretches: 0, samples: 0 })
})

test('stereo correlation', () => {
  const a = sine(100, 8000, 1)
  close(correlation(a, a), 1, 1e-9)
  close(correlation(a, a.map(v => -v)), -1, 1e-9)
  close(correlation(a, sine(100, 8000, 1, 1, Math.PI / 2)), 0, 1e-6)
  assert.equal(correlation(new Float32Array(4), new Float32Array(4)), 1)
  assert.equal(identicalChannels(a, a.slice()), true)
  assert.equal(identicalChannels(a, a.map(v => v * 0.5)), false)
})

test('join with no transition, a gap, or a crossfade', () => {
  const rate = 10
  const a = [new Float32Array(10).fill(1)]
  const b = [new Float32Array(20).fill(0.5)]
  const plain = joinClips([a, b], { sampleRate: rate })
  assert.equal(plain.channels[0].length, 30)
  assert.equal(plain.channels[0][9], 1)
  assert.equal(plain.channels[0][10], 0.5)
  const gap = joinClips([a, b], { transition: 'gap', seconds: 0.5, sampleRate: rate })
  assert.equal(gap.channels[0].length, 35)
  assert.deepEqual([...gap.channels[0].subarray(10, 15)], [0, 0, 0, 0, 0])
  assert.equal(gap.channels[0][15], 0.5)
  const fade = joinClips([a, b], { transition: 'crossfade', seconds: 0.4, sampleRate: rate })
  assert.deepEqual(fade.joins, [-4])
  assert.equal(fade.channels[0].length, 26)
  // Equal-power blend: the first overlap sample is mostly the first clip, the last mostly the second.
  const x0 = 0.5 / 4
  close(fade.channels[0][6], Math.cos(Math.PI / 2 * x0) + 0.5 * Math.sin(Math.PI / 2 * x0), 1e-6)
  close(fade.channels[0][10], 0.5, 1e-6)
  // A crossfade never takes more than half of a clip.
  const long = joinClips([a, b], { transition: 'crossfade', seconds: 100, sampleRate: rate })
  assert.deepEqual(long.joins, [-5])
})

test('Goertzel finds the strength of one frequency', () => {
  const rate = 8000
  const s = sine(1000, rate, 0.1, 0.5)
  close(toneAmplitude(s, 0, s.length, 1000, rate), 0.5, 0.01)
  assert.ok(toneAmplitude(s, 0, s.length, 1500, rate) < 0.01)
  assert.ok(goertzel(s, 0, s.length, 1000, rate) > 1000 * goertzel(s, 0, s.length, 700, rate))
})

test('seeded randomness repeats', () => {
  const a = seededRandom(7)
  const b = seededRandom(7)
  for (let i = 0; i < 5; i++) assert.equal(a(), b())
  const r = seededRandom(1)
  for (let i = 0; i < 1000; i++) { const v = r(); assert.ok(v >= 0 && v < 1) }
})
