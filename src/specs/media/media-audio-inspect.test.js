import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audioInspector, analyzeAudio, describeAnalysis, channelNames, measureLevels } from './media-audio-inspect.js'
import { encodeWav } from './media-audio-wav.js'
import { specValues } from '../util.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const stat = (result, label) => result.stats.find(s => s.label === label)?.value

/** 0.5 s silence, 2 s of a 1 kHz sine at `amp`, 0.5 s silence. */
function padded(rate, amp = 0.5) {
  const out = new Float32Array(rate * 3)
  for (let i = 0; i < rate * 2; i++) out[rate / 2 + i] = amp * Math.sin(2 * Math.PI * 1000 * i / rate)
  return out
}

test('channel names', () => {
  assert.deepEqual(channelNames(1), ['Mono'])
  assert.deepEqual(channelNames(2), ['Left', 'Right'])
  assert.equal(channelNames(6)[3], 'LFE (bass)')
  assert.deepEqual(channelNames(3), ['Channel 1', 'Channel 2', 'Channel 3'])
})

test('inspects a 24-bit stereo WAV: format, levels, loudness and silence', async () => {
  const rate = 44100
  const s = padded(rate)
  const file = new File([encodeWav([s, s], rate, { bitDepth: 24 })], 'Take 1.wav')
  const result = await audioInspector.run([file], specValues(audioInspector))
  assert.equal(result.error, undefined)
  assert.equal(stat(result, 'Length'), '0:03.00')
  assert.equal(stat(result, 'Format'), 'WAV (PCM 24-bit)')
  assert.equal(stat(result, 'Sample rate'), '44,100 Hz')
  assert.equal(stat(result, 'Channels'), 'Stereo')
  assert.equal(stat(result, 'Bit depth'), '24-bit')
  assert.equal(stat(result, 'Data rate'), '2,117 kbps') // 44,100 × 2 × 24 bits, plus the header
  assert.equal(stat(result, 'Peak level'), '-6.0 dB')
  // The silence is gated out, but the 400 ms blocks that partly overlap the tone count: 17 full
  // blocks plus blocks at 1/4, 1/2 and 3/4 at each edge give −6 + 10·log10(20 / 23) ≈ −6.6 LUFS.
  assert.equal(stat(result, 'Loudness'), '-6.6 LUFS')
  assert.equal(stat(result, 'Clipping'), 'None found')
  assert.equal(stat(result, 'Silence at start'), '0.50 s')
  assert.equal(stat(result, 'Silence at end'), '0.50 s')
  assert.equal(stat(result, 'Stereo'), 'Identical channels (mono)')
  assert.match(result.note, /mono audio stored as stereo/)
  assert.deepEqual(result.table.columns, ['Channel', 'Peak', 'RMS', 'DC offset', 'Clipped places'])
  assert.deepEqual(result.table.rows[0].slice(0, 2), ['Left', '-6.0 dB'])
  assert.equal(result.textFilename, 'Take 1-audio-report.txt')
  assert.match(result.text, /^Length: 0:03\.00\nFormat: WAV \(PCM 24-bit\)/)
  // A stricter silence threshold changes only the edge figures.
  const strict = await audioInspector.run([file], specValues(audioInspector, { silence: -20 }))
  assert.equal(stat(strict, 'Loudness'), '-6.6 LUFS')
})

test('finds clipping, DC offset and channels that cancel', async () => {
  const rate = 8000
  const left = Float32Array.from({ length: rate }, (_, i) => Math.max(-1, Math.min(1, 1.5 * Math.sin(2 * Math.PI * 50 * i / rate))) + 0)
  const right = left.map(v => -v)
  const result = await audioInspector.run([new File([encodeWav([left, right], rate, { bitDepth: 32 })], 'loud.wav')], specValues(audioInspector))
  assert.match(stat(result, 'Clipping'), /^200 places$/) // 50 cycles clipped at the top and bottom, in both channels
  assert.match(result.note, /flattened at full scale/)
  assert.match(result.note, /out of phase/)
  assert.match(stat(result, 'Stereo'), /^Correlation -1\.00 \(out of phase\)$/)
  const offset = Float32Array.from({ length: rate }, (_, i) => 0.2 + 0.1 * Math.sin(i / 10))
  const dc = await audioInspector.run([new File([encodeWav([offset], rate, { bitDepth: 32 })], 'dc.wav')], specValues(audioInspector))
  assert.match(dc.note, /Mono has a DC offset of 20\.0/)
  assert.equal(stat(dc, 'Bit depth'), '32-bit float')
})

