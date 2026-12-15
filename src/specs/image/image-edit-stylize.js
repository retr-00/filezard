// Stylize effects (ImageOpTool specs): pixelate, pixel art, halftone, vignette and film
// grain. Block, dot and grain sizes are pixels of the full-size image, multiplied by
// info.scale, and block boundaries are fractional (floor(x / size)), so a preview of a
// downscaled copy shows the same pattern as the download. Grain comes from a hash of the
// full-size position, never Math.random: the same photo always gets the same grain.
import {
  clamp, luma, num, hexToRgb, blockAverages, sampleMap, hash3, smoothstep,
} from './image-edit-pixels.js'
import { colorHistogram, kmeansPalette, nearestIndex, paletteToLab, toLab } from './image-edit-quantize.js'

const scaleOf = info => (info && info.scale > 0 ? info.scale : 1)

// ── Pixelate ────────────────────────────────────────────────────────────────

/** Replaces every size × size block with its average colour (weighted by alpha) and alpha. */
export function pixelate(imageData, size) {
  if (!(size > 1)) return imageData
  const { data, width, height } = imageData
  const { cols, colOf, rowOf, values, alpha } = blockAverages(imageData, size, 3)
  for (let y = 0, i = 0; y < height; y++) {
    const rowBase = rowOf[y] * cols
    for (let x = 0; x < width; x++, i += 4) {
      const cell = rowBase + colOf[x]
      data[i] = values[cell * 3]
      data[i + 1] = values[cell * 3 + 1]
      data[i + 2] = values[cell * 3 + 2]
      data[i + 3] = alpha[cell]
    }
  }
  return imageData
}

export const pixelateImage = {
  options: [
    { key: 'size', label: 'Block size', type: 'range', min: 2, max: 120, default: 16, unit: ' px' },
  ],
  notes: 'Pixelates the whole picture. To hide only faces, names or number plates, use Redact Image, which covers just the areas you mark.',
  apply: (imageData, o, info) => pixelate(imageData, num(o.size, 16, 2, 120) * scaleOf(info)),
  output: { type: 'keep', suffix: '_pixelated' },
}

// ── Pixel art ───────────────────────────────────────────────────────────────

const hexList = list => list.map(h => hexToRgb(h))

export const PIXEL_PALETTES = {
  bw: hexList(['#000000', '#ffffff']),
  grays: hexList(['#141414', '#5c5c5c', '#a6a6a6', '#ececec']),
  greens: hexList(['#1d2b1a', '#3f6b35', '#8fbc5a', '#d6eab0']),
  retro16: hexList([
    '#000000', '#ffffff', '#5a5a5a', '#a8a8a8', '#c83c3c', '#e8873a', '#f2d14b', '#8ed45a',
    '#2f7d3a', '#38b6d6', '#2f5fd0', '#1b2a5c', '#7a3fb0', '#e86ba8', '#7a4a2a', '#f0c4a0',
  ]),
}

const AUTO_SIZES = { auto4: 4, auto8: 8, auto16: 16, auto32: 32 }

/** The palette for an option value: fixed colours, colours found in the blocks, or null (keep all). */
export function pixelPalette(choice, blocks) {
  if (PIXEL_PALETTES[choice]) return PIXEL_PALETTES[choice]
  const k = AUTO_SIZES[choice]
  if (!k) return null
  const hist = colorHistogram()
  const { values, alpha } = blocks
  for (let cell = 0; cell < alpha.length; cell++) {
    if (alpha[cell] >= 128) hist.add(values[cell * 3], values[cell * 3 + 1], values[cell * 3 + 2], 1)
  }
  return kmeansPalette(hist.points(), k).map(c => [c.r, c.g, c.b])
}

/**
 * Big square pixels in a limited palette. Each size × size block takes its average
 * colour, then the nearest palette colour (in OKLab). With `dither`, the rounding error
 * of each block is passed on to its neighbours (Floyd–Steinberg) so the palette can
 * suggest shades it lacks. With `crisp`, blocks are fully opaque or fully transparent.
 */
