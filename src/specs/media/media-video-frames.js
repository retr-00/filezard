// File-shell specs that read frames out of a video: Video Frame Extractor, Video
// Thumbnail Generator (separate thumbnails and/or a contact sheet) and Video to GIF.
// Frames are decoded with mediabunny's CanvasSink on the browser's WebCodecs decoder.
// The planning functions are pure and tested in Node; decoding and drawing only run in
// a browser, and say so plainly where WebCodecs are missing.
import { CanvasSink } from 'mediabunny'
import { openInput, probe, friendlyError, VideoToolError } from './media-video-engine.js'
import { VIDEO_ACCEPT, codecLabel, stemOf } from './media-video-names.js'
import { sheetLayout, sizeLabel, formatFps } from './media-video-math.js'
import { parseTime, formatTime, fileTimestamp, evenlySpacedTimes, intervalTimes, parseTimeList, checkRange } from './media-video-time.js'
import { gifPlan, samplePalette, samplePixels, createGifWriter, PALETTE_SAMPLE_PIXELS } from './media-video-gif.js'
import { formatBytes } from '../util.js'

export const MAX_FRAMES = 300
/**
 * Most pixels (width × height × frames) one extraction keeps: 300 frames up to 1080p, fewer
 * for larger frames. 300 full-size 4K PNGs would be several gigabytes, more than a browser
 * tab (and the "Download all" ZIP) can hold.
 */
export const MAX_FRAME_PIXELS = 640_000_000
/** How many frames of this size one run may keep. */
export function frameLimit(width, height) {
  const pixels = Math.max(1, Math.round(width) * Math.round(height))
  return Math.max(1, Math.min(MAX_FRAMES, Math.floor(MAX_FRAME_PIXELS / pixels)))
}
/** Widest GIF offered: wider GIFs are huge files that few places accept. */
export const MAX_GIF_WIDTH = 1280
export const MAX_THUMBNAILS = 100

export const canDecodeVideoHere = () => typeof globalThis.VideoDecoder === 'function'
export const NO_DECODER = 'Reading frames needs your browser to decode the video, and this browser cannot: it does not support WebCodecs. Use a recent Chrome or Edge, Firefox on a computer, or Safari 16.4 or later.'
/** A note shown before upload in browsers without WebCodecs. */
export const decodeNote = () => (canDecodeVideoHere() ? '' : `Heads up: ${NO_DECODER}`)

const PRIVATE = 'Your video is read on this device and never uploaded.'
const IMAGE_TYPES = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** Reads a time typed in an option: '' means `fallback`; returns { value } or { error }. */
function timeOption(text, label, fallback) {
  if (text === undefined || text === null || String(text).trim() === '') return { value: fallback }
  const value = parseTime(text)
  return value === null ? { error: `“${String(text).trim()}” is not a time. Type the ${label} like 1:23.5 or 83.5 (seconds).` } : { value }
}

/**
 * The moments the frame extractor takes frames from. Pure, so it is tested in Node.
 * `limit` is the most frames one run keeps (frameLimit() of the image size).
 * Returns { times } (requested moments), { every: { start, end } } (every frame in a range)
 * or { error }, plus `note` when the list was cut short.
 */
