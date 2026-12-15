import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audioConverter, audioJoiner, describeSource, joinFormat, convertAudio } from './media-audio-convert.js'
import { encodeWav, parseWav } from './media-audio-wav.js'
import { toneAmplitude } from './media-audio-dsp.js'
import { specValues, visibleOptions } from '../util.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const sine = (freq, rate, seconds, amp = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / rate))
const wav = (channels, rate, name, bitDepth = 16) => new File([encodeWav(channels, rate, { bitDepth })], name)

test('describes where a file came from', () => {
  const base = { channels: [1, 2], sampleRate: 44100 }
  assert.equal(describeSource({ ...base, container: 'WAV', codecLabel: 'PCM 24-bit', sourceSampleRate: 44100 }), 'WAV (PCM 24-bit) · 44,100 Hz · stereo')
  assert.equal(describeSource({ ...base, container: 'MP3', codecLabel: 'MP3', sourceSampleRate: 44100 }), 'MP3 · 44,100 Hz · stereo')
  assert.equal(describeSource({ ...base, container: 'MP4', codecLabel: 'AAC', sourceSampleRate: 48000 }), 'AAC in MP4 · 48,000 Hz · stereo')
  assert.equal(describeSource({ ...base, channels: [1], container: 'unknown', codecLabel: 'unknown', sourceSampleRate: null }), 'unknown · 44,100 Hz · mono')
})

test('convert keeps the name, changes rate and channels', async () => {
  const left = sine(1000, 44100, 1)
  const right = sine(1000, 44100, 1, 0.25)
  const result = await audioConverter.run([wav([left, right], 44100, 'song.wav', 24)], specValues(audioConverter, { sampleRate: '22050', channels: 'mono' }))
  assert.equal(result.error, undefined)
  assert.equal(result.outputs[0].name, 'song.wav')
  const out = parseWav(result.outputs[0].data)
  assert.equal(out.sampleRate, 22050)
  assert.equal(out.channels.length, 1)
  assert.equal(out.channels[0].length, 22050)
  assert.equal(out.bitDepth, 24, '“same as the original” keeps 24-bit')
  close(toneAmplitude(out.channels[0], 2205, 17640, 1000, 22050), 0.375, 0.005)
  assert.equal(result.stats[0].value, 'WAV (PCM 24-bit) · 44,100 Hz · stereo')
  assert.equal(result.stats.find(s => s.label === 'Saved as').value, 'WAV 24-bit · 22,050 Hz · mono')
  assert.deepEqual(visibleOptions(audioConverter).map(o => o.key), ['format', 'bitDepth', 'sampleRate', 'channels'])
})

test('convert refuses a result too big to hold (a higher rate or more channels), before using memory', async () => {
  // 30 minutes of 22,050 Hz mono: 39.7 million samples.
  const frames = 30 * 60 * 22050
  const audio = { sampleRate: 22050, sourceSampleRate: 22050, duration: 1800, channels: [{ length: frames }] }
  // At 96 kHz in stereo it would be 345.6 million samples.
  assert.match((await convertAudio(audio, { sampleRate: '96000', channels: 'stereo' })).error, /^The result would be about 30 minutes long, .* Choose a lower sample rate or mono/)
})

test('convert to M4A or Opus explains when the browser has no encoder (as in Node)', async () => {
  const result = await audioConverter.run([wav([sine(440, 8000, 0.1)], 8000, 'a.wav')], specValues(audioConverter, { format: 'opus' }))
  assert.match(result.error ?? '', /cannot save Opus audio/)
})

test('join: mixed rates and channels become the highest rate, in stereo', async () => {
  assert.deepEqual(joinFormat([{ sampleRate: 8000, channels: [1] }, { sampleRate: 16000, channels: [1, 2] }]), { sampleRate: 16000, channels: 2 })
  assert.deepEqual(joinFormat([{ sampleRate: 8000, channels: [1] }, { sampleRate: 8000, channels: [1] }]), { sampleRate: 8000, channels: 1 })
  const a = wav([sine(500, 8000, 0.5)], 8000, 'intro.wav')
  const b = wav([sine(300, 16000, 1), sine(300, 16000, 1, 0.25)], 16000, 'main.wav')
  const result = await audioJoiner.run([a, b], specValues(audioJoiner))
  const out = parseWav(result.outputs[0].data)
  assert.equal(result.outputs[0].name, 'joined-audio.wav')
  assert.equal(out.sampleRate, 16000)
  assert.equal(out.channels.length, 2)
  assert.equal(out.channels[0].length, 24000)
  close(toneAmplitude(out.channels[1], 1000, 6000, 500, 16000), 0.5, 0.01, 'the mono intro is in both channels')
  close(toneAmplitude(out.channels[1], 10000, 12000, 300, 16000), 0.25, 0.01)
  assert.deepEqual(result.table.rows, [['1', 'intro.wav', '0:00.5', '0:00.0'], ['2', 'main.wav', '0:01.0', '0:00.5']])
  assert.equal(result.stats[1].value, '0:01.5')
})

test('join with a gap or a crossfade, and a custom name', async () => {
  const a = wav([sine(500, 8000, 1)], 8000, 'a.wav')
  const b = wav([sine(700, 8000, 1)], 8000, 'b.wav')
  const gap = await audioJoiner.run([a, b], specValues(audioJoiner, { transition: 'gap', seconds: 0.5, name: 'My mix' }))
  assert.equal(parseWav(gap.outputs[0].data).channels[0].length, 20000)
  assert.equal(gap.outputs[0].name, 'My mix.wav')
  assert.equal(gap.table.rows[1][3], '0:01.5')
  const fade = await audioJoiner.run([a, b], specValues(audioJoiner, { transition: 'crossfade', seconds: 0.25 }))
  assert.equal(parseWav(fade.outputs[0].data).channels[0].length, 14000)
  assert.equal(fade.table.rows[1][3], '0:00.8')
})

test('join needs two readable files', async () => {
  assert.match((await audioJoiner.run([wav([sine(500, 8000, 0.1)], 8000, 'a.wav')], specValues(audioJoiner))).error, /at least two/)
  const broken = await audioJoiner.run([wav([sine(500, 8000, 0.1)], 8000, 'a.wav'), new File(['nope'], 'b.mp3')], specValues(audioJoiner))
  assert.match(broken.error, /^b\.mp3 could not be read, so nothing was joined\./)
})
