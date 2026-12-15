// Reading audio files into Float32 channels and saving results, for the media-audio tools.
//
// Reading: WAV files are read here in plain JavaScript, so every tool's logic also runs
// in Node tests. Other formats are decoded by the browser (Web Audio decodeAudioData).
// decodeAudioData converts to the sample rate of its context, so the file's own rate is
// read from the container first (mediabunny) and the context is made at that rate.
//
// Saving: WAV is written here; M4A (AAC) and Opus use the browser's WebCodecs encoders
// through mediabunny, when the browser has them. MP3 encoding is not offered.
// Nothing in this module touches the DOM; browser APIs are only used inside functions.
import { formatBytes } from '../util.js'
import {
  AudioToolError, throwIfAborted, progressSlice, outputName, channelLabel, formatRate, formatDuration, tooLongError,
} from './media-audio-common.js'
import { isWav, parseWav, writeWavAsync, arrayReader } from './media-audio-wav.js'
import { remix } from './media-audio-dsp.js'
import { resampleChannels } from './media-audio-resample.js'

/**
 * Most samples (all channels together) a tool works on, for its input and for its result:
 * about 31 minutes of stereo at 48 kHz (34 at 44.1 kHz), or twice that in mono.
 * tooLongError() and resultTooLongError() in media-audio-common.js put it in words.
 */
export const MAX_SAMPLES = 180_000_000
export const MAX_FILE_BYTES = 1024 ** 3

export const AUDIO_ACCEPT = 'audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac,.webm'

const loadMediabunny = () => import('mediabunny')

const CODEC_NAMES = {
  aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'Dolby Digital (AC-3)',
  eac3: 'Dolby Digital Plus (E-AC-3)', dts: 'DTS', truehd: 'Dolby TrueHD', alaw: 'A-law', ulaw: 'μ-law',
}

/** A codec id from mediabunny or the WAV reader ('aac', 'pcm-s24', …) in words. */
export function codecName(codec) {
  if (!codec) return 'unknown'
  if (CODEC_NAMES[codec]) return CODEC_NAMES[codec]
  const pcm = /^pcm-([suf])(\d+)(be)?$/.exec(codec)
  if (pcm) {
    const bits = Number(pcm[2])
    const kind = pcm[1] === 'f' ? `${bits}-bit float` : `PCM ${bits}-bit`
    return pcm[3] ? `${kind} (big-endian)` : kind
  }
  return codec.toUpperCase()
}

const CONTAINER_NAMES = { WAVE: 'WAV', 'QuickTime File Format': 'MOV (QuickTime)', ADTS: 'AAC (ADTS)', 'MPEG Transport Stream': 'MPEG-TS' }
export const containerName = name => (name ? CONTAINER_NAMES[name] || name : 'unknown')

/** The format of a decoded file in words: "MP3", "AAC in MP4", "WAV (PCM 24-bit)", "Opus in Ogg". */
export function formatLabel({ container, codecLabel }) {
  if (container === 'WAV') return `WAV (${codecLabel})`
  if (!codecLabel || codecLabel === 'unknown' || codecLabel === container) return container || 'unknown'
  if (!container || container === 'unknown') return codecLabel
  return `${codecLabel} in ${container}`
}

/**
 * What the container says about the audio, without decoding it (mediabunny).
 * Returns { container, codec, sampleRate, channels, duration, bitrate, hasAudio, hasVideo } or
 * null if the file is not a format mediabunny reads. bitrate: the audio track's own average
 * (bits per second, from its packets), so cover art or a video track do not inflate it.
 * hasVideo: the file also holds a video track (so its size says nothing about the audio).
 */
