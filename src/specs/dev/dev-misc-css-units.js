// CSS unit calculators (CalcTool specs): px ⇄ rem / em / pt / %, viewport
// units (vw, vh, vmin, vmax) and the golden ratio. cssNumber() is shared with
// the clamp() and spacing generators.
import { formatNumber } from '../util.js'

/** A number as CSS writes it: at most `maxDecimals` decimals, no grouping, no "-0". */
export function cssNumber(value, maxDecimals = 4) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
  const rounded = Number(value.toFixed(maxDecimals))
  return rounded === 0 ? '0' : String(rounded)
}

const isNumber = v => typeof v === 'number' && Number.isFinite(v)

// ── px ⇄ rem / em ───────────────────────────────────────────────────────────

const FONT_UNITS = [
  { value: 'px', label: 'Pixels (px)' },
  { value: 'rem', label: 'rem (root font size)' },
  { value: 'em', label: 'em (parent font size)' },
  { value: 'pt', label: 'Points (pt)' },
  { value: 'percent', label: 'Percent (%) of the parent font size' },
]

const PX_PER_PT = 4 / 3 // CSS: 1in = 96px = 72pt

/** Converts a length to px. root and parent are font sizes in px. */
export function toPx(value, unit, { root = 16, parent = 16 } = {}) {
  switch (unit) {
    case 'rem': return value * root
    case 'em': return value * parent
    case 'pt': return value * PX_PER_PT
    case 'percent': return (value / 100) * parent
    default: return value
  }
}

/** Converts px to every unit: { px, rem, em, pt, percent }. */
export function fromPx(px, { root = 16, parent = 16 } = {}) {
  return { px, rem: px / root, em: px / parent, pt: px / PX_PER_PT, percent: (px / parent) * 100 }
}

const UNIT_TEXT = { px: 'px', rem: 'rem', em: 'em', pt: 'pt', percent: '%' }
const UNIT_LABEL = { px: 'Pixels', rem: 'rem', em: 'em', pt: 'Points', percent: 'Percent of parent' }
const COMMON_PX = [4, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96]

export const pxToRem = {
  inputs: [
    { key: 'value', label: 'Value', type: 'number', default: 24 },
    { key: 'from', label: 'Unit', type: 'select', default: 'px', choices: FONT_UNITS },
    { key: 'root', label: 'Root font size', type: 'number', default: 16, min: 1, unit: 'px', help: 'Browsers start at 16px unless the page or the reader changes it.' },
    { key: 'parent', label: 'Parent font size (for em and %)', type: 'number', default: 16, min: 1, unit: 'px' },
  ],
  compute(v) {
    if (!isNumber(v.root) || v.root <= 0) return { error: 'The root font size must be more than 0.' }
    if (!isNumber(v.parent) || v.parent <= 0) return { error: 'The parent font size must be more than 0.' }
    const sizes = { root: v.root, parent: v.parent }
    const all = fromPx(toPx(v.value, v.from, sizes), sizes)
    const primaryUnits = ['px', 'rem', 'em'].filter(u => u !== v.from)
    const others = ['pt', 'percent'].filter(u => u !== v.from)
    const results = [
      ...primaryUnits.map(u => ({ label: UNIT_LABEL[u], value: `${cssNumber(all[u])}${UNIT_TEXT[u]}`, primary: true })),
      ...others.map(u => ({ label: UNIT_LABEL[u], value: `${cssNumber(all[u])}${UNIT_TEXT[u]}` })),
    ]
    const showEm = v.parent !== v.root
    const table = {
      columns: ['px', 'rem', ...(showEm ? ['em'] : []), 'pt'],
      rows: COMMON_PX.map(px => {
        const row = fromPx(px, sizes)
        return [`${px}px`, `${cssNumber(row.rem)}rem`, ...(showEm ? [`${cssNumber(row.em)}em`] : []), `${cssNumber(row.pt)}pt`]
      }),
    }
    return { results, table }
  },
  // Every result is a CSS length ready to paste.
  copyResults: true,
  notes: '1rem is the root (html) font size. 1em is the parent\'s font size when used for font-size, and the element\'s own font size for other properties such as padding. 1pt is 1/72 inch, or 1.333px.',
}

// ── Viewport units ──────────────────────────────────────────────────────────

const SCREENS = [
  { value: '1920x1080', label: 'Desktop, 1920 × 1080' },
  { value: '1536x864', label: 'Laptop, 1536 × 864' },
  { value: '1440x900', label: 'Laptop, 1440 × 900' },
  { value: '1366x768', label: 'Laptop, 1366 × 768' },
  { value: '1280x800', label: 'Small laptop, 1280 × 800' },
  { value: '1024x768', label: 'Tablet, landscape, 1024 × 768' },
  { value: '768x1024', label: 'Tablet, portrait, 768 × 1024' },
  { value: '430x932', label: 'Large phone, 430 × 932' },
  { value: '390x844', label: 'Phone, 390 × 844' },
  { value: '375x667', label: 'Small phone, 375 × 667' },
  { value: '360x800', label: 'Android phone, 360 × 800' },
  { value: 'custom', label: 'Custom size' },
]

const VIEWPORT_UNITS = [
  { value: 'px', label: 'Pixels (px)' },
  { value: 'vw', label: 'vw (% of the width)' },
  { value: 'vh', label: 'vh (% of the height)' },
  { value: 'vmin', label: 'vmin (% of the smaller side)' },
  { value: 'vmax', label: 'vmax (% of the larger side)' },
]

/** The size of 1 unit in px for a viewport. */
export function viewportUnitPx(unit, width, height) {
  switch (unit) {
    case 'vw': return width / 100
    case 'vh': return height / 100
    case 'vmin': return Math.min(width, height) / 100
    case 'vmax': return Math.max(width, height) / 100
    default: return 1
  }
}

