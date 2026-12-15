// The conversion specs in Node. Node has no WebCodecs, so copy-only jobs run for real and
// jobs that must re-encode return the plain "this browser cannot re-encode" message.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Input, BlobSource, ALL_FORMATS } from 'mediabunny'
import { specValues, visibleOptions, formatBytes } from '../util.js'
import { muteVideo, extractAudio, rotateVideo, resizeVideo, compressVideo, videoConverter } from './media-video-convert.js'
import { NO_VIDEO_CODECS } from './media-video-engine.js'
import { orientationPlan } from './media-video-math.js'
import { MP4_CLIP, WEBM_CLIP, clipFile, sineWav } from './media-video-fixtures.js'
import { convertFile, trimPlan } from './media-video-engine.js'
// mediabunny remembers what the encoders said for each setup. The tests below swap stand-in
// encoders to play different browsers, so they clear those answers (there is no public way to).
import { canEncodeAudioMemo, canEncodeVideoMemo } from '../../../node_modules/mediabunny/dist/modules/src/encode.js'

const forgetEncoderAnswers = () => { canEncodeAudioMemo.clear(); canEncodeVideoMemo.clear() }

const mp4 = () => clipFile(MP4_CLIP, 'clip.mp4', 'video/mp4')
const webm = () => clipFile(WEBM_CLIP, 'clip.webm', 'video/webm')
const wav = () => new File([sineWav({ seconds: 0.2 })], 'tone.wav', { type: 'audio/wav' })

async function tracksOf(data) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([data])) })
  const tracks = await input.getTracks()
  const video = await input.getPrimaryVideoTrack()
  return { format: (await input.getFormat()).name, types: tracks.map(t => t.type), rotation: video ? await video.getRotation() : null, flip: video ? await video.getFlip() : null }
}

test('orientationPlan turns a top-to-bottom mirror into a turn plus a mirror', () => {
  assert.deepEqual(orientationPlan('90', 'none'), { rotate: 90, flip: false })
  assert.deepEqual(orientationPlan('0', 'horizontal'), { rotate: 0, flip: true })
  assert.deepEqual(orientationPlan('0', 'vertical'), { rotate: 180, flip: true })
  assert.deepEqual(orientationPlan('270', 'vertical'), { rotate: 90, flip: true })
  assert.deepEqual(orientationPlan(-90, 'none'), { rotate: 270, flip: false })
})

test('Mute Video removes the sound and keeps the picture', async () => {
  const result = await muteVideo.run([mp4()], specValues(muteVideo), {})
  assert.equal(result.error, undefined)
  assert.equal(result.outputs[0].name, 'clip-muted.mp4')
  assert.deepEqual((await tracksOf(result.outputs[0].data)).types, ['video'])
  const webmResult = await muteVideo.run([webm()], specValues(muteVideo), {})
  assert.equal(webmResult.outputs[0].name, 'clip-muted.webm', 'stays WebM')
  assert.equal(webmResult.outputs[0].type, 'video/webm')
})

test('Mute Video explains files it cannot help with', async () => {
  const silent = await muteVideo.run([clipFile((await muteVideo.run([mp4()], specValues(muteVideo), {})).outputs[0].data, 'silent.mp4')], specValues(muteVideo), {})
  assert.match(silent.note, /no sound track/)
  assert.equal(silent.outputs, undefined)
  assert.match((await muteVideo.run([wav()], specValues(muteVideo), {})).error, /no video picture/)
  assert.match((await muteVideo.run([new File(['not a video'], 'x.mp4')], specValues(muteVideo), {})).error, /not in a format/)
})

test('Extract Audio keeps the original sound by default', async () => {
  const result = await extractAudio.run([mp4()], specValues(extractAudio), {})
  assert.equal(result.outputs[0].name, 'clip-audio.m4a')
  assert.equal(result.outputs[0].type, 'audio/mp4')
  assert.deepEqual((await tracksOf(result.outputs[0].data)).types, ['audio'])
  assert.equal(result.stats.find(s => s.label === 'Sound').value, 'AAC-LC (copied)')
  const opus = await extractAudio.run([webm()], specValues(extractAudio), {})
  assert.equal(opus.outputs[0].name, 'clip-audio.ogg')
  assert.equal((await tracksOf(opus.outputs[0].data)).format, 'Ogg')
})

test('Extract Audio shows the quality choice only for compressed formats', () => {
  assert.ok(!visibleOptions(extractAudio).some(o => o.key === 'bitrate'))
  assert.ok(visibleOptions(extractAudio, specValues(extractAudio, { format: 'm4a' })).some(o => o.key === 'bitrate'))
})

test('Extract Audio needs sound, and re-encoding needs WebCodecs', async () => {
  const silent = (await muteVideo.run([mp4()], specValues(muteVideo), {})).outputs[0].data
  assert.match((await extractAudio.run([clipFile(silent, 'silent.mp4')], specValues(extractAudio), {})).error, /no sound track/)
  assert.match((await extractAudio.run([mp4()], specValues(extractAudio, { format: 'wav' }), {})).error, /WebCodecs/)
})

test('Rotate Video uses the orientation flag for MP4 turns', async () => {
  const result = await rotateVideo.run([mp4()], specValues(rotateVideo), {})
  assert.equal(result.outputs[0].name, 'clip-rotated.mp4')
  const back = await tracksOf(result.outputs[0].data)
  assert.equal(back.rotation, 90)
  assert.equal(back.flip, false)
  assert.equal(result.stats.find(s => s.label === 'How').value, 'Orientation flag (no re-encoding)')
  const upsideDown = await rotateVideo.run([mp4()], specValues(rotateVideo, { rotate: '180' }), {})
  assert.equal((await tracksOf(upsideDown.outputs[0].data)).rotation, 180)
})

test('Rotate Video bakes mirrors into the pixels instead of relying on a mirror flag', async () => {
  // Node has no encoder, so a mirror (which must be re-encoded) gives the plain message
  // instead of a file that only carries a flag.
  for (const flip of ['horizontal', 'vertical']) {
    assert.equal((await rotateVideo.run([mp4()], specValues(rotateVideo, { rotate: '0', flip }), {})).error, NO_VIDEO_CODECS, flip)
    assert.equal((await rotateVideo.run([mp4()], specValues(rotateVideo, { rotate: '90', flip }), {})).error, NO_VIDEO_CODECS, `90° and ${flip}`)
  }
})

test('Rotate Video re-encodes WebM, or explains why it cannot', async () => {
  assert.equal((await rotateVideo.run([webm()], specValues(rotateVideo), {})).error, NO_VIDEO_CODECS)
  assert.equal((await rotateVideo.run([mp4()], specValues(rotateVideo, { bake: true }), {})).error, NO_VIDEO_CODECS)
  assert.match((await rotateVideo.run([mp4()], specValues(rotateVideo, { rotate: '0' }), {})).error, /Choose a turn/)
})