export function frameTimesPlan(options, duration, fps, limit = MAX_FRAMES) {
  const max = Math.max(1, Math.min(MAX_FRAMES, Math.floor(limit) || MAX_FRAMES))
  const why = max < MAX_FRAMES ? ` (frames this large take a lot of memory; a smaller size allows up to ${MAX_FRAMES})` : ''
  if (options.mode === 'times') {
    const { times, bad } = parseTimeList(options.times)
    if (bad.length) return { error: `These are not times: ${bad.join(', ')}. Type times like 0:05, 1:23.5 or 90.` }
    if (!times.length) return { error: 'Type at least one time, for example 0:05, 0:12.5, 1:30.' }
    const inside = times.filter(t => t < duration)
    if (!inside.length) return { error: `Every time is after the end of the video (${formatTime(duration)}).` }
    const cut = inside.slice(0, max)
    const notes = []
    if (inside.length < times.length) notes.push(`${times.length - inside.length} time${times.length - inside.length === 1 ? ' was' : 's were'} after the end of the video and skipped.`)
    if (cut.length < inside.length) notes.push(`Only the first ${max} times were used${why}.`)
    return { times: cut, note: notes.join(' ') || undefined }
  }
  const from = timeOption(options.start, 'start', 0)
  if (from.error) return { error: from.error }
  const to = timeOption(options.end, 'end', null)
  if (to.error) return { error: to.error }
  const range = checkRange(from.value, to.value, duration)
  if (range.error) return { error: range.error }
  if (options.mode === 'count') {
    const wanted = Math.min(MAX_FRAMES, Math.max(1, Math.round(options.count) || 1))
    const count = Math.min(max, wanted)
    return { times: evenlySpacedTimes(range.start, range.end, count), ...(count < wanted ? { note: `Only ${count} frames were taken${why}.` } : {}) }
  }
  if (options.mode === 'every') {
    const estimate = fps > 0 ? Math.round((range.end - range.start) * fps) : null
    return {
      every: range,
      estimate,
      note: estimate > max ? `This part has about ${estimate} frames; only the first ${max} are saved${why}. Set “From” later to continue.` : undefined,
    }
  }
  const step = Number(options.interval)
  if (!(step > 0)) return { error: 'Choose how many seconds apart the frames should be.' }
  const { times, truncated } = intervalTimes(range.start, range.end, step, max)
  return { times, note: truncated ? `Only the first ${max} frames were taken (up to ${formatTime(times[times.length - 1])})${why}. Set “From” later to continue.` : undefined }
}

/** The title bar of a contact sheet: [file name, details]. */
export function sheetHeaderLines(fileName, fileSize, info) {
  const v = info.video
  const details = [
    `Length ${formatTime(info.duration, 0)}`,
    v ? sizeLabel(v.width, v.height) : null,
    v?.fps ? formatFps(v.fps) : null,
    v ? codecLabel(v.codec, v.codecString).split(',')[0] : null,
    info.audio ? codecLabel(info.audio.codec, info.audio.codecString) : 'no sound',
    formatBytes(fileSize),
  ].filter(Boolean)
  return [fileName, details.join('  ·  ')]
}

/** Width for a "size" option: '' or 'original' keeps the size; frames are never enlarged. */
function shrinkWidth(choice, sourceWidth) {
  const w = Number(choice)
  return w > 0 && w < sourceWidth ? Math.round(w) : null
}

async function openForFrames(file) {
  const input = await openInput(file)
  try {
    const info = await probe(input, { fps: true })
    if (!info.video) throw new VideoToolError('This file has no video picture.')
    if (!canDecodeVideoHere()) throw new VideoToolError(NO_DECODER)
    if (!(await info.video.track.canDecode())) {
      throw new VideoToolError(`This browser cannot decode the video in this file (${codecLabel(info.video.codec, info.video.codecString).split(',')[0]}). Try Chrome or Edge, or convert it to MP4 with H.264 first.`)
    }
    info.firstTimestamp = await info.video.track.getFirstTimestamp()
    return { input, info }
  } catch (error) {
    input.dispose()
    throw error
  }
}

function newCanvas(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/** A canvas as an image file. Browsers that cannot write the type fall back to PNG. */
export async function canvasToBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new VideoToolError('The image could not be saved. Try PNG.'))), type, quality)
  })
}

const pause = () => new Promise(resolve => setTimeout(resolve, 0))
const clampTimes = (times, first) => times.map(t => Math.max(t, first))

const SIZE_CHOICES = [
  { value: 'original', label: 'Original size' },
  { value: '1920', label: 'At most 1920 pixels wide' },
  { value: '1280', label: 'At most 1280 pixels wide' },
  { value: '640', label: 'At most 640 pixels wide' },
  { value: '320', label: 'At most 320 pixels wide' },
]

// ── Frame extractor ───────────────────────────────────────────────────────────

