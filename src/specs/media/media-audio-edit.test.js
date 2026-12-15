import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audioVolume, audioFade, reverseAudio, stereoToMono, removeSilence } from './media-audio-edit.js'
import { encodeWav, parseWav } from './media-audio-wav.js'
import { peakOf } from './media-audio-dsp.js'
import { dbToGain } from './media-audio-common.js'
import { specValues, visibleOptions } from '../util.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const tone = (n, rate, freq = 100, amp = 0.5) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / rate))
const wav = (channels, rate = 8000, name = 'tone.wav', bitDepth = 16) => new File([encodeWav(channels, rate, { bitDepth })], name)
const read = out => parseWav(out.data)

test('volume: +6 dB doubles the level and names the file', async () => {
  const result = await audioVolume.run([wav([tone(8000, 8000, 100, 0.25)])], specValues(audioVolume))
  assert.equal(result.error, undefined)
  assert.equal(result.outputs[0].name, 'tone-louder.wav')
  close(peakOf(read(result.outputs[0]).channels[0]), 0.25 * dbToGain(6), 2e-4)
  assert.deepEqual(result.stats.slice(0, 3), [
    { label: 'Change', value: '+6.0 dB' },
    { label: 'Peak before', value: '-12.0 dB' },
    { label: 'Peak after', value: '-6.0 dB' },
  ])
  const quieter = await audioVolume.run([wav([tone(800, 8000)])], specValues(audioVolume, { gain: -6 }))
  assert.equal(quieter.outputs[0].name, 'tone-quieter.wav')
  close(peakOf(read(quieter.outputs[0]).channels[0]), 0.5 * dbToGain(-6), 2e-4)
})

test('volume: the limiter stops a big boost from clipping', async () => {
  const result = await audioVolume.run([wav([tone(8000, 8000, 100, 0.5)])], specValues(audioVolume, { gain: 12 }))
  const out = read(result.outputs[0]).channels[0]
  assert.ok(peakOf(out) <= dbToGain(-1) + 1e-3, `peak ${peakOf(out)}`)
  assert.match(result.note, /limiter turned the loudest moments down by up to/)
  assert.doesNotMatch(result.note, /clipped/)
  // Without the limiter, 16-bit WAV clips (and says so); 32-bit float keeps the peaks.
  const clipped = await audioVolume.run([wav([tone(8000, 8000, 100, 0.5)])], specValues(audioVolume, { gain: 12, limit: false, bitDepth: '16' }))
  assert.match(clipped.note, /will be clipped/)
  assert.match(clipped.note, /samples were above full scale/)
  const float = await audioVolume.run([wav([tone(8000, 8000, 100, 0.5)])], specValues(audioVolume, { gain: 12, limit: false, bitDepth: '32' }))
  close(peakOf(read(float.outputs[0]).channels[0]), 0.5 * dbToGain(12), 1e-3)
  assert.equal(float.note, undefined)
  // "Same as the original" keeps a float original as float, so nothing clips and no warning is given.
  const sameAsFloat = await audioVolume.run([wav([tone(8000, 8000, 100, 0.5)], 8000, 'float.wav', 32)], specValues(audioVolume, { gain: 12, limit: false }))
  assert.equal(read(sameAsFloat.outputs[0]).bitDepth, 32)
  close(peakOf(read(sameAsFloat.outputs[0]).channels[0]), 0.5 * dbToGain(12), 1e-3)
  assert.equal(sameAsFloat.note, undefined)
  // …while a 16-bit original saved "the same" is 16-bit and does clip.
  const sameAs16 = await audioVolume.run([wav([tone(8000, 8000, 100, 0.5)])], specValues(audioVolume, { gain: 12, limit: false }))
  assert.match(sameAs16.note, /will be clipped/)
})

