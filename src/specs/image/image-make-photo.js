// Photo Editor (ImageOpTool spec).
// transform(): rotate in quarter turns, mirror, straighten (with the zoom that hides the
// empty corners) and crop to a shape. apply(): light, colour, a finishing look, vignette,
// grain and sharpening on the pixels. Both are plain maths, tested in Node.
import { clampNumber, formatOption, qualityOption, mimeOf, qualityOf } from './image-make-draw.js'

export const ASPECTS = {
  original: null, '1:1': 1, '4:5': 4 / 5, '3:4': 3 / 4, '2:3': 2 / 3, '9:16': 9 / 16,
  '5:4': 5 / 4, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9,
}

const ASPECT_LABELS = {
  original: 'Original shape', '1:1': 'Square (1:1)', '4:5': 'Portrait 4:5', '3:4': 'Portrait 3:4', '2:3': 'Portrait 2:3',
  '9:16': 'Tall 9:16 (stories)', '5:4': 'Landscape 5:4', '4:3': 'Landscape 4:3', '3:2': 'Landscape 3:2', '16:9': 'Wide 16:9',
}

/**
 * Geometry of an edit: the picture turned by `quarter` quarter turns is rw × rh; it is then
 * mirrored, straightened by `angle` (radians) with `zoom` so no empty corners show, and
 * `crop` (in the rw × rh frame) is cut out. The output is crop.w × crop.h.
 */
export function photoGeometry(size, o) {
  const quarter = ((Math.round(clampNumber(o.rotate, 0, 270, 0) / 90) % 4) + 4) % 4
  const rw = quarter % 2 ? size.height : size.width
  const rh = quarter % 2 ? size.width : size.height
  const angle = (clampNumber(o.straighten, -45, 45, 0) * Math.PI) / 180
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  const zoom = cos + Math.max(rw / rh, rh / rw) * sin
  const ratio = ASPECTS[o.aspect] ?? null
  let cw = rw
  let ch = rh
  if (ratio) {
    if (rw / rh > ratio) cw = rh * ratio
    else ch = rw / ratio
  }
  const cropZoom = clampNumber(o.cropZoom, 100, 400, 100) / 100
  cw = Math.max(1, Math.round(cw / cropZoom))
  ch = Math.max(1, Math.round(ch / cropZoom))
  const fx = clampNumber(o.focusX, 0, 100, 50) / 100
  const fy = clampNumber(o.focusY, 0, 100, 50) / 100
  return {
    quarter, rw, rh, angle, zoom, flipX: Boolean(o.flipX), flipY: Boolean(o.flipY),
    crop: { x: (rw - cw) * fx, y: (rh - ch) * fy, w: cw, h: ch },
    width: cw, height: ch,
  }
}

export function drawPhoto(ctx, source, size, g) {
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(-g.crop.x, -g.crop.y)
  ctx.translate(g.rw / 2, g.rh / 2)
  if (g.angle) {
    ctx.rotate(g.angle)
    ctx.scale(g.zoom, g.zoom)
  }
  ctx.scale(g.flipX ? -1 : 1, g.flipY ? -1 : 1)
  ctx.rotate((g.quarter * Math.PI) / 2)
  ctx.drawImage(source, -size.width / 2, -size.height / 2, size.width, size.height)
  ctx.restore()
}

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x)
const clamp255 = x => (x < 0 ? 0 : x > 255 ? 255 : x)

/**
 * Tone curve as 256 values (0–255): exposure (±2 stops), brightness (midtones), contrast,
 * shadows and highlights. Black and white stay put for brightness, shadows and highlights.
 */
export function toneCurve(o) {
  const gain = 2 ** (clampNumber(o.exposure, -100, 100, 0) / 50)
  const gamma = 2 ** (-clampNumber(o.brightness, -100, 100, 0) / 100)
  const c = clampNumber(o.contrast, -100, 100, 0) * 1.275
  const factor = (259 * (c + 255)) / (255 * (259 - c))
  const shadows = clampNumber(o.shadows, -100, 100, 0) / 100
  const highlights = clampNumber(o.highlights, -100, 100, 0) / 100
  const lut = new Float32Array(256)
  for (let v = 0; v < 256; v++) {
    let x = clamp01((v / 255) * gain)
    x = x ** gamma
    x = clamp01((x - 0.5) * factor + 0.5)
    // Bumps that are zero at black and white: shadows peak near a third, highlights near two thirds.
    x += shadows * 1.5 * x * (1 - x) * (1 - x)
    x += highlights * 1.5 * x * x * (1 - x)
    lut[v] = clamp01(x) * 255
  }
  return lut
}

