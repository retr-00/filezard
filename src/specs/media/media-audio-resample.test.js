import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rationalApprox, ratioOf, planResample, resampleByRatio, resampleChannels, changeSpeed } from './media-audio-resample.js'
import { rmsOf, toneAmplitude } from './media-audio-dsp.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const sine = (freq, rate, seconds, amp = 1) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / rate))

/** RMS of the middle of a signal (skips the filter's edges). */
const middleRms = (x, skip = 200) => rmsOf(x.subarray(skip, x.length - skip))

test('ratios as fractions', () => {
  assert.deepEqual(rationalApprox(0.8), [4, 5])
  assert.deepEqual(rationalApprox(Math.PI, 200), [355, 113])
  assert.deepEqual(rationalApprox(2), [2, 1])
  assert.deepEqual(ratioOf(48000, 44100), [160, 147])
  assert.deepEqual(ratioOf(8000, 44100), [80, 441])
  assert.deepEqual(ratioOf(44100, 44100), [1, 1])
  const [p, q] = ratioOf(48000, 44100.5)
  close(p / q, 48000 / 44100.5, 1e-7)
})

test('every filter phase has a gain of exactly 1', () => {
  const plan = planResample(160, 147)
  for (let phase = 0; phase < plan.p; phase += 7) {
    let sum = 0
    for (let j = 0; j < plan.taps; j++) sum += plan.table[phase * plan.taps + j]
    close(sum, 1, 1e-5, `phase ${phase}`)
  }
})

test('a constant stays constant at an uneven ratio', async () => {
  const input = new Float32Array(20000).fill(0.7)
  for (const [from, to] of [[44100, 48000], [48000, 44100], [44100, 8000], [22050, 96000]]) {
    const [out] = await resampleChannels([input], from, to)
    assert.equal(out.length, Math.round(20000 * to / from))
    let worst = 0
    for (let i = 200; i < out.length - 200; i++) worst = Math.max(worst, Math.abs(out[i] - 0.7))
    assert.ok(worst < 1e-5, `${from} → ${to}: off by ${worst}`)
  }
})

test('a tone keeps its pitch and level across rates', async () => {
  const input = sine(1000, 44100, 0.5, 0.5)
  const [out] = await resampleChannels([input], 44100, 48000)
  assert.equal(out.length, 24000)
  close(toneAmplitude(out, 2400, 19200, 1000, 48000), 0.5, 0.005)
  close(middleRms(out), 0.5 / Math.SQRT2, 0.003)
})

test('tones below the new Nyquist pass; tones above it are removed, not folded back', async () => {
  const pass = sine(6000, 48000, 0.25, 0.5)
  const [passed] = await resampleChannels([pass], 48000, 16000)
  close(middleRms(passed, 100) / (0.5 / Math.SQRT2), 1, 0.01, 'a 6 kHz tone survives 16 kHz')
  const alias = sine(12000, 48000, 0.25, 0.5)
  const [blocked] = await resampleChannels([alias], 48000, 16000)
  assert.ok(middleRms(blocked, 100) < 0.5 * 1e-3, `12 kHz leaks at ${middleRms(blocked, 100)} (needs 60 dB down)`)
})

test('speed change: twice as fast is half as long and an octave higher', async () => {
  const rate = 8000
  const input = sine(440, rate, 1, 0.5)
  const [fast] = await changeSpeed([input], 2)
  assert.equal(fast.length, 4000)
  close(toneAmplitude(fast, 400, 3200, 880, rate), 0.5, 0.01)
  assert.ok(toneAmplitude(fast, 400, 3200, 440, rate) < 0.01)
  const [slow] = await changeSpeed([input], 0.5)
  assert.equal(slow.length, 16000)
  close(toneAmplitude(slow, 800, 14000, 220, rate), 0.5, 0.01)
  const [same] = await changeSpeed([input], 1)
  assert.deepEqual(same, input)
  assert.notEqual(same, input, 'a copy, so later in-place edits do not touch the original')
})

test('progress and stop', async () => {
  const input = new Float32Array(200000)
  const seen = []
  await resampleByRatio([input, input], 3, 2, { progress: f => seen.push(f) })
  assert.ok(seen.length > 2 && seen.every(f => f >= 0 && f <= 1) && seen.at(-1) === 1)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(resampleByRatio([input], 3, 2, { signal: controller.signal }), { name: 'AbortError' })
})
