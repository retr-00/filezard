// Colour effects (ImageOpTool specs): sepia, invert, posterize, threshold, solarize,
// gamma, hue shift, tint and duotone. Each is a DOM-free pixel operation tested in Node
// with hand-made pixels. Alpha is never changed, so transparent areas stay transparent.
import {
  clamp, luma, num, hexToRgb, lookupTable, applyTables, rgbToHslInto, hslToRgbInto,
} from './image-edit-pixels.js'

// ── Sepia ───────────────────────────────────────────────────────────────────

// The matrix of the CSS sepia() filter (Filter Effects Module Level 1).
const SEPIA = [
  [0.393, 0.769, 0.189],
  [0.349, 0.686, 0.168],
  [0.272, 0.534, 0.131],
]

/** Sepia tone; amount 0-1 blends with the original, fade 0-1 lifts the blacks like old prints. */
export function sepia(imageData, { amount = 1, fade = 0 } = {}) {
  const d = imageData.data
  const t = clamp(amount, 0, 1)
  const lift = clamp(fade, 0, 1) * 255 * 0.35
  const keep = 1 - clamp(fade, 0, 1) * 0.35
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    const sr = Math.min(255, SEPIA[0][0] * r + SEPIA[0][1] * g + SEPIA[0][2] * b)
    const sg = Math.min(255, SEPIA[1][0] * r + SEPIA[1][1] * g + SEPIA[1][2] * b)
    const sb = Math.min(255, SEPIA[2][0] * r + SEPIA[2][1] * g + SEPIA[2][2] * b)
    d[i] = lift + keep * (r + (sr - r) * t)
    d[i + 1] = lift + keep * (g + (sg - g) * t)
    d[i + 2] = lift + keep * (b + (sb - b) * t)
  }
  return imageData
}

export const sepiaFilter = {
  options: [
    { key: 'amount', label: 'Strength', type: 'range', min: 0, max: 100, default: 100, unit: '%' },
    { key: 'fade', label: 'Faded look', type: 'range', min: 0, max: 100, default: 0, unit: '%', help: 'Lifts the blacks, like an old print.' },
  ],
  apply: (imageData, o) => sepia(imageData, { amount: num(o.amount, 100, 0, 100) / 100, fade: num(o.fade, 0, 0, 100) / 100 }),
  output: { type: 'keep', suffix: '_sepia' },
}

// ── Invert ──────────────────────────────────────────────────────────────────

const hsl = new Float64Array(3)
const rgb = new Float64Array(3)

/**
 * mode 'colors': a photo negative (255 - value). mode 'lightness': light and dark swap
 * while every colour keeps its hue and saturation (HSL lightness becomes 1 - lightness).
 */
export function invert(imageData, { mode = 'colors' } = {}) {
  const d = imageData.data
  if (mode !== 'lightness') {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i]
      d[i + 1] = 255 - d[i + 1]
      d[i + 2] = 255 - d[i + 2]
    }
    return imageData
  }
  for (let i = 0; i < d.length; i += 4) {
    rgbToHslInto(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, hsl)
    hslToRgbInto(hsl[0], hsl[1], 1 - hsl[2], rgb)
    d[i] = rgb[0] * 255
    d[i + 1] = rgb[1] * 255
    d[i + 2] = rgb[2] * 255
  }
  return imageData
}

export const invertImage = {
  options: [
    {
      key: 'mode', label: 'Invert', type: 'select', default: 'colors',
      choices: [
        { value: 'colors', label: 'Colours (photo negative)' },
        { value: 'lightness', label: 'Light and dark only, keep the colours' },
      ],
      help: 'Keeping the colours turns a light screenshot or diagram dark while red stays red and blue stays blue.',
    },
  ],
  apply: (imageData, o) => invert(imageData, { mode: o.mode }),
  output: { type: 'keep', suffix: '_inverted' },
}

// ── Posterize ───────────────────────────────────────────────────────────────

