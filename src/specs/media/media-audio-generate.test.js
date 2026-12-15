import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DTMF_KEYS, parseDialString, dtmfPlan, renderDtmf, createNoise, binauralReader, binauralFrequencies,
} from './media-audio-synth.js'
import { dtmfGenerator, binauralBeats, dtmfFileName } from './media-audio-generate.js'
import { parseWav, wavByteLength } from './media-audio-wav.js'
import { toneAmplitude, rmsOf } from './media-audio-dsp.js'
import { seededRandom } from './media-audio-common.js'
import { specValues, visibleOptions } from '../util.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const ALL_DTMF = [697, 770, 852, 941, 1209, 1336, 1477, 1633]

test('the keypad frequencies', () => {
  assert.deepEqual(DTMF_KEYS['1'], [697, 1209])
  assert.deepEqual(DTMF_KEYS['5'], [770, 1336])
  assert.deepEqual(DTMF_KEYS['0'], [941, 1336])
  assert.deepEqual(DTMF_KEYS['*'], [941, 1209])
  assert.deepEqual(DTMF_KEYS['#'], [941, 1477])
  assert.deepEqual(DTMF_KEYS.D, [941, 1633])
  assert.equal(Object.keys(DTMF_KEYS).length, 16)
})

test('dial strings: keys, pauses, formatting and mistakes', () => {
  assert.deepEqual(parseDialString('(555) 01-23, #*a'), { keys: ['5', '5', '5', '0', '1', '2', '3', ',', '#', '*', 'A'], invalid: [] })
  assert.deepEqual(parseDialString('+44 20.7946/0000').keys.join(''), '442079460000')
  assert.deepEqual(parseDialString('12x?x').invalid, ['X', '?'])
  assert.deepEqual(parseDialString(''), { keys: [], invalid: [] })
  assert.deepEqual(parseDialString('٣').invalid, ['٣'], 'other scripts are not keys')
})

test('timing: tone, gap, and comma pauses', () => {
  const plain = dtmfPlan(['1', '2'], { toneMs: 100, gapMs: 50 })
  assert.deepEqual(plain.tones.map(t => Math.round(t.start * 1000)), [0, 150])
  close(plain.duration, 0.25, 1e-12)
  const paused = dtmfPlan(['1', ',', '2'], { toneMs: 100, gapMs: 50, pauseMs: 1000 })
  close(paused.tones[1].start, 1.15, 1e-12)
  close(paused.duration, 1.25, 1e-12)
  const trailing = dtmfPlan(['1', ','], { toneMs: 100, gapMs: 50, pauseMs: 500 })
  close(trailing.duration, 0.6, 1e-12, 'no gap after the last tone, but the pause stays')
})

test('each tone holds exactly its two frequencies', () => {
  const rate = 8000
  const plan = dtmfPlan(['1', '5', '9', '#'], { toneMs: 100, gapMs: 100 })
  const samples = renderDtmf(plan, rate, { levelDb: -6 })
  assert.equal(samples.length, Math.round(plan.duration * rate))
  const amp = 10 ** (-6 / 20) / 2
  for (const tone of plan.tones) {
    const start = Math.round(tone.start * rate) + 80
    const len = 640 // the steady middle of the 100 ms tone
    for (const f of ALL_DTMF) {
      const a = toneAmplitude(samples, start, len, f, rate)
      if (f === tone.low || f === tone.high) close(a, amp, 0.05, `${tone.key} at ${f} Hz`)
      else assert.ok(a < 0.05, `${tone.key} leaks at ${f} Hz: ${a}`)
    }
  }
  // Gaps are silent and tones start and end at zero (no clicks).
  assert.equal(samples[Math.round(0.15 * rate)], 0)
  assert.equal(samples[0], 0)
})

test('noise sources have an RMS level of about 1, and brown noise is smooth', () => {
  for (const type of ['white', 'pink', 'brown']) {
    const next = createNoise(type, seededRandom(5))
    const samples = Float32Array.from({ length: 400000 }, () => next())
    close(rmsOf(samples), 1, 0.12, type)
  }
  const next = createNoise('brown', seededRandom(9))
  const s = Float32Array.from({ length: 50000 }, () => next())
  let num = 0
  let den = 0
  for (let i = 1; i < s.length; i++) { num += s[i] * s[i - 1]; den += s[i] * s[i] }
  assert.ok(num / den > 0.9, 'neighbouring samples of brown noise are close')
})

