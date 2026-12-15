// Names for the video tools: file types the tools accept, output containers with their
// extensions and MIME types, readable codec names from codec strings, and output file
// names. DOM-free so it runs in Node tests.

/** Video files the tools can open (what mediabunny reads, without HLS playlists). */
export const VIDEO_ACCEPT = 'video/*,.mp4,.m4v,.mov,.webm,.mkv,.ts,.mts,.m2ts'

/** Video and audio files, for the media inspector. */
export const MEDIA_ACCEPT = `${VIDEO_ACCEPT},audio/*,.m4a,.mp3,.wav,.ogg,.oga,.opus,.flac,.aac,.mka`

export const SUPPORTED_VIDEO_NAMES = 'MP4, MOV, M4V, WebM, MKV and MPEG-TS'
export const SUPPORTED_MEDIA_NAMES = 'MP4, MOV, M4A, WebM, MKV, MPEG-TS, MP3, WAV, FLAC, OGG and AAC'

/**
 * Output containers. `video` is used when the file has a picture, `audio` for sound only,
 * because an MP4 with only sound is an .m4a file that players should treat as audio.
 */
export const CONTAINERS = {
  mp4: { label: 'MP4', video: { ext: 'mp4', type: 'video/mp4' }, audio: { ext: 'm4a', type: 'audio/mp4' } },
  mov: { label: 'MOV (QuickTime)', video: { ext: 'mov', type: 'video/quicktime' }, audio: { ext: 'm4a', type: 'audio/mp4' } },
  webm: { label: 'WebM', video: { ext: 'webm', type: 'video/webm' }, audio: { ext: 'webm', type: 'audio/webm' } },
  mkv: { label: 'MKV (Matroska)', video: { ext: 'mkv', type: 'video/x-matroska' }, audio: { ext: 'mka', type: 'audio/x-matroska' } },
  ts: { label: 'MPEG-TS', video: { ext: 'ts', type: 'video/mp2t' }, audio: { ext: 'ts', type: 'video/mp2t' } },
  ogg: { label: 'OGG', video: null, audio: { ext: 'ogg', type: 'audio/ogg' } },
  mp3: { label: 'MP3', video: null, audio: { ext: 'mp3', type: 'audio/mpeg' } },
  aac: { label: 'AAC', video: null, audio: { ext: 'aac', type: 'audio/aac' } },
  wav: { label: 'WAV', video: null, audio: { ext: 'wav', type: 'audio/wav' } },
  flac: { label: 'FLAC', video: null, audio: { ext: 'flac', type: 'audio/flac' } },
}

/** Our container key for a mediabunny input format name ('MP4', 'WebM', …), or null. */
export function containerOfFormat(formatName) {
  switch (formatName) {
    case 'MP4': return 'mp4'
    case 'QuickTime File Format': return 'mov'
    case 'WebM': return 'webm'
    case 'Matroska': return 'mkv'
    case 'MPEG Transport Stream': return 'ts'
    case 'Ogg': return 'ogg'
    case 'MP3': return 'mp3'
    case 'ADTS': return 'aac'
    case 'WAVE': return 'wav'
    case 'FLAC': return 'flac'
    default: return null
  }
}

/** Readable names for mediabunny's format names. */
export function formatLabel(formatName) {
  switch (formatName) {
    case 'QuickTime File Format': return 'QuickTime (MOV)'
    case 'Matroska': return 'Matroska (MKV)'
    case 'MPEG Transport Stream': return 'MPEG-TS'
    case 'ADTS': return 'AAC (ADTS)'
    case 'WAVE': return 'WAV'
    default: return formatName || 'Unknown'
  }
}

/** Container for a video job that should keep the input's format when it can, else MP4. */
export function sameContainer(formatName) {
  const key = containerOfFormat(formatName)
  return key && CONTAINERS[key].video ? key : 'mp4'
}

/** Container that can hold an audio codec without re-encoding it, for "extract the original sound". */
export function audioContainerForCodec(codec) {
  switch (codec) {
    case 'aac': return 'mp4'
    case 'mp3': return 'mp3'
    case 'opus':
    case 'vorbis': return 'ogg'
    case 'flac': return 'flac'
    default:
      if (/^pcm-|^ulaw$|^alaw$/.test(codec || '')) return 'wav'
      return 'mkv'
  }
}

