// Add Border to Image and Round Image Corners (ImageOpTool specs).
// The geometry (border widths, corner radii) is plain numbers, tested in Node; draw()
// paints it on the canvas the shell provides.
import { clampNumber, fitRadii, roundedRect, formatOption, qualityOption, mimeOf, qualityOf } from './image-make-draw.js'

export const MAX_PX = 4000

const UNIT_CHOICES = [
  { value: 'px', label: 'Pixels' },
  { value: 'percent', label: 'Percent of the shorter side' },
]

/**
 * A length option in output pixels. Pixel values follow the preview scale (the shell shows a
 * smaller copy of big images), percentages follow the image itself, so the preview matches.
 */
export function lengthPx(value, unit, size, scale = 1) {
  if (unit === 'percent') return (Math.min(size.width, size.height) * clampNumber(value, 0, 50, 0)) / 100
  return clampNumber(value, 0, MAX_PX, 0) * scale
}

/** Border widths { top, right, bottom, left } in pixels for an image of `size`. */
export function borderWidths(size, o, scale = 1) {
  const px = value => Math.round(lengthPx(value, o.unit, size, scale))
  if (o.sides === 'custom') return { top: px(o.top), right: px(o.right), bottom: px(o.bottom), left: px(o.left) }
  const all = px(o.unit === 'percent' ? o.percent : o.size)
  // An instant-photo frame has a deeper bottom edge, about 3.5 times the sides.
  return { top: all, right: all, bottom: o.style === 'print' ? Math.round(all * 3.5) : all, left: all }
}

/** Output size, image position and corner radii of a bordered image. */
export function borderPlan(size, o, scale = 1) {
  const b = borderWidths(size, o, scale)
  const width = size.width + b.left + b.right
  const height = size.height + b.top + b.bottom
  const outer = (Math.min(width, height) * clampNumber(o.radius, 0, 50, 0)) / 100
  // Inner corners follow the outer curve, so the photo never pokes out of a rounded frame.
  const inner = [
    outer - Math.max(b.top, b.left), outer - Math.max(b.top, b.right),
    outer - Math.max(b.bottom, b.right), outer - Math.max(b.bottom, b.left),
  ].map(r => Math.max(0, r))
  return { width, height, borders: b, image: { x: b.left, y: b.top, w: size.width, h: size.height }, outer, inner }
}

export function drawBorder(ctx, source, plan, color) {
  ctx.save()
  if (plan.outer > 0) {
    ctx.beginPath()
    roundedRect(ctx, 0, 0, plan.width, plan.height, plan.outer)
    ctx.clip()
  }
  ctx.fillStyle = color
  ctx.fillRect(0, 0, plan.width, plan.height)
  const { x, y, w, h } = plan.image
  if (plan.inner.some(r => r > 0)) {
    ctx.beginPath()
    roundedRect(ctx, x, y, w, h, plan.inner)
    ctx.clip()
  }
  ctx.drawImage(source, x, y, w, h)
  ctx.restore()
}

const sideOption = (key, label) => ({
  key, label, type: 'number', default: 40, min: 0, max: MAX_PX, step: 1,
  show: v => v.sides === 'custom', help: key === 'top' ? 'In the unit chosen above.' : undefined,
})

