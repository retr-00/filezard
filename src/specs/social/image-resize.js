// Social Media Image Resizer (ImageOpTool spec) and its platform pages.
//
// One `transform` makes a photo an exact platform size: crop it to fill the frame (with a
// movable crop and zoom), fit all of it on a colour, or fit all of it on a blurred copy of
// itself. The profile-picture page can also cut a circle with transparent corners (PNG).
// The layout is plain numbers (tested in Node); drawPlan() paints it on a canvas.
import { preset } from '../util.js'
import { IMAGE_SIZES, SIZE_NOTES, CHECKED } from './platform-data.js'

export const PREVIEW_SIDE = 1200
export const MIN_SIDE = 16
export const MAX_SIDE = 4096

const clamp = (n, lo, hi, fallback = lo) => {
  const x = n === '' || n === null || typeof n === 'boolean' ? NaN : Number(n)
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback
}

/** The output size for a set of options. */
export function sizeFor(o) {
  if (o.size === 'custom') {
    return { width: Math.round(clamp(o.width, MIN_SIDE, MAX_SIDE, 1080)), height: Math.round(clamp(o.height, MIN_SIDE, MAX_SIDE, 1080)) }
  }
  const size = IMAGE_SIZES.find(s => s.value === o.size) || IMAGE_SIZES[0]
  return { width: size.width, height: size.height }
}

/** Blur radius in pixels, relative to the output so a preview looks like the download. */
export function blurRadius(width, height, amount) {
  return Math.max(1, Math.round((Math.min(width, height) * clamp(amount, 1, 100, 40)) / 500))
}

/**
 * Drawing steps for a source of size src in an output of size out:
 *   { type: 'fill', color }                  paint the whole frame
 *   { type: 'image', x, y, w, h, blur? }     draw the source there (blurred when blur is set)
 *   { type: 'circle' }                        keep only the circle inside the frame
 */
export function layoutImage(src, out, o) {
  const W = out.width
  const H = out.height
  const w = Math.max(1, src.width)
  const h = Math.max(1, src.height)
  // The frame starts white (or the chosen colour): downloads are JPEG, which has no
  // transparency, so the preview then matches the file. A circle cut still clears the corners.
  const ops = [{ type: 'fill', color: (o.fit === 'contain' && o.background) || '#ffffff' }]
  if (o.fit === 'contain' || o.fit === 'blur') {
    if (o.fit === 'blur') {
      // A copy that covers the frame plus a margin, so the blur does not fade at the edges.
      const radius = blurRadius(W, H, o.blur)
      const margin = radius * 2
      const s = Math.max((W + 2 * margin) / w, (H + 2 * margin) / h)
      ops.push({ type: 'image', x: (W - w * s) / 2, y: (H - h * s) / 2, w: w * s, h: h * s, blur: radius })
    }
    const s = Math.min(W / w, H / h)
    ops.push({ type: 'image', x: (W - w * s) / 2, y: (H - h * s) / 2, w: w * s, h: h * s })
  } else {
    const s = Math.max(W / w, H / h) * clamp(o.zoom, 100, 300, 100) / 100
    const fx = clamp(o.focusX, 0, 100, 50) / 100
    const fy = clamp(o.focusY, 0, 100, 50) / 100
    // "+ 0" turns -0 (from a 0 % crop position) into 0.
    ops.push({ type: 'image', x: (W - w * s) * fx + 0, y: (H - h * s) * fy + 0, w: w * s, h: h * s })
  }
  if (o.shape === 'circle') ops.push({ type: 'circle' })
  return ops
}

/**
 * The full plan: the output size and its drawing steps. While previewing (scale < 1)
 * the output is drawn at most PREVIEW_SIDE pixels wide or tall, with the same layout.
 */
