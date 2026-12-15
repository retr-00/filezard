// Helpers for the screen and webcam recorders: which recording format to ask the browser
// for, plain-words errors for capture failures, file names, and tidying the recording
// afterwards (MediaRecorder writes files without a proper length or seek index; copying
// the streams into a fresh file with mediabunny fixes that). DOM-free and tested in Node.
import { convertFile } from './media-video-engine.js'

/** Recording formats in order of preference. MP4 plays everywhere; WebM is the fallback. */
const MP4_TYPES = {
  withAudio: ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4'],
  videoOnly: ['video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4'],
}
const WEBM_TYPES = {
  withAudio: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
  videoOnly: ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'],
}

/**
 * The MediaRecorder type to use. `preference` is 'mp4' or 'webm'; the other format is
 * used when the preferred one is not supported. `isSupported` is MediaRecorder.isTypeSupported.
 * Returns '' when nothing fits (the browser then picks its own default).
 */
export function pickRecorderType(preference, audio, isSupported) {
  const key = audio ? 'withAudio' : 'videoOnly'
  const order = preference === 'webm' ? [WEBM_TYPES, MP4_TYPES] : [MP4_TYPES, WEBM_TYPES]
  for (const group of order) {
    for (const type of group[key]) {
      try {
        if (isSupported(type)) return type
      } catch {
        // Some browsers throw for unknown strings; treat that as "no".
      }
    }
  }
  return ''
}

/** The file extension for a recorded MIME type. */
export const recordingExtension = type => (/mp4/i.test(type || '') ? 'mp4' : 'webm')

const pad = n => String(n).padStart(2, '0')

/** "screen-recording-2026-12-08-153045" from a local date and time. */
export function recordingBaseName(prefix, date) {
  return `${prefix}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

/** "1:05" or "1:02:05" for a running recording timer. */
export function clockLabel(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/**
 * Elapsed recording time from start/pause events, without the paused stretches.
 * `segments` is [{ start, end }] in milliseconds, the last one open (end null) while recording.
 */
export function recordedMs(segments, now) {
  return segments.reduce((sum, s) => sum + Math.max(0, (s.end ?? now) - s.start), 0)
}

/** Why screen recording cannot start here, or '' when it can. */
export function screenUnavailableReason({ secure, hasDisplayMedia, hasRecorder }) {
  if (!secure) return 'Screen recording only works on secure (https) pages. Open this site over https and try again.'
  if (!hasDisplayMedia) return 'This browser cannot record the screen. It works in Chrome, Edge, Firefox and Safari on a computer; most phones do not allow it.'
  if (!hasRecorder) return 'This browser cannot record video. Try an up-to-date Chrome, Edge, Firefox or Safari.'
  return ''
}

/** Why camera recording cannot start here, or '' when it can. */
export function cameraRecordingUnavailableReason({ secure, hasUserMedia, hasRecorder }) {
  if (!secure) return 'The camera only works on secure (https) pages. Open this site over https and try again.'
  if (!hasUserMedia) return 'This browser cannot use a camera. Try an up-to-date Chrome, Edge, Firefox or Safari.'
  if (!hasRecorder) return 'This browser cannot record video. Try an up-to-date Chrome, Edge, Firefox or Safari.'
  return ''
}

/**
 * Plain words for a failed getDisplayMedia / getUserMedia call.
 * `what` names the devices involved, e.g. 'screen', 'camera and microphone', 'microphone'.
 */
export function captureErrorMessage(error, what = 'camera') {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return what === 'screen'
        ? 'Screen sharing was cancelled or blocked. Press Start and choose a screen, window or tab to record.'
        : `Access to the ${what} was blocked. Allow it for this site (look for the icon in the address bar or your browser settings), then try again.`
    case 'SecurityError':
      return `The ${what} cannot be used on this page. Open the site over https and try again.`
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return `No ${what} was found. Connect one, or check that it is switched on and not disabled in your system settings.`
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return `The ${what} could not start. Another app or tab may be using it; close it and try again.`
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return `The ${what} cannot use the chosen settings. Pick another device or a lower resolution.`
    case 'NotSupportedError':
      return `This browser cannot record from the ${what}.`
    default:
      return `The ${what} could not be started. Reload the page and try again.`
  }
}

/**
 * Copies a finished recording into a clean file of the same type, so it has a length and
 * seeks properly in every player. If that fails, or the recording is larger than
 * `maxBytes` (copying needs a second copy in memory), it is returned as it is.
 * Resolves to { name, data, type, tidied }.
 */
export async function tidyRecording(blob, baseName, { maxBytes = 1024 ** 3 } = {}) {
  const ext = recordingExtension(blob.type)
  const name = `${baseName}.${ext}`
  const file = new File([blob], name, { type: blob.type || `video/${ext}` })
  if (blob.size > maxBytes) return { name, data: blob, type: file.type, tidied: false }
  try {
    const out = await convertFile(file, { container: ext, suffix: '', requireVideo: true, label: 'Saving' })
    if (out) return { name, data: new Blob([out.data], { type: out.type }), type: out.type, tidied: true }
  } catch {
    // Fall through: the raw recording still plays in most players.
  }
  return { name, data: blob, type: file.type, tidied: false }
}
