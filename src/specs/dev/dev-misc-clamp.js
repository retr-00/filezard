// CSS clamp() generator (VisualTool spec) and its responsive font size preset.
// A value grows in a straight line from minSize at minViewport to maxSize at
// maxViewport and stays fixed outside that range:
//   slope = (maxSize − minSize) ÷ (maxViewport − minViewport)
//   size(w) = intercept + slope × w, with intercept = minSize − slope × minViewport
//   CSS: clamp(lower, intercept + slope×100vw, upper)
// The preview is an SVG chart of size against screen width.
import { preset } from '../util.js'
import { cssNumber } from './dev-misc-css-units.js'

const PROPERTIES = [
  { value: 'font-size', label: 'font-size' },
  { value: 'padding', label: 'padding' },
  { value: 'margin', label: 'margin' },
  { value: 'gap', label: 'gap' },
  { value: 'width', label: 'width' },
  { value: 'max-width', label: 'max-width' },
  { value: 'height', label: 'height' },
  { value: 'border-radius', label: 'border-radius' },
  { value: '', label: 'None (just the value)' },
]

const RATIOS = [
  { value: 1.067, label: '1.067 · minor second' },
  { value: 1.125, label: '1.125 · major second' },
  { value: 1.2, label: '1.2 · minor third' },
  { value: 1.25, label: '1.25 · major third' },
  { value: 1.333, label: '1.333 · perfect fourth' },
  { value: 1.414, label: '1.414 · augmented fourth' },
  { value: 1.5, label: '1.5 · perfect fifth' },
  { value: 1.618, label: '1.618 · golden ratio' },
]

const COMMON_WIDTHS = [320, 375, 414, 768, 1024, 1280, 1440, 1920]

/**
 * The clamp() for a value that goes from minSize (px) at minViewport (px) to
 * maxSize at maxViewport. unit: 'rem' (divide by root) or 'px'.
 * Returns { css, preferred, slope, intercept, lower, upper, sizeAt(width) }.
 */
export function fluidClamp({ minSize, maxSize, minViewport, maxViewport, unit = 'rem', root = 16 }) {
  if (!(maxViewport > minViewport)) throw new Error('The larger screen width must be bigger than the smaller one.')
  if (unit === 'rem' && !(root > 0)) throw new Error('The root font size must be more than 0.')
  const slope = (maxSize - minSize) / (maxViewport - minViewport)
  const intercept = minSize - slope * minViewport
  const lower = Math.min(minSize, maxSize)
  const upper = Math.max(minSize, maxSize)
  const length = px => (unit === 'rem' ? `${cssNumber(px / root)}rem` : `${cssNumber(px)}px`)
  const vw = cssNumber(Math.abs(slope * 100))
  let preferred
  if (cssNumber(slope * 100) === '0') preferred = length(minSize)
  else if (cssNumber(unit === 'rem' ? intercept / root : intercept) === '0') preferred = `${slope < 0 ? '-' : ''}${vw}vw`
  else preferred = `${length(intercept)} ${slope < 0 ? '-' : '+'} ${vw}vw`
  const css = lower === upper ? length(lower) : `clamp(${length(lower)}, ${preferred}, ${length(upper)})`
  const sizeAt = width => Math.min(upper, Math.max(lower, intercept + slope * width))
  return { css, preferred, slope, intercept, lower, upper, sizeAt }
}

/** Fluid type scale: step n is minSize × minRatio^n at the small screen and maxSize × maxRatio^n at the large one. */
export function typeScale(o) {
  const steps = []
  for (let n = -Math.round(o.stepsDown); n <= Math.round(o.stepsUp); n++) {
    const minSize = o.minSize * o.minRatio ** n
    const maxSize = o.maxSize * o.maxRatio ** n
    steps.push({ step: n, minSize, maxSize, clamp: fluidClamp({ ...o, minSize, maxSize }) })
  }
  return steps
}

const pxText = n => `${cssNumber(n, 2)}px`

