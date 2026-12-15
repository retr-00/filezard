import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CONTAINERS, containerOfFormat, formatLabel, sameContainer, audioContainerForCodec, codecDetails, codecLabel,
  channelLabel, sampleRateLabel, languageLabel, stemOf, outputName, VIDEO_ACCEPT, MEDIA_ACCEPT,
} from './media-video-names.js'

test('containers know their video and audio-only file types', () => {
  assert.deepEqual(CONTAINERS.mp4.video, { ext: 'mp4', type: 'video/mp4' })
  assert.deepEqual(CONTAINERS.mp4.audio, { ext: 'm4a', type: 'audio/mp4' }, 'sound-only MP4 is an .m4a audio file')
  assert.deepEqual(CONTAINERS.mkv.audio, { ext: 'mka', type: 'audio/x-matroska' })
  assert.equal(CONTAINERS.wav.video, null)
  assert.equal(containerOfFormat('QuickTime File Format'), 'mov')
  assert.equal(containerOfFormat('MPEG Transport Stream'), 'ts')
  assert.equal(containerOfFormat('HTTP Live Streaming (HLS)'), null)
  assert.equal(formatLabel('Matroska'), 'Matroska (MKV)')
  assert.equal(formatLabel('MP4'), 'MP4')
  assert.equal(sameContainer('WebM'), 'webm')
  assert.equal(sameContainer('MP3'), 'mp4', 'a video job on an audio container falls back to MP4')
  assert.equal(sameContainer(undefined), 'mp4')
})

test('original sound goes into a container that holds its codec', () => {
  assert.equal(audioContainerForCodec('aac'), 'mp4')
  assert.equal(audioContainerForCodec('mp3'), 'mp3')
  assert.equal(audioContainerForCodec('opus'), 'ogg')
  assert.equal(audioContainerForCodec('vorbis'), 'ogg')
  assert.equal(audioContainerForCodec('flac'), 'flac')
  assert.equal(audioContainerForCodec('pcm-s16'), 'wav')
  assert.equal(audioContainerForCodec('ac3'), 'mkv')
  assert.equal(audioContainerForCodec(null), 'mkv')
})

test('codec strings become readable names', () => {
  assert.deepEqual(codecDetails('avc', 'avc1.640028'), { profile: 'High', level: '4.0' })
  assert.deepEqual(codecDetails('avc', 'avc1.42c00a'), { profile: 'Constrained Baseline', level: '1.0' })
  assert.deepEqual(codecDetails('avc', 'avc1.4d401f'), { profile: 'Main', level: '3.1' })
  assert.deepEqual(codecDetails('hevc', 'hvc1.1.6.L93.B0'), { profile: 'Main', level: '3.1' })
  assert.deepEqual(codecDetails('hevc', 'hev1.2.4.H150.B0'), { profile: 'Main 10', level: '5.0 (High tier)' })
  assert.deepEqual(codecDetails('vp9', 'vp09.00.10.08'), { profile: '0', level: '1.0', bitDepth: 8 })
  assert.deepEqual(codecDetails('av1', 'av01.0.08M.10'), { profile: 'Main', level: '4.0', bitDepth: 10 })
  assert.deepEqual(codecDetails('av1', 'av01.0.13M.08'), { profile: 'Main', level: '5.1', bitDepth: 8 })
  assert.deepEqual(codecDetails('aac', 'mp4a.40.5'), { type: 'HE-AAC' })
  assert.deepEqual(codecDetails('avc', 'garbage'), {})

  assert.equal(codecLabel('avc', 'avc1.640028'), 'H.264 (AVC), High profile, level 4.0')
  assert.equal(codecLabel('vp9', 'vp09.02.10.10'), 'VP9, profile 2, level 1.0, 10-bit')
  assert.equal(codecLabel('vp8', 'vp8'), 'VP8')
  assert.equal(codecLabel('aac', 'mp4a.40.2'), 'AAC-LC')
  assert.equal(codecLabel('aac', null), 'AAC')
  assert.equal(codecLabel('opus', 'opus'), 'Opus')
  assert.equal(codecLabel('eac3', 'ec-3'), 'Dolby Digital Plus (E-AC-3)')
  assert.equal(codecLabel('pcm-s16'), 'PCM 16-bit')
  assert.equal(codecLabel('pcm-f32be'), 'PCM 32-bit float big-endian')
  assert.equal(codecLabel('pcm-u8'), 'PCM 8-bit unsigned')
  assert.equal(codecLabel(null, 'xyz1'), 'Unknown (xyz1)')
  assert.equal(codecLabel(null), 'Unknown')
})

test('channels, sample rates and languages', () => {
  assert.equal(channelLabel(1), 'Mono')
  assert.equal(channelLabel(2), 'Stereo')
  assert.equal(channelLabel(6), '6 channels (5.1 surround)')
  assert.equal(channelLabel(4), '4 channels')
  assert.equal(sampleRateLabel(48000), '48 kHz')
  assert.equal(sampleRateLabel(44100), '44.1 kHz')
  assert.equal(sampleRateLabel(22050), '22.1 kHz')
  assert.equal(languageLabel('und'), '')
  assert.equal(languageLabel(''), '')
  assert.equal(languageLabel('eng'), 'English (eng)')
  assert.equal(languageLabel('zzz'), 'zzz', 'unknown codes are shown as they are')
})

test('output names keep the stem and replace unsafe characters', () => {
  assert.equal(stemOf('holiday.final.mov'), 'holiday.final')
  assert.equal(stemOf('C:\\videos\\clip.mp4'), 'clip')
  assert.equal(stemOf('.hidden'), '.hidden')
  assert.equal(stemOf(''), 'video')
  assert.equal(stemOf('a:b*c?.mp4'), 'a-b-c-')
  assert.equal(outputName('holiday.mov', 'trimmed', 'mp4'), 'holiday-trimmed.mp4')
  assert.equal(outputName('song', '', '.m4a'), 'song.m4a')
  assert.equal(outputName('Ünïcödé 🎬.webm', 'muted', 'webm'), 'Ünïcödé 🎬-muted.webm')
})

test('accept lists cover video and audio files', () => {
  for (const ext of ['.mp4', '.mov', '.webm', '.mkv', '.ts']) assert.ok(VIDEO_ACCEPT.split(',').includes(ext), ext)
  for (const ext of ['.mp3', '.wav', '.flac', '.m4a', '.ogg']) assert.ok(MEDIA_ACCEPT.split(',').includes(ext), ext)
  assert.ok(!VIDEO_ACCEPT.includes('.avi'), 'AVI cannot be read, so it is not offered')
})
