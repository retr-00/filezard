// Camera helpers shared by the webcam photo tool and the QR scanner: plain-words
// errors, photo filters as pixel operations, and file names. DOM-free.

/** A plain-words message for a getUserMedia failure. */
export function cameraErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow the camera for this site (look for the camera icon in the address bar or in your browser settings), then try again.'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found. Connect a camera, or check that it is switched on and not disabled in your system settings.'
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'The camera could not start. Another app or browser tab may be using it; close it and try again.'
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'This camera cannot use the chosen settings. Pick another camera or a lower resolution.'
    case 'Unsupported':
      return error.message
    default:
      return 'The camera could not be started. Reload the page and try again.'
  }
}

/** Why the camera cannot be used here, or '' when it can. env: { secure, hasMediaDevices }. */
export function cameraUnavailableReason({ secure, hasMediaDevices }) {
  if (!secure) return 'The camera only works on secure (https) pages. Open this site over https and try again.'
  if (!hasMediaDevices) return 'This browser cannot use a camera. Try an up-to-date Chrome, Edge, Firefox or Safari.'
  return ''
}

// The CSS filter shown on the live preview, and the same effect applied to the saved photo.
export const PHOTO_FILTERS = [
  { value: 'none', label: 'No filter', css: 'none' },
  { value: 'gray', label: 'Black and white', css: 'grayscale(1)' },
  { value: 'sepia', label: 'Sepia', css: 'sepia(1)' },
  { value: 'contrast', label: 'High contrast', css: 'contrast(1.5)' },
  { value: 'invert', label: 'Negative', css: 'invert(1)' },
]

// Colour matrices from the CSS Filter Effects specification (amount 1).
const MATRICES = {
  gray: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
  sepia: [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131],
}

/** Applies a photo filter to { data, width, height } in place, matching the CSS preview. */
export function applyPhotoFilter(imageData, filter) {
  const d = imageData.data
  const m = MATRICES[filter]
  if (m) {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      d[i] = m[0] * r + m[1] * g + m[2] * b
      d[i + 1] = m[3] * r + m[4] * g + m[5] * b
      d[i + 2] = m[6] * r + m[7] * g + m[8] * b
    }
  } else if (filter === 'contrast') {
    for (let i = 0; i < d.length; i += 4) {
      for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] - 127.5) * 1.5 + 127.5
    }
  } else if (filter === 'invert') {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i]
      d[i + 1] = 255 - d[i + 1]
      d[i + 2] = 255 - d[i + 2]
    }
  }
  return imageData
}

const pad = n => String(n).padStart(2, '0')

/** "webcam-2026-12-08-153045.png" from a local date and time. A counter keeps names unique within one second. */
export function photoFilename(date, extension = 'png', counter = 0) {
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `webcam-${stamp}${counter ? `-${counter + 1}` : ''}.${extension}`
}

/** Video constraints for a chosen camera and resolution ("ideal" values never fail on lesser cameras). */
export function videoConstraints({ deviceId = '', resolution = '1280x720', facingMode = 'user' } = {}) {
  const [width, height] = resolution.split('x').map(Number)
  return {
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode }),
    width: { ideal: width },
    height: { ideal: height },
  }
}

export const RESOLUTIONS = [
  { value: '640x480', label: 'Standard (640 × 480)' },
  { value: '1280x720', label: 'HD (1280 × 720)' },
  { value: '1920x1080', label: 'Full HD (1920 × 1080)' },
  { value: '3840x2160', label: '4K (3840 × 2160), if the camera supports it' },
]
