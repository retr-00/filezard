import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  decodeAudioFile, encodeAudio, encodeWithMediabunny, requireEncoder, findEncoderConfig, processAudioFiles,
  probeAudio, codecName, containerName, resolveBitDepth, describeOutput, OUTPUT_OPTIONS,
} from './media-audio-io.js'
import { encodeWav, parseWav, arrayReader } from './media-audio-wav.js'
import { applyGain } from './media-audio-dsp.js'
import { AudioToolError } from './media-audio-common.js'
import { specValues, visibleOptions } from '../util.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)
const tone = (n, rate, freq = 440, amp = 0.5) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(2 * Math.PI * freq * i / rate))
const wavFile = (channels, rate, name = 'clip.wav', bitDepth = 16) => new File([encodeWav(channels, rate, { bitDepth })], name, { type: 'audio/wav' })

test('codec and container names', () => {
  assert.equal(codecName('aac'), 'AAC')
  assert.equal(codecName('pcm-s24'), 'PCM 24-bit')
  assert.equal(codecName('pcm-f32'), '32-bit float')
  assert.equal(codecName('pcm-s16be'), 'PCM 16-bit (big-endian)')
  assert.equal(codecName('ulaw'), 'μ-law')
  assert.equal(codecName(null), 'unknown')
  assert.equal(containerName('WAVE'), 'WAV')
  assert.equal(containerName('MP3'), 'MP3')
  assert.equal(containerName(undefined), 'unknown')
})

test('WAV files are read in JavaScript, with their details', async () => {
  const left = tone(4410, 44100)
  const right = tone(4410, 44100, 660, 0.25)
  const audio = await decodeAudioFile(wavFile([left, right], 44100, 'a.wav', 24))
  assert.equal(audio.sampleRate, 44100)
  assert.equal(audio.sourceSampleRate, 44100)
  assert.equal(audio.channels.length, 2)
  close(audio.duration, 0.1, 1e-9)
  assert.equal(audio.container, 'WAV')
  assert.equal(audio.codec, 'pcm-s24')
  assert.equal(audio.codecLabel, 'PCM 24-bit')
  assert.equal(audio.bitDepth, 24)
  assert.equal('audioBuffer' in audio, false, 'the decoded buffer is never handed out for playing')
  close(audio.channels[1][123], right[123], 1e-6)
})

test('other formats need the browser, and say so in plain words', async () => {
  const fake = new File([new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])], 'song.mp3')
  await assert.rejects(decodeAudioFile(fake), err => err instanceof AudioToolError && /cannot open audio files/.test(err.message))
  await assert.rejects(decodeAudioFile(new File([], 'empty.wav')), /empty/)
  const header = encodeWav([new Float32Array(0)], 8000)
  await assert.rejects(decodeAudioFile(new File([header], 'none.wav')), /no audio/)
})

test('very long WAV files are refused before memory is spent', () => {
  const bytes = encodeWav([new Float32Array(1000)], 8000)
  assert.throws(() => parseWav(bytes, { maxSamples: 999 }), /too long/)
  assert.equal(parseWav(bytes, { maxSamples: 1000 }).frames, 1000)
})

test('mediabunny probes containers without decoding', async () => {
  const info = await probeAudio(encodeWav([tone(8000, 8000), tone(8000, 8000)], 8000))
  // 8,000 Hz × 2 channels × 16 bits = 256 kbps
  assert.deepEqual(info, { container: 'WAV', codec: 'pcm-s16', sampleRate: 8000, channels: 2, duration: 1, bitrate: 256000, hasAudio: true, hasVideo: false })
  assert.equal(await probeAudio(new Uint8Array([1, 2, 3, 4])), null)
})

