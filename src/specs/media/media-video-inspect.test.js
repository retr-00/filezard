import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues } from '../util.js'
import { mediaInspector, videoInspector, inspectMedia, reportRows, reportText, reportStats } from './media-video-inspect.js'
import { convertFile } from './media-video-engine.js'
import { MP4_CLIP, WEBM_CLIP, clipFile, sineWav } from './media-video-fixtures.js'

const mp4 = () => clipFile(MP4_CLIP, 'clip.mp4', 'video/mp4')
const rowValue = (rows, section, label) => rows.find(r => r[0] === section && r[1] === label)?.[2]

test('inspects an MP4: container, tags and both tracks', async () => {
  const report = await inspectMedia(mp4())
  assert.equal(report.format.label, 'MP4')
  assert.equal(report.format.mimeType, 'video/mp4; codecs="avc1.42c00a, mp4a.40.2"')
  assert.ok(Math.abs(report.duration - 1.024) < 0.001)
  assert.equal(report.tags.title, 'Fixture clip')
  assert.equal(report.tracks.length, 2)
  const [video, audio] = report.tracks
  assert.equal(video.codec, 'avc')
  assert.deepEqual([video.video.codedWidth, video.video.codedHeight, video.video.frameRate, video.video.constantFrameRate], [32, 24, 10, true])
  assert.equal(video.packets, 10, 'ten frames')
  assert.equal(audio.audio.sampleRate, 8000)
  assert.equal(audio.audio.channels, 1)
  assert.equal(video.decodable, false, 'Node has no WebCodecs decoder')
})

test('the table and text report read like a spec sheet', async () => {
  const report = await inspectMedia(mp4())
  const rows = reportRows(report)
  assert.ok(rows.every(r => r.length === 3 && r.every(c => typeof c === 'string')))
  assert.equal(rowValue(rows, 'General', 'Container'), 'MP4')
  assert.equal(rowValue(rows, 'General', 'Duration'), '0:01.024')
  assert.equal(rowValue(rows, 'General', 'Tracks'), '1 video, 1 audio')
  assert.equal(rowValue(rows, 'General', 'Title'), 'Fixture clip')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Codec'), 'H.264 (AVC), Constrained Baseline profile, level 1.0')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Resolution'), '32 × 24')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Aspect ratio'), '4:3')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Frame rate'), '10 fps')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Frames'), '10')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Rotation'), undefined, 'no rotation row when there is none')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'Codec'), 'AAC-LC')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'Channels'), 'Mono')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'Sample rate'), '8 kHz (8,000 Hz)')
  const text = reportText(report)
  assert.match(text, /^General\n {2}File name {19}clip\.mp4\n/, 'labels are padded into a column')
  assert.match(text, /\n\nVideo \(track 1\)\n {2}Codec {23}H\.264/)
  assert.ok(!/Starts at/.test(text), 'AAC priming (a negative start) is not reported')
  const stats = reportStats(report)
  assert.deepEqual(stats.map(s => s.label), ['Format', 'Duration', 'File size', 'Overall bit rate', 'Resolution', 'Frame rate', 'Video codec', 'Audio'])
  assert.equal(stats.find(s => s.label === 'Audio').value, 'AAC-LC, 8 kHz, mono')
  assert.equal(stats.find(s => s.label === 'Video codec').value, 'H.264 (AVC)')
})

test('rotation set by a flag is reported, with the shown size', async () => {
  const rotated = await convertFile(mp4(), { container: 'same', video: { rotate: 90 }, requireVideo: true })
  const rows = reportRows(await inspectMedia(clipFile(rotated.data, 'rotated.mp4')))
  assert.equal(rowValue(rows, 'Video (track 1)', 'Rotation'), '90° clockwise (set by a flag)')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Resolution'), '32 × 24')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Shown as'), '24 × 32')
  assert.equal(rowValue(rows, 'Video (track 1)', 'Aspect ratio'), '3:4')
})

