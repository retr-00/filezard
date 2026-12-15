// Browser and device information, DOM-free. The page
// (src/tools/dev/dev-misc/BrowserInfoTool.jsx) collects a plain snapshot of what
// the browser reports; this module turns it into labelled sections and text,
// and checks feature support on any global object (window, or a fake in tests).
// Nothing here or on the page sends anything anywhere.
import { formatBytes } from '../util.js'
import { parseUserAgent } from './dev-misc-useragent.js'

const NOT_REPORTED = 'Not reported'
const yesNo = value => (value === undefined || value === null ? NOT_REPORTED : value ? 'Yes' : 'No')
const isGrease = brand => /^not[^a-z]*a[^a-z]*brand$/i.test(String(brand).trim())

/** "UTC+05:30" for an offset in minutes east of UTC. */
export function formatUtcOffset(minutes) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return 'UTC'
  const sign = minutes < 0 ? '-' : '+'
  const abs = Math.abs(minutes)
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
}

/**
 * Windows version from the Client Hints platformVersion (Microsoft's rule:
 * 13 and up is Windows 11, 1 to 10 is Windows 10, 0 is Windows 7, 8 or 8.1).
 */
export function windowsFromPlatformVersion(platformVersion) {
  const major = Number(String(platformVersion ?? '').split('.')[0])
  if (!Number.isFinite(major) || String(platformVersion ?? '') === '') return null
  if (major >= 13) return 'Windows 11'
  if (major >= 1) return 'Windows 10'
  return 'Windows 7, 8 or 8.1'
}

/** The browser's own name and version: Client Hints when there are any, else the User-Agent. */
export function browserName(snapshot, parsed = parseUserAgent(snapshot.userAgent)) {
  const list = snapshot.uaData?.fullVersionList || snapshot.uaData?.brands
  if (Array.isArray(list) && list.length) {
    const real = list.filter(b => !isGrease(b.brand))
    const pick = real.find(b => b.brand !== 'Chromium') || real[0]
    if (pick) return `${pick.brand} ${pick.version}`
  }
  if (!parsed?.browser) return 'Unknown'
  return `${parsed.browser}${parsed.browserVersion ? ` ${parsed.browserVersion}` : ''}`
}

/** Operating system: Client Hints platform and version when there are any, else the User-Agent. */
export function operatingSystem(snapshot, parsed = parseUserAgent(snapshot.userAgent)) {
  const ua = snapshot.uaData
  if (ua?.platform === 'Windows' && ua.platformVersion) return windowsFromPlatformVersion(ua.platformVersion) || 'Windows'
  if (ua?.platform === 'macOS' && ua.platformVersion) return `macOS ${ua.platformVersion}`
  if (ua?.platform && ua.platformVersion) return `${ua.platform} ${ua.platformVersion}`
  if (parsed?.osLabel) return parsed.osLabel
  return ua?.platform || 'Unknown'
}

const GAMUTS = { srgb: 'Standard (sRGB)', p3: 'Wide (Display P3)', rec2020: 'Very wide (Rec. 2020)' }
const POINTERS = { fine: 'Precise (mouse, trackpad or pen)', coarse: 'Touch', none: 'None' }

function size(w, h) {
  return typeof w === 'number' && typeof h === 'number' ? `${w} × ${h}` : NOT_REPORTED
}