export const videoFrameExtractor = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to take frames from',
  actionLabel: 'Extract frames',
  zipName: 'video-frames.zip',
  options: [
    {
      key: 'mode', label: 'Which frames', type: 'select', default: 'interval', wide: true,
      choices: [
        { value: 'interval', label: 'One frame every few seconds' },
        { value: 'count', label: 'A number of frames, evenly spread' },
        { value: 'times', label: 'At times I type' },
        { value: 'every', label: 'Every frame in a short part' },
      ],
    },
    { key: 'interval', label: 'Every', type: 'number', default: 1, min: 0.04, max: 3600, step: 0.5, unit: 'seconds', show: v => v.mode === 'interval' },
    { key: 'count', label: 'Number of frames', type: 'number', default: 12, min: 1, max: MAX_FRAMES, step: 1, show: v => v.mode === 'count' },
    { key: 'times', label: 'Times', type: 'text', default: '', placeholder: '0:05, 0:12.5, 1:30', wide: true, help: 'Separate times with commas. 90, 1:30 and 1m30s all mean the same.', show: v => v.mode === 'times' },
    { key: 'start', label: 'From', type: 'text', default: '', placeholder: '0:00 (the start)', show: v => v.mode !== 'times' },
    { key: 'end', label: 'To', type: 'text', default: '', placeholder: 'the end', show: v => v.mode !== 'times' },
    {
      key: 'format', label: 'Image format', type: 'select', default: 'png',
      choices: [
        { value: 'png', label: 'PNG (lossless)' },
        { value: 'jpeg', label: 'JPEG (smaller)' },
        { value: 'webp', label: 'WebP (smallest)' },
      ],
    },
    { key: 'quality', label: 'Quality', type: 'range', default: 90, min: 50, max: 100, step: 1, unit: '%', show: v => v.format !== 'png' },
    { key: 'size', label: 'Size', type: 'select', default: 'original', choices: SIZE_CHOICES },
  ],
  notes: [
    `At most ${MAX_FRAMES} frames per run, fewer for frames larger than 1080p so they fit in memory. Several frames come as one ZIP with “Download all”.`,
    'Frames are named by their time in the video, so they sort in order.',
    PRIVATE,
    decodeNote(),
  ].filter(Boolean),
  async run(files, options, { progress, signal } = {}) {
    const file = files[0]
    if (!file) return { error: 'Add a video file.' }
    let opened = null
    try {
      progress?.(0, 'Reading the video')
      opened = await openForFrames(file)
      const { info } = opened
      const width = shrinkWidth(options.size, info.video.width)
      const limit = frameLimit(...frameSize(info, width))
      const plan = frameTimesPlan(options, info.duration, info.video.fps, limit)
      if (plan.error) return { error: plan.error }
      const sink = new CanvasSink(info.video.track, width ? { width } : {})
      const type = IMAGE_TYPES[options.format] || 'image/png'
      const quality = Math.min(1, Math.max(0.5, (Number(options.quality) || 90) / 100))
      const total = plan.times ? plan.times.length : Math.min(limit, plan.estimate || limit)
      const frames = plan.times
        ? sink.canvasesAtTimestamps(clampTimes(plan.times, info.firstTimestamp))
        : sink.canvases(Math.max(plan.every.start, info.firstTimestamp), plan.every.end)
      const stem = stemOf(file.name)
      const outputs = []
      let index = 0
      let repeats = 0
      let lastTimestamp = null
      for await (const wrapped of frames) {
        if (signal?.aborted) return {}
        const requested = plan.times ? plan.times[index] : null
        index++
        if (!wrapped || wrapped.timestamp === lastTimestamp) { repeats++; continue }
        lastTimestamp = wrapped.timestamp
        const blob = await canvasToBlob(wrapped.canvas, type, quality)
        const ext = EXTENSIONS[blob.type] || 'png'
        outputs.push({ name: `${stem}-${fileTimestamp(requested ?? wrapped.timestamp)}.${ext}`, data: blob, type: blob.type })
        progress?.(Math.min(0.99, index / total), `Frame ${outputs.length} of about ${total}`)
        if (!plan.times && outputs.length >= limit) break
      }
      if (!outputs.length) return { error: 'No frames could be read from that part of the video.' }
      const first = outputs[0]
      const notes = [plan.note]
      if (repeats) notes.push(`${repeats} requested time${repeats === 1 ? ' fell' : 's fell'} on the same frame as the one before, so ${repeats === 1 ? 'it was' : 'they were'} skipped.`)
      if (first.type !== type) notes.push(`This browser cannot save ${options.format.toUpperCase()} images, so PNG was used.`)
      return {
        outputs,
        stats: [
          { label: 'Frames', value: String(outputs.length) },
          { label: 'Image size', value: sizeLabel(...frameSize(info, width)) },
          { label: 'Total size', value: formatBytes(outputs.reduce((sum, o) => sum + o.data.size, 0)) },
        ],
        note: notes.filter(Boolean).join(' ') || undefined,
      }
    } catch (error) {
      if (signal?.aborted) return {}
      return { error: friendlyError(error) }
    } finally {
      opened?.input.dispose()
    }
  },
}