export const LOOKS = {
  none: { label: 'None' },
  vivid: { label: 'Vivid', sat: 1.3, contrast: 1.1 },
  warm: { label: 'Warm', gains: [1.08, 1, 0.9], sat: 1.05 },
  cool: { label: 'Cool', gains: [0.92, 1, 1.08] },
  vintage: { label: 'Vintage', sepia: 0.35, fade: 0.1, sat: 0.85, gains: [1.05, 1, 0.92] },
  matte: { label: 'Matte (faded)', fade: 0.16, roll: 0.05, sat: 0.85 },
  dramatic: { label: 'Dramatic', contrast: 1.35, sat: 0.8 },
  bw: { label: 'Black and white', gray: true, contrast: 1.1 },
  noir: { label: 'Noir (hard black and white)', gray: true, contrast: 1.45 },
  sepia: { label: 'Sepia', sepia: 1 },
}

/** Applies a look to one pixel; returns [r, g, b] (0–255, unclamped). */
export function lookPixel(look, r, g, b) {
  if (look.gains) { r *= look.gains[0]; g *= look.gains[1]; b *= look.gains[2] }
  if (look.gray) {
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = y; g = y; b = y
  }
  if (look.sepia) {
    const a = look.sepia
    const sr = 0.393 * r + 0.769 * g + 0.189 * b
    const sg = 0.349 * r + 0.686 * g + 0.168 * b
    const sb = 0.272 * r + 0.534 * g + 0.131 * b
    r += (sr - r) * a; g += (sg - g) * a; b += (sb - b) * a
  }
  if (look.sat !== undefined) {
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = y + (r - y) * look.sat; g = y + (g - y) * look.sat; b = y + (b - y) * look.sat
  }
  if (look.contrast !== undefined) {
    r = (r - 128) * look.contrast + 128; g = (g - 128) * look.contrast + 128; b = (b - 128) * look.contrast + 128
  }
  if (look.fade) {
    const lift = look.fade * 255
    const span = 1 - look.fade - (look.roll || 0)
    r = lift + clamp255(r) * span; g = lift + clamp255(g) * span; b = lift + clamp255(b) * span
  }
  return [r, g, b]
}

/** A repeatable pseudo-random value in [0, 1) for a pixel position (film grain). */
export function grainAt(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** Sharpens RGB in place with an unsharp mask over the 3 × 3 neighbourhood. */
export function sharpen(imageData, amount) {
  if (!(amount > 0)) return imageData
  const { data, width, height } = imageData
  const src = new Uint8ClampedArray(data)
  const row = width * 4
  for (let y = 0; y < height; y++) {
    const up = y > 0 ? -row : 0
    const down = y < height - 1 ? row : 0
    for (let x = 0; x < width; x++) {
      const i = y * row + x * 4
      const left = x > 0 ? -4 : 0
      const right = x < width - 1 ? 4 : 0
      for (let c = 0; c < 3; c++) {
        const k = i + c
        const blur = (src[k + up + left] + src[k + up] + src[k + up + right] + src[k + left] + src[k] + src[k + right] +
          src[k + down + left] + src[k + down] + src[k + down + right]) / 9
        data[k] = src[k] + (src[k] - blur) * amount
      }
    }
  }
  return imageData
}

const isNeutral = o => ['exposure', 'brightness', 'contrast', 'shadows', 'highlights', 'saturation', 'vibrance', 'warmth', 'tint', 'vignette', 'grain', 'sharpen']
  .every(key => !clampNumber(o[key], -100, 100, 0)) && (!o.look || o.look === 'none')

/** Light, colour, look, vignette, grain and sharpening, in place on { data, width, height }. */
export function adjustPhoto(imageData, o, { scale = 1 } = {}) {
  if (isNeutral(o)) return imageData
  const { data, width, height } = imageData
  const tone = toneCurve(o)
  const warmth = clampNumber(o.warmth, -100, 100, 0) / 100
  const tint = clampNumber(o.tint, -100, 100, 0) / 100
  const gains = [1 + 0.2 * warmth, 1 - 0.15 * tint, 1 - 0.2 * warmth]
  const lutR = new Float32Array(256)
  const lutG = new Float32Array(256)
  const lutB = new Float32Array(256)
  for (let v = 0; v < 256; v++) {
    lutR[v] = tone[v] * gains[0]
    lutG[v] = tone[v] * gains[1]
    lutB[v] = tone[v] * gains[2]
  }
  const sat = 1 + clampNumber(o.saturation, -100, 100, 0) / 100
  const vib = clampNumber(o.vibrance, -100, 100, 0) / 100
  const look = LOOKS[o.look] && o.look !== 'none' ? LOOKS[o.look] : null
  const vignette = clampNumber(o.vignette, 0, 100, 0) / 100
  const grain = clampNumber(o.grain, 0, 100, 0) / 100
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2
  const k = scale > 0 ? 1 / scale : 1

  for (let y = 0; y < height; y++) {
    const dy = cy > 0 ? (y - cy) / cy : 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      let r = lutR[data[i]]
      let g = lutG[data[i + 1]]
      let b = lutB[data[i + 2]]
      if (sat !== 1 || vib) {
        const max = Math.max(r, g, b)
        const min = Math.min(r, g, b)
        const now = max > 0 ? (max - min) / max : 0
        const amount = sat * (1 + vib * (1 - now))
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
        r = luma + (r - luma) * amount
        g = luma + (g - luma) * amount
        b = luma + (b - luma) * amount
      }
      if (look) [r, g, b] = lookPixel(look, r, g, b)
      if (vignette) {
        const dx = cx > 0 ? (x - cx) / cx : 0
        const d = Math.min(1, Math.sqrt(dx * dx + dy * dy) / Math.SQRT2)
        const t = d <= 0.35 ? 0 : (d - 0.35) / 0.65
        const f = 1 - vignette * 0.85 * t * t * (3 - 2 * t)
        r *= f; g *= f; b *= f
      }
      if (grain) {
        // Sampled in full-size pixel positions, so the preview shows the same kind of grain.
        const n = (grainAt(Math.floor(x * k), Math.floor(y * k)) - 0.5) * grain * 70
        r += n; g += n; b += n
      }
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
    }
  }
  const sharp = clampNumber(o.sharpen, 0, 100, 0) / 100
  // A small preview hides fine sharpening, so it gets a matching share of the effect.
  if (sharp) sharpen(imageData, sharp * 1.5 * Math.min(1, scale))
  return imageData
}

