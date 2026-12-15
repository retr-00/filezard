// Colour palette generator (VisualTool spec): colour-wheel harmonies
// (complementary, analogous, triadic…), a monochrome set, or an 11-step
// shade scale (50–950) from one base colour. Hues turn in OKLCH by default,
// which keeps the colours equally light; HSL turns the classic colour wheel.
import {
  readColor, toHex, toGamut, rgbToOklch, oklchToRgb, rgbToHsl, hslToRgb, readableOn, hsvToRgb,
} from './color.js'
import { fmt, escapeXml, SYSTEM_FONTS } from './shared.js'

export const HARMONIES = [
  { value: 'complementary', label: 'Complementary (opposite)', hues: [0, 180] },
  { value: 'analogous', label: 'Analogous (neighbours)', hues: [-60, -30, 0, 30, 60] },
  { value: 'triadic', label: 'Triadic (three evenly spaced)', hues: [0, 120, 240] },
  { value: 'split', label: 'Split complementary', hues: [0, 150, 210] },
  { value: 'tetradic', label: 'Tetradic (rectangle)', hues: [0, 60, 180, 240] },
  { value: 'square', label: 'Square (four evenly spaced)', hues: [0, 90, 180, 270] },
  { value: 'monochromatic', label: 'Monochromatic (one hue, five lightnesses)' },
  { value: 'shades', label: 'Shade scale (50–950)' },
]

// OKLCH lightness for each step of the shade scale, and how much of the base
// chroma each step keeps (pale and very dark steps carry less colour).
const SHADE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const SHADE_LIGHTNESS = [0.971, 0.932, 0.882, 0.809, 0.707, 0.623, 0.546, 0.488, 0.424, 0.379, 0.282]
const SHADE_CHROMA = [0.12, 0.25, 0.45, 0.7, 0.92, 1, 1, 0.92, 0.8, 0.66, 0.5]
const MONO_LIGHTNESS = [0.3, 0.45, 0.6, 0.75, 0.9]

/** Replaces the step whose lightness is closest to the base colour with the base itself. */
function withBase(colors, lightness, base) {
  const target = rgbToOklch(base).l
  let best = 0
  lightness.forEach((l, i) => { if (Math.abs(l - target) < Math.abs(lightness[best] - target)) best = i })
  const out = [...colors]
  out[best] = toGamut(base)
  return { colors: out, baseIndex: best }
}

/**
 * The palette for a base colour: { colors: [{ name, color }], baseIndex }.
 * `wheel` is 'oklch' or 'hsl' (for hue harmonies).
 */
export function generatePalette(base, harmony, wheel = 'oklch') {
  const { l, c, h } = rgbToOklch(base)
  if (harmony === 'shades') {
    const colors = SHADE_LIGHTNESS.map((sl, i) => toGamut(oklchToRgb(sl, c * SHADE_CHROMA[i], h)))
    const placed = withBase(colors, SHADE_LIGHTNESS, base)
    return { colors: placed.colors.map((color, i) => ({ name: String(SHADE_STEPS[i]), color })), baseIndex: placed.baseIndex }
  }
  if (harmony === 'monochromatic') {
    const colors = MONO_LIGHTNESS.map(ml => toGamut(oklchToRgb(ml, c, h)))
    const placed = withBase(colors, MONO_LIGHTNESS, base)
    return { colors: placed.colors.map((color, i) => ({ name: String(i + 1), color })), baseIndex: placed.baseIndex }
  }
  const def = HARMONIES.find(x => x.value === harmony && x.hues)
  if (!def) throw new Error(`Unknown harmony "${harmony}"`)
  const hsl = rgbToHsl(toGamut(base))
  const colors = def.hues.map(offset => (offset === 0
    ? toGamut(base)
    : wheel === 'hsl' ? hslToRgb(hsl.h + offset, hsl.s, hsl.l) : toGamut(oklchToRgb(l, c, h + offset))))
  return { colors: colors.map((color, i) => ({ name: String(i + 1), color })), baseIndex: def.hues.indexOf(0) }
}

const varName = (prefix, name) => `${prefix}-${name}`

/** Code snippets: CSS variables, SCSS, Tailwind v4 theme, JSON and plain hex. */
export function paletteCode(palette, prefixInput) {
  const prefix = String(prefixInput || 'color').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'color'
  const entries = palette.colors.map(({ name, color }) => [name, toHex(color, { alpha: false })])
  return [
    { label: 'CSS variables', text: `:root {\n${entries.map(([n, hex]) => `  --${varName(prefix, n)}: ${hex};`).join('\n')}\n}`, filename: 'palette.css', type: 'text/css' },
    { label: 'Tailwind CSS (v4 theme)', text: `@theme {\n${entries.map(([n, hex]) => `  --color-${varName(prefix, n)}: ${hex};`).join('\n')}\n}` },
    { label: 'SCSS', text: entries.map(([n, hex]) => `$${varName(prefix, n)}: ${hex};`).join('\n'), filename: 'palette.scss', type: 'text/x-scss' },
    { label: 'JSON', text: JSON.stringify(Object.fromEntries(entries), null, 2), filename: 'palette.json', type: 'application/json' },
    { label: 'HEX list', text: entries.map(([, hex]) => hex).join('\n') },
  ]
}

/** Swatches as an SVG image, with each colour's name and hex code. */
export function paletteSvg(palette) {
  const width = 880
  const height = 240
  const w = width / palette.colors.length
  const family = escapeXml(SYSTEM_FONTS.sans)
  const swatches = palette.colors.map(({ name, color }, i) => {
    const hex = toHex(color, { alpha: false })
    const ink = toHex(readableOn(color), { alpha: false })
    const x = i * w
    const cx = fmt(x + w / 2, 1)
    const mark = i === palette.baseIndex ? ' (base)' : ''
    return `<rect x="${fmt(x, 2)}" width="${fmt(w + 0.5, 2)}" height="${height}" fill="${hex}"/>` +
      `<text x="${cx}" y="196" text-anchor="middle" fill="${ink}" font-family="${family}" font-size="12" opacity="0.8">${escapeXml(name + mark)}</text>` +
      `<text x="${cx}" y="216" text-anchor="middle" fill="${ink}" font-family="${family}" font-size="14" font-weight="600">${hex}</text>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${swatches.join('')}</svg>`
}

export const paletteGenerator = {
  options: [
    { key: 'base', label: 'Base colour', type: 'color', default: '#3b82f6' },
    { key: 'harmony', label: 'Palette', type: 'select', default: 'shades', choices: HARMONIES.map(({ value, label }) => ({ value, label })) },
    {
      key: 'wheel', label: 'Colour wheel', type: 'select', default: 'oklch', show: o => HARMONIES.some(x => x.value === o.harmony && x.hues),
      choices: [{ value: 'oklch', label: 'OKLCH (keeps colours equally light)' }, { value: 'hsl', label: 'HSL (classic wheel)' }],
    },
    { key: 'prefix', label: 'Name for the code', type: 'text', default: 'brand', placeholder: 'brand' },
  ],
  render(o) {
    const palette = generatePalette(readColor(o.base, 'Base colour'), o.harmony, o.wheel)
    return { svg: paletteSvg(palette), code: paletteCode(palette, o.prefix) }
  },
  // Decoration only: a new base colour.
  randomize(o) {
    return { ...o, base: toHex(hsvToRgb(Math.random() * 360, 0.55 + Math.random() * 0.35, 0.6 + Math.random() * 0.35)) }
  },
  filename: 'palette',
}
