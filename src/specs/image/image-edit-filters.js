// Neighbourhood filters (ImageOpTool specs): blur, sharpen, emboss, edge detection and
// pencil sketch. Sizes are pixels of the full-size image, multiplied by info.scale so the
// preview of a downscaled copy looks like the download. Pixels past the image edges repeat
// the edge, so borders never darken, and every pixel keeps its alpha.
import { clamp, luma, num, lumaMap, blurImageData, blurMap, sampleMap } from './image-edit-pixels.js'

const scaleOf = info => (info && info.scale > 0 ? info.scale : 1)

// ── Blur ────────────────────────────────────────────────────────────────────

export const blurImage = {
  options: [
    { key: 'radius', label: 'Blur strength', type: 'range', min: 1, max: 100, default: 8, unit: ' px', help: 'How far the blur spreads, in pixels of the full-size image (the same measure as CSS blur()).' },
    { key: 'edges', label: 'Soften transparent edges too', type: 'toggle', default: false, help: 'For cut-outs and logos: also blur the outline. Photos without transparency look the same either way.' },
  ],
  apply: (imageData, o, info) => blurImageData(imageData, num(o.radius, 8, 1, 100) * scaleOf(info), { blurAlpha: !!o.edges }),
  output: { type: 'keep', suffix: '_blurred' },
}

// ── Sharpen (unsharp mask) ──────────────────────────────────────────────────

/**
 * Unsharp mask: adds `amount` × (original − blurred) to each colour channel where that
 * difference is at least `threshold`, so edges gain contrast and flat areas stay put.
 */
export function unsharpMask(imageData, { amount = 1, sigma = 1.5, threshold = 0 } = {}) {
  const { data, width, height } = imageData
  const blurred = new Uint8ClampedArray(data)
  blurImageData({ data: blurred, width, height }, sigma)
  for (let i = 0; i < data.length; i += 4) {
    for (let c = i; c < i + 3; c++) {
      const diff = data[c] - blurred[c]
      if (diff !== 0 && (diff >= threshold || -diff >= threshold)) data[c] += amount * diff
    }
  }
  return imageData
}

export const sharpenImage = {
  options: [
    { key: 'amount', label: 'Amount', type: 'range', min: 10, max: 300, default: 100, unit: '%' },
    { key: 'radius', label: 'Radius', type: 'range', min: 0.5, max: 10, step: 0.5, default: 1.5, unit: ' px', help: 'Small values crisp up fine detail; larger ones add punch to bigger shapes.' },
    { key: 'threshold', label: 'Leave smooth areas alone below', type: 'range', min: 0, max: 50, default: 3, help: 'Raise this so skin, sky and noise are not sharpened.' },
  ],
  apply: (imageData, o, info) => unsharpMask(imageData, {
    amount: num(o.amount, 100, 10, 300) / 100,
    sigma: num(o.radius, 1.5, 0.5, 10) * scaleOf(info),
    threshold: num(o.threshold, 3, 0, 50),
  }),
  output: { type: 'keep', suffix: '_sharpened' },
}

// ── Emboss ──────────────────────────────────────────────────────────────────

// Where the light comes from, as a step on screen (y grows downwards).
export const LIGHTS = {
  'top-left': [-1, -1], top: [0, -1], 'top-right': [1, -1], right: [1, 0],
  'bottom-right': [1, 1], bottom: [0, 1], 'bottom-left': [-1, 1], left: [-1, 0],
}

/**
 * Relief: the brightness difference across each pixel along the light direction, `depth`
 * pixels each way. Slopes that face the light turn bright, the others dark. 'gray' gives
 * a stone-like relief around mid grey; otherwise the relief is added to the colours.
 */
export function emboss(imageData, { light = 'top-left', depth = 2, strength = 1.5, style = 'gray' } = {}) {
  const { data, width: w, height: h } = imageData
  const L = lumaMap(imageData)
  const [lx, ly] = LIGHTS[light] || LIGHTS['top-left']
  const d = Math.max(0.5, depth) / Math.hypot(lx, ly)
  const ux = -lx * d
  const uy = -ly * d
  const keep = style === 'color'
  for (let y = 0, i = 0; y < h; y++) {
    const cy = y + 0.5
    for (let x = 0; x < w; x++, i += 4) {
      const cx = x + 0.5
      const relief = sampleMap(L, w, h, cx + ux, cy + uy) - sampleMap(L, w, h, cx - ux, cy - uy)
      if (keep) {
        const add = relief * strength * 0.5
        data[i] += add
        data[i + 1] += add
        data[i + 2] += add
      } else {
        const v = 128 + relief * strength
        data[i] = v
        data[i + 1] = v
        data[i + 2] = v
      }
    }
  }
  return imageData
}

const LIGHT_CHOICES = [
  { value: 'top-left', label: 'Top left' }, { value: 'top', label: 'Top' }, { value: 'top-right', label: 'Top right' },
  { value: 'right', label: 'Right' }, { value: 'bottom-right', label: 'Bottom right' }, { value: 'bottom', label: 'Bottom' },
  { value: 'bottom-left', label: 'Bottom left' }, { value: 'left', label: 'Left' },
]

export const embossImage = {
  options: [
    {
      key: 'style', label: 'Style', type: 'select', default: 'gray',
      choices: [{ value: 'gray', label: 'Grey stone relief' }, { value: 'color', label: 'Keep the colours' }],
    },
    { key: 'light', label: 'Light from', type: 'select', default: 'top-left', choices: LIGHT_CHOICES },
    { key: 'depth', label: 'Depth', type: 'range', min: 1, max: 10, default: 2, unit: ' px' },
    { key: 'strength', label: 'Strength', type: 'range', min: 25, max: 400, default: 150, unit: '%' },
  ],
  apply: (imageData, o, info) => emboss(imageData, {
    light: o.light,
    depth: num(o.depth, 2, 1, 10) * scaleOf(info),
    strength: num(o.strength, 150, 25, 400) / 100,
    style: o.style,
  }),
  output: { type: 'keep', suffix: '_embossed' },
}

