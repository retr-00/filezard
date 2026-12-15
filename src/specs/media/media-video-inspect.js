// Media Inspector (file shell): container, codecs, length, resolution, frame rate, bit
// rates, channels, sample rate, tracks and tags of a video or audio file. Reads the
// file with mediabunny, which parses containers in JavaScript, so it works in every
// browser and in Node tests; only the "can this browser decode it" line needs WebCodecs.
import { openInput, friendlyError } from './media-video-engine.js'
import { MEDIA_ACCEPT, VIDEO_ACCEPT, formatLabel, codecLabel, channelLabel, sampleRateLabel, languageLabel, stemOf } from './media-video-names.js'
import { aspectLabel, formatFps, formatBitrate, sizeLabel } from './media-video-math.js'
import { formatTime } from './media-video-time.js'
import { formatBytes, formatNumber, preset } from '../util.js'

const TYPE_NAMES = { video: 'Video', audio: 'Audio', subtitle: 'Subtitles' }

const text = v => (typeof v === 'string' && v.trim() ? v.trim() : null)
const isoDate = d => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString().replace('.000Z', 'Z') : null)

/** Writing application and camera details from the raw tags of MP4, MKV, Ogg and MP3 files. */
function rawDetails(raw = {}) {
  const first = (...keys) => keys.map(k => text(raw[k])).find(Boolean) || null
  return {
    encoder: first('©too', 'ENCODER', 'encoder', 'TSSE', 'com.apple.quicktime.software', 'WRITING_APP'),
    make: first('com.apple.quicktime.make', '©mak'),
    model: first('com.apple.quicktime.model', '©mod'),
    location: first('com.apple.quicktime.location.ISO6709', '©xyz', 'location'),
  }
}

/**
 * Everything the inspector reports, as plain data (also the JSON report).
 * progress(fraction, label) and signal are the file shell's.
 */
export async function inspectMedia(file, { progress, signal } = {}) {
  const input = await openInput(file)
  try {
    progress?.(0.05, 'Reading the container')
    const format = await input.getFormat()
    const tracks = await input.getTracks()
    const duration = await input.computeDuration()
    const start = await input.getFirstTimestamp().catch(() => 0)
    const tags = await input.getMetadataTags().catch(() => ({}))
    const mimeType = await input.getMimeType().catch(() => format.mimeType)
    const report = {
      file: { name: file.name, size: file.size },
      format: { name: format.name, label: formatLabel(format.name), mimeType },
      duration,
      startTime: start,
      overallBitrate: duration > 0 ? file.size * 8 / duration : null,
      tags: {
        title: text(tags.title), artist: text(tags.artist), album: text(tags.album), genre: text(tags.genre),
        date: isoDate(tags.date), comment: text(tags.comment) || text(tags.description),
        creationTime: isoDate(tags.creationTime), coverImages: tags.images?.length || 0,
        ...rawDetails(tags.raw),
      },
      tracks: [],
    }
    for (let i = 0; i < tracks.length; i++) {
      if (signal?.aborted) return null
      const track = tracks[i]
      progress?.(0.1 + 0.85 * i / tracks.length, `Measuring ${TYPE_NAMES[track.type]?.toLowerCase() || 'track'} ${track.number}`)
      const codec = await track.getCodec()
      const codecString = await track.getCodecParameterString().catch(() => null)
      const stats = await track.computePacketStats().catch(() => null)
      const disposition = await track.getDisposition().catch(() => ({}))
      const entry = {
        number: track.number,
        type: track.type,
        codec,
        codecString,
        codecLabel: codecLabel(codec, codecString),
        language: await track.getLanguageCode().catch(() => 'und'),
        name: await track.getName().catch(() => null),
        default: !!disposition.default,
        duration: await track.computeDuration().catch(() => null),
        bitrate: stats && Number.isFinite(stats.averageBitrate) ? stats.averageBitrate : (await track.getBitrate().catch(() => null)),
        packets: stats?.packetCount ?? null,
        // Without WebCodecs this is false for compressed codecs (PCM is decoded in JavaScript).
        decodable: await track.canDecode().catch(() => false),
      }
      if (track.isVideoTrack()) {
        const rate = await track.computeFrameRateMetrics().catch(() => null)
        const par = await track.getPixelAspectRatio().catch(() => ({ num: 1, den: 1 }))
        const colour = await track.getColorSpace().catch(() => ({}))
        entry.video = {
          codedWidth: await track.getCodedWidth(),
          codedHeight: await track.getCodedHeight(),
          displayWidth: await track.getDisplayWidth(),
          displayHeight: await track.getDisplayHeight(),
          rotation: await track.getRotation(),
          flip: await track.getFlip().catch(() => false),
          pixelAspectRatio: par,
          frameRate: rate?.bestGuessFrameRate ?? null,
          constantFrameRate: rate?.frameRateIsConstant ?? null,
          colour: { primaries: colour.primaries ?? null, transfer: colour.transfer ?? null, matrix: colour.matrix ?? null, fullRange: colour.fullRange ?? null },
          hdr: await track.hasHighDynamicRange().catch(() => false),
          alpha: await track.canBeTransparent().catch(() => false),
        }
      } else if (track.isAudioTrack()) {
        entry.audio = {
          channels: await track.getNumberOfChannels(),
          sampleRate: await track.getSampleRate(),
        }
      }
      report.tracks.push(entry)
    }
    progress?.(1, 'Done')
    return report
  } finally {
    input.dispose()
  }
}

