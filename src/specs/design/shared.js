// Small DOM-free helpers shared by the design specs (CSS and SVG generators).

/**
 * Seeded pseudo-random numbers in [0, 1) (mulberry32): the same seed always
 * gives the same sequence, so a generated design can be reproduced from its seed.
 * For decoration only, never for anything secret.
 */
export function seededRandom(seed) {
  let state = Math.trunc(Number(seed) || 0) >>> 0
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A new seed for the Shuffle button (decoration, so Math.random is fine). */
export function newSeed() {
  return 1 + Math.floor(Math.random() * 999998)
}

/** A whole number between min and max (inclusive) from a random source. */
export function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1))
}

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))

/**
 * Number for CSS and SVG: rounded to `decimals`, trailing zeros dropped and no "-0".
 * fmt(1.5) → "1.5", fmt(2) → "2", fmt(-0.0001) → "0".
 */
export function fmt(n, decimals = 2) {
  const factor = 10 ** decimals
  const v = Math.round(Number(n) * factor) / factor
  if (!Number.isFinite(v) || Object.is(v, -0) || v === 0) return '0'
  return String(v)
}

/** "12px", or "0" for zero (CSS allows unitless zero lengths). */
export function px(n, decimals = 2) {
  const v = fmt(n, decimals)
  return v === '0' ? '0' : `${v}px`
}

/** Escapes text for XML/SVG content and attribute values. */
export function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const encodeChar = ch => {
  try {
    return encodeURIComponent(ch)
  } catch {
    return '' // a lone surrogate cannot be encoded; it is not valid text anyway
  }
}

/**
 * A data: URI for SVG markup that is safe inside CSS url("…") and HTML
 * attributes. Only characters that would break a URL or a quoted string, and
 * non-ASCII characters, are percent-encoded. "&" is encoded too, so an HTML
 * attribute cannot turn "&amp;" or "&apos;" in the markup into raw characters.
 * `compact` (for SVG we generated) also collapses whitespace and turns double
 * quotes into single ones when the markup has none, for a shorter URI. Leave it
 * off for someone else's SVG: then the markup is kept exactly.
 */
export function svgDataUri(svg, { compact = true } = {}) {
  let text = String(svg)
  if (compact) {
    text = text.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim()
    if (!text.includes("'")) text = text.replace(/"/g, "'")
  }
  return `data:image/svg+xml,${text.replace(/[^\x20-\x7E]|[%#&()<>?[\\\]^`{|}"]/gu, encodeChar)}`
}

/** Linear interpolation between a and b. */
export const lerp = (a, b, t) => a + (b - a) * t

/**
 * A CSS rule from [property, value] pairs; pairs with an empty, null or false
 * value are left out. Values may be arrays, printed one per line (for layered
 * backgrounds and shadows).
 */
export function cssRule(selector, declarations) {
  const lines = []
  for (const [property, value] of declarations) {
    if (value === null || value === undefined || value === false || value === '') continue
    if (Array.isArray(value)) {
      if (value.length === 1) lines.push(`  ${property}: ${value[0]};`)
      else lines.push(`  ${property}:\n${value.map(v => `    ${v}`).join(',\n')};`)
    } else {
      lines.push(`  ${property}: ${value};`)
    }
  }
  return `${selector} {\n${lines.join('\n')}\n}`
}

/**
 * The same [property, value] pairs as a React inline style, so a preview is
 * built from exactly the declarations that are copied:
 * background-color → backgroundColor, -webkit-backdrop-filter → WebkitBackdropFilter.
 */
export function reactStyle(declarations) {
  const style = {}
  for (const [property, value] of declarations) {
    if (value === null || value === undefined || value === false || value === '') continue
    const key = property
      .replace(/^-webkit-/, 'Webkit-')
      .replace(/^-moz-/, 'Moz-')
      .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())
    style[key] = Array.isArray(value) ? value.join(', ') : value
  }
  return style
}

/** System font stacks: nothing is downloaded, each visitor sees fonts their device already has. */
export const SYSTEM_FONTS = {
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  serif: "Georgia, Cambria, 'Times New Roman', Times, serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
  rounded: "ui-rounded, 'Hiragino Maru Gothic ProN', Quicksand, Comfortaa, 'Arial Rounded MT', Calibri, sans-serif",
  display: "Impact, Haettenschweiler, 'Arial Narrow Bold', 'Franklin Gothic Bold', sans-serif",
}

export const FONT_CHOICES = [
  { value: 'sans', label: 'Sans-serif (system UI)' },
  { value: 'serif', label: 'Serif' },
  { value: 'mono', label: 'Monospace' },
  { value: 'rounded', label: 'Rounded' },
  { value: 'display', label: 'Condensed display' },
]

/**
 * A smooth closed or open curve through points (Catmull-Rom spline written as
 * cubic Béziers), as SVG path commands after the initial move. `closed` joins
 * the last point back to the first.
 */
export function smoothPath(points, { closed = false, decimals = 1 } = {}) {
  const n = points.length
  if (n < 2) return ''
  const at = i => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))])
  const f = v => fmt(v, decimals)
  let d = `M${f(points[0][0])} ${f(points[0][1])}`
  const segments = closed ? n : n - 1
  for (let i = 0; i < segments; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`
  }
  return closed ? `${d}Z` : d
}
