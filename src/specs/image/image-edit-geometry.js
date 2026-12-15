// Geometry (ImageOpTool specs): Image Transform (quarter turns, any angle, flips, scale and
// skew), Batch Rotate (a preset of it) and Batch Crop. The layout is plain numbers tested
// in Node. draw() uses only save/translate/transform/restore, never setTransform, because
// the shell may already have scaled the context to draw a smaller preview. Pixel values
// (crop sizes and margins) are multiplied by info.scale, since a preview gets a downscaled
// copy of the picture.
import { preset } from '../util.js'
import { clamp, num, hexColor } from './image-edit-pixels.js'

/** Browsers refuse canvases larger than this on a side. */
export const MAX_SIDE = 16384
/** ...and many refuse (or run out of memory) well before this many pixels. */
export const MAX_PIXELS = 100_000_000

const scaleOf = info => (info && info.scale > 0 ? info.scale : 1)

/** cos and sin of an angle in degrees, exact for multiples of 90°. */
export function cosSin(degrees) {
  const d = ((degrees % 360) + 360) % 360
  if (d === 0) return [1, 0]
  if (d === 90) return [0, 1]
  if (d === 180) return [-1, 0]
  if (d === 270) return [0, -1]
  const t = (d * Math.PI) / 180
  return [Math.cos(t), Math.sin(t)]
}

/** m2 after m1, for canvas-style matrices [a, b, c, d]: (x, y) → (a x + c y, b x + d y). */
export function multiply(m2, m1) {
  return [
    m2[0] * m1[0] + m2[2] * m1[1],
    m2[1] * m1[0] + m2[3] * m1[1],
    m2[0] * m1[2] + m2[2] * m1[3],
    m2[1] * m1[2] + m2[3] * m1[3],
  ]
}

/** The 2 × 2 matrix of a transform: flip, then scale, then skew, then rotate (clockwise on screen). */
export function transformMatrix({ turn = 0, angle = 0, flip = 'none', scale = 1, skewX = 0, skewY = 0 } = {}) {
  const fx = flip === 'horizontal' || flip === 'both' ? -1 : 1
  const fy = flip === 'vertical' || flip === 'both' ? -1 : 1
  let m = [fx * scale, 0, 0, fy * scale]
  if (skewX || skewY) m = multiply([1, Math.tan((skewY * Math.PI) / 180), Math.tan((skewX * Math.PI) / 180), 1], m)
  const [cos, sin] = cosSin(Number(turn) + angle)
  return multiply([cos, sin, -sin, cos], m).map(v => (Object.is(v, -0) ? 0 : v))
}

/** Width and height of a w × h rectangle after the matrix (its bounding box). */
export function transformedSize(width, height, [a, b, c, d]) {
  const xs = [-1, 1].flatMap(sx => [-1, 1].map(sy => (a * sx * width + c * sy * height) / 2))
  const ys = [-1, 1].flatMap(sx => [-1, 1].map(sy => (b * sx * width + d * sy * height) / 2))
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

/** Throws a plain-words error when a result would be too large for the browser. */
export function checkOutputSize(width, height) {
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new Error(`The result would be ${Math.round(width).toLocaleString('en-US')} × ${Math.round(height).toLocaleString('en-US')} pixels, more than a browser can draw. Lower the scale or the skew.`)
  }
}

/** Values of the transform options as numbers, from the shell's (or raw) values. */
export function transformValues(o) {
  return {
    turn: [0, 90, 180, 270].includes(Number(o.turn)) ? Number(o.turn) : 0,
    angle: num(o.angle, 0, -45, 45),
    flip: o.flip,
    scale: num(o.scale, 100, 10, 400) / 100,
    skewX: num(o.skewX, 0, -60, 60),
    skewY: num(o.skewY, 0, -60, 60),
  }
}

/** Whether the result has empty corners (filled with the background, or left transparent). */
export function exposesCorners(o) {
  const v = transformValues(o)
  return v.angle !== 0 || v.skewX !== 0 || v.skewY !== 0 || (o.fit === 'crop' && (v.turn === 90 || v.turn === 270))
}

/** The output size and drawing steps for a source of `size`. */
export function planTransform(size, o) {
  const v = transformValues(o)
  const m = transformMatrix(v)
  const box = transformedSize(size.width, size.height, m)
  const width = o.fit === 'crop' ? Math.max(1, Math.round(size.width * v.scale)) : Math.max(1, Math.ceil(box.width - 1e-6))
  const height = o.fit === 'crop' ? Math.max(1, Math.round(size.height * v.scale)) : Math.max(1, Math.ceil(box.height - 1e-6))
  const fill = o.background === 'color' ? hexColor(o.color) : null
  return { width, height, matrix: m, fill, source: { width: size.width, height: size.height } }
}

