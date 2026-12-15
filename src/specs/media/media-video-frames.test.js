// Frame reading needs WebCodecs, which Node lacks: the specs must say so plainly. The
// planning functions are pure and checked here with known answers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues, visibleOptions } from '../util.js'
import { frameTimesPlan, frameLimit, sheetHeaderLines, videoFrameExtractor, videoThumbnails, videoToGif, NO_DECODER, MAX_FRAMES, canDecodeVideoHere, decodeNote } from './media-video-frames.js'
import { MP4_CLIP, clipFile, sineWav } from './media-video-fixtures.js'

const plan = (overrides, duration = 60, fps = 30) => frameTimesPlan({ ...specValues(videoFrameExtractor), ...overrides }, duration, fps)

test('one frame every few seconds, within an optional range', () => {
  assert.deepEqual(plan({ interval: 10 }), { times: [0, 10, 20, 30, 40, 50], note: undefined })
  assert.deepEqual(plan({ interval: 5, start: '0:20', end: '0:35' }), { times: [20, 25, 30], note: undefined })
  assert.deepEqual(plan({ interval: 0.5, start: '59' }), { times: [59, 59.5], note: undefined })
  const long = plan({ interval: 1 }, 3600)
  assert.equal(long.times.length, MAX_FRAMES)
  assert.match(long.note, /Only the first 300 frames were taken \(up to 4:59\.000\)/)
})

test('a number of frames spread evenly', () => {
  assert.deepEqual(plan({ mode: 'count', count: 4 }), { times: [7.5, 22.5, 37.5, 52.5] })
  assert.deepEqual(plan({ mode: 'count', count: 2, start: '10', end: '20' }), { times: [12.5, 17.5] })
  assert.equal(plan({ mode: 'count', count: 5000 }).times.length, MAX_FRAMES)
})

test('frames at typed times', () => {
  assert.deepEqual(plan({ mode: 'times', times: '1:30, 0:05, 5' }, 120), { times: [5, 90], note: undefined })
  assert.deepEqual(plan({ mode: 'times', times: '10, 200' }, 120), { times: [10], note: '1 time was after the end of the video and skipped.' })
  assert.match(plan({ mode: 'times', times: '10, soon' }).error, /These are not times: soon/)
  assert.match(plan({ mode: 'times', times: '' }).error, /at least one time/)
  assert.match(plan({ mode: 'times', times: '5:00' }).error, /after the end of the video \(1:00\.000\)/)
})

test('every frame in a part, with an estimate and a cap', () => {
  assert.deepEqual(plan({ mode: 'every', start: '1', end: '3' }), { every: { start: 1, end: 3 }, estimate: 60, note: undefined })
  assert.match(plan({ mode: 'every' }).note, /about 1800 frames; only the first 300/)
  assert.equal(plan({ mode: 'every' }, 60, null).estimate, null, 'unknown frame rate')
})

test('large frames lower the frame limit so a run fits in memory', () => {
  assert.equal(frameLimit(1920, 1080), MAX_FRAMES, '1080p keeps the full 300')
  assert.equal(frameLimit(1280, 720), MAX_FRAMES)
  assert.equal(frameLimit(3840, 2160), 77, '4K: 640 million pixels / 8.3 million per frame')
  assert.equal(frameLimit(2560, 1440), 173)
  assert.equal(frameLimit(100000, 100000), 1, 'always at least one frame')
  const big = (overrides, duration = 60) => frameTimesPlan({ ...specValues(videoFrameExtractor), ...overrides }, duration, 30, 77)
  const every = big({ mode: 'every' })
  assert.match(every.note, /about 1800 frames; only the first 77 are saved \(frames this large take a lot of memory; a smaller size allows up to 300\)/)
  const interval = big({ interval: 0.5 })
  assert.equal(interval.times.length, 77)
  assert.match(interval.note, /Only the first 77 frames were taken \(up to 0:38\.000\) \(frames this large/)
  const count = big({ mode: 'count', count: 100 })
  assert.equal(count.times.length, 77)
  assert.match(count.note, /Only 77 frames were taken/)
  assert.deepEqual(big({ mode: 'count', count: 10 }).note, undefined, 'under the limit nothing is said')
  const typed = big({ mode: 'times', times: Array.from({ length: 80 }, (_, i) => String(i * 0.5)).join(', ') })
  assert.equal(typed.times.length, 77)
  assert.match(typed.note, /Only the first 77 times were used/)
})

test('ranges and typed times are checked', () => {
  assert.match(plan({ start: 'abc' }).error, /“abc” is not a time\. Type the start/)
  assert.match(plan({ end: '1:2:3:4' }).error, /Type the end/)
  assert.match(plan({ start: '2:00' }).error, /before the end of the video/)
  assert.match(plan({ start: '30', end: '10' }).error, /end must be after the start/)
  assert.match(plan({ interval: 0 }).error, /seconds apart/)
})

test('the contact sheet title bar lists the file details', () => {
  const info = { duration: 83.4, video: { width: 1920, height: 1080, fps: 29.97, codec: 'avc', codecString: 'avc1.640028' }, audio: { codec: 'aac', codecString: 'mp4a.40.2' } }
  assert.deepEqual(sheetHeaderLines('trip.mp4', 25 * 1024 * 1024, info), ['trip.mp4', 'Length 1:23  ·  1920 × 1080  ·  29.97 fps  ·  H.264 (AVC)  ·  AAC-LC  ·  25.0 MB'])
  const silent = { duration: 5, video: { width: 640, height: 360, fps: null, codec: 'vp9', codecString: 'vp09.00.10.08' }, audio: null }
  assert.equal(sheetHeaderLines('a.webm', 1000, silent)[1], 'Length 0:05  ·  640 × 360  ·  VP9  ·  no sound  ·  1000 B')
})

test('options appear only where they apply', () => {
  const keys = values => visibleOptions(videoFrameExtractor, specValues(videoFrameExtractor, values)).map(o => o.key)
  assert.deepEqual(keys({}), ['mode', 'interval', 'start', 'end', 'format', 'size'])
  assert.deepEqual(keys({ mode: 'times', format: 'jpeg' }), ['mode', 'times', 'format', 'quality', 'size'])
  const sheet = values => visibleOptions(videoThumbnails, specValues(videoThumbnails, values)).map(o => o.key)
  assert.ok(sheet({}).includes('columns'))
  assert.ok(!sheet({ output: 'separate' }).includes('columns'))
})

test('without WebCodecs the frame tools explain what is needed', async () => {
  assert.equal(canDecodeVideoHere(), false)
  assert.match(decodeNote(), /WebCodecs/)
  assert.ok(videoFrameExtractor.notes.some(n => n.includes('WebCodecs')), 'the warning is shown before upload')
  const mp4 = () => clipFile(MP4_CLIP, 'clip.mp4', 'video/mp4')
  for (const spec of [videoFrameExtractor, videoThumbnails, videoToGif]) {
    assert.deepEqual(await spec.run([mp4()], specValues(spec), {}), { error: NO_DECODER })
  }
})

test('the frame tools refuse files without a picture, and empty input', async () => {
  const wav = new File([sineWav({ seconds: 0.2 })], 'tone.wav', { type: 'audio/wav' })
  for (const spec of [videoFrameExtractor, videoThumbnails, videoToGif]) {
    assert.match((await spec.run([wav], specValues(spec), {})).error, /no video picture/)
    assert.deepEqual(await spec.run([], specValues(spec), {}), { error: 'Add a video file.' })
  }
})
