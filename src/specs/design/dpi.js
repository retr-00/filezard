// DPI and print size calculator (CalcTool spec): how big an image prints at a
// resolution, how many pixels a print size needs, or what resolution an image
// gives at a print size. "DPI" here means pixels per inch of the printed image.
import { formatNumber } from '../util.js'

export const PRINT_UNITS = {
  in: { label: 'inches', short: 'in', perInch: 1 },
  cm: { label: 'centimetres', short: 'cm', perInch: 2.54 },
  mm: { label: 'millimetres', short: 'mm', perInch: 25.4 },
}

/** Common print and paper sizes, portrait, in inches. */
export const PAPER_SIZES = [
  { name: '4 × 6 in photo', w: 4, h: 6 },
  { name: '5 × 7 in photo', w: 5, h: 7 },
  { name: '8 × 10 in', w: 8, h: 10 },
  { name: 'US Letter', w: 8.5, h: 11 },
  { name: 'A5', w: 148 / 25.4, h: 210 / 25.4 },
  { name: 'A4', w: 210 / 25.4, h: 297 / 25.4 },
  { name: 'A3', w: 297 / 25.4, h: 420 / 25.4 },
  { name: '11 × 17 in (tabloid)', w: 11, h: 17 },
  { name: '18 × 24 in poster', w: 18, h: 24 },
  { name: '24 × 36 in poster', w: 24, h: 36 },
]

const COMMON_DPI = [72, 150, 200, 240, 300, 600]

export const toInches = (value, unit) => value / PRINT_UNITS[unit].perInch
export const fromInches = (inches, unit) => inches * PRINT_UNITS[unit].perInch

/** Pixels needed to print `inches` at `dpi` (rounded to whole pixels). */
export const pixelsFor = (inches, dpi) => Math.round(inches * dpi)

/** How the resolution will look in print. */
export function printQuality(dpi) {
  if (dpi >= 300) return 'Photo quality: sharp even up close'
  if (dpi >= 200) return 'Good for prints held in the hand'
  if (dpi >= 150) return 'Fine for posters seen from a distance'
  if (dpi >= 100) return 'Large-format only (banners, billboards)'
  return 'Likely to look blurry or pixelated'
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a)

/** "3:2" for 3000 × 2000, or "1.78:1" when the whole-number ratio is long. */
export function aspectRatio(width, height) {
  const w = Math.round(width)
  const h = Math.round(height)
  if (w <= 0 || h <= 0) return '—'
  const g = gcd(w, h)
  if (w / g <= 50 && h / g <= 50) return `${w / g}:${h / g}`
  return `${formatNumber(w / h, 2)}:1`
}

const size = (w, h, unit) => `${formatNumber(w, 2)} × ${formatNumber(h, 2)} ${PRINT_UNITS[unit].short}`
/** The short name of the chosen print unit ('in' when none is chosen), for the print size fields. */
export const printUnit = v => (Object.hasOwn(PRINT_UNITS, v?.unit) ? PRINT_UNITS[v.unit] : PRINT_UNITS.in).short
const isPositive = (...values) => values.every(v => typeof v === 'number' && Number.isFinite(v) && v > 0)

