// Mesh gradient generator (VisualTool spec): soft colour blobs over a base
// colour. The CSS is layered radial-gradient()s; the SVG preview (and the PNG
// and SVG downloads) draw the same ellipses with the same sizes, so the copied
// CSS looks like the preview on a box with the same proportions.
//
// CSS sizes a radial-gradient "at X% Y%" as an ellipse through the farthest
// corner (default farthest-corner), with the aspect ratio of farthest-side:
// rx = √2 · max(cx, W − cx) and ry = √2 · max(cy, H − cy).
import { readColor, cssColor, toHex, hslToRgb } from './color.js'
import { fmt, seededRandom, newSeed, cssRule } from './shared.js'

const MAX_POINTS = 6
const DEFAULT_COLORS = ['#ff9a8b', '#a18cd1', '#8fd3f4', '#fbc2eb', '#84fab0', '#ffd194']
const INDEXES = [1, 2, 3, 4, 5, 6]

const pointCount = o => Math.max(2, Math.min(MAX_POINTS, Math.round(Number(o.count) || 2)))

/**
 * Colour points spread over the box (best-candidate sampling with a seeded
 * random source): [{ x, y, color }], x and y in whole percent.
 */
export function meshPoints(o) {
  const random = seededRandom(o.seed)
  const points = []
  for (let i = 1; i <= pointCount(o); i++) {
    let best = null
    for (let k = 0; k < 12; k++) {
      const candidate = { x: Math.round(random() * 100), y: Math.round(random() * 100) }
      const distance = points.length ? Math.min(...points.map(p => Math.hypot(p.x - candidate.x, p.y - candidate.y))) : 0
      if (!best || distance > best.distance) best = { ...candidate, distance }
    }
    points.push({ x: best.x, y: best.y, color: readColor(o[`color${i}`], `Colour ${i}`) })
  }
  return points
}

/** Ellipse radii CSS uses for a radial gradient centred at (cx, cy) in a width × height box. */
export function farthestCornerRadii(cx, cy, width, height) {
  return { rx: Math.SQRT2 * Math.max(cx, width - cx), ry: Math.SQRT2 * Math.max(cy, height - cy) }
}

/** The CSS radial-gradient layers, top layer first. */
export function meshLayers(points, spread) {
  return points.map(p => `radial-gradient(at ${p.x}% ${p.y}%, ${cssColor(p.color)} 0%, transparent ${Math.round(spread)}%)`)
}

/** SVG drawing of the same layers. */
export function meshSvg({ points, base, width, height, spread }) {
  const defs = []
  const rects = []
  points.forEach((p, i) => {
    const cx = (p.x / 100) * width
    const cy = (p.y / 100) * height
    const { rx, ry } = farthestCornerRadii(cx, cy, width, height)
    const k = ry / rx
    const hex = toHex(p.color, { alpha: false })
    const opacity = p.color.alpha ?? 1
    defs.push(
      `<radialGradient id="m${i}" gradientUnits="userSpaceOnUse" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(rx)}" gradientTransform="matrix(1 0 0 ${fmt(k, 6)} 0 ${fmt(cy - cy * k, 4)})">` +
      `<stop offset="0" stop-color="${hex}"${opacity < 1 ? ` stop-opacity="${fmt(opacity, 3)}"` : ''}/>` +
      `<stop offset="${fmt(spread / 100, 4)}" stop-color="${hex}" stop-opacity="0"/></radialGradient>`,
    )
    // CSS paints the first layer on top; SVG paints later elements on top.
    rects.unshift(`<rect width="${width}" height="${height}" fill="url(#m${i})"/>`)
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs>${defs.join('')}</defs><rect width="${width}" height="${height}" fill="${toHex(base, { alpha: false })}"/>${rects.join('')}</svg>`
}

export const meshGradient = {
  options: [
    { key: 'base', label: 'Base colour', type: 'color', default: '#fdf2f8' },
    { key: 'count', label: 'Colour points', type: 'range', min: 2, max: MAX_POINTS, default: 4 },
    ...INDEXES.map(i => ({ key: `color${i}`, label: `Colour ${i}`, type: 'color', default: DEFAULT_COLORS[i - 1], show: o => pointCount(o) >= i })),
    { key: 'spread', label: 'Blend size', type: 'range', min: 20, max: 100, default: 55, unit: '%', help: 'How far each colour reaches before fading out.' },
    { key: 'width', label: 'Image width', type: 'number', min: 100, max: 4000, default: 1200, unit: 'px' },
    { key: 'height', label: 'Image height', type: 'number', min: 100, max: 4000, default: 800, unit: 'px' },
    { key: 'seed', label: 'Layout number', type: 'number', min: 1, max: 999999, default: 7, help: 'Each number places the colours differently; Shuffle picks a new one.' },
    { key: 'shuffleColors', label: 'Shuffle colours too', type: 'toggle', default: true },
  ],
  render(o) {
    const width = Math.round(o.width)
    const height = Math.round(o.height)
    const base = readColor(o.base, 'Base colour')
    const points = meshPoints(o)
    const css = cssRule('.mesh-gradient', [['background-color', cssColor(base)], ['background-image', meshLayers(points, o.spread)]])
    const svg = meshSvg({ points, base, width, height, spread: o.spread })
    return {
      svg,
      code: [
        { label: `CSS (looks the same on a box with a ${width}:${height} shape)`, text: css, filename: 'mesh-gradient.css', type: 'text/css' },
        { label: 'SVG', text: svg, filename: 'mesh-gradient.svg', type: 'image/svg+xml' },
      ],
    }
  },
  // Decoration only.
  randomize(o) {
    const next = { ...o, seed: newSeed() }
    if (o.shuffleColors !== false) {
      const hue = Math.random() * 360
      INDEXES.forEach(i => { next[`color${i}`] = toHex(hslToRgb(hue + i * (35 + Math.random() * 40), 0.75 + Math.random() * 0.2, 0.68 + Math.random() * 0.12)) })
      next.base = toHex(hslToRgb(hue, 0.6, 0.95))
    }
    return next
  },
  filename: 'mesh-gradient',
}