test('Resize Video plans sizes and needs WebCodecs to re-encode', async () => {
  // The clip is 32 × 24 (4:3), so 720p means 960 × 720.
  assert.match((await resizeVideo.run([mp4()], specValues(resizeVideo), {})).error, /32 × 24, smaller than 960 × 720.*Allow enlarging/)
  assert.equal((await resizeVideo.run([mp4()], specValues(resizeVideo, { upscale: true }), {})).error, NO_VIDEO_CODECS)
  assert.equal((await resizeVideo.run([mp4()], specValues(resizeVideo, { size: 'percent', percent: 50 }), {})).error, NO_VIDEO_CODECS)
  assert.match((await resizeVideo.run([mp4()], specValues(resizeVideo, { size: 'percent', percent: 100 }), {})).error, /already 32 × 24/)
  const shown = visibleOptions(resizeVideo, specValues(resizeVideo, { size: 'box' })).map(o => o.key)
  assert.ok(shown.includes('width') && shown.includes('height') && shown.includes('fit'))
  assert.ok(!visibleOptions(resizeVideo).some(o => o.key === 'fit'))
})

test('Compress Video checks the target and needs WebCodecs to re-encode', async () => {
  assert.equal((await compressVideo.run([mp4()], specValues(compressVideo), {})).error, NO_VIDEO_CODECS)
  assert.match((await compressVideo.run([mp4()], specValues(compressVideo, { mode: 'size', targetMb: 25 }), {})).error, /already 3\.\d+ KB, within 25 MB/)
  assert.match((await compressVideo.run([mp4()], specValues(compressVideo, { mode: 'size', targetMb: 0.5 }), {})).error, /within 0\.5 MB/)
  assert.ok(!visibleOptions(compressVideo).some(o => o.key === 'targetMb'))
  assert.ok(visibleOptions(compressVideo, specValues(compressVideo, { mode: 'size' })).some(o => o.key === 'targetMb'))
})

test('Video Converter copies streams that fit and explains when it must re-encode', async () => {
  // MP4 and MOV are made for players that need H.264 or HEVC and AAC, so Automatic re-encodes a
  // WebM's VP8 and Opus for them. Node (like a browser without WebCodecs) cannot, so they are
  // copied and the result says so, instead of quietly calling them a file for Apple apps.
  for (const format of ['mp4', 'mov']) {
    const out = await videoConverter.run([webm()], specValues(videoConverter, { format }), {})
    assert.equal(out.error, undefined, format)
    assert.equal(out.stats.find(s => s.label === 'Video').value, 'VP8 (copied)')
    assert.equal(out.stats.find(s => s.label === 'Sound').value, 'Opus (copied)')
    assert.match(out.note, new RegExp(`The picture is VP8, which QuickTime, iPhones and many TVs may not play in ${format.toUpperCase()} files\\. This browser cannot re-encode video, so it was copied as it is\\.`), format)
    assert.match(out.note, /The sound is Opus, which QuickTime, iPhones and many TVs may not play\. This browser cannot re-encode sound, so it was copied as it is\./, format)
  }
  // MKV is for any player that reads it: VP8 and Opus are copied.
  const toMkv = await videoConverter.run([webm()], specValues(videoConverter, { format: 'mkv' }), {})
  assert.equal(toMkv.outputs[0].name, 'clip.mkv')
  assert.deepEqual((await tracksOf(toMkv.outputs[0].data)).types, ['video', 'audio'])
  assert.equal(toMkv.stats.find(s => s.label === 'Video').value, 'VP8 (copied)')
  assert.equal(toMkv.stats.find(s => s.label === 'Sound').value, 'Opus (copied)')
  assert.equal(toMkv.note, undefined)
  // H.264 and AAC suit MOV: copied.
  const toMov = await videoConverter.run([mp4()], specValues(videoConverter, { format: 'mov' }), {})
  assert.equal(toMov.outputs[0].name, 'clip.mov')
  assert.equal(toMov.stats.find(s => s.label === 'Video').value, 'H.264 (AVC) (copied)')
  assert.equal(toMov.stats.find(s => s.label === 'Sound').value, 'AAC-LC (copied)')
  assert.equal(toMov.note, undefined)
  const again = await videoConverter.run([mp4()], specValues(videoConverter), {})
  assert.equal(again.outputs[0].name, 'clip-converted.mp4', 'a new name when the type does not change')
  assert.equal((await videoConverter.run([mp4()], specValues(videoConverter, { format: 'webm' }), {})).error, NO_VIDEO_CODECS)
  assert.equal((await videoConverter.run([mp4()], specValues(videoConverter, { codec: 'hevc' }), {})).error, NO_VIDEO_CODECS)
})

/** An MKV with the MP4 fixture's H.264 picture and the WebM fixture's Opus sound, made by copying packets. */
async function h264OpusMkv() {
  const { Input, Output, BufferSource, BufferTarget, MkvOutputFormat, EncodedVideoPacketSource, EncodedAudioPacketSource, EncodedPacketSink } = await import('mediabunny')
  const videoTrack = await new Input({ formats: ALL_FORMATS, source: new BufferSource(MP4_CLIP) }).getPrimaryVideoTrack()
  const audioTrack = await new Input({ formats: ALL_FORMATS, source: new BufferSource(WEBM_CLIP) }).getPrimaryAudioTrack()
  const output = new Output({ format: new MkvOutputFormat(), target: new BufferTarget() })
  const video = new EncodedVideoPacketSource('avc')
  const audio = new EncodedAudioPacketSource('opus')
  output.addVideoTrack(video)
  output.addAudioTrack(audio)
  await output.start()
  const packets = async track => { const list = []; for await (const p of new EncodedPacketSink(track).packets()) list.push(p); return list }
  const [vp, ap] = [await packets(videoTrack), await packets(audioTrack)]
  const [vc, ac] = [await videoTrack.getDecoderConfig(), await audioTrack.getDecoderConfig()]
  for (let v = 0, a = 0; v < vp.length || a < ap.length;) {
    if (a >= ap.length || (v < vp.length && vp[v].timestamp <= ap[a].timestamp)) await video.add(vp[v], v++ === 0 ? { decoderConfig: vc } : undefined)
    else await audio.add(ap[a], a++ === 0 ? { decoderConfig: ac } : undefined)
  }
  video.close()
  audio.close()
  await output.finalize()
  return clipFile(new Uint8Array(output.target.buffer), 'clip.mkv', 'video/x-matroska')
}

