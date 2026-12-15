// Small helpers shared by the image-make specs: number reading, output formats, rounded
// shapes and backgrounds. Path and fill helpers only call methods of the 2D context they
// are given, so they are tested in Node with a recording context.
import { parseCssColor } from '../util.js'

/** A number from an option value, clamped; fallback for '', null, booleans and NaN. */
export function clampNumber(value, min, max, fallback = min) {
  const n = value === '' || value === null || value === undefined || typeof value === 'boolean' ? NaN : Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }
export const EXTENSION = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }

const FORMAT_LABELS = {
  keep: 'Same as the original',
  png: 'PNG (keeps transparency)',
  jpeg: 'JPEG (smaller files, no transparency)',
  webp: 'WebP (small, keeps transparency)',
}

/** A "Format" select option. formats lists the choices in order; the first is the default. */
export function formatOption(formats = ['keep', 'jpeg', 'png', 'webp'], extra = {}) {
  return {
    key: 'format', label: 'Format', type: 'select', default: formats[0],
    choices: formats.map(value => ({ value, label: FORMAT_LABELS[value] })),
    ...extra,
  }
}

/** A "Quality" range shown for JPEG and WebP. */
export const qualityOption = {
  key: 'quality', label: 'Quality', type: 'range', min: 40, max: 100, default: 90, unit: '%',
  show: v => v.format === 'jpeg' || v.format === 'webp',
}

/** The MIME type for a format value ('keep' stays 'keep' for ImageOpTool). */
export const mimeOf = format => MIME[format] || (format === 'keep' ? 'keep' : 'image/png')

/** quality option (40–100) as the 0–1 number canvas encoders take. */
export const qualityOf = o => clampNumber(o.quality, 40, 100, 90) / 100

/** File name without its extension ("holiday.photo.jpg" → "holiday.photo"). */
export function baseName(name) {
  const base = String(name || '').replace(/\.[^./\\]+$/, '').replace(/[\\/:*?"<>|]+/g, '-').trim()
  return base || 'image'
}

/**
 * Corner radii [topLeft, topRight, bottomRight, bottomLeft] made to fit a w × h box
 * (like CSS: when two radii on one side add up to more than the side, all shrink together).
 */
export function fitRadii(radii, w, h) {
  const r = (Array.isArray(radii) ? radii : [radii, radii, radii, radii]).map(v => Math.max(0, Number(v) || 0))
  const scale = Math.min(
    1,
    r[0] + r[1] > 0 ? w / (r[0] + r[1]) : 1,
    r[3] + r[2] > 0 ? w / (r[3] + r[2]) : 1,
    r[0] + r[3] > 0 ? h / (r[0] + r[3]) : 1,
    r[1] + r[2] > 0 ? h / (r[1] + r[2]) : 1,
  )
  return r.map(v => v * scale)
}

/** Adds a rounded rectangle to the current path (radii as in fitRadii). */
export function roundedRect(ctx, x, y, w, h, radii = 0) {
  const [tl, tr, br, bl] = fitRadii(radii, w, h)
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr)
  ctx.lineTo(x + w, y + h - br)
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br)
  ctx.lineTo(x + bl, y + h)
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl)
  ctx.lineTo(x, y + tl)
  if (tl) ctx.arcTo(x, y, x + tl, y, tl)
  ctx.closePath()
}

/** Fills a w × h area: { type: 'none' } | { type: 'solid', color } | { type: 'gradient', from, to, angle }. */
export function paintBackground(ctx, w, h, background) {
  if (!background || background.type === 'none') return
  if (background.type === 'gradient') {
    const angle = ((background.angle ?? 135) * Math.PI) / 180
    // The gradient line runs through the centre at the given angle (CSS style: 90° = to the right).
    const dx = Math.sin(angle)
    const dy = -Math.cos(angle)
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2
    const gradient = ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half)
    gradient.addColorStop(0, background.from)
    gradient.addColorStop(1, background.to)
    ctx.fillStyle = gradient
  } else {
    ctx.fillStyle = background.color
  }
  ctx.fillRect(0, 0, w, h)
}

/**
 * A colour option as { r, g, b, a }, or null. The colour field sends any text the browser
 * accepts as a colour (#rgb, #rrggbbaa, a name, rgb(), hsl(), hwb() …); parseCssColor reads
 * those without a browser. Bare hex digits ("ff8000") are read too, as before.
 */
function colorOf(value) {
  const text = String(value ?? '').trim()
  return parseCssColor(text) || (/^[0-9a-f]{3,8}$/i.test(text) ? parseCssColor(`#${text}`) : null)
}

/** A colour option → [r, g, b] (its alpha dropped); text that is not a colour gives black. */
export function hexToRgb(hex) {
  const c = colorOf(hex)
  return c ? [c.r, c.g, c.b] : [0, 0, 0]
}

/** "#rrggbb" for a colour option (its alpha dropped), or `fallback` when the text is not a colour. */
export function hexOf(value, fallback) {
  const c = colorOf(value)
  return c ? `#${[c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('')}` : fallback
}

/** CSS rgba() for a colour option at an opacity from 0 to 1; a colour's own alpha is kept (multiplied in). */
export function rgba(color, alpha = 1) {
  const c = colorOf(color) || { r: 0, g: 0, b: 0, a: 1 }
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.round(Math.min(1, Math.max(0, alpha)) * c.a * 1000) / 1000})`
}

/**
 * A context that records the calls made on it, for tests of drawing code:
 * ctx.calls is a list of [name, ...args] and property writes as ['set', name, value].
 */
export function recordingContext() {
  const calls = []
  const gradient = { addColorStop: (...args) => calls.push(['addColorStop', ...args]) }
  const target = {
    calls,
    measureText: text => ({ width: String(text).length * 10 }),
    createLinearGradient: (...args) => { calls.push(['createLinearGradient', ...args]); return gradient },
    createRadialGradient: (...args) => { calls.push(['createRadialGradient', ...args]); return gradient },
  }
  return new Proxy(target, {
    get(obj, key) {
      if (key in obj) return obj[key]
      return (...args) => { calls.push([key, ...args]) }
    },
    set(obj, key, value) {
      calls.push(['set', key, value])
      obj[key] = value
      return true
    },
  })
}
