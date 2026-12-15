import { test } from 'node:test'
import assert from 'node:assert/strict'
import { timeStretch, pitchShift } from './media-audio-stretch.js'
import { toneAmplitude, rmsOf } from './media-audio-dsp.js'
import { seededRandom } from './media-audio-common.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const sine = (freq, rate, seconds, amp = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / rate))
const middle = (x, share = 0.6) => {
  const skip = Math.floor(x.length * (1 - share) / 2)
  return [skip, x.length - 2 * skip]
}

test('tempo 1 copies; a tempo a hair off 1 rebuilds the input exactly (windows add up to one)', async () => {
  const rate = 8000
  const random = seededRandom(3)
  const noise = Float32Array.from({ length: rate * 2 }, () => random() * 2 - 1)
  const [copy] = await timeStretch([noise], rate, 1)
  assert.deepEqual(copy, noise)
  assert.notEqual(copy, noise)
  const [same] = await timeStretch([noise], rate, 1.000001)
  let worst = 0
  for (let i = 0; i < rate * 1.8; i++) worst = Math.max(worst, Math.abs(same[i] - noise[i]))
  assert.ok(worst < 1e-5, `differs by ${worst}`)
})

test('twice as fast: half as long, same pitch, same level', async () => {
  const rate = 16000
  const input = sine(440, rate, 2)
  const [out] = await timeStretch([input], rate, 2)
  assert.equal(out.length, rate)
  const [start, len] = middle(out)
  close(toneAmplitude(out, start, len, 440, rate), 0.5, 0.05, 'the 440 Hz tone stays')
  assert.ok(toneAmplitude(out, start, len, 880, rate) < 0.05, 'no octave jump')
  close(rmsOf(out.subarray(start, start + len)), 0.5 / Math.SQRT2, 0.03)
})

test('half speed: twice as long, same pitch', async () => {
  const rate = 16000
  const input = sine(330, rate, 1)
  const [out] = await timeStretch([input], rate, 0.5)
  assert.equal(out.length, 2 * rate)
  const [start, len] = middle(out)
  close(toneAmplitude(out, start, len, 330, rate), 0.5, 0.05)
  close(rmsOf(out.subarray(start, start + len)), 0.5 / Math.SQRT2, 0.03)
})

test('stereo channels keep their own sounds', async () => {
  const rate = 16000
  const [l, r] = await timeStretch([sine(300, rate, 1), sine(500, rate, 1, 0.25)], rate, 1.25)
  assert.equal(l.length, Math.round(rate / 1.25))
  const [start, len] = middle(l)
  close(toneAmplitude(l, start, len, 300, rate), 0.5, 0.05)
  close(toneAmplitude(r, start, len, 500, rate), 0.25, 0.03)
  assert.ok(toneAmplitude(l, start, len, 500, rate) < 0.02)
})

test('pitch shift moves the tone and keeps the length', async () => {
  const rate = 16000
  const input = sine(440, rate, 1.5)
  const [up] = await pitchShift([input], rate, 12)
  assert.equal(up.length, input.length)
  const [start, len] = middle(up)
  close(toneAmplitude(up, start, len, 880, rate), 0.5, 0.06, 'an octave up')
  assert.ok(toneAmplitude(up, start, len, 440, rate) < 0.05)
  const [down] = await pitchShift([input], rate, -12)
  assert.equal(down.length, input.length)
  close(toneAmplitude(down, start, len, 220, rate), 0.5, 0.06, 'an octave down')
  const [third] = await pitchShift([input], rate, 4)
  close(toneAmplitude(third, start, len, 440 * 2 ** (4 / 12), rate), 0.5, 0.08, 'a major third up')
  const [none] = await pitchShift([input], rate, 0)
  assert.deepEqual(none, input)
})

test('stretching reports progress and can be stopped', async () => {
  const rate = 16000
  const input = sine(440, rate, 3)
  const seen = []
  await timeStretch([input], rate, 0.8, { progress: f => seen.push(f) })
  assert.ok(seen.length > 2 && seen.every(f => f >= 0 && f <= 1) && seen.at(-1) === 1)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(timeStretch([input], rate, 0.8, { signal: controller.signal }), { name: 'AbortError' })
})