/** Table for `levels` evenly spaced values per channel (2 levels: 0 and 255). */
export function posterizeTable(levels) {
  const n = Math.round(clamp(levels, 2, 256))
  return lookupTable(v => (Math.round((v / 255) * (n - 1)) * 255) / (n - 1))
}

export function posterize(imageData, levels) {
  return applyTables(imageData, posterizeTable(levels))
}

export const posterizeImage = {
  options: [
    { key: 'levels', label: 'Levels per colour channel', type: 'range', min: 2, max: 16, default: 4, help: '2 gives at most 8 colours; 4 gives up to 64 flat colours, like a screen print.' },
  ],
  apply: (imageData, o) => posterize(imageData, num(o.levels, 4, 2, 16)),
  output: { type: 'keep', suffix: '_posterized' },
}

// ── Threshold ───────────────────────────────────────────────────────────────

/** 256-bin histogram of luma (rounded), counting only pixels that are not fully transparent. */
export function lumaHistogram(imageData) {
  const d = imageData.data
  const hist = new Float64Array(256)
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue
    hist[Math.round(luma(d[i], d[i + 1], d[i + 2]))]++
  }
  return hist
}

/**
 * Otsu's method: the level that best splits the histogram into a dark and a light group
 * (largest between-group variance). Returns the first value counted as light (1-255);
 * when several splits tie, the middle one. A histogram with one value gives 128.
 */
export function otsuLevel(hist) {
  let total = 0
  let sumAll = 0
  for (let v = 0; v < 256; v++) {
    total += hist[v]
    sumAll += v * hist[v]
  }
  if (!total) return 128
  let weightDark = 0
  let sumDark = 0
  let best = -1
  let first = -1
  let last = -1
  for (let t = 0; t < 255; t++) {
    weightDark += hist[t]
    sumDark += t * hist[t]
    const weightLight = total - weightDark
    if (!weightDark || !weightLight) continue
    const meanDark = sumDark / weightDark
    const meanLight = (sumAll - sumDark) / weightLight
    const between = weightDark * weightLight * (meanDark - meanLight) ** 2
    if (between > best * (1 + 1e-9) + 1e-9) {
      best = between
      first = t
      last = t
    } else if (Math.abs(between - best) <= best * 1e-9 + 1e-9) {
      last = t
    }
  }
  if (first < 0) return 128
  return Math.round((first + last) / 2) + 1
}

/**
 * Pixels whose luma, rounded to a whole level, is at least `level` become `light`, the rest
 * `dark` ([r, g, b]). Rounding matches lumaHistogram (so the automatic level splits exactly
 * where Otsu's method counted) and keeps exact greys on the right side: the luma of grey 5 is
 * 4.999999999999999 in floating point, which must still count as level 5.
 */
export function threshold(imageData, { level = 128, dark = [0, 0, 0], light = [255, 255, 255] } = {}) {
  const d = imageData.data
  const cut = level - 0.5
  for (let i = 0; i < d.length; i += 4) {
    const c = luma(d[i], d[i + 1], d[i + 2]) >= cut ? light : dark
    d[i] = c[0]
    d[i + 1] = c[1]
    d[i + 2] = c[2]
  }
  return imageData
}

export const thresholdImage = {
  options: [
    { key: 'auto', label: 'Find the best level automatically', type: 'toggle', default: false, help: 'Reads the picture’s brightness and picks the level that best separates dark from light (Otsu’s method).' },
    { key: 'level', label: 'Level', type: 'range', min: 1, max: 255, default: 128, help: 'Pixels at least this bright become the light colour.', show: v => !v.auto },
    { key: 'dark', label: 'Dark colour', type: 'color', default: '#000000' },
    { key: 'light', label: 'Light colour', type: 'color', default: '#ffffff' },
  ],
  apply: (imageData, o) => threshold(imageData, {
    level: o.auto ? otsuLevel(lumaHistogram(imageData)) : num(o.level, 128, 1, 255),
    dark: hexToRgb(o.dark, [0, 0, 0]),
    light: hexToRgb(o.light, [255, 255, 255]),
  }),
  output: { type: 'keep', suffix: '_threshold' },
}

