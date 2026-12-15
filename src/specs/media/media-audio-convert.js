// File-tool specs (FileTool shell) for converting audio formats and joining files.
import { formatBytes } from '../util.js'
import { formatDuration, formatRate, channelLabel, fileStem, progressSlice, throwIfAborted, resultTooLongError, AudioToolError } from './media-audio-common.js'
import { remix, joinClips, TRANSITIONS } from './media-audio-dsp.js'
import { resampleChannels } from './media-audio-resample.js'
import {
  AUDIO_ACCEPT, OUTPUT_OPTIONS, MAX_SAMPLES, processAudioFiles, decodeAudioFile, encodeAudio, encoderProblem, describeOutput, formatLabel, errorResult,
} from './media-audio-io.js'
import { AUDIO_NOTES } from './media-audio-edit.js'

/** "MP3 · 44,100 Hz · stereo", "AAC in MP4 · 48,000 Hz · mono", "WAV (PCM 24-bit) · …". */
export function describeSource(audio) {
  const rate = audio.sourceSampleRate || audio.sampleRate
  return `${formatLabel(audio)} · ${formatRate(rate)} · ${channelLabel(audio.channels.length).toLowerCase()}`
}

// ── Converter ───────────────────────────────────────────────────────────

export const SAMPLE_RATE_CHOICES = [
  { value: 'keep', label: 'Keep the original' },
  { value: '8000', label: '8,000 Hz (telephone)' },
  { value: '16000', label: '16,000 Hz (speech recognition)' },
  { value: '22050', label: '22,050 Hz' },
  { value: '32000', label: '32,000 Hz' },
  { value: '44100', label: '44,100 Hz (CD)' },
  { value: '48000', label: '48,000 Hz (video)' },
  { value: '96000', label: '96,000 Hz' },
]

export const CHANNEL_CHOICES = [
  { value: 'keep', label: 'Keep the original' },
  { value: 'mono', label: 'Mono' },
  { value: 'stereo', label: 'Stereo' },
]

export async function convertAudio(audio, options, { signal, progress } = {}) {
  let { channels, sampleRate } = audio
  const notes = []
  const wanted = options.sampleRate && options.sampleRate !== 'keep' ? Number(options.sampleRate) : sampleRate
  // A higher rate or more channels make the result bigger (8 to 96 kHz is 12 times): check first.
  const outChannels = options.channels === 'mono' ? 1 : options.channels === 'stereo' ? 2 : channels.length
  const outFrames = Math.round((channels[0].length * wanted) / sampleRate)
  if (outFrames * outChannels > MAX_SAMPLES) return { error: resultTooLongError(outFrames / wanted, 'Choose a lower sample rate or mono, or split the file first.').message }
  if (options.channels === 'mono' && channels.length !== 1) channels = remix(channels, 1)
  else if (options.channels === 'stereo' && channels.length !== 2) channels = remix(channels, 2)
  if (wanted !== sampleRate) {
    channels = await resampleChannels(channels, sampleRate, wanted, { signal, progress })
    sampleRate = wanted
  }
  if (!audio.sourceSampleRate && (!options.sampleRate || options.sampleRate === 'keep')) {
    notes.push(`The file’s own sample rate could not be read, so it was decoded at ${formatRate(audio.sampleRate)}.`)
  }
  if ((options.format === 'opus') && sampleRate !== 48000) notes.push('Opus always works at 48,000 Hz, so the audio was converted to that rate.')
  const from = describeSource(audio)
  return {
    audio: { sampleRate, channels },
    stats: [
      { label: 'Original', value: from },
      { label: 'Length', value: formatDuration(audio.duration) },
    ],
    row: [from],
    note: notes.join(' '),
  }
}

export const audioConverter = {
  accept: AUDIO_ACCEPT,
  multiple: true,
  dropLabel: 'Drop audio (or video) files to convert',
  actionLabel: 'Convert',
  options: [
    ...OUTPUT_OPTIONS,
    { key: 'sampleRate', label: 'Sample rate', type: 'select', default: 'keep', choices: SAMPLE_RATE_CHOICES },
    { key: 'channels', label: 'Channels', type: 'select', default: 'keep', choices: CHANNEL_CHOICES },
  ],
  notes: [
    ...AUDIO_NOTES,
    'Saves WAV, M4A (AAC) or Opus. MP3 cannot be saved here. Converting one lossy format to another loses a little quality each time, so start from the best copy you have.',
  ],
  run: (files, options, context) => processAudioFiles(files, options, context, convertAudio, { keepName: true, columns: ['Original'] }),
}

// ── Joiner ──────────────────────────────────────────────────────────────

/** Target sample rate and channel count for joining: the highest rate; mono and stereo mix to stereo. */
export function joinFormat(clips) {
  const sampleRate = Math.max(...clips.map(c => c.sampleRate))
  const counts = [...new Set(clips.map(c => c.channels.length))]
  const channels = counts.length === 1 ? counts[0] : Math.min(2, Math.max(...counts))
  return { sampleRate, channels }
}