const VIDEO_NAMES = { avc: 'H.264 (AVC)', hevc: 'H.265 (HEVC)', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', prores: 'Apple ProRes' }
const AUDIO_NAMES = {
  aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'Dolby Digital (AC-3)',
  eac3: 'Dolby Digital Plus (E-AC-3)', dts: 'DTS', truehd: 'Dolby TrueHD', ulaw: 'G.711 μ-law', alaw: 'G.711 A-law',
  webvtt: 'WebVTT subtitles',
}

const AVC_PROFILES = { 66: 'Baseline', 77: 'Main', 88: 'Extended', 100: 'High', 110: 'High 10', 122: 'High 4:2:2', 244: 'High 4:4:4' }
const HEVC_PROFILES = { 1: 'Main', 2: 'Main 10', 3: 'Main Still Picture', 4: 'Range Extensions' }
const AV1_PROFILES = { 0: 'Main', 1: 'High', 2: 'Professional' }
const AAC_TYPES = { 1: 'AAC Main', 2: 'AAC-LC', 3: 'AAC SSR', 4: 'AAC LTP', 5: 'HE-AAC', 29: 'HE-AAC v2', 23: 'AAC-LD', 39: 'AAC-ELD' }

/** Details read from a codec string such as "avc1.640028" or "vp09.00.10.08". */
export function codecDetails(codec, codecString) {
  const s = String(codecString || '')
  const parts = s.split('.')
  if (codec === 'avc' && /^avc[13]\.[0-9a-f]{6}$/i.test(s)) {
    const hex = parts[1]
    const profile = parseInt(hex.slice(0, 2), 16)
    const constraints = parseInt(hex.slice(2, 4), 16)
    const level = parseInt(hex.slice(4, 6), 16)
    let name = AVC_PROFILES[profile] || `profile ${profile}`
    if (profile === 66 && constraints & 0x40) name = 'Constrained Baseline'
    return { profile: name, level: level === 9 ? '1b' : (level / 10).toFixed(1) }
  }
  if (codec === 'hevc' && /^(hvc1|hev1)\./i.test(s) && parts.length >= 4) {
    const profile = Number(parts[1].replace(/^[A-C]/i, ''))
    const tierLevel = /^([LH])(\d+)$/i.exec(parts[3])
    return {
      profile: HEVC_PROFILES[profile] || `profile ${profile}`,
      level: tierLevel ? `${(Number(tierLevel[2]) / 30).toFixed(1)}${tierLevel[1].toUpperCase() === 'H' ? ' (High tier)' : ''}` : undefined,
    }
  }
  if (codec === 'vp9' && /^vp09\.\d{2}\.\d{2}\.\d{2}/.test(s)) {
    return { profile: String(Number(parts[1])), level: (Number(parts[2]) / 10).toFixed(1), bitDepth: Number(parts[3]) }
  }
  if (codec === 'av1' && /^av01\.\d\.\d{2}[MH]\.\d{2}/.test(s)) {
    const idx = Number(parts[2].slice(0, 2))
    return {
      profile: AV1_PROFILES[Number(parts[1])] || `profile ${parts[1]}`,
      level: `${2 + (idx >> 2)}.${idx & 3}${parts[2][2] === 'H' ? ' (High tier)' : ''}`,
      bitDepth: Number(parts[3]),
    }
  }
  if (codec === 'aac' && /^mp4a\.40\.\d+$/i.test(s)) return { type: AAC_TYPES[Number(parts[2])] || 'AAC' }
  return {}
}

/** "H.264 (AVC), High profile, level 4.0", "AAC-LC", "PCM 16-bit", "Opus". */
export function codecLabel(codec, codecString) {
  if (!codec) return codecString ? `Unknown (${codecString})` : 'Unknown'
  const d = codecDetails(codec, codecString)
  if (VIDEO_NAMES[codec]) {
    const bits = [VIDEO_NAMES[codec]]
    if (d.profile) bits.push(codec === 'vp9' ? `profile ${d.profile}` : `${d.profile} profile`)
    if (d.level) bits.push(`level ${d.level}`)
    if (d.bitDepth && d.bitDepth !== 8) bits.push(`${d.bitDepth}-bit`)
    return bits.join(', ')
  }
  if (codec === 'aac') return d.type || 'AAC'
  if (AUDIO_NAMES[codec]) return AUDIO_NAMES[codec]
  const pcm = /^pcm-([suf])(\d+)(be)?$/.exec(codec)
  if (pcm) return `PCM ${pcm[2]}-bit${pcm[1] === 'f' ? ' float' : pcm[1] === 'u' ? ' unsigned' : ''}${pcm[3] ? ' big-endian' : ''}`
  return codec
}

/** "Mono", "Stereo", "5.1 surround". */
export function channelLabel(n) {
  switch (n) {
    case 1: return 'Mono'
    case 2: return 'Stereo'
    case 3: return '3 channels (2.1)'
    case 6: return '6 channels (5.1 surround)'
    case 8: return '8 channels (7.1 surround)'
    default: return n > 0 ? `${n} channels` : '—'
  }
}

/** "48 kHz", "44.1 kHz". */
export function sampleRateLabel(hz) {
  if (!(hz > 0)) return '—'
  return `${Math.round(hz / 100) / 10} kHz`
}

let languageNames = null

/** "English (eng)" from an ISO 639-2 code; '' for "und" (undetermined). */
export function languageLabel(code) {
  if (!code || code === 'und') return ''
  try {
    languageNames ??= new Intl.DisplayNames(['en'], { type: 'language' })
    const name = languageNames.of(code)
    return name && name.toLowerCase() !== code.toLowerCase() ? `${name} (${code})` : code
  } catch {
    return code
  }
}

/** "holiday.final" from "holiday.final.mov". */
export function stemOf(name) {
  const base = String(name || '').split(/[\\/]/).pop()
  const dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base
  return stem.replace(/[\\/:*?"<>|\u0000-\u001F]/g, '-').trim() || 'video'
}

/** "holiday-trimmed.mp4" from ("holiday.mov", "trimmed", "mp4"). */
export function outputName(name, suffix, ext) {
  const stem = stemOf(name)
  return `${stem}${suffix ? `-${suffix}` : ''}.${String(ext).replace(/^\./, '')}`
}