/** Paints a plan: the optional background, then the picture through the matrix, centred. */
export function drawTransform(ctx, source, plan) {
  if (plan.fill) {
    ctx.fillStyle = plan.fill
    ctx.fillRect(0, 0, plan.width, plan.height)
  }
  const [a, b, c, d] = plan.matrix
  ctx.save()
  ctx.translate(plan.width / 2, plan.height / 2)
  ctx.transform(a, b, c, d, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, -plan.source.width / 2, -plan.source.height / 2, plan.source.width, plan.source.height)
  ctx.restore()
}

const TURNS = [
  { value: 0, label: 'No turn' },
  { value: 90, label: '90° clockwise' },
  { value: 180, label: '180° (upside down)' },
  { value: 270, label: '90° anticlockwise' },
]

export const imageTransform = {
  options: [
    { key: 'turn', label: 'Rotate', type: 'select', default: 0, choices: TURNS },
    { key: 'angle', label: 'Fine rotation', type: 'range', min: -45, max: 45, step: 0.5, default: 0, unit: '°', help: 'Straighten a tilted photo. Positive values turn clockwise.' },
    {
      key: 'flip', label: 'Flip', type: 'select', default: 'none',
      choices: [
        { value: 'none', label: 'No flip' },
        { value: 'horizontal', label: 'Mirror left to right' },
        { value: 'vertical', label: 'Flip upside down' },
        { value: 'both', label: 'Both' },
      ],
    },
    { key: 'scale', label: 'Scale', type: 'range', min: 10, max: 400, default: 100, unit: '%', help: 'Enlarging makes a bigger file but cannot add detail.' },
    { key: 'skewX', label: 'Skew sideways', type: 'range', min: -60, max: 60, default: 0, unit: '°' },
    { key: 'skewY', label: 'Skew up or down', type: 'range', min: -60, max: 60, default: 0, unit: '°' },
    {
      key: 'fit', label: 'Canvas', type: 'select', default: 'expand',
      choices: [
        { value: 'expand', label: 'Grow to fit the whole picture' },
        { value: 'crop', label: 'Keep the picture’s size, cutting off what sticks out' },
      ],
    },
    {
      key: 'background', label: 'Empty corners', type: 'select', default: 'transparent',
      choices: [{ value: 'transparent', label: 'Transparent (saved as PNG)' }, { value: 'color', label: 'Fill with a colour' }],
      help: 'Turning by an angle or skewing leaves corners that the picture does not cover.',
    },
    { key: 'color', label: 'Corner colour', type: 'color', default: '#ffffff', show: v => v.background === 'color' },
  ],
  transform(size, o, info) {
    const plan = planTransform(size, o)
    // Checked at full size, so a result too big to save is refused in the preview already.
    const s = scaleOf(info)
    checkOutputSize(plan.width / s, plan.height / s)
    return { width: plan.width, height: plan.height, draw: (ctx, source) => drawTransform(ctx, source, plan) }
  },
  output: {
    type: o => (o.background !== 'color' && exposesCorners(o) ? 'image/png' : 'keep'),
    background: o => (o.background === 'color' ? hexColor(o.color) : '#ffffff'),
    suffix: '_transformed',
  },
}

export const batchRotateImages = preset(imageTransform, {
  defaults: { turn: 90 },
  hide: ['scale', 'skewX', 'skewY'],
  notes: 'Every image gets the same turn and flip. Most photos already show the right way up, because browsers read the camera’s orientation tag when they open them.',
  output: { ...imageTransform.output, suffix: '_rotated' },
})

// ── Batch crop ──────────────────────────────────────────────────────────────

export const ANCHORS = {
  center: [0.5, 0.5], top: [0.5, 0], bottom: [0.5, 1], left: [0, 0.5], right: [1, 0.5],
  'top-left': [0, 0], 'top-right': [1, 0], 'bottom-left': [0, 1], 'bottom-right': [1, 1],
}

export const RATIOS = ['1:1', '4:3', '3:2', '16:9', '5:4', '4:5', '3:4', '2:3', '9:16', '21:9']