test('fade in and out', async () => {
  const flat = new Float32Array(8000).fill(0.5)
  const result = await audioFade.run([wav([flat])], specValues(audioFade, { fadeIn: 0.1, fadeOut: 0.25 }))
  const out = read(result.outputs[0]).channels[0]
  assert.equal(result.outputs[0].name, 'tone-faded.wav')
  assert.equal(out[0], 0)
  close(out[400], 0.25, 1e-4, 'half way through a linear fade-in')
  close(out[4000], 0.5, 1e-4)
  close(out[7999], 0, 1e-4)
  assert.deepEqual(result.stats.slice(0, 2), [{ label: 'Fade in', value: '0.1 s' }, { label: 'Fade out', value: '0.3 s' }])
  const short = await audioFade.run([wav([flat.subarray(0, 800)])], specValues(audioFade, { fadeIn: 1, fadeOut: 1 }))
  assert.match(short.note, /shortened in proportion/)
})

test('reverse', async () => {
  const ramp = Float32Array.from({ length: 100 }, (_, i) => i / 200)
  const result = await reverseAudio.run([wav([ramp])], specValues(reverseAudio))
  const out = read(result.outputs[0]).channels[0]
  assert.equal(result.outputs[0].name, 'tone-reversed.wav')
  close(out[0], 99 / 200, 1e-4)
  close(out[99], 0, 1e-4)
})

test('stereo to mono: mix, one side, or two files', async () => {
  const left = new Float32Array(800).fill(0.5)
  const right = new Float32Array(800).fill(0.1)
  const mixed = await stereoToMono.run([wav([left, right], 8000, 'duet.wav')], specValues(stereoToMono))
  const out = read(mixed.outputs[0])
  assert.equal(out.channels.length, 1)
  close(out.channels[0][10], 0.3, 1e-4)
  assert.equal(mixed.outputs[0].name, 'duet-mono.wav')
  const leftOnly = await stereoToMono.run([wav([left, right])], specValues(stereoToMono, { mode: 'right' }))
  close(read(leftOnly.outputs[0]).channels[0][10], 0.1, 1e-4)
  const split = await stereoToMono.run([wav([left, right], 8000, 'duet.wav')], specValues(stereoToMono, { mode: 'split' }))
  assert.deepEqual(split.outputs.map(o => o.name), ['duet-left.wav', 'duet-right.wav'])
  close(read(split.outputs[1]).channels[0][5], 0.1, 1e-4)
  assert.equal(split.stats.find(s => s.label === 'Total size').value, '3.21 KB') // 2 × (44-byte header + 1,600 bytes)
})

test('stereo to mono warns about channels that cancel, and leaves mono alone', async () => {
  const s = tone(800, 8000)
  const opposite = await stereoToMono.run([wav([s, s.map(v => -v)])], specValues(stereoToMono))
  assert.match(opposite.note, /opposite in phase/)
  const mono = await stereoToMono.run([wav([s])], specValues(stereoToMono))
  assert.match(mono.note, /already mono/)
  assert.equal(read(mono.outputs[0]).channels.length, 1)
})

/** 0.5 s silence, 1 s tone, 1 s silence, 1 s tone, 0.5 s silence. */
function pausy(rate = 8000) {
  const out = new Float32Array(rate * 4)
  for (const start of [0.5, 2.5]) for (let i = 0; i < rate; i++) out[Math.round(start * rate) + i] = 0.5 * Math.sin(2 * Math.PI * 300 * i / rate)
  return out
}

test('remove silence shortens pauses and trims the ends', async () => {
  const result = await removeSilence.run([wav([pausy()], 8000, 'talk.wav')], specValues(removeSilence))
  const out = read(result.outputs[0]).channels[0]
  close(out.length / 8000, 2.6, 0.011)
  assert.equal(result.outputs[0].name, 'talk-trimmed.wav')
  assert.equal(result.stats[0].value, '0:04.0 → 0:02.6')
  assert.equal(result.stats.find(s => s.label === 'Pauses shortened').value, '1')
  const edges = await removeSilence.run([wav([pausy()])], specValues(removeSilence, { mode: 'edges', keep: 0 }))
  close(read(edges.outputs[0]).channels[0].length / 8000, 3, 0.011)
  assert.deepEqual(visibleOptions(removeSilence, specValues(removeSilence, { mode: 'edges' })).map(o => o.key), ['mode', 'threshold', 'keep', 'format', 'bitDepth'])
})