export async function probeAudio(bytes) {
  let input
  try {
    const { Input, BufferSource, ALL_FORMATS } = await loadMediabunny()
    input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
    const format = await input.getFormat()
    const track = await input.getPrimaryAudioTrack()
    let hasVideo = false
    try { hasVideo = !!(await input.getPrimaryVideoTrack()) } catch { /* treat as audio only */ }
    if (!track) return { container: containerName(format.name), hasAudio: false, hasVideo }
    let duration = null
    try { duration = await input.computeDuration([track]) } catch { /* unknown */ }
    let bitrate = null
    try { bitrate = (await track.computePacketStats()).averageBitrate } catch { /* unknown */ }
    return {
      container: containerName(format.name),
      codec: track.codec || null,
      sampleRate: track.sampleRate || null,
      channels: track.numberOfChannels || null,
      duration: Number.isFinite(duration) && duration > 0 ? duration : null,
      bitrate: Number.isFinite(bitrate) && bitrate > 0 ? bitrate : null,
      hasAudio: true,
      hasVideo,
    }
  } catch {
    return null
  } finally {
    try { input?.dispose() } catch { /* already gone */ }
  }
}

function decodeData(context, arrayBuffer) {
  return new Promise((resolve, reject) => {
    let settled = false
    const ok = buffer => { if (!settled) { settled = true; resolve(buffer) } }
    const fail = error => { if (!settled) { settled = true; reject(error) } }
    try {
      const promise = context.decodeAudioData(arrayBuffer, ok, fail)
      if (promise && typeof promise.then === 'function') promise.then(ok, fail)
    } catch (error) {
      fail(error)
    }
  })
}

const NO_DECODER = 'This browser cannot open audio files here. Try a recent version of Chrome, Edge, Firefox or Safari.'

async function decodeWithBrowser(bytes, info) {
  const Context = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext
  if (!Context) throw new AudioToolError(NO_DECODER)
  // decodeAudioData detaches the buffer it is given, so it gets its own copy unless
  // the bytes already fill their buffer exactly.
  const arrayBuffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
  const rates = [...new Set([info?.sampleRate, 48000, 44100].filter(rate => rate > 0))]
  for (const rate of rates) {
    let context
    try {
      context = new Context(1, 1, rate)
    } catch {
      continue // this browser does not allow that sample rate; try the next one
    }
    try {
      return await decodeData(context, arrayBuffer)
    } catch {
      const what = info?.hasAudio === false ? 'has no audio track' : 'could not be decoded'
      throw new AudioToolError(`This file ${what}. It may be damaged, or use a format this browser cannot play (for example, some browsers cannot open OGG, FLAC or AIFF files).`)
    }
  }
  throw new AudioToolError(NO_DECODER)
}

/**
 * Reads an audio (or video) file into channels.
 * Returns {
 *   sampleRate, channels: Float32Array[], duration,
 *   container, codec, codecLabel,
 *   bitDepth           WAV only, else null
 *   sourceSampleRate   the file's own rate from its header, or null when unknown
 *                      (then `sampleRate` may be the browser's choice, not the file's)
 *   hasVideo           the file is a video (its audio is only part of its size)
 *   bitrate            the compressed audio's average bitrate (bits per second), or null
 * }
 * When the browser decodes, `channels` are views into its AudioBuffer. That buffer is
 * deliberately not returned: playing it could detach these arrays (Web Audio "acquire
 * the content"), so players must build their own copy.
 */
