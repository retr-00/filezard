// Shadow generators (VisualTool specs):
//   boxShadow     one box-shadow, or several layered ones for a soft, natural shadow
//   smoothShadow  preset of boxShadow with the layered mode fixed
//   textShadow    text-shadow styles: simple, glow, outline, 3D and retro
import { readColor, cssColor } from './color.js'
import { px, cssRule, reactStyle, SYSTEM_FONTS, FONT_CHOICES } from './shared.js'
import { preset } from '../util.js'

const rad = deg => (deg * Math.PI) / 180

/** One shadow: "inset 0 10px 30px -5px rgba(0, 0, 0, 0.25)". Spread is left out when 0. */
export function shadowText({ x = 0, y = 0, blur = 0, spread = 0, color, alpha = 1, inset = false }) {
  const parts = [px(x), px(y), px(blur)]
  if (Math.round(spread * 100) !== 0) parts.push(px(spread))
  return `${inset ? 'inset ' : ''}${parts.join(' ')} ${cssColor(color, alpha)}`
}

/**
 * Layered shadow geometry: `layers` shadows whose offset and blur double from
 * one layer to the next, ending at `distance` and `blur`. Each layer's opacity
 * is chosen so that where all layers overlap the shadow reaches `opacity`.
 * `angle` is the direction the shadow falls (90 = straight down).
 */
export function layeredShadow({ layers, distance, blur, opacity, angle = 90 }) {
  const n = Math.max(1, Math.round(layers))
  const alpha = 1 - (1 - Math.min(1, Math.max(0, opacity))) ** (1 / n)
  const out = []
  for (let i = 1; i <= n; i++) {
    const f = 2 ** (i - n)
    out.push({ x: Math.cos(rad(angle)) * distance * f, y: Math.sin(rad(angle)) * distance * f, blur: blur * f, alpha })
  }
  return out
}

/** The box-shadow layers (as CSS text) for a set of options. */
export function boxShadowLayers(o) {
  const color = readColor(o.color, 'Shadow colour')
  if (o.mode === 'layered') {
    return layeredShadow({ layers: o.layers, distance: o.distance, blur: o.layerBlur, opacity: o.layerOpacity / 100, angle: o.angle })
      .map(l => shadowText({ ...l, color }))
  }
  return [shadowText({ x: o.x, y: o.y, blur: o.blur, spread: o.spread, color, alpha: o.opacity / 100, inset: o.inset })]
}