export function pixelArt(imageData, { size = 10, palette = 'auto16', dither = false, crisp = true } = {}) {
  const { data, width, height } = imageData
  const blocks = blockAverages(imageData, Math.max(1, size), 3)
  const { cols, rows, colOf, rowOf, values, alpha } = blocks
  const colors = pixelPalette(palette, blocks)
  if (colors && colors.length) {
    const lab = paletteToLab(colors)
    const work = dither ? Float32Array.from(values) : values
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const cell = row * cols + col
        const o = cell * 3
        const r = clamp(work[o], 0, 255)
        const g = clamp(work[o + 1], 0, 255)
        const b = clamp(work[o + 2], 0, 255)
        const [l, a, bb] = toLab(r, g, b)
        const [pr, pg, pb] = colors[nearestIndex(lab, l, a, bb)]
        if (dither && alpha[cell] >= 128) {
          const er = r - pr
          const eg = g - pg
          const eb = b - pb
          const spread = (c, rr, weight) => {
            if (c < 0 || c >= cols || rr >= rows) return
            const t = (rr * cols + c) * 3
            work[t] += er * weight
            work[t + 1] += eg * weight
            work[t + 2] += eb * weight
          }
          spread(col + 1, row, 7 / 16)
          spread(col - 1, row + 1, 3 / 16)
          spread(col, row + 1, 5 / 16)
          spread(col + 1, row + 1, 1 / 16)
        }
        values[o] = pr
        values[o + 1] = pg
        values[o + 2] = pb
      }
    }
  }
  for (let y = 0, i = 0; y < height; y++) {
    const rowBase = rowOf[y] * cols
    for (let x = 0; x < width; x++, i += 4) {
      const cell = rowBase + colOf[x]
      data[i] = values[cell * 3]
      data[i + 1] = values[cell * 3 + 1]
      data[i + 2] = values[cell * 3 + 2]
      data[i + 3] = crisp ? (alpha[cell] >= 128 ? 255 : 0) : alpha[cell]
    }
  }
  return imageData
}

export const pixelArtMaker = {
  options: [
    { key: 'size', label: 'Pixel size', type: 'range', min: 2, max: 64, default: 10, unit: ' px' },
    {
      key: 'palette', label: 'Colours', type: 'select', default: 'auto16',
      choices: [
        { value: 'auto4', label: '4 colours from the picture' },
        { value: 'auto8', label: '8 colours from the picture' },
        { value: 'auto16', label: '16 colours from the picture' },
        { value: 'auto32', label: '32 colours from the picture' },
        { value: 'retro16', label: '16 retro colours' },
        { value: 'greens', label: '4 greens (old handheld look)' },
        { value: 'grays', label: '4 greys' },
        { value: 'bw', label: 'Black and white' },
        { value: 'all', label: 'Keep every colour' },
      ],
    },
    { key: 'dither', label: 'Dithering', type: 'toggle', default: false, help: 'Mixes neighbouring pixels in a pattern to suggest shades the palette lacks.', show: v => v.palette !== 'all' },
    { key: 'crisp', label: 'Hard transparent edges', type: 'toggle', default: true, help: 'Each pixel is fully see-through or fully solid, as in classic sprites.' },
  ],
  notes: 'The download keeps the picture’s size, with every art pixel drawn as a block.',
  apply: (imageData, o, info) => pixelArt(imageData, {
    size: num(o.size, 10, 2, 64) * scaleOf(info),
    palette: o.palette,
    dither: !!o.dither,
    crisp: o.crisp !== false,
  }),
  output: { type: 'keep', suffix: '_pixel-art' },
}

// ── Halftone ────────────────────────────────────────────────────────────────

const TOUCH = Math.PI / 4 // the darkness at which round dots in a square grid touch

/**
 * Dot radius, as a fraction of the cell, that covers `darkness` (0-1) of the cell: area-true
 * until neighbouring dots touch, then growing to fill the corners at full darkness.
 */