export const dpiCalculator = {
  inputs: [
    {
      key: 'mode', label: 'Work out', type: 'select', default: 'size', wide: true,
      choices: [
        { value: 'size', label: 'Print size from pixels and DPI' },
        { value: 'pixels', label: 'Pixels needed for a print size' },
        { value: 'dpi', label: 'DPI of an image printed at a size' },
      ],
    },
    { key: 'widthPx', label: 'Image width', type: 'number', default: 3000, min: 1, unit: 'px', show: v => v.mode !== 'pixels' },
    { key: 'heightPx', label: 'Image height', type: 'number', default: 2000, min: 1, unit: 'px', show: v => v.mode !== 'pixels' },
    { key: 'dpi', label: 'Resolution', type: 'number', default: 300, min: 1, unit: 'DPI', show: v => v.mode !== 'dpi' },
    // The print size is typed in the unit chosen below, so the fields show it.
    { key: 'printWidth', label: 'Print width', type: 'number', default: 10, min: 0, unit: printUnit, show: v => v.mode !== 'size' },
    { key: 'printHeight', label: 'Print height', type: 'number', default: 8, min: 0, unit: printUnit, show: v => v.mode !== 'size' },
    { key: 'unit', label: 'Print size in', type: 'select', default: 'in', choices: Object.entries(PRINT_UNITS).map(([value, u]) => ({ value, label: `${u.label[0].toUpperCase()}${u.label.slice(1)} (${u.short})` })) },
  ],
  compute(v) {
    const unit = PRINT_UNITS[v.unit] ? v.unit : 'in'
    if (v.mode === 'pixels') {
      if (!isPositive(v.printWidth, v.printHeight, v.dpi)) return { error: 'Enter a print width, height and resolution above 0.' }
      const w = pixelsFor(toInches(v.printWidth, unit), v.dpi)
      const h = pixelsFor(toInches(v.printHeight, unit), v.dpi)
      return {
        results: [
          { label: `Pixels for ${size(v.printWidth, v.printHeight, unit)} at ${formatNumber(v.dpi)} DPI`, value: `${formatNumber(w)} × ${formatNumber(h)} px`, primary: true },
          { label: 'Megapixels', value: `${formatNumber((w * h) / 1e6, 1)} MP` },
          { label: 'Aspect ratio', value: aspectRatio(w, h) },
        ],
        table: {
          columns: ['Paper or print size', `Pixels at ${formatNumber(v.dpi)} DPI`],
          rows: PAPER_SIZES.map(p => [p.name, `${formatNumber(pixelsFor(p.w, v.dpi))} × ${formatNumber(pixelsFor(p.h, v.dpi))} px`]),
        },
      }
    }
    if (v.mode === 'dpi') {
      if (!isPositive(v.widthPx, v.heightPx, v.printWidth, v.printHeight)) return { error: 'Enter the image size in pixels and a print size above 0.' }
      const across = v.widthPx / toInches(v.printWidth, unit)
      const down = v.heightPx / toInches(v.printHeight, unit)
      const effective = Math.min(across, down)
      const mismatch = Math.abs(across - down) / Math.max(across, down) > 0.01
      return {
        results: [
          { label: 'Resolution of the print', value: `${formatNumber(effective, 0)} DPI`, primary: true, hint: printQuality(effective) },
          { label: 'Across the width', value: `${formatNumber(across, 1)} DPI` },
          { label: 'Down the height', value: `${formatNumber(down, 1)} DPI` },
          { label: 'Image shape', value: aspectRatio(v.widthPx, v.heightPx) },
        ],
        note: mismatch
          ? 'The image and the print have different shapes, so the image will be cropped or leave margins. The lower resolution is the one that matters if you fill the print.'
          : undefined,
      }
    }
    if (!isPositive(v.widthPx, v.heightPx, v.dpi)) return { error: 'Enter the image size in pixels and a resolution above 0.' }
    const w = v.widthPx / v.dpi
    const h = v.heightPx / v.dpi
    const others = Object.keys(PRINT_UNITS).filter(u => u !== unit)
    return {
      results: [
        { label: `Print size at ${formatNumber(v.dpi)} DPI`, value: size(fromInches(w, unit), fromInches(h, unit), unit), primary: true, hint: printQuality(v.dpi) },
        ...others.map(u => ({ label: `In ${PRINT_UNITS[u].label}`, value: size(fromInches(w, u), fromInches(h, u), u) })),
        { label: 'Megapixels', value: `${formatNumber((v.widthPx * v.heightPx) / 1e6, 1)} MP` },
        { label: 'Aspect ratio', value: aspectRatio(v.widthPx, v.heightPx) },
      ],
      table: {
        columns: ['Resolution', `Largest print (${PRINT_UNITS[unit].short})`, 'Good for'],
        rows: COMMON_DPI.map(d => [`${d} DPI`, size(fromInches(v.widthPx / d, unit), fromInches(v.heightPx / d, unit), unit), d === 72 ? 'Screens only' : printQuality(d)]),
      },
    }
  },
  notes: 'Print size = pixels ÷ DPI. 1 inch = 2.54 cm. Printers often call this PPI (pixels per inch); 300 is the usual target for photos and 150 for posters.',
}