/** Labelled sections: [{ title, rows: [{ label, value, hint? }] }]. Missing facts read "Not reported". */
export function browserReport(snapshot) {
  const s = snapshot || {}
  const parsed = s.userAgent ? parseUserAgent(s.userAgent) : null
  const ua = s.uaData
  const screen = s.screen || {}
  const media = s.media || {}
  const hw = s.hardware || {}
  const net = s.network || {}
  const privacy = s.privacy || {}
  const locale = s.locale || {}
  const gpu = s.gpu || {}
  const dpr = typeof s.dpr === 'number' ? s.dpr : null

  const browser = [
    { label: 'Browser', value: browserName(s, parsed) },
    { label: 'Rendering engine', value: parsed?.engine || NOT_REPORTED },
    { label: 'User-Agent', value: s.userAgent || NOT_REPORTED },
  ]
  if (ua?.brands?.length) browser.push({ label: 'Brands (Client Hints)', value: ua.brands.filter(b => !isGrease(b.brand)).map(b => `${b.brand} ${b.version}`).join(', ') })
  if (ua) browser.push({ label: 'Mobile (Client Hints)', value: yesNo(ua.mobile) })

  const arch = ua?.architecture ? `${ua.architecture}${ua.bitness ? `, ${ua.bitness}-bit` : ''}${ua.wow64 ? ' (32-bit browser on 64-bit Windows)' : ''}` : NOT_REPORTED
  const system = [
    { label: 'Operating system', value: operatingSystem(s, parsed) },
    { label: 'Device type', value: ua ? (ua.mobile ? 'Phone or tablet' : 'Desktop or laptop') : parsed?.device || NOT_REPORTED },
    { label: 'Device model', value: ua?.model || parsed?.model || NOT_REPORTED },
    { label: 'CPU architecture', value: arch },
    { label: 'Logical processors', value: hw.cores ? String(hw.cores) : NOT_REPORTED },
    {
      label: 'Memory',
      value: !hw.memoryGB ? NOT_REPORTED : hw.memoryGB >= 8 ? '8 GB or more' : `About ${hw.memoryGB} GB`,
      hint: hw.memoryGB ? 'Browsers round this and stop at 8 GB' : undefined,
    },
    { label: 'Touch points', value: typeof hw.touchPoints === 'number' ? String(hw.touchPoints) : NOT_REPORTED },
    { label: 'Main pointer', value: POINTERS[media.pointer] || NOT_REPORTED },
    { label: 'Can hover', value: yesNo(media.hover) },
    { label: 'Graphics (GPU)', value: gpu.renderer || NOT_REPORTED },
  ]
  if (gpu.vendor) system.push({ label: 'GPU vendor', value: gpu.vendor })

  const display = [
    { label: 'Screen size', value: size(screen.width, screen.height), hint: 'CSS pixels' },
    { label: 'Screen in device pixels', value: dpr && screen.width ? size(Math.round(screen.width * dpr), Math.round(screen.height * dpr)) : NOT_REPORTED },
    { label: 'Available screen', value: size(screen.availWidth, screen.availHeight), hint: 'Without taskbars and docks' },
    { label: 'Browser window (viewport)', value: size(s.viewport?.width, s.viewport?.height) },
    { label: 'Device pixel ratio', value: dpr ? String(Number(dpr.toFixed(3))) : NOT_REPORTED, hint: 'Includes the page zoom' },
    { label: 'Colour depth', value: screen.colorDepth ? `${screen.colorDepth}-bit` : NOT_REPORTED },
    { label: 'Orientation', value: screen.orientation ? screen.orientation.replace('-primary', '').replace('-secondary', ' (upside down)') : NOT_REPORTED },
    { label: 'Colour range (gamut)', value: GAMUTS[media.colorGamut] || NOT_REPORTED },
    { label: 'HDR', value: yesNo(media.hdr) },
  ]

  const preferences = [
    { label: 'Colour scheme', value: media.colorScheme === 'dark' ? 'Dark' : media.colorScheme === 'light' ? 'Light' : NOT_REPORTED },
    { label: 'Reduce motion', value: yesNo(media.reducedMotion) },
    { label: 'Contrast', value: media.contrast ? media.contrast[0].toUpperCase() + media.contrast.slice(1) : NOT_REPORTED },
    { label: 'Forced colours (high contrast mode)', value: yesNo(media.forcedColors) },
    { label: 'Languages', value: s.languages?.length ? s.languages.join(', ') : s.language || NOT_REPORTED },
    { label: 'Time zone', value: s.timeZone ? `${s.timeZone} (${formatUtcOffset(s.utcOffsetMinutes)})` : NOT_REPORTED },
    { label: 'Locale for formatting', value: locale.name || NOT_REPORTED },
    { label: 'Numbers look like', value: locale.numberSample || NOT_REPORTED },
    { label: 'Dates look like', value: locale.dateSample || NOT_REPORTED },
    { label: 'Clock', value: locale.hourCycle ? (/h1[12]/.test(locale.hourCycle) ? '12-hour' : '24-hour') : NOT_REPORTED },
    { label: 'Calendar', value: locale.calendar || NOT_REPORTED },
  ]

  const network = [
    { label: 'Online', value: yesNo(net.online) },
    { label: 'Connection type', value: net.type || NOT_REPORTED },
    { label: 'Speed class', value: net.effectiveType ? net.effectiveType.toUpperCase() : NOT_REPORTED, hint: net.effectiveType ? 'The browser\'s estimate' : undefined },
    { label: 'Estimated download speed', value: typeof net.downlink === 'number' ? `About ${net.downlink} Mbit/s` : NOT_REPORTED },
    { label: 'Estimated round trip', value: typeof net.rtt === 'number' ? `About ${net.rtt} ms` : NOT_REPORTED },
    { label: 'Data saver', value: yesNo(net.saveData) },
  ]

  const storage = privacy.storage
  const privacyRows = [
    { label: 'Cookies', value: privacy.cookies === undefined ? NOT_REPORTED : privacy.cookies ? 'Allowed' : 'Blocked' },
    { label: 'Do Not Track', value: privacy.doNotTrack === '1' || privacy.doNotTrack === 'yes' ? 'On' : privacy.doNotTrack === '0' || privacy.doNotTrack === 'no' ? 'Off' : 'Not set' },
    { label: 'Global Privacy Control', value: privacy.gpc === undefined ? 'Not supported' : privacy.gpc ? 'On' : 'Off' },
    { label: 'Storage this site may use', value: storage && typeof storage.quota === 'number' ? `${formatBytes(storage.usage || 0)} used of ${formatBytes(storage.quota)}` : NOT_REPORTED },
    { label: 'Storage kept until you clear it', value: privacy.persisted === undefined ? NOT_REPORTED : privacy.persisted ? 'Yes' : 'No (the browser may clear it when space runs low)' },
  ]

  return [
    { title: 'Browser', rows: browser },
    { title: 'System and hardware', rows: system },
    { title: 'Screen and window', rows: display },
    { title: 'Preferences, language and time', rows: preferences },
    { title: 'Network', rows: network },
    { title: 'Privacy and storage', rows: privacyRows },
  ]
}