/** Width and height of the saved frames (the sink keeps the aspect ratio when only the width is set). */
function frameSize(info, width) {
  if (!width) return [info.video.width, info.video.height]
  return [width, Math.round(width * info.video.height / info.video.width)]
}

// ── Thumbnails and contact sheet ─────────────────────────────────────────────

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

function drawLabel(ctx, text, cell, fontSize) {
  ctx.font = `600 ${fontSize}px ${FONT}`
  const pad = Math.round(fontSize * 0.35)
  const w = ctx.measureText(text).width + pad * 2
  const h = fontSize + pad * 2
  const x = cell.x + cell.width - w - pad
  const y = cell.y + cell.height - h - pad
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)'
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'top'
  ctx.fillText(text, x + pad, y + pad)
}

export const videoThumbnails = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to make thumbnails from',
  actionLabel: 'Make thumbnails',
  zipName: 'video-thumbnails.zip',
  options: [
    { key: 'count', label: 'Number of thumbnails', type: 'number', default: 12, min: 1, max: MAX_THUMBNAILS, step: 1 },
    {
      key: 'output', label: 'Make', type: 'select', default: 'both',
      choices: [
        { value: 'both', label: 'A contact sheet and separate thumbnails' },
        { value: 'sheet', label: 'Only a contact sheet (one image)' },
        { value: 'separate', label: 'Only separate thumbnails' },
      ],
    },
    {
      key: 'width', label: 'Thumbnail width', type: 'select', default: '320',
      choices: ['160', '240', '320', '480', '640', '1280'].map(w => ({ value: w, label: `${w} pixels` })),
    },
    { key: 'columns', label: 'Columns on the sheet', type: 'number', default: 4, min: 1, max: 12, step: 1, show: v => v.output !== 'separate' },
    { key: 'stamp', label: 'Show the time on each thumbnail', type: 'toggle', default: true, show: v => v.output !== 'separate' },
    { key: 'header', label: 'Title bar with the file details', type: 'toggle', default: true, show: v => v.output !== 'separate' },
    {
      key: 'format', label: 'Image format', type: 'select', default: 'jpeg',
      choices: [{ value: 'jpeg', label: 'JPEG (smaller)' }, { value: 'png', label: 'PNG (lossless)' }],
    },
  ],
  notes: [
    'Thumbnails are taken from the middle of equal slices of the video, so the black first and last frames are skipped.',
    PRIVATE,
    decodeNote(),
  ].filter(Boolean),
  async run(files, options, { progress, signal } = {}) {
    const file = files[0]
    if (!file) return { error: 'Add a video file.' }
    let opened = null
    try {
      progress?.(0, 'Reading the video')
      opened = await openForFrames(file)
      const { info } = opened
      const count = Math.min(MAX_THUMBNAILS, Math.max(1, Math.round(options.count) || 1))
      const times = evenlySpacedTimes(0, info.duration, count)
      if (!times.length) return { error: 'The length of this video could not be read.' }
      const aspect = info.video.width / info.video.height
      // Thumbnails are never larger than the video itself.
      const cellWidth = Math.max(16, Math.min(Number(options.width) || 320, info.video.width))
      const cellHeight = Math.max(2, Math.round(cellWidth / aspect))
      const wantSheet = options.output !== 'separate'
      const wantSeparate = options.output !== 'sheet'
      const type = options.format === 'png' ? 'image/png' : 'image/jpeg'
      const headerHeight = wantSheet && options.header ? Math.round(Math.max(44, cellWidth * 0.18)) : 0
      const layout = wantSheet ? sheetLayout({ count: times.length, columns: options.columns, cellWidth, aspect, gap: 8, margin: 12, headerHeight }) : null
      if (layout && (layout.width > 16384 || layout.height > 16384 || layout.width * layout.height > 120_000_000)) {
        return { error: `A ${sizeLabel(layout.width, layout.height)} sheet is larger than browsers can draw. Use fewer or smaller thumbnails, or more columns.` }
      }
      let sheet = null
      let ctx = null
      if (layout) {
        sheet = newCanvas(layout.width, layout.height)
        ctx = sheet.getContext('2d')
        // Phones (Safari on iPhone above all) refuse canvases far smaller than desktop browsers allow.
        if (!ctx) return { error: `This browser cannot draw a ${sizeLabel(layout.width, layout.height)} sheet. Use fewer or smaller thumbnails, or make only separate thumbnails.` }
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, layout.width, layout.height)
        if (headerHeight) {
          const [title, details] = sheetHeaderLines(file.name, file.size, info)
          const titleSize = Math.round(headerHeight * 0.36)
          ctx.fillStyle = '#111827'
          ctx.textBaseline = 'top'
          ctx.font = `700 ${titleSize}px ${FONT}`
          ctx.fillText(title, 12, 12, layout.width - 24)
          ctx.fillStyle = '#4b5563'
          ctx.font = `400 ${Math.round(titleSize * 0.75)}px ${FONT}`
          ctx.fillText(details, 12, 12 + Math.round(titleSize * 1.3), layout.width - 24)
        }
      }
      const sink = new CanvasSink(info.video.track, { width: cellWidth, height: cellHeight, fit: 'fill' })
      const stem = stemOf(file.name)
      const thumbs = []
      let index = 0
      let drawn = 0
      for await (const wrapped of sink.canvasesAtTimestamps(clampTimes(times, info.firstTimestamp))) {
        if (signal?.aborted) return {}
        const t = times[index]
        const cell = layout?.cells[index]
        index++
        if (!wrapped) continue
        drawn++
        if (ctx) {
          ctx.drawImage(wrapped.canvas, cell.x, cell.y, cell.width, cell.height)
          if (options.stamp) drawLabel(ctx, formatTime(t, 0), cell, Math.max(10, Math.round(cellWidth * 0.065)))
        }
        if (wantSeparate) {
          const blob = await canvasToBlob(wrapped.canvas, type, 0.9)
          thumbs.push({ name: `${stem}-thumbnail-${fileTimestamp(t)}.${EXTENSIONS[blob.type] || 'png'}`, data: blob, type: blob.type })
        }
        progress?.(Math.min(0.95, index / times.length), `Thumbnail ${index} of ${times.length}`)
      }
      // A blank sheet is no result: say so, as the other frame tools do.
      if (!drawn) return { error: 'No frames could be read from this video.' }
      const outputs = []
      if (sheet) {
        progress?.(0.97, 'Saving the contact sheet')
        const blob = await canvasToBlob(sheet, type, 0.9)
        outputs.push({ name: `${stem}-contact-sheet.${EXTENSIONS[blob.type] || 'png'}`, data: blob, type: blob.type })
      }
      outputs.push(...thumbs)
      return {
        outputs,
        stats: [
          { label: 'Thumbnails', value: String(drawn) },
          { label: 'Thumbnail size', value: sizeLabel(cellWidth, cellHeight) },
          ...(layout ? [{ label: 'Sheet size', value: sizeLabel(layout.width, layout.height) }] : []),
          { label: 'Video length', value: formatTime(info.duration, 0) },
        ],
      }
    } catch (error) {
      if (signal?.aborted) return {}
      return { error: friendlyError(error) }
    } finally {
      opened?.input.dispose()
    }
  },
}

