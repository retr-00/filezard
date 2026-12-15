import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  roundEven, aspectLabel, formatFps, formatBitrate, sizeLabel, resizePlan, clampCrop, centredCrop, dragCrop, MB,
  targetSizeBitrate, compressionBitrate, bytesFor, gifDelays, speedPlan, frameRateCap, sheetLayout, MAX_SIDE, overTargetNote,
} from './media-video-math.js'

test('roundEven gives encoder-friendly sizes', () => {
  assert.equal(roundEven(719), 720)
  assert.equal(roundEven(721), 722)
  assert.equal(roundEven(720.4), 720)
  assert.equal(roundEven(405), 406)
  assert.equal(roundEven(0), 2)
  assert.equal(roundEven(NaN), 2)
})

test('aspectLabel reduces ratios and names near-standard ones', () => {
  assert.equal(aspectLabel(1920, 1080), '16:9')
  assert.equal(aspectLabel(1080, 1920), '9:16')
  assert.equal(aspectLabel(640, 480), '4:3')
  assert.equal(aspectLabel(1080, 1080), '1:1')
  assert.equal(aspectLabel(1280, 536), '2.39:1', 'odd sizes become a decimal ratio instead of 160:67')
  assert.equal(aspectLabel(1920, 804), '2.39:1')
  assert.equal(aspectLabel(536, 1280), '1:2.39')
  assert.equal(aspectLabel(800, 1920), '5:12')
  assert.equal(aspectLabel(1366, 768), '16:9', 'within half a percent of 16:9')
  assert.equal(aspectLabel(0, 10), '—')
})

test('frame rate and bit rate labels', () => {
  assert.equal(formatFps(30), '30 fps')
  assert.equal(formatFps(30000 / 1001), '29.97 fps')
  assert.equal(formatFps(24000 / 1001), '23.976 fps')
  assert.equal(formatFps(0), '—')
  assert.equal(formatBitrate(2_500_000), '2.5 Mbit/s')
  assert.equal(formatBitrate(12_345_678), '12.3 Mbit/s')
  assert.equal(formatBitrate(128_000), '128 kbit/s')
  assert.equal(formatBitrate(96_500), '96.5 kbit/s')
  assert.equal(formatBitrate(800), '800 bit/s')
  assert.equal(formatBitrate(null), '—')
  assert.equal(sizeLabel(1920, 1080), '1920 × 1080')
})

test('resizePlan: presets are measured on the short side', () => {
  assert.deepEqual(resizePlan({ width: 1920, height: 1080 }, { shortSide: 720 }), { width: 1280, height: 720, upscale: false })
  assert.deepEqual(resizePlan({ width: 1080, height: 1920 }, { shortSide: 720 }), { width: 720, height: 1280, upscale: false }, 'portrait stays portrait')
  assert.deepEqual(resizePlan({ width: 3840, height: 1600 }, { shortSide: 1080 }), { width: 2592, height: 1080, upscale: false })
  assert.deepEqual(resizePlan({ width: 1440, height: 1080 }, { shortSide: 480 }), { width: 640, height: 480, upscale: false })
})

test('resizePlan: percent, one side and exact boxes, all even', () => {
  assert.deepEqual(resizePlan({ width: 1920, height: 1080 }, { percent: 50 }), { width: 960, height: 540, upscale: false })
  assert.deepEqual(resizePlan({ width: 1918, height: 1078 }, { percent: 33 }), { width: 632, height: 356, upscale: false })
  assert.deepEqual(resizePlan({ width: 1920, height: 1080 }, { width: 1000 }), { width: 1000, height: 562, upscale: false })
  assert.deepEqual(resizePlan({ width: 1920, height: 1080 }, { height: 501 }), { width: 890, height: 502, upscale: false })
  assert.deepEqual(resizePlan({ width: 1920, height: 1080 }, { width: 1080, height: 1080 }), { width: 1080, height: 1080, upscale: false })
})