/** Width ÷ height for a ratio option ('16:9', or 'custom' with ratioW and ratioH). */
export function ratioOf(o) {
  if (o.ratio === 'custom') return num(o.ratioW, 4, 0.01, 10000) / num(o.ratioH, 3, 0.01, 10000)
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(o.ratio))
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : 1
}

/**
 * The crop rectangle (whole pixels, inside the picture) for a picture of `size`.
 * `scale` converts pixel options of the full-size image to the (preview) size given.
 */
export function cropRect(size, o, scale = 1) {
  const W = size.width
  const H = size.height
  const [ax, ay] = ANCHORS[o.anchor] || ANCHORS.center
  let x
  let y
  let w
  let h
  if (o.mode === 'margins') {
    const unit = o.unit === 'px' ? scale : null
    const side = (value, length) => (unit ? num(value, 0, 0, 100000) * unit : (num(value, 0, 0, 100) / 100) * length)
    x = side(o.left, W)
    y = side(o.top, H)
    w = W - x - side(o.right, W)
    h = H - y - side(o.bottom, H)
    if (w < 1) { x = clamp(x, 0, W - 1); w = 1 }
    if (h < 1) { y = clamp(y, 0, H - 1); h = 1 }
  } else {
    if (o.mode === 'size') {
      w = Math.min(W, num(o.width, 1080, 1, MAX_SIDE) * scale)
      h = Math.min(H, num(o.height, 1080, 1, MAX_SIDE) * scale)
    } else {
      const r = ratioOf(o)
      if (W / H > r) { h = H; w = H * r } else { w = W; h = W / r }
    }
    x = (W - w) * ax
    y = (H - h) * ay
  }
  const rx = clamp(Math.round(x), 0, W - 1)
  const ry = clamp(Math.round(y), 0, H - 1)
  return {
    x: rx,
    y: ry,
    w: clamp(Math.round(w), 1, W - rx),
    h: clamp(Math.round(h), 1, H - ry),
  }
}

const ANCHOR_CHOICES = [
  { value: 'center', label: 'Centre' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' }, { value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' },
]

const marginOption = (key, label) => ({ key, label, type: 'number', min: 0, max: 100000, default: 0, show: v => v.mode === 'margins' })

export const batchCropImages = {
  options: [
    {
      key: 'mode', label: 'Crop by', type: 'select', default: 'ratio',
      choices: [
        { value: 'ratio', label: 'Aspect ratio' },
        { value: 'size', label: 'Exact size in pixels' },
        { value: 'margins', label: 'Trimming the edges' },
      ],
    },
    {
      key: 'ratio', label: 'Aspect ratio', type: 'select', default: '1:1', show: v => v.mode === 'ratio',
      choices: [...RATIOS.map(r => ({ value: r, label: r === '1:1' ? '1:1 (square)' : r })), { value: 'custom', label: 'Custom' }],
    },
    { key: 'ratioW', label: 'Ratio width', type: 'number', min: 0.01, max: 10000, default: 4, show: v => v.mode === 'ratio' && v.ratio === 'custom' },
    { key: 'ratioH', label: 'Ratio height', type: 'number', min: 0.01, max: 10000, default: 3, show: v => v.mode === 'ratio' && v.ratio === 'custom' },
    { key: 'width', label: 'Width', type: 'number', min: 1, max: MAX_SIDE, step: 1, default: 1080, unit: 'px', show: v => v.mode === 'size', help: 'Smaller images keep their full width.' },
    { key: 'height', label: 'Height', type: 'number', min: 1, max: MAX_SIDE, step: 1, default: 1080, unit: 'px', show: v => v.mode === 'size', help: 'Smaller images keep their full height.' },
    {
      key: 'unit', label: 'Trim in', type: 'select', default: 'percent', show: v => v.mode === 'margins',
      choices: [{ value: 'percent', label: 'Percent of each side' }, { value: 'px', label: 'Pixels' }],
    },
    marginOption('top', 'Top'),
    marginOption('right', 'Right'),
    marginOption('bottom', 'Bottom'),
    marginOption('left', 'Left'),
    { key: 'anchor', label: 'Keep the part at the', type: 'select', default: 'center', choices: ANCHOR_CHOICES, show: v => v.mode !== 'margins' },
  ],
  notes: 'Every image is cut the same way, measured on its own size. Nothing is resized, so the pixels you keep are untouched.',
  transform(size, o, info) {
    const r = cropRect(size, o, scaleOf(info))
    return { width: r.w, height: r.h, draw: (ctx, source) => ctx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h) }
  },
  output: { type: 'keep', suffix: '_cropped' },
}
