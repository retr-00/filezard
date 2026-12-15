import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatUtcOffset, windowsFromPlatformVersion, browserName, operatingSystem, browserReport, reportText, detectFeatures } from './dev-misc-browser-info.js'

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'

const windows11 = {
  userAgent: CHROME_WIN,
  uaData: {
    brands: [{ brand: 'Google Chrome', version: '131' }, { brand: 'Chromium', version: '131' }, { brand: 'Not_A Brand', version: '24' }],
    fullVersionList: [{ brand: 'Not_A Brand', version: '24.0.0.0' }, { brand: 'Chromium', version: '131.0.6778.86' }, { brand: 'Google Chrome', version: '131.0.6778.86' }],
    mobile: false, platform: 'Windows', platformVersion: '15.0.0', architecture: 'x86', bitness: '64', model: '', wow64: false,
  },
  language: 'en-GB', languages: ['en-GB', 'en'], timeZone: 'Europe/London', utcOffsetMinutes: 0,
  locale: { name: 'en-GB', numberSample: '1,234,567.89', dateSample: 'Thursday 31 December 2026', hourCycle: 'h23', calendar: 'gregory' },
  screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1032, colorDepth: 24, orientation: 'landscape-primary' },
  dpr: 1.25, viewport: { width: 1536, height: 730 },
  media: { colorScheme: 'dark', reducedMotion: false, contrast: 'no preference', forcedColors: false, colorGamut: 'p3', hdr: false, pointer: 'fine', hover: true },
  hardware: { cores: 16, memoryGB: 8, touchPoints: 0 },
  network: { online: true, effectiveType: '4g', downlink: 10, rtt: 50, saveData: false },
  privacy: { cookies: true, doNotTrack: null, gpc: true, storage: { usage: 2048, quota: 1073741824 }, persisted: false },
  gpu: { renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', vendor: 'Google Inc. (NVIDIA)' },
}

const rows = report => Object.fromEntries(report.flatMap(section => section.rows.map(r => [r.label, r.value])))

test('UTC offsets', () => {
  assert.equal(formatUtcOffset(0), 'UTC+00:00')
  assert.equal(formatUtcOffset(330), 'UTC+05:30')
  assert.equal(formatUtcOffset(-300), 'UTC-05:00')
  assert.equal(formatUtcOffset(825), 'UTC+13:45')
  assert.equal(formatUtcOffset(-570), 'UTC-09:30')
  assert.equal(formatUtcOffset(undefined), 'UTC')
})

test('Windows version from Client Hints', () => {
  assert.equal(windowsFromPlatformVersion('15.0.0'), 'Windows 11')
  assert.equal(windowsFromPlatformVersion('13.0.0'), 'Windows 11')
  assert.equal(windowsFromPlatformVersion('10.0.0'), 'Windows 10')
  assert.equal(windowsFromPlatformVersion('1.0.0'), 'Windows 10')
  assert.equal(windowsFromPlatformVersion('0.3.0'), 'Windows 7, 8 or 8.1')
  assert.equal(windowsFromPlatformVersion(''), null)
  assert.equal(windowsFromPlatformVersion(undefined), null)
})

test('browser and operating system names', () => {
  assert.equal(browserName(windows11), 'Google Chrome 131.0.6778.86')
  assert.equal(operatingSystem(windows11), 'Windows 11')
  assert.equal(operatingSystem({ ...windows11, uaData: { ...windows11.uaData, platformVersion: '10.0.0' } }), 'Windows 10')
  assert.equal(browserName({ userAgent: CHROME_WIN, uaData: { brands: [{ brand: 'Chromium', version: '131' }, { brand: 'Not)A;Brand', version: '99' }] } }), 'Chromium 131')
  assert.equal(operatingSystem({ userAgent: CHROME_WIN, uaData: { platform: 'Windows' } }), 'Windows 10 or 11', 'low-entropy hints only: fall back to the User-Agent')
  assert.equal(browserName({ userAgent: SAFARI_MAC }), 'Safari 17.4')
  assert.equal(operatingSystem({ userAgent: SAFARI_MAC }), 'macOS 10.15.7 (Catalina)')
  assert.equal(operatingSystem({ userAgent: SAFARI_MAC, uaData: { platform: 'macOS', platformVersion: '15.1.0' } }), 'macOS 15.1.0')
  assert.equal(operatingSystem({ userAgent: FIREFOX_LINUX }), 'Linux')
  assert.equal(operatingSystem({ userAgent: 'x', uaData: { platform: 'Android', platformVersion: '14.0.0' } }), 'Android 14.0.0')
  assert.equal(browserName({ userAgent: 'Hello world 123' }), 'Unknown')
  assert.equal(browserName({}), 'Unknown')
})

