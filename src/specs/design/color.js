// Colour maths shared by the design tools (DOM-free, tested in Node).
//
// A colour is { r, g, b, alpha }: gamma-encoded sRGB channels where 0–1 is the
// sRGB gamut, and alpha 0–1. Channels can fall outside 0–1 for wide-gamut input
// (oklch(), lab(), display-p3); toGamut() maps those back for hex and rgb output.
//
// Conversions follow CSS Color 4: lab() and lch() use the D50 white point
// (Bradford-adapted from sRGB's D65), oklab() and oklch() use D65.
import { fmt } from './shared.js'

// ── Matrices (CSS Color 4 sample code) ───────────────────────────────────────

const SRGB_TO_XYZ = [
  [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
  [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
  [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
]
const XYZ_TO_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
]
const P3_TO_XYZ = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0, 0.04511338185890264, 1.043944368900976],
]
const D65_TO_D50 = [
  [1.0479297925449969, 0.022946870601609652, -0.05019226628920524],
  [0.02962780877005599, 0.9904344267538799, -0.017073799063418826],
  [-0.009243040646204504, 0.015055191490298152, 0.7518742814281371],
]
const D50_TO_D65 = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
]
const D50_WHITE = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585]

const multiply = (m, [a, b, c]) => [
  m[0][0] * a + m[0][1] * b + m[0][2] * c,
  m[1][0] * a + m[1][1] * b + m[1][2] * c,
  m[2][0] * a + m[2][1] * b + m[2][2] * c,
]

const clamp01 = n => Math.min(1, Math.max(0, n))
const normHue = h => ((h % 360) + 360) % 360
const toRad = d => (d * Math.PI) / 180

// ── Transfer function ───────────────────────────────────────────────────────

/** Gamma-encoded sRGB channel → linear light (extended to negative values). */
export function srgbToLinear(c) {
  const sign = c < 0 ? -1 : 1
  const abs = Math.abs(c)
  return sign * (abs <= 0.04045 ? abs / 12.92 : ((abs + 0.055) / 1.055) ** 2.4)
}

/** Linear light → gamma-encoded sRGB channel. */
export function linearToSrgb(c) {
  const sign = c < 0 ? -1 : 1
  const abs = Math.abs(c)
  return sign * (abs <= 0.0031308 ? abs * 12.92 : 1.055 * abs ** (1 / 2.4) - 0.055)
}

const toLinearRgb = ({ r, g, b }) => [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)]
const fromLinearRgb = ([r, g, b], alpha = 1) => ({ r: linearToSrgb(r), g: linearToSrgb(g), b: linearToSrgb(b), alpha })

// ── XYZ, Lab and LCH (D50) ──────────────────────────────────────────────────

/** sRGB → CIE XYZ with the D65 white point. */
export function rgbToXyz(c) {
  return multiply(SRGB_TO_XYZ, toLinearRgb(c))
}

/** CIE XYZ (D65) → sRGB colour (not clamped). */
export function xyzToRgb(xyz, alpha = 1) {
  return fromLinearRgb(multiply(XYZ_TO_SRGB, xyz), alpha)
}

const LAB_E = 216 / 24389
const LAB_K = 24389 / 27

