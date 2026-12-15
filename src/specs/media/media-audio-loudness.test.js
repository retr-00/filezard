import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kWeighting, measureLoudness, formatLufs, channelWeights } from './media-audio-loudness.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)

/** A sine at `dbfs` peak level, joined from several (dbfs, seconds) parts. */
function sinePieces(rate, parts, freq = 1000) {
  const total = parts.reduce((n, [, sec]) => n + Math.round(sec * rate), 0)
  const out = new Float32Array(total)
  let pos = 0
  for (const [dbfs, sec] of parts) {
    const amp = 10 ** (dbfs / 20)
    const len = Math.round(sec * rate)
    for (let i = 0; i < len; i++) out[pos + i] = amp * Math.sin(2 * Math.PI * freq * (pos + i) / rate)
    pos += len
  }
  return out
}

test('K-weighting reproduces the BS.1770 coefficients at 48 kHz', () => {
  const { shelf, highpass } = kWeighting(48000)
  const expectShelfB = [1.53512485958697, -2.69169618940638, 1.19839281085285]
  const expectShelfA = [1, -1.69065929318241, 0.73248077421585]
  shelf.b.forEach((v, i) => close(v, expectShelfB[i], 1e-9, `shelf b${i}`))
  shelf.a.forEach((v, i) => close(v, expectShelfA[i], 1e-9, `shelf a${i}`))
  assert.deepEqual(highpass.b, [1, -2, 1])
  close(highpass.a[1], -1.99004745483398, 1e-9)
  close(highpass.a[2], 0.99007225036621, 1e-9)
  // At 44.1 kHz the coefficients differ (re-derived, not reused).
  assert.ok(Math.abs(kWeighting(44100).shelf.a[1] - expectShelfA[1]) > 0.01)
})

test('a full-scale 997 Hz sine in one channel reads −3.01 LUFS', () => {
  for (const rate of [48000, 44100]) {
    const s = sinePieces(rate, [[0, 5]], 997)
    close(measureLoudness([s], rate).integrated, -3.01, 0.05, `${rate} Hz`)
  }
})

test('EBU Tech 3341 style cases: in-phase stereo sines', () => {
  for (const rate of [48000, 44100]) {
    const a = sinePieces(rate, [[-23, 20]])
    close(measureLoudness([a, a], rate).integrated, -23, 0.1, `−23 dBFS at ${rate}`)
    const b = sinePieces(rate, [[-33, 20]])
    close(measureLoudness([b, b], rate).integrated, -33, 0.1, `−33 dBFS at ${rate}`)
  }
})

test('the relative gate ignores quiet passages; the absolute gate ignores near-silence', () => {
  const rate = 48000
  const relative = sinePieces(rate, [[-36, 10], [-23, 60], [-36, 10]])
  close(measureLoudness([relative, relative], rate).integrated, -23, 0.1, 'relative gate')
  const absolute = sinePieces(rate, [[-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10]])
  close(measureLoudness([absolute, absolute], rate).integrated, -23, 0.1, 'absolute gate')
})

test('momentary maximum, silence and very short clips', () => {
  const rate = 48000
  const s = sinePieces(rate, [[-30, 3], [-10, 1], [-30, 3]])
  close(measureLoudness([s, s], rate).momentaryMax, -10, 0.1)
  assert.equal(measureLoudness([new Float32Array(rate * 2)], rate).integrated, -Infinity)
  assert.equal(measureLoudness([new Float32Array(rate / 10)], rate).integrated, null)
  assert.equal(formatLufs(-16.04), '-16.0 LUFS')
  assert.equal(formatLufs(-Infinity), 'too quiet to measure')
  assert.equal(formatLufs(null), 'too short to measure')
})

test('surround channels are weighted and LFE is left out', () => {
  assert.deepEqual(channelWeights(6), [1, 1, 1, 0, 1.41, 1.41])
  assert.deepEqual(channelWeights(2), [1, 1])
  const rate = 48000
  const s = sinePieces(rate, [[-20, 5]])
  const silent = new Float32Array(s.length)
  const lfeOnly = measureLoudness([silent, silent, silent, s, silent, silent], rate).integrated
  assert.equal(lfeOnly, -Infinity)
  const front = measureLoudness([s, silent, silent, silent, silent, silent], rate).integrated
  const rear = measureLoudness([silent, silent, silent, silent, s, silent], rate).integrated
  close(rear - front, 10 * Math.log10(1.41), 0.01)
})