test('Video Converter re-encodes sound MP4 and MOV players cannot play, or says why it could not', async () => {
  const { converterAudioPlan } = await import('./media-video-convert.js')
  const values = (format, extra) => specValues(videoConverter, { format, ...extra })
  const opus = { codec: 'opus' }
  const toAac = converterAudioPlan(opus, values('mp4'), 192)
  assert.equal(toAac.codec, 'aac')
  assert.equal(toAac.forceTranscode, true)
  assert.equal(toAac.quality._bitrate, 192000)
  assert.equal(converterAudioPlan(opus, values('mov'), 160).codec, 'aac')
  assert.equal(converterAudioPlan({ codec: 'vorbis' }, values('mp4'), 128).codec, 'aac')
  assert.deepEqual(converterAudioPlan({ codec: 'aac' }, values('mp4'), 192), {}, 'AAC is copied')
  assert.deepEqual(converterAudioPlan({ codec: 'mp3' }, values('mov'), 192), {})
  assert.deepEqual(converterAudioPlan({ codec: 'pcm-s16' }, values('mov'), 192), {}, 'MOV players take PCM')
  assert.equal(converterAudioPlan({ codec: 'pcm-s16' }, values('mp4'), 192).codec, 'aac')
  assert.deepEqual(converterAudioPlan(opus, values('webm'), 192), {}, 'WebM keeps Opus')
  assert.deepEqual(converterAudioPlan(opus, values('mkv'), 192), {})
  assert.deepEqual(converterAudioPlan(opus, values('mp4'), null), {}, 'no AAC encoder: left to mediabunny (copied)')
  assert.equal(converterAudioPlan({ codec: 'aac' }, values('mp4', { reencode: true }), 192).codec, 'aac', 'always re-encode still makes AAC')
  assert.equal(converterAudioPlan(opus, values('webm', { reencode: true }), 192).forceTranscode, true)
  // Dolby sound plays in Apple apps and on TVs, and most browsers cannot decode it: copied.
  for (const codec of ['ac3', 'eac3']) {
    assert.deepEqual(converterAudioPlan({ codec }, values('mp4'), 192), {}, codec)
    assert.deepEqual(converterAudioPlan({ codec }, values('mov'), 192), {}, codec)
  }
  // Sound this browser cannot decode is copied, even when asked to always re-encode: re-encoding would lose it.
  assert.deepEqual(converterAudioPlan({ codec: 'dts' }, values('mp4'), null, 'decode'), {})
  assert.deepEqual(converterAudioPlan(opus, values('mp4', { reencode: true }), null, 'decode'), {})
  assert.deepEqual(converterAudioPlan(opus, values('mp4', { reencode: true }), null, 'no-codecs'), {})
  assert.equal(converterAudioPlan(opus, values('mp4', { reencode: true }), null, 'encode').forceTranscode, true, 'no AAC encoder: the best encoder there is')

  // In Node there are no codecs: the H.264 picture is copied and the Opus sound kept, with a note saying why.
  const file = await h264OpusMkv()
  for (const format of ['mp4', 'mov']) {
    const out = await videoConverter.run([file], values(format), {})
    assert.equal(out.error, undefined, format)
    assert.equal(out.stats.find(s => s.label === 'Video').value, 'H.264 (AVC) (copied)')
    assert.equal(out.stats.find(s => s.label === 'Sound').value, 'Opus (copied)')
    assert.match(out.note, /^The sound is Opus, which QuickTime, iPhones and many TVs may not play\. This browser cannot re-encode sound, so it was copied as it is\.$/, format)
  }
  // MKV takes Opus as it is: no note.
  assert.equal((await videoConverter.run([file], values('mkv'), {})).note, undefined)
})

test('Video Converter keeps sound it cannot decode, and names the real reason', async () => {
  // A browser with an AAC encoder but no decoder for this sound (AC-3 in Chrome, say): asking
  // mediabunny for AAC would drop the track. Stand-ins for WebCodecs audio make Node that browser.
  const file = await h264OpusMkv()
  const values = format => specValues(videoConverter, { format })
  const stub = ({ decodes, encodes }) => {
    forgetEncoderAnswers()
    globalThis.AudioDecoder = class { static async isConfigSupported() { return { supported: decodes } } }
    globalThis.AudioEncoder = class { static async isConfigSupported() { return { supported: encodes } } }
  }
  try {
    stub({ decodes: false, encodes: true })
    const undecodable = await videoConverter.run([file], values('mp4'), {})
    assert.equal(undecodable.error, undefined)
    assert.deepEqual((await tracksOf(undecodable.outputs[0].data)).types, ['video', 'audio'], 'the sound is kept')
    assert.equal(undecodable.stats.find(s => s.label === 'Sound').value, 'Opus (copied)')
    assert.match(undecodable.note, /The sound is Opus, which QuickTime, iPhones and many TVs may not play\. This browser cannot decode it, so it was copied as it is instead of being turned into AAC\./)
    stub({ decodes: true, encodes: false })
    const noAac = await videoConverter.run([file], values('mov'), {})
    assert.equal(noAac.stats.find(s => s.label === 'Sound').value, 'Opus (copied)')
    assert.match(noAac.note, /This browser cannot make AAC sound; Chrome or Edge on Windows or macOS, or Safari, can\./)
  } finally {
    delete globalThis.AudioDecoder
    delete globalThis.AudioEncoder
    forgetEncoderAnswers()
  }
})

test('reencodeBlocker and playbackNotes give the first reason that applies', async () => {
  const { reencodeBlocker, playbackNotes } = await import('./media-video-convert.js')
  const yes = async () => true
  const no = async () => false
  let asked = 0
  const counted = async () => { asked++; return true }
  assert.equal(await reencodeBlocker({ webcodecs: false, decodes: counted, encodes: counted }), 'no-codecs')
  assert.equal(asked, 0, 'nothing is probed without WebCodecs')
  assert.equal(await reencodeBlocker({ webcodecs: true, decodes: no, encodes: counted }), 'decode')
  assert.equal(asked, 0)
  assert.equal(await reencodeBlocker({ webcodecs: true, decodes: yes, encodes: no }), 'encode')
  assert.equal(await reencodeBlocker({ webcodecs: true, decodes: yes, encodes: yes }), '')
  const vp9 = { video: { codec: 'vp9' }, audio: { codec: 'aac' } }
  assert.deepEqual(playbackNotes('mkv', vp9), [], 'MKV makes no promise about players')
  assert.match(playbackNotes('mp4', vp9, { video: 'chosen' })[0], /^The picture is VP9, which QuickTime, iPhones and many TVs may not play in MP4 files\. Choose H\.264 for a file that plays almost everywhere\.$/)
  assert.match(playbackNotes('mov', { video: { codec: 'av1' }, audio: null }, { video: 'decode' })[0], /in MOV files\. This browser cannot decode it, so it was copied as it is instead of being turned into H\.264\./)
  assert.deepEqual(playbackNotes('mov', { video: { codec: 'prores' }, audio: { codec: 'eac3' } }), [], 'ProRes and E-AC-3 suit MOV')
})