test('reports peaks above full scale in float files', () => {
  const rate = 8000
  const s = Float32Array.from({ length: rate }, (_, i) => 1.2 * Math.sin(i / 7))
  const audio = { channels: [s], sampleRate: rate, sourceSampleRate: rate, duration: 1, container: 'WAV', codec: 'pcm-f32', codecLabel: '32-bit float', bitDepth: 32 }
  const report = describeAnalysis(audio, analyzeAudio(audio), { size: 32058 })
  assert.match(report.notes.join(' '), /above full scale/)
})

test('an unknown sample rate is shown as unknown, never as the decoding rate', () => {
  const s = padded(8000)
  const audio = { channels: [s], sampleRate: 48000, sourceSampleRate: null, duration: 3, container: 'unknown', codec: null, codecLabel: 'unknown', bitDepth: null }
  const report = describeAnalysis(audio, analyzeAudio(audio), { size: 1000 })
  assert.equal(report.stats.find(s => s.label === 'Sample rate').value, 'unknown')
  assert.match(report.notes.join(' '), /could not be read from this file’s header/)
  assert.equal(report.stats.find(s => s.label === 'Bit depth'), undefined)
})

test('overall peak and RMS: the loudest channel, and the power of all channels together', () => {
  const left = new Float32Array([0.5, -0.5, 0.5, -0.5])
  const right = new Float32Array([0.1, 0.1, -0.9, 0.1])
  const levels = measureLevels({ channels: [left, right], sampleRate: 8000 })
  close(levels.peak, 0.9, 1e-7)
  // Mean square over all 8 samples: (4 × 0.25 + 3 × 0.01 + 0.81) / 8 = 0.23
  close(levels.rms, Math.sqrt(0.23), 1e-7)
  const silent = measureLevels({ channels: [new Float32Array(10)], sampleRate: 8000 })
  assert.deepEqual([silent.peak, silent.rms], [0, 0])
})

test('the average bitrate is the audio track’s own, never the size of a video', () => {
  const s = padded(8000)
  const base = { channels: [s], sampleRate: 8000, sourceSampleRate: 8000, duration: 3, container: 'MP4', codec: 'aac', codecLabel: 'AAC', bitDepth: null }
  const bitrateOf = report => report.stats.find(st => st.label === 'Average bitrate')?.value
  // The container gave no bitrate: file size over length, for an audio-only file.
  assert.equal(bitrateOf(describeAnalysis({ ...base, hasVideo: false, bitrate: null }, analyzeAudio(base), { size: 48000 })), '128 kbps')
  // The container's figure wins (an MP3 or M4A with cover art is bigger than its sound).
  assert.equal(bitrateOf(describeAnalysis({ ...base, hasVideo: false, bitrate: 96000 }, analyzeAudio(base), { size: 1_048_576 })), '96 kbps')
  // A video: the audio track's figure, or nothing; never the whole file's.
  assert.equal(bitrateOf(describeAnalysis({ ...base, hasVideo: true, bitrate: 160000 }, analyzeAudio(base), { size: 5_000_000 })), '160 kbps')
  const video = describeAnalysis({ ...base, hasVideo: true, bitrate: null }, analyzeAudio(base), { size: 5_000_000 })
  assert.equal(bitrateOf(video), undefined)
  assert.equal(video.stats.find(st => st.label === 'File size').value, '4.77 MB')
})

test('changing the silence threshold reuses the measurements of the same file', async () => {
  const rate = 8000
  // A tone at 0.05 peak has an RMS level of about −29 dB.
  const file = new File([encodeWav([padded(rate, 0.05)], rate)], 'take.wav')
  const first = await audioInspector.run([file], specValues(audioInspector, { silence: -60 }))
  const second = await audioInspector.run([file], specValues(audioInspector, { silence: -20 }))
  assert.equal(stat(first, 'Peak level'), stat(second, 'Peak level'))
  assert.equal(stat(first, 'Peak level'), '-26.0 dB')
  assert.equal(stat(first, 'Silence at start'), '0.50 s')
  assert.equal(stat(second, 'Silence at start'), '3.00 s', 'everything is below −20 dB, so it all counts as silence')
  assert.match(second.note, /quieter than the silence threshold/)
})

test('files the browser must decode give a plain error in Node', async () => {
  const result = await audioInspector.run([new File([new Uint8Array([0xff, 0xfb, 0x90, 0x64, 1, 2, 3])], 'song.mp3')], specValues(audioInspector))
  assert.match(result.error, /cannot open audio files/)
  assert.deepEqual(await audioInspector.run([], specValues(audioInspector)), { error: 'Add an audio file.' })
})
