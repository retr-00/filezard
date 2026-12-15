// The conversion engine shared by the video tools: opens a file with mediabunny,
// converts it (copying streams when it can, re-encoding with the browser's WebCodecs
// encoders when it must) and turns every failure into plain words.
//
// Imports in Node (mediabunny is pure JavaScript), so the copy-only jobs (mute, remux,
// fast trim, rotation by metadata, original-sound extraction) and file inspection run in
// tests. Jobs that re-encode need WebCodecs; without it they return a clear error.
import {
  Input, Output, Conversion, BlobSource, BufferTarget, Quality, ConversionCanceledError, AudioSample, canEncodeAudio, canEncodeVideo,
  MP4, QTFF, MATROSKA, WEBM, WAVE, OGG, FLAC, MP3, ADTS, MPEG_TS,
  Mp4OutputFormat, MovOutputFormat, WebMOutputFormat, MkvOutputFormat, MpegTsOutputFormat,
  OggOutputFormat, Mp3OutputFormat, AdtsOutputFormat, WavOutputFormat, FlacOutputFormat,
} from 'mediabunny'
import { CONTAINERS, SUPPORTED_MEDIA_NAMES, codecLabel, outputName, sameContainer } from './media-video-names.js'
import { formatDuration } from './media-video-time.js'
import { formatBytes } from '../util.js'

export { Quality, AudioSample }

/** Formats the tools read: everything mediabunny reads except HLS playlists. */
export const READABLE_FORMATS = [MP4, QTFF, MATROSKA, WEBM, MPEG_TS, WAVE, OGG, FLAC, MP3, ADTS]

/** Whether this browser can decode and encode video frames (WebCodecs). */
export const canReencodeVideo = () => typeof globalThis.VideoEncoder === 'function' && typeof globalThis.VideoDecoder === 'function'
/** Whether this browser can decode and encode sound (WebCodecs audio; Safari added it later than video). */
export const canReencodeAudio = () => typeof globalThis.AudioEncoder === 'function' && typeof globalThis.AudioDecoder === 'function'

export const NO_VIDEO_CODECS = 'This needs your browser to decode and re-encode the video, and this browser cannot: it does not support WebCodecs. Use a recent Chrome or Edge, Firefox on a computer, or Safari 16.4 or later.'
export const NO_AUDIO_CODECS = 'This needs your browser to re-encode the sound, and this browser cannot: it does not support WebCodecs audio. Use a recent Chrome, Edge or Firefox, or the newest Safari.'

/** A note for specs whose every run re-encodes video; empty where WebCodecs exists. */
export const reencodeNote = () => (canReencodeVideo() ? '' : `Heads up: ${NO_VIDEO_CODECS}`)

/** An error whose message is already in plain words for the page. */
export class VideoToolError extends Error {
  constructor(message) {
    super(message)
    this.name = 'VideoToolError'
  }
}

/** Plain words for anything that went wrong while reading or converting. */
export function friendlyError(error) {
  if (error instanceof VideoToolError) return error.message
  const name = error?.name || ''
  const message = String(error?.message || '')
  if (name === 'UnsupportedInputFormatError') return `This file is not in a format this tool can read. Supported: ${SUPPORTED_MEDIA_NAMES}.`
  if (name === 'NotReadableError' || name === 'NotFoundError') return 'The file could not be read. It may have been moved or deleted since you chose it.'
  if (name === 'QuotaExceededError' || /out of memory|allocation failed|invalid array length|array buffer/i.test(message)) {
    return 'Your device ran out of memory for this video. Try a shorter clip, a lower resolution, or a computer with more memory.'
  }
  if (name === 'EncodingError' || /encoder|encode/i.test(message)) {
    // The picture's or the sound's encoder: both report the same way.
    return 'The browser’s encoder stopped with an error. Try a lower resolution or another output format.'
  }
  if (/decoder|decode/i.test(message)) return 'The browser could not decode part of this video. The file may be damaged, or use a variant of its format this browser cannot play.'
  return 'The video could not be processed. It may be damaged, or use a format this browser cannot handle.'
}