export const boxShadow = {
  options: [
    {
      key: 'mode', label: 'Shadow', type: 'select', default: 'single', wide: true,
      choices: [{ value: 'single', label: 'One shadow' }, { value: 'layered', label: 'Layered (smooth, natural)' }],
    },
    { key: 'x', label: 'Horizontal offset', type: 'range', min: -100, max: 100, default: 0, unit: 'px', show: o => o.mode !== 'layered' },
    { key: 'y', label: 'Vertical offset', type: 'range', min: -100, max: 100, default: 10, unit: 'px', show: o => o.mode !== 'layered' },
    { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 200, default: 30, unit: 'px', show: o => o.mode !== 'layered' },
    { key: 'spread', label: 'Spread', type: 'range', min: -100, max: 100, default: -6, unit: 'px', show: o => o.mode !== 'layered' },
    { key: 'opacity', label: 'Opacity', type: 'range', min: 0, max: 100, default: 25, unit: '%', show: o => o.mode !== 'layered' },
    { key: 'inset', label: 'Inner shadow (inset)', type: 'toggle', default: false, show: o => o.mode !== 'layered' },
    { key: 'layers', label: 'Layers', type: 'range', min: 2, max: 10, default: 5, show: o => o.mode === 'layered' },
    { key: 'distance', label: 'Distance', type: 'range', min: 0, max: 200, default: 40, unit: 'px', show: o => o.mode === 'layered' },
    { key: 'layerBlur', label: 'Blur', type: 'range', min: 0, max: 300, default: 64, unit: 'px', show: o => o.mode === 'layered' },
    { key: 'layerOpacity', label: 'Darkness', type: 'range', min: 0, max: 100, default: 30, unit: '%', show: o => o.mode === 'layered' },
    { key: 'angle', label: 'Direction', type: 'range', min: 0, max: 359, default: 90, unit: '°', help: '90° falls straight down, 0° to the right.', show: o => o.mode === 'layered' },
    { key: 'color', label: 'Shadow colour', type: 'color', default: '#0f172a' },
    { key: 'boxColor', label: 'Box colour', type: 'color', default: '#ffffff' },
    { key: 'background', label: 'Page colour', type: 'color', default: '#e2e8f0' },
    { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 100, default: 16, unit: 'px' },
  ],
  render(o) {
    const layers = boxShadowLayers(o)
    const box = cssColor(readColor(o.boxColor, 'Box colour'))
    const page = cssColor(readColor(o.background, 'Page colour'))
    return {
      background: page,
      previewStyle: { width: 260, maxWidth: '100%', height: 170, borderRadius: o.radius, background: box, boxShadow: layers.join(', ') },
      code: [{ label: 'CSS', text: cssRule('.shadow', [['box-shadow', layers]]), filename: 'box-shadow.css', type: 'text/css' }],
    }
  },
  // Decoration only. Works for both modes, so presets that fix the mode can use it.
  randomize(o) {
    const r = (min, max) => Math.round(min + Math.random() * (max - min))
    return { ...o, x: r(-30, 30), y: r(0, 40), blur: r(5, 80), spread: r(-20, 10), opacity: r(10, 50), layers: r(3, 8), distance: r(10, 90), layerBlur: r(20, 160), layerOpacity: r(15, 45), angle: r(60, 120) }
  },
  filename: 'box-shadow',
}

export const smoothShadow = preset(boxShadow, { fixed: { mode: 'layered' } })

// ── Text shadow ─────────────────────────────────────────────────────────────

export const TEXT_SHADOW_STYLES = [
  { value: 'simple', label: 'Simple drop shadow' },
  { value: 'glow', label: 'Glow (neon)' },
  { value: 'outline', label: 'Outline' },
  { value: 'long', label: '3D (stacked)' },
  { value: 'retro', label: 'Retro (two colours)' },
]

/** The text-shadow layers (CSS text) for a set of options. */
export function textShadowLayers(o) {
  switch (o.style) {
    case 'glow': {
      const color = readColor(o.glowColor, 'Glow colour')
      const s = o.glowSize
      return [0.5, 1, 2, 4].map(k => shadowText({ blur: s * k, color, alpha: o.glowStrength / 100 }))
    }
    case 'outline': {
      const color = readColor(o.outlineColor, 'Outline colour')
      const w = o.outlineWidth
      const steps = w <= 1 ? 8 : 16
      return Array.from({ length: steps }, (_, k) => {
        const a = (2 * Math.PI * k) / steps
        return shadowText({ x: Math.round(Math.cos(a) * w * 100) / 100, y: Math.round(Math.sin(a) * w * 100) / 100, color })
      })
    }
    case 'long': {
      const color = readColor(o.depthColor, '3D colour')
      const n = Math.max(1, Math.round(o.depth))
      return Array.from({ length: n }, (_, k) => {
        const d = k + 1
        return shadowText({ x: Math.cos(rad(o.depthAngle)) * d, y: Math.sin(rad(o.depthAngle)) * d, color, alpha: o.fade ? 1 - k / (n + 1) : 1 })
      })
    }
    case 'retro': {
      const first = readColor(o.retroColor1, 'First colour')
      const second = readColor(o.retroColor2, 'Second colour')
      const d = o.retroOffset
      return [shadowText({ x: d, y: d, color: first }), shadowText({ x: d * 2, y: d * 2, color: second })]
    }
    default: {
      const color = readColor(o.shadowColor, 'Shadow colour')
      return [shadowText({ x: o.x, y: o.y, blur: o.blur, color, alpha: o.opacity / 100 })]
    }
  }
}

const is = style => o => o.style === style

