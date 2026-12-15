// Audio Inspector (FileTool shell, auto): what an audio file is and how it measures.
// Format details come from the file's own header (never from the browser's decoding
// rate); levels are measured on the decoded samples: sample peak (not true peak), RMS,
// BS.1770 loudness, clipping, DC offset, silence at the ends and how alike the channels are.
import { formatBytes, numberOption } from '../util.js'
import { formatDb, gainToDb, formatDuration, formatRate, channelLabel, fileStem, throwIfAborted } from './media-audio-common.js'
import { peakOf, rmsOf, dcOffsetOf, clippingOf, correlation, identicalChannels, edgeSilence } from './media-audio-dsp.js'
import { measureLoudness, formatLufs } from './media-audio-loudness.js'
import { AUDIO_ACCEPT, decodeAudioFile, formatLabel } from './media-audio-io.js'

/** Names for the channels of a file: Mono; Left/Right; the 5.1 order; else "Channel 3". */
export function channelNames(count) {
  if (count === 1) return ['Mono']
  if (count === 2) return ['Left', 'Right']
  if (count === 6) return ['Front left', 'Front right', 'Centre', 'LFE (bass)', 'Rear left', 'Rear right']
  return Array.from({ length: count }, (_, i) => `Channel ${i + 1}`)
}

/**
 * The measurements that do not depend on the options (everything but the silence at the
 * ends), so they can be kept while the threshold changes.
 */
export function measureLevels(audio) {
  const { channels, sampleRate } = audio
  const perChannel = channels.map(channel => ({
    peak: peakOf(channel),
    rms: rmsOf(channel),
    dc: dcOffsetOf(channel),
    clipping: clippingOf(channel),
  }))
  const loudness = measureLoudness(channels, sampleRate)
  let stereo = null
  if (channels.length === 2) {
    stereo = identicalChannels(channels[0], channels[1])
      ? { identical: true, correlation: 1 }
      : { identical: false, correlation: correlation(channels[0], channels[1]) }
  }
  return {
    // All channels have the same length, so the overall figures follow from the per-channel ones.
    peak: perChannel.reduce((max, c) => Math.max(max, c.peak), 0),
    rms: perChannel.length ? Math.sqrt(perChannel.reduce((sum, c) => sum + c.rms * c.rms, 0) / perChannel.length) : 0,
    loudness,
    stereo,
    perChannel,
    clippedStretches: perChannel.reduce((sum, c) => sum + c.clipping.stretches, 0),
  }
}

/** Measures decoded audio. Returns plain numbers; describeAnalysis() turns them into words. */
export function analyzeAudio(audio, { silenceDb = -60 } = {}, levels = measureLevels(audio)) {
  return { ...levels, edges: edgeSilence(audio.channels, audio.sampleRate, silenceDb) }
}

const percent = value => `${(value * 100).toFixed(2)}%`

function stereoText(stereo) {
  if (!stereo) return null
  if (stereo.identical) return 'Identical channels (mono)'
  const r = stereo.correlation
  const word = r > 0.9 ? 'nearly mono' : r > 0.3 ? 'normal stereo' : r > -0.3 ? 'very wide' : 'out of phase'
  return `Correlation ${r.toFixed(2)} (${word})`
}

/**
 * The report for a file: { stats, table, notes, lines }.
 * `file` gives the size; `audio` is decodeAudioFile()'s result.
 */
