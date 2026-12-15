// Sizes, bit rates and timings for the video tools: resize and crop rectangles,
// compression targets, GIF frame delays, speed changes and contact-sheet layouts.
// DOM-free so it runs in Node tests.
import { formatNumber, formatBytes } from '../util.js'

/** Largest side most browser video encoders accept (8K). */
export const MAX_SIDE = 7680

/** Nearest even whole number, at least `min`. Video encoders need even sizes for 4:2:0 colour. */
export function roundEven(n, min = 2) {
  const even = Math.round(Number(n) / 2) * 2
  return Math.max(min, Number.isFinite(even) ? even : min)
}

/** The ratio of two sizes in lowest terms, or a decimal for odd sizes: "16:9", "4:3", "2.39:1". */
export function aspectLabel(width, height) {
  if (!(width > 0) || !(height > 0)) return '—'
  const gcd = (a, b) => (b ? gcd(b, a % b) : a)
  const w = Math.round(width)
  const h = Math.round(height)
  const g = gcd(w, h)
  if (w / g <= 32 && h / g <= 32) return `${w / g}:${h / g}`
  const named = [[16, 9], [9, 16], [4, 3], [3, 4], [21, 9], [3, 2], [2, 3], [1, 1], [5, 4], [4, 5]]
  for (const [a, b] of named) if (Math.abs(w / h - a / b) / (a / b) < 0.005) return `${a}:${b}`
  const r = w / h
  return r >= 1 ? `${formatNumber(r, 2)}:1` : `1:${formatNumber(1 / r, 2)}`
}

/** "29.97 fps", "30 fps", "23.976 fps". */
export function formatFps(fps) {
  if (!(fps > 0) || !Number.isFinite(fps)) return '—'
  return `${formatNumber(fps, 3)} fps`
}

/** "2.5 Mbit/s", "128 kbit/s". */
export function formatBitrate(bitsPerSecond) {
  const b = Number(bitsPerSecond)
  if (!(b > 0) || !Number.isFinite(b)) return '—'
  if (b >= 1e6) return `${formatNumber(b / 1e6, b >= 1e7 ? 1 : 2)} Mbit/s`
  if (b >= 1e3) return `${formatNumber(b / 1e3, b >= 1e5 ? 0 : 1)} kbit/s`
  return `${Math.round(b)} bit/s`
}

/** "1920 × 1080". */
export const sizeLabel = (width, height) => `${Math.round(width)} × ${Math.round(height)}`

export const SIZE_PRESETS = [
  { value: '2160', label: '4K (2160p)' },
  { value: '1440', label: '1440p (QHD)' },
  { value: '1080', label: '1080p (Full HD)' },
  { value: '720', label: '720p (HD)' },
  { value: '480', label: '480p' },
  { value: '360', label: '360p' },
  { value: '240', label: '240p' },
]

/**
 * New size for a video. `target`:
 *   { shortSide: 720 }              720p-style presets, measured on the short side, so a
 *                                   portrait phone video becomes 720 × 1280, not 405 × 720
 *   { percent: 50 }
 *   { width: 1280 } / { height: 720 }   the other side follows the aspect ratio
 *   { width: 1080, height: 1080 }   an exact box (the caller picks how to fit)
 * Sizes are rounded to even numbers. Returns { width, height, upscale } or { error }.
 */
export function resizePlan(source, target, { allowUpscale = false } = {}) {
  const { width: w, height: h } = source || {}
  if (!(w > 0) || !(h > 0)) return { error: 'The size of this video could not be read.' }
  let width
  let height
  if (target.shortSide > 0) {
    const scale = target.shortSide / Math.min(w, h)
    width = roundEven(w * scale)
    height = roundEven(h * scale)
  } else if (target.percent > 0) {
    width = roundEven(w * target.percent / 100)
    height = roundEven(h * target.percent / 100)
  } else if (target.width > 0 && target.height > 0) {
    width = roundEven(target.width)
    height = roundEven(target.height)
  } else if (target.width > 0) {
    width = roundEven(target.width)
    height = roundEven(target.width * h / w)
  } else if (target.height > 0) {
    height = roundEven(target.height)
    width = roundEven(target.height * w / h)
  } else {
    return { error: 'Choose a new size.' }
  }
  if (width > MAX_SIDE || height > MAX_SIDE) return { error: `${sizeLabel(width, height)} is larger than browsers can encode (${MAX_SIDE} pixels per side at most).` }
  const upscale = width * height > w * h
  if (upscale && !allowUpscale) {
    return { error: `The video is ${sizeLabel(w, h)}, smaller than ${sizeLabel(width, height)}. Turn on “Allow enlarging” to scale it up anyway (it will not gain detail).` }
  }
  if (width === roundEven(w) && height === roundEven(h)) return { error: `The video is already ${sizeLabel(w, h)}.` }
  return { width, height, upscale }
}