test('Compress, Resize and Video Speed give an MP4 sound its players handle, as the converter does', async () => {
  const { wantsAac, playableSound, compressSound } = await import('./media-video-convert.js')
  // probe()'s sound facts. canEncodeAudio() remembers its answer for each encoder setup, so each
  // kind of browser below gets sound with a sample rate of its own.
  const sound = (codec, sampleRate, { decodes = true, bitrate = 96000 } = {}) => ({ codec, channels: 2, sampleRate, bitrate, track: { canDecode: async () => decodes } })
  const compress = extra => specValues(compressVideo, extra)

  // The rule: MP4 and MOV players need AAC or MP3 (MOV also PCM); re-encoded sound is made AAC too.
  for (const codec of ['opus', 'vorbis', 'flac']) {
    assert.equal(wantsAac({ codec }, 'mp4'), true, codec)
    assert.equal(wantsAac({ codec }, 'mov'), true, codec)
    for (const key of ['webm', 'mkv', 'ts']) assert.equal(wantsAac({ codec }, key), false, `${codec} into ${key}`)
  }
  assert.equal(wantsAac({ codec: 'aac' }, 'mp4'), false, 'AAC is copied')
  assert.equal(wantsAac({ codec: 'mp3' }, 'mp4'), false)
  assert.equal(wantsAac({ codec: 'aac' }, 'mp4', true), true, 'sound re-encoded anyway is made AAC')
  assert.equal(wantsAac({ codec: 'pcm-s16' }, 'mov'), false, 'MOV players take PCM')
  assert.equal(wantsAac({ codec: 'pcm-s16' }, 'mp4'), true)

  // Without WebCodecs (Node) nothing can become AAC: the tool keeps its own plan and the reason is kept for the note.
  assert.deepEqual(await playableSound(sound('opus', 48000), 'mp4'), { aac: null, kbps: null, why: 'no-codecs' })
  assert.deepEqual(await playableSound(sound('opus', 48000), 'webm'), { aac: null, kbps: null, why: '' }, 'WebM keeps Opus')
  assert.deepEqual(await playableSound(null, 'mp4'), { aac: null, kbps: null, why: '' }, 'no sound')

  const stub = ({ aacKbps }) => {
    forgetEncoderAnswers()
    globalThis.AudioDecoder = class { static async isConfigSupported() { return { supported: true } } }
    globalThis.AudioEncoder = class {
      static async isConfigSupported(config) { return { supported: /^mp4a/.test(config.codec) ? aacKbps(config.bitrate / 1000) : true } }
    }
  }
  try {
    // Chrome or Edge on Windows: AAC at 96 to 192 kbit/s only.
    stub({ aacKbps: k => k >= 96 && k <= 192 })
    const opus = sound('opus', 48000)
    const toMp4 = await playableSound(opus, 'mp4', { kbps: 192 })
    assert.equal(toMp4.aac.codec, 'aac')
    assert.equal(toMp4.aac.forceTranscode, true)
    assert.equal(toMp4.aac.quality._bitrate, 192000)
    assert.equal((await playableSound(opus, 'mov', { kbps: 256 })).kbps, 192, 'the nearest rate the encoder accepts')
    assert.equal((await playableSound(sound('aac', 48000), 'mp4', { reencode: true, kbps: 128 })).aac.quality._bitrate, 128000)
    assert.equal((await playableSound(sound('aac', 48000), 'mp4')).aac, null, 'AAC is copied')
    assert.equal((await playableSound(opus, 'webm')).aac, null)
    assert.equal((await playableSound(sound('flac', 48000, { decodes: false }), 'mp4')).why, 'decode', 'sound this browser cannot decode is not re-encoded')

    // Compress Video: "Keep" makes a WebM's Opus AAC in an MP4, and copies what already plays.
    const kept = await compressSound(opus, compress({ audio: 'keep' }))
    assert.equal(kept.audio.codec, 'aac')
    assert.equal(kept.bits, 128000, 'the size sums count the AAC rate')
    assert.equal(kept.note, '')
    assert.deepEqual((await compressSound(sound('aac', 48000), compress({ audio: 'keep' }))).audio, {}, 'AAC is copied')
    assert.equal((await compressSound(sound('aac', 48000), compress({ audio: 'keep' }))).bits, 96000, 'copied at its own rate')
    assert.deepEqual((await compressSound(opus, compress({ audio: 'keep', format: 'webm' }))).audio, {}, 'WebM keeps Opus')
    const aacToWebm = await compressSound(sound('aac', 48000), compress({ audio: 'keep', format: 'webm' }))
    assert.equal(aacToWebm.audio.codec, undefined, 'WebM picks its own codec')
    assert.equal(aacToWebm.audio.quality._bitrate, 128000)
    // A chosen rate is AAC in an MP4, at the nearest rate the encoder offers, and the result says so.
    const speech = await compressSound(opus, compress({ audio: '64' }))
    assert.equal(speech.audio.codec, 'aac')
    assert.equal(speech.audio.quality._bitrate, 96000)
    assert.equal(speech.bits, 96000)
    assert.equal(speech.note, 'This browser’s AAC encoder does not offer 64 kbit/s, so 96 kbit/s was used.')
    assert.equal((await compressSound(opus, compress({ audio: '128' }))).note, '')
    assert.equal((await compressSound(opus, compress({ audio: '64', format: 'webm' }))).audio.quality._bitrate, 64000, 'WebM: Opus at the chosen rate')
    assert.deepEqual(await compressSound(opus, compress({ audio: 'remove' })), { audio: { discard: true }, bits: 0, why: '', note: '' })

    // A browser with no AAC encoder (Firefox): kept sound is copied, re-encoded sound is left to
    // the encoder, and `why` lets the result say the sound may not play in Apple apps.
    stub({ aacKbps: () => false })
    const vorbis = sound('vorbis', 44100)
    assert.deepEqual(await playableSound(vorbis, 'mp4'), { aac: null, kbps: null, why: 'encode' })
    const copied = await compressSound(vorbis, compress({ audio: 'keep' }))
    assert.deepEqual(copied.audio, {})
    assert.equal(copied.why, 'encode')
    const reencoded = await compressSound(vorbis, compress({ audio: '128' }))
    assert.equal(reencoded.audio.codec, undefined)
    assert.equal(reencoded.why, 'encode')
  } finally {
    delete globalThis.AudioDecoder
    delete globalThis.AudioEncoder
    forgetEncoderAnswers()
  }
  const { playbackNotes } = await import('./media-video-convert.js')
  assert.match(playbackNotes('mp4', { audio: { codec: 'opus' } }, { audio: 'encode' })[0], /^The sound is Opus, which QuickTime, iPhones and many TVs may not play\. This browser cannot make AAC sound; /)

  // The tools still plan and fail plainly in Node, where the picture cannot be re-encoded.
  const { changeVideoSpeed } = await import('./media-video-convert.js')
  assert.equal((await resizeVideo.run([webm()], specValues(resizeVideo, { size: 'percent', percent: 50, upscale: true, format: 'mp4' }), {})).error, NO_VIDEO_CODECS)
  assert.equal((await changeVideoSpeed.run([webm()], specValues(changeVideoSpeed, { format: 'mp4' }), {})).error, NO_VIDEO_CODECS)
  assert.equal((await compressVideo.run([webm()], specValues(compressVideo, { audio: '64' }), {})).error, NO_VIDEO_CODECS)
})