test('full report for a Windows 11 desktop', () => {
  const report = browserReport(windows11)
  assert.deepEqual(report.map(s => s.title), ['Browser', 'System and hardware', 'Screen and window', 'Preferences, language and time', 'Network', 'Privacy and storage'])
  const r = rows(report)
  assert.equal(r.Browser, 'Google Chrome 131.0.6778.86')
  assert.equal(r['Rendering engine'], 'Blink')
  assert.equal(r['Brands (Client Hints)'], 'Google Chrome 131, Chromium 131')
  assert.equal(r['Operating system'], 'Windows 11')
  assert.equal(r['Device type'], 'Desktop or laptop')
  assert.equal(r['CPU architecture'], 'x86, 64-bit')
  assert.equal(r.Memory, '8 GB or more')
  assert.equal(r['Screen size'], '1920 × 1080')
  assert.equal(r['Screen in device pixels'], '2400 × 1350')
  assert.equal(r['Available screen'], '1920 × 1032')
  assert.equal(r['Browser window (viewport)'], '1536 × 730')
  assert.equal(r['Device pixel ratio'], '1.25')
  assert.equal(r.Orientation, 'landscape')
  assert.equal(r['Colour range (gamut)'], 'Wide (Display P3)')
  assert.equal(r['Colour scheme'], 'Dark')
  assert.equal(r.Languages, 'en-GB, en')
  assert.equal(r['Time zone'], 'Europe/London (UTC+00:00)')
  assert.equal(r.Clock, '24-hour')
  assert.equal(r['Speed class'], '4G')
  assert.equal(r['Estimated download speed'], 'About 10 Mbit/s')
  assert.equal(r['Do Not Track'], 'Not set')
  assert.equal(r['Global Privacy Control'], 'On')
  assert.equal(r['Storage this site may use'], '2.00 KB used of 1.00 GB')
  assert.equal(r['Graphics (GPU)'], 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)')
})

test('missing facts read "Not reported"', () => {
  const r = rows(browserReport({ userAgent: FIREFOX_LINUX }))
  assert.equal(r.Browser, 'Firefox 133.0')
  assert.equal(r['CPU architecture'], 'Not reported')
  assert.equal(r['Screen size'], 'Not reported')
  assert.equal(r['Device pixel ratio'], 'Not reported')
  assert.equal(r.Online, 'Not reported')
  assert.equal(r['Global Privacy Control'], 'Not supported')
  assert.equal(r['Do Not Track'], 'Not set')
  assert.equal(r.Memory, 'Not reported')
  assert.equal(r['Brands (Client Hints)'], undefined)
  const empty = browserReport(undefined)
  assert.equal(rows(empty)['User-Agent'], 'Not reported')
  assert.equal(rows(browserReport({ ...windows11, hardware: { memoryGB: 4 } })).Memory, 'About 4 GB')
  assert.equal(rows(browserReport({ ...windows11, privacy: { doNotTrack: '1' } }))['Do Not Track'], 'On')
  assert.equal(rows(browserReport({ ...windows11, locale: { hourCycle: 'h12' } })).Clock, '12-hour')
})

test('report as text', () => {
  const text = reportText(browserReport(windows11), [{ name: 'WebGL', supported: true }, { name: 'WebGPU', supported: false }])
  assert.ok(text.startsWith('Browser\nBrowser: Google Chrome 131.0.6778.86\n'))
  assert.ok(text.endsWith('Features\nWebGL: Yes\nWebGPU: No'))
  assert.equal(text.split('\n\n').length, 7)
})

test('feature detection on a fake window', () => {
  const fakeWindow = {
    WebAssembly: {},
    Worker: function Worker() {},
    AudioContext: function AudioContext() {},
    navigator: { serviceWorker: {}, clipboard: { writeText() {} }, gpu: {}, pdfViewerEnabled: true, mediaDevices: { getUserMedia() {} } },
    document: { fullscreenEnabled: true },
    CSS: { supports: query => query.includes(':has') },
    get localStorage() { throw new Error('blocked') },
    indexedDB: {},
    crossOriginIsolated: false,
  }
  const features = Object.fromEntries(detectFeatures(fakeWindow, { webgl: true, webgl2: false }).map(f => [f.name, f.supported]))
  assert.equal(features.WebAssembly, true)
  assert.equal(features['Web Workers'], true)
  assert.equal(features['Service workers (offline pages)'], true)
  assert.equal(features.WebGL, true)
  assert.equal(features['WebGL 2'], false)
  assert.equal(features.WebGPU, true)
  assert.equal(features.Clipboard, true)
  assert.equal(features['Camera and microphone access'], true)
  assert.equal(features['Screen sharing'], false)
  assert.equal(features.Fullscreen, true)
  assert.equal(features['Built-in PDF viewer'], true)
  assert.equal(features['CSS :has()'], true)
  assert.equal(features['CSS nesting'], false)
  assert.equal(features['Local storage'], false, 'a throwing getter counts as unavailable')
  assert.equal(features.IndexedDB, true)
  assert.equal(features.Bluetooth, false)
  const none = detectFeatures({})
  assert.ok(none.length >= 40)
  assert.ok(none.every(f => f.supported === false))
  assert.ok(detectFeatures(undefined).every(f => f.supported === false))
  const throwing = detectFeatures({ CSS: { supports() { throw new Error('nope') } } })
  assert.equal(throwing.find(f => f.name === 'CSS :has()').supported, false)
})