/** sRGB → CIE Lab (D50, as CSS lab()): { l: 0–100, a, b }. */
export function rgbToLab(c) {
  const xyz = multiply(D65_TO_D50, rgbToXyz(c)).map((v, i) => v / D50_WHITE[i])
  const [fx, fy, fz] = xyz.map(v => (v > LAB_E ? Math.cbrt(v) : (LAB_K * v + 16) / 116))
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

/** CIE Lab (D50) → sRGB colour (not clamped). */
export function labToRgb(l, a, b, alpha = 1) {
  const fy = (l + 16) / 116
  const fx = a / 500 + fy
  const fz = fy - b / 200
  const xyz = [
    fx ** 3 > LAB_E ? fx ** 3 : (116 * fx - 16) / LAB_K,
    l > LAB_K * LAB_E ? fy ** 3 : l / LAB_K,
    fz ** 3 > LAB_E ? fz ** 3 : (116 * fz - 16) / LAB_K,
  ].map((v, i) => v * D50_WHITE[i])
  return xyzToRgb(multiply(D50_TO_D65, xyz), alpha)
}

/** Lab or OKLab { l, a, b } → polar { l, c, h } (hue in degrees, 0 when there is no chroma). */
export function toPolar({ l, a, b }) {
  const c = Math.hypot(a, b)
  const h = c < 1e-7 ? 0 : normHue((Math.atan2(b, a) * 180) / Math.PI)
  return { l, c, h }
}

/** Polar { l, c, h } → { l, a, b }. */
export function fromPolar({ l, c, h }) {
  return { l, a: c * Math.cos(toRad(h)), b: c * Math.sin(toRad(h)) }
}

/** sRGB → CIE LCH (D50, as CSS lch()). */
export const rgbToLch = c => toPolar(rgbToLab(c))

/** CIE LCH (D50) → sRGB colour (not clamped). */
export function lchToRgb(l, c, h, alpha = 1) {
  const lab = fromPolar({ l, c, h })
  return labToRgb(lab.l, lab.a, lab.b, alpha)
}

// ── OKLab and OKLCH (Björn Ottosson, D65) ───────────────────────────────────

/** sRGB → OKLab: { l: 0–1, a, b }. */
export function rgbToOklab(c) {
  const [r, g, b] = toLinearRgb(c)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  }
}

/** OKLab → sRGB colour (not clamped). */
export function oklabToRgb(L, a, b, alpha = 1) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return fromLinearRgb([
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ], alpha)
}

/** sRGB → OKLCH: { l: 0–1, c, h }. */
export const rgbToOklch = c => toPolar(rgbToOklab(c))

/** OKLCH → sRGB colour (not clamped). */
export function oklchToRgb(l, c, h, alpha = 1) {
  const lab = fromPolar({ l, c, h })
  return oklabToRgb(lab.l, lab.a, lab.b, alpha)
}

// ── HSL, HSV, HWB, CMYK ─────────────────────────────────────────────────────

function hueOf(r, g, b, max, delta) {
  if (delta === 0) return 0
  let h
  if (max === r) h = ((g - b) / delta) % 6
  else if (max === g) h = (b - r) / delta + 2
  else h = (r - g) / delta + 4
  return normHue(h * 60)
}

/** sRGB (clamped) → HSL: { h: 0–360, s: 0–1, l: 0–1 }. */
export function rgbToHsl(c) {
  const r = clamp01(c.r), g = clamp01(c.g), b = clamp01(c.b)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const l = (max + min) / 2
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1))
  return { h: hueOf(r, g, b, max, delta), s, l }
}