test('the converter copies the picture only when the codec and any rotation flag fit', async () => {
  const { converterVideoPlan } = await import('./media-video-convert.js')
  const values = format => specValues(videoConverter, { format })
  const upright = { codec: 'avc', rotation: 0 }
  const phone = { codec: 'avc', rotation: 90 }
  assert.equal(converterVideoPlan(upright, values('mkv')).copy, true, 'H.264 fits MKV')
  assert.deepEqual(converterVideoPlan(upright, values('mkv')).options, {})
  assert.equal(converterVideoPlan(phone, values('mov')).copy, true, 'MOV keeps the rotation flag')
  // MKV cannot hold the flag: mediabunny re-encodes the picture upright, so it must not be reported as copied.
  const turned = converterVideoPlan(phone, values('mkv'))
  assert.equal(turned.copy, false)
  assert.equal(turned.options.forceTranscode, true)
  assert.match(turned.note, /re-encoded because MKV \(Matroska\) files cannot store the original’s rotation flag/)
  assert.equal(converterVideoPlan(upright, values('webm')).copy, false, 'H.264 does not fit WebM')
  assert.equal(converterVideoPlan(phone, values('webm')).note, '', 'a codec change re-encodes anyway')
  const hevc = converterVideoPlan(upright, specValues(videoConverter, { codec: 'hevc' }))
  assert.equal(hevc.copy, false)
  assert.equal(hevc.options.codec, 'hevc')
  assert.equal(converterVideoPlan(upright, specValues(videoConverter, { reencode: true })).copy, false)
  assert.equal(converterVideoPlan(upright, specValues(videoConverter, { reencode: true })).options.codec, 'avc', 'MP4 re-encodes to H.264')
  // MP4 and MOV keep only what their players play; anything else becomes H.264, or is copied
  // (with a note) when this browser cannot make H.264 from it.
  for (const codec of ['vp8', 'vp9', 'av1']) {
    for (const format of ['mp4', 'mov']) {
      const plan = converterVideoPlan({ codec, rotation: 0 }, values(format))
      assert.equal(plan.copy, false, `${codec} into ${format}`)
      assert.equal(plan.options.codec, 'avc', `${codec} into ${format}`)
      assert.equal(converterVideoPlan({ codec, rotation: 0 }, values(format), { canMakeH264: false }).copy, true, `${codec} into ${format} without H.264`)
    }
    assert.equal(converterVideoPlan({ codec, rotation: 0 }, values('mkv')).copy, true, `${codec} into MKV`)
  }
  assert.equal(converterVideoPlan({ codec: 'hevc', rotation: 0 }, values('mov')).copy, true, 'HEVC suits MOV')
  assert.equal(converterVideoPlan({ codec: 'prores', rotation: 0 }, values('mov')).copy, true, 'ProRes suits MOV')
  assert.equal(converterVideoPlan({ codec: 'prores', rotation: 0 }, values('mp4')).options.codec, 'avc', 'ProRes into MP4 becomes H.264 where it can')
  assert.equal(converterVideoPlan({ codec: 'vp8', rotation: 0 }, specValues(videoConverter, { reencode: true }), { canMakeH264: false }).copy, false, 'Always re-encode is not overridden')
  assert.equal(converterVideoPlan({ codec: 'vp8', rotation: 0 }, values('webm')).copy, true, 'VP8 suits WebM')
  assert.equal(converterVideoPlan({ codec: 'vp9', rotation: 0 }, specValues(videoConverter, { codec: 'vp9' })).copy, true, 'a chosen codec is kept')
  assert.equal(converterVideoPlan({ codec: 'avc', rotation: 0 }, values('webm')).options.codec, undefined, 'WebM picks its own codec')
})

test('the converter shows one codec list per format', () => {
  const keys = format => visibleOptions(videoConverter, specValues(videoConverter, { format })).map(o => o.key)
  assert.ok(keys('mp4').includes('codec') && !keys('mp4').includes('webmCodec'))
  assert.ok(keys('webm').includes('webmCodec') && !keys('webm').includes('codec'))
  assert.ok(keys('mov').includes('movCodec'))
})

test('every codec the converter offers can be held by the format it is offered for', async () => {
  const { containerCodecs } = await import('./media-video-engine.js')
  const offered = { codec: ['mp4', 'mkv'], movCodec: ['mov'], webmCodec: ['webm'] }
  for (const [key, formats] of Object.entries(offered)) {
    const codecs = videoConverter.options.find(o => o.key === key).choices.map(c => c.value).filter(v => v !== 'auto')
    assert.ok(codecs.length > 0, key)
    for (const format of formats) {
      for (const codec of codecs) assert.ok(containerCodecs(format).video.includes(codec), `${codec} in ${format}`)
      assert.ok(visibleOptions(videoConverter, specValues(videoConverter, { format })).some(o => o.key === key), `${key} is shown for ${format}`)
    }
  }
  assert.deepEqual(videoConverter.options.find(o => o.key === 'format').choices.map(c => c.value), ['mp4', 'webm', 'mov', 'mkv'], 'each format has a codec list above')
})

test('Video Speed numbers its sound samples one after another', async () => {
  const { AudioSample } = await import('mediabunny')
  const { soundSpeedProcessor } = await import('./media-video-convert.js')
  const rate = 8000
  const piece = (index) => {
    const frames = 800
    const data = new Float32Array(frames * 2)
    for (let i = 0; i < frames; i++) {
      const v = 0.5 * Math.sin((2 * Math.PI * 200 * (index * frames + i)) / rate)
      data[i] = v
      data[frames + i] = v / 2
    }
    return new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: rate, timestamp: index * frames / rate })
  }
  for (const mode of ['tape', 'pitch']) {
    const process = soundSpeedProcessor(mode, 2)
    const out = []
    for (let i = 0; i < 10; i++) {
      const result = process(piece(i))
      if (result) out.push(result)
    }
    assert.ok(out.length > 0, mode)
    let expected = 0
    for (const s of out) {
      assert.ok(Math.abs(s.timestamp - expected) < 1e-9, `${mode}: no gap or overlap at ${s.timestamp}`)
      assert.equal(s.sampleRate, rate)
      assert.equal(s.numberOfChannels, 2)
      expected += s.numberOfFrames / rate
    }
    // 1 second of sound at double speed lasts about half a second (the stretcher holds back its last window).
    assert.ok(expected > 0.43 && expected <= 0.5, `${mode}: ${expected} s`)
  }
})

test('Video Speed retimes frames, and above 60 fps drops frames instead of stacking them', async () => {
  const { speedFrameProcessor } = await import('./media-video-convert.js')
  const frame = (timestamp, duration) => ({
    timestamp, duration,
    setTimestamp(t) { this.timestamp = t },
    setDuration(d) { this.duration = d },
  })
  const half = speedFrameProcessor(0.5)
  const slow = half(frame(1, 0.1))
  assert.deepEqual([slow.timestamp, slow.duration], [2, 0.2], 'half speed doubles times and lengths')
  // 30 fps at 4× would be 120 fps: every second frame is dropped, the rest sit 1/60 s apart.
  const fast = speedFrameProcessor(4, 60)
  const out = Array.from({ length: 8 }, (_, k) => fast(frame(k / 30, 1 / 30)))
  assert.deepEqual(out.map(f => (f ? Math.round(f.timestamp * 60) : null)), [0, null, 1, null, 2, null, 3, null])
  assert.ok(out.filter(Boolean).every(f => Math.abs(f.duration - 1 / 60) < 1e-12))
})