export const textShadow = {
  options: [
    { key: 'style', label: 'Style', type: 'select', default: 'simple', choices: TEXT_SHADOW_STYLES },
    { key: 'text', label: 'Preview text', type: 'text', default: 'Shadow' },
    { key: 'x', label: 'Horizontal offset', type: 'range', min: -50, max: 50, default: 4, unit: 'px', show: is('simple') },
    { key: 'y', label: 'Vertical offset', type: 'range', min: -50, max: 50, default: 4, unit: 'px', show: is('simple') },
    { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 50, default: 8, unit: 'px', show: is('simple') },
    { key: 'opacity', label: 'Opacity', type: 'range', min: 0, max: 100, default: 35, unit: '%', show: is('simple') },
    { key: 'shadowColor', label: 'Shadow colour', type: 'color', default: '#000000', show: is('simple') },
    { key: 'glowColor', label: 'Glow colour', type: 'color', default: '#22d3ee', show: is('glow') },
    { key: 'glowSize', label: 'Glow size', type: 'range', min: 1, max: 40, default: 8, unit: 'px', show: is('glow') },
    { key: 'glowStrength', label: 'Glow strength', type: 'range', min: 10, max: 100, default: 90, unit: '%', show: is('glow') },
    { key: 'outlineWidth', label: 'Outline width', type: 'range', min: 1, max: 8, default: 2, unit: 'px', show: is('outline') },
    // Not near the default text colour (#1e293b), or the outline cannot be seen.
    { key: 'outlineColor', label: 'Outline colour', type: 'color', default: '#3b82f6', show: is('outline') },
    { key: 'depth', label: 'Depth', type: 'range', min: 1, max: 60, default: 10, unit: 'px', show: is('long') },
    { key: 'depthAngle', label: 'Direction', type: 'range', min: 0, max: 359, default: 45, unit: '°', show: is('long') },
    { key: 'depthColor', label: '3D colour', type: 'color', default: '#9a3412', show: is('long') },
    { key: 'fade', label: 'Fade towards the back', type: 'toggle', default: false, show: is('long') },
    { key: 'retroOffset', label: 'Offset', type: 'range', min: 1, max: 20, default: 4, unit: 'px', show: is('retro') },
    { key: 'retroColor1', label: 'First colour', type: 'color', default: '#f472b6', show: is('retro') },
    { key: 'retroColor2', label: 'Second colour', type: 'color', default: '#22d3ee', show: is('retro') },
    { key: 'textColor', label: 'Text colour', type: 'color', default: '#1e293b' },
    { key: 'background', label: 'Background', type: 'color', default: '#f8fafc' },
    { key: 'fontSize', label: 'Text size', type: 'range', min: 16, max: 160, default: 72, unit: 'px' },
    { key: 'font', label: 'Font', type: 'select', default: 'sans', choices: FONT_CHOICES },
    {
      key: 'weight', label: 'Weight', type: 'select', default: 800,
      choices: [{ value: 400, label: 'Regular (400)' }, { value: 600, label: 'Semibold (600)' }, { value: 800, label: 'Extra bold (800)' }],
    },
  ],
  render(o) {
    const layers = textShadowLayers(o)
    const color = cssColor(readColor(o.textColor, 'Text colour'))
    const declarations = [['color', color], ['text-shadow', layers]]
    return {
      background: cssColor(readColor(o.background, 'Background')),
      previewText: String(o.text || 'Shadow').slice(0, 80),
      previewStyle: {
        ...reactStyle(declarations),
        fontFamily: SYSTEM_FONTS[o.font] || SYSTEM_FONTS.sans,
        fontSize: o.fontSize,
        fontWeight: o.weight,
        lineHeight: 1.15,
        textAlign: 'center',
        overflowWrap: 'anywhere',
        maxWidth: '100%',
        padding: '0.2em',
      },
      code: [{ label: 'CSS', text: cssRule('.text-shadow', declarations), filename: 'text-shadow.css', type: 'text/css' }],
    }
  },
  filename: 'text-shadow',
}