export async function decodeAudioFile(file, { signal } = {}) {
  if (file.size > MAX_FILE_BYTES) throw new AudioToolError(`This file is ${formatBytes(file.size)}. Files up to 1 GB can be opened here.`)
  const bytes = new Uint8Array(await file.arrayBuffer())
  throwIfAborted(signal)
  if (!bytes.length) throw new AudioToolError('This file is empty.')

  if (isWav(bytes)) {
    try {
      const wav = parseWav(bytes, { maxSamples: MAX_SAMPLES })
      if (!wav.frames) throw new AudioToolError('This WAV file has no audio in it.')
      return {
        sampleRate: wav.sampleRate,
        channels: wav.channels,
        duration: wav.frames / wav.sampleRate,
        container: 'WAV',
        codec: wav.codec,
        codecLabel: wav.codecLabel,
        bitDepth: wav.bitDepth,
        sourceSampleRate: wav.sampleRate,
        hasVideo: false,
        bitrate: null,
      }
    } catch (error) {
      // A WAV encoding this reader does not know (ADPCM, GSM…) may still open in the browser.
      const browserCanTry = typeof globalThis.OfflineAudioContext === 'function' || typeof globalThis.webkitOfflineAudioContext === 'function'
      if (!(error instanceof AudioToolError) || !/cannot read/.test(error.message) || !browserCanTry) throw error
    }
  }

  const info = await probeAudio(bytes)
  throwIfAborted(signal)
  if (info?.hasAudio === false) throw new AudioToolError('This file has no audio track.')
  if (info?.duration && info.sampleRate && info.channels && info.duration * info.sampleRate * info.channels > MAX_SAMPLES) throw tooLongError(info.duration)
  const buffer = await decodeWithBrowser(bytes, info)
  throwIfAborted(signal)
  if (!buffer.length) throw new AudioToolError('This file has no audio in it.')
  if (buffer.length * buffer.numberOfChannels > MAX_SAMPLES) throw tooLongError(buffer.duration)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
  return {
    sampleRate: buffer.sampleRate,
    channels,
    duration: buffer.length / buffer.sampleRate,
    container: info?.container || 'unknown',
    codec: info?.codec || null,
    codecLabel: codecName(info?.codec),
    bitDepth: null,
    sourceSampleRate: info?.sampleRate || null,
    hasVideo: !!info?.hasVideo,
    bitrate: info?.bitrate || null,
  }
}

// ── Saving ──────────────────────────────────────────────────────────────

export const OUTPUT_FORMATS = {
  wav: { label: 'WAV', ext: 'wav', type: 'audio/wav' },
  m4a: { label: 'M4A (AAC)', ext: 'm4a', type: 'audio/mp4', codec: 'aac' },
  opus: { label: 'Opus', ext: 'opus', type: 'audio/ogg', codec: 'opus' },
}

/** "Save as" options shared by the file tools (spread into a spec's options). */
export const OUTPUT_OPTIONS = [
  {
    key: 'format', label: 'Save as', type: 'select', default: 'wav',
    choices: [
      { value: 'wav', label: 'WAV (lossless, larger file)' },
      { value: 'm4a', label: 'M4A / AAC (small, plays almost everywhere)' },
      { value: 'opus', label: 'Opus (smallest, for modern players)' },
    ],
    help: 'M4A and Opus use your browser’s own encoder; if it has none you will be told, and WAV always works. MP3 is not offered.',
  },
  {
    key: 'bitDepth', label: 'WAV bit depth', type: 'select', default: 'auto',
    choices: [
      { value: 'auto', label: 'Same as the original (16-bit for compressed files)' },
      { value: '16', label: '16-bit (CD quality)' },
      { value: '24', label: '24-bit (studio)' },
      { value: '32', label: '32-bit float (never clips)' },
    ],
    show: values => values.format === 'wav',
  },
  {
    key: 'bitrate', label: 'Quality', type: 'select', default: '192',
    choices: [
      { value: '96', label: '96 kbps (voice)' },
      { value: '128', label: '128 kbps' },
      { value: '160', label: '160 kbps' },
      { value: '192', label: '192 kbps (music)' },
      { value: '256', label: '256 kbps (high)' },
    ],
    show: values => values.format === 'm4a' || values.format === 'opus',
  },
]

/** WAV bit depth for the "auto" choice: keep 24-bit and float originals, else 16-bit. */
export function resolveBitDepth(choice, source) {
  if (choice && choice !== 'auto') return Number(choice)
  if (source?.codec && /^pcm-f/.test(source.codec)) return 32
  if (source?.bitDepth > 16) return 24
  return 16
}

const NO_ENCODER = format => `This browser cannot save ${OUTPUT_FORMATS[format].label} audio. Choose WAV${format === 'm4a' ? ' or Opus' : ''}, or use a browser that can, such as a recent Chrome or Edge.`

/**
 * Finds settings the browser can encode for M4A or Opus: Opus always runs at 48 kHz;
 * AAC keeps the rate if it can, else 48 or 44.1 kHz. At most 2 channels.
 * Returns { codec, sampleRate, numberOfChannels, bitrate } or null.
 */
