// Helpers for the voice recorder: which recording format to ask the browser for,
// file names, the level meter and microphone errors in plain words. DOM-free.

/**
 * Formats to try with MediaRecorder, best first: Opus in WebM or Ogg, then AAC in MP4 for
 * browsers that cannot record Opus (Safari before 18.4; later versions record WebM too).
 */
export const RECORDING_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm', 'audio/ogg']

/** The first type the browser supports, or '' to let it choose. */
export function pickRecordingType(isTypeSupported) {
  for (const type of RECORDING_TYPES) {
    try {
      if (isTypeSupported(type)) return type
    } catch { /* some browsers throw for types they do not know */ }
  }
  return ''
}

/** File extension for a recorded MIME type. */
export function extensionFor(type) {
  const t = String(type || '').toLowerCase()
  if (t.includes('ogg')) return 'ogg'
  if (t.includes('mp4') || t.includes('aac') || t.includes('m4a')) return 'm4a'
  if (t.includes('wav')) return 'wav'
  return 'webm'
}

/** "WebM (Opus)", "M4A (AAC)" … for a recorded MIME type. */
export function describeRecordingType(type) {
  const t = String(type || '').toLowerCase()
  const codec = t.includes('opus') ? 'Opus' : t.includes('mp4a') || t.includes('aac') ? 'AAC' : t.includes('vorbis') ? 'Vorbis' : ''
  const ext = extensionFor(t)
  const container = { webm: 'WebM', ogg: 'Ogg', m4a: 'M4A', wav: 'WAV' }[ext]
  return codec ? `${container} (${codec})` : container
}

const two = n => String(n).padStart(2, '0')

/** "recording-2026-12-08-14-03-22.webm" (local time). */
export function recordingName(date, ext) {
  return `recording-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}.${ext}`
}

/** "0:05", "12:34", "1:02:03" */
export function clock(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

/** Meter position (0–100) for a level: −60 dBFS and below is empty, 0 dBFS is full. */
export function levelPercent(level) {
  if (!(level > 0)) return 0
  const db = 20 * Math.log10(level)
  return Math.round(Math.min(100, Math.max(0, ((db + 60) / 60) * 100)))
}

/** Root-mean-square and peak of a block of samples (for the live meter). */
export function blockLevels(samples) {
  let sum = 0
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i]
    sum += v * v
    const a = Math.abs(v)
    if (a > peak) peak = a
  }
  return { rms: samples.length ? Math.sqrt(sum / samples.length) : 0, peak }
}

/** Why recording cannot work here, in plain words, or '' when it can. */
export function recordingProblem({ secure, hasGetUserMedia, hasRecorder }) {
  if (!secure) return 'Recording needs a secure page (an https address). Open Filezard over https and try again.'
  if (!hasGetUserMedia) return 'This browser cannot use a microphone. Try a recent version of Chrome, Edge, Firefox or Safari.'
  if (!hasRecorder) return 'This browser cannot record audio. Try a recent version of Chrome, Edge, Firefox or Safari.'
  return ''
}

/** A microphone error from getUserMedia or MediaRecorder in plain words. */
export function microphoneErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'Microphone access was blocked. Allow it for this site (usually from the icon in the address bar) and try again.'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'No microphone was found. Connect one, or pick another microphone, and try again.'
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'The microphone is busy or could not be started. Close other apps or tabs that use it and try again.'
    default:
      return 'The microphone could not be started. Check that one is connected and allowed for this site.'
  }
}

/**
 * Rewrites a WebM recording into a fresh WebM file without re-encoding, so it gets a
 * proper duration and seek index (Chrome's recordings have neither, so some players
 * cannot show their length or jump around in them). The result is read back and
 * checked against `expectedSeconds`; on any doubt this returns null and the original
 * recording should be kept. Uses mediabunny, loaded on first use.
 */
export async function remuxRecording(blob, expectedSeconds) {
  let mb
  try { mb = await import('mediabunny') } catch { return null }
  let input = null
  let check = null
  try {
    input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS })
    if ((await input.getFormat()).name !== 'WebM') return null
    const output = new mb.Output({ format: new mb.WebMOutputFormat(), target: new mb.BufferTarget() })
    const conversion = await mb.Conversion.init({ input, output, showWarnings: false })
    if (!conversion.isValid) return null
    await conversion.execute()
    const fixed = new Blob([output.target.buffer], { type: blob.type || 'audio/webm' })
    check = new mb.Input({ source: new mb.BlobSource(fixed), formats: mb.ALL_FORMATS })
    const track = await check.getPrimaryAudioTrack()
    const duration = await check.computeDuration()
    if (!track || !(duration > 0)) return null
    if (expectedSeconds > 0 && Math.abs(duration - expectedSeconds) > Math.max(1, expectedSeconds * 0.1)) return null
    return fixed
  } catch {
    return null
  } finally {
    try { input?.dispose() } catch { /* already gone */ }
    try { check?.dispose() } catch { /* already gone */ }
  }
}