// ── Video to GIF ──────────────────────────────────────────────────────────────

function pixels(canvas, width, height) {
  return canvas.getContext('2d').getImageData(0, 0, width, height).data
}

export const videoToGif = {
  accept: VIDEO_ACCEPT,
  dropLabel: 'Drop a video to turn into a GIF',
  actionLabel: 'Make GIF',
  options: [
    { key: 'start', label: 'Start at', type: 'text', default: '0:00', placeholder: '0:00', help: 'Like 1:23.5 or 83.5 (seconds).' },
    { key: 'length', label: 'Length', type: 'number', default: 5, min: 0.1, max: 60, step: 0.5, unit: 'seconds' },
    {
      key: 'fps', label: 'Frames per second', type: 'select', default: '12',
      choices: [
        { value: '5', label: '5 (smallest file)' },
        { value: '8', label: '8' },
        { value: '10', label: '10' },
        { value: '12', label: '12' },
        { value: '15', label: '15 (smooth)' },
        { value: '20', label: '20' },
        { value: '25', label: '25 (smoothest, largest)' },
      ],
    },
    {
      key: 'width', label: 'Width', type: 'select', default: '480',
      choices: [...['240', '320', '400', '480', '640', '800'].map(w => ({ value: w, label: `${w} pixels` })), { value: 'original', label: `Original width (at most ${MAX_GIF_WIDTH} pixels)` }],
      help: 'The height follows the video’s shape. Videos are never enlarged.',
    },
    {
      key: 'speed', label: 'Playback speed', type: 'select', default: '1',
      choices: [{ value: '0.5', label: 'Half speed' }, { value: '1', label: 'Normal' }, { value: '1.5', label: '1.5×' }, { value: '2', label: 'Double speed' }],
    },
    {
      key: 'colors', label: 'Colours', type: 'select', default: '256',
      choices: [{ value: '256', label: '256 (best)' }, { value: '128', label: '128' }, { value: '64', label: '64' }, { value: '32', label: '32 (smallest)' }],
    },
    {
      key: 'palette', label: 'Palette', type: 'select', default: 'shared',
      choices: [
        { value: 'shared', label: 'One palette for all frames (steadier colours)' },
        { value: 'frame', label: 'A palette per frame (truer colours, larger)' },
      ],
    },
    { key: 'loop', label: 'Loop forever', type: 'toggle', default: true },
  ],
  notes: [
    'GIF is an old format: a 5-second, 480-pixel GIF is often several megabytes. Fewer colours, a smaller width or fewer frames per second make it smaller.',
    'At most 450 frames (for example 30 seconds at 15 frames per second).',
    PRIVATE,
    decodeNote(),
  ].filter(Boolean),
  async run(files, options, { progress, signal } = {}) {
    const file = files[0]
    if (!file) return { error: 'Add a video file.' }
    let opened = null
    try {
      progress?.(0, 'Reading the video')
      opened = await openForFrames(file)
      const { info } = opened
      const start = timeOption(options.start, 'start', 0)
      if (start.error) return { error: start.error }
      const fps = Number(options.fps) || 12
      const plan = gifPlan({
        start: start.value, length: Number(options.length), duration: info.duration, fps, speed: Number(options.speed) || 1,
        width: options.width === 'original' ? Math.min(info.video.width, MAX_GIF_WIDTH) : Number(options.width), sourceWidth: info.video.width, sourceHeight: info.video.height,
      })
      if (plan.error) return { error: plan.error }
      const colors = Number(options.colors) || 256
      const sink = new CanvasSink(info.video.track, { width: plan.width, height: plan.height, fit: 'fill' })
      let palette = null
      if (options.palette !== 'frame') {
        progress?.(0.02, 'Choosing colours')
        const samples = []
        for await (const wrapped of sink.canvasesAtTimestamps(clampTimes(evenlySpacedTimes(start.value, plan.end, Math.min(8, plan.frames)), info.firstTimestamp))) {
          if (signal?.aborted) return {}
          // Keep only a sample of each frame's pixels, so big frames do not pile up in memory.
          if (wrapped) samples.push(samplePixels(pixels(wrapped.canvas, plan.width, plan.height), PALETTE_SAMPLE_PIXELS / 8))
        }
        if (samples.length) palette = samplePalette(samples, colors)
      }
      const writer = createGifWriter({ width: plan.width, height: plan.height, colors, palette, loop: options.loop })
      let index = 0
      for await (const wrapped of sink.canvasesAtTimestamps(clampTimes(plan.times, info.firstTimestamp))) {
        if (signal?.aborted) return {}
        const delay = plan.delays[index]
        index++
        if (!wrapped) continue
        writer.add(pixels(wrapped.canvas, plan.width, plan.height), delay)
        progress?.(0.05 + 0.93 * index / plan.frames, `Frame ${index} of ${plan.frames}`)
        await pause() // let the page repaint and the Stop button work between frames
      }
      if (!writer.frames) return { error: 'No frames could be read from that part of the video.' }
      const bytes = writer.finish()
      const shown = (plan.end - start.value) / (Number(options.speed) || 1)
      return {
        outputs: [{ name: `${stemOf(file.name)}.gif`, data: bytes, type: 'image/gif' }],
        stats: [
          { label: 'Frames', value: String(writer.frames) },
          { label: 'Size', value: sizeLabel(plan.width, plan.height) },
          { label: 'Plays for', value: `${Math.round(shown * 10) / 10} s` },
          { label: 'File size', value: formatBytes(bytes.length) },
        ],
        note: plan.end < start.value + Number(options.length) - 0.001 ? `The video ends at ${formatTime(info.duration)}, so the GIF is shorter than asked.` : undefined,
      }
    } catch (error) {
      if (signal?.aborted) return {}
      return { error: friendlyError(error) }
    } finally {
      opened?.input.dispose()
    }
  },
}