export const imageBorder = {
  options: [
    { key: 'unit', label: 'Measure in', type: 'select', default: 'px', choices: UNIT_CHOICES },
    { key: 'sides', label: 'Sides', type: 'select', default: 'all', choices: [{ value: 'all', label: 'The same on every side' }, { value: 'custom', label: 'Set each side' }] },
    { key: 'size', label: 'Border width', type: 'number', default: 40, min: 0, max: MAX_PX, step: 1, unit: 'px', show: v => v.unit !== 'percent' && v.sides !== 'custom' },
    { key: 'percent', label: 'Border width', type: 'range', default: 4, min: 0, max: 50, step: 0.5, unit: '%', show: v => v.unit === 'percent' && v.sides !== 'custom' },
    sideOption('top', 'Top'),
    sideOption('right', 'Right'),
    sideOption('bottom', 'Bottom'),
    sideOption('left', 'Left'),
    {
      key: 'style', label: 'Style', type: 'select', default: 'plain', show: v => v.sides !== 'custom',
      choices: [{ value: 'plain', label: 'Even border' }, { value: 'print', label: 'Instant photo (deeper bottom edge)' }],
    },
    { key: 'color', label: 'Border colour', type: 'color', default: '#ffffff' },
    { key: 'radius', label: 'Round the outer corners', type: 'range', min: 0, max: 50, default: 0, unit: '%', help: 'Rounded frames are saved as PNG so the corners stay transparent.' },
  ],
  notes: 'Percentages are measured on the shorter side of each picture, so a batch of different sizes gets matching borders.',
  transform(size, o, { scale = 1 } = {}) {
    const plan = borderPlan(size, o, scale)
    return { width: plan.width, height: plan.height, draw: (ctx, source) => drawBorder(ctx, source, plan, o.color || '#ffffff') }
  },
  output: {
    type: o => (clampNumber(o.radius, 0, 50, 0) > 0 ? 'image/png' : 'keep'),
    suffix: '_border',
  },
}

const CORNER_SETS = {
  all: [1, 1, 1, 1], top: [1, 1, 0, 0], bottom: [0, 0, 1, 1], left: [1, 0, 0, 1], right: [0, 1, 1, 0],
  tl: [1, 0, 0, 0], tr: [0, 1, 0, 0], br: [0, 0, 1, 0], bl: [0, 0, 0, 1],
}

/** Corner radii [topLeft, topRight, bottomRight, bottomLeft] in pixels. */
export function cornerRadii(size, o, scale = 1) {
  const r = lengthPx(o.unit === 'percent' ? o.percent : o.radius, o.unit, size, scale)
  const mask = CORNER_SETS[o.corners] || CORNER_SETS.all
  return fitRadii(mask.map(m => m * r), size.width, size.height)
}

export function drawRounded(ctx, source, size, radii, fill) {
  ctx.save()
  if (fill) {
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, size.width, size.height)
  }
  ctx.beginPath()
  roundedRect(ctx, 0, 0, size.width, size.height, radii)
  ctx.clip()
  ctx.drawImage(source, 0, 0, size.width, size.height)
  ctx.restore()
}

export const roundCorners = {
  options: [
    { key: 'unit', label: 'Measure in', type: 'select', default: 'px', choices: UNIT_CHOICES },
    { key: 'radius', label: 'Corner radius', type: 'number', default: 40, min: 0, max: MAX_PX, step: 1, unit: 'px', show: v => v.unit !== 'percent' },
    { key: 'percent', label: 'Corner radius', type: 'range', default: 10, min: 0, max: 50, step: 0.5, unit: '%', show: v => v.unit === 'percent', help: '50% turns a square into a circle and a rectangle into a pill.' },
    {
      key: 'corners', label: 'Corners', type: 'select', default: 'all',
      choices: [
        { value: 'all', label: 'All four' },
        { value: 'top', label: 'Top two' },
        { value: 'bottom', label: 'Bottom two' },
        { value: 'left', label: 'Left two' },
        { value: 'right', label: 'Right two' },
        { value: 'tl', label: 'Top left only' },
        { value: 'tr', label: 'Top right only' },
        { value: 'br', label: 'Bottom right only' },
        { value: 'bl', label: 'Bottom left only' },
      ],
    },
    formatOption(['png', 'webp', 'jpeg']),
    { key: 'fill', label: 'Corner colour', type: 'color', default: '#ffffff', show: v => v.format === 'jpeg', help: 'JPEG has no transparency, so the cut-off corners get this colour.' },
    qualityOption,
  ],
  notes: 'PNG and WebP keep the cut-off corners transparent, so the picture sits neatly on any background.',
  transform(size, o, { scale = 1 } = {}) {
    const radii = cornerRadii(size, o, scale)
    const fill = o.format === 'jpeg' ? o.fill || '#ffffff' : null
    return { width: size.width, height: size.height, draw: (ctx, source) => drawRounded(ctx, source, size, radii, fill) }
  },
  output: {
    type: o => mimeOf(o.format),
    quality: o => qualityOf(o),
    background: o => o.fill || '#ffffff',
    suffix: '_rounded',
  },
}