/** HSL (h degrees, s and l 0–1) → sRGB colour. */
export function hslToRgb(h, s, l, alpha = 1) {
  const k = n => (n + normHue(h) / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return { r: f(0), g: f(8), b: f(4), alpha }
}

/** sRGB (clamped) → HSV/HSB: { h, s: 0–1, v: 0–1 }. */
export function rgbToHsv(c) {
  const r = clamp01(c.r), g = clamp01(c.g), b = clamp01(c.b)
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  return { h: hueOf(r, g, b, max, delta), s: max === 0 ? 0 : delta / max, v: max }
}

/** HSV/HSB → sRGB colour. */
export function hsvToRgb(h, s, v, alpha = 1) {
  const f = n => {
    const k = (n + normHue(h) / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return { r: f(5), g: f(3), b: f(1), alpha }
}

/** sRGB (clamped) → HWB: { h, w: 0–1, b: 0–1 }. */
export function rgbToHwb(c) {
  const r = clamp01(c.r), g = clamp01(c.g), b = clamp01(c.b)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  return { h: hueOf(r, g, b, max, max - min), w: min, b: 1 - max }
}

/** HWB → sRGB colour. Whiteness plus blackness of 1 or more gives a grey. */
export function hwbToRgb(h, w, bl, alpha = 1) {
  if (w + bl >= 1) {
    const grey = w / (w + bl)
    return { r: grey, g: grey, b: grey, alpha }
  }
  const pure = hslToRgb(h, 1, 0.5)
  const scale = v => v * (1 - w - bl) + w
  return { r: scale(pure.r), g: scale(pure.g), b: scale(pure.b), alpha }
}

/** sRGB (clamped) → naive CMYK (0–1 each, no colour profile). */
export function rgbToCmyk(c) {
  const r = clamp01(c.r), g = clamp01(c.g), b = clamp01(c.b)
  const k = 1 - Math.max(r, g, b)
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 1 }
  return { c: (1 - r - k) / (1 - k), m: (1 - g - k) / (1 - k), y: (1 - b - k) / (1 - k), k }
}

/** Naive CMYK → sRGB colour. */
export function cmykToRgb(c, m, y, k, alpha = 1) {
  return { r: (1 - c) * (1 - k), g: (1 - m) * (1 - k), b: (1 - y) * (1 - k), alpha }
}

// ── Gamut ───────────────────────────────────────────────────────────────────

/** True when every channel is inside the sRGB gamut (with a little rounding slack). */
export function inGamut(c, epsilon = 1e-5) {
  return [c.r, c.g, c.b].every(v => v >= -epsilon && v <= 1 + epsilon)
}

/** Clips channels to 0–1 and alpha to 0–1. */
export function clampColor(c) {
  return { r: clamp01(c.r), g: clamp01(c.g), b: clamp01(c.b), alpha: clamp01(c.alpha ?? 1) }
}

/**
 * Brings a colour into the sRGB gamut the way CSS Color 4 suggests: keep its
 * OKLCH lightness and hue and lower the chroma until it fits, then clip.
 */
export function toGamut(c) {
  const alpha = c.alpha ?? 1
  if (inGamut(c)) return clampColor({ ...c, alpha })
  const { l, c: chroma, h } = rgbToOklch(c)
  if (l >= 1) return { r: 1, g: 1, b: 1, alpha }
  if (l <= 0) return { r: 0, g: 0, b: 0, alpha }
  let low = 0
  let high = chroma
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2
    if (inGamut(oklchToRgb(l, mid, h))) low = mid
    else high = mid
  }
  return clampColor({ ...oklchToRgb(l, low, h), alpha })
}

// ── Parsing ─────────────────────────────────────────────────────────────────

// CSS named colours (CSS Color 4), name:hex.
const NAMED_SOURCE =
  'aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,' +
  'black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,' +
  'chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,' +
  'darkblue:00008b,darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,' +
  'darkkhaki:bdb76b,darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,' +
  'darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f,darkslategrey:2f4f4f,' +
  'darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff,dimgray:696969,dimgrey:696969,' +
  'dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,fuchsia:ff00ff,gainsboro:dcdcdc,' +
  'ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,grey:808080,' +
  'honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,' +
  'lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,' +
  'lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,' +
  'lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,lightslategrey:778899,' +
  'lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,magenta:ff00ff,maroon:800000,' +
  'mediumaquamarine:66cdaa,mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,' +
  'mediumslateblue:7b68ee,mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,' +
  'midnightblue:191970,mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,' +
  'oldlace:fdf5e6,olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,' +
  'palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9,peru:cd853f,' +
  'pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:663399,red:ff0000,rosybrown:bc8f8f,' +
  'royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,seagreen:2e8b57,seashell:fff5ee,' +
  'sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,slategray:708090,slategrey:708090,snow:fffafa,' +
  'springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,' +
  'violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32'

/** CSS named colours as a Map of name → "#rrggbb". */
export const NAMED_COLORS = new Map(NAMED_SOURCE.split(',').map(pair => {
  const [name, hex] = pair.split(':')
  return [name, `#${hex}`]
}))

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i

/** A plain number, or null. */
function num(token) {
  return token !== undefined && NUMBER.test(token) ? Number(token) : null
}

/** A number or percentage: percentages are scaled so 100% = `full`. 'none' is 0. */
function numOrPercent(token, full) {
  if (token === 'none') return 0
  if (typeof token === 'string' && token.endsWith('%')) {
    const n = num(token.slice(0, -1))
    return n === null ? null : (n / 100) * full
  }
  return num(token)
}

/** A hue in degrees from a number or an angle (deg, rad, grad, turn). 'none' is 0. */
function hue(token) {
  if (token === 'none') return 0
  const m = /^(.*?)(deg|rad|grad|turn)?$/.exec(token || '')
  const n = num(m[1])
  if (n === null) return null
  const unit = m[2] || 'deg'
  return unit === 'deg' ? n : unit === 'rad' ? (n * 180) / Math.PI : unit === 'grad' ? n * 0.9 : n * 360
}

/** Alpha from a number (0–1) or a percentage, clamped; missing means 1. */
function alphaOf(token) {
  if (token === undefined) return 1
  const a = numOrPercent(token, 1)
  return a === null ? null : clamp01(a)
}

function parseHex(text) {
  const m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)
  if (!m) return null
  let hex = m[1]
  if (hex.length <= 4) hex = [...hex].map(ch => ch + ch).join('')
  const byte = i => parseInt(hex.slice(i, i + 2), 16) / 255
  return { r: byte(0), g: byte(2), b: byte(4), alpha: hex.length === 8 ? byte(6) : 1 }
}