/** Opens a file for reading. Throws a VideoToolError if it is not a format we read. */
export async function openInput(file) {
  const input = new Input({ formats: READABLE_FORMATS, source: new BlobSource(file) })
  let readable = false
  try {
    readable = await input.canRead()
  } catch {
    readable = false
  }
  if (!readable) {
    input.dispose()
    throw new VideoToolError(`This file is not in a format this tool can read. Supported: ${SUPPORTED_MEDIA_NAMES}.`)
  }
  return input
}

/**
 * The facts the tools plan with: format, length, and the main video and audio tracks.
 * `fps: true` also estimates the frame rate (reads the first few hundred frames' timings).
 */
export async function probe(input, { fps = false } = {}) {
  const format = await input.getFormat()
  const duration = await input.computeDuration()
  const videoTrack = await input.getPrimaryVideoTrack()
  const audioTrack = await input.getPrimaryAudioTrack()
  const video = videoTrack && {
    track: videoTrack,
    codec: await videoTrack.getCodec(),
    codecString: await videoTrack.getCodecParameterString(),
    // Whole pixels: the encoder, crop and canvas options all need integers.
    width: Math.round(await videoTrack.getDisplayWidth()),
    height: Math.round(await videoTrack.getDisplayHeight()),
    rotation: await videoTrack.getRotation(),
    fps: fps ? (await videoTrack.computeFrameRateMetrics()).bestGuessFrameRate : null,
  }
  const audio = audioTrack && {
    track: audioTrack,
    codec: await audioTrack.getCodec(),
    codecString: await audioTrack.getCodecParameterString(),
    channels: await audioTrack.getNumberOfChannels(),
    sampleRate: await audioTrack.getSampleRate(),
    bitrate: (await audioTrack.getAverageBitrate()) ?? (await audioTrack.getBitrate()),
  }
  return { formatName: format.name, duration, video, audio }
}

function outputFormat(key) {
  switch (key) {
    case 'mp4': return new Mp4OutputFormat()
    case 'mov': return new MovOutputFormat()
    case 'webm': return new WebMOutputFormat()
    case 'mkv': return new MkvOutputFormat()
    case 'ts': return new MpegTsOutputFormat()
    case 'ogg': return new OggOutputFormat()
    case 'mp3': return new Mp3OutputFormat()
    case 'aac': return new AdtsOutputFormat()
    case 'wav': return new WavOutputFormat()
    case 'flac': return new FlacOutputFormat()
    default: throw new VideoToolError('Choose an output format.')
  }
}

/** Codecs an output container can hold, as mediabunny lists them: { video: [...], audio: [...] }. */
export function containerCodecs(key) {
  const format = outputFormat(key)
  return { video: format.getSupportedVideoCodecs(), audio: format.getSupportedAudioCodecs() }
}

/** The codecs inside a finished file, for reporting what was copied or re-encoded. */
export async function codecsOf(data) {
  const input = new Input({ formats: READABLE_FORMATS, source: new BlobSource(new Blob([data])) })
  try {
    const video = await input.getPrimaryVideoTrack()
    const audio = await input.getPrimaryAudioTrack()
    return {
      video: video ? { codec: await video.getCodec(), codecString: await video.getCodecParameterString() } : null,
      audio: audio ? { codec: await audio.getCodec(), codecString: await audio.getCodecParameterString() } : null,
    }
  } catch {
    return { video: null, audio: null }
  } finally {
    input.dispose()
  }
}

const KIND_WORD = { video: 'video', audio: 'sound', subtitle: 'subtitles' }