export function dotRadius(darkness) {
  const d = clamp(darkness, 0, 1)
  if (d <= TOUCH) return Math.sqrt(d / Math.PI)
  return 0.5 + ((d - TOUCH) / (1 - TOUCH)) * (Math.SQRT1_2 - 0.5)
}

/** Ink coverage of a pixel at `dist` from the centre of a dot of radius r (anti-aliased). */
const coverageOf = (r, dist) => (r <= 0 ? 0 : clamp(r - dist + 0.5, 0, 1) * (r < 0.5 ? 2 * r : 1))

/**
 * A dot screen: a grid of `cell`-pixel cells turned by `angle` degrees, with the dot radius of
 * every cell worked out once from darknessAt(x, y) at its centre (and its colour, if colorAt).
 */
export function buildScreen(width, height, cell, angle, darknessAt, colorAt) {
  const t = (angle * Math.PI) / 180
  const cos = Math.cos(t)
  const sin = Math.sin(t)
  const us = [0, width * cos, height * sin, width * cos + height * sin]
  const vs = [0, -width * sin, height * cos, height * cos - width * sin]
  const i0 = Math.floor(Math.min(...us) / cell) - 2
  const j0 = Math.floor(Math.min(...vs) / cell) - 2
  const nI = Math.floor(Math.max(...us) / cell) + 2 - i0 + 1
  const nJ = Math.floor(Math.max(...vs) / cell) + 2 - j0 + 1
  const radius = new Float32Array(nI * nJ)
  const colors = colorAt ? new Float32Array(nI * nJ * 3) : null
  for (let j = 0; j < nJ; j++) {
    const cv = (j + j0 + 0.5) * cell
    for (let i = 0; i < nI; i++) {
      const cu = (i + i0 + 0.5) * cell
      const x = cu * cos - cv * sin
      const y = cu * sin + cv * cos
      const k = j * nI + i
      radius[k] = dotRadius(darknessAt(x, y)) * cell
      if (colors) colors.set(colorAt(x, y), k * 3)
    }
  }
  return { cos, sin, cell, i0, j0, nI, radius, colors, full: cell * Math.SQRT1_2 - 1e-6 }
}

/**
 * Coverage of the pixel centred at (px, py) by a screen; also reports which cell's dot
 * covers it most (for coloured dots). Neighbouring dots are checked only when they are
 * big enough to reach past their own cell.
 */
export function screenCoverage(screen, px, py, hit) {
  const { cos, sin, cell, i0, j0, nI, radius, full } = screen
  const fu = (px * cos + py * sin) / cell
  const fv = (-px * sin + py * cos) / cell
  const i = Math.floor(fu)
  const j = Math.floor(fv)
  const du = (fu - i - 0.5) * cell
  const dv = (fv - j - 0.5) * cell
  const own = (j - j0) * nI + (i - i0)
  const r = radius[own]
  if (hit) hit.cell = own
  if (r >= full) return 1
  let best = coverageOf(r, Math.sqrt(du * du + dv * dv))
  if (best >= 1) return 1
  const su = du > 0 ? 1 : -1
  const sv = dv > 0 ? 1 : -1
  const reach = cell / 2 - 0.5
  const tryCell = (k, ou, ov) => {
    const rn = radius[k]
    if (rn <= reach) return
    const c = coverageOf(rn, Math.sqrt(ou * ou + ov * ov))
    if (c > best) {
      best = c
      if (hit) hit.cell = k
    }
  }
  tryCell(own + su, du - su * cell, dv)
  tryCell(own + sv * nI, du, dv - sv * cell)
  tryCell(own + su + sv * nI, du - su * cell, dv - sv * cell)
  return best
}

/** CMYK ink amounts (0-1) of an RGB colour (0-255), the simple way (no colour profile). */
export function rgbToCmyk(r, g, b) {
  const k = 1 - Math.max(r, g, b) / 255
  if (k >= 1 - 1e-9) return [0, 0, 0, 1]
  return [(1 - r / 255 - k) / (1 - k), (1 - g / 255 - k) / (1 - k), (1 - b / 255 - k) / (1 - k), k]
}