/** Splits the inside of a colour function into channel tokens and an optional alpha token. */
function splitArgs(body) {
  const text = body.trim()
  if (text.includes(',')) {
    const parts = text.split(',').map(s => s.trim())
    if (parts.some(p => !p || /\s/.test(p))) return null
    return { channels: parts.slice(0, 3), alpha: parts[3], count: parts.length, legacy: true }
  }
  const [main, alpha, extra] = text.split('/')
  if (extra !== undefined) return null
  const channels = main.trim().split(/\s+/).filter(Boolean)
  if (alpha !== undefined && !alpha.trim()) return null
  return { channels, alpha: alpha?.trim(), count: channels.length + (alpha !== undefined ? 1 : 0), legacy: false }
}

const COLOR_SPACES = {
  srgb: ([r, g, b], alpha) => ({ r, g, b, alpha }),
  'srgb-linear': (rgb, alpha) => fromLinearRgb(rgb, alpha),
  'display-p3': (rgb, alpha) => xyzToRgb(multiply(P3_TO_XYZ, rgb.map(srgbToLinear)), alpha),
  xyz: (xyz, alpha) => xyzToRgb(xyz, alpha),
  'xyz-d65': (xyz, alpha) => xyzToRgb(xyz, alpha),
  'xyz-d50': (xyz, alpha) => xyzToRgb(multiply(D50_TO_D65, xyz), alpha),
}

