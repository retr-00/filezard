// Screen and image sizes: aspect ratios, and screen pixel density (PPI) and print sizes.
import { formatSig, formatNumber } from './format.js'
import { parseExactDecimal } from './integers.js'
import { simplifyRatio } from './ratio.js'

const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : NaN)
const show = (value, sig = 10) => formatSig(value, sig)

// Ratios people name, by width ÷ height. "21:9" is a marketing name for ultrawide
// screens that are really 64:27 (2560 × 1080) or 43:18 (3440 × 1440), so it is never exact.
const COMMON = [
  ['1:1', 1], ['5:4', 1.25], ['4:3', 4 / 3], ['3:2', 1.5], ['16:10', 1.6], ['16:9', 16 / 9], ['1.85:1', 1.85], ['2:1', 2],
  ['21:9 (ultrawide)', 64 / 27, true], ['32:9 (super ultrawide)', 32 / 9], ['9:16', 9 / 16], ['3:4', 0.75], ['2:3', 2 / 3], ['4:5', 0.8],
]

/** The named ratio closest to width ÷ height, and whether it is within 1.5%. */
export function nearestCommonRatio(ratio) {
  let best = COMMON[0]
  for (const entry of COMMON) if (Math.abs(Math.log(entry[1] / ratio)) < Math.abs(Math.log(best[1] / ratio))) best = entry
  const off = Math.abs(best[1] / ratio - 1)
  return { name: best[0], close: off < 0.015, exact: !best[2] && off < 1e-9 }
}

/** Width : height in lowest whole-number terms (works for decimals too). */
export function aspectRatio(width, height) {
  const w = parseExactDecimal(String(width))
  const h = parseExactDecimal(String(height))
  if (!w || !h) return null
  return simplifyRatio([w, h]).map(String)
}

export const aspectRatioCalculator = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'find', choices: [{ value: 'find', label: 'The aspect ratio of a size' }, { value: 'resize', label: 'A new size with the same ratio' }], wide: true },
    { key: 'width', label: 'Width', type: 'number', default: 1920, min: 0, show: v => v.mode !== 'resize' },
    { key: 'height', label: 'Height', type: 'number', default: 1080, min: 0, show: v => v.mode !== 'resize' },
    { key: 'ratioW', label: 'Ratio width', type: 'number', default: 16, min: 0, show: v => v.mode === 'resize' },
    { key: 'ratioH', label: 'Ratio height', type: 'number', default: 9, min: 0, show: v => v.mode === 'resize' },
    { key: 'known', label: 'I know the new', type: 'select', default: 'width', choices: [{ value: 'width', label: 'Width' }, { value: 'height', label: 'Height' }], show: v => v.mode === 'resize' },
    { key: 'size', label: 'New width or height', type: 'number', default: 1280, min: 0, show: v => v.mode === 'resize' },
  ],
  compute(v) {
    if (v.mode === 'resize') {
      const rw = num(v.ratioW)
      const rh = num(v.ratioH)
      const size = num(v.size)
      if (!(rw > 0) || !(rh > 0)) return { error: 'Both parts of the ratio must be greater than 0.' }
      if (!(size > 0)) return { error: 'Enter the new width or height.' }
      const byWidth = v.known !== 'height'
      const other = byWidth ? (size * rh) / rw : (size * rw) / rh
      const [w, h] = byWidth ? [size, other] : [other, size]
      const rounded = Math.round(other)
      return {
        results: [
          { label: byWidth ? 'Height' : 'Width', value: formatNumber(rounded), primary: true, hint: Math.abs(other - rounded) > 1e-9 ? `Exactly ${show(other)}` : undefined },
          { label: 'New size', value: `${show(byWidth ? w : Math.round(w))} × ${show(byWidth ? Math.round(h) : h)}` },
          { label: 'Ratio', value: `${show(rw)}:${show(rh)} (${show(rw / rh, 6)}:1)` },
        ],
      }
    }
    const width = num(v.width)
    const height = num(v.height)
    if (!(width > 0) || !(height > 0)) return { error: 'Enter a width and a height greater than 0.' }
    const ratio = aspectRatio(width, height)
    const decimal = width / height
    const common = nearestCommonRatio(decimal)
    const simplest = ratio ? ratio.join(':') : `${show(decimal, 6)}:1`
    return {
      results: [
        { label: 'Aspect ratio', value: simplest, primary: true, hint: !common.exact && common.close ? `About ${common.name}` : undefined },
        { label: 'As a decimal', value: `${show(decimal, 6)}:1` },
        { label: 'Closest common ratio', value: common.exact ? `${common.name} (exact)` : common.name },
        { label: 'Orientation', value: width > height ? 'Landscape' : width < height ? 'Portrait' : 'Square' },
        { label: 'Pixels', value: `${formatNumber(width * height)} (${show((width * height) / 1e6, 4)} MP)` },
      ],
    }
  },
  notes: 'The aspect ratio is width : height in lowest terms. Some well-known names are rounded: "21:9" monitors are really 64:27 (2560 × 1080) or 43:18 (3440 × 1440).',
}