/**
 * Keeps a crop rectangle inside a frame and makes it encoder-friendly: whole pixels,
 * even width and height, at least `min` pixels per side.
 */
export function clampCrop(rect, frameWidth, frameHeight, min = 16) {
  const fw = Math.floor(frameWidth)
  const fh = Math.floor(frameHeight)
  let width = Math.min(fw, Math.max(min, Math.round(Number(rect?.width) || fw)))
  let height = Math.min(fh, Math.max(min, Math.round(Number(rect?.height) || fh)))
  width -= width % 2
  height -= height % 2
  const left = Math.min(fw - width, Math.max(0, Math.round(Number(rect?.left) || 0)))
  const top = Math.min(fh - height, Math.max(0, Math.round(Number(rect?.top) || 0)))
  return { left, top, width, height }
}

/** The largest centred rectangle of aspect `ratio` (width / height) inside a frame. */
export function centredCrop(frameWidth, frameHeight, ratio) {
  if (!(ratio > 0)) return clampCrop({ left: 0, top: 0, width: frameWidth, height: frameHeight }, frameWidth, frameHeight)
  let width = frameWidth
  let height = width / ratio
  if (height > frameHeight) {
    height = frameHeight
    width = height * ratio
  }
  return clampCrop({ left: (frameWidth - width) / 2, top: (frameHeight - height) / 2, width, height }, frameWidth, frameHeight)
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/**
 * Moves or resizes a crop rectangle by a pointer drag of (dx, dy) frame pixels.
 * `handle` is 'move' or a compass point: 'n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'.
 * The opposite edge or corner stays put; with a `ratio` (width / height) the shape is
 * kept, edge handles grow it around its centre, and it never leaves the frame.
 * Returns fractional pixels; clampCrop() rounds them when the drag ends.
 */
export function dragCrop(rect, handle, dx, dy, frameWidth, frameHeight, ratio = 0, min = 16) {
  const { left, top, width, height } = rect
  if (handle === 'move') {
    return { left: clamp(left + dx, 0, frameWidth - width), top: clamp(top + dy, 0, frameHeight - height), width, height }
  }
  const right = left + width
  const bottom = top + height
  let x0 = left
  let y0 = top
  let x1 = right
  let y1 = bottom
  if (handle.includes('w')) x0 = clamp(left + dx, 0, right - min)
  if (handle.includes('e')) x1 = clamp(right + dx, left + min, frameWidth)
  if (handle.includes('n')) y0 = clamp(top + dy, 0, bottom - min)
  if (handle.includes('s')) y1 = clamp(bottom + dy, top + min, frameHeight)
  if (!(ratio > 0)) return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 }

  const sideways = handle === 'e' || handle === 'w'
  const upDown = handle === 'n' || handle === 's'
  let w = x1 - x0
  let h = y1 - y0
  if (upDown) w = h * ratio
  else h = w / ratio
  const cx = (left + right) / 2
  const cy = (top + bottom) / 2
  const maxW = handle.includes('w') ? right : handle.includes('e') ? frameWidth - left : 2 * Math.min(cx, frameWidth - cx)
  const maxH = handle.includes('n') ? bottom : handle.includes('s') ? frameHeight - top : 2 * Math.min(cy, frameHeight - cy)
  if (w > maxW) { w = maxW; h = w / ratio }
  if (h > maxH) { h = maxH; w = h * ratio }
  if (w < min || h < min) {
    const grow = Math.max(min / w, min / h)
    w *= grow
    h *= grow
  }
  return {
    left: handle.includes('w') ? right - w : upDown ? cx - w / 2 : left,
    top: handle.includes('n') ? bottom - h : sideways ? cy - h / 2 : top,
    width: w,
    height: h,
  }
}