export function planImage(src, o, { scale = 1 } = {}) {
  const target = sizeFor(o)
  const k = scale < 1 ? Math.min(1, PREVIEW_SIDE / Math.max(target.width, target.height)) : 1
  const out = { width: Math.max(1, Math.round(target.width * k)), height: Math.max(1, Math.round(target.height * k)) }
  return { ...out, ops: layoutImage(src, out, o) }
}

let filterSupport

/**
 * Whether ctx.filter really blurs in this browser (some ignore it). Checked once by
 * blurring a small square and looking for colour outside it.
 */
export function canvasFilterWorks(ctx) {
  if (filterSupport !== undefined) return filterSupport
  filterSupport = false
  try {
    if (typeof ctx.filter !== 'string') return filterSupport
    const doc = ctx.canvas?.ownerDocument || globalThis.document
    const probe = doc.createElement('canvas')
    probe.width = 16
    probe.height = 16
    const p = probe.getContext('2d', { willReadFrequently: true })
    p.filter = 'blur(2px)'
    p.fillStyle = '#000'
    p.fillRect(6, 6, 4, 4)
    filterSupport = p.getImageData(3, 8, 1, 1).data[3] > 0
  } catch {
    filterSupport = false
  }
  return filterSupport
}

function drawBlurred(ctx, source, op, useFilter, scale) {
  if (useFilter) {
    ctx.save()
    // ctx.scale() does not shrink filter lengths, so a shrunk preview needs a smaller radius.
    ctx.filter = `blur(${op.blur * scale}px)`
    ctx.drawImage(source, op.x, op.y, op.w, op.h)
    ctx.restore()
    return
  }
  // Without canvas filters: shrink the picture a lot, then stretch it back smoothly.
  const doc = source.ownerDocument || globalThis.document
  const small = doc.createElement('canvas')
  const factor = Math.max(2, op.blur / 2)
  small.width = Math.max(1, Math.round(op.w / factor))
  small.height = Math.max(1, Math.round(op.h / factor))
  const sctx = small.getContext('2d')
  sctx.imageSmoothingEnabled = true
  sctx.imageSmoothingQuality = 'high'
  sctx.drawImage(source, 0, 0, small.width, small.height)
  ctx.drawImage(small, op.x, op.y, op.w, op.h)
}

/**
 * Paints a plan. `blurFilter` defaults to a one-time check of the browser. `scale` is the
 * shell's drawInfo.scale: below 1 when it has already called ctx.scale() to shrink a preview.
 */
