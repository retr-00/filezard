// DOM-free helpers shared by every spec module and by the tool shells.
// Nothing here may import React, MUI, lucide or browser-only APIs: spec modules
// import it and are tested with `node --test`.

export const OPTION_TYPES = ['select', 'toggle', 'number', 'range', 'text', 'textarea', 'password', 'color', 'date', 'time', 'datetime']

/**
 * An option's min, max or step: a number, or a function of the current values
 * (max: values => values.unit === '%' ? 50 : 500). Options with a function min need a default.
 */
export function limitOf(option, field, values = {}) {
  const limit = option[field]
  return typeof limit === 'function' ? limit(values) : limit
}

/** Starting values for an option schema (the shells use the same rules). */
export function optionDefaults(options = []) {
  const values = {}
  for (const option of options) {
    if (option.default !== undefined) values[option.key] = option.default
    else if (option.type === 'toggle') values[option.key] = false
    else if (option.type === 'select') values[option.key] = option.choices?.[0]?.value
    else if (option.type === 'number' || option.type === 'range') values[option.key] = (typeof option.min === 'function' ? undefined : option.min) ?? 0
    else if (option.type === 'color') values[option.key] = '#000000'
    else values[option.key] = ''
  }
  return values
}

/** Copy of an option list with some defaults changed: withDefaults(options, { mode: 'upper' }). */
export function withDefaults(options = [], defaults = {}) {
  return options.map(option => (Object.hasOwn(defaults, option.key) ? { ...option, default: defaults[option.key] } : option))
}

