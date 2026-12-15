// Pixel helpers shared by the image-edit specs (DOM-free, tested in Node).
//
// Images are { data, width, height } like the browser's ImageData: `data` holds RGBA
// bytes, not premultiplied. Helpers change `data` in place. Big buffers are avoided:
// blurs work line by line in small Float32 scratch arrays and store each pass back
// into the bytes, so a 24-megapixel photo needs no full-size float copy of itself.
import { numberOption } from '../util.js'
import { parseColor, rgb255 } from '../design/color.js'

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

/** Rec. 709 luma of gamma-encoded channels (0-255): the weights CSS grayscale() uses. */
export const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** A number option as the shells clean it, for specs called with raw values (tests, the hub). */
export const num = (value, fallback, min, max) => numberOption(value, fallback, min, max)

/**
 * A colour option to [r, g, b] (0-255); the fallback when the text is not a colour.
 * The colour field sends any text the browser accepts as a colour ('#rgb', '#rrggbb', a
 * name such as "red", rgb(), hsl()...), so all of them are read; alpha is dropped, as in
 * the field's colour swatch.
 */
export function hexToRgb(hex, fallback = [0, 0, 0]) {
  const text = String(hex ?? '').trim()
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)
  if (!m) {
    const color = parseColor(text)
    if (!color) return fallback
    const { r, g, b } = rgb255(color)
    return [r, g, b]
  }
  const h = m[1].length === 3 ? m[1].replace(/./g, c => c + c) : m[1]
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/** [r, g, b] (0-255) to '#rrggbb'. */
export function rgbToHex([r, g, b]) {
  const hex = v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(b)}`
}

/**
 * A colour option as '#rrggbb' for a canvas fillStyle. A canvas ignores a colour it cannot
 * read (a half-typed "#12" leaves it black), so text that is not a colour gives the fallback.
 */
export const hexColor = (value, fallback = '#ffffff') => rgbToHex(hexToRgb(value, hexToRgb(fallback, [255, 255, 255])))

/** True when every pixel is fully opaque. */
export function isOpaque(data) {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false
  return true
}

/** A 256-entry lookup table from a function of one channel value. */
export function lookupTable(fn) {
  const table = new Uint8ClampedArray(256)
  for (let v = 0; v < 256; v++) table[v] = fn(v)
  return table
}

/** Applies lookup tables to red, green and blue (one table for all three, or three). Alpha is kept. */
export function applyTables(imageData, red, green = red, blue = red) {
  const d = imageData.data
  for (let i = 0; i < d.length; i += 4) {
    d[i] = red[d[i]]
    d[i + 1] = green[d[i + 1]]
    d[i + 2] = blue[d[i + 2]]
  }
  return imageData
}

/** Luma of every pixel as floats (0-255). */
export function lumaMap({ data, width, height }) {
  const out = new Float32Array(width * height)
  for (let p = 0, i = 0; p < out.length; p++, i += 4) out[p] = luma(data[i], data[i + 1], data[i + 2])
  return out
}

// ── Colour models (per pixel, no allocations in loops) ───────────────────────

/** r, g, b (0-1) to HSL; writes [h (0-360), s (0-1), l (0-1)] into `out`. */
export function rgbToHslInto(r, g, b, out) {
  const max = r > g ? (r > b ? r : b) : (g > b ? g : b)
  const min = r < g ? (r < b ? r : b) : (g < b ? g : b)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  const d = max - min
  if (d > 1e-9) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
  }
  out[0] = h
  out[1] = s
  out[2] = l
  return out
}

function hueChannel(p, q, t) {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

/** HSL (h in degrees, s and l 0-1) to r, g, b (0-1), written into `out`. */
export function hslToRgbInto(h, s, l, out) {
  if (s <= 0) {
    out[0] = l
    out[1] = l
    out[2] = l
    return out
  }
  const hh = (((h % 360) + 360) % 360) / 360
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  out[0] = hueChannel(p, q, hh + 1 / 3)
  out[1] = hueChannel(p, q, hh)
  out[2] = hueChannel(p, q, hh - 1 / 3)
  return out
}

/** sRGB byte to linear light (0-1). */
export const SRGB_TO_LINEAR = (() => {
  const t = new Float32Array(256)
  for (let v = 0; v < 256; v++) {
    const c = v / 255
    t[v] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return t
})()

const LINEAR_STEPS = 4096
const LINEAR_TO_SRGB_TABLE = (() => {
  const t = new Uint8ClampedArray(LINEAR_STEPS + 1)
  for (let i = 0; i <= LINEAR_STEPS; i++) {
    const c = i / LINEAR_STEPS
    t[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
  }
  return t
})()

/** Linear light (any number, clipped to 0-1) to an sRGB byte. */
export function linearToSrgbByte(v) {
  if (!(v > 0)) return 0
  if (v >= 1) return 255
  return LINEAR_TO_SRGB_TABLE[Math.round(v * LINEAR_STEPS)]
}

// ── Blurs ───────────────────────────────────────────────────────────────────

/**
 * How to blur a line with a Gaussian of standard deviation sigma: an exact kernel for
 * small sigma (sharpening, previews of big photos), otherwise three box blurs, which
 * come within a few percent of a Gaussian and cost the same at any radius.
 */
export function blurPlan(sigma) {
  if (!(sigma > 0.05)) return null
  if (sigma < 2) {
    const radius = Math.ceil(sigma * 3)
    const kernel = new Float32Array(radius * 2 + 1)
    let sum = 0
    for (let k = -radius; k <= radius; k++) {
      const w = Math.exp(-(k * k) / (2 * sigma * sigma))
      kernel[k + radius] = w
      sum += w
    }
    for (let k = 0; k < kernel.length; k++) kernel[k] /= sum
    return { kernel, radius }
  }
  // Box widths for three passes (P. Kovesi, "Fast Almost-Gaussian Filtering", 2010):
  // odd widths whose variances add up to sigma².
  const n = 3
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1)
  let lower = Math.floor(ideal)
  if (lower % 2 === 0) lower--
  const upper = lower + 2
  const m = Math.round((12 * sigma * sigma - n * lower * lower - 4 * n * lower - 3 * n) / (-4 * lower - 4))
  const boxes = []
  for (let i = 0; i < n; i++) boxes.push(((i < m ? lower : upper) - 1) / 2)
  return { boxes }
}

/** Box blur of src[0..n) into dst with radius r; samples past the ends repeat the end values. */
export function boxBlurLine(src, dst, n, r) {
  if (r <= 0) {
    for (let i = 0; i < n; i++) dst[i] = src[i]
    return
  }
  const last = n - 1
  const at = i => src[i < 0 ? 0 : i > last ? last : i]
  let sum = 0
  for (let k = -r; k <= r; k++) sum += at(k)
  const scale = 1 / (2 * r + 1)
  for (let i = 0; i < n; i++) {
    dst[i] = sum * scale
    sum += at(i + r + 1) - at(i - r)
  }
}

/** Blurs line[0..n) in place following a plan from blurPlan(); tmp must hold n values. */
export function blurLine(line, tmp, n, plan) {
  if (!plan || n < 2) return
  if (plan.kernel) {
    const { kernel, radius } = plan
    const last = n - 1
    for (let i = 0; i < n; i++) tmp[i] = line[i]
    for (let i = 0; i < n; i++) {
      let acc = 0
      for (let k = -radius; k <= radius; k++) {
        const j = i + k
        acc += kernel[k + radius] * tmp[j < 0 ? 0 : j > last ? last : j]
      }
      line[i] = acc
    }
    return
  }
  const [a, b, c] = plan.boxes
  boxBlurLine(line, tmp, n, a)
  boxBlurLine(tmp, line, n, b)
  boxBlurLine(line, tmp, n, c)
  for (let i = 0; i < n; i++) line[i] = tmp[i]
}

/** Gaussian blur of a float map (width × height) in place. */
export function blurMap(values, width, height, sigma) {
  const plan = blurPlan(sigma)
  if (!plan) return values
  const line = new Float32Array(Math.max(width, height))
  const tmp = new Float32Array(Math.max(width, height))
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) line[x] = values[row + x]
    blurLine(line, tmp, width, plan)
    for (let x = 0; x < width; x++) values[row + x] = line[x]
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) line[y] = values[y * width + x]
    blurLine(line, tmp, height, plan)
    for (let y = 0; y < height; y++) values[y * width + x] = line[y]
  }
  return values
}

/**
 * Gaussian blur of an RGBA image in place, with image edges repeated outwards.
 * Colours are averaged by alpha (premultiplied), so transparent pixels never darken or
 * tint their neighbours. With blurAlpha the outline softens too; otherwise every pixel
 * keeps its own alpha.
 * Opaque images (most photos) are blurred in place, line by line. Images with
 * transparency go through float maps one channel at a time, because premultiplied
 * colours rounded to bytes would shift semi-transparent pixels by several levels.
 */
export function blurImageData(imageData, sigma, { blurAlpha = false } = {}) {
  const { data, width: w, height: h } = imageData
  const plan = blurPlan(sigma)
  if (!plan || !w || !h) return imageData
  if (!isOpaque(data)) return blurTransparent(imageData, sigma, blurAlpha)
  const line = new Float32Array(Math.max(w, h))
  const tmp = new Float32Array(Math.max(w, h))
  const stride = w * 4
  for (let y = 0; y < h; y++) {
    const row = y * stride
    for (let c = 0; c < 3; c++) {
      for (let x = 0, i = row + c; x < w; x++, i += 4) line[x] = data[i]
      blurLine(line, tmp, w, plan)
      for (let x = 0, i = row + c; x < w; x++, i += 4) data[i] = line[x]
    }
  }
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 3; c++) {
      for (let y = 0, i = x * 4 + c; y < h; y++, i += stride) line[y] = data[i]
      blurLine(line, tmp, h, plan)
      for (let y = 0, i = x * 4 + c; y < h; y++, i += stride) data[i] = line[y]
    }
  }
  return imageData
}

function blurTransparent(imageData, sigma, blurAlpha) {
  const { data, width: w, height: h } = imageData
  const n = w * h
  const alpha = new Uint8Array(n)
  const weight = new Float32Array(n)
  for (let p = 0; p < n; p++) {
    alpha[p] = data[p * 4 + 3]
    weight[p] = alpha[p]
  }
  blurMap(weight, w, h, sigma)
  const map = new Float32Array(n)
  for (let c = 0; c < 3; c++) {
    for (let p = 0; p < n; p++) map[p] = data[p * 4 + c] * alpha[p]
    blurMap(map, w, h, sigma)
    for (let p = 0; p < n; p++) data[p * 4 + c] = weight[p] > 1e-3 ? map[p] / weight[p] : 0
  }
  if (blurAlpha) for (let p = 0; p < n; p++) data[p * 4 + 3] = weight[p]
  return imageData
}

/** Bilinear sample of a float map at (x, y) in pixel-centre coordinates, clamped to the edges. */
export function sampleMap(values, width, height, x, y) {
  const fx = clamp(x - 0.5, 0, width - 1)
  const fy = clamp(y - 0.5, 0, height - 1)
  const x0 = fx | 0
  const y0 = fy | 0
  const x1 = x0 + 1 < width ? x0 + 1 : x0
  const y1 = y0 + 1 < height ? y0 + 1 : y0
  const tx = fx - x0
  const ty = fy - y0
  const top = values[y0 * width + x0] * (1 - tx) + values[y0 * width + x1] * tx
  const bottom = values[y1 * width + x0] * (1 - tx) + values[y1 * width + x1] * tx
  return top * (1 - ty) + bottom * ty
}

/** Block column (or row) of every pixel for blocks `size` wide, and how many pixels each block has. */
export function blockIndex(length, size) {
  const s = Math.max(1, size)
  const count = Math.max(1, Math.ceil(length / s))
  const of = new Int32Array(length)
  const pixels = new Int32Array(count)
  for (let x = 0; x < length; x++) {
    const b = Math.min(count - 1, Math.floor(x / s))
    of[x] = b
    pixels[b]++
  }
  return { count, of, pixels }
}

/**
 * Averages of axis-aligned blocks of `size` pixels (fractional sizes allowed): a block grid
 * of cols × rows with alpha-weighted colour and plain-average alpha. `channels` 1 gives luma.
 * Returns { cols, rows, colOf, rowOf, values: Float32Array (cols × rows × channels), alpha (0-255) }.
 */
export function blockAverages({ data, width, height }, size, channels = 3) {
  const X = blockIndex(width, size)
  const Y = blockIndex(height, size)
  const cols = X.count
  const rows = Y.count
  const cells = cols * rows
  const values = new Float32Array(cells * channels) // sums first, then averages
  const alpha = new Float32Array(cells) // alpha sums first, then averages
  for (let y = 0; y < height; y++) {
    const rowBase = Y.of[y] * cols
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      const cell = rowBase + X.of[x]
      const a = data[i + 3]
      alpha[cell] += a
      if (channels === 1) values[cell] += a * luma(data[i], data[i + 1], data[i + 2])
      else {
        const o = cell * channels
        values[o] += a * data[i]
        values[o + 1] += a * data[i + 1]
        values[o + 2] += a * data[i + 2]
      }
    }
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = row * cols + col
      const weight = alpha[cell]
      for (let c = 0; c < channels; c++) values[cell * channels + c] = weight > 0 ? values[cell * channels + c] / weight : 0
      alpha[cell] = weight / (X.pixels[col] * Y.pixels[row])
    }
  }
  return { cols, rows, colOf: X.of, rowOf: Y.of, values, alpha }
}

// ── Randomness for textures (decoration only, deterministic) ─────────────────

/** A well-mixed 32-bit hash of integer coordinates, as a number in [0, 1). */
export function hash3(x, y, z = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul((z | 0) + 0x3c6ef372, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** Small seeded generator (mulberry32) for repeatable choices such as k-means seeds. */
export function seededRandom(seed = 1) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** smoothstep: 0 below edge0, 1 above edge1, smooth in between (a hard step when they meet). */
export function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x < edge0 ? 0 : 1
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}
