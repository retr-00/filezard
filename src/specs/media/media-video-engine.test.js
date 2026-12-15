// The engine in Node: Node has no WebCodecs, so it behaves like a browser without them.
// Copy-only jobs must work; jobs that need re-encoding must fail with a plain message.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Input, BlobSource, ALL_FORMATS } from 'mediabunny'
import {
  convertFile, openInput, probe, friendlyError, videoJob, sizeResult, VideoToolError, NO_VIDEO_CODECS, canReencodeVideo, reencodeNote,
  trimPlan, shownSpan, trimNote, acceptedAacKbps, aacAccepts,
} from './media-video-engine.js'
import { MP4_CLIP, WEBM_CLIP, clipFile, sineWav } from './media-video-fixtures.js'

const mp4 = () => clipFile(MP4_CLIP, 'clip.mp4', 'video/mp4')
const webm = () => clipFile(WEBM_CLIP, 'clip.webm', 'video/webm')

async function read(data) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([data])) })
  const tracks = await input.getTracks()
  const video = await input.getPrimaryVideoTrack()
  return {
    format: (await input.getFormat()).name,
    types: tracks.map(t => t.type),
    duration: await input.computeDuration(),
    rotation: video ? await video.getRotation() : null,
    display: video ? [await video.getDisplayWidth(), await video.getDisplayHeight()] : null,
    audioCodec: (await input.getPrimaryAudioTrack())?.codec ?? null,
  }
}

test('Node has no WebCodecs, like a browser without them', () => {
  assert.equal(canReencodeVideo(), false)
  assert.match(reencodeNote(), /does not support WebCodecs/)
})

test('probe reads the format, length and main tracks', async () => {
  const input = await openInput(mp4())
  try {
    const info = await probe(input, { fps: true })
    assert.equal(info.formatName, 'MP4')
    assert.ok(Math.abs(info.duration - 1.024) < 0.01)
    assert.equal(info.video.codec, 'avc')
    assert.deepEqual([info.video.width, info.video.height, info.video.rotation, info.video.fps], [32, 24, 0, 10])
    assert.equal(info.audio.codec, 'aac')
    assert.equal(info.audio.channels, 1)
    assert.equal(info.audio.sampleRate, 8000)
  } finally {
    input.dispose()
  }
})

test('removing the sound copies the picture without re-encoding', async () => {
  const out = await convertFile(mp4(), { container: 'same', audio: { discard: true }, requireVideo: true, suffix: 'muted' })
  assert.equal(out.name, 'clip-muted.mp4')
  assert.equal(out.type, 'video/mp4')
  assert.deepEqual(out.kept, { video: true, audio: false })
  assert.deepEqual(out.notes, [])
  const back = await read(out.data)
  assert.deepEqual(back.types, ['video'])
  assert.ok(Math.abs(back.duration - 1) < 0.01)
})

test('original sound is extracted into a container that fits its codec', async () => {
  const aac = await convertFile(mp4(), { container: 'mp4', video: { discard: true }, requireAudio: true, suffix: 'audio' })
  assert.equal(aac.name, 'clip-audio.m4a', 'sound-only MP4 is named .m4a')
  assert.equal(aac.type, 'audio/mp4')
  assert.deepEqual((await read(aac.data)).types, ['audio'])
  const opus = await convertFile(webm(), { container: 'ogg', video: { discard: true }, requireAudio: true, suffix: 'audio' })
  assert.equal(opus.name, 'clip-audio.ogg')
  assert.equal(opus.type, 'audio/ogg')
  const back = await read(opus.data)
  assert.equal(back.format, 'Ogg')
  assert.equal(back.audioCodec, 'opus')
})

test('rotating an MP4 sets its orientation instead of re-encoding', async () => {
  const out = await convertFile(mp4(), { container: 'same', video: { rotate: 90 }, requireVideo: true, suffix: 'rotated' })
  const back = await read(out.data)
  assert.equal(back.rotation, 90)
  assert.deepEqual(back.display, [24, 32], 'width and height swap for viewers')
  assert.deepEqual(back.types, ['video', 'audio'])
})