/** Converts between px and viewport units for a viewport of width × height CSS px. */
export function convertViewport(value, from, to, width, height) {
  return (value * viewportUnitPx(from, width, height)) / viewportUnitPx(to, width, height)
}

function screenSize(v) {
  if (v.screen && v.screen !== 'custom') {
    const [w, h] = v.screen.split('x').map(Number)
    return { width: w, height: h }
  }
  return { width: v.width, height: v.height }
}

export const viewportUnitConverter = {
  inputs: [
    { key: 'value', label: 'Value', type: 'number', default: 50 },
    { key: 'from', label: 'Unit', type: 'select', default: 'vw', choices: VIEWPORT_UNITS },
    { key: 'screen', label: 'Screen', type: 'select', default: '1440x900', choices: SCREENS, wide: true },
    { key: 'width', label: 'Viewport width', type: 'number', default: 1440, min: 1, unit: 'px', show: v => v.screen === 'custom' },
    { key: 'height', label: 'Viewport height', type: 'number', default: 900, min: 1, unit: 'px', show: v => v.screen === 'custom' },
  ],
  compute(v) {
    const { width, height } = screenSize(v)
    if (!isNumber(width) || !isNumber(height) || width <= 0 || height <= 0) return { error: 'The viewport width and height must be more than 0.' }
    const targets = VIEWPORT_UNITS.map(u => u.value).filter(u => u !== v.from)
    const primaryUnits = v.from === 'px' ? ['vw', 'vh'] : ['px']
    const results = targets.map(u => ({
      label: VIEWPORT_UNITS.find(x => x.value === u).label,
      value: `${cssNumber(convertViewport(v.value, v.from, u, width, height))}${u}`,
      primary: primaryUnits.includes(u),
    }))
    results.sort((a, b) => Number(!!b.primary) - Number(!!a.primary))
    const show = v.from === 'px' ? 'vw' : 'px'
    const table = {
      columns: ['Screen', 'Viewport', v.from === 'px' ? `${cssNumber(v.value)}px in vw` : `${cssNumber(v.value)}${v.from} in px`],
      rows: SCREENS.filter(s => s.value !== 'custom').map(s => {
        const [w, h] = s.value.split('x').map(Number)
        return [s.label.replace(/, \d+ × \d+$/, ''), `${w} × ${h}`, `${cssNumber(convertViewport(v.value, v.from, show, w, h))}${show}`]
      }),
    }
    return { results, table }
  },
  // Every result is a CSS length ready to paste.
  copyResults: true,
  notes: '1vw is 1% of the viewport width and 1vh is 1% of its height; vmin and vmax use the smaller or the larger side. On phones, 100vh is the height with the address bar hidden, so it can run off the screen: svh is the always-visible height and dvh follows the bar as it moves.',
}

// ── Golden ratio ────────────────────────────────────────────────────────────

export const PHI = (1 + Math.sqrt(5)) / 2

/** The two parts and the whole for a known length. known: 'long' | 'short' | 'total'. */
export function goldenSplit(value, known) {
  switch (known) {
    case 'short': return { long: value * PHI, short: value, total: value * PHI * PHI }
    case 'total': return { long: value / PHI, short: value / (PHI * PHI), total: value }
    default: return { long: value, short: value / PHI, total: value * PHI }
  }
}

const SUPERSCRIPT = { 1: '', 2: '²', 3: '³', 4: '⁴', 5: '⁵' }

export const goldenRatioCalculator = {
  inputs: [
    {
      key: 'known', label: 'I know', type: 'select', default: 'long', wide: true,
      choices: [
        { value: 'long', label: 'The longer part (a)' },
        { value: 'short', label: 'The shorter part (b)' },
        { value: 'total', label: 'The whole length (a + b)' },
      ],
    },
    { key: 'value', label: 'Length', type: 'number', default: 100, help: 'Any unit: px, cm, inches…' },
    { key: 'decimals', label: 'Decimal places', type: 'select', default: 2, choices: [0, 1, 2, 3, 4].map(n => ({ value: n, label: String(n) })) },
  ],
  compute(v) {
    if (!isNumber(v.value) || v.value <= 0) return { error: 'Enter a length greater than 0.' }
    const d = Number(v.decimals ?? 2)
    const { long, short, total } = goldenSplit(v.value, v.known)
    const f = n => formatNumber(n, d)
    const results = [
      { label: 'Longer part (a)', value: f(long), primary: true },
      { label: 'Shorter part (b)', value: f(short), primary: true },
      { label: 'Whole (a + b)', value: f(total), primary: true },
      { label: 'Golden ratio φ', value: formatNumber(PHI, 10) },
      { label: 'Golden rectangle', value: `${f(long)} × ${f(short)}` },
      { label: 'a is this share of the whole', value: '61.8%' },
      { label: 'b is this share of the whole', value: '38.2%' },
    ]
    const table = {
      columns: ['Step', 'Size'],
      rows: [-3, -2, -1, 0, 1, 2, 3, 4, 5].map(n => {
        const label = n === 0 ? `${formatNumber(v.value, d)} (your length)` : n > 0 ? `× φ${SUPERSCRIPT[n]}` : `÷ φ${SUPERSCRIPT[-n]}`
        return [label, f(v.value * PHI ** n)]
      }),
    }
    return { results, table, note: 'The table is a golden scale: each step is φ times the one before, handy for type sizes and spacing.' }
  },
  notes: 'φ = (1 + √5) ÷ 2 ≈ 1.618. The longer part is φ times the shorter one, and the whole is φ times the longer part.',
}