export function drawPlan(ctx, source, plan, { blurFilter, scale = 1 } = {}) {
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  for (const op of plan.ops) {
    if (op.type === 'fill') {
      ctx.fillStyle = op.color
      ctx.fillRect(0, 0, plan.width, plan.height)
    } else if (op.type === 'image') {
      if (op.blur) drawBlurred(ctx, source, op, blurFilter ?? canvasFilterWorks(ctx), scale)
      else ctx.drawImage(source, op.x, op.y, op.w, op.h)
    } else if (op.type === 'circle') {
      ctx.save()
      ctx.globalCompositeOperation = 'destination-in'
      ctx.beginPath()
      ctx.ellipse(plan.width / 2, plan.height / 2, plan.width / 2, plan.height / 2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }
}

const toChoice = size => ({ value: size.value, label: size.label })

const FITS = [
  { value: 'cover', label: 'Crop to fill the frame' },
  { value: 'contain', label: 'Show all of it on a colour' },
  { value: 'blur', label: 'Show all of it on a blurred copy' },
]

// Every option; the pages below pick what they show.
const engine = {
  options: [
    {
      key: 'size', label: 'Size', type: 'select', default: IMAGE_SIZES[0].value, wide: true,
      choices: [...IMAGE_SIZES.map(toChoice), { value: 'custom', label: 'Custom size' }],
      help: `Sizes from each platform’s help pages, checked ${CHECKED}. Platforms change them.`,
    },
    { key: 'width', label: 'Width', type: 'number', default: 1080, min: MIN_SIDE, max: MAX_SIDE, step: 1, unit: 'px', show: v => v.size === 'custom' },
    { key: 'height', label: 'Height', type: 'number', default: 1080, min: MIN_SIDE, max: MAX_SIDE, step: 1, unit: 'px', show: v => v.size === 'custom' },
    { key: 'fit', label: 'Fit', type: 'select', default: 'cover', choices: FITS },
    { key: 'focusX', label: 'Crop position, left to right', type: 'range', min: 0, max: 100, default: 50, unit: '%', show: v => v.fit === 'cover' },
    { key: 'focusY', label: 'Crop position, top to bottom', type: 'range', min: 0, max: 100, default: 50, unit: '%', show: v => v.fit === 'cover' },
    { key: 'zoom', label: 'Zoom', type: 'range', min: 100, max: 300, default: 100, unit: '%', show: v => v.fit === 'cover' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff', show: v => v.fit === 'contain' },
    { key: 'blur', label: 'Background blur', type: 'range', min: 5, max: 100, default: 40, show: v => v.fit === 'blur' },
    {
      key: 'shape', label: 'Shape', type: 'select', default: 'square', choices: [
        { value: 'square', label: 'Square (apps round it for you)' },
        { value: 'circle', label: 'Circle with transparent corners' },
      ],
    },
  ],
  transform(size, options, info) {
    const plan = planImage(size, options, info)
    return { width: plan.width, height: plan.height, draw: (ctx, source, drawInfo) => drawPlan(ctx, source, plan, { scale: drawInfo?.scale ?? 1 }) }
  },
  // JPEG: every platform accepts it, and it keeps big frames under upload limits (a 2560 × 1440
  // PNG photo can pass YouTube's 6 MB). Transparent areas become white. Enlarging adds no detail.
  output: { type: 'image/jpeg', quality: 0.92, suffix: '_social' },
}

/** Every platform size plus a custom size. */
export const socialImageResizer = preset(engine, { hide: ['shape'] })

/** A page for one platform: only its sizes, with its own advice. */
function platformPage(group, { suffix, output, defaults = {}, circle = false } = {}) {
  const sizes = IMAGE_SIZES.filter(size => size.groups.includes(group))
  if (!sizes.length) throw new Error(`No sizes for "${group}"`)
  const note = `${SIZE_NOTES[group]} Checked ${CHECKED}; platforms change sizes.`
  const single = sizes.length === 1
  const options = engine.options.map(option => {
    if (option.key === 'size') return { ...option, choices: sizes.map(toChoice), default: sizes[0].value, help: note }
    if (option.key === 'fit' && single) return { ...option, help: note }
    return option
  })
  return preset({ ...engine, options }, {
    fixed: single ? { size: sizes[0].value } : {},
    hide: ['width', 'height', ...(circle ? [] : ['shape'])],
    defaults,
    output: { ...engine.output, ...output, suffix },
  })
}

export const instagramPostResizer = platformPage('instagram-post', { suffix: '_instagram' })
export const instagramStoryResizer = platformPage('story', { suffix: '_story', defaults: { fit: 'blur' } })
export const xPostImageResizer = platformPage('x-post', { suffix: '_x' })
export const xHeaderResizer = platformPage('x-header', { suffix: '_x-header' })
export const linkedinPostImageResizer = platformPage('linkedin-post', { suffix: '_linkedin' })
export const linkedinBannerResizer = platformPage('linkedin-banner', { suffix: '_linkedin-banner' })
export const youtubeThumbnailResizer = platformPage('youtube-thumbnail', { suffix: '_thumbnail' })
export const youtubeBannerResizer = platformPage('youtube-banner', { suffix: '_banner' })
// PNG so the corners of a round picture stay transparent (at 400 × 400 or 800 × 800 a PNG
// photo usually stays under X's 2 MB profile limit).
export const profilePictureCropper = platformPage('profile', { suffix: '_profile', circle: true, output: { type: 'image/png', quality: undefined } })