/** Samples one channel of a block-average grid at image position (x, y). */
function gridSampler(blocks, size, channels, channel) {
  const { cols, rows, values } = blocks
  const plane = new Float32Array(cols * rows)
  for (let k = 0; k < plane.length; k++) plane[k] = values[k * channels + channel]
  return (x, y) => sampleMap(plane, cols, rows, x / size, y / size)
}

/**
 * Halftone print. style 'mono': ink dots on paper; 'color': dots in the picture's own
 * colours; 'cmyk': cyan, magenta, yellow and black screens at the classic 15°, 75°, 0° and
 * 45° angles. Dots smaller than 2 pixels cannot be drawn, so then each pixel gets the tone
 * the dots would average to (what a scaled-down view of the full-size result shows).
 */
export function halftone(imageData, { cell = 10, angle = 45, style = 'mono', ink = [17, 17, 17], paper = [255, 255, 255] } = {}) {
  const { data, width, height } = imageData
  if (cell < 2) return halftoneTone(imageData, { style, ink, paper })
  const blocks = blockAverages(imageData, cell, 3)
  // Clear blocks print as paper, so dots shrink rather than grow next to transparent areas.
  for (let k = 0; k < blocks.alpha.length; k++) {
    if (blocks.alpha[k] === 0) blocks.values.set(paper, k * 3)
  }
  const R = gridSampler(blocks, cell, 3, 0)
  const G = gridSampler(blocks, cell, 3, 1)
  const B = gridSampler(blocks, cell, 3, 2)
  const hit = { cell: 0 }
  if (style === 'cmyk') {
    const inkAt = n => (x, y) => rgbToCmyk(R(x, y), G(x, y), B(x, y))[n]
    const [sc, sm, sy, sk] = CMYK_ANGLES.map((a, n) => buildScreen(width, height, cell, a, inkAt(n)))
    for (let y = 0, i = 0; y < height; y++) {
      const py = y + 0.5
      for (let x = 0; x < width; x++, i += 4) {
        const px = x + 0.5
        const black = 1 - screenCoverage(sk, px, py)
        data[i] = paper[0] * (1 - screenCoverage(sc, px, py)) * black
        data[i + 1] = paper[1] * (1 - screenCoverage(sm, px, py)) * black
        data[i + 2] = paper[2] * (1 - screenCoverage(sy, px, py)) * black
      }
    }
    return imageData
  }
  const darkness = (x, y) => 1 - luma(R(x, y), G(x, y), B(x, y)) / 255
  const screen = buildScreen(width, height, cell, angle, darkness, style === 'color' ? (x, y) => [R(x, y), G(x, y), B(x, y)] : null)
  const colors = screen.colors
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const cov = screenCoverage(screen, x + 0.5, y + 0.5, hit)
      const o = hit.cell * 3
      data[i] = paper[0] + ((colors ? colors[o] : ink[0]) - paper[0]) * cov
      data[i + 1] = paper[1] + ((colors ? colors[o + 1] : ink[1]) - paper[1]) * cov
      data[i + 2] = paper[2] + ((colors ? colors[o + 2] : ink[2]) - paper[2]) * cov
    }
  }
  return imageData
}

// Screen angles for cyan, magenta, yellow and black: the classic print setting.
export const CMYK_ANGLES = [15, 75, 0, 45]

function halftoneTone(imageData, { style, ink, paper }) {
  const d = imageData.data
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    if (style === 'cmyk') {
      const [c, m, y, k] = rgbToCmyk(r, g, b)
      d[i] = paper[0] * (1 - c) * (1 - k)
      d[i + 1] = paper[1] * (1 - m) * (1 - k)
      d[i + 2] = paper[2] * (1 - y) * (1 - k)
      continue
    }
    const cov = 1 - luma(r, g, b) / 255
    const own = style === 'color'
    d[i] = paper[0] + ((own ? r : ink[0]) - paper[0]) * cov
    d[i + 1] = paper[1] + ((own ? g : ink[1]) - paper[1]) * cov
    d[i + 2] = paper[2] + ((own ? b : ink[2]) - paper[2]) * cov
  }
  return imageData
}