test('resizePlan refuses silent upscaling, no-ops and impossible sizes', () => {
  assert.match(resizePlan({ width: 1280, height: 720 }, { shortSide: 1080 }).error, /smaller than 1920 × 1080.*Allow enlarging/)
  assert.deepEqual(resizePlan({ width: 1280, height: 720 }, { shortSide: 1080 }, { allowUpscale: true }), { width: 1920, height: 1080, upscale: true })
  assert.match(resizePlan({ width: 1280, height: 720 }, { shortSide: 720 }).error, /already 1280 × 720/)
  assert.match(resizePlan({ width: 3840, height: 2160 }, { percent: 400 }, { allowUpscale: true }).error, new RegExp(`${MAX_SIDE} pixels`))
  assert.match(resizePlan({ width: 0, height: 0 }, { percent: 50 }).error, /could not be read/)
  assert.match(resizePlan({ width: 100, height: 100 }, {}).error, /Choose a new size/)
})

test('clampCrop keeps rectangles inside the frame with even sizes', () => {
  assert.deepEqual(clampCrop({ left: 10, top: 20, width: 101, height: 51 }, 1920, 1080), { left: 10, top: 20, width: 100, height: 50 })
  assert.deepEqual(clampCrop({ left: 1900, top: 1000, width: 400, height: 300 }, 1920, 1080), { left: 1520, top: 780, width: 400, height: 300 }, 'moved back inside')
  assert.deepEqual(clampCrop({ left: -50, top: -5, width: 5000, height: 5000 }, 1920, 1080), { left: 0, top: 0, width: 1920, height: 1080 })
  assert.deepEqual(clampCrop({ left: 0, top: 0, width: 3, height: 3 }, 1920, 1080), { left: 0, top: 0, width: 16, height: 16 }, 'minimum size')
  assert.deepEqual(clampCrop({ left: 0, top: 0, width: 1001, height: 501 }, 1001, 501), { left: 0, top: 0, width: 1000, height: 500 }, 'odd frames give even crops')
})

test('centredCrop finds the largest centred rectangle of a ratio', () => {
  assert.deepEqual(centredCrop(1920, 1080, 1), { left: 420, top: 0, width: 1080, height: 1080 })
  assert.deepEqual(centredCrop(1920, 1080, 9 / 16), { left: 656, top: 0, width: 608, height: 1080 }, '607.5 rounds to the nearest even size')
  assert.deepEqual(centredCrop(1080, 1920, 16 / 9), { left: 0, top: 656, width: 1080, height: 608 })
  assert.deepEqual(centredCrop(1920, 1080, 0), { left: 0, top: 0, width: 1920, height: 1080 })
})

test('dragCrop moves and resizes, keeping the opposite side in place', () => {
  const r = { left: 100, top: 100, width: 200, height: 100 }
  assert.deepEqual(dragCrop(r, 'move', 50, -20, 1000, 500), { left: 150, top: 80, width: 200, height: 100 })
  assert.deepEqual(dragCrop(r, 'move', 5000, 5000, 1000, 500), { left: 800, top: 400, width: 200, height: 100 }, 'stays inside')
  assert.deepEqual(dragCrop(r, 'se', 30, 40, 1000, 500), { left: 100, top: 100, width: 230, height: 140 })
  assert.deepEqual(dragCrop(r, 'nw', -50, -50, 1000, 500), { left: 50, top: 50, width: 250, height: 150 }, 'bottom-right corner fixed')
  assert.deepEqual(dragCrop(r, 'w', 500, 0, 1000, 500), { left: 284, top: 100, width: 16, height: 100 }, 'never thinner than the minimum')
  assert.deepEqual(dragCrop(r, 'n', 0, -500, 1000, 500), { left: 100, top: 0, width: 200, height: 200 }, 'stops at the frame edge')
})