/** The SVG chart: size (y) against viewport width (x) for every line. */
export function chartSvg(lines, { minViewport, maxViewport }) {
  const W = 640
  const H = 320
  const left = 56
  const right = 20
  const top = 20
  const bottom = 44
  const span = maxViewport - minViewport
  const x0 = Math.max(0, minViewport - span * 0.25)
  const x1 = maxViewport + span * 0.25
  let yMin = Math.min(...lines.map(l => l.clamp.lower))
  let yMax = Math.max(...lines.map(l => l.clamp.upper))
  const pad = (yMax - yMin) * 0.12 || Math.max(1, yMax * 0.1)
  yMin = Math.max(0, yMin - pad)
  yMax += pad
  const sx = x => left + ((x - x0) / (x1 - x0)) * (W - left - right)
  const sy = y => top + (1 - (y - yMin) / (yMax - yMin)) * (H - top - bottom)
  const f = n => Number(n.toFixed(2))
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="11">`,
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
  ]
  // Horizontal grid lines with size labels.
  for (let i = 0; i <= 4; i++) {
    const value = yMin + ((yMax - yMin) * i) / 4
    const y = f(sy(value))
    parts.push(`<line x1="${left}" y1="${y}" x2="${W - right}" y2="${y}" stroke="#e5e7eb"/>`)
    parts.push(`<text x="${left - 8}" y="${f(y + 4)}" text-anchor="end" fill="#6b7280">${cssNumber(value, 1)}px</text>`)
  }
  // The fluid range.
  parts.push(`<rect x="${f(sx(minViewport))}" y="${top}" width="${f(sx(maxViewport) - sx(minViewport))}" height="${H - top - bottom}" fill="#2563eb" fill-opacity="0.06"/>`)
  for (const edge of [minViewport, maxViewport]) {
    const x = f(sx(edge))
    parts.push(`<line x1="${x}" y1="${top}" x2="${x}" y2="${H - bottom}" stroke="#93a3b8" stroke-dasharray="4 4"/>`)
    parts.push(`<text x="${x}" y="${H - bottom + 16}" text-anchor="middle" fill="#334155">${cssNumber(edge, 0)}px</text>`)
  }
  parts.push(`<text x="${f((left + W - right) / 2)}" y="${H - 8}" text-anchor="middle" fill="#6b7280">Screen width</text>`)
  parts.push(`<line x1="${left}" y1="${H - bottom}" x2="${W - right}" y2="${H - bottom}" stroke="#94a3b8"/>`)
  // One line per value; the main one drawn last and thicker.
  const ordered = [...lines].sort((a, b) => Number(!!a.main) - Number(!!b.main))
  for (const line of ordered) {
    const points = [x0, minViewport, maxViewport, x1].map(x => `${f(sx(x))},${f(sy(line.clamp.sizeAt(x)))}`).join(' ')
    parts.push(`<polyline points="${points}" fill="none" stroke="${line.main ? '#2563eb' : '#94a3b8'}" stroke-width="${line.main ? 3 : 1.5}" stroke-linejoin="round"/>`)
    if (line.main) {
      for (const x of [minViewport, maxViewport]) {
        const value = line.clamp.sizeAt(x)
        const cx = f(sx(x))
        const cy = f(sy(value))
        parts.push(`<circle cx="${cx}" cy="${cy}" r="4" fill="#2563eb"/>`)
        parts.push(`<text x="${f(cx + (x === minViewport ? 8 : -8))}" y="${f(cy - 8)}" text-anchor="${x === minViewport ? 'start' : 'end'}" fill="#1e3a8a" font-weight="600">${pxText(value)}</text>`)
      }
    }
  }
  parts.push('</svg>')
  return parts.join('')
}

const declaration = (property, value) => (property ? `${property}: ${value};` : value)

export const clampGenerator = {
  options: [
    { key: 'property', label: 'CSS property', type: 'select', default: 'font-size', choices: PROPERTIES },
    { key: 'unit', label: 'Write sizes in', type: 'select', default: 'rem', choices: [{ value: 'rem', label: 'rem (follows the reader\'s font size)' }, { value: 'px', label: 'px' }] },
    { key: 'minSize', label: 'Smallest size', type: 'number', default: 16, min: 0, max: 2000, unit: 'px' },
    { key: 'maxSize', label: 'Largest size', type: 'number', default: 32, min: 0, max: 2000, unit: 'px' },
    { key: 'minViewport', label: 'Reached at screens this narrow', type: 'number', default: 360, min: 0, max: 10000, unit: 'px' },
    { key: 'maxViewport', label: 'Reached at screens this wide', type: 'number', default: 1280, min: 1, max: 10000, unit: 'px' },
    { key: 'root', label: 'Root font size', type: 'number', default: 16, min: 1, max: 100, unit: 'px', show: o => o.unit === 'rem' },
    { key: 'scale', label: 'Also make a fluid type scale', type: 'toggle', default: false, show: o => o.property === 'font-size', help: 'Bigger and smaller steps for headings and small print.' },
    { key: 'minRatio', label: 'Scale ratio on small screens', type: 'select', default: 1.2, choices: RATIOS, show: o => o.property === 'font-size' && o.scale },
    { key: 'maxRatio', label: 'Scale ratio on large screens', type: 'select', default: 1.25, choices: RATIOS, show: o => o.property === 'font-size' && o.scale },
    { key: 'stepsUp', label: 'Steps up', type: 'number', default: 5, min: 0, max: 10, show: o => o.property === 'font-size' && o.scale },
    { key: 'stepsDown', label: 'Steps down', type: 'number', default: 2, min: 0, max: 6, show: o => o.property === 'font-size' && o.scale },
  ],
  render(o) {
    const settings = { minSize: o.minSize, maxSize: o.maxSize, minViewport: o.minViewport, maxViewport: o.maxViewport, unit: o.unit, root: o.root }
    const main = fluidClamp(settings)
    const withScale = o.property === 'font-size' && o.scale
    const steps = withScale ? typeScale({ ...settings, minRatio: Number(o.minRatio), maxRatio: Number(o.maxRatio), stepsUp: o.stepsUp, stepsDown: o.stepsDown }) : []
    const lines = withScale
      ? steps.map(s => ({ clamp: s.clamp, main: s.step === 0 }))
      : [{ clamp: main, main: true }]

    const comment = [`/* ${pxText(o.minSize)} at ${pxText(o.minViewport)} wide, ${o.maxSize >= o.minSize ? 'growing' : 'shrinking'} to ${pxText(o.maxSize)} at ${pxText(o.maxViewport)} wide */`]
    if (o.property === 'font-size' && main.lower > 0 && main.upper / main.lower > 2.5) {
      comment.push('/* The largest size is over 2.5 times the smallest, so browser zoom may not be able to double the text (WCAG 1.4.4). */')
    }
    const code = [{ label: 'CSS', text: [...comment, declaration(o.property, main.css)].join('\n'), filename: 'clamp.css', type: 'text/css' }]
    if (withScale) {
      const name = n => `--step-${n}`
      code.push({
        label: 'Fluid type scale (CSS variables)',
        text: [':root {', ...steps.map(s => `  ${name(s.step)}: ${s.clamp.css}; /* ${pxText(s.minSize)} → ${pxText(s.maxSize)} */`), '}'].join('\n'),
        filename: 'type-scale.css',
        type: 'text/css',
      })
    }
    code.push({
      label: 'Size at common screen widths',
      text: COMMON_WIDTHS.map(w => {
        const px = main.sizeAt(w)
        return `${String(w).padStart(4)}px wide: ${pxText(px)}${o.unit === 'rem' ? ` (${cssNumber(px / o.root)}rem)` : ''}`
      }).join('\n'),
    })
    return { svg: chartSvg(lines, settings), code, background: '#ffffff' }
  },
  downloads: { png: false, svg: false },
  filename: 'clamp',
}

export const responsiveFontSize = preset(clampGenerator, {
  fixed: { property: 'font-size' },
  defaults: { minSize: 16, maxSize: 20, scale: true },
  filename: 'fluid-type',
})
