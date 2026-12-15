// GIF Maker and GIF Frame Extractor (FileTool specs).
// Encoding uses gifenc, decoding gifuct-js. The GIF writer, the frame compositing
// (GIF frames are patches drawn over each other with "disposal" rules) and the loop count
// are pure functions on pixel arrays and bytes, tested in Node by round-tripping GIFs;
// run() only adds decoding and drawing pictures in the browser.
import * as gifencModule from 'gifenc'
import * as gifuctModule from 'gifuct-js'
import { clampNumber, baseName, mimeOf, qualityOf, EXTENSION, formatOption, qualityOption } from './image-make-draw.js'
import { decodeImageFile, createCanvas, canvasToBlob, canvasFromPixels, drawScaled } from './image-make-raster.js'
import { formatNumber } from '../util.js'

/**
 * A library's functions from its module namespace. Bundlers give ES modules named
 * exports (gifenc's default export there is only the encoder); Node loads the CommonJS
 * builds, where they hang off the default export.
 */
export function pickApi(mod, names) {
  const api = {}
  for (const name of names) api[name] = typeof mod?.[name] === 'function' ? mod[name] : mod?.default?.[name]
  return api
}

const gifenc = pickApi(gifencModule, ['GIFEncoder', 'quantize', 'applyPalette'])
const gifuct = pickApi(gifuctModule, ['parseGIF', 'decompressFrame'])

export const MAX_FRAMES = 300
export const MAX_GIF_SIDE = 1200
export const MAX_GIF_PIXELS = 150_000_000 // width × height × frames

// ── Writing ──────────────────────────────────────────────────────────────

const formatFor = transparent => (transparent ? 'rgba4444' : 'rgb565')

/** One palette for many frames, from a sample of their pixels. */
export function sharedPalette(sample, colors = 256, transparent = false) {
  return gifenc.quantize(sample, colors, { format: formatFor(transparent), oneBitAlpha: transparent })
}

/**
 * A GIF writer: add(rgba, delay) for each frame (all width × height), then finish() for the
 * bytes. repeat: 0 loops forever, -1 plays once, n repeats n more times. With a shared
 * palette the colours are stored once; otherwise each frame gets its own best colours.
 */
export function gifWriter({ width, height, colors = 256, palette = null, transparent = false, delay = 500, repeat = 0 }) {
  const gif = gifenc.GIFEncoder()
  const format = formatFor(transparent)
  let count = 0
  return {
    add(rgba, frameDelay = delay) {
      const pal = palette || gifenc.quantize(rgba, colors, { format, oneBitAlpha: transparent })
      const index = gifenc.applyPalette(rgba, pal, format)
      const opts = { delay: Math.max(20, Math.round(frameDelay)) }
      if (!palette || count === 0) opts.palette = pal
      if (count === 0) opts.repeat = repeat
      if (transparent) {
        const clear = pal.findIndex(c => c[3] === 0)
        if (clear >= 0) { opts.transparent = true; opts.transparentIndex = clear }
        // Clear each frame before the next, or earlier frames would show through.
        opts.dispose = 2
      }
      gif.writeFrame(index, width, height, opts)
      count++
    },
    finish() {
      gif.finish()
      return gif.bytes()
    },
  }
}

/** The order frames are played in; bounce adds the way back (without repeating the ends). */
export function playOrder(count, bounce = false) {
  const order = Array.from({ length: count }, (_, i) => i)
  if (bounce && count > 2) for (let i = count - 2; i >= 1; i--) order.push(i)
  return order
}

/**
 * Frame size: `width` wide with the first picture's shape. A very tall first picture makes
 * a narrower frame instead, so the height stays within MAX_GIF_SIDE and the shape is kept.
 */
export function gifFrameSize(first, o) {
  const width = Math.round(clampNumber(o.width, 16, MAX_GIF_SIDE, 480))
  const height = Math.max(1, Math.round((width * first.height) / first.width))
  if (height <= MAX_GIF_SIDE) return { width, height }
  return { width: Math.max(1, Math.round((MAX_GIF_SIDE * first.width) / first.height)), height: MAX_GIF_SIDE }
}

/** repeat value for gifenc from the loop options. */
export function repeatFor(o) {
  if (o.loop === 'once') return -1
  if (o.loop === 'times') return Math.max(1, Math.round(clampNumber(o.times, 2, 100, 3)) - 1)
  return 0
}