async function discardMessage(entry, containerKey, requestedCodec) {
  const kind = entry.track.type
  const word = KIND_WORD[kind] || kind
  const codec = await entry.track.getCodec().catch(() => null)
  const label = CONTAINERS[containerKey]?.label || containerKey.toUpperCase()
  switch (entry.reason) {
    case 'undecodable_source_codec':
      if (kind === 'video' && !canReencodeVideo()) return NO_VIDEO_CODECS
      if (kind === 'audio' && !canReencodeAudio()) return NO_AUDIO_CODECS
      return `This browser cannot decode the ${word} in this file (${codecLabel(codec)}). Try Chrome or Edge, or another file.`
    case 'no_encodable_target_codec':
      if (kind === 'video' && !canReencodeVideo()) return NO_VIDEO_CODECS
      if (kind === 'audio' && !canReencodeAudio()) return NO_AUDIO_CODECS
      return requestedCodec
        ? `This browser cannot encode ${word} as ${codecLabel(requestedCodec)}. Choose another codec or format.`
        : `This browser cannot encode ${word} in a form that fits ${label}. Choose another output format.`
    case 'unknown_source_codec':
      return `The ${word} in this file uses a format this tool does not recognise.`
    case 'max_track_count_reached':
    case 'max_track_count_of_type_reached':
      return `${label} files cannot hold this ${word}.`
    case 'cannot_copy':
      return `The ${word} cannot be copied without re-encoding.`
    default:
      return `The ${word} could not be converted.`
  }
}

/**
 * Converts a file. `plan`:
 *   container      'mp4' | 'mov' | 'webm' | 'mkv' | 'ts' | 'ogg' | 'mp3' | 'aac' | 'wav' | 'flac' | 'same'
 *   video, audio   mediabunny ConversionVideoOptions / ConversionAudioOptions ({ discard: true } to drop)
 *   trim           { start, end } in seconds
 *   copy           mediabunny copy options, or false to always re-encode; the default copies
 *                  whenever it can and allows a small timestamp shift (needed for AAC priming
 *                  and Opus pre-skip in some containers)
 *   requireVideo / requireAudio   fail (instead of writing a file without it) when that track is lost
 *   suffix         added to the output file name ("compressed" makes "clip-compressed.mp4")
 *   input          an Input already opened by the caller (it stays open)
 *   label          progress label
 *   keepTags       copy the input's tags (title, comment, dates, cover art and, when the type
 *                  stays the same, raw tags such as a phone's location and camera model). Off by
 *                  default: the new file gets none of them, only a creation time of now.
 * Resolves to { name, data, type, container, kept: { video, audio }, notes } or null when stopped.
 * Throws VideoToolError (plain words) when the result would not be what was asked for.
 */
export async function convertFile(file, plan, { progress, signal } = {}) {
  const input = plan.input || await openInput(file)
  const ownsInput = !plan.input
  let conversion = null
  const onAbort = () => { conversion?.cancel().catch(() => {}) }
  signal?.addEventListener('abort', onAbort)
  try {
    const formatName = (await input.getFormat()).name
    const key = plan.container === 'same' || !plan.container ? sameContainer(formatName) : plan.container
    const container = CONTAINERS[key]
    if (!container) throw new VideoToolError('Choose an output format.')
    const output = new Output({ format: outputFormat(key), target: new BufferTarget() })
    conversion = await Conversion.init({
      input,
      output,
      video: plan.video,
      audio: plan.audio,
      trim: plan.trim,
      copy: plan.copy ?? { shiftTolerance: Infinity },
      // mediabunny copies every tag unless told otherwise; an empty set writes none.
      tags: plan.keepTags ? undefined : {},
      showWarnings: false,
    })
    if (signal?.aborted) {
      await conversion.cancel().catch(() => {})
      return null
    }

    const lost = conversion.discardedTracks.filter(d => d.reason !== 'discarded_by_user')
    const used = type => conversion.utilizedTracks.some(t => t.type === type)
    const lostOf = type => lost.filter(d => d.track.type === type)
    const requested = type => plan[type]?.codec
    if (plan.requireVideo && !used('video')) {
      throw new VideoToolError(lostOf('video').length ? await discardMessage(lostOf('video')[0], key, requested('video')) : 'This file has no video picture to work with.')
    }
    if (plan.requireAudio && !used('audio')) {
      throw new VideoToolError(lostOf('audio').length ? await discardMessage(lostOf('audio')[0], key, requested('audio')) : 'This file has no sound track.')
    }
    if (!conversion.isValid || !conversion.utilizedTracks.length) {
      throw new VideoToolError(lost.length ? await discardMessage(lost[0], key, requested(lost[0].track.type)) : 'Nothing in this file could be converted.')
    }

    const notes = []
    if (lostOf('video').length && used('video')) notes.push('An extra video track in the file could not be kept.')
    if (lostOf('audio').length) {
      notes.push(used('audio')
        ? 'Some extra sound tracks could not be kept; the main one is included.'
        : `The new file has no sound: ${(await discardMessage(lostOf('audio')[0], key, requested('audio'))).replace(/\.$/, '')}.`)
    }
    // mediabunny converts picture and sound only; say so rather than drop subtitles quietly.
    if ((await input.getTracks()).some(t => t.type === 'subtitle')) notes.push('Subtitle tracks in the original are not copied to the new file.')

    const label = plan.label || 'Converting'
    conversion.onProgress = fraction => progress?.(Math.min(0.99, Math.max(0, fraction)), label)
    await conversion.execute()
    if (signal?.aborted) return null
    const buffer = output.target.buffer
    if (!buffer) throw new VideoToolError('The converted file came out empty.')
    const kept = { video: used('video'), audio: used('audio') }
    const flavour = kept.video ? container.video : container.audio
    return {
      name: outputName(file.name, plan.suffix, flavour.ext),
      data: new Uint8Array(buffer),
      type: flavour.type,
      container: key,
      kept,
      notes,
    }
  } catch (error) {
    if (signal?.aborted || error instanceof ConversionCanceledError) return null
    throw error
  } finally {
    signal?.removeEventListener('abort', onAbort)
    if (ownsInput) input.dispose()
  }
}