export const halftoneGenerator = {
  options: [
    {
      key: 'style', label: 'Style', type: 'select', default: 'mono',
      choices: [
        { value: 'mono', label: 'One ink colour (newspaper)' },
        { value: 'color', label: 'Dots in the picture’s colours' },
        { value: 'cmyk', label: 'Four-colour print (CMYK)' },
      ],
    },
    { key: 'size', label: 'Dot spacing', type: 'range', min: 3, max: 60, default: 10, unit: ' px' },
    { key: 'angle', label: 'Screen angle', type: 'range', min: 0, max: 90, default: 45, unit: '°', show: v => v.style !== 'cmyk' },
    { key: 'ink', label: 'Ink colour', type: 'color', default: '#111111', show: v => v.style === 'mono' },
    { key: 'paper', label: 'Paper colour', type: 'color', default: '#ffffff' },
  ],
  apply: (imageData, o, info) => halftone(imageData, {
    cell: num(o.size, 10, 3, 60) * scaleOf(info),
    angle: num(o.angle, 45, 0, 90),
    style: o.style,
    ink: hexToRgb(o.ink, [17, 17, 17]),
    paper: hexToRgb(o.paper, [255, 255, 255]),
  }),
  output: { type: 'keep', suffix: '_halftone' },
}

// ── Vignette ────────────────────────────────────────────────────────────────

/**
 * Darkens (or tints) towards the edges. `size` is the clear centre and `softness` the width of
 * the fade, both as fractions of the way from the centre to the corners; positions are
 * relative to the picture, so the preview and the download match at any size.
 */
export function vignette(imageData, { amount = 0.6, size = 0.45, softness = 0.6, color = [0, 0, 0], shape = 'fit' } = {}) {
  const { data, width: w, height: h } = imageData
  const cx = w / 2
  const cy = h / 2
  const inner = clamp(size, 0, 0.99)
  const outer = inner + (1 - inner) * clamp(softness, 0.01, 1)
  const round = Math.hypot(cx, cy) || 1
  const rx = shape === 'circle' ? round : cx * Math.SQRT2 || 1
  const ry = shape === 'circle' ? round : cy * Math.SQRT2 || 1
  const t = clamp(amount, 0, 1)
  for (let y = 0, i = 0; y < h; y++) {
    const dy = (y + 0.5 - cy) / ry
    for (let x = 0; x < w; x++, i += 4) {
      const dx = (x + 0.5 - cx) / rx
      const f = t * smoothstep(inner, outer, Math.sqrt(dx * dx + dy * dy))
      if (f <= 0) continue
      data[i] += (color[0] - data[i]) * f
      data[i + 1] += (color[1] - data[i + 1]) * f
      data[i + 2] += (color[2] - data[i + 2]) * f
    }
  }
  return imageData
}

export const vignetteEffect = {
  options: [
    { key: 'amount', label: 'Strength', type: 'range', min: 0, max: 100, default: 60, unit: '%' },
    { key: 'size', label: 'Clear centre', type: 'range', min: 0, max: 90, default: 40, unit: '%', help: 'How much of the middle stays untouched.' },
    { key: 'softness', label: 'Softness', type: 'range', min: 5, max: 100, default: 70, unit: '%' },
    {
      key: 'shape', label: 'Shape', type: 'select', default: 'fit',
      choices: [{ value: 'fit', label: 'Oval that follows the picture' }, { value: 'circle', label: 'Round' }],
    },
    { key: 'color', label: 'Colour', type: 'color', default: '#000000', help: 'Black for a classic vignette, white for a soft, dreamy fade.' },
  ],
  apply: (imageData, o) => vignette(imageData, {
    amount: num(o.amount, 60, 0, 100) / 100,
    size: num(o.size, 40, 0, 90) / 100,
    softness: num(o.softness, 70, 5, 100) / 100,
    color: hexToRgb(o.color, [0, 0, 0]),
    shape: o.shape,
  }),
  output: { type: 'keep', suffix: '_vignette' },
}