// ── Edge detection ──────────────────────────────────────────────────────────

/**
 * Brightness edges: the change in luma across each pixel, measured `half` pixels to each
 * side (left/right and up/down) after a light smoothing tied to that distance, so the
 * line width and the response look the same on the preview and the full-size image.
 * Returns a Float32Array of edge strengths (0 upwards, 255 for a black-to-white step).
 */
export function edgeStrength(imageData, half) {
  const { width: w, height: h } = imageData
  const L = lumaMap(imageData)
  const step = Math.max(0.5, half)
  if (step > 0.6) blurMap(L, w, h, step * 0.5)
  const out = new Float32Array(w * h)
  for (let y = 0, p = 0; y < h; y++) {
    const cy = y + 0.5
    for (let x = 0; x < w; x++, p++) {
      const cx = x + 0.5
      const gx = sampleMap(L, w, h, cx + step, cy) - sampleMap(L, w, h, cx - step, cy)
      const gy = sampleMap(L, w, h, cx, cy + step) - sampleMap(L, w, h, cx, cy - step)
      out[p] = Math.sqrt(gx * gx + gy * gy)
    }
  }
  return out
}

/** Draws edges: 'white-on-black', 'black-on-white' or 'color' (each line in the picture's colour, on black). */
export function detectEdges(imageData, { half = 1, strength = 2, cutoff = 0.1, style = 'white-on-black' } = {}) {
  const { data } = imageData
  const edges = edgeStrength(imageData, half)
  const c = clamp(cutoff, 0, 0.95) * 255
  for (let p = 0, i = 0; p < edges.length; p++, i += 4) {
    const m = edges[p] * strength
    const e = m <= c ? 0 : Math.min(255, ((m - c) * 255) / (255 - c))
    if (style === 'black-on-white') {
      data[i] = 255 - e
      data[i + 1] = 255 - e
      data[i + 2] = 255 - e
    } else if (style === 'color') {
      const k = e / 255
      data[i] *= k
      data[i + 1] *= k
      data[i + 2] *= k
    } else {
      data[i] = e
      data[i + 1] = e
      data[i + 2] = e
    }
  }
  return imageData
}

export const edgeDetection = {
  options: [
    {
      key: 'style', label: 'Look', type: 'select', default: 'white-on-black',
      choices: [
        { value: 'white-on-black', label: 'White lines on black' },
        { value: 'black-on-white', label: 'Black lines on white (line drawing)' },
        { value: 'color', label: 'Lines in the picture’s colours, on black' },
      ],
    },
    { key: 'width', label: 'Line width', type: 'range', min: 1, max: 12, default: 2, unit: ' px' },
    { key: 'strength', label: 'Strength', type: 'range', min: 25, max: 800, default: 200, unit: '%' },
    { key: 'cutoff', label: 'Ignore faint edges', type: 'range', min: 0, max: 80, default: 10, unit: '%', help: 'Raise this to drop texture and noise and keep only strong outlines.' },
  ],
  apply: (imageData, o, info) => detectEdges(imageData, {
    half: (num(o.width, 2, 1, 12) * scaleOf(info)) / 2,
    strength: num(o.strength, 200, 25, 800) / 100,
    cutoff: num(o.cutoff, 10, 0, 80) / 100,
    style: o.style,
  }),
  output: { type: 'keep', suffix: '_edges' },
}

// ── Pencil sketch ───────────────────────────────────────────────────────────

/**
 * The classic dodge sketch: the grey picture divided by a blurred negative of itself.
 * Flat areas turn white and edges turn into pencil lines; `width` (blur, in pixels)
 * sets how broad the strokes are and `darkness` (a power above 1) deepens them.
 */
export function pencilSketch(imageData, { width = 6, darkness = 1.5, color = false } = {}) {
  const { data, width: w, height: h } = imageData
  const n = w * h
  const gray = new Uint8ClampedArray(n)
  const inverse = new Float32Array(n)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    gray[p] = luma(data[i], data[i + 1], data[i + 2])
    inverse[p] = 255 - gray[p]
  }
  blurMap(inverse, w, h, width)
  const power = clamp(darkness, 0.2, 5)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const denominator = 255 - inverse[p]
    const dodged = denominator <= 0.5 ? 255 : Math.min(255, (gray[p] * 255) / denominator)
    const s = 255 * (dodged / 255) ** power
    if (color) {
      const k = 1 - s / 255
      data[i] = 255 - (255 - data[i]) * k
      data[i + 1] = 255 - (255 - data[i + 1]) * k
      data[i + 2] = 255 - (255 - data[i + 2]) * k
    } else {
      data[i] = s
      data[i + 1] = s
      data[i + 2] = s
    }
  }
  return imageData
}

export const photoToSketch = {
  options: [
    { key: 'width', label: 'Pencil width', type: 'range', min: 1, max: 40, default: 6, unit: ' px', help: 'Wider strokes also bring in more shading.' },
    { key: 'darkness', label: 'Darkness', type: 'range', min: 50, max: 400, default: 150, unit: '%' },
    { key: 'color', label: 'Coloured pencil', type: 'toggle', default: false },
  ],
  apply: (imageData, o, info) => pencilSketch(imageData, {
    width: num(o.width, 6, 1, 40) * scaleOf(info),
    darkness: num(o.darkness, 150, 50, 400) / 100,
    color: !!o.color,
  }),
  output: { type: 'keep', suffix: '_sketch' },
}