function parseFunction(name, body) {
  if (name === 'color') {
    const [space, ...rest] = body.trim().split(/\s+/)
    const args = splitArgs(rest.join(' '))
    const convert = COLOR_SPACES[space]
    if (!convert || !args || args.legacy || args.channels.length !== 3) return null
    const values = args.channels.map(t => numOrPercent(t, 1))
    const alpha = alphaOf(args.alpha)
    if (values.includes(null) || alpha === null) return null
    return convert(values, alpha)
  }

  const args = splitArgs(body)
  if (!args || args.channels.length !== 3 || args.count > 4) return null
  const [t1, t2, t3] = args.channels
  const alpha = alphaOf(args.alpha)
  if (alpha === null) return null

  switch (name) {
    case 'rgb':
    case 'rgba': {
      const values = [t1, t2, t3].map(t => numOrPercent(t, 255))
      if (values.includes(null)) return null
      const [r, g, b] = values.map(v => clamp01(v / 255))
      return { r, g, b, alpha }
    }
    case 'hsl':
    case 'hsla': {
      const h = hue(t1)
      const s = numOrPercent(t2, 100)
      const l = numOrPercent(t3, 100)
      if (h === null || s === null || l === null) return null
      return hslToRgb(h, clamp01(s / 100), clamp01(l / 100), alpha)
    }
    case 'hwb': {
      if (args.legacy) return null
      const h = hue(t1)
      const w = numOrPercent(t2, 100)
      const b = numOrPercent(t3, 100)
      if (h === null || w === null || b === null) return null
      return hwbToRgb(h, clamp01(w / 100), clamp01(b / 100), alpha)
    }
    case 'lab':
    case 'oklab': {
      if (args.legacy) return null
      const ok = name === 'oklab'
      const l = numOrPercent(t1, ok ? 1 : 100)
      const a = numOrPercent(t2, ok ? 0.4 : 125)
      const b = numOrPercent(t3, ok ? 0.4 : 125)
      if (l === null || a === null || b === null) return null
      const L = Math.min(Math.max(l, 0), ok ? 1 : 100)
      return ok ? oklabToRgb(L, a, b, alpha) : labToRgb(L, a, b, alpha)
    }
    case 'lch':
    case 'oklch': {
      if (args.legacy) return null
      const ok = name === 'oklch'
      const l = numOrPercent(t1, ok ? 1 : 100)
      const c = numOrPercent(t2, ok ? 0.4 : 150)
      const h = hue(t3)
      if (l === null || c === null || h === null) return null
      const L = Math.min(Math.max(l, 0), ok ? 1 : 100)
      return ok ? oklchToRgb(L, Math.max(0, c), h, alpha) : lchToRgb(L, Math.max(0, c), h, alpha)
    }
    default:
      return null
  }
}

/**
 * Reads any CSS colour: hex (#rgb, #rgba, #rrggbb, #rrggbbaa, also without "#"),
 * a colour name, transparent, rgb()/rgba(), hsl()/hsla(), hwb(), lab(), lch(),
 * oklab(), oklch() and color(srgb | srgb-linear | display-p3 | xyz | xyz-d50 | xyz-d65 …).
 * Returns { r, g, b, alpha } or null when the text is not a colour.
 */
export function parseColor(input) {
  if (typeof input !== 'string') return null
  const text = input.trim().toLowerCase()
  if (!text || text.length > 200) return null
  if (text === 'transparent') return { r: 0, g: 0, b: 0, alpha: 0 }
  if (NAMED_COLORS.has(text)) return parseHex(NAMED_COLORS.get(text))
  const hex = parseHex(text)
  if (hex) return hex
  const fn = /^([a-z]+)\(([^()]*)\)$/.exec(text)
  if (!fn) return null
  const color = parseFunction(fn[1], fn[2])
  if (!color || ![color.r, color.g, color.b, color.alpha].every(Number.isFinite)) return null
  return color
}

/**
 * Like parseColor, but throws an error with a plain explanation (shown by the
 * tool shells) when the text is not a colour. `label` names the field.
 */
export function readColor(value, label = 'Colour') {
  const color = parseColor(value)
  if (!color) {
    const shown = String(value ?? '').trim().slice(0, 40)
    throw new Error(shown
      ? `${label}: “${shown}” is not a colour. Use a hex code such as #1e90ff, rgb(), hsl() or a colour name.`
      : `${label}: enter a colour, such as #1e90ff.`)
  }
  return color
}

// ── Output ──────────────────────────────────────────────────────────────────

const to255 = v => Math.round(clamp01(v) * 255)

/** 0–255 channel values of the gamut-mapped colour. */
export function rgb255(c) {
  const g = toGamut(c)
  return { r: to255(g.r), g: to255(g.g), b: to255(g.b), alpha: g.alpha }
}

/** "#rrggbb", or "#rrggbbaa" when the colour is not opaque (and `alpha` is not false). */
export function toHex(c, { alpha = true } = {}) {
  const { r, g, b, alpha: a } = rgb255(c)
  const hex = n => n.toString(16).padStart(2, '0')
  const out = `#${hex(r)}${hex(g)}${hex(b)}`
  return alpha && a < 1 ? out + hex(to255(a)) : out
}

const alphaText = a => fmt(a, 3)