/** Picks up to `limit` pixels evenly from RGBA data (for a shared palette). */
export function samplePixels(rgba, limit) {
  const pixels = rgba.length / 4
  const step = Math.max(1, Math.ceil(pixels / limit))
  const out = new Uint8ClampedArray(Math.ceil(pixels / step) * 4)
  for (let p = 0, o = 0; p < pixels; p += step, o += 4) out.set(rgba.subarray(p * 4, p * 4 + 4), o)
  return out
}

function drawFrame(decoded, size, o) {
  const canvas = createCanvas(size.width, size.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!o.transparent) {
    ctx.fillStyle = o.background || '#ffffff'
    ctx.fillRect(0, 0, size.width, size.height)
  }
  const sw = decoded.width
  const sh = decoded.height
  const s = o.fit === 'cover' ? Math.max(size.width / sw, size.height / sh) : Math.min(size.width / sw, size.height / sh)
  const w = sw * s
  const h = sh * s
  drawScaled(ctx, decoded.image, { x: 0, y: 0, w: sw, h: sh }, { x: (size.width - w) / 2, y: (size.height - h) / 2, w, h })
  return ctx.getImageData(0, 0, size.width, size.height).data
}

export const gifMaker = {
  accept: 'image/*',
  multiple: true,
  ordered: true,
  minFiles: 2,
  dropLabel: 'Drop the pictures for your animation, in order',
  actionLabel: 'Make GIF',
  options: [
    { key: 'delay', label: 'Time per frame', type: 'number', default: 500, min: 20, max: 10000, step: 10, unit: 'ms', help: '1000 ms is one second. Browsers slow down anything under 20 ms.' },
    { key: 'width', label: 'Width', type: 'number', default: 480, min: 16, max: MAX_GIF_SIDE, step: 1, unit: 'px', help: `The height follows the shape of the first picture; a very tall one makes the GIF narrower, so it is at most ${MAX_GIF_SIDE} px high.` },
    { key: 'fit', label: 'Pictures of other shapes', type: 'select', default: 'contain', choices: [{ value: 'contain', label: 'Fit inside (bars at the sides)' }, { value: 'cover', label: 'Crop to fill' }] },
    { key: 'loop', label: 'Repeat', type: 'select', default: 'forever', choices: [{ value: 'forever', label: 'Loop forever' }, { value: 'once', label: 'Play once' }, { value: 'times', label: 'Play a set number of times' }] },
    { key: 'times', label: 'Number of plays', type: 'number', default: 3, min: 2, max: 100, step: 1, show: v => v.loop === 'times' },
    { key: 'bounce', label: 'Play forwards, then backwards', type: 'toggle', default: false },
    {
      key: 'colors', label: 'Colours', type: 'select', default: 256,
      choices: [256, 128, 64, 32, 16].map(n => ({ value: n, label: n === 256 ? '256 (best)' : String(n) })),
      help: 'GIFs hold up to 256 colours per frame; fewer colours make smaller files.',
    },
    { key: 'palette', label: 'Colour table', type: 'select', default: 'frame', choices: [{ value: 'frame', label: 'Best colours for each frame' }, { value: 'shared', label: 'One table for all frames (smaller file)' }] },
    { key: 'transparent', label: 'Keep transparency', type: 'toggle', default: false, help: 'GIF pixels are either fully see-through or solid.' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', show: v => !v.transparent },
  ],
  notes: [
    `Up to ${MAX_FRAMES} frames and ${MAX_GIF_SIDE} pixels wide. Frames follow the order of the list; use the arrows to change it.`,
    'GIF is limited to 256 colours, so photos can show banding. To turn a video into a GIF, use a video tool.',
  ],
  async run(files, o, { progress, signal } = {}) {
    const order = playOrder(files.length, o.bounce)
    if (order.length > MAX_FRAMES) return { error: `A GIF here can have up to ${MAX_FRAMES} frames; this one would have ${order.length}.` }
    const first = await decodeImageFile(files[0])
    const size = gifFrameSize(first, o)
    first.close()
    if (size.width * size.height * order.length > MAX_GIF_PIXELS) {
      return { error: `That is too much picture for one GIF (${order.length} frames of ${size.width} × ${size.height}). Make it narrower or use fewer frames.` }
    }
    const colors = Math.round(clampNumber(o.colors, 2, 256, 256))
    const transparent = Boolean(o.transparent)
    const frameOf = async (i) => {
      const decoded = await decodeImageFile(files[i])
      try { return drawFrame(decoded, size, o) } finally { decoded.close() }
    }
    let palette = null
    if (o.palette === 'shared') {
      const perFrame = Math.max(1000, Math.floor(1_000_000 / files.length))
      const parts = []
      for (let i = 0; i < files.length; i++) {
        signal?.throwIfAborted?.()
        progress?.((i / files.length) * 0.3, 'Choosing colours')
        parts.push(samplePixels(await frameOf(i), perFrame))
      }
      const sample = new Uint8ClampedArray(parts.reduce((n, p) => n + p.length, 0))
      let at = 0
      for (const p of parts) { sample.set(p, at); at += p.length }
      palette = sharedPalette(sample, colors, transparent)
    }
    const writer = gifWriter({ ...size, colors, palette, transparent, delay: clampNumber(o.delay, 20, 10000, 500), repeat: repeatFor(o) })
    const start = palette ? 0.3 : 0
    for (let n = 0; n < order.length; n++) {
      signal?.throwIfAborted?.()
      progress?.(start + (n / order.length) * (0.95 - start), `Frame ${n + 1} of ${order.length}`)
      writer.add(await frameOf(order[n]))
    }
    const bytes = writer.finish()
    const seconds = (order.length * clampNumber(o.delay, 20, 10000, 500)) / 1000
    return {
      outputs: [{ name: `${baseName(files[0].name)}.gif`, data: bytes, type: 'image/gif' }],
      stats: [
        { label: 'Frames', value: String(order.length) },
        { label: 'Size', value: `${size.width} × ${size.height} px` },
        { label: 'One play lasts', value: `${formatNumber(seconds, 2)} s` },
      ],
    }
  },
}

// ── Reading ──────────────────────────────────────────────────────────────

/**
 * Loop count from the NETSCAPE2.0 block: 0 = forever, n = repeats after the first play,
 * null when the block is missing (most viewers then play once).
 */
export function gifLoopCount(bytes) {
  const id = [0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30] // NETSCAPE2.0
  for (let i = 0; i + id.length + 4 < bytes.length; i++) {
    if (bytes[i] !== 0x21 || bytes[i + 1] !== 0xff || bytes[i + 2] !== 0x0b) continue
    if (!id.every((b, k) => bytes[i + 3 + k] === b)) continue
    const at = i + 3 + id.length
    if (bytes[at] >= 3 && bytes[at + 1] === 1) return bytes[at + 2] | (bytes[at + 3] << 8)
  }
  return null
}

/** Copies the opaque pixels of a frame patch onto the full canvas (clipped to it). */
export function drawPatch(canvas, W, H, patch, dims) {
  for (let y = 0; y < dims.height; y++) {
    const cy = dims.top + y
    if (cy < 0 || cy >= H) continue
    for (let x = 0; x < dims.width; x++) {
      const cx = dims.left + x
      if (cx < 0 || cx >= W) continue
      const p = (y * dims.width + x) * 4
      if (patch[p + 3] === 0) continue
      const c = (cy * W + cx) * 4
      canvas[c] = patch[p]
      canvas[c + 1] = patch[p + 1]
      canvas[c + 2] = patch[p + 2]
      canvas[c + 3] = patch[p + 3]
    }
  }
}

function clearRect(canvas, W, H, dims) {
  for (let y = Math.max(0, dims.top); y < Math.min(H, dims.top + dims.height); y++) {
    canvas.fill(0, (y * W + Math.max(0, dims.left)) * 4, (y * W + Math.min(W, dims.left + dims.width)) * 4)
  }
}

/**
 * Plays a GIF frame by frame, yielding { index, pixels, frame } with the full picture as it
 * looks at that frame (pixels is reused: copy it to keep it). Follows the disposal rules:
 * 2 clears the frame's area afterwards, 3 restores what was there before. frames are
 * gifuct-js frames with patches, or functions that decode one; stops after index `last`.
 */
export function* compositeFrames(width, height, frames, { last = frames.length - 1 } = {}) {
  const canvas = new Uint8ClampedArray(width * height * 4)
  let saved = null
  let previous = null
  for (let i = 0; i <= last && i < frames.length; i++) {
    const frame = typeof frames[i] === 'function' ? frames[i]() : frames[i]
    if (previous?.disposalType === 2) clearRect(canvas, width, height, previous.dims)
    else if (previous?.disposalType === 3 && saved) canvas.set(saved)
    saved = frame.disposalType === 3 ? canvas.slice() : null
    drawPatch(canvas, width, height, frame.patch, frame.dims)
    yield { index: i, pixels: canvas, frame }
    previous = frame
  }
}

// The sizes a GIF states are checked before anything is decoded: a file of a few dozen bytes
// can claim a 65,535 × 65,535 frame, which the decoder would allocate and fill pixel by pixel.
export const MAX_GIF_FRAME_PIXELS = 50_000_000 // the picture, and each frame in it
export const MAX_GIF_DECODE_PIXELS = 500_000_000 // all frames decoded in one run
const megapixels = n => `${formatNumber(n / 1_000_000, 1)} megapixels`

/**
 * Parses GIF bytes: { width, height, count, delays, areas, frames }; frames decode on demand.
 * Throws a plain message when the picture or a frame is larger than MAX_GIF_FRAME_PIXELS.
 */
export function readGif(bytes) {
  let parsed
  try {
    parsed = gifuct.parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  } catch {
    throw new Error('This file could not be read as a GIF.')
  }
  if (!parsed?.header?.signature?.startsWith('GIF') || !parsed.lsd) throw new Error('This is not a GIF file.')
  const { width, height } = parsed.lsd
  if (width * height > MAX_GIF_FRAME_PIXELS) {
    throw new Error(`This GIF is ${width} × ${height} pixels (${megapixels(width * height)}), more than the ${megapixels(MAX_GIF_FRAME_PIXELS)} this tool opens.`)
  }
  const raw = parsed.frames.filter(f => f.image)
  const areas = raw.map(f => (f.image.descriptor?.width || 0) * (f.image.descriptor?.height || 0))
  const big = areas.findIndex(area => area > MAX_GIF_FRAME_PIXELS)
  if (big >= 0) {
    const d = raw[big].image.descriptor
    throw new Error(`Frame ${big + 1} of this GIF claims to be ${d.width} × ${d.height} pixels (${megapixels(areas[big])}), more than the ${megapixels(MAX_GIF_FRAME_PIXELS)} this tool unpacks. The file is damaged or made to use up memory.`)
  }
  return {
    width,
    height,
    count: raw.length,
    // As gifuct-js reads them: hundredths of a second, with 0 taken as 10.
    delays: raw.map(f => (f.gce?.delay || 10) * 10),
    // Pixels each frame decodes to (its own rectangle, which may differ from the picture size).
    areas,
    // Decoded one at a time, so long GIFs do not fill the memory.
    frames: raw.map(f => () => gifuct.decompressFrame(f, parsed.gct, true)),
  }
}

/**
 * Why decoding frames 1 to last + 1 would be too much work, or '' when it is not. Every frame
 * up to the last one wanted is decoded, because each picture builds on the ones before it.
 */
export function gifDecodeProblem(gif, last) {
  let total = 0
  for (let i = 0; i <= last && i < gif.areas.length; i++) total += gif.areas[i]
  if (total <= MAX_GIF_DECODE_PIXELS) return ''
  return `Frames 1 to ${last + 1} of this GIF add up to ${megapixels(total)}, more than the ${megapixels(MAX_GIF_DECODE_PIXELS)} this tool unpacks in one go. Choose an earlier “To frame”.`
}

/** Indexes (0-based) of the frames to keep: from, to (1-based, '' = last) and every nth. */
export function selectFrames(count, o) {
  const from = Math.round(clampNumber(o.from, 1, count, 1)) - 1
  const to = o.to === '' || o.to === undefined || o.to === null ? count - 1 : Math.round(clampNumber(o.to, 1, count, count)) - 1
  const every = Math.round(clampNumber(o.every, 1, 1000, 1))
  const out = []
  for (let i = from; i <= to; i += every) out.push(i)
  return out
}

const DISPOSAL = { 0: 'Not set', 1: 'Keep', 2: 'Clear', 3: 'Restore previous' }

export const MAX_FRAMES_OUT = 1000

export const gifFrameExtractor = {
  accept: '.gif,image/gif',
  dropLabel: 'Drop an animated GIF',
  actionLabel: 'Extract frames',
  zipName: 'gif-frames.zip',
  options: [
    { key: 'mode', label: 'Frames as', type: 'select', default: 'full', choices: [{ value: 'full', label: 'Full pictures, as the GIF shows them' }, { value: 'raw', label: 'Only the part each frame changes' }] },
    { key: 'from', label: 'From frame', type: 'number', default: 1, min: 1, max: 100000, step: 1 },
    { key: 'to', label: 'To frame', type: 'number', default: '', min: 1, max: 100000, step: 1, placeholder: 'Last', help: 'Leave empty for the last frame.' },
    { key: 'every', label: 'Keep every', type: 'number', default: 1, min: 1, max: 1000, step: 1, unit: 'frames', help: '2 keeps every second frame.' },
    formatOption(['png', 'webp', 'jpeg']),
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', show: v => v.format === 'jpeg', help: 'JPEG has no transparency.' },
    qualityOption,
  ],
  notes: `Up to ${MAX_FRAMES_OUT} frames per run. Delays are listed in the table, so you can rebuild the animation. GIFs larger than ${formatNumber(MAX_GIF_FRAME_PIXELS / 1_000_000)} megapixels, or whose frames add up to more than ${formatNumber(MAX_GIF_DECODE_PIXELS / 1_000_000)} megapixels, are not unpacked.`,
  async run(files, o, { progress, signal } = {}) {
    const file = files[0]
    const bytes = new Uint8Array(await file.arrayBuffer())
    let gif
    try {
      gif = readGif(bytes)
    } catch (e) {
      return { error: e.message }
    }
    if (!gif.count) return { error: 'This GIF has no frames.' }
    const wanted = selectFrames(gif.count, o)
    if (!wanted.length) return { error: 'No frames are in that range.' }
    const picked = wanted.slice(0, MAX_FRAMES_OUT)
    const tooMuch = gifDecodeProblem(gif, picked[picked.length - 1])
    if (tooMuch) return { error: tooMuch }
    const keep = new Set(picked)
    const type = mimeOf(o.format)
    const base = baseName(file.name)
    const digits = String(gif.count).length
    const outputs = []
    const rows = []
    for (const { index, pixels, frame } of compositeFrames(gif.width, gif.height, gif.frames, { last: picked[picked.length - 1] })) {
      // Checked for skipped frames too: they are decoded all the same.
      signal?.throwIfAborted?.()
      if (!keep.has(index)) continue
      progress?.(outputs.length / picked.length, `Saving frame ${index + 1}`)
      const image = o.mode === 'raw'
        ? { data: frame.patch, width: frame.dims.width, height: frame.dims.height }
        : { data: pixels, width: gif.width, height: gif.height }
      let canvas = canvasFromPixels(image)
      if (type === 'image/jpeg') {
        const flat = createCanvas(image.width, image.height)
        const ctx = flat.getContext('2d')
        ctx.fillStyle = o.background || '#ffffff'
        ctx.fillRect(0, 0, image.width, image.height)
        ctx.drawImage(canvas, 0, 0)
        canvas = flat
      }
      const blob = await canvasToBlob(canvas, type, qualityOf(o))
      const actual = EXTENSION[blob.type] ? blob.type : type
      outputs.push({ name: `${base}_frame_${String(index + 1).padStart(digits, '0')}.${EXTENSION[actual]}`, data: blob, type: actual })
      rows.push([String(index + 1), `${frame.delay ?? 100} ms`, `${frame.dims.width} × ${frame.dims.height} at ${frame.dims.left}, ${frame.dims.top}`, DISPOSAL[frame.disposalType] || String(frame.disposalType ?? '')])
    }
    const loops = gifLoopCount(bytes)
    const seconds = gif.delays.reduce((a, b) => a + b, 0) / 1000
    return {
      outputs,
      stats: [
        { label: 'Frames in the GIF', value: String(gif.count) },
        { label: 'Frames saved', value: String(outputs.length) },
        { label: 'Size', value: `${gif.width} × ${gif.height} px` },
        { label: 'One play lasts', value: `${formatNumber(seconds, 2)} s` },
        { label: 'Repeat', value: loops === null ? 'Plays once' : loops === 0 ? 'Loops forever' : `Repeats ${loops} time${loops === 1 ? '' : 's'}` },
      ],
      table: { columns: ['Frame', 'Delay', 'Area', 'Afterwards'], rows },
      note: wanted.length > picked.length ? `Only the first ${MAX_FRAMES_OUT} of the ${wanted.length} chosen frames were saved; pick a range or keep every second frame for the rest.` : undefined,
    }
  },
}