test('dragCrop keeps a locked shape', () => {
  const square = { left: 100, top: 100, width: 100, height: 100 }
  assert.deepEqual(dragCrop(square, 'se', 50, 0, 1000, 500, 1), { left: 100, top: 100, width: 150, height: 150 })
  assert.deepEqual(dragCrop(square, 'nw', -50, 0, 1000, 500, 1), { left: 50, top: 50, width: 150, height: 150 })
  assert.deepEqual(dragCrop(square, 'e', 100, 0, 1000, 500, 1), { left: 100, top: 50, width: 200, height: 200 }, 'edge handles grow around the centre')
  // Dragging the bottom edge down: the height may reach 400, but the square must also fit
  // around its centre (x = 150), which leaves room for 300.
  assert.deepEqual(dragCrop(square, 's', 0, 900, 1000, 500, 1), { left: 0, top: 100, width: 300, height: 300 }, 'limited by the room left and right of the centre')
  const wide = dragCrop({ left: 0, top: 0, width: 160, height: 90 }, 'se', 5000, 0, 1920, 1080, 16 / 9)
  assert.deepEqual(wide, { left: 0, top: 0, width: 1920, height: 1080 })
})

test('targetSizeBitrate fits the video into a size budget', () => {
  // 25 MB for 100 s with 128 kbit/s sound: 25 × 1024 × 1024 × 8 × 0.95 − 16 KB ≈ 199.1 Mbit → about 1.86 Mbit/s for the picture.
  const { videoBitrate } = targetSizeBitrate({ targetBytes: 25 * MB, duration: 100, audioBitrate: 128000 })
  assert.equal(videoBitrate, Math.floor((25 * MB * 8 * 0.95 - 16384 * 8) / 100 - 128000))
  assert.ok(videoBitrate > 1_800_000 && videoBitrate < 1_900_000)
  const total = bytesFor(videoBitrate + 128000, 100)
  assert.ok(total < 25 * MB, 'the estimate stays under the target')
  assert.match(targetSizeBitrate({ targetBytes: 1 * MB, duration: 3600, audioBitrate: 128000 }).error, /too small for this video.*at least about/)
  assert.match(targetSizeBitrate({ targetBytes: 0, duration: 10 }).error, /Enter the file size/)
  assert.match(targetSizeBitrate({ targetBytes: MB, duration: 0 }).error, /length/)
})

test('overTargetNote explains a missed target in proportion', () => {
  assert.equal(overTargetNote(20 * MB, 25), '', 'under the target')
  assert.equal(overTargetNote(25 * MB, 25), '', 'exactly on it')
  assert.equal(overTargetNote(26 * MB, 25), 'It came out at 26.0 MB, a little over the target. Try a target about 10% lower.')
  // 3.23 MB for a 2 MB target, as a VP9 encode of noisy video gave in the browser: 61% over.
  // 2 MB ÷ 1.613 × 0.9 = 1.12 MB, rounded down to half megabytes: 1 MB.
  assert.equal(
    overTargetNote(3383432, 2),
    'It came out at 3.23 MB, 61% over the target: the browser’s encoder did not get it that small. Try a target of about 1 MB, or lower the resolution.',
  )
  // 1.40 MB for 1 MB (H.264 on Windows): 1 ÷ 1.395 × 0.9 = 0.65, so 0.5 MB, which gave 612 KB in the browser.
  assert.match(overTargetNote(1463303, 1), /40% over the target.*Try a target of about 0\.5 MB/)
  assert.match(overTargetNote(0.9 * MB, 0.5), /80% over the target.*Lower the resolution or remove the sound/, 'no smaller target to offer')
  assert.equal(overTargetNote(MB, 0), '')
})

test('compressionBitrate shrinks by level and resolution but keeps a floor', () => {
  const base = { sourceBitrate: 8_000_000, sourcePixels: 1920 * 1080, outputPixels: 1920 * 1080, fps: 30 }
  assert.deepEqual(compressionBitrate({ ...base, level: 'medium' }), { bitrate: 4_000_000, limited: false })
  assert.deepEqual(compressionBitrate({ ...base, level: 'strong' }), { bitrate: 2_400_000, limited: false })
  const smaller = compressionBitrate({ ...base, level: 'medium', outputPixels: 1280 * 720 })
  assert.equal(smaller.bitrate, Math.round(4_000_000 * (1280 * 720 / (1920 * 1080)) ** 0.8))
  // An already small file: the floor (0.02 bits per pixel per frame) wins, and stays under the original.
  const tight = compressionBitrate({ sourceBitrate: 1_000_000, level: 'max', sourcePixels: 1920 * 1080, outputPixels: 1920 * 1080, fps: 30 })
  assert.deepEqual(tight, { bitrate: 900_000, limited: true })
  assert.ok(compressionBitrate({ sourceBitrate: 200_000, level: 'max', sourcePixels: 320 * 240, outputPixels: 320 * 240 }).bitrate < 200_000)
})