/**
 * The colour for CSS output: "#rrggbb" when opaque, "rgba(r, g, b, a)" otherwise.
 * `alpha` overrides the colour's own alpha (for shadow and overlay colours).
 */
export function cssColor(c, alpha = c.alpha ?? 1) {
  const { r, g, b } = rgb255(c)
  if (alpha >= 1) return toHex({ ...c, alpha: 1 })
  return `rgba(${r}, ${g}, ${b}, ${alphaText(clamp01(alpha))})`
}

/** Formats a colour in one notation. Non-CSS notations (hsv, cmyk) are for design apps. */
export function formatColor(c, format) {
  const a = c.alpha ?? 1
  const slash = a < 1 ? ` / ${alphaText(a)}` : ''
  const mapped = toGamut(c)
  switch (format) {
    case 'hex': return toHex(c)
    case 'rgb': {
      const { r, g, b } = rgb255(c)
      return a < 1 ? `rgba(${r}, ${g}, ${b}, ${alphaText(a)})` : `rgb(${r}, ${g}, ${b})`
    }
    case 'hsl': {
      const { h, s, l } = rgbToHsl(mapped)
      const body = `${fmt(h, 1)}, ${fmt(s * 100, 1)}%, ${fmt(l * 100, 1)}%`
      return a < 1 ? `hsla(${body}, ${alphaText(a)})` : `hsl(${body})`
    }
    case 'hwb': {
      const { h, w, b } = rgbToHwb(mapped)
      return `hwb(${fmt(h, 1)} ${fmt(w * 100, 1)}% ${fmt(b * 100, 1)}%${slash})`
    }
    case 'lab': {
      const { l, a: aa, b } = rgbToLab(c)
      return `lab(${fmt(l, 2)}% ${fmt(aa, 2)} ${fmt(b, 2)}${slash})`
    }
    case 'lch': {
      const { l, c: ch, h } = rgbToLch(c)
      return `lch(${fmt(l, 2)}% ${fmt(ch, 2)} ${fmt(h, 2)}${slash})`
    }
    case 'oklab': {
      const { l, a: aa, b } = rgbToOklab(c)
      return `oklab(${fmt(l * 100, 2)}% ${fmt(aa, 4)} ${fmt(b, 4)}${slash})`
    }
    case 'oklch': {
      const { l, c: ch, h } = rgbToOklch(c)
      return `oklch(${fmt(l * 100, 2)}% ${fmt(ch, 4)} ${fmt(h, 2)}${slash})`
    }
    case 'hsv': {
      const { h, s, v } = rgbToHsv(mapped)
      return `hsv(${fmt(h, 1)}, ${fmt(s * 100, 1)}%, ${fmt(v * 100, 1)}%)`
    }
    case 'cmyk': {
      const { c: cc, m, y, k } = rgbToCmyk(mapped)
      const p = v => `${fmt(v * 100, 1)}%`
      return `cmyk(${p(cc)}, ${p(m)}, ${p(y)}, ${p(k)})`
    }
    default:
      throw new Error(`Unknown colour format "${format}"`)
  }
}

export const COLOR_FORMATS = [
  { key: 'hex', label: 'HEX' },
  { key: 'rgb', label: 'RGB' },
  { key: 'hsl', label: 'HSL' },
  { key: 'hwb', label: 'HWB' },
  { key: 'lab', label: 'LAB (CIE, D50)' },
  { key: 'lch', label: 'LCH (CIE, D50)' },
  { key: 'oklab', label: 'OKLAB' },
  { key: 'oklch', label: 'OKLCH' },
  { key: 'hsv', label: 'HSB / HSV (design apps)' },
  { key: 'cmyk', label: 'CMYK (rough, no colour profile)' },
]

/** Every notation for a colour: [{ key, label, value }]. */
export function colorFormats(c) {
  return COLOR_FORMATS.map(f => ({ ...f, value: formatColor(c, f.key) }))
}

// ── Comparison, mixing and contrast ─────────────────────────────────────────