export function describeAnalysis(audio, analysis, file) {
  const count = audio.channels.length
  const names = channelNames(count)
  const rate = audio.sourceSampleRate
  const isPcm = audio.container === 'WAV' && audio.bitDepth
  // The audio track's own bitrate when the container gives it (cover art and pictures do not
  // count), else file size over length, which is meaningless for a video (mostly picture).
  const sizeBitrate = !audio.hasVideo && file?.size && audio.duration > 0 ? Math.round((file.size * 8) / audio.duration / 1000) : null
  const bitrate = !isPcm && audio.bitrate > 0 ? Math.round(audio.bitrate / 1000) : sizeBitrate
  const stats = [
    { label: 'Length', value: formatDuration(audio.duration, 2) },
    { label: 'Format', value: formatLabel(audio) },
    { label: 'Sample rate', value: rate ? formatRate(rate) : 'unknown' },
    { label: 'Channels', value: channelLabel(count) },
    isPcm ? { label: 'Bit depth', value: `${audio.bitDepth}-bit${/^pcm-f/.test(audio.codec) ? ' float' : ''}` } : null,
    bitrate ? { label: isPcm ? 'Data rate' : 'Average bitrate', value: `${bitrate.toLocaleString('en-US')} kbps` } : null,
    file?.size ? { label: 'File size', value: formatBytes(file.size) } : null,
    { label: 'Peak level', value: formatDb(gainToDb(analysis.peak)) },
    { label: 'RMS level', value: formatDb(gainToDb(analysis.rms)) },
    { label: 'Loudness', value: formatLufs(analysis.loudness.integrated) },
    { label: 'Loudest moment', value: formatLufs(analysis.loudness.momentaryMax) },
    { label: 'Clipping', value: analysis.clippedStretches ? `${analysis.clippedStretches.toLocaleString('en-US')} place${analysis.clippedStretches === 1 ? '' : 's'}` : 'None found' },
    { label: 'Silence at start', value: `${analysis.edges.start.toFixed(2)} s` },
    { label: 'Silence at end', value: `${analysis.edges.end.toFixed(2)} s` },
    stereoText(analysis.stereo) ? { label: 'Stereo', value: stereoText(analysis.stereo) } : null,
  ].filter(Boolean)

  const table = {
    columns: ['Channel', 'Peak', 'RMS', 'DC offset', 'Clipped places'],
    rows: analysis.perChannel.map((c, i) => [
      names[i], formatDb(gainToDb(c.peak)), formatDb(gainToDb(c.rms)), percent(c.dc), String(c.clipping.stretches),
    ]),
  }

  const notes = []
  if (!rate) notes.push(`The sample rate could not be read from this file’s header, so it is shown as unknown (the browser decoded it at ${formatRate(audio.sampleRate)}).`)
  if (analysis.edges.allSilent) notes.push('The whole file is quieter than the silence threshold.')
  if (analysis.clippedStretches) notes.push('The waveform is flattened at full scale in places (clipping): the recording or a later edit was too loud, which sounds harsh or crackly.')
  if (analysis.peak > 1.0001) notes.push(`Peaks reach ${formatDb(gainToDb(analysis.peak), { sign: true })} above full scale; they will clip if the audio is saved in a 16 or 24-bit format without lowering it.`)
  if (analysis.stereo?.identical) notes.push('Both channels are identical: this is mono audio stored as stereo, so it could be saved as mono at half the size.')
  else if (analysis.stereo && analysis.stereo.correlation < -0.3) notes.push('The channels are largely out of phase: played on one speaker or in mono, much of the sound cancels out.')
  analysis.perChannel.forEach((c, i) => {
    if (Math.abs(c.dc) > 0.005) notes.push(`${names[i]} has a DC offset of ${percent(c.dc)}, a constant shift from zero that wastes headroom and can cause clicks.`)
  })
  if (audio.container !== 'WAV' && audio.codec) notes.push('Levels are measured on the decoded sound; lossy formats such as MP3 and AAC can show peaks slightly above the original.')

  const lines = [
    ...stats.map(s => `${s.label}: ${s.value}`),
    '',
    ...table.rows.map(row => `${row[0]}: peak ${row[1]}, RMS ${row[2]}, DC offset ${row[3]}, clipped places ${row[4]}`),
  ]
  return { stats, table, notes, lines }
}

// Decoded files, and their measurements, are kept while their File object is alive, so
// changing the silence threshold neither decodes nor measures the file again. Decoding is
// not interrupted by Stop (browsers cannot cancel it), but its result is ignored once the
// run is stopped.
const decoded = new WeakMap()
const measured = new WeakMap()

function levelsOnce(audio) {
  if (!measured.has(audio)) measured.set(audio, measureLevels(audio))
  return measured.get(audio)
}

function decodeOnce(file) {
  if (!decoded.has(file)) {
    const promise = decodeAudioFile(file)
    promise.catch(() => decoded.delete(file))
    decoded.set(file, promise)
  }
  return decoded.get(file)
}

export const audioInspector = {
  accept: AUDIO_ACCEPT,
  auto: true,
  dropLabel: 'Drop an audio file to inspect',
  options: [
    {
      key: 'silence', label: 'Silence threshold', type: 'number', default: -60, min: -100, max: -20, step: 1, unit: 'dB',
      help: 'Quieter than this counts as silence for the start and end figures.',
    },
  ],
  notes: [
    'Reads MP3, WAV, M4A, AAC, OGG, Opus, FLAC and the sound of video files, as far as your browser can play them. Nothing is uploaded.',
    'Peak is the loudest sample (not the true peak between samples). Loudness is integrated loudness as in ITU-R BS.1770 / EBU R 128.',
  ],
  async run(files, options, { signal } = {}) {
    const file = files?.[0]
    if (!file) return { error: 'Add an audio file.' }
    let audio
    try {
      audio = await decodeOnce(file)
    } catch (error) {
      return { error: error?.name === 'AudioToolError' ? error.message : 'This file could not be read as audio. It may be damaged, or use a format this browser cannot play.' }
    }
    throwIfAborted(signal)
    const analysis = analyzeAudio(audio, { silenceDb: numberOption(options.silence, -60, -100, -20) }, levelsOnce(audio))
    const report = describeAnalysis(audio, analysis, file)
    return {
      stats: report.stats,
      table: report.table,
      note: report.notes.join(' ') || undefined,
      text: report.lines.join('\n'),
      textLabel: 'Report',
      textFilename: `${fileStem(file.name)}-audio-report.txt`,
    }
  },
}