test('Video Speed checks the speed and needs WebCodecs to re-encode', async () => {
  const { changeVideoSpeed } = await import('./media-video-convert.js')
  assert.equal((await changeVideoSpeed.run([mp4()], specValues(changeVideoSpeed), {})).error, NO_VIDEO_CODECS)
  assert.match((await changeVideoSpeed.run([mp4()], specValues(changeVideoSpeed, { speed: 'custom', customSpeed: 1 }), {})).error, /other than 1×/)
  assert.ok(!visibleOptions(changeVideoSpeed).some(o => o.key === 'customSpeed'))
  assert.ok(visibleOptions(changeVideoSpeed, specValues(changeVideoSpeed, { speed: 'custom' })).some(o => o.key === 'customSpeed'))
})

// ── What only a browser with codecs runs into ─────────────────────────────────

/**
 * Runs `job` while recording what the tool asks mediabunny for and what mediabunny makes of it,
 * before anything is decoded: [{ video, audio (the options), used, lost (track types and reasons) }].
 */
async function watchingConversions(job) {
  const { Conversion } = await import('mediabunny')
  const init = Conversion.init
  const seen = []
  Conversion.init = async (options) => {
    const conversion = await init.call(Conversion, options)
    seen.push({
      video: options.video, audio: options.audio,
      used: conversion.utilizedTracks.map(t => t.type), lost: conversion.discardedTracks.map(d => `${d.track.type}: ${d.reason}`),
    })
    return conversion
  }
  try { return { out: await job(), seen } } finally { Conversion.init = init }
}

test('the converter gives H.264 and HEVC an even size, so odd-sized videos are not refused', async () => {
  const { converterVideoPlan } = await import('./media-video-convert.js')
  const values = extra => specValues(videoConverter, extra)
  const tab = { codec: 'vp9', rotation: 0, width: 1535, height: 863 } // a browser tab recording
  const plan = converterVideoPlan(tab, values({ format: 'mp4' }))
  assert.equal(plan.copy, false)
  assert.equal(plan.options.codec, 'avc')
  assert.deepEqual([plan.options.width, plan.options.height, plan.options.fit], [1536, 864, 'fill'])
  assert.equal(plan.note, 'H.264 video needs an even width and height, so the picture was stretched by one pixel from 1535 × 863 to 1536 × 864.')
  const oneSide = converterVideoPlan({ codec: 'vp8', rotation: 0, width: 640, height: 361 }, values({ format: 'mov' })).options
  assert.deepEqual([oneSide.width, oneSide.height], [640, 362], 'only the odd side changes')
  const hevc = converterVideoPlan({ codec: 'avc', rotation: 0, width: 33, height: 25 }, values({ format: 'mkv', codec: 'hevc' }))
  assert.deepEqual([hevc.options.codec, hevc.options.width, hevc.options.height], ['hevc', 34, 26])
  assert.match(hevc.note, /^H\.265 \(HEVC\) video needs an even width and height/)
  // A phone clip filmed upright and stored on its side: sizes are the picture's as it is shown.
  const phone = converterVideoPlan({ codec: 'avc', rotation: 90, width: 1079, height: 1920 }, values({ format: 'mkv', codec: 'avc' }))
  assert.deepEqual([phone.options.width, phone.options.height], [1080, 1920])
  assert.match(phone.note, /cannot store the original’s rotation flag; the turn is now part of the picture\. H\.264 video needs an even width/)
  // Nothing changes for even sizes, for codecs that take odd sizes, or for a picture that is copied.
  for (const [video, extra, why] of [
    [{ codec: 'vp9', rotation: 0, width: 1920, height: 1080 }, { format: 'mp4' }, 'even'],
    [{ codec: 'avc', rotation: 0, width: 33, height: 25 }, { format: 'webm' }, 'WebM (VP9)'],
    [{ codec: 'avc', rotation: 0, width: 33, height: 25 }, { format: 'mp4', codec: 'av1' }, 'AV1'],
    [{ codec: 'avc', rotation: 0, width: 33, height: 25 }, { format: 'mp4' }, 'copied'],
    [{ codec: 'vp8', rotation: 0 }, { format: 'mp4' }, 'size unknown'],
  ]) {
    const { options, note } = converterVideoPlan(video, values(extra))
    assert.equal(options.width, undefined, why)
    assert.equal(options.fit, undefined, why)
    assert.equal(note, '', why)
  }

  // The WebM fixture with its width set to 33 (the PixelWidth element: B0 81 20), in a stand-in
  // browser that decodes and encodes whatever it is asked, as Chrome does for VP8 and H.264.
  const odd = Uint8Array.from(WEBM_CLIP)
  const at = odd.findIndex((b, i) => b === 0xB0 && odd[i + 1] === 0x81 && odd[i + 2] === 0x20)
  odd[at + 2] = 33
  const file = clipFile(odd, 'tab.webm', 'video/webm')
  const supported = class { static async isConfigSupported(config) { return { supported: true, config } } }
  forgetEncoderAnswers()
  Object.assign(globalThis, { VideoDecoder: supported, VideoEncoder: supported, AudioDecoder: supported, AudioEncoder: supported })
  try {
    for (const extra of [{ format: 'mp4' }, { format: 'mov' }, { format: 'mp4', codec: 'hevc' }]) {
      const { out, seen } = await watchingConversions(() => videoConverter.run([file], values(extra), {}))
      assert.deepEqual([seen[0].video.width, seen[0].video.height], [34, 24], JSON.stringify(extra))
      assert.deepEqual(seen[0].lost, [], 'mediabunny takes the picture')
      assert.deepEqual(seen[0].used, ['video', 'audio'])
      // The stand-in cannot really decode, so the job stops later; it must not stop at "cannot encode".
      assert.doesNotMatch(out.error || '', /cannot encode/)
    }
    // Without the even size mediabunny refuses the picture, which the tool reported as "This browser cannot encode video as H.264".
    const { Input: In, Output, Conversion, BufferTarget, Mp4OutputFormat, Quality } = await import('mediabunny')
    const bare = await Conversion.init({
      input: new In({ formats: ALL_FORMATS, source: new BlobSource(file) }), output: new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() }),
      video: { codec: 'avc', quality: new Quality('high'), forceTranscode: true }, audio: { discard: true }, showWarnings: false,
    })
    assert.deepEqual(bare.discardedTracks.filter(d => d.track.type === 'video').map(d => d.reason), ['no_encodable_target_codec'])
  } finally {
    for (const name of ['VideoDecoder', 'VideoEncoder', 'AudioDecoder', 'AudioEncoder']) delete globalThis[name]
    forgetEncoderAnswers()
  }
})