test('remuxing WebM into MP4 and MOV keeps both streams', async () => {
  const toMp4 = await convertFile(webm(), { container: 'mp4', requireVideo: true, suffix: 'converted' })
  assert.equal(toMp4.name, 'clip-converted.mp4')
  assert.deepEqual((await read(toMp4.data)).types, ['video', 'audio'])
  const toMov = await convertFile(mp4(), { container: 'mov', requireVideo: true })
  assert.equal(toMov.name, 'clip.mov')
  assert.equal(toMov.type, 'video/quicktime')
  assert.equal((await read(toMov.data)).format, 'QuickTime File Format')
})

test('a fast trim copies whole key-frame groups', async () => {
  const out = await convertFile(mp4(), { container: 'same', trim: { start: 0.5, end: 1 }, requireVideo: true, suffix: 'trimmed' })
  const back = await read(out.data)
  assert.ok(back.duration > 0.45 && back.duration < 0.65, `about half a second, got ${back.duration}`)
})

test('trimPlan keeps exact cuts into WebM and MKV from starting early', () => {
  assert.equal(trimPlan({ start: 1, end: 2, exact: false, container: 'webm' }).copy.boundaryPolicy, undefined, 'fast keeps whole key-frame groups')
  assert.equal(trimPlan({ start: 1, end: 2, exact: true, container: 'webm' }).copy.boundaryPolicy, 'shrink')
  assert.equal(trimPlan({ start: 1, end: 2, exact: true, container: 'mkv' }).copy.boundaryPolicy, 'shrink')
  assert.equal(trimPlan({ start: 1, end: 2, exact: true, container: 'mp4' }).copy.boundaryPolicy, undefined, 'MP4 hides the lead-in with an edit list')
  const exact = trimPlan({ start: 1, end: 2, exact: true, container: 'mov' })
  assert.equal(exact.video.forceTranscode, true)
  assert.deepEqual(exact.trim, { start: 1, end: 2 })
  assert.equal(exact.copy.shiftTolerance, Infinity)
  assert.equal(trimPlan({ start: 1, end: 2, exact: false, container: 'mp4' }).video, undefined, 'fast copies the picture')
})

test('an exact WebM trim copies only the sound inside the range', async () => {
  // Node cannot re-encode the picture, so the copied sound of each plan is compared on its own.
  const sound = async (exact) => {
    const plan = { ...trimPlan({ start: 0.3, end: 0.9, exact, container: 'webm' }), video: { discard: true }, requireVideo: false, requireAudio: true }
    const out = await convertFile(webm(), plan)
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([out.data])) })
    try {
      const audio = await input.getPrimaryAudioTrack()
      return { first: await audio.getFirstTimestamp(), end: await audio.computeDuration() }
    } finally {
      input.dispose()
    }
  }
  // Whole packets reach 0.4 s back for the Opus decoder, and WebM moves the timeline to fit them.
  const wide = await sound(false)
  assert.ok(wide.end > 0.85, `the fast plan keeps the lead-in: ends at ${wide.end}`)
  const cut = await sound(true)
  assert.ok(cut.first >= 0 && cut.first < 0.03, `starts at the cut: ${cut.first}`)
  assert.ok(Math.abs(cut.end - 0.6) < 0.03, `0.6 s of sound: ends at ${cut.end}`)
})

test('shownSpan reads how long a fast trim really plays', async () => {
  // Key frames at 0 and 0.5 s: a cut at 0.3 s starts at 0. MP4 hides the 0.3 s before it; WebM cannot.
  for (const [file, container, expected] of [[mp4(), 'mp4', 0.6], [webm(), 'webm', 0.9]]) {
    const out = await convertFile(file, trimPlan({ start: 0.3, end: 0.9, exact: false, container }))
    const span = await shownSpan(out.data)
    assert.ok(Math.abs(span.end - span.start - expected) < 0.03, `${container}: ${span.end - span.start} s`)
  }
  assert.equal(await shownSpan(sineWav({ seconds: 0.1 })), null, 'no picture')
})