/**
 * Runs a FileTool job on one file: opens it, reads its facts, lets `build(info, input)`
 * return a conversion plan (or { error }), converts, and lets `plan.finish(out, info)`
 * shape the result. Every failure becomes { error } in plain words; Stop gives {}.
 */
export async function videoJob(file, { progress, signal } = {}, build) {
  if (!file) return { error: 'Add a video file.' }
  let input = null
  try {
    progress?.(0, 'Reading the file')
    input = await openInput(file)
    const info = await probe(input, { fps: true })
    if (signal?.aborted) return {}
    const plan = await build(info, input)
    if (!plan || plan.error || plan.result) return plan?.result || plan || {}
    const out = await convertFile(file, { ...plan, input }, { progress, signal })
    if (!out) return {}
    progress?.(1, 'Done')
    return plan.finish ? plan.finish(out, info) : sizeResult(file, out)
  } catch (error) {
    if (signal?.aborted) return {}
    return { error: friendlyError(error) }
  } finally {
    input?.dispose()
  }
}

// ── Trimming ─────────────────────────────────────────────────────────────────

/**
 * The convertFile plan for Trim Video. Fast copies whole key-frame groups; Exact re-encodes
 * the picture from the chosen frame. Copied sound normally reaches back before the start so
 * its decoder can settle (0.4 s for Opus). MP4 and MOV hide that lead-in with an edit list;
 * WebM, MKV and MPEG-TS cannot, so an exact cut there would start early on a still first
 * frame. Exact cuts into those keep only the sound packets inside the range instead.
 * `container` is the output's key: sameContainer() of the input's format.
 */
export function trimPlan({ start, end, exact, container }) {
  const hidesLeadIn = container === 'mp4' || container === 'mov'
  return {
    container: 'same',
    trim: { start, end },
    video: exact ? { forceTranscode: true, quality: new Quality('high') } : undefined,
    copy: { shiftTolerance: Infinity, ...(exact && !hidesLeadIn ? { boundaryPolicy: 'shrink' } : {}) },
    requireVideo: true,
    suffix: 'trimmed',
    label: exact ? 'Trimming and re-encoding' : 'Trimming',
  }
}

/**
 * Where a finished file's picture starts and ends as players show it, in seconds. Frames
 * before 0 are not shown (that is how MP4 and MOV hide a fast trim's lead-in).
 * Null when the file has no picture or cannot be read.
 */
export async function shownSpan(data) {
  let input = null
  try {
    // Inside the try: a failure here (memory on a huge file) only loses this reading, not the result.
    input = new Input({ formats: READABLE_FORMATS, source: new BlobSource(new Blob([data])) })
    const video = await input.getPrimaryVideoTrack()
    if (!video) return null
    return { start: Math.max(0, await video.getFirstTimestamp()), end: await video.computeDuration() }
  } catch {
    return null
  } finally {
    input?.dispose()
  }
}