const slider = (key, label, extra = {}) => ({ key, label, type: 'range', min: -100, max: 100, default: 0, ...extra })

export const photoEditor = {
  options: [
    { key: 'aspect', label: 'Crop shape', type: 'select', default: 'original', choices: Object.keys(ASPECTS).map(value => ({ value, label: ASPECT_LABELS[value] })) },
    { key: 'cropZoom', label: 'Crop zoom', type: 'range', min: 100, max: 400, default: 100, unit: '%', help: 'Zoom in to cut more off the edges.' },
    { key: 'focusX', label: 'Crop position, left to right', type: 'range', min: 0, max: 100, default: 50, unit: '%', show: v => v.aspect !== 'original' || Number(v.cropZoom) > 100 },
    { key: 'focusY', label: 'Crop position, top to bottom', type: 'range', min: 0, max: 100, default: 50, unit: '%', show: v => v.aspect !== 'original' || Number(v.cropZoom) > 100 },
    {
      key: 'rotate', label: 'Rotate', type: 'select', default: 0,
      choices: [{ value: 0, label: 'No turn' }, { value: 90, label: '90° clockwise' }, { value: 180, label: '180°' }, { value: 270, label: '90° anticlockwise' }],
    },
    { key: 'straighten', label: 'Straighten', type: 'range', min: -45, max: 45, step: 0.5, default: 0, unit: '°', help: 'Fixes a tilted horizon; the picture is zoomed so no empty corners show.' },
    { key: 'flipX', label: 'Mirror left to right', type: 'toggle', default: false },
    { key: 'flipY', label: 'Flip upside down', type: 'toggle', default: false },
    { key: 'look', label: 'Look', type: 'select', default: 'none', choices: Object.entries(LOOKS).map(([value, look]) => ({ value, label: look.label })) },
    slider('exposure', 'Exposure', { help: 'Up to two stops lighter or darker.' }),
    slider('brightness', 'Brightness'),
    slider('contrast', 'Contrast'),
    slider('highlights', 'Highlights'),
    slider('shadows', 'Shadows'),
    slider('saturation', 'Saturation'),
    slider('vibrance', 'Vibrance', { help: 'Like saturation, but gentler on colours that are already strong.' }),
    slider('warmth', 'Warmth'),
    slider('tint', 'Tint', { help: 'Left for green, right for magenta.' }),
    { key: 'vignette', label: 'Vignette', type: 'range', min: 0, max: 100, default: 0, help: 'Darkens the corners.' },
    { key: 'grain', label: 'Film grain', type: 'range', min: 0, max: 100, default: 0 },
    { key: 'sharpen', label: 'Sharpen', type: 'range', min: 0, max: 100, default: 0 },
    formatOption(),
    qualityOption,
  ],
  notes: [
    'Every setting is applied to each image in the list, so a batch of photos can share one edit.',
    'The preview is a smaller copy; the download is edited at full size, so very large photos (50 megapixels or more) can take a few seconds to save and may be too big for some phones.',
  ],
  transform(size, o) {
    const g = photoGeometry(size, o)
    return { width: g.width, height: g.height, draw: (ctx, source) => drawPhoto(ctx, source, size, g) }
  },
  apply: (imageData, o, info) => adjustPhoto(imageData, o, info),
  output: {
    type: o => mimeOf(o.format),
    quality: o => qualityOf(o),
    suffix: '_edited',
  },
}