export async function findEncoderConfig(format, { sampleRate = 48000, numberOfChannels = 2, bitrate = 192000 } = {}) {
  const spec = OUTPUT_FORMATS[format]
  if (!spec?.codec) return null
  const { canEncodeAudio, Quality } = await loadMediabunny()
  const channels = Math.min(2, Math.max(1, numberOfChannels))
  const rates = format === 'opus' ? [48000] : [...new Set([sampleRate, 48000, 44100])]
  const bitrates = [...new Set([bitrate, 128000])]
  for (const rate of rates) {
    for (const bits of bitrates) {
      try {
        if (await canEncodeAudio(spec.codec, { numberOfChannels: channels, sampleRate: rate, quality: new Quality({ bitrate: bits }) })) {
          return { codec: spec.codec, sampleRate: rate, numberOfChannels: channels, bitrate: bits }
        }
      } catch { /* treat as unsupported */ }
    }
  }
  return null
}

/**
 * Checks before any work starts that the chosen format can be saved in this browser.
 * Returns a plain-language error message, or '' when it can. Never throws.
 */
export async function encoderProblem(options) {
  try {
    await requireEncoder(options)
    return ''
  } catch (error) {
    if (error instanceof AudioToolError) return error.message
    // Most likely the encoding module could not be loaded (offline, or the site was updated).
    return 'The audio encoder could not be loaded. Reload the page and try again, or save as WAV.'
  }
}

/** Throws a plain-language error early when the chosen format cannot be saved in this browser. */
export async function requireEncoder(options) {
  const format = options?.format || 'wav'
  if (format === 'wav') return
  if (!OUTPUT_FORMATS[format]) throw new AudioToolError('Choose a format to save as.')
  const config = await findEncoderConfig(format, { bitrate: Number(options.bitrate || 192) * 1000 })
  if (!config) throw new AudioToolError(NO_ENCODER(format))
}

/**
 * Encodes a reader with mediabunny (exported for tests, which use a PCM codec because
 * Node has no AAC or Opus encoder). container: 'mp4' | 'ogg'.
 */
export async function encodeWithMediabunny(reader, { codec, container, bitrate }, { signal, progress } = {}) {
  const mb = await loadMediabunny()
  const format = container === 'ogg' ? new mb.OggOutputFormat() : new mb.Mp4OutputFormat({ fastStart: 'in-memory' })
  const output = new mb.Output({ format, target: new mb.BufferTarget() })
  const sourceConfig = /^pcm-/.test(codec) ? { codec } : { codec, quality: new mb.Quality({ bitrate }) }
  const source = new mb.AudioSampleSource(sourceConfig)
  output.addAudioTrack(source)
  let clipped = 0
  try {
    await output.start()
    const { length, numberOfChannels: channels, sampleRate } = reader
    const block = 8192
    for (let start = 0; start < length; start += block) {
      throwIfAborted(signal)
      const count = Math.min(block, length - start)
      const parts = reader.read(start, count)
      const data = new Float32Array(count * channels)
      for (let c = 0; c < channels; c++) {
        const part = parts[c]
        for (let i = 0; i < count; i++) if (part[i] > 1 || part[i] < -1) clipped++
        data.set(part.subarray(0, count), c * count)
      }
      const sample = new mb.AudioSample({ data, format: 'f32-planar', numberOfChannels: channels, sampleRate, timestamp: start / sampleRate })
      try {
        await source.add(sample)
      } finally {
        sample.close()
      }
      progress?.(Math.min(1, (start + count) / length))
    }
    source.close()
    await output.finalize()
  } catch (error) {
    try { await output.cancel() } catch { /* already finished or cancelled */ }
    throw error
  }
  return { data: new Uint8Array(output.target.buffer), clipped }
}

function toReader(audio) {
  return typeof audio.read === 'function' ? audio : arrayReader(audio.channels, audio.sampleRate)
}