test('remove silence explains an all-quiet file', async () => {
  const quiet = await removeSilence.run([wav([new Float32Array(8000).fill(0.001)])], specValues(removeSilence))
  assert.match(quiet.error, /quieter than -40\.0 dB/)
  const none = await removeSilence.run([wav([tone(8000, 8000)])], specValues(removeSilence))
  assert.match(none.note, /unchanged/)
})

test('several files at once give a table', async () => {
  const files = [wav([tone(800, 8000)], 8000, 'one.wav'), wav([tone(1600, 8000)], 8000, 'two.wav')]
  const result = await reverseAudio.run(files, specValues(reverseAudio))
  assert.equal(result.outputs.length, 2)
  assert.deepEqual(result.table.columns, ['File', 'Length', 'New size'])
  assert.deepEqual(result.table.rows.map(r => r.slice(0, 2)), [['one.wav', '0:00.1'], ['two.wav', '0:00.2']])
})

test('normalize to a peak level', async () => {
  const { normalizeAudio } = await import('./media-audio-edit.js')
  const result = await normalizeAudio.run([wav([tone(8000, 8000, 100, 0.1)], 8000, 'quiet.wav')], specValues(normalizeAudio))
  const out = read(result.outputs[0]).channels[0]
  close(peakOf(out), dbToGain(-1), 2e-4)
  assert.equal(result.outputs[0].name, 'quiet-normalized.wav')
  assert.equal(result.stats[0].value, '+19.0 dB')
  assert.equal(result.stats[1].value, '-20.0 dB → -1.0 dB')
  const silent = await normalizeAudio.run([wav([new Float32Array(800)])], specValues(normalizeAudio))
  assert.match(silent.error, /completely silent/)
})

test('normalize to a loudness target (LUFS), with and without the limiter', async () => {
  const { normalizeAudio } = await import('./media-audio-edit.js')
  const { measureLoudness } = await import('./media-audio-loudness.js')
  const rate = 48000
  const s = tone(rate * 5, rate, 1000, 10 ** (-30 / 20)) // a −30 dBFS sine in both channels reads −30 LUFS
  const loud = await normalizeAudio.run([wav([s, s], rate, 'talk.wav', 32)], specValues(normalizeAudio, { mode: 'loudness', lufsTarget: -16 }))
  const out = read(loud.outputs[0])
  close(measureLoudness(out.channels, rate).integrated, -16, 0.1)
  assert.match(loud.stats[2].value, /^-30\.0 LUFS → -16\.0 LUFS$/)
  // A target that needs more gain than the peaks allow: limited, or held back.
  const spiky = s.slice()
  for (let i = 1000; i < 1100; i++) spiky[i] = 0.9
  const limited = await normalizeAudio.run([wav([spiky], rate, 'spiky.wav', 32)], specValues(normalizeAudio, { mode: 'loudness', lufsTarget: -10 }))
  const limitedOut = read(limited.outputs[0]).channels[0]
  assert.ok(peakOf(limitedOut) <= dbToGain(-1) + 1e-4)
  assert.match(limited.note, /limiter held the loudest peaks/)
  const held = await normalizeAudio.run([wav([spiky], rate, 'spiky.wav', 32)], specValues(normalizeAudio, { mode: 'loudness', lufsTarget: -10, limit: false }))
  assert.match(held.note, /gain was held at/)
  close(peakOf(read(held.outputs[0]).channels[0]), dbToGain(-1), 1e-4)
  const short = await normalizeAudio.run([wav([tone(1000, rate)], rate)], specValues(normalizeAudio, { mode: 'loudness' }))
  assert.match(short.error, /too short to measure/)
})
