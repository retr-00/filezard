// CSS gradient generator (VisualTool spec): linear, radial and conic gradients
// with two to five colour stops. "Smooth blending" adds in-between stops mixed in
// OKLab, so a blue-to-yellow gradient does not pass through grey, and the CSS
// still works in every browser.
import { readColor, cssColor, mix, toHex, hslToRgb } from './color.js'
import { fmt, cssRule } from './shared.js'

const MAX_STOPS = 5
const DEFAULT_COLORS = ['#4f46e5', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9']
const DEFAULT_POSITIONS = [0, 25, 50, 75, 100]
const STOP_INDEXES = [1, 2, 3, 4, 5]

export const GRADIENT_POSITIONS = [
  { value: 'center', label: 'Centre' },
  { value: 'top', label: 'Top' },
  { value: 'top right', label: 'Top right' },
  { value: 'right', label: 'Right' },
  { value: 'bottom right', label: 'Bottom right' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'bottom left', label: 'Bottom left' },
  { value: 'left', label: 'Left' },
  { value: 'top left', label: 'Top left' },
]

const stopCount = o => Math.max(2, Math.min(MAX_STOPS, Math.round(Number(o.count) || 2)))

/** The colour stops for a set of options, sorted by position: [{ color, pos }]. */
export function gradientStops(o) {
  const count = stopCount(o)
  const stops = []
  for (let i = 1; i <= count; i++) {
    const color = readColor(o[`color${i}`], `Colour ${i}`)
    const pos = o.even ? (100 * (i - 1)) / (count - 1) : Math.max(0, Math.min(100, Number(o[`stop${i}`]) || 0))
    stops.push({ color, pos })
  }
  return stops.map((s, i) => ({ ...s, i })).sort((a, b) => a.pos - b.pos || a.i - b.i).map(({ color, pos }) => ({ color, pos }))
}

/**
 * Adds `steps - 1` stops between each pair, mixed in OKLab. Browsers blend
 * between stops in sRGB, so close stops make the sRGB blend follow the OKLab one.
 */
export function blendStops(stops, steps = 6) {
  const out = [stops[0]]
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]
    const b = stops[i]
    if (b.pos > a.pos) {
      for (let k = 1; k < steps; k++) {
        const t = k / steps
        out.push({ color: mix(a.color, b.color, t, 'oklab'), pos: a.pos + (b.pos - a.pos) * t })
      }
    }
    out.push(b)
  }
  return out
}

/** The CSS gradient value, e.g. "linear-gradient(90deg, #4f46e5 0%, #ec4899 100%)". */
export function gradientValue(o) {
  const stops = gradientStops(o)
  const list = (o.smooth ? blendStops(stops) : stops).map(s => `${cssColor(s.color)} ${fmt(s.pos, 1)}%`).join(', ')
  const angle = `${fmt(Number(o.angle) || 0, 0)}deg`
  switch (o.type) {
    case 'radial': return `radial-gradient(${o.shape === 'circle' ? 'circle' : 'ellipse'} at ${o.position || 'center'}, ${list})`
    case 'conic': return `conic-gradient(from ${angle} at ${o.position || 'center'}, ${list})`
    default: return `linear-gradient(${angle}, ${list})`
  }
}

export const gradientGenerator = {
  options: [
    {
      key: 'type', label: 'Type', type: 'select', default: 'linear',
      choices: [{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }, { value: 'conic', label: 'Conic (around a point)' }],
    },
    { key: 'angle', label: 'Angle', type: 'range', min: 0, max: 360, default: 90, unit: '°', show: o => o.type !== 'radial' },
    { key: 'shape', label: 'Shape', type: 'select', default: 'ellipse', choices: [{ value: 'ellipse', label: 'Ellipse (fits the box)' }, { value: 'circle', label: 'Circle' }], show: o => o.type === 'radial' },
    { key: 'position', label: 'Centre', type: 'select', default: 'center', choices: GRADIENT_POSITIONS, show: o => o.type !== 'linear' },
    { key: 'count', label: 'Colours', type: 'range', min: 2, max: MAX_STOPS, default: 2 },
    { key: 'even', label: 'Space the colours evenly', type: 'toggle', default: true },
    ...STOP_INDEXES.map(i => ({ key: `color${i}`, label: `Colour ${i}`, type: 'color', default: DEFAULT_COLORS[i - 1], show: o => stopCount(o) >= i })),
    ...STOP_INDEXES.map(i => ({ key: `stop${i}`, label: `Colour ${i} position`, type: 'range', min: 0, max: 100, default: DEFAULT_POSITIONS[i - 1], unit: '%', show: o => !o.even && stopCount(o) >= i })),
    { key: 'smooth', label: 'Smooth blending (OKLab)', type: 'toggle', default: false, wide: true, help: 'Adds in-between colours so the middle stays bright instead of turning grey.' },
  ],
  render(o) {
    const value = gradientValue(o)
    const first = gradientStops(o)[0].color
    return {
      previewStyle: { width: 520, maxWidth: '100%', height: 260, borderRadius: 12, background: value },
      code: [{ label: 'CSS', text: cssRule('.gradient', [['background-color', cssColor(first)], ['background', value]]), filename: 'gradient.css', type: 'text/css' }],
    }
  },
  // Decoration only, so Math.random is fine here.
  randomize(o) {
    const hue = Math.random() * 360
    const spread = 40 + Math.random() * 140
    const pick = (h, l) => toHex(hslToRgb(h, 0.65 + Math.random() * 0.3, l))
    const next = { ...o, angle: Math.round(Math.random() * 36) * 10 }
    STOP_INDEXES.forEach(i => { next[`color${i}`] = pick(hue + (i - 1) * spread / 2, 0.45 + Math.random() * 0.2) })
    return next
  },
  filename: 'gradient',
}