/**
 * Saves audio ({ sampleRate, channels } or a reader) in the chosen format.
 * options: { format: 'wav' | 'm4a' | 'opus', bitDepth, bitrate (kbps) }.
 * `source` (the decoded original, optional) lets bitDepth 'auto' keep a 24-bit original.
 * Returns { data: Uint8Array, type, ext, clipped, description, sampleRate, numberOfChannels }.
 */
export async function encodeAudio(audio, options = {}, { signal, progress, source } = {}) {
  const format = options.format || 'wav'
  const spec = OUTPUT_FORMATS[format]
  if (!spec) throw new AudioToolError('Choose a format to save as.')
  let reader = toReader(audio)
  if (!reader.length) throw new AudioToolError('There is no audio left to save.')
  if (format === 'wav') {
    const depth = resolveBitDepth(options.bitDepth, source)
    const { bytes, clipped } = await writeWavAsync(reader, { bitDepth: depth, signal, progress })
    return {
      data: bytes, type: spec.type, ext: spec.ext, clipped, sampleRate: reader.sampleRate, numberOfChannels: reader.numberOfChannels,
      description: `WAV ${depth === 32 ? '32-bit float' : `${depth}-bit`}`,
    }
  }
  const bitrate = Number(options.bitrate || 192) * 1000
  const config = await findEncoderConfig(format, { sampleRate: reader.sampleRate, numberOfChannels: reader.numberOfChannels, bitrate })
  if (!config) throw new AudioToolError(NO_ENCODER(format))
  throwIfAborted(signal)
  let note = ''
  if (config.numberOfChannels !== reader.numberOfChannels || config.sampleRate !== reader.sampleRate) {
    let channels = reader.read(0, reader.length)
    if (config.numberOfChannels !== channels.length) {
      if (channels.length > 2) note = `${channelLabel(channels.length)} were mixed down to stereo for ${spec.label}.`
      channels = remix(channels, config.numberOfChannels)
    }
    if (config.sampleRate !== reader.sampleRate) {
      // Opus always runs at 48 kHz (the converter says so); a changed AAC rate would be a surprise.
      if (format === 'm4a') note = [note, `This browser’s AAC encoder cannot use ${formatRate(reader.sampleRate)}, so the audio was converted to ${formatRate(config.sampleRate)}.`].filter(Boolean).join(' ')
      channels = await resampleChannels(channels, reader.sampleRate, config.sampleRate, { signal, progress: progressSlice(progress, 0, 0.3) })
    }
    reader = arrayReader(channels, config.sampleRate)
  }
  const encodeProgress = progressSlice(progress, config.sampleRate === audio.sampleRate ? 0 : 0.3, 1)
  const { data, clipped } = await encodeWithMediabunny(reader, { codec: config.codec, container: format === 'opus' ? 'ogg' : 'mp4', bitrate: config.bitrate }, { signal, progress: encodeProgress })
  return {
    data, type: spec.type, ext: spec.ext, clipped, note, sampleRate: config.sampleRate, numberOfChannels: config.numberOfChannels,
    description: `${spec.label}, ${Math.round(config.bitrate / 1000)} kbps`,
  }
}

/** "WAV 16-bit · 44,100 Hz · stereo" */
export const describeOutput = encoded => `${encoded.description} · ${formatRate(encoded.sampleRate)} · ${channelLabel(encoded.numberOfChannels).toLowerCase()}`

function clippingNote(clipped) {
  return clipped ? `${clipped.toLocaleString('en-US')} sample${clipped === 1 ? ' was' : 's were'} above full scale and had to be clipped.` : ''
}

function plainError(error, file) {
  if (error instanceof AudioToolError) return error.message
  return `Something went wrong while processing ${file?.name || 'the file'}. The file may be damaged, in a format this browser cannot handle, or too large for the memory this browser allows.`
}

/**
 * For a run() that does not use processAudioFiles(): turns an error into { error } in plain
 * words (a stop is passed on as it is). `fallback` is used for unexpected errors, which on
 * long audio are usually the browser running out of memory.
 */