export const resolutionCalculator = {
  inputs: [
    { key: 'mode', label: 'Work out', type: 'select', default: 'screen', choices: [{ value: 'screen', label: 'Screen pixel density (PPI)' }, { value: 'print', label: 'Print size of an image' }, { value: 'pixels', label: 'Pixels needed for a print' }], wide: true },
    { key: 'width', label: 'Width in pixels', type: 'number', default: 1920, min: 0, show: v => v.mode !== 'pixels' },
    { key: 'height', label: 'Height in pixels', type: 'number', default: 1080, min: 0, show: v => v.mode !== 'pixels' },
    { key: 'diagonal', label: 'Screen diagonal', type: 'number', default: 24, min: 0, show: v => v.mode === 'screen' },
    { key: 'diagonalUnit', label: 'Diagonal in', type: 'select', default: 'in', choices: [{ value: 'in', label: 'Inches' }, { value: 'cm', label: 'Centimetres' }], show: v => v.mode === 'screen' },
    { key: 'printWidth', label: 'Print width', type: 'number', default: 8, min: 0, show: v => v.mode === 'pixels' },
    { key: 'printHeight', label: 'Print height', type: 'number', default: 10, min: 0, show: v => v.mode === 'pixels' },
    { key: 'printUnit', label: 'Print size in', type: 'select', default: 'in', choices: [{ value: 'in', label: 'Inches' }, { value: 'cm', label: 'Centimetres' }], show: v => v.mode === 'pixels' },
    { key: 'dpi', label: 'Print resolution', type: 'number', default: 300, min: 0, unit: 'DPI', show: v => v.mode !== 'screen', help: '300 for photo quality, 150 for posters seen from afar' },
  ],
  compute(v) {
    if (v.mode === 'pixels') {
      const inch = v.printUnit === 'cm' ? 1 / 2.54 : 1
      const w = num(v.printWidth) * inch
      const h = num(v.printHeight) * inch
      const dpi = num(v.dpi)
      if (!(w > 0) || !(h > 0)) return { error: 'Enter the print width and height.' }
      if (!(dpi > 0)) return { error: 'Enter the print resolution in DPI.' }
      const pw = Math.ceil(w * dpi - 1e-9)
      const ph = Math.ceil(h * dpi - 1e-9)
      return {
        results: [
          { label: 'Pixels needed', value: `${formatNumber(pw)} × ${formatNumber(ph)}`, primary: true },
          { label: 'Megapixels', value: `${show((pw * ph) / 1e6, 4)} MP` },
          { label: 'Print size', value: `${show(w, 6)} × ${show(h, 6)} in (${show(w * 2.54, 6)} × ${show(h * 2.54, 6)} cm)` },
        ],
      }
    }
    const width = num(v.width)
    const height = num(v.height)
    if (!(width > 0) || !(height > 0)) return { error: 'Enter the width and height in pixels.' }
    const ratio = aspectRatio(width, height)
    if (v.mode === 'print') {
      const dpi = num(v.dpi)
      if (!(dpi > 0)) return { error: 'Enter the print resolution in DPI.' }
      const wi = width / dpi
      const hi = height / dpi
      return {
        results: [
          { label: `Print size at ${formatNumber(dpi)} DPI`, value: `${show(wi, 4)} × ${show(hi, 4)} in`, primary: true },
          { label: 'In centimetres', value: `${show(wi * 2.54, 4)} × ${show(hi * 2.54, 4)} cm` },
          { label: 'Megapixels', value: `${show((width * height) / 1e6, 4)} MP` },
          { label: 'Aspect ratio', value: ratio ? ratio.join(':') : '—' },
        ],
      }
    }
    const diagonal = num(v.diagonal) / (v.diagonalUnit === 'cm' ? 2.54 : 1)
    if (!(diagonal > 0)) return { error: 'Enter the screen diagonal.' }
    const diagonalPixels = Math.hypot(width, height)
    const ppi = diagonalPixels / diagonal
    const widthIn = (diagonal * width) / diagonalPixels
    const heightIn = (diagonal * height) / diagonalPixels
    return {
      results: [
        { label: 'Pixel density', value: `${formatNumber(ppi, 2)} PPI`, primary: true },
        { label: 'Dot pitch (pixel size)', value: `${show(25.4 / ppi, 4)} mm` },
        { label: 'Screen width × height', value: `${show(widthIn, 4)} × ${show(heightIn, 4)} in (${show(widthIn * 2.54, 4)} × ${show(heightIn * 2.54, 4)} cm)` },
        { label: 'Aspect ratio', value: ratio ? ratio.join(':') : '—' },
        { label: 'Total pixels', value: `${formatNumber(width * height)} (${show((width * height) / 1e6, 4)} MP)` },
      ],
    }
  },
  notes: 'PPI = √(width² + height²) ÷ diagonal in inches. Print size = pixels ÷ DPI. Screens are measured across the visible diagonal.',
}
