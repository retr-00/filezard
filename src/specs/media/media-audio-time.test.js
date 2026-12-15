import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audioSpeed, audioTempo, audioPitch, tempoFactor, describeShift, resultTooLong, speedUp, changeTempo } from './media-audio-time.js'
import { encodeWav, parseWav } from './media-audio-wav.js'
import { toneAmplitude } from './media-audio-dsp.js'
import { specValues, visibleOptions } from '../util.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const sine = (freq, rate, seconds, amp = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / rate))
const wav = (channels, rate, name = 'tune.wav') => new File([encodeWav(channels, rate, { bitDepth: 32 })], name)
const read = out => parseWav(out.data).channels[0]
const amp = (x, freq, rate) => toneAmplitude(x, Math.floor(x.length * 0.2), Math.floor(x.length * 0.6), freq, rate)

test('speed: twice as fast keeps the pitch by default, or raises it like a tape', async () => {
  const rate = 16000
  const input = sine(440, rate, 2)
  const kept = await audioSpeed.run([wav([input], rate)], specValues(audioSpeed, { speed: 2 }))
  const keptOut = read(kept.outputs[0])
  assert.equal(keptOut.length, rate)
  close(amp(keptOut, 440, rate), 0.5, 0.05)
  assert.equal(kept.outputs[0].name, 'tune-2x.wav')
  assert.deepEqual(kept.stats.slice(0, 2), [
    { label: 'Speed', value: '2×, pitch kept' },
    { label: 'Length', value: '0:02.0 → 0:01.0' },
  ])
  const tape = await audioSpeed.run([wav([input], rate)], specValues(audioSpeed, { speed: 2, keepPitch: false }))
  const tapeOut = read(tape.outputs[0])
  assert.equal(tapeOut.length, rate)
  close(amp(tapeOut, 880, rate), 0.5, 0.02)
  assert.equal(tape.stats[0].value, '2×, pitch changed')
  const extreme = await audioSpeed.run([wav([sine(440, rate, 0.5)], rate)], specValues(audioSpeed, { speed: 3 }))
  assert.match(extreme.note, /phasey/)
})

test('tempo: by percentage or from one BPM to another', async () => {
  assert.equal(tempoFactor(specValues(audioTempo)), 1.2)
  assert.equal(tempoFactor(specValues(audioTempo, { mode: 'bpm', fromBpm: 100, toBpm: 125 })), 1.25)
  assert.deepEqual(visibleOptions(audioTempo, specValues(audioTempo, { mode: 'bpm' })).map(o => o.key), ['mode', 'fromBpm', 'toBpm', 'format', 'bitDepth'])
  const rate = 16000
  const input = sine(330, rate, 2)
  const result = await audioTempo.run([wav([input], rate, 'beat.wav')], specValues(audioTempo, { mode: 'bpm', fromBpm: 100, toBpm: 125 }))
  const out = read(result.outputs[0])
  assert.equal(out.length, Math.round(input.length / 1.25))
  close(amp(out, 330, rate), 0.5, 0.05)
  assert.equal(result.outputs[0].name, 'beat-125bpm.wav')
  assert.equal(result.stats[0].value, '100 → 125 BPM (1.25×)')
  const slower = await audioTempo.run([wav([input], rate, 'beat.wav')], specValues(audioTempo, { percent: 80 }))
  assert.equal(read(slower.outputs[0]).length, Math.round(input.length / 0.8))
  assert.equal(slower.outputs[0].name, 'beat-tempo-80.wav')
  const same = await audioTempo.run([wav([input], rate)], specValues(audioTempo, { percent: 100 }))
  assert.match(same.error, /same as the old one/)
})

test('pitch: up an octave, same length', async () => {
  const rate = 16000
  const input = sine(440, rate, 1.5)
  const result = await audioPitch.run([wav([input], rate, 'voice.wav')], specValues(audioPitch, { semitones: 12 }))
  const out = read(result.outputs[0])
  assert.equal(out.length, input.length)
  close(amp(out, 880, rate), 0.5, 0.06)
  assert.equal(result.outputs[0].name, 'voice-pitch+12.wav')
  assert.equal(result.stats[0].value, '+12 semitones')
  assert.equal(result.stats[1].value, '2×')
  const down = await audioPitch.run([wav([input], rate, 'voice.wav')], specValues(audioPitch, { semitones: -1, cents: -50 }))
  assert.equal(down.outputs[0].name, 'voice-pitch-1.5.wav')
  close(amp(read(down.outputs[0]), 440 * 2 ** (-1.5 / 12), rate), 0.5, 0.08)
  const zero = await audioPitch.run([wav([input], rate)], specValues(audioPitch, { semitones: 0 }))
  assert.match(zero.error, /other than zero/)
})

test('slowing down refuses a result too long to hold, before using any memory', async () => {
  // 20 minutes of 48 kHz stereo: 115.2 million samples, under the limit of 180 million.
  const frames = 20 * 60 * 48000
  const audio = { sampleRate: 48000, duration: 1200, channels: [{ length: frames }, { length: frames }] }
  assert.equal(resultTooLong(audio, 1), '')
  assert.equal(resultTooLong(audio, 0.75), '') // 26.7 minutes: 153.6 million samples
  assert.match(resultTooLong(audio, 0.5), /^The result would be about 40 minutes long/)
  // The specs return it as a plain error without touching the samples (these fakes have none).
  assert.match((await speedUp(audio, { speed: 0.25 })).error, /about 80 minutes long/)
  assert.match((await speedUp(audio, { speed: 0.5, keepPitch: false })).error, /about 40 minutes long/)
  assert.match((await changeTempo(audio, { mode: 'percent', percent: 50 })).error, /about 40 minutes long/)
})

test('pitch changes in words', () => {
  assert.equal(describeShift(2, 0), '+2 semitones')
  assert.equal(describeShift(1, 0), '+1 semitone')
  assert.equal(describeShift(-1, -30), '-1 semitone 30 cents')
  assert.equal(describeShift(0, 50), '+50 cents')
  assert.equal(describeShift(1, -50), '+50 cents')
  assert.equal(describeShift(0, 0), 'none')
})