export function errorResult(error, fallback) {
  if (error?.name === 'AbortError') throw error
  return { error: error instanceof AudioToolError ? error.message : fallback }
}

/**
 * The run() loop shared by the file tools: read each file, change it, save it.
 *
 *   transform(audio, options, { signal, progress, file }) → {
 *     audio: { sampleRate, channels }   the result to save
 *     suffix?: string                   added to the file name ("song-louder.wav")
 *     parts?: [{ audio, suffix }]       instead of audio/suffix, to save several files
 *     stats?: [{ label, value }]        shown for a single file
 *     row?: string[]                    one table row per file when there are several
 *     note?: string
 *     error?: string                    this file could not be done (plain words)
 *   }
 *   settings: { suffix, columns (table headings for several files), keepName }
 */
export async function processAudioFiles(files, options, { signal, progress } = {}, transform, settings = {}) {
  if (!files?.length) return { error: 'Add an audio file.' }
  const problem = await encoderProblem(options)
  if (problem) return { error: problem }
  const outputs = []
  const rows = []
  const notes = []
  const failures = []
  let processed = 0
  let single = null
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const part = (from, to, label) => progressSlice(progress, (i + from) / files.length, (i + to) / files.length, label)
    try {
      part(0, 0.05, `Reading ${file.name}`)(0)
      const audio = await decodeAudioFile(file, { signal })
      const result = await transform(audio, options, { signal, progress: part(0.1, 0.8, `Working on ${file.name}`), file })
      throwIfAborted(signal)
      if (result.error) { failures.push(files.length === 1 ? result.error : `${file.name}: ${result.error}`); continue }
      const pieces = result.parts || [{ audio: result.audio, suffix: result.suffix }]
      const saved = []
      for (let k = 0; k < pieces.length; k++) {
        const saving = part(0.8 + (0.2 * k) / pieces.length, 0.8 + (0.2 * (k + 1)) / pieces.length, `Saving ${file.name}`)
        const encoded = await encodeAudio(pieces[k].audio, options, { signal, progress: saving, source: audio })
        const suffix = pieces[k].suffix ?? settings.suffix ?? ''
        saved.push({ name: settings.keepName ? outputName(file.name, '', encoded.ext) : outputName(file.name, suffix, encoded.ext), data: encoded.data, type: encoded.type, encoded })
      }
      processed++
      outputs.push(...saved.map(({ name, data, type }) => ({ name, data, type })))
      const totalBytes = saved.reduce((sum, s) => sum + s.data.length, 0)
      const fileNotes = [result.note, ...new Set(saved.map(s => s.encoded.note)), clippingNote(saved.reduce((sum, s) => sum + s.encoded.clipped, 0))].filter(Boolean)
      if (files.length === 1) {
        single = {
          stats: [
            ...(result.stats || []),
            { label: 'Saved as', value: describeOutput(saved[0].encoded) },
            { label: saved.length > 1 ? 'Total size' : 'File size', value: formatBytes(totalBytes) },
          ],
        }
        notes.push(...fileNotes)
      } else {
        if (result.row) rows.push([file.name, ...result.row, formatBytes(totalBytes)])
        notes.push(...fileNotes.map(n => `${file.name}: ${n}`))
      }
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      failures.push(files.length === 1 ? plainError(error, file) : `${file.name}: ${plainError(error, file)}`)
    }
  }
  progress?.(1, 'Done')
  if (!outputs.length) return { error: failures.join(' ') || 'Nothing could be processed.' }
  const note = [...notes, ...(failures.length ? [`Not processed: ${failures.join('; ')}`] : [])].join(' ')
  if (single) return { outputs, stats: single.stats, note: note || undefined }
  return {
    outputs,
    stats: [{ label: 'Files processed', value: `${processed} of ${files.length}` }],
    table: settings.columns && rows.length ? { columns: ['File', ...settings.columns, 'New size'], rows } : undefined,
    note: note || undefined,
  }
}

/** Duration change in words: "3:20.0 → 2:40.0". */
export const durationChange = (before, after) => `${formatDuration(before)} → ${formatDuration(after)}`