// ── Solarize ────────────────────────────────────────────────────────────────

/** Values above `level` are inverted (the darkroom Sabattier effect). */
export function solarizeTable(level) {
  return lookupTable(v => (v > level ? 255 - v : v))
}

export const solarizeImage = {
  options: [
    { key: 'level', label: 'Invert tones brighter than', type: 'range', min: 0, max: 255, default: 128, help: 'Lower values invert more of the picture.' },
  ],
  apply: (imageData, o) => applyTables(imageData, solarizeTable(num(o.level, 128, 0, 255))),
  output: { type: 'keep', suffix: '_solarized' },
}

// ── Gamma ───────────────────────────────────────────────────────────────────

/** Gamma correction: out = 255 × (in / 255)^(1 / gamma). Above 1 brightens the midtones. */
export function gammaTable(gamma) {
  const g = clamp(gamma, 0.01, 100)
  return lookupTable(v => 255 * (v / 255) ** (1 / g))
}

const IDENTITY = lookupTable(v => v)

export const gammaCorrection = {
  options: [
    { key: 'gamma', label: 'Gamma', type: 'range', min: 0.2, max: 3, step: 0.05, default: 1.5, help: 'Above 1 brightens the midtones, below 1 darkens them, 1 leaves the picture as it is. Pure black and white never change.' },
    {
      key: 'channel', label: 'Apply to', type: 'select', default: 'all',
      choices: [
        { value: 'all', label: 'All colours' },
        { value: 'red', label: 'Red only' },
        { value: 'green', label: 'Green only' },
        { value: 'blue', label: 'Blue only' },
      ],
      help: 'One channel at a time corrects a colour cast.',
    },
  ],
  apply: (imageData, o) => {
    const table = gammaTable(num(o.gamma, 1.5, 0.2, 3))
    const pick = channel => (o.channel === 'all' || o.channel === channel || !o.channel ? table : IDENTITY)
    return applyTables(imageData, pick('red'), pick('green'), pick('blue'))
  },
  output: { type: 'keep', suffix: '_gamma' },
}

// ── Hue shift ───────────────────────────────────────────────────────────────

/** Turns every hue by `degrees` and scales saturation by `saturation` (1 = unchanged). */
export function shiftHue(imageData, { degrees = 0, saturation = 1 } = {}) {
  const d = imageData.data
  for (let i = 0; i < d.length; i += 4) {
    rgbToHslInto(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, hsl)
    hslToRgbInto(hsl[0] + degrees, clamp(hsl[1] * saturation, 0, 1), hsl[2], rgb)
    d[i] = rgb[0] * 255
    d[i + 1] = rgb[1] * 255
    d[i + 2] = rgb[2] * 255
  }
  return imageData
}

export const hueShift = {
  options: [
    { key: 'degrees', label: 'Hue shift', type: 'range', min: -180, max: 180, default: 90, unit: '°', help: '120° turns red into green, green into blue and blue into red. Greys stay grey.' },
    { key: 'saturation', label: 'Saturation', type: 'range', min: 0, max: 200, default: 100, unit: '%' },
  ],
  apply: (imageData, o) => shiftHue(imageData, { degrees: num(o.degrees, 90, -180, 180), saturation: num(o.saturation, 100, 0, 200) / 100 }),
  output: { type: 'keep', suffix: '_hue' },
}

// ── Tint (colorize) ─────────────────────────────────────────────────────────

/**
 * Washes the picture in one colour: every pixel takes the colour's hue and saturation
 * and keeps its own brightness (luma as HSL lightness). amount 0-1 blends with the original.
 */