const yesNo = v => (v ? 'Yes' : 'No')

/** [section, property, value] rows for the report table and the text report. */
export function reportRows(report) {
  const rows = []
  const add = (section, label, value) => { if (value !== null && value !== undefined && value !== '') rows.push([section, label, String(value)]) }
  const g = 'General'
  const counts = ['video', 'audio', 'subtitle'].map(type => [type, report.tracks.filter(t => t.type === type).length]).filter(([, n]) => n)
  add(g, 'File name', report.file.name)
  add(g, 'File size', `${formatBytes(report.file.size)} (${formatNumber(report.file.size)} bytes)`)
  add(g, 'Container', report.format.label)
  add(g, 'MIME type', report.format.mimeType)
  add(g, 'Duration', report.duration > 0 ? formatTime(report.duration) : null)
  // A negative start is codec priming (AAC encoder delay), not something to show.
  if (report.startTime > 0.0005) add(g, 'Starts at', `${formatNumber(report.startTime, 3)} s`)
  add(g, 'Overall bit rate', report.overallBitrate ? formatBitrate(report.overallBitrate) : null)
  add(g, 'Tracks', counts.map(([type, n]) => `${n} ${TYPE_NAMES[type].toLowerCase()}`).join(', ') || 'None')
  const t = report.tags
  add(g, 'Title', t.title)
  add(g, 'Artist', t.artist)
  add(g, 'Album', t.album)
  add(g, 'Genre', t.genre)
  add(g, 'Date', t.date)
  add(g, 'Comment', t.comment)
  add(g, 'Recorded on', t.creationTime)
  add(g, 'Made with', t.encoder)
  add(g, 'Camera', [t.make, t.model].filter(Boolean).join(' ') || null)
  add(g, 'Location (GPS)', t.location)
  if (t.coverImages) add(g, 'Cover art', `${t.coverImages} image${t.coverImages === 1 ? '' : 's'}`)

  for (const track of report.tracks) {
    const s = `${TYPE_NAMES[track.type] || track.type} (track ${track.number})`
    add(s, 'Codec', track.codecLabel)
    add(s, 'Codec string', track.codecString)
    if (track.video) {
      const v = track.video
      add(s, 'Resolution', sizeLabel(v.codedWidth, v.codedHeight))
      if (v.displayWidth !== v.codedWidth || v.displayHeight !== v.codedHeight) add(s, 'Shown as', sizeLabel(v.displayWidth, v.displayHeight))
      add(s, 'Aspect ratio', aspectLabel(v.displayWidth, v.displayHeight))
      if (v.rotation) add(s, 'Rotation', `${v.rotation}° clockwise (set by a flag)`)
      if (v.flip) add(s, 'Mirrored', 'Yes (set by a flag)')
      if (v.pixelAspectRatio && v.pixelAspectRatio.num !== v.pixelAspectRatio.den) add(s, 'Pixel shape', `${v.pixelAspectRatio.num}:${v.pixelAspectRatio.den} (not square)`)
      add(s, 'Frame rate', v.frameRate ? `${formatFps(v.frameRate)}${v.constantFrameRate === false ? ' (variable)' : ''}` : null)
      add(s, 'Frames', track.packets !== null ? formatNumber(track.packets) : null)
      const c = v.colour
      const colour = [c.primaries, c.transfer, c.matrix].filter(Boolean)
      if (colour.length) add(s, 'Colour', `${colour.join(' / ')}${c.fullRange ? ', full range' : ''}`)
      add(s, 'HDR', yesNo(v.hdr))
      if (v.alpha) add(s, 'Transparency', 'May contain transparency')
    }
    if (track.audio) {
      add(s, 'Channels', track.audio.channels ? `${channelLabel(track.audio.channels)}` : null)
      add(s, 'Sample rate', track.audio.sampleRate ? `${sampleRateLabel(track.audio.sampleRate)} (${formatNumber(track.audio.sampleRate)} Hz)` : null)
    }
    add(s, 'Bit rate', track.bitrate ? formatBitrate(track.bitrate) : null)
    add(s, 'Duration', track.duration ? formatTime(track.duration) : null)
    add(s, 'Language', languageLabel(track.language))
    add(s, 'Name', track.name)
    add(s, 'Default track', yesNo(track.default))
    if (track.type !== 'subtitle') add(s, 'This browser can decode it', track.decodable ? 'Yes' : 'No')
  }
  return rows
}

