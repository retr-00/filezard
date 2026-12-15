// Image Color Extractor and Image to Color Palette (FileTool specs). The browser decodes the
// image; everything after that is plain pixel maths tested in Node: the main colours come
// from a k-means palette in OKLab (image-edit-quantize.js), exact colours from counting
// pixel values. Fully or mostly transparent pixels are skipped. Results: a table of codes,
// copyable code in several formats and a PNG strip of swatches.
import { preset, formatNumber } from '../util.js'
import { formatColor, nearestNamedColor } from '../design/color.js'
import { colorHistogram, kmeansPalette, toLab } from './image-edit-quantize.js'
import { rgbToHex, num } from './image-edit-pixels.js'
import { browserCodec } from './image-edit-codec.js'

const ANALYSIS_SIDE = 400
const EXACT_PIXELS = 4_000_000

/** Main colours: up to `count` clusters of similar shades. Returns { colors, total }. */
export function dominantColors({ data }, count) {
  const hist = colorHistogram()
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    hist.add(data[i], data[i + 1], data[i + 2])
    total++
  }
  return { colors: total ? kmeansPalette(hist.points(), count) : [], total }
}

/**
 * The `count` most frequent exact pixel values (ties: the lower RGB value first).
 * Returns { colors, total, distinct }. Each colour is packed into one number and the numbers
 * are sorted, so equal colours sit together and are counted in one pass. For a photo with
 * millions of different colours this is far quicker and smaller than a map of every colour.
 */
export function exactColors({ data }, count) {
  const keys = new Uint32Array(data.length / 4)
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    keys[total++] = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
  }
  const sorted = keys.subarray(0, total).sort()
  const k = Math.max(1, count)
  const top = [] // [key, pixels], most pixels first; keys arrive in rising order, so ties keep the lower key first
  let distinct = 0
  for (let i = 0; i < total;) {
    const key = sorted[i]
    let j = i + 1
    while (j < total && sorted[j] === key) j++
    distinct++
    const n = j - i
    if (top.length < k || n > top[top.length - 1][1]) {
      let at = top.length
      while (at > 0 && top[at - 1][1] < n) at--
      top.splice(at, 0, [key, n])
      if (top.length > k) top.pop()
    }
    i = j
  }
  const colors = top.map(([key, n]) => ({ r: key >> 16, g: (key >> 8) & 255, b: key & 255, weight: n, share: n / total }))
  return { colors: total ? colors : [], total, distinct }
}

/** OKLCH lightness, chroma and hue of a 0-255 colour. */
function lch({ r, g, b }) {
  const [l, a, bb] = toLab(r, g, b)
  return { l, c: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 }
}

/** 'share' (most common first), 'light' (light to dark) or 'hue' (greys first, then around the wheel). */
export function orderColors(colors, order = 'share') {
  const list = colors.map(c => ({ ...c, lch: lch(c) }))
  if (order === 'light') list.sort((a, b) => b.lch.l - a.lch.l)
  else if (order === 'hue') {
    const grey = c => c.lch.c < 0.03
    list.sort((a, b) => (grey(a) !== grey(b) ? (grey(a) ? -1 : 1) : grey(a) ? b.lch.l - a.lch.l : a.lch.h - b.lch.h))
  } else list.sort((a, b) => b.share - a.share)
  return list.map(({ lch: _, ...c }) => c)
}

const hexOf = c => rgbToHex([c.r, c.g, c.b])
const unit = c => ({ r: c.r / 255, g: c.g / 255, b: c.b / 255, alpha: 1 })
const percent = share => `${formatNumber(share * 100, share >= 0.1 ? 0 : 1)}%`

export const EXPORT_FORMATS = [
  { value: 'hex', label: 'HEX list', ext: 'txt' },
  { value: 'rgb', label: 'RGB list', ext: 'txt' },
  { value: 'css', label: 'CSS custom properties', ext: 'css' },
  { value: 'scss', label: 'SCSS variables', ext: 'scss' },
  { value: 'tailwind', label: 'Tailwind CSS v4 theme', ext: 'css' },
  { value: 'json', label: 'JSON', ext: 'json' },
  { value: 'gpl', label: 'GIMP / Inkscape palette (.gpl)', ext: 'gpl' },
]

/** A safe base for file and palette names: "My photo.final.jpg" → "my-photo-final". */
export function paletteName(fileName) {
  const stem = String(fileName || '').replace(/\.[^.]+$/, '')
  return stem.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'palette'
}

/**
 * The colours as code in one of EXPORT_FORMATS. Names that start with a digit (phone photos
 * such as "20240501_093012.jpg") get a "palette-" prefix, because SCSS variable names cannot
 * start with one; CSS, Tailwind and GIMP use the same name so the outputs match.
 */
export function exportPalette(colors, format = 'hex', rawName = 'palette') {
  const name = /^[a-z_]/i.test(rawName) ? rawName : `palette-${rawName}`
  const hexes = colors.map(hexOf)
  switch (format) {
    case 'rgb': return colors.map(c => `rgb(${c.r}, ${c.g}, ${c.b})`).join('\n')
    case 'css': return `:root {\n${hexes.map((h, i) => `  --${name}-${i + 1}: ${h};`).join('\n')}\n}`
    case 'scss': return hexes.map((h, i) => `$${name}-${i + 1}: ${h};`).join('\n')
    case 'tailwind': return `@theme {\n${hexes.map((h, i) => `  --color-${name}-${i + 1}: ${h};`).join('\n')}\n}`
    case 'json': return JSON.stringify(colors.map(c => ({ hex: hexOf(c), rgb: [c.r, c.g, c.b], share: Math.round(c.share * 1000) / 10 })), null, 2)
    case 'gpl': {
      const pad = v => String(v).padStart(3, ' ')
      const lines = colors.map((c, i) => `${pad(c.r)} ${pad(c.g)} ${pad(c.b)}\t${name}-${i + 1} ${hexes[i]}`)
      return ['GIMP Palette', `Name: ${name}`, `Columns: ${Math.min(colors.length, 8)}`, '#', ...lines].join('\n')
    }
    default: return hexes.join('\n')
  }
}