/** Reads a number that may be '' or out of range. */
export function numberOption(value, fallback, min = -Infinity, max = Infinity) {
  const n = typeof value === 'number' ? value : Number(value)
  if (value === '' || value === null || value === undefined || typeof value === 'boolean' || !Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

/**
 * The values a shell hands to a spec function.
 * - number and range options: '' (a cleared field) becomes the option's default,
 *   and typed values are clamped to min/max. An option whose default is '' stays ''
 *   when cleared, so "blank means no limit" still works.
 * - spec.fixed values (see preset) are applied last.
 * CalcTool passes { raw: true }: calculators get '' for empty inputs and do their own checks.
 */
export function effectiveValues(options = [], values = {}, fixed = undefined, { raw = false } = {}) {
  const out = { ...values }
  if (!raw) {
    // Limits that are functions see the values as typed (plus fixed ones), e.g. the chosen unit.
    const seen = fixed ? { ...values, ...fixed } : values
    for (const option of options) {
      if (option.type !== 'number' && option.type !== 'range') continue
      const min = limitOf(option, 'min', seen)
      const max = limitOf(option, 'max', seen)
      const fallback = option.default !== undefined ? option.default : (min ?? 0)
      out[option.key] = numberOption(out[option.key], fallback, min ?? -Infinity, max ?? Infinity)
    }
  }
  return fixed ? { ...out, ...fixed } : out
}

/**
 * A preset of any spec (text, calc, image, file or visual): its own page with some
 * options fixed and others given new starting values.
 *   fixed     values applied on every run; their options are removed from the form
 *   defaults  new starting values for options that stay visible
 *   hide      more option keys to remove from the form (they keep their default value)
 *   ...rest   spec fields to replace (input, output, actionLabel, notes, …)
 * The shells merge spec.fixed into the values passed to show() and to the spec's
 * functions, so nothing is wrapped. In tests use specValues(spec) to get the same values.
 */
export function preset(spec, { fixed = {}, defaults = {}, hide = [], ...overrides } = {}) {
  const field = Array.isArray(spec.inputs) && !Array.isArray(spec.options) ? 'inputs' : 'options'
  const all = withDefaults(spec[field] || [], defaults)
  const base = optionDefaults(all)
  const pinned = { ...(spec.fixed || {}), ...fixed }
  for (const key of hide) if (!Object.hasOwn(pinned, key)) pinned[key] = base[key]
  return {
    ...spec,
    ...overrides,
    [field]: all.filter(option => !Object.hasOwn(pinned, option.key)),
    fixed: pinned,
  }
}

/** For tests: the values a shell passes to a spec on first render, plus any overrides. */
export function specValues(spec, overrides = {}) {
  const options = spec.options || spec.inputs || []
  return { ...effectiveValues(options, { ...optionDefaults(options), ...overrides }, undefined, { raw: !!spec.inputs }), ...(spec.fixed || {}) }
}

const numberFormats = new Map()

/**
 * Formats a number for display: digit grouping, at most `maxDecimals` decimals,
 * no "-0", and exponent notation for very large or very small values.
 * The format is fixed (en-US) so results are the same everywhere, including tests.
 */
export function formatNumber(value, maxDecimals = 6) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—'
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '−∞'
  // Below 1e-12 is treated as floating-point noise (0.1 + 0.2 - 0.3).
  if (Object.is(value, -0) || Math.abs(value) < 1e-12) value = 0
  const abs = Math.abs(value)
  if (abs !== 0 && (abs >= 1e21 || abs < 1e-6)) return value.toExponential(Math.min(Math.max(maxDecimals, 1), 10)).replace(/\.?0+e/, 'e')
  if (!numberFormats.has(maxDecimals)) numberFormats.set(maxDecimals, new Intl.NumberFormat('en-US', { maximumFractionDigits: maxDecimals }))
  return numberFormats.get(maxDecimals).format(value)
}

/** "1.5 MB" style sizes (1 KB = 1024 bytes, as file managers show them). */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unit]}`
}

/** Visible options for a set of values, as the shells decide it (for tests). */
export function visibleOptions(spec, values = specValues(spec)) {
  const merged = { ...values, ...(spec.fixed || {}) }
  return (spec.options || spec.inputs || []).filter(option => !option.show || option.show(merged))
}

// ── Colours ─────────────────────────────────────────────────────────────────

// The CSS named colours (CSS Color Module Level 4), as name:rrggbb.
const COLOR_NAMES = 'aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,' +
  'black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,' +
  'chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,' +
  'cyan:00ffff,darkblue:00008b,darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,' +
  'darkgrey:a9a9a9,darkkhaki:bdb76b,darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,' +
  'darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f,' +
  'darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff,dimgray:696969,' +
  'dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,fuchsia:ff00ff,' +
  'gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,' +
  'grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,' +
  'lavender:e6e6fa,lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,' +
  'lightcyan:e0ffff,lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,' +
  'lightpink:ffb6c1,lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,' +
  'lightslategrey:778899,lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,' +
  'magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,' +
  'mediumseagreen:3cb371,mediumslateblue:7b68ee,mediumspringgreen:00fa9a,mediumturquoise:48d1cc,' +
  'mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,' +
  'navy:000080,oldlace:fdf5e6,olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,' +
  'palegoldenrod:eee8aa,palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,' +
  'peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:663399,' +
  'red:ff0000,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,seagreen:2e8b57,' +
  'seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,slategray:708090,slategrey:708090,' +
  'snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,' +
  'turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32'

let colorNames = null
const namedColor = name => (colorNames ||= new Map(COLOR_NAMES.split(',').map(pair => pair.split(':')))).get(name)

const clampTo = (value, lo, hi) => Math.min(hi, Math.max(lo, value))

/** A CSS <number> ("12", "-0.5", ".5", "1e2"), or null. */
function cssNumber(token) {
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/.test(token) ? Number(token) : null
}

/** { value, percent } for "50" or "50%", or null. */
function numberOrPercent(token) {
  const percent = token.endsWith('%')
  const value = cssNumber(percent ? token.slice(0, -1) : token)
  return value === null ? null : { value, percent }
}

/** A hue in degrees from a number or an angle (deg, grad, rad, turn), or null. */
function cssHue(token) {
  const m = /^(.*?)(deg|grad|rad|turn)?$/.exec(token)
  const n = cssNumber(m[1])
  if (n === null) return null
  const unit = m[2] || 'deg'
  return unit === 'deg' ? n : unit === 'grad' ? n * 0.9 : unit === 'rad' ? (n * 180) / Math.PI : n * 360
}

/** HSL to [r, g, b] from 0 to 1 (h in degrees, s and l from 0 to 1), as CSS Color 4 defines it. */
function hslChannels(h, s, l) {
  const hue = ((h % 360) + 360) % 360
  const a = s * Math.min(l, 1 - l)
  const f = n => {
    const k = (n + hue / 30) % 12
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [f(0), f(8), f(4)]
}

/**
 * A colour function's arguments: { channels: [3 tokens], alpha, legacy } from "r, g, b[, a]"
 * (the comma syntax) or "r g b[ / a]" (the space syntax). Null when malformed.
 */
function colorArguments(body) {
  const text = body.trim()
  if (text.includes(',')) {
    const parts = text.split(',').map(part => part.trim())
    if ((parts.length !== 3 && parts.length !== 4) || parts.some(part => !part || /[\s/]/.test(part))) return null
    return { channels: parts.slice(0, 3), alpha: parts[3], legacy: true }
  }
  const [main, alpha, extra] = text.split('/')
  if (extra !== undefined) return null
  const channels = main.trim().split(/\s+/)
  const a = alpha?.trim()
  if (channels.length !== 3 || !channels[0] || a === '' || /\s/.test(a ?? '')) return null
  return { channels, alpha: a, legacy: false }
}

function hexColor(digits) {
  if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(digits)) return null
  const full = digits.length <= 4 ? [...digits].map(d => d + d).join('') : digits
  const byte = i => parseInt(full.slice(i, i + 2), 16)
  return { r: byte(0), g: byte(2), b: byte(4), a: full.length === 8 ? byte(6) / 255 : 1 }
}

/**
 * Reads a CSS colour without a browser: hex (#rgb, #rgba, #rrggbb, #rrggbbaa), rgb() and
 * rgba() and hsl() and hsla() in the comma or the space syntax (numbers or percentages, an
 * optional alpha), hwb(), the CSS colour names and "transparent". Returns { r, g, b, a } with
 * r, g and b rounded to whole numbers from 0 to 255 and a from 0 to 1, or null for anything
 * else, including forms only a browser can resolve (currentcolor, lab(), color(), color-mix()).
 * Out-of-range values are clamped, as CSS does.
 */
export function parseCssColor(text) {
  if (typeof text !== 'string') return null
  const s = text.trim().toLowerCase()
  if (!s || s.length > 200) return null
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  if (s.startsWith('#')) return hexColor(s.slice(1))
  const named = namedColor(s)
  if (named) return hexColor(named)
  const fn = /^(rgba?|hsla?|hwb)\(([^()]*)\)$/.exec(s)
  const args = fn && colorArguments(fn[2])
  if (!args) return null
  // "none" (a missing component, 0 here) exists only in the space syntax.
  const none = token => !args.legacy && token === 'none'
  let a = 1
  if (args.alpha !== undefined) {
    const alpha = none(args.alpha) ? { value: 0, percent: false } : numberOrPercent(args.alpha)
    if (!alpha) return null
    a = clampTo(alpha.percent ? alpha.value / 100 : alpha.value, 0, 1)
  }
  let channels
  if (fn[1].startsWith('rgb')) {
    const values = args.channels.map(t => (none(t) ? { value: 0, percent: false } : numberOrPercent(t)))
    if (values.includes(null)) return null
    // The comma syntax takes three numbers or three percentages, not a mix.
    if (args.legacy && new Set(values.map(v => v.percent)).size > 1) return null
    channels = values.map(v => clampTo(v.percent ? v.value / 100 : v.value / 255, 0, 1))
  } else {
    // hsl() and hwb(): a hue, then two percentages (plain numbers are allowed in the space syntax).
    if (fn[1] === 'hwb' && args.legacy) return null
    const [ht, xt, yt] = args.channels
    const h = none(ht) ? 0 : cssHue(ht)
    const [x, y] = [xt, yt].map(t => (none(t) ? { value: 0, percent: true } : numberOrPercent(t)))
    if (h === null || !x || !y || (args.legacy && !(x.percent && y.percent))) return null
    const p = clampTo(x.value / 100, 0, 1)
    const q = clampTo(y.value / 100, 0, 1)
    if (fn[1] === 'hwb') {
      // Whiteness and blackness that add up to 100% or more give a grey.
      channels = p + q >= 1 ? [p / (p + q), p / (p + q), p / (p + q)] : hslChannels(h, 1, 0.5).map(c => c * (1 - p - q) + p)
    } else {
      channels = hslChannels(h, p, q)
    }
  }
  const [r, g, b] = channels.map(c => Math.round(c * 255))
  return { r, g, b, a }
}