test('trimNote says when a fast trim starts early', () => {
  assert.equal(trimNote({ exact: true, early: 2, container: 'webm' }), '')
  assert.match(trimNote({ exact: false, early: 0.01, container: 'mp4' }), /some players show a moment before your chosen start/)
  assert.equal(
    trimNote({ exact: false, early: 2.5, container: 'webm' }),
    'This copy starts 2.5 s before your chosen start, at the key frame before it: WebM files cannot hide the frames in between. Choose Exact for a frame-accurate cut.',
  )
})

test('acceptedAacKbps falls back to the nearest rate the encoder takes', async () => {
  const windows = async kbps => kbps >= 96 && kbps <= 192 // Windows' AAC encoder
  assert.equal(await acceptedAacKbps(256, windows), 192)
  assert.equal(await acceptedAacKbps(128, windows), 128)
  assert.equal(await acceptedAacKbps(64, windows), 96, 'nothing lower is taken, so the next one up')
  assert.equal(await acceptedAacKbps(192, async () => false), 192, 'none is taken: keep the request so the usual message explains')
  // A shape and rate the tests below do not ask about: mediabunny remembers this "no".
  assert.equal(await aacAccepts({ channels: 2, sampleRate: 96000 })(128), false, 'Node has no AAC encoder')
})

test('aacAccepts counts the 48 kHz stereo shape mediabunny resamples to when the sound’s own is refused', async () => {
  // mediabunny remembers the encoder's answers for each setup, so this test asks only about
  // sample rates and bit rates that no other test in this file uses.
  const asked = []
  globalThis.AudioEncoder = class {
    static async isConfigSupported(config) {
      asked.push(`${config.numberOfChannels}ch ${config.sampleRate} Hz ${config.bitrate / 1000}k`)
      // An AAC encoder that takes only 44.1 or 48 kHz, up to two channels, 96 to 192 kbit/s.
      return { supported: [44100, 48000].includes(config.sampleRate) && config.numberOfChannels <= 2 && config.bitrate >= 96000 && config.bitrate <= 192000 }
    }
  }
  try {
    assert.equal(await aacAccepts({ channels: 1, sampleRate: 11025 })(160), true, 'refused at 11.025 kHz mono, taken at 48 kHz stereo')
    assert.equal(asked[0], '1ch 11025 Hz 160k', 'its own shape is asked first')
    assert.equal(asked.at(-1), '2ch 48000 Hz 160k', 'then, with its own shape refused at every rate, the shape it is resampled to')
    assert.ok(asked.slice(1, -1).every(a => a.startsWith('1ch 11025 Hz ')), asked.join(', '))
    assert.equal(await aacAccepts({ channels: 1, sampleRate: 11025 })(320), false, 'a rate the encoder takes in no shape')
    assert.equal(await acceptedAacKbps(320, aacAccepts({ channels: 6, sampleRate: 88200 })), 192, 'the nearest rate, in the shape it will be encoded in')
    asked.length = 0
    assert.equal(await aacAccepts({ channels: 1, sampleRate: 44100 })(96), true)
    assert.deepEqual(asked, ['1ch 44100 Hz 96k'], 'sound the encoder takes as it is asks nothing more')
  } finally {
    delete globalThis.AudioEncoder
  }
})