export function tint(imageData, { color = [224, 150, 60], amount = 1 } = {}) {
  const d = imageData.data
  const t = clamp(amount, 0, 1)
  const [h, s] = rgbToHslInto(color[0] / 255, color[1] / 255, color[2] / 255, new Float64Array(3))
  for (let i = 0; i < d.length; i += 4) {
    const l = luma(d[i], d[i + 1], d[i + 2]) / 255
    hslToRgbInto(h, s, l, rgb)
    d[i] += (rgb[0] * 255 - d[i]) * t
    d[i + 1] += (rgb[1] * 255 - d[i + 1]) * t
    d[i + 2] += (rgb[2] * 255 - d[i + 2]) * t
  }
  return imageData
}

export const colorizeImage = {
  options: [
    { key: 'color', label: 'Tint colour', type: 'color', default: '#d9822b' },
    { key: 'amount', label: 'Strength', type: 'range', min: 0, max: 100, default: 100, unit: '%' },
  ],
  notes: 'This tints the whole picture with one colour. It does not work out the original colours of a black-and-white photo.',
  apply: (imageData, o) => tint(imageData, { color: hexToRgb(o.color, [217, 130, 43]), amount: num(o.amount, 100, 0, 100) / 100 }),
  output: { type: 'keep', suffix: '_tinted' },
}

// ── Duotone ─────────────────────────────────────────────────────────────────

/** Shadows take `dark`, highlights take `light`, everything between is mixed by brightness. */
export function duotone(imageData, { dark = [0, 0, 0], light = [255, 255, 255], contrast = 0 } = {}) {
  const d = imageData.data
  const k = clamp(1 + contrast, 0.1, 3)
  for (let i = 0; i < d.length; i += 4) {
    const t = clamp((luma(d[i], d[i + 1], d[i + 2]) / 255 - 0.5) * k + 0.5, 0, 1)
    d[i] = dark[0] + (light[0] - dark[0]) * t
    d[i + 1] = dark[1] + (light[1] - dark[1]) * t
    d[i + 2] = dark[2] + (light[2] - dark[2]) * t
  }
  return imageData
}

export const DUOTONES = [
  { value: 'navy-coral', label: 'Navy and coral', dark: '#1b2a4a', light: '#ff8a65' },
  { value: 'violet-yellow', label: 'Violet and yellow', dark: '#2e0f5c', light: '#ffd84d' },
  { value: 'teal-cream', label: 'Teal and cream', dark: '#0c3b45', light: '#f4ead2' },
  { value: 'wine-pink', label: 'Wine and pink', dark: '#4a0d1e', light: '#ffb7c5' },
  { value: 'forest-mint', label: 'Forest and mint', dark: '#0f2e1d', light: '#b9f5d0' },
  { value: 'ink-blue', label: 'Ink and sky blue', dark: '#101820', light: '#7cc7ff' },
]

export const duotoneGenerator = {
  options: [
    {
      key: 'palette', label: 'Colours', type: 'select', default: DUOTONES[0].value,
      choices: [...DUOTONES.map(({ value, label }) => ({ value, label })), { value: 'custom', label: 'Choose my own' }],
    },
    { key: 'dark', label: 'Shadow colour', type: 'color', default: '#1b2a4a', show: v => v.palette === 'custom' },
    { key: 'light', label: 'Highlight colour', type: 'color', default: '#ff8a65', show: v => v.palette === 'custom' },
    { key: 'contrast', label: 'Contrast', type: 'range', min: -50, max: 100, default: 0, unit: '%' },
  ],
  apply: (imageData, o) => {
    const pair = DUOTONES.find(p => p.value === o.palette)
    return duotone(imageData, {
      dark: hexToRgb(pair ? pair.dark : o.dark, [27, 42, 74]),
      light: hexToRgb(pair ? pair.light : o.light, [255, 138, 101]),
      contrast: num(o.contrast, 0, -50, 100) / 100,
    })
  },
  output: { type: 'keep', suffix: '_duotone' },
}
