import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampSelection, timeToX, xToTime, zoomToSelection, zoomView, keyStep, trimAudio, trimmedFrames } from './media-audio-trim.js'
import {
  pickRecordingType, extensionFor, describeRecordingType, recordingName, clock, levelPercent, blockLevels,
  recordingProblem, microphoneErrorMessage,
} from './media-audio-record.js'
import { formatDuration, parseTime } from './media-audio-common.js'

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`)

test('selections stay inside the audio, in order, and not too short', () => {
  assert.deepEqual(clampSelection({ start: 2, end: 5 }, 10), { start: 2, end: 5 })
  assert.deepEqual(clampSelection({ start: 5, end: 2 }, 10), { start: 2, end: 5 })
  assert.deepEqual(clampSelection({ start: -3, end: 50 }, 10), { start: 0, end: 10 })
  assert.deepEqual(clampSelection({ start: 4, end: 4 }, 10), { start: 4, end: 4.01 })
  assert.deepEqual(clampSelection({ start: 10, end: 10 }, 10), { start: 9.99, end: 10 })
  assert.deepEqual(clampSelection({ start: NaN, end: undefined }, 10), { start: 0, end: 10 })
  assert.deepEqual(clampSelection({ start: 0, end: 0 }, 0.005), { start: 0, end: 0.005 })
})

test('time and pixel positions, and zooming', () => {
  const view = { start: 10, end: 20 }
  assert.equal(timeToX(15, view, 200), 100)
  assert.equal(xToTime(100, view, 200), 15)
  assert.equal(xToTime(-50, view, 200), 10)
  assert.equal(xToTime(999, view, 200), 20)
  const zoomed = zoomToSelection({ start: 30, end: 40 }, 100)
  assert.deepEqual(zoomed, { start: 29, end: 41 })
  assert.deepEqual(zoomToSelection({ start: 0, end: 100 }, 100), { start: 0, end: 100 })
  assert.deepEqual(zoomView({ start: 0, end: 100 }, 0.5, 10, 100), { start: 0, end: 50 })
  assert.deepEqual(zoomView({ start: 40, end: 60 }, 0.5, 50, 100), { start: 45, end: 55 })
  assert.deepEqual(zoomView({ start: 40, end: 60 }, 100, 50, 100), { start: 0, end: 100 })
  const tiny = zoomView({ start: 50, end: 50.03 }, 0.01, 50, 100)
  close(tiny.end - tiny.start, 0.02, 1e-12, 'never closer than 20 ms')
})

test('keyboard steps for the selection handles', () => {
  const limits = { min: 0, max: 5 }
  assert.equal(keyStep('ArrowRight', false, 1, limits), 1.01)
  assert.equal(keyStep('ArrowLeft', true, 1, limits), 0.9)
  assert.equal(keyStep('PageUp', false, 4.5, limits), 5)
  assert.equal(keyStep('Home', false, 3, limits), 0)
  assert.equal(keyStep('End', false, 3, limits), 5)
  assert.equal(keyStep('Enter', false, 3, limits), null)
})

test('typed times', () => {
  assert.equal(parseTime('83.5'), 83.5)
  assert.equal(parseTime('1:23.5'), 83.5)
  assert.equal(parseTime('1:02:03'), 3723)
  assert.equal(parseTime('0:05,25'), 5.25)
  assert.equal(parseTime(' 2:00 '), 120)
  assert.equal(parseTime('1:75'), null)
  assert.equal(parseTime('abc'), null)
  assert.equal(parseTime(''), null)
  assert.equal(parseTime('-3'), null)
  assert.equal(formatDuration(83.456, 3), '1:23.456')
  assert.equal(formatDuration(3723.5), '1:02:03.5')
  assert.equal(formatDuration(59.96), '1:00.0')
  assert.equal(formatDuration(5, 0), '0:05')
})

test('keeping a selection: exact samples, faded only at real cuts', () => {
  const rate = 1000
  const ramp = Float32Array.from({ length: 1000 }, () => 0.5)
  const [kept] = trimAudio([ramp], rate, { start: 0.2, end: 0.7, fadeMs: 10 })
  assert.equal(kept.length, 500)
  assert.equal(kept[0], 0, 'fades in from the cut')
  assert.equal(kept[250], 0.5)
  assert.equal(kept[499], 0, 'fades out to silence at the cut')
  close(kept[490], 0.45, 1e-6, 'nine tenths of the way up the 10-sample ramp')
  const [fromStart] = trimAudio([ramp], rate, { start: 0, end: 0.5, fadeMs: 10 })
  assert.equal(fromStart[0], 0.5, 'the file’s own start is not faded')
  const [noFade] = trimAudio([ramp], rate, { start: 0.2, end: 0.7, fadeMs: 0 })
  assert.equal(noFade[0], 0.5)
})

test('removing a selection joins the two sides', () => {
  const rate = 1000
  const ramp = Float32Array.from({ length: 1000 }, (_, i) => i / 1000)
  const [joined] = trimAudio([ramp], rate, { start: 0.3, end: 0.6, mode: 'remove', fadeMs: 0 })
  assert.equal(joined.length, 700)
  close(joined[299], 0.299, 1e-6)
  close(joined[300], 0.6, 1e-6)
  const [crossfaded] = trimAudio([ramp], rate, { start: 0.3, end: 0.6, mode: 'remove', fadeMs: 10 })
  assert.equal(crossfaded.length, 690, 'a 10 ms crossfade overlaps the two sides')
  const [headless] = trimAudio([ramp], rate, { start: 0, end: 0.5, mode: 'remove', fadeMs: 10 })
  assert.equal(headless.length, 500)
  assert.equal(headless[0], 0)
  const [tailless] = trimAudio([ramp], rate, { start: 0.5, end: 1, mode: 'remove', fadeMs: 0 })
  assert.equal(tailless.length, 500)
})

test('the length of the result is known before cutting, crossfade included', () => {
  assert.equal(trimmedFrames(1000, 1000, { start: 0.3, end: 0.6, mode: 'remove', fadeMs: 10 }), 690)
  assert.equal(trimmedFrames(1000, 1000, { start: 0.3, end: 0.6, mode: 'remove', fadeMs: 0 }), 700)
  assert.equal(trimmedFrames(1000, 1000, { start: 0.2, end: 0.7, mode: 'keep', fadeMs: 10 }), 500)
  assert.equal(trimmedFrames(1000, 1000, { start: 0, end: 1, mode: 'remove', fadeMs: 10 }), 0)
  assert.equal(trimmedFrames(1000, 1000, { start: 0.006, end: 0.5, mode: 'remove', fadeMs: 10 }), 503, 'the crossfade takes at most half of the short side')
  const rate = 44100
  const audio = Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin(i / 7))
  for (const [start, end, mode, fadeMs] of [[0.5, 1.25, 'remove', 10], [0, 0.4, 'remove', 10], [1.1, 2, 'remove', 10], [0.123456, 1.987654, 'keep', 10], [0.0001, 1.9999, 'remove', 10], [0.7, 0.71, 'remove', 0]]) {
    const [cut] = trimAudio([audio.slice()], rate, { start, end, mode, fadeMs })
    assert.equal(trimmedFrames(audio.length, rate, { start, end, mode, fadeMs }), cut.length, `${mode} ${start}–${end}`)
  }
})

test('recording formats and names', () => {
  assert.equal(pickRecordingType(t => t === 'audio/mp4'), 'audio/mp4')
  assert.equal(pickRecordingType(t => t.startsWith('audio/webm')), 'audio/webm;codecs=opus')
  assert.equal(pickRecordingType(() => { throw new Error('nope') }), '')
  assert.equal(extensionFor('audio/webm;codecs=opus'), 'webm')
  assert.equal(extensionFor('audio/ogg; codecs=opus'), 'ogg')
  assert.equal(extensionFor('audio/mp4'), 'm4a')
  assert.equal(extensionFor(''), 'webm')
  assert.equal(describeRecordingType('audio/webm;codecs=opus'), 'WebM (Opus)')
  assert.equal(describeRecordingType('audio/mp4;codecs=mp4a.40.2'), 'M4A (AAC)')
  assert.equal(describeRecordingType('audio/mp4'), 'M4A')
  assert.equal(recordingName(new Date(2026, 11, 8, 9, 5, 7), 'webm'), 'recording-2026-12-08-09-05-07.webm')
})

test('clock, level meter and microphone messages', () => {
  assert.equal(clock(5.9), '0:05')
  assert.equal(clock(754), '12:34')
  assert.equal(clock(3723), '1:02:03')
  assert.equal(levelPercent(1), 100)
  assert.equal(levelPercent(0.001), 0)
  assert.equal(levelPercent(10 ** (-30 / 20)), 50)
  assert.equal(levelPercent(0), 0)
  assert.deepEqual(blockLevels(new Float32Array([0.5, -0.5, 0.5, -0.5])), { rms: 0.5, peak: 0.5 })
  assert.equal(recordingProblem({ secure: false, hasGetUserMedia: true, hasRecorder: true }).includes('secure'), true)
  assert.equal(recordingProblem({ secure: true, hasGetUserMedia: true, hasRecorder: false }).includes('cannot record'), true)
  assert.equal(recordingProblem({ secure: true, hasGetUserMedia: true, hasRecorder: true }), '')
  assert.match(microphoneErrorMessage({ name: 'NotAllowedError' }), /blocked/)
  assert.match(microphoneErrorMessage({ name: 'NotFoundError' }), /No microphone/)
  assert.match(microphoneErrorMessage({ name: 'NotReadableError' }), /busy/)
  assert.match(microphoneErrorMessage(new Error('x')), /could not be started/)
})

/** A WebM file with one second of (fake) Opus packets, as a stand-in for a recording. */
async function fakeWebmRecording(seconds = 1) {
  const { Output, BufferTarget, WebMOutputFormat, EncodedAudioPacketSource, EncodedPacket } = await import('mediabunny')
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() })
  const source = new EncodedAudioPacketSource('opus')
  output.addAudioTrack(source)
  await output.start()
  // OpusHead: version 1, mono, 312 samples pre-skip, 48 kHz, no gain, mapping family 0.
  const head = new Uint8Array([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, 1, 1, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0])
  for (let i = 0; i < seconds * 50; i++) {
    const packet = new EncodedPacket(new Uint8Array([0xf8, 0xff, 0xfe]), 'key', i * 0.02, 0.02)
    await source.add(packet, i === 0 ? { decoderConfig: { codec: 'opus', numberOfChannels: 1, sampleRate: 48000, description: head } } : undefined)
  }
  source.close()
  await output.finalize()
  return new Blob([output.target.buffer], { type: 'audio/webm;codecs=opus' })
}

test('WebM recordings are rewritten with a duration, and checked before use', async () => {
  const { remuxRecording } = await import('./media-audio-record.js')
  const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny')
  const original = await fakeWebmRecording(1)
  const fixed = await remuxRecording(original, 1)
  assert.ok(fixed instanceof Blob, 'a rewritten file comes back')
  assert.equal(fixed.type, 'audio/webm;codecs=opus')
  const input = new Input({ source: new BlobSource(fixed), formats: ALL_FORMATS })
  close(await input.computeDuration(), 1, 0.05)
  assert.equal((await input.getPrimaryAudioTrack()).codec, 'opus')
  assert.equal(await remuxRecording(original, 30), null, 'a length that does not match the recording time is refused')
  const { encodeWav } = await import('./media-audio-wav.js')
  assert.equal(await remuxRecording(new Blob([encodeWav([new Float32Array(800)], 8000)]), 0.1), null, 'only WebM is rewritten')
  assert.equal(await remuxRecording(new Blob([new Uint8Array([1, 2, 3])]), 1), null, 'junk is left alone')
})