test('a video file is recognised as one, so its size is not taken for the audio bitrate', async () => {
  const { Output, BufferTarget, Mp4OutputFormat, EncodedVideoPacketSource, AudioSampleSource, AudioSample, EncodedPacket } = await import('mediabunny')
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const video = new EncodedVideoPacketSource('avc')
  const audio = new AudioSampleSource({ codec: 'pcm-s16' })
  output.addVideoTrack(video)
  output.addAudioTrack(audio)
  await output.start()
  // One H.264 key frame (a placeholder slice) is enough for the container to list a video track.
  // avcC with a real baseline SPS (16×16 pixels) and PPS, so the muxer can read them.
  const avcC = new Uint8Array([
    1, 0x42, 0xc0, 0x1e, 0xff, 0xe1, 0, 6, 0x67, 0x42, 0xc0, 0x1e, 0xda, 0x79, // SPS
    1, 0, 4, 0x68, 0xce, 0x38, 0x80, // PPS
  ])
  await video.add(new EncodedPacket(new Uint8Array([0, 0, 0, 1, 0x65]), 'key', 0, 0.1), { decoderConfig: { codec: 'avc1.42c01e', codedWidth: 16, codedHeight: 16, description: avcC } })
  const sample = new AudioSample({ data: tone(800, 8000), format: 'f32-planar', numberOfChannels: 1, sampleRate: 8000, timestamp: 0 })
  await audio.add(sample)
  sample.close()
  video.close()
  audio.close()
  await output.finalize()
  const info = await probeAudio(new Uint8Array(output.target.buffer))
  assert.equal(info.hasAudio, true)
  assert.equal(info.hasVideo, true)
  assert.equal(info.sampleRate, 8000)
  // The audio track's own bitrate (8,000 Hz × 16 bits), not the whole file's.
  close(info.bitrate, 128000, 1)
})

test('the size limit in words matches MAX_SAMPLES', async () => {
  const { MAX_SAMPLES } = await import('./media-audio-io.js')
  const { tooLongError, resultTooLongError } = await import('./media-audio-common.js')
  const stereoMinutes = rate => MAX_SAMPLES / rate / 2 / 60
  // "about 30 minutes of stereo audio at 44.1 or 48 kHz (an hour of mono)"
  assert.ok(stereoMinutes(48000) > 30 && stereoMinutes(44100) < 35, `${stereoMinutes(48000)}–${stereoMinutes(44100)} min`)
  assert.ok(2 * stereoMinutes(48000) > 60 && 2 * stereoMinutes(44100) < 70)
  assert.match(tooLongError(3000).message, /about 50 minutes\). Up to about 30 minutes of stereo audio at 44\.1 or 48 kHz \(an hour of mono\)/)
  assert.match(resultTooLongError(7200, 'Try again.').message, /^The result would be about 120 minutes long, .* Try again\.$/)
})

test('the output options show the right fields', () => {
  const spec = { options: OUTPUT_OPTIONS }
  assert.deepEqual(visibleOptions(spec).map(o => o.key), ['format', 'bitDepth'])
  assert.deepEqual(visibleOptions(spec, specValues(spec, { format: 'opus' })).map(o => o.key), ['format', 'bitrate'])
  assert.equal(resolveBitDepth('auto', { bitDepth: 24 }), 24)
  assert.equal(resolveBitDepth('auto', { codec: 'pcm-f32', bitDepth: 32 }), 32)
  assert.equal(resolveBitDepth('auto', { codec: 'mp3', bitDepth: null }), 16)
  assert.equal(resolveBitDepth('24', { bitDepth: 16 }), 24)
})

test('WAV output keeps a 24-bit original at 24-bit', async () => {
  const source = { bitDepth: 24, codec: 'pcm-s24' }
  const encoded = await encodeAudio({ sampleRate: 48000, channels: [tone(480, 48000)] }, { format: 'wav', bitDepth: 'auto' }, { source })
  assert.equal(encoded.type, 'audio/wav')
  assert.equal(encoded.ext, 'wav')
  assert.equal(parseWav(encoded.data).bitDepth, 24)
  assert.equal(describeOutput(encoded), 'WAV 24-bit · 48,000 Hz · mono')
  await assert.rejects(encodeAudio({ sampleRate: 48000, channels: [new Float32Array(0)] }, { format: 'wav' }), /no audio left/)
})

test('without AAC or Opus encoders (as in Node) the tools say what to do instead', async () => {
  assert.equal(await findEncoderConfig('m4a'), null)
  await assert.rejects(requireEncoder({ format: 'm4a', bitrate: '192' }), err => err instanceof AudioToolError && /cannot save M4A \(AAC\) audio\. Choose WAV or Opus/.test(err.message))
  await assert.rejects(requireEncoder({ format: 'opus' }), /cannot save Opus audio\. Choose WAV,/)
  await requireEncoder({ format: 'wav' })
  await assert.rejects(encodeAudio({ sampleRate: 44100, channels: [tone(100, 44100)] }, { format: 'opus' }), AudioToolError)
})