/** An MKV with the MP4 fixture's H.264 picture and one second of 16-bit PCM sound. */
async function h264PcmMkv(sampleRate, channels) {
  const { Input: In, Output, BufferSource, BufferTarget, MkvOutputFormat, EncodedVideoPacketSource, EncodedAudioPacketSource, EncodedPacketSink, EncodedPacket } = await import('mediabunny')
  const videoTrack = await new In({ formats: ALL_FORMATS, source: new BufferSource(MP4_CLIP) }).getPrimaryVideoTrack()
  const output = new Output({ format: new MkvOutputFormat(), target: new BufferTarget() })
  const video = new EncodedVideoPacketSource('avc')
  const audio = new EncodedAudioPacketSource('pcm-s16')
  output.addVideoTrack(video)
  output.addAudioTrack(audio)
  await output.start()
  let first = true
  for await (const packet of new EncodedPacketSink(videoTrack).packets()) {
    await video.add(packet, first ? { decoderConfig: await videoTrack.getDecoderConfig() } : undefined)
    first = false
  }
  const frames = sampleRate / 10
  for (let i = 0; i < 10; i++) {
    const pcm = new Int16Array(frames * channels)
    for (let k = 0; k < frames; k++) pcm.fill(Math.round(8000 * Math.sin(2 * Math.PI * 440 * (i * frames + k) / sampleRate)), k * channels, (k + 1) * channels)
    await audio.add(new EncodedPacket(new Uint8Array(pcm.buffer), 'key', i / 10, 0.1), i ? undefined : { decoderConfig: { codec: 'pcm-s16', numberOfChannels: channels, sampleRate } })
  }
  video.close()
  audio.close()
  await output.finalize()
  return clipFile(new Uint8Array(output.target.buffer), 'old.mkv', 'video/x-matroska')
}

test('sound in a shape the AAC encoder refuses is resampled to AAC, not left as it is', async () => {
  const { aacSupport, playableSound } = await import('./media-video-convert.js')
  const sound = (codec, sampleRate, channels = 2) => ({ codec, channels, sampleRate, track: { canDecode: async () => true } })
  const stub = (aac) => {
    forgetEncoderAnswers()
    globalThis.AudioDecoder = class { static async isConfigSupported() { return { supported: true } } }
    globalThis.AudioEncoder = class { static async isConfigSupported(config) { return { supported: /^mp4a/.test(config.codec) ? aac(config) : true } } }
  }
  try {
    // An AAC encoder that takes only 44.1 or 48 kHz, one or two channels, 96 to 192 kbit/s.
    stub(c => [44100, 48000].includes(c.sampleRate) && c.numberOfChannels <= 2 && c.bitrate >= 96000 && c.bitrate <= 192000)
    assert.deepEqual(await aacSupport(sound('vorbis', 44100), 192), { kbps: 192, why: '' }, 'its own shape is taken')
    // 22.05 kHz, 32 kHz, 96 kHz and 7.1 sound are refused as they are; asked for AAC, mediabunny makes them 48 kHz stereo.
    assert.deepEqual(await aacSupport(sound('vorbis', 22050, 1), 192), { kbps: 192, why: '' })
    assert.deepEqual(await aacSupport(sound('pcm-s16', 32000), 128), { kbps: 128, why: '' })
    assert.deepEqual(await aacSupport(sound('flac', 96000), 256), { kbps: 192, why: '' }, 'at the nearest rate the encoder takes')
    assert.deepEqual(await aacSupport(sound('opus', 48000, 8), 192), { kbps: 192, why: '' })
    assert.equal((await playableSound(sound('vorbis', 22050, 1), 'mp4', { kbps: 128 })).aac.codec, 'aac')
    // The whole tool: old 22.05 kHz mono PCM sound into an MP4 is asked for as AAC, and mediabunny takes it.
    const { seen } = await watchingConversions(async () => videoConverter.run([await h264PcmMkv(22050, 1)], specValues(videoConverter, { format: 'mp4' }), {}))
    assert.equal(seen[0].audio.codec, 'aac')
    assert.equal(seen[0].audio.quality._bitrate, 192000)
    assert.deepEqual(seen[0].used, ['video', 'audio'])
    assert.deepEqual(seen[0].lost, [])
    // No AAC encoder in any shape (Firefox): still reported as such, and the sound is copied.
    stub(() => false)
    assert.deepEqual(await aacSupport(sound('vorbis', 22050, 1), 192), { kbps: null, why: 'encode' })
    const copied = await videoConverter.run([await h264PcmMkv(22050, 1)], specValues(videoConverter, { format: 'mp4' }), {})
    assert.equal(copied.stats.find(s => s.label === 'Sound').value, 'PCM 16-bit (copied)')
    assert.match(copied.note, /The sound is PCM 16-bit, which QuickTime, iPhones and many TVs may not play\. This browser cannot make AAC sound;/)
  } finally {
    delete globalThis.AudioDecoder
    delete globalThis.AudioEncoder
    forgetEncoderAnswers()
  }
})

test('an MPEG-TS picture copied into an MKV gets the form Matroska holds', async () => {
  const { Input: In, Output, Conversion, BufferSource, BufferTarget, MpegTsOutputFormat, EncodedPacketSink } = await import('mediabunny')
  // The MP4 fixture as a camcorder or TV recording: H.264 between start codes, AAC in ADTS frames.
  const tsOutput = new Output({ format: new MpegTsOutputFormat(), target: new BufferTarget() })
  await (await Conversion.init({ input: new In({ formats: ALL_FORMATS, source: new BufferSource(MP4_CLIP) }), output: tsOutput, copy: { shiftTolerance: Infinity }, showWarnings: false })).execute()
  const ts = clipFile(new Uint8Array(tsOutput.target.buffer), 'cam.ts', 'video/mp2t')
  const picture = async (data) => {
    const input = new In({ formats: ALL_FORMATS, source: new BufferSource(data) })
    const track = await input.getPrimaryVideoTrack()
    const sink = new EncodedPacketSink(track)
    const first = await sink.getFirstPacket()
    let packets = 0
    for await (const packet of sink.packets()) packets += packet ? 1 : 0
    const sound = new EncodedPacketSink(await input.getPrimaryAudioTrack())
    let soundPackets = 0
    for await (const packet of sound.packets()) soundPackets += packet ? 1 : 0
    return {
      parameterSets: !!(await track.getDecoderConfig()).description,
      startCode: first.data[0] === 0 && first.data[1] === 0 && (first.data[2] === 1 || (first.data[2] === 0 && first.data[3] === 1)),
      packets, soundPackets,
    }
  }
  assert.deepEqual(await picture(new Uint8Array(await ts.arrayBuffer())), { parameterSets: false, startCode: true, packets: 10, soundPackets: 9 }, 'the TS carries its parameter sets inline')

  const { out, seen } = await watchingConversions(() => videoConverter.run([ts], specValues(videoConverter, { format: 'mkv' }), {}))
  assert.equal(out.error, undefined)
  assert.equal(out.outputs[0].name, 'cam.mkv')
  assert.equal(out.outputs[0].type, 'video/x-matroska')
  assert.equal((await tracksOf(out.outputs[0].data)).format, 'Matroska')
  assert.deepEqual(await picture(out.outputs[0].data), { parameterSets: true, startCode: false, packets: 10, soundPackets: 9 })
  assert.equal(out.stats.find(s => s.label === 'Video').value, 'H.264 (AVC) (copied)')
  assert.equal(out.stats.find(s => s.label === 'Sound').value, 'AAC-LC (copied)')
  assert.equal(out.stats.find(s => s.label === 'Original').value, formatBytes(ts.size), 'sizes compare with the file that was dropped')
  assert.equal(seen.length, 2, 'copied by way of an MP4')
  // MP4 and MOV writers convert the picture themselves, and an MP4's picture already suits MKV: one pass.
  const toMp4 = await watchingConversions(() => videoConverter.run([ts], specValues(videoConverter, { format: 'mp4' }), {}))
  assert.equal(toMp4.seen.length, 1)
  assert.deepEqual(await picture(toMp4.out.outputs[0].data), { parameterSets: true, startCode: false, packets: 10, soundPackets: 9 })
  assert.equal((await watchingConversions(() => videoConverter.run([mp4()], specValues(videoConverter, { format: 'mkv' }), {}))).seen.length, 1)
  // Stopping during either pass gives no result.
  const stopper = new AbortController()
  const stopped = await videoConverter.run([ts], specValues(videoConverter, { format: 'mkv' }), { signal: stopper.signal, progress: (fraction) => { if (fraction >= 0.5) stopper.abort() } })
  assert.deepEqual(stopped, {})
  const fractions = []
  await videoConverter.run([ts], specValues(videoConverter, { format: 'mkv' }), { progress: fraction => fractions.push(fraction) })
  assert.ok(fractions.every((f, i) => f >= 0 && f <= 1 && (i === 0 || f >= fractions[i - 1])), 'progress only moves forward across the two passes')
})