export const audioJoiner = {
  accept: AUDIO_ACCEPT,
  multiple: true,
  ordered: true,
  minFiles: 2,
  dropLabel: 'Drop the audio files to join',
  actionLabel: 'Join files',
  zipName: 'joined-audio.zip',
  options: [
    { key: 'transition', label: 'Between files', type: 'select', default: 'none', choices: TRANSITIONS },
    {
      key: 'seconds', label: 'Length of the gap or crossfade', type: 'number', default: 1, min: 0.05, max: 30, step: 0.1, unit: 's',
      help: 'A crossfade never takes more than half of the shorter clip.',
      show: values => values.transition && values.transition !== 'none',
    },
    { key: 'name', label: 'File name', type: 'text', default: 'joined-audio', placeholder: 'joined-audio' },
    ...OUTPUT_OPTIONS,
  ],
  notes: [
    ...AUDIO_NOTES,
    'Files are joined in the order shown; use the arrows to change it. Clips with different sample rates are converted to the highest one, and mono clips become stereo when mixed with stereo.',
  ],
  async run(files, options, context = {}) {
    try {
      return await joinAudioFiles(files, options, context)
    } catch (error) {
      return errorResult(error, 'The files could not be joined, probably because together they need more memory than this browser allows. Try fewer or shorter files, or save as M4A or Opus.')
    }
  },
}

async function joinAudioFiles(files, options, { signal, progress } = {}) {
  if (!files || files.length < 2) return { error: 'Add at least two audio files to join.' }
  const problem = await encoderProblem(options)
  if (problem) return { error: problem }
  const clips = []
  let readSeconds = 0
  for (let i = 0; i < files.length; i++) {
    progress?.((0.4 * i) / files.length, `Reading ${files[i].name}`)
    try {
      clips.push(await decodeAudioFile(files[i], { signal }))
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      const reason = error instanceof AudioToolError ? error.message : 'It may be damaged or in a format this browser cannot play.'
      return { error: `${files[i].name} could not be read, so nothing was joined. ${reason}` }
    }
    // Stop early, before reading the rest, once the result is sure to be too long: it will have
    // at least the highest rate so far, and two channels if every clip so far has two or more.
    readSeconds += clips[i].duration
    const atLeast = joinFormat(clips)
    if (readSeconds * atLeast.sampleRate * (clips.every(c => c.channels.length >= 2) ? 2 : 1) > MAX_SAMPLES) {
      throw resultTooLongError(readSeconds, 'Join fewer or shorter files.')
    }
  }
  const target = joinFormat(clips)
  const total = clips.reduce((sum, c) => sum + c.duration, 0)
  if (total * target.sampleRate * target.channels > MAX_SAMPLES) throw resultTooLongError(total, 'Join fewer or shorter files.')
  const prepared = []
  for (let i = 0; i < clips.length; i++) {
    throwIfAborted(signal)
    let channels = remix(clips[i].channels, target.channels)
    channels = await resampleChannels(channels, clips[i].sampleRate, target.sampleRate, {
      signal, progress: progressSlice(progress, 0.4 + (0.3 * i) / clips.length, 0.4 + (0.3 * (i + 1)) / clips.length, 'Matching sample rates'),
    })
    prepared.push(channels)
    clips[i].channels = null // let the original go once it is converted
  }
  const transition = options.transition || 'none'
  const seconds = Number(options.seconds) || 0
  const joined = joinClips(prepared, { transition, seconds, sampleRate: target.sampleRate })
  prepared.length = 0
  // "Same as the original" WAV depth: float or 24-bit only when every clip was.
  const source = clips.every(c => /^pcm-f/.test(c.codec || '')) ? { codec: 'pcm-f32' } : clips.every(c => c.bitDepth > 16) ? { bitDepth: 24 } : undefined
  const encoded = await encodeAudio({ sampleRate: target.sampleRate, channels: joined.channels }, options, {
    signal, progress: progressSlice(progress, 0.75, 1, 'Saving'), source,
  })
  const length = joined.channels[0].length / target.sampleRate
  let start = 0
  const rows = files.map((file, i) => {
    const clipLength = clips[i].duration
    const row = [String(i + 1), file.name, formatDuration(clipLength), formatDuration(start)]
    start += clipLength + (i < joined.joins.length ? joined.joins[i] / target.sampleRate : 0)
    return row
  })
  const name = fileStem(String(options.name || '').trim() || 'joined-audio')
  progress?.(1, 'Done')
  const notes = []
  if (encoded.clipped) notes.push(`${encoded.clipped.toLocaleString('en-US')} samples were above full scale and had to be clipped.`)
  if (encoded.note) notes.push(encoded.note)
  return {
    outputs: [{ name: `${name}.${encoded.ext}`, data: encoded.data, type: encoded.type }],
    stats: [
      { label: 'Files joined', value: String(files.length) },
      { label: 'Total length', value: formatDuration(length) },
      { label: 'Saved as', value: describeOutput(encoded) },
      { label: 'File size', value: formatBytes(encoded.data.length) },
    ],
    table: { columns: ['#', 'File', 'Length', 'Starts at'], rows },
    note: notes.join(' ') || undefined,
  }
}