test('the mediabunny encoding pipeline (checked with PCM, which Node can encode)', async () => {
  const { Input, BufferSource, ALL_FORMATS, AudioSampleSink } = await import('mediabunny')
  const rate = 48000
  const left = tone(30000, rate)
  const right = tone(30000, rate, 1000, 0.25)
  right[100] = 1.5 // one sample over full scale is counted
  const seen = []
  const { data, clipped } = await encodeWithMediabunny(arrayReader([left, right], rate), { codec: 'pcm-s16', container: 'mp4' }, { progress: f => seen.push(f) })
  assert.equal(clipped, 1)
  assert.ok(seen.length >= 3 && seen.at(-1) === 1)
  const input = new Input({ source: new BufferSource(data), formats: ALL_FORMATS })
  const track = await input.getPrimaryAudioTrack()
  assert.equal((await input.getFormat()).name, 'MP4')
  assert.equal(track.sampleRate, rate)
  assert.equal(track.numberOfChannels, 2)
  let offset = 0
  let worst = 0
  for await (const sample of new AudioSampleSink(track).samples()) {
    const l = new Float32Array(sample.numberOfFrames)
    sample.copyTo(l, { planeIndex: 0, format: 'f32-planar' })
    for (let i = 0; i < l.length; i++) worst = Math.max(worst, Math.abs(l[i] - left[offset + i]))
    offset += sample.numberOfFrames
    sample.close()
  }
  assert.equal(offset, 30000)
  assert.ok(worst < 2 / 32768, `error ${worst}`)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(encodeWithMediabunny(arrayReader([left], rate), { codec: 'pcm-s16', container: 'mp4' }, { signal: controller.signal }), { name: 'AbortError' })
})

const louder = async (audio) => ({ audio: { sampleRate: audio.sampleRate, channels: applyGain(audio.channels, 2) }, stats: [{ label: 'Gain', value: '+6 dB' }], row: ['+6 dB'] })

test('the shared run loop: one file gives stats, several give a table', async () => {
  const one = await processAudioFiles([wavFile([tone(800, 8000, 100, 0.25)], 8000, 'quiet.wav')], specValues({ options: OUTPUT_OPTIONS }), {}, louder, { suffix: 'louder' })
  assert.equal(one.outputs.length, 1)
  assert.equal(one.outputs[0].name, 'quiet-louder.wav')
  assert.equal(one.outputs[0].type, 'audio/wav')
  close(parseWav(one.outputs[0].data).channels[0][20], 2 * 0.25 * Math.sin(2 * Math.PI * 100 * 20 / 8000), 1e-4)
  assert.deepEqual(one.stats.map(s => s.label), ['Gain', 'Saved as', 'File size'])
  assert.equal(one.stats[1].value, 'WAV 16-bit · 8,000 Hz · mono')

  const seen = []
  const files = [wavFile([tone(800, 8000)], 8000, 'a.wav'), new File([new Uint8Array(30)], 'broken.wav'), wavFile([tone(800, 8000)], 8000, 'b.wav')]
  const many = await processAudioFiles(files, { format: 'wav', bitDepth: '16' }, { progress: f => seen.push(f) }, louder, { suffix: 'louder', columns: ['Gain'] })
  assert.equal(many.outputs.length, 2)
  assert.deepEqual(many.table.columns, ['File', 'Gain', 'New size'])
  assert.equal(many.table.rows.length, 2)
  assert.equal(many.stats[0].value, '2 of 3')
  assert.match(many.note, /Not processed: broken\.wav/)
  assert.ok(seen.every(f => f >= 0 && f <= 1))
})

test('the run loop reports clipping and stops cleanly', async () => {
  const loud = await processAudioFiles([wavFile([new Float32Array(100).fill(0.9)], 8000)], { format: 'wav', bitDepth: '16' }, {}, louder)
  assert.match(loud.note, /100 samples were above full scale/)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(processAudioFiles([wavFile([tone(800, 8000)], 8000)], { format: 'wav' }, { signal: controller.signal }, louder), { name: 'AbortError' })
  assert.deepEqual(await processAudioFiles([], {}), { error: 'Add an audio file.' })
  const bad = await processAudioFiles([new File(['not audio'], 'notes.txt')], { format: 'wav' }, {}, louder)
  assert.match(bad.error, /cannot open audio files/)
})

test('errors from long jobs become plain messages; a stop passes through', async () => {
  const { errorResult } = await import('./media-audio-io.js')
  assert.deepEqual(errorResult(new AudioToolError('Too long.'), 'fallback'), { error: 'Too long.' })
  assert.deepEqual(errorResult(new RangeError('Array buffer allocation failed'), 'Not enough memory.'), { error: 'Not enough memory.' })
  const stop = new Error('Stopped')
  stop.name = 'AbortError'
  assert.throws(() => errorResult(stop, 'fallback'), { name: 'AbortError' })
})