test('aacAccepts prefers a lower rate in the sound’s own shape to resampling it', async () => {
  // Sample rates here are used by no other test in this file (mediabunny remembers the answers).
  const asked = []
  globalThis.AudioEncoder = class {
    static async isConfigSupported(config) {
      asked.push(`${config.numberOfChannels}ch ${config.sampleRate} Hz ${config.bitrate / 1000}k`)
      // An encoder that takes 5.1 sound only up to 160 kbit/s and 32 kHz sound only up to 96, and stereo at 48 kHz up to 192.
      const most = config.numberOfChannels === 6 ? 160000 : config.sampleRate === 32000 ? 96000 : 192000
      return { supported: [32000, 44100, 48000].includes(config.sampleRate) && config.bitrate <= most }
    }
  }
  try {
    const surround = aacAccepts({ channels: 6, sampleRate: 44100 })
    assert.equal(await surround(192), false, 'not counted at 192 as stereo: 5.1 is taken at a lower rate')
    assert.equal(await acceptedAacKbps(192, surround), 160, 'the six channels are kept')
    assert.equal(await acceptedAacKbps(192, aacAccepts({ channels: 1, sampleRate: 32000 })), 96, 'the sample rate is kept')
    assert.ok(!asked.some(a => a.startsWith('2ch 48000')), `the resampled shape was never asked about: ${asked.join(', ')}`)
  } finally {
    delete globalThis.AudioEncoder
  }
})

test('jobs that need re-encoding fail with a plain message instead of dropping the picture', async () => {
  await assert.rejects(
    convertFile(mp4(), { container: 'same', video: { width: 16 }, requireVideo: true }),
    e => e instanceof VideoToolError && e.message === NO_VIDEO_CODECS,
  )
  await assert.rejects(
    convertFile(mp4(), { container: 'webm', requireVideo: true }),
    e => e instanceof VideoToolError && e.message === NO_VIDEO_CODECS,
    'MP4 (H.264) cannot go into WebM without re-encoding',
  )
})

test('lost sound becomes an explicit note, not a silent change', async () => {
  // MP4 keeps the picture by copying, but AAC sound cannot go into WebM without re-encoding.
  const out = await convertFile(mp4(), { container: 'mkv', audio: { codec: 'opus' }, requireVideo: true })
  assert.deepEqual(out.kept, { video: true, audio: false })
  assert.match(out.notes.join(' '), /no sound/)
})

test('files that are not media give a plain error', async () => {
  await assert.rejects(openInput(new File(['hello'], 'notes.txt')), /not in a format this tool can read/)
  assert.match(friendlyError(new Error('Array buffer allocation failed')), /ran out of memory/)
  assert.match(friendlyError(new Error('weird')), /could not be processed/)
  assert.equal(friendlyError(new VideoToolError('Exact words.')), 'Exact words.')
})

test('videoJob wraps planning, conversion and errors', async () => {
  const ok = await videoJob(mp4(), {}, async (info) => ({ container: 'same', audio: { discard: true }, requireVideo: true, suffix: 'x' }))
  assert.equal(ok.outputs[0].name, 'clip-x.mp4')
  assert.equal(ok.stats[0].label, 'Original')
  const planned = await videoJob(mp4(), {}, async () => ({ error: 'Plan says no.' }))
  assert.deepEqual(planned, { error: 'Plan says no.' })
  const early = await videoJob(mp4(), {}, async () => ({ result: { note: 'Nothing to do.' } }))
  assert.deepEqual(early, { note: 'Nothing to do.' })
  const bad = await videoJob(new File([sineWav({ seconds: 0.1 })], 'tone.wav'), {}, async () => ({ container: 'mp4', requireVideo: true }))
  assert.match(bad.error, /no video picture/)
  assert.deepEqual(await videoJob(null, {}, async () => ({})), { error: 'Add a video file.' })
})

test('stopping returns nothing', async () => {
  const controller = new AbortController()
  controller.abort()
  assert.deepEqual(await videoJob(mp4(), { signal: controller.signal }, async () => ({ container: 'same', requireVideo: true })), {})
})

test('sizeResult compares sizes', () => {
  const file = new File([new Uint8Array(1000)], 'a.mp4')
  const result = sizeResult(file, { name: 'a-x.mp4', data: new Uint8Array(250), type: 'video/mp4', notes: ['One.'] }, [], ['Two.'])
  assert.deepEqual(result.stats.map(s => s.value), ['1000 B', '250 B', '75%'])
  assert.equal(result.stats[2].label, 'Smaller by')
  assert.equal(result.note, 'One. Two.')
})
