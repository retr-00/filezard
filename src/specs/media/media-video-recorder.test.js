import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Input, BlobSource, ALL_FORMATS } from 'mediabunny'
import {
  pickRecorderType, recordingExtension, recordingBaseName, clockLabel, recordedMs, screenUnavailableReason,
  cameraRecordingUnavailableReason, captureErrorMessage, tidyRecording,
} from './media-video-recorder.js'
import { WEBM_CLIP, MP4_CLIP } from './media-video-fixtures.js'

const supports = list => type => list.includes(type)

test('picks MP4 when the browser records it, WebM otherwise', () => {
  const chrome = supports(['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'])
  assert.equal(pickRecorderType('mp4', true, chrome), 'video/mp4;codecs=avc1,mp4a.40.2')
  assert.equal(pickRecorderType('webm', true, chrome), 'video/webm;codecs=vp9,opus')
  const firefox = supports(['video/webm;codecs=vp8,opus', 'video/webm', 'video/webm;codecs=vp8'])
  assert.equal(pickRecorderType('mp4', true, firefox), 'video/webm;codecs=vp8,opus', 'falls back to WebM')
  assert.equal(pickRecorderType('mp4', false, firefox), 'video/webm;codecs=vp8')
  const safari = supports(['video/mp4'])
  assert.equal(pickRecorderType('webm', true, safari), 'video/mp4')
  assert.equal(pickRecorderType('mp4', true, () => false), '')
  assert.equal(pickRecorderType('mp4', true, () => { throw new Error('bad') }), '', 'throwing checks count as unsupported')
})

test('names, extensions and timers', () => {
  assert.equal(recordingExtension('video/mp4;codecs=avc1'), 'mp4')
  assert.equal(recordingExtension('video/webm;codecs=vp9'), 'webm')
  assert.equal(recordingExtension(''), 'webm')
  assert.equal(recordingBaseName('screen-recording', new Date(2026, 11, 8, 15, 30, 45)), 'screen-recording-2026-12-08-153045')
  assert.equal(clockLabel(0), '0:00')
  assert.equal(clockLabel(65_400), '1:05')
  assert.equal(clockLabel(3_725_000), '1:02:05')
  assert.equal(recordedMs([{ start: 0, end: 4000 }, { start: 10000, end: null }], 12500), 6500, 'pauses are not counted')
  assert.equal(recordedMs([], 5000), 0)
})

test('explains when recording is impossible', () => {
  assert.match(screenUnavailableReason({ secure: false, hasDisplayMedia: true, hasRecorder: true }), /https/)
  assert.match(screenUnavailableReason({ secure: true, hasDisplayMedia: false, hasRecorder: true }), /phones/)
  assert.match(screenUnavailableReason({ secure: true, hasDisplayMedia: true, hasRecorder: false }), /cannot record video/)
  assert.equal(screenUnavailableReason({ secure: true, hasDisplayMedia: true, hasRecorder: true }), '')
  assert.match(cameraRecordingUnavailableReason({ secure: true, hasUserMedia: false, hasRecorder: true }), /cannot use a camera/)
  assert.equal(cameraRecordingUnavailableReason({ secure: true, hasUserMedia: true, hasRecorder: true }), '')
})

test('capture errors in plain words', () => {
  assert.match(captureErrorMessage({ name: 'NotAllowedError' }, 'screen'), /cancelled or blocked/)
  assert.match(captureErrorMessage({ name: 'NotAllowedError' }, 'camera and microphone'), /Access to the camera and microphone was blocked/)
  assert.match(captureErrorMessage({ name: 'NotFoundError' }, 'microphone'), /No microphone was found/)
  assert.match(captureErrorMessage({ name: 'NotReadableError' }, 'camera'), /Another app/)
  assert.match(captureErrorMessage(new Error('x')), /could not be started/)
})

test('a recording is copied into a clean file of the same type', async () => {
  const blob = new Blob([WEBM_CLIP], { type: 'video/webm;codecs=vp8,opus' })
  const out = await tidyRecording(blob, 'screen-recording-test')
  assert.equal(out.tidied, true)
  assert.equal(out.name, 'screen-recording-test.webm')
  assert.equal(out.type, 'video/webm')
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(out.data) })
  assert.equal((await input.getFormat()).name, 'WebM')
  assert.deepEqual((await input.getTracks()).map(t => t.type), ['video', 'audio'])
  const mp4 = await tidyRecording(new Blob([MP4_CLIP], { type: 'video/mp4' }), 'cam')
  assert.equal(mp4.name, 'cam.mp4')
  assert.equal(mp4.tidied, true)
})

test('very large recordings are kept as they are instead of copied in memory', async () => {
  const blob = new Blob([WEBM_CLIP], { type: 'video/webm' })
  const out = await tidyRecording(blob, 'long', { maxBytes: 100 })
  assert.equal(out.tidied, false)
  assert.equal(out.data, blob)
})

test('a recording that cannot be read is kept as it is', async () => {
  const junk = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/webm' })
  const out = await tidyRecording(junk, 'broken')
  assert.equal(out.tidied, false)
  assert.equal(out.data, junk)
  assert.equal(out.name, 'broken.webm')
})