export const CROP_RATIOS = [
  { value: 'free', label: 'Free', ratio: 0 },
  { value: '16:9', label: '16:9 (landscape)', ratio: 16 / 9 },
  { value: '9:16', label: '9:16 (vertical, Stories and Reels)', ratio: 9 / 16 },
  { value: '1:1', label: '1:1 (square)', ratio: 1 },
  { value: '4:5', label: '4:5 (portrait post)', ratio: 4 / 5 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
  { value: '3:4', label: '3:4', ratio: 3 / 4 },
  { value: '21:9', label: '21:9 (cinema)', ratio: 21 / 9 },
]

/**
 * Rotation for mediabunny, which turns clockwise and then mirrors left to right.
 * A top-to-bottom mirror is the same as turning 180° more and mirroring left to right.
 */
export function orientationPlan(rotate, flip) {
  const turn = ((Number(rotate) || 0) % 360 + 360) % 360
  if (flip === 'vertical') return { rotate: (turn + 180) % 360, flip: true }
  return { rotate: turn, flip: flip === 'horizontal' }
}

/** Bytes in the "MB" people type for file-size limits (1 MB = 1024 × 1024 bytes, as file managers count). */
export const MB = 1024 * 1024

/**
 * The video bit rate that makes a file of about `targetBytes`. A little is held back for
 * the container and for encoders that overshoot. Returns { videoBitrate } or { error }.
 */
export function targetSizeBitrate({ targetBytes, duration, audioBitrate = 0, minVideoBitrate = 64000 }) {
  if (!(duration > 0)) return { error: 'The length of this video could not be read.' }
  if (!(targetBytes > 0)) return { error: 'Enter the file size you want.' }
  const usableBits = targetBytes * 8 * 0.95 - 16384 * 8
  const videoBitrate = Math.floor(usableBits / duration - audioBitrate)
  if (videoBitrate < minVideoBitrate) {
    const needed = ((minVideoBitrate + audioBitrate) * duration / 8 + 16384) / 0.95
    return { error: `A ${formatBytes(targetBytes)} file is too small for this video. It needs at least about ${formatBytes(Math.ceil(needed))}; choose a larger size, remove the sound, or lower the resolution.` }
  }
  return { videoBitrate }
}

/**
 * The note for a target-size result that came out over its target, or '' when it did not.
 * Encoders only approximate a bit rate (Windows' H.264 encoder overshot low targets by 20 to
 * 40% in tests), so a small miss suggests a slightly lower target and a large one names a
 * target scaled by the miss, which should land under the limit.
 */
export function overTargetNote(bytes, targetMb) {
  const target = targetMb * MB
  if (!(target > 0) || !(bytes > target)) return ''
  const over = bytes / target
  if (over <= 1.1) return `It came out at ${formatBytes(bytes)}, a little over the target. Try a target about 10% lower.`
  const next = Math.floor((targetMb / over) * 0.9 * 2) / 2
  const advice = next >= 0.5 && next < targetMb
    ? `Try a target of about ${formatNumber(next, 1)} MB, or lower the resolution.`
    : 'Lower the resolution or remove the sound to get closer.'
  return `It came out at ${formatBytes(bytes)}, ${Math.round((over - 1) * 100)}% over the target: the browser’s encoder did not get it that small. ${advice}`
}

/** Share of the original video bit rate kept by each compression level. */
export const COMPRESSION_LEVELS = {
  light: 0.7,
  medium: 0.5,
  strong: 0.3,
  max: 0.18,
}

/**
 * Video bit rate for a compression level: a share of the original bit rate, scaled down
 * further when the picture gets smaller, and never below a floor that keeps it watchable
 * (but always below the original). Returns { bitrate, limited } where `limited` means the
 * floor was used because the original was already small for its size.
 */
export function compressionBitrate({ sourceBitrate, level = 'medium', sourcePixels, outputPixels, fps = 30 }) {
  const share = COMPRESSION_LEVELS[level] ?? COMPRESSION_LEVELS.medium
  const pixelRatio = sourcePixels > 0 && outputPixels > 0 ? Math.min(1, outputPixels / sourcePixels) : 1
  const wanted = sourceBitrate * share * pixelRatio ** 0.8
  // About 0.02 bits per pixel per frame is the lowest that still looks acceptable with H.264.
  const floor = Math.max(100000, (outputPixels || sourcePixels || 0) * Math.min(Math.max(fps, 10), 60) * 0.02)
  const usedFloor = Math.min(floor, sourceBitrate * 0.9)
  return { bitrate: Math.round(Math.max(wanted, usedFloor)), limited: wanted < usedFloor }
}

/** Bytes for a stream of `bitsPerSecond` lasting `duration` seconds. */
export const bytesFor = (bitsPerSecond, duration) => Math.round(bitsPerSecond * duration / 8)

/**
 * GIF delays in milliseconds for `count` frames shown at `fps`, sped up by `speed`.
 * GIFs store delays in hundredths of a second, so delays are spread (for example
 * 70, 60, 70 ms for 15 fps) to keep the total length right, and kept at 20 ms or more
 * because browsers slow down anything shorter.
 */
export function gifDelays(count, fps, speed = 1) {
  const step = 100 / (fps * speed)
  const delays = []
  for (let i = 0; i < count; i++) {
    const cs = Math.round((i + 1) * step) - Math.round(i * step)
    delays.push(Math.max(2, cs) * 10)
  }
  return delays
}

/**
 * Speed change plan. Returns the new length, the frame rate the result plays at, and
 * (for speed-ups that would go above `maxFps`) how many source frames per second survive,
 * so extra frames are dropped instead of making a 120 fps file. The dropping itself is
 * done on the new timestamps by frameRateCap().
 */
export function speedPlan({ speed, duration, fps, maxFps = 60 }) {
  if (!(speed > 0)) return { error: 'Choose a speed.' }
  const outputDuration = duration > 0 ? duration / speed : null
  const sourceFps = fps > 0 ? fps : null
  let keepFps = null
  let outputFps = sourceFps ? sourceFps * speed : null
  if (sourceFps && outputFps > maxFps) {
    keepFps = maxFps / speed
    outputFps = maxFps
  }
  return { outputDuration, outputFps, keepFps }
}

/**
 * Caps the frame rate of retimed video. Returns a function that takes a frame's new start
 * time in seconds (frames in time order) and returns the time to give it, snapped to the
 * 1 / maxFps grid, or null when an earlier frame already fills that slot and this one is
 * dropped. The output therefore never has two frames at the same time.
 */
export function frameRateCap(maxFps) {
  let lastSlot = -Infinity
  return (time) => {
    // The allowance keeps 2/120 s (0.0166… with floating-point error) in the slot it belongs to.
    const slot = Math.floor(time * maxFps + 1e-6)
    if (slot <= lastSlot) return null
    lastSlot = slot
    return slot / maxFps
  }
}

/**
 * Layout of a contact sheet: `count` thumbnails of `cellWidth` × (cellWidth / aspect) in
 * `columns` columns, with gaps, an outer margin and an optional title bar.
 */
export function sheetLayout({ count, columns, cellWidth, aspect, gap = 8, margin = 12, headerHeight = 0 }) {
  const cols = Math.max(1, Math.min(Math.floor(columns) || 1, count || 1))
  const rows = Math.max(1, Math.ceil((count || 1) / cols))
  const cellHeight = Math.max(2, Math.round(cellWidth / (aspect > 0 ? aspect : 16 / 9)))
  const width = margin * 2 + cols * cellWidth + (cols - 1) * gap
  const top = margin + (headerHeight > 0 ? headerHeight + gap : 0)
  const height = top + rows * cellHeight + (rows - 1) * gap + margin
  const cells = Array.from({ length: count }, (_, i) => ({
    x: margin + (i % cols) * (cellWidth + gap),
    y: top + Math.floor(i / cols) * (cellHeight + gap),
    width: cellWidth,
    height: cellHeight,
  }))
  return { width, height, columns: cols, rows, cellWidth, cellHeight, cells }
}