test('inspects a WebM and a WAV', async () => {
  const webm = reportRows(await inspectMedia(clipFile(WEBM_CLIP, 'clip.webm')))
  assert.equal(rowValue(webm, 'General', 'Container'), 'WebM')
  assert.equal(rowValue(webm, 'Video (track 1)', 'Codec'), 'VP8')
  assert.equal(rowValue(webm, 'Audio (track 1)', 'Codec'), 'Opus')
  assert.equal(rowValue(webm, 'Audio (track 1)', 'Sample rate'), '48 kHz (48,000 Hz)')

  const wavFile = new File([sineWav({ seconds: 2, sampleRate: 44100, channels: 2 })], 'tone.wav', { type: 'audio/wav' })
  const report = await inspectMedia(wavFile)
  const rows = reportRows(report)
  assert.equal(rowValue(rows, 'General', 'Container'), 'WAV')
  assert.equal(rowValue(rows, 'General', 'Duration'), '0:02.000')
  assert.equal(rowValue(rows, 'General', 'Tracks'), '1 audio')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'Codec'), 'PCM 16-bit')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'Channels'), 'Stereo')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'Sample rate'), '44.1 kHz (44,100 Hz)')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'Bit rate'), '1.41 Mbit/s', '44,100 × 2 channels × 16 bits')
  assert.equal(rowValue(rows, 'Audio (track 1)', 'This browser can decode it'), 'Yes', 'PCM needs no WebCodecs')
  assert.deepEqual(reportStats(report).map(s => s.label), ['Format', 'Duration', 'File size', 'Overall bit rate', 'Audio'])
})

test('the file-shell spec gives stats, a table and a downloadable report', async () => {
  const result = await mediaInspector.run([mp4()], specValues(mediaInspector), {})
  assert.equal(result.error, undefined)
  assert.equal(result.table.columns.length, 3)
  assert.ok(result.table.rows.every(r => r.length === 3))
  assert.equal(result.textFilename, 'clip-media-info.txt')
  assert.match(result.text, /Fixture clip/)
  const json = await mediaInspector.run([mp4()], specValues(mediaInspector, { report: 'json' }), {})
  assert.equal(json.textFilename, 'clip-media-info.json')
  const parsed = JSON.parse(json.text)
  assert.equal(parsed.tracks[0].video.codedWidth, 32)
  assert.equal(parsed.format.name, 'MP4')
})

test('switching between the text and JSON report does not read the file again', async () => {
  const file = mp4()
  let reads = 0
  const progress = () => { reads++ }
  const text = await mediaInspector.run([file], specValues(mediaInspector), { progress })
  assert.ok(reads > 0)
  const before = reads
  const json = await mediaInspector.run([file], specValues(mediaInspector, { report: 'json' }), { progress })
  assert.equal(reads, before, 'the same File is measured once')
  assert.equal(JSON.parse(json.text).file.name, 'clip.mp4')
  assert.deepEqual(json.stats, text.stats)
  await mediaInspector.run([mp4()], specValues(mediaInspector), { progress })
  assert.ok(reads > before, 'a newly chosen file is read')
})

test('bad input gives plain errors', async () => {
  assert.match((await mediaInspector.run([new File(['plain text'], 'notes.txt')], specValues(mediaInspector), {})).error, /not in a format this tool can read/)
  assert.deepEqual(await mediaInspector.run([], specValues(mediaInspector), {}), { error: 'Add a video or audio file.' })
})

test('the video inspector is a preset with video wording', async () => {
  assert.equal(videoInspector.run, mediaInspector.run)
  assert.ok(!videoInspector.accept.includes('.mp3'))
  assert.match(videoInspector.dropLabel, /video/)
  assert.equal(videoInspector.auto, true)
  const result = await videoInspector.run([mp4()], specValues(videoInspector), {})
  assert.equal(result.stats[0].value, 'MP4')
})