// ── Film grain ──────────────────────────────────────────────────────────────

/** A repeatable, roughly normal random value (mean 0, spread 1) for a lattice point. */
export const gauss = (i, j, c) => (hash3(i, j, c * 3) + hash3(i, j, c * 3 + 1) + hash3(i, j, c * 3 + 2) - 1.5) * 2

const smooth = t => t * t * (3 - 2 * t)

/**
 * Film grain: noise whose grains are `size` pixels of the full-size image, strongest in the
 * midtones like real film. The noise lives on a lattice tied to full-size positions
 * (x / scale), so the preview shows the grain of the download; grains smaller than a
 * preview pixel average out on screen, so their strength is reduced in proportion.
 * Lattice values are worked out once per lattice row and blended smoothly between.
 */
export function filmGrain(imageData, { amount = 0.35, size = 1.5, color = false } = {}, scale = 1) {
  const { data, width: w, height: h } = imageData
  const spacing = Math.max(1e-3, size * scale)
  const strength = clamp(amount, 0, 1) * 40 * Math.min(1, spacing)
  if (strength <= 0) return imageData
  const channels = color ? 3 : 1
  const cols = Math.ceil(w / spacing) + 2
  const top = new Float32Array(cols * channels)
  const bottom = new Float32Array(cols * channels)
  let cachedRow = null
  const noise = new Float64Array(3)
  for (let y = 0, i = 0; y < h; y++) {
    const v = (y + 0.5) / spacing
    const j = Math.floor(v)
    const sv = smooth(v - j)
    if (spacing >= 1 && j !== cachedRow) {
      for (let col = 0; col < cols; col++) {
        for (let c = 0; c < channels; c++) {
          top[col * channels + c] = gauss(col, j, c)
          bottom[col * channels + c] = gauss(col, j + 1, c)
        }
      }
      cachedRow = j
    }
    for (let x = 0; x < w; x++, i += 4) {
      const u = (x + 0.5) / spacing
      const col = Math.floor(u)
      if (spacing >= 1) {
        const su = smooth(u - col)
        for (let c = 0; c < channels; c++) {
          const a = col * channels + c
          const b = a + channels
          const upper = top[a] + (top[b] - top[a]) * su
          const lower = bottom[a] + (bottom[b] - bottom[a]) * su
          noise[c] = (upper + (lower - upper) * sv) * 1.5 // blending four values narrows the spread; 1.5 restores it
        }
      } else {
        for (let c = 0; c < channels; c++) noise[c] = gauss(col, j, c)
      }
      const l = luma(data[i], data[i + 1], data[i + 2]) / 255
      const k = strength * (0.45 + 0.55 * (1 - (2 * l - 1) ** 2))
      data[i] += noise[0] * k
      data[i + 1] += noise[channels === 3 ? 1 : 0] * k
      data[i + 2] += noise[channels === 3 ? 2 : 0] * k
    }
  }
  return imageData
}

export const filmGrainEffect = {
  options: [
    { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 100, default: 35, unit: '%' },
    { key: 'size', label: 'Grain size', type: 'range', min: 1, max: 8, step: 0.5, default: 1.5, unit: ' px' },
    { key: 'color', label: 'Colour grain', type: 'toggle', default: false, help: 'Off gives the grey grain of black-and-white film.' },
  ],
  apply: (imageData, o, info) => filmGrain(imageData, {
    amount: num(o.amount, 35, 0, 100) / 100,
    size: num(o.size, 1.5, 1, 8),
    color: !!o.color,
  }, scaleOf(info)),
  output: { type: 'keep', suffix: '_grain' },
}