/**
 * The note under a trim result. `early` is how many seconds of picture a fast trim kept
 * before the chosen start (the frames from the key frame before it, which WebM and MKV
 * cannot hide); `container` is the output's key.
 */
export function trimNote({ exact, early = 0, container }) {
  if (exact) return ''
  if (early > 0.1) {
    return `This copy starts ${formatDuration(early)} before your chosen start, at the key frame before it: ${CONTAINERS[container]?.label || 'these'} files cannot hide the frames in between. Choose Exact for a frame-accurate cut.`
  }
  return 'Fast trim keeps whole key-frame groups, so some players show a moment before your chosen start. Choose Exact for a frame-accurate cut.'
}

// ── Sound encoders ───────────────────────────────────────────────────────────

/** AAC bit rates to fall back on, highest first. Windows' encoder accepts only 96 to 192 kbit/s. */
const AAC_KBPS = [320, 256, 192, 160, 128, 96, 64]

/**
 * An AAC bit rate the browser's encoder accepts: `kbps` itself, else the nearest one below it
 * (or above it, when none below is accepted). `accepts(kbps)` resolves to true or false.
 * Gives back `kbps` when none is accepted, so the usual "cannot encode" message explains why.
 */
export async function acceptedAacKbps(kbps, accepts) {
  const below = AAC_KBPS.filter(k => k < kbps)
  const above = AAC_KBPS.filter(k => k > kbps).reverse()
  for (const k of [kbps, ...below, ...above]) {
    if (await accepts(k)) return k
  }
  return kbps
}

/** The shape mediabunny's conversion falls back to when an encoder refuses the sound's own. */
const AAC_FALLBACK = { channels: 2, sampleRate: 48000 }

/**
 * accepts() for acceptedAacKbps: whether this browser encodes this sound as AAC at a rate (never
 * without WebCodecs). An AAC encoder may take only some sample rates and channel counts. For
 * sound in another shape mediabunny, asked for AAC, resamples to 48 kHz stereo, so that shape
 * counts as well: without it such sound would be reported as "cannot make AAC". It counts only
 * when the encoder takes the sound's own shape at none of the usual rates: a lower rate in its
 * own shape keeps the channels and sample rate, and is chosen before a resample or downmix.
 */
export const aacAccepts = (audio) => {
  const encodes = (numberOfChannels, sampleRate, kbps) => canEncodeAudio('aac', {
    numberOfChannels, sampleRate, quality: new Quality({ bitrate: kbps * 1000 }),
  }).catch(() => false)
  const own = kbps => encodes(audio.channels, audio.sampleRate, kbps)
  // Asked once, and only when a rate is refused in the sound's own shape.
  let ownShape = null
  const takesOwnShape = () => (ownShape ??= (async () => {
    for (const kbps of AAC_KBPS) if (await own(kbps)) return true
    return false
  })())
  return async kbps => (await own(kbps))
    || (!(await takesOwnShape()) && encodes(AAC_FALLBACK.channels, AAC_FALLBACK.sampleRate, kbps))
}

/** Whether this browser can encode a picture of this size as H.264 (never without WebCodecs). Sizes are rounded up to even, as encoding does. */
export const canMakeH264 = video => canEncodeVideo('avc', {
  width: video.width + (video.width % 2), height: video.height + (video.height % 2), quality: new Quality('high'),
}).catch(() => false)

/** The usual result: the new file, its size against the original, and any notes. */
export function sizeResult(file, out, extraStats = [], extraNotes = []) {
  const change = file.size > 0 ? out.data.length / file.size - 1 : 0
  return {
    outputs: [{ name: out.name, data: out.data, type: out.type }],
    stats: [
      { label: 'Original', value: formatBytes(file.size) },
      { label: 'New file', value: formatBytes(out.data.length) },
      { label: change <= 0 ? 'Smaller by' : 'Larger by', value: `${Math.abs(Math.round(change * 100))}%` },
      ...extraStats,
    ],
    note: [...out.notes, ...extraNotes].filter(Boolean).join(' ') || undefined,
  }
}