/** A strip of equal swatches, `size` pixels square each, as RGBA pixels. */
export function paletteImage(colors, size = 120) {
  const width = Math.max(1, colors.length) * size
  const data = new Uint8ClampedArray(width * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < width; x++) {
      const c = colors[Math.floor(x / size)]
      if (!c) continue
      data.set([c.r, c.g, c.b, 255], (y * width + x) * 4)
    }
  }
  return { data, width, height: size }
}

/** Everything but the swatch image: stats, table and code, from decoded pixels. */
export function colorReport(pixels, o, fileName = 'image') {
  const exact = o.method === 'exact'
  const count = num(o.count, 8, 2, 16)
  const found = exact ? exactColors(pixels, count) : dominantColors(pixels, count)
  if (!found.total) return { error: 'This image is fully transparent, so it has no colours to list.' }
  const colors = orderColors(found.colors, o.order)
  const top = found.colors.reduce((best, c) => (c.share > best.share ? c : best))
  const name = paletteName(fileName)
  const format = EXPORT_FORMATS.find(f => f.value === o.format) || EXPORT_FORMATS[0]
  const notes = []
  if (exact && found.distinct > 5000) notes.push(`This picture holds ${formatNumber(found.distinct)} different exact colours (it is a photo or has gradients), so each one covers only a sliver. "Main colours" gives a more useful palette.`)
  if (found.colors.length < count) notes.push(`The picture only has ${found.colors.length} distinct ${found.colors.length === 1 ? 'colour' : 'colours'}.`)
  return {
    colors,
    stats: [
      { label: 'Colours', value: String(colors.length) },
      { label: 'Most common', value: hexOf(top) },
      { label: 'Pixels measured', value: formatNumber(found.total) },
      ...(exact ? [{ label: 'Distinct colours', value: formatNumber(found.distinct) }] : []),
    ],
    table: {
      columns: ['No.', 'HEX', 'RGB', 'HSL', 'Share', 'Closest CSS name'],
      rows: colors.map((c, i) => [String(i + 1), hexOf(c), `rgb(${c.r}, ${c.g}, ${c.b})`, formatColor(unit(c), 'hsl'), percent(c.share), nearestNamedColor(unit(c)).name]),
    },
    text: exportPalette(colors, format.value, name),
    textLabel: format.label,
    textFilename: `${name}-palette.${format.ext}`,
    monospace: true,
    note: notes.join(' ') || undefined,
  }
}

/** FileTool run(): decodes the first image, measures it and paints the swatches. */
export async function extractColors(files, o, { codec = browserCodec } = {}) {
  const file = files[0]
  if (!file) return { error: 'Add an image.' }
  const exact = o.method === 'exact'
  const decoded = await codec.decode(file, exact ? { maxPixels: EXACT_PIXELS } : { maxSide: ANALYSIS_SIDE })
  const report = colorReport(codec.pixels(decoded), o, file.name)
  if (report.error) return report
  const { colors, ...rest } = report
  const swatches = await codec.encode(codec.fromPixels(paletteImage(colors)), 'image/png')
  const shrunk = exact && decoded.width < decoded.originalWidth
    ? `This large image was measured at ${formatNumber(decoded.width)} × ${formatNumber(decoded.height)} pixels, so the shares are close estimates.`
    : ''
  return {
    ...rest,
    outputs: [{ name: `${paletteName(file.name)}-palette.png`, data: swatches, type: 'image/png' }],
    note: [rest.note, shrunk].filter(Boolean).join(' ') || undefined,
  }
}

export const colorExtractor = {
  accept: 'image/*',
  auto: true,
  dropLabel: 'Drop an image to read its colours',
  options: [
    {
      key: 'method', label: 'Find', type: 'select', default: 'dominant',
      choices: [
        { value: 'dominant', label: 'Main colours (similar shades grouped)' },
        { value: 'exact', label: 'Exact colours (logos, icons, screenshots, pixel art)' },
      ],
    },
    { key: 'count', label: 'How many colours', type: 'range', min: 2, max: 16, default: 8 },
    {
      key: 'order', label: 'Order', type: 'select', default: 'share',
      choices: [
        { value: 'share', label: 'Most common first' },
        { value: 'light', label: 'Light to dark' },
        { value: 'hue', label: 'Around the colour wheel' },
      ],
    },
    { key: 'format', label: 'Code format', type: 'select', default: 'hex', choices: EXPORT_FORMATS.map(({ value, label }) => ({ value, label })) },
  ],
  notes: [
    'Main colours are measured on a copy of the image at most 400 pixels across, which is plenty to find them. Transparent pixels are skipped.',
    'The image never leaves your device.',
  ],
  run: (files, options, context) => extractColors(files, options, context),
}

export const imagePalette = preset(colorExtractor, {
  fixed: { method: 'dominant' },
  defaults: { count: 6, order: 'hue', format: 'css' },
  dropLabel: 'Drop an image to make a colour palette from it',
})
