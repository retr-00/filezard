// Colour helpers shared by the QR, barcode and random colour specs. DOM-free.

/** Normalises #rgb or #rrggbb (with or without #) to lowercase #rrggbb, or returns null. */
export function normalizeHex(color) {
  const value = String(color ?? '').trim().toLowerCase()
  const short = value.match(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  const long = value.match(/^#?([0-9a-f]{6})$/)
  return long ? `#${long[1]}` : null
}

/** #rrggbb → [r, g, b] (0–255). */
export function hexToRgb(hex) {
  return [0, 1, 2].map(i => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16))
}

/** [r, g, b] (0–255, rounded and clamped) → #rrggbb. */
export function rgbToHex([r, g, b]) {
  return `#${[r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`
}

/** HSL (h in degrees, s and l in 0–100) → [r, g, b] (0–255, not rounded). */
export function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360
  const sat = Math.max(0, Math.min(100, s)) / 100
  const light = Math.max(0, Math.min(100, l)) / 100
  const a = sat * Math.min(light, 1 - light)
  const f = n => {
    const k = (n + hue / 30) % 12
    return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

/** [r, g, b] (0–255) → [h (0–360), s (0–100), l (0–100)], not rounded. */
export function rgbToHsl([r, g, b]) {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255]
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l * 100]
  const s = d / (1 - Math.abs(2 * l - 1))
  let h
  if (max === rr) h = ((gg - bb) / d) % 6
  else if (max === gg) h = (bb - rr) / d + 2
  else h = (rr - gg) / d + 4
  h *= 60
  if (h < 0) h += 360
  return [h, s * 100, l * 100]
}

/** WCAG relative luminance of #rrggbb (0 = black, 1 = white). */
export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * Checks a foreground/background pair for printed codes (QR, barcodes) and returns
 * { dark, light } as #rrggbb, or throws a plain-words error.
 */
export function codeColors(darkInput, lightInput, { what = 'code' } = {}) {
  const dark = normalizeHex(darkInput)
  const light = normalizeHex(lightInput)
  if (!dark) throw new Error(`The ${what} colour must be a hex colour such as #000000.`)
  if (!light) throw new Error('The background colour must be a hex colour such as #ffffff.')
  if (luminance(dark) >= luminance(light)) throw new Error(`Make the ${what} darker than the background: most scanners cannot read light ${what}s on a dark background.`)
  if (contrastRatio(dark, light) < 2.5) throw new Error(`These colours are too close in brightness for scanners to read reliably. Make the ${what} darker or the background lighter.`)
  return { dark, light }
}

/** Escapes text for use inside SVG/XML. */
export function escapeXml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
}
