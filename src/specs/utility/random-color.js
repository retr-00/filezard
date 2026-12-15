// Random colour generator (VisualTool spec).
// Shuffle draws a new seed with crypto.getRandomValues; the colours come from a
// small seeded generator, so render() stays a pure function of the options
// (changing the format or count keeps the colours already shown).
import { hslToRgb, rgbToHex, hexToRgb, rgbToHsl, luminance, escapeXml } from './color-utils.js'
import { defaultSource } from './random.js'

/** sfc32: a fast, well-mixed 32-bit generator. Returns floats in [0, 1). */
export function seededRandom(seed) {
  let a = 0x9e3779b9
  let b = 0x243f6a88
  let c = 0xb7e15162
  let d = seed >>> 0
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0
    const t = (a + b + d) >>> 0
    d = (d + 1) >>> 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) >>> 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) >>> 0
    return t / 4294967296
  }
  for (let i = 0; i < 12; i++) next() // let the seed spread through the state
  return next
}

export const COLOR_STYLES = [
  { value: 'any', label: 'Any colour' },
  { value: 'vivid', label: 'Bright and vivid' },
  { value: 'pastel', label: 'Pastel' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'muted', label: 'Muted' },
  { value: 'warm', label: 'Warm (reds, oranges, yellows)' },
  { value: 'cool', label: 'Cool (greens, blues, purples)' },
  { value: 'gray', label: 'Shades of grey' },
]

// Hue in degrees, saturation and lightness in percent.
export const STYLE_RANGES = {
  vivid: { h: [0, 360], s: [80, 100], l: [45, 58] },
  pastel: { h: [0, 360], s: [60, 90], l: [80, 90] },
  light: { h: [0, 360], s: [30, 80], l: [72, 92] },
  dark: { h: [0, 360], s: [35, 85], l: [12, 28] },
  muted: { h: [0, 360], s: [12, 35], l: [35, 65] },
  warm: { h: [-20, 60], s: [65, 100], l: [42, 62] },
  cool: { h: [140, 290], s: [40, 90], l: [32, 62] },
  gray: { h: [0, 0], s: [0, 0], l: [5, 95] },
}

const between = ([lo, hi], r) => lo + (hi - lo) * r

/** One random colour (#rrggbb) in a style, from a function returning floats in [0, 1). */
export function randomColor(style, rand) {
  if (style === 'gray') {
    const v = Math.round(between(STYLE_RANGES.gray.l, rand()) * 2.55)
    return rgbToHex([v, v, v])
  }
  const range = STYLE_RANGES[style]
  if (!range) return rgbToHex([rand() * 256, rand() * 256, rand() * 256].map(Math.floor))
  return rgbToHex(hslToRgb(between(range.h, rand()), between(range.s, rand()), between(range.l, rand())))
}

/** `count` colours from a seed; the first n colours do not change when count grows. */
export function palette(seed, count, style) {
  const rand = seededRandom(seed)
  return Array.from({ length: count }, () => randomColor(style, rand))
}

/** A colour written as HEX, RGB or HSL. */
export function formatColor(hex, format) {
  if (format === 'rgb') return `rgb(${hexToRgb(hex).join(', ')})`
  if (format === 'hsl') {
    const [h, s, l] = rgbToHsl(hexToRgb(hex)).map(Math.round)
    return `hsl(${h % 360}, ${s}%, ${l}%)`
  }
  return hex
}

/** Black or white text, whichever reads better on the colour. */
export const textColorOn = hex => (luminance(hex) > 0.179 ? '#000000' : '#ffffff')

const SWATCH_W = 160
const SWATCH_H = 190
const PER_ROW = 6

/** Swatches with their codes printed on them. */
export function swatchesSvg(colors, format) {
  const columns = Math.min(colors.length, PER_ROW)
  const rows = Math.ceil(colors.length / PER_ROW)
  const width = columns * SWATCH_W
  const height = rows * SWATCH_H
  const cells = colors.map((hex, i) => {
    const x = (i % PER_ROW) * SWATCH_W
    const y = Math.floor(i / PER_ROW) * SWATCH_H
    const label = escapeXml(formatColor(hex, format))
    const size = label.length > 16 ? 12 : 15
    return `<rect x="${x}" y="${y}" width="${SWATCH_W}" height="${SWATCH_H}" fill="${hex}"/>` +
      `<text x="${x + SWATCH_W / 2}" y="${y + SWATCH_H - 18}" font-size="${size}" fill="${textColorOn(hex)}" text-anchor="middle">${label}</text>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<g font-family="ui-monospace, Menlo, Consolas, monospace">${cells}</g></svg>`
}

/** A random 32-bit seed from crypto.getRandomValues. */
export const newSeed = () => defaultSource()

// The first palette of this visit; Shuffle replaces it with a fresh seed.
const FIRST_SEED = newSeed()

export const randomColorGenerator = {
  options: [
    { key: 'count', label: 'How many colours', type: 'range', min: 1, max: 12, default: 5 },
    { key: 'style', label: 'Style', type: 'select', default: 'any', choices: COLOR_STYLES },
    {
      key: 'format', label: 'Show codes as', type: 'select', default: 'hex',
      choices: [{ value: 'hex', label: 'HEX (#1a2b3c)' }, { value: 'rgb', label: 'RGB' }, { value: 'hsl', label: 'HSL' }],
    },
  ],
  render(o) {
    const seed = Number.isInteger(o.seed) ? o.seed : FIRST_SEED
    const count = Math.max(1, Math.min(12, Math.round(Number(o.count) || 1)))
    const colors = palette(seed, count, o.style)
    const codes = colors.map(hex => formatColor(hex, o.format))
    return {
      svg: swatchesSvg(colors, o.format),
      code: [
        { label: count === 1 ? 'Colour code' : 'Colour codes', text: codes.join('\n'), filename: 'colors.txt' },
        { label: 'CSS variables', text: `:root {\n${codes.map((c, i) => `  --color-${i + 1}: ${c};`).join('\n')}\n}`, filename: 'colors.css', type: 'text/css' },
      ],
    }
  },
  randomize: o => ({ ...o, seed: newSeed() }),
  filename: 'random-colors',
}