/** Perceptual difference (ΔE in OKLab; about 0.02 is just noticeable). */
export function deltaE(c1, c2) {
  const a = rgbToOklab(c1)
  const b = rgbToOklab(c2)
  return Math.hypot(a.l - b.l, a.a - b.a, a.b - b.b)
}

let namedList = null

/** The closest CSS colour name: { name, hex, distance, exact }. */
export function nearestNamedColor(c) {
  if (!namedList) {
    const seen = new Set()
    namedList = []
    for (const [name, hex] of NAMED_COLORS) {
      if (seen.has(hex)) continue // aqua/cyan, gray/grey…: keep the first spelling
      seen.add(hex)
      namedList.push({ name, hex, color: parseHex(hex) })
    }
  }
  const target = toGamut({ ...c, alpha: 1 })
  let best = null
  for (const entry of namedList) {
    const distance = deltaE(target, entry.color)
    if (!best || distance < best.distance) best = { name: entry.name, hex: entry.hex, distance }
  }
  return { ...best, exact: toHex(target, { alpha: false }) === best.hex }
}

/** Mixes two colours: t = 0 gives a, t = 1 gives b. space 'srgb' (like color-mix) or 'oklab'. */
export function mix(a, b, t, space = 'srgb') {
  const alpha = (a.alpha ?? 1) + ((b.alpha ?? 1) - (a.alpha ?? 1)) * t
  if (space === 'oklab') {
    const p = rgbToOklab(a)
    const q = rgbToOklab(b)
    return oklabToRgb(p.l + (q.l - p.l) * t, p.a + (q.a - p.a) * t, p.b + (q.b - p.b) * t, alpha)
  }
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, alpha }
}

/** Places a semi-transparent colour over a background (as browsers blend, in sRGB). */
export function compositeOver(fg, bg) {
  const back = (bg.alpha ?? 1) < 1 ? compositeOver(bg, { r: 1, g: 1, b: 1, alpha: 1 }) : clampColor(bg)
  const top = clampColor(fg)
  const a = top.alpha
  return { r: top.r * a + back.r * (1 - a), g: top.g * a + back.g * (1 - a), b: top.b * a + back.b * (1 - a), alpha: 1 }
}

/** WCAG 2 relative luminance (0 for black, 1 for white) of the gamut-mapped colour. */
export function relativeLuminance(c) {
  const g = toGamut(c)
  const [r, gg, b] = [g.r, g.g, g.b].map(srgbToLinear)
  return 0.2126 * r + 0.7152 * gg + 0.0722 * b
}

/** WCAG 2 contrast ratio, from 1 (no contrast) to 21 (black on white). */
export function contrastRatio(c1, c2) {
  const l1 = relativeLuminance(c1)
  const l2 = relativeLuminance(c2)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/** "4.54:1", rounded down so a ratio just under a threshold never looks like a pass. */
export function formatRatio(ratio) {
  const floored = Math.floor(ratio * 100 + 1e-9) / 100
  return `${fmt(floored, 2)}:1`
}

/** Black or white, whichever is more readable on the given background. */
export function readableOn(bg) {
  const black = { r: 0, g: 0, b: 0, alpha: 1 }
  const white = { r: 1, g: 1, b: 1, alpha: 1 }
  return contrastRatio(black, bg) >= contrastRatio(white, bg) ? black : white
}

/**
 * Scales each channel by (1 + amount): negative darkens, positive brightens,
 * clipped to the gamut. Used for soft-UI shadows, where pale colours brighten to white.
 */
export function scaleChannels(c, amount) {
  const g = toGamut(c)
  const f = v => clamp01(v * (1 + amount))
  return { r: f(g.r), g: f(g.g), b: f(g.b), alpha: g.alpha }
}

/** Shifts OKLCH lightness by `delta` (−1…1), keeping hue and chroma where the gamut allows. */
export function shiftLightness(c, delta) {
  const { l, c: chroma, h } = rgbToOklch(c)
  return toGamut(oklchToRgb(clamp01(l + delta), chroma, h, c.alpha ?? 1))
}