/** The report as plain text, one "Label: value" line per fact. */
export function reportText(sections, features = []) {
  const parts = sections.map(section => [section.title, ...section.rows.map(r => `${r.label}: ${r.value}`)].join('\n'))
  if (features.length) parts.push(['Features', ...features.map(f => `${f.name}: ${f.supported ? 'Yes' : 'No'}`)].join('\n'))
  return parts.join('\n\n')
}

/**
 * Feature support on a global object (window). extra: results the page measures
 * itself, such as { webgl, webgl2 }. Returns [{ name, supported }].
 */
export function detectFeatures(g, extra = {}) {
  const nav = g?.navigator || {}
  const doc = g?.document || {}
  const fn = value => typeof value === 'function'
  const css = query => {
    try { return !!g?.CSS?.supports?.(query) } catch { return false }
  }
  const safe = read => {
    try { return !!read() } catch { return false }
  }
  const list = [
    ['WebAssembly', typeof g?.WebAssembly === 'object' && g.WebAssembly !== null],
    ['Web Workers', fn(g?.Worker)],
    ['Service workers (offline pages)', 'serviceWorker' in nav],
    ['WebGL', !!extra.webgl],
    ['WebGL 2', !!extra.webgl2],
    ['WebGPU', 'gpu' in nav],
    ['Web Audio', fn(g?.AudioContext) || fn(g?.webkitAudioContext)],
    ['Camera and microphone access', fn(nav.mediaDevices?.getUserMedia)],
    ['Screen sharing', fn(nav.mediaDevices?.getDisplayMedia)],
    ['Media recording', fn(g?.MediaRecorder)],
    ['WebRTC', fn(g?.RTCPeerConnection)],
    ['WebSocket', fn(g?.WebSocket)],
    ['WebTransport', fn(g?.WebTransport)],
    ['Web Share', fn(nav.share)],
    ['Clipboard', fn(nav.clipboard?.writeText)],
    ['Notifications', fn(g?.Notification)],
    ['Geolocation', 'geolocation' in nav],
    ['Bluetooth', 'bluetooth' in nav],
    ['USB devices', 'usb' in nav],
    ['Serial ports', 'serial' in nav],
    ['HID devices', 'hid' in nav],
    ['MIDI', fn(nav.requestMIDIAccess)],
    ['Gamepads', fn(nav.getGamepads)],
    ['Vibration', fn(nav.vibrate)],
    ['Speech synthesis', 'speechSynthesis' in (g || {})],
    ['Speech recognition', fn(g?.SpeechRecognition) || fn(g?.webkitSpeechRecognition)],
    ['Fullscreen', !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled)],
    ['Picture-in-picture', !!doc.pictureInPictureEnabled],
    ['Screen wake lock', 'wakeLock' in nav],
    ['File System Access', fn(g?.showOpenFilePicker)],
    ['Compression streams', fn(g?.CompressionStream)],
    ['OffscreenCanvas', fn(g?.OffscreenCanvas)],
    ['Shared memory (cross-origin isolated)', !!g?.crossOriginIsolated],
    ['Built-in PDF viewer', !!nav.pdfViewerEnabled],
    ['Payment Request', fn(g?.PaymentRequest)],
    ['Passkeys (WebAuthn)', fn(g?.PublicKeyCredential)],
    ['IndexedDB', safe(() => g.indexedDB)],
    ['Local storage', safe(() => g.localStorage)],
    ['Web Locks', 'locks' in nav],
    ['EyeDropper', fn(g?.EyeDropper)],
    ['View transitions', fn(doc.startViewTransition)],
    ['Popover', fn(g?.HTMLElement) && 'popover' in g.HTMLElement.prototype],
    ['CSS :has()', css('selector(:has(a))')],
    ['CSS container queries', css('container-type: inline-size')],
    ['CSS nesting', css('selector(&)')],
  ]
  return list.map(([name, supported]) => ({ name, supported: !!supported }))
}