test('binaural beats: a different tone in each ear, faded in and out', () => {
  assert.deepEqual(binauralFrequencies(200, 10), { left: 195, right: 205 })
  const rate = 8000
  const reader = binauralReader({ sampleRate: rate, seconds: 4, carrier: 200, beat: 10, levelDb: -6, fade: 1 })
  assert.equal(reader.length, 32000)
  const [l1, r1] = reader.read(0, 16000)
  const [l2] = reader.read(16000, 16000)
  assert.equal(l1[0], 0, 'starts silent (fade-in)')
  close(Math.abs(l2[15999]), 0, 1e-3, 'ends silent (fade-out)')
  const amp = 10 ** (-6 / 20)
  close(toneAmplitude(l1, 8000, 8000, 195, rate), amp, 0.02)
  close(toneAmplitude(r1, 8000, 8000, 205, rate), amp, 0.02)
  assert.ok(toneAmplitude(l1, 8000, 8000, 205, rate) < 0.02)
  assert.throws(() => reader.read(0, 10), /in order/)
})

test('DTMF generator: a WAV file with every key, and plain errors', async () => {
  const result = await dtmfGenerator.run([], specValues(dtmfGenerator))
  assert.equal(result.outputs[0].name, 'dtmf-1234567890.wav')
  assert.equal(result.outputs[0].type, 'audio/wav')
  const wav = parseWav(result.outputs[0].data)
  assert.equal(wav.sampleRate, 8000)
  assert.equal(wav.channels.length, 1)
  close(wav.channels[0].length / 8000, 2.3, 1e-9) // 12 tones and 11 gaps of 100 ms
  assert.equal(result.table.rows.length, 12)
  assert.deepEqual(result.table.rows[10], ['*', '941 Hz', '1209 Hz', '2.00 s'])
  assert.match((await dtmfGenerator.run([], specValues(dtmfGenerator, { digits: '12x' }))).error, /not telephone keys: X/)
  assert.match((await dtmfGenerator.run([], specValues(dtmfGenerator, { digits: ' , ' }))).error, /at least one key/)
  assert.equal(dtmfFileName(['*', '#']), 'dtmf-tones.wav')
  // 1 tone and 100 pauses of 10 s would last 16:40; the limit is 10 minutes.
  const long = await dtmfGenerator.run([], specValues(dtmfGenerator, { digits: `1${','.repeat(100)}`, pauseMs: 10000 }))
  assert.match(long.error, /^These tones would last 16:40; up to 10 minutes can be made at once\./)
  const justUnder = await dtmfGenerator.run([], specValues(dtmfGenerator, { digits: `1${','.repeat(59)}`, pauseMs: 10000 }))
  assert.equal(justUnder.error, undefined, '590.1 s is allowed')
})

test('binaural generator: WAV by default, frequencies checked, plain errors', async () => {
  const result = await binauralBeats.run([], specValues(binauralBeats, { minutes: 0.5, beat: 6, carrier: 300 }))
  assert.equal(result.outputs[0].name, 'binaural-6hz-300hz.wav')
  const wav = parseWav(result.outputs[0].data)
  assert.equal(wav.sampleRate, 44100)
  assert.equal(wav.bitDepth, 16)
  assert.equal(wav.channels[0].length, 44100 * 30)
  close(toneAmplitude(wav.channels[0], 44100 * 12, 44100 * 4, 297, 44100), 10 ** (-12 / 20), 0.01)
  close(toneAmplitude(wav.channels[1], 44100 * 12, 44100 * 4, 303, 44100), 10 ** (-12 / 20), 0.01)
  assert.deepEqual(result.stats.slice(0, 3).map(s => s.value), ['297 Hz', '303 Hz', '6 Hz'])
  assert.match((await binauralBeats.run([], specValues(binauralBeats, { format: 'opus' }))).error, /cannot save Opus audio/)
  assert.match((await binauralBeats.run([], specValues(binauralBeats, { carrier: 40, beat: 40 }))).error, /too low/)
  assert.ok(visibleOptions(binauralBeats, specValues(binauralBeats, { noise: 'pink' })).some(o => o.key === 'noiseLevel'))
})

test('the default binaural file: five minutes of 16-bit stereo WAV', async () => {
  const result = await binauralBeats.run([], specValues(binauralBeats))
  assert.equal(result.outputs[0].data.length, wavByteLength(44100 * 300, 2, 16))
  assert.equal(result.outputs[0].type, 'audio/wav')
})