test('gifDelays keeps the total length right in hundredths of a second', () => {
  assert.deepEqual(gifDelays(3, 10), [100, 100, 100])
  assert.deepEqual(gifDelays(6, 15), [70, 60, 70, 70, 60, 70])
  const delays = gifDelays(30, 15)
  assert.equal(delays.reduce((a, b) => a + b, 0), 2000, '30 frames at 15 fps last 2 s')
  assert.deepEqual(gifDelays(4, 10, 2), [50, 50, 50, 50], 'double speed halves the delays')
  assert.ok(gifDelays(10, 100).every(d => d >= 20), 'never below 20 ms')
  assert.deepEqual(gifDelays(0, 10), [])
})

test('speedPlan gives the new length and caps the frame rate', () => {
  assert.deepEqual(speedPlan({ speed: 2, duration: 60, fps: 30 }), { outputDuration: 30, outputFps: 60, keepFps: null })
  assert.deepEqual(speedPlan({ speed: 4, duration: 60, fps: 30 }), { outputDuration: 15, outputFps: 60, keepFps: 15 })
  assert.deepEqual(speedPlan({ speed: 0.5, duration: 10, fps: 24 }), { outputDuration: 20, outputFps: 12, keepFps: null })
  assert.deepEqual(speedPlan({ speed: 1.5, duration: 9, fps: null }), { outputDuration: 6, outputFps: null, keepFps: null })
  assert.match(speedPlan({ speed: 0, duration: 9, fps: 30 }).error, /Choose a speed/)
})

test('frameRateCap drops frames that would exceed the cap and puts the rest on its grid', () => {
  // 30 fps at 4× gives a frame every 1/120 s: every second one is kept, at 1/60 s steps.
  const cap = frameRateCap(60)
  const kept = Array.from({ length: 8 }, (_, k) => cap(k / 120))
  assert.deepEqual(kept, [0, null, 1 / 60, null, 2 / 60, null, 3 / 60, null])
  // 60 fps at 1.25× gives a frame every 1/75 s: four of every five are kept, never two in one slot.
  const cap2 = frameRateCap(60)
  const times = Array.from({ length: 75 }, (_, k) => cap2(k / 75)).filter(t => t !== null)
  assert.equal(times.length, 60, 'one second of video keeps 60 frames')
  assert.equal(new Set(times).size, times.length, 'no two frames share a time')
  assert.deepEqual(times.slice(0, 5).map(t => Math.round(t * 60)), [0, 1, 2, 3, 4])
  // A frame later than its slot start still lands on the grid; one in an occupied slot is dropped.
  const cap3 = frameRateCap(30)
  assert.equal(cap3(0.01), 0)
  assert.equal(cap3(0.02), null)
  assert.equal(cap3(0.04), 1 / 30)
})

test('sheetLayout places thumbnails in a grid under a title bar', () => {
  const layout = sheetLayout({ count: 5, columns: 3, cellWidth: 100, aspect: 2, gap: 10, margin: 20, headerHeight: 40 })
  assert.equal(layout.columns, 3)
  assert.equal(layout.rows, 2)
  assert.equal(layout.cellHeight, 50)
  assert.equal(layout.width, 20 * 2 + 3 * 100 + 2 * 10)
  assert.equal(layout.height, 20 + 40 + 10 + 2 * 50 + 10 + 20)
  assert.deepEqual(layout.cells[0], { x: 20, y: 70, width: 100, height: 50 })
  assert.deepEqual(layout.cells[4], { x: 130, y: 130, width: 100, height: 50 })
  const one = sheetLayout({ count: 2, columns: 6, cellWidth: 160, aspect: 16 / 9 })
  assert.equal(one.columns, 2, 'never more columns than thumbnails')
  assert.equal(one.cellHeight, 90)
})