// ── Tags ──────────────────────────────────────────────────────────────────────

const GPS = '+48.8583+002.2945/'
// What a phone and an editing app leave in a clip: an Android-style location and camera, a title, a comment and a date.
const PHONE_TAGS = {
  title: 'Garden clip', comment: 'home - back garden', artist: 'Jo Bloggs', date: new Date(Date.UTC(2026, 10, 30)),
  raw: { '\u00a9xyz': GPS, '\u00a9mak': 'Google', '\u00a9mod': 'Pixel 9 Pro' },
}

/** A copy of a fixture carrying `tags`, written by mediabunny (both tracks copied as they are). */
async function taggedClip(bytes, format, tags, name, type) {
  const { Output, Conversion, BufferSource, BufferTarget, Mp4OutputFormat, WebMOutputFormat } = await import('mediabunny')
  const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(bytes) })
  const output = new Output({ format: format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target: new BufferTarget() })
  // Opus is copied only when its pre-skip may shift the start a little, as the tools allow too.
  await (await Conversion.init({ input, output, tags, copy: { shiftTolerance: Infinity }, showWarnings: false })).execute()
  const data = new Uint8Array(output.target.buffer)
  assert.deepEqual((await tracksOf(data)).types, ['video', 'audio'], 'the tagged copy keeps both tracks')
  return clipFile(data, name, type)
}

async function tagsOf(data) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(new Blob([data])) })
  try { return await input.getMetadataTags() } finally { input.dispose() }
}

const holds = (data, text) => Buffer.from(data).includes(Buffer.from(text, 'utf8'))

test('the video tools leave the original tags (location, camera, title, date) out of the new file', async () => {
  const phone = await taggedClip(MP4_CLIP, 'mp4', PHONE_TAGS, 'PXL_20261130.mp4', 'video/mp4')
  const before = await tagsOf(new Uint8Array(await phone.arrayBuffer()))
  assert.equal(before.raw['\u00a9xyz'], GPS, 'the input carries a location')
  assert.equal(before.raw['\u00a9mod'], 'Pixel 9 Pro')
  assert.equal(before.title, 'Garden clip')
  const outputs = {
    'Mute': (await muteVideo.run([phone], specValues(muteVideo), {})).outputs[0].data,
    'Rotate (flag only)': (await rotateVideo.run([phone], specValues(rotateVideo), {})).outputs[0].data,
    'Convert to MP4': (await videoConverter.run([phone], specValues(videoConverter), {})).outputs[0].data,
    'Convert to MOV': (await videoConverter.run([phone], specValues(videoConverter, { format: 'mov' }), {})).outputs[0].data,
    'Convert to MKV': (await videoConverter.run([phone], specValues(videoConverter, { format: 'mkv' }), {})).outputs[0].data,
    'Extract audio (original)': (await extractAudio.run([phone], specValues(extractAudio), {})).outputs[0].data,
    'Trim (fast)': (await convertFile(phone, trimPlan({ start: 0.5, end: 1, exact: false, container: 'mp4' }))).data,
  }
  for (const [tool, data] of Object.entries(outputs)) {
    const tags = await tagsOf(data)
    for (const key of ['title', 'comment', 'artist', 'date']) assert.equal(tags[key], undefined, `${tool}: ${key}`)
    for (const key of Object.keys(PHONE_TAGS.raw)) assert.equal(tags.raw?.[key], undefined, `${tool}: ${key}`)
    for (const text of [GPS, 'Pixel 9 Pro', 'Google', 'Garden clip', 'back garden', 'Jo Bloggs']) assert.ok(!holds(data, text), `${tool} still holds "${text}"`)
  }

  const webmTags = { title: 'Garden clip', comment: 'home - back garden', date: new Date(Date.UTC(2026, 10, 30)), raw: { LOCATION: GPS } }
  const webmPhone = await taggedClip(WEBM_CLIP, 'webm', webmTags, 'clip.webm', 'video/webm')
  assert.equal((await tagsOf(new Uint8Array(await webmPhone.arrayBuffer()))).raw.LOCATION, GPS)
  const muted = (await muteVideo.run([webmPhone], specValues(muteVideo), {})).outputs[0].data
  assert.ok(!holds(muted, GPS) && !holds(muted, 'Garden clip'), 'WebM mute keeps no tags')
  assert.match(muteVideo.notes.join(' '), /leaves out the original’s tags, such as its title, recording date, location and camera model/)
})

test('Video Converter keeps the tags only when asked', async () => {
  const phone = await taggedClip(MP4_CLIP, 'mp4', PHONE_TAGS, 'PXL_20261130.mp4', 'video/mp4')
  assert.equal(specValues(videoConverter).keepTags, false, 'off by default')
  const kept = await videoConverter.run([phone], specValues(videoConverter, { keepTags: true }), {})
  const tags = await tagsOf(kept.outputs[0].data)
  assert.equal(tags.title, 'Garden clip')
  assert.equal(tags.raw['\u00a9xyz'], GPS, 'the same file type keeps raw tags such as the location')
})
