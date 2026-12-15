// Colour blindness simulator (ImageOpTool spec).
//
// Protanopia, deuteranopia and tritanopia use the severity-1.0 matrices published by
// Machado, Oliveira and Fernandes, "A Physiologically-based Model for Simulation of Color
// Vision Deficiency" (IEEE TVCG, 2009), applied to linear-light RGB. Achromatopsia keeps
// only luminance (Rec. 709 weights in linear light). A severity below 100% blends the
// simulation with normal vision: an approximation of the milder, more common forms
// (protanomaly, deuteranomaly, tritanomaly), not the paper's own per-severity matrices.
//
// The compare view puts normal vision and the three dichromacies side by side: transform()
// lays out the 2 × 2 grid and draws labels, apply() then simulates each quadrant.
import { clamp, num, SRGB_TO_LINEAR, linearToSrgbByte } from './image-edit-pixels.js'

export const CVD_MATRICES = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
}

/** Simulates a colour vision type inside a rectangle { x, y, w, h } (default: everything). */
export function simulateVision(imageData, type, severity = 1, rect = null) {
  const m = CVD_MATRICES[type]
  if (!m) return imageData
  const { data, width, height } = imageData
  const s = clamp(severity, 0, 1)
  if (s === 0) return imageData
  const x0 = rect ? clamp(Math.round(rect.x), 0, width) : 0
  const y0 = rect ? clamp(Math.round(rect.y), 0, height) : 0
  const x1 = rect ? clamp(Math.round(rect.x + rect.w), 0, width) : width
  const y1 = rect ? clamp(Math.round(rect.y + rect.h), 0, height) : height
  for (let y = y0; y < y1; y++) {
    for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
      const r = SRGB_TO_LINEAR[data[i]]
      const g = SRGB_TO_LINEAR[data[i + 1]]
      const b = SRGB_TO_LINEAR[data[i + 2]]
      const sr = m[0] * r + m[1] * g + m[2] * b
      const sg = m[3] * r + m[4] * g + m[5] * b
      const sb = m[6] * r + m[7] * g + m[8] * b
      data[i] = linearToSrgbByte(r + (sr - r) * s)
      data[i + 1] = linearToSrgbByte(g + (sg - g) * s)
      data[i + 2] = linearToSrgbByte(b + (sb - b) * s)
    }
  }
  return imageData
}

// ── Side-by-side comparison ────────────────────────────────────────────────

export const COMPARE_PANELS = [
  { type: null, label: 'Normal vision' },
  { type: 'protanopia', label: 'Protanopia' },
  { type: 'deuteranopia', label: 'Deuteranopia' },
  { type: 'tritanopia', label: 'Tritanopia' },
]

export const COMPARE_MAX_SIDE = 4096

/** The four quadrants of a width × height grid, in COMPARE_PANELS order. */
export function compareLayout(width, height) {
  const mx = Math.round(width / 2)
  const my = Math.round(height / 2)
  return [
    { x: 0, y: 0, w: mx, h: my },
    { x: mx, y: 0, w: width - mx, h: my },
    { x: 0, y: my, w: mx, h: height - my },
    { x: mx, y: my, w: width - mx, h: height - my },
  ]
}

/**
 * Size of the comparison grid for a source of `size` (already scaled by `scale` for a
 * preview): two copies across and two down, shrunk so the full-size grid stays within
 * COMPARE_MAX_SIDE pixels on each side.
 */
export function compareSize(size, scale = 1) {
  const fullW = size.width / scale
  const fullH = size.height / scale
  const f = Math.min(1, COMPARE_MAX_SIDE / (2 * fullW), COMPARE_MAX_SIDE / (2 * fullH))
  return { width: Math.max(2, Math.round(2 * size.width * f)), height: Math.max(2, Math.round(2 * size.height * f)) }
}

function drawCompare(ctx, source, width, height) {
  const rects = compareLayout(width, height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  rects.forEach(r => ctx.drawImage(source, r.x, r.y, r.w, r.h))
  // White divider lines (white looks the same to everyone, so the simulation leaves them).
  const line = Math.max(2, Math.round(Math.min(width, height) * 0.004))
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(rects[1].x - line / 2, 0, line, height)
  ctx.fillRect(0, rects[2].y - line / 2, width, line)
  const font = Math.max(11, Math.round(Math.min(rects[0].w, rects[0].h) * 0.065))
  const pad = Math.round(font * 0.45)
  ctx.font = `600 ${font}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
  ctx.textBaseline = 'top'
  rects.forEach((r, i) => {
    const text = COMPARE_PANELS[i].label
    const textWidth = ctx.measureText(text).width
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'
    ctx.fillRect(r.x + pad, r.y + pad, textWidth + pad * 2, font + pad * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, r.x + pad * 2, r.y + pad * 2)
  })
}

const TYPES = [
  { value: 'deuteranopia', label: 'Deuteranopia (no green cones; the red-green type most common in men)' },
  { value: 'protanopia', label: 'Protanopia (no red cones; reds look dark)' },
  { value: 'tritanopia', label: 'Tritanopia (no blue cones; blue-yellow confusion, rare)' },
  { value: 'achromatopsia', label: 'Achromatopsia (no colour vision at all, very rare)' },
]

export const colorBlindnessSimulator = {
  options: [
    {
      key: 'view', label: 'Show', type: 'select', default: 'single',
      choices: [
        { value: 'single', label: 'One type of colour blindness' },
        { value: 'compare', label: 'Normal vision and three types side by side' },
      ],
    },
    { key: 'type', label: 'Type', type: 'select', default: 'deuteranopia', choices: TYPES, show: v => v.view !== 'compare' },
    {
      key: 'severity', label: 'Severity', type: 'range', min: 10, max: 100, default: 100, unit: '%', show: v => v.view !== 'compare',
      help: '100% is complete colour blindness of this type. Lower values approximate the milder, far more common forms by blending with normal vision.',
    },
  ],
  notes: 'A simulation based on a published model of colour vision (Machado et al., 2009). Real colour blindness varies from person to person, so use it as a guide, not a diagnosis.',
  transform(size, o, info) {
    if (o.view !== 'compare') return { width: size.width, height: size.height, draw: (ctx, source) => ctx.drawImage(source, 0, 0) }
    const out = compareSize(size, info && info.scale > 0 ? info.scale : 1)
    return { ...out, draw: (ctx, source) => drawCompare(ctx, source, out.width, out.height) }
  },
  apply(imageData, o) {
    if (o.view !== 'compare') return simulateVision(imageData, o.type, num(o.severity, 100, 10, 100) / 100)
    compareLayout(imageData.width, imageData.height).forEach((rect, i) => {
      if (COMPARE_PANELS[i].type) simulateVision(imageData, COMPARE_PANELS[i].type, 1, rect)
    })
    return imageData
  },
  output: { type: 'keep', suffix: o => (o.view === 'compare' ? '_color-vision' : `_${CVD_MATRICES[o.type] ? o.type : 'simulated'}`) },
}