/** A plain-text report, grouped by section. */
export function reportText(report) {
  const lines = []
  let section = null
  for (const [s, label, value] of reportRows(report)) {
    if (s !== section) {
      if (section !== null) lines.push('')
      lines.push(s)
      section = s
    }
    lines.push(`  ${label.padEnd(28, ' ')}${value}`)
  }
  return lines.join('\n')
}

/** The summary tiles. */
export function reportStats(report) {
  const video = report.tracks.find(t => t.type === 'video')
  const audio = report.tracks.find(t => t.type === 'audio')
  const stats = [
    { label: 'Format', value: report.format.label },
    { label: 'Duration', value: report.duration > 0 ? formatTime(report.duration, 2) : '—' },
    { label: 'File size', value: formatBytes(report.file.size) },
    { label: 'Overall bit rate', value: report.overallBitrate ? formatBitrate(report.overallBitrate) : '—' },
  ]
  if (video) {
    stats.push({ label: 'Resolution', value: sizeLabel(video.video.displayWidth, video.video.displayHeight) })
    stats.push({ label: 'Frame rate', value: formatFps(video.video.frameRate) })
    stats.push({ label: 'Video codec', value: video.codecLabel.split(',')[0] })
  }
  if (audio) {
    stats.push({ label: 'Audio', value: `${audio.codecLabel}, ${sampleRateLabel(audio.audio.sampleRate)}, ${channelLabel(audio.audio.channels).toLowerCase()}` })
  }
  return stats
}

// The last reading of each file, so switching between the text and JSON report does not
// measure a long MKV or MPEG-TS file all over again. Keyed by the File object itself.
const reports = new WeakMap()

export const mediaInspector = {
  accept: MEDIA_ACCEPT,
  dropLabel: 'Drop a video or audio file to inspect',
  auto: true,
  monospace: true,
  options: [
    {
      key: 'report', label: 'Report', type: 'select', default: 'text',
      choices: [
        { value: 'text', label: 'Text' },
        { value: 'json', label: 'JSON (for scripts)' },
      ],
    },
  ],
  notes: [
    'Reads MP4, MOV, M4A, WebM, MKV, MPEG-TS, MP3, WAV, FLAC, OGG and AAC files. MP4 and MOV files take moments; long MKV, WebM and MPEG-TS files take longer, because the size of every frame is counted to measure the bit rates.',
    'Frame rate and bit rates are measured from the file’s own timing, not taken on trust from its labels.',
    'Your file is read on this device and never uploaded.',
  ],
  async run(files, options, { progress, signal } = {}) {
    const file = files[0]
    if (!file) return { error: 'Add a video or audio file.' }
    try {
      let report = reports.get(file)
      if (!report) {
        report = await inspectMedia(file, { progress, signal })
        if (!report) return {}
        reports.set(file, report)
      }
      const json = options.report === 'json'
      return {
        stats: reportStats(report),
        table: { columns: ['Section', 'Property', 'Value'], rows: reportRows(report) },
        text: json ? JSON.stringify(report, null, 2) : reportText(report),
        textLabel: json ? 'Report (JSON)' : 'Report',
        textFilename: `${stemOf(file.name)}-media-info.${json ? 'json' : 'txt'}`,
        note: report.tracks.length ? undefined : 'This file has no video or audio tracks.',
      }
    } catch (error) {
      if (signal?.aborted) return {}
      return { error: friendlyError(error) }
    }
  },
}

/** The same inspector, worded and filtered for videos. */
export const videoInspector = preset(mediaInspector, {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video file to inspect',
  notes: [
    'Reads MP4, MOV, M4V, WebM, MKV and MPEG-TS videos. MP4 and MOV files take moments; long MKV, WebM and MPEG-TS files take longer, because the size of every frame is counted to measure the bit rates.',
    'Frame rate and bit rates are measured from the file’s own timing, not taken on trust from its labels.',
    'Your video is read on this device and never uploaded.',
  ],
})
