// SVG background generator (VisualTool spec): layered waves, peaks and steps,
// scattered circles, corner blobs and low-poly triangles for hero sections,
// slides and wallpapers. Shapes come from a seeded random source, so the same
// "layout number" always gives the same picture.
import { readColor, cssColor, toHex, mix, shiftLightness } from './color.js'
import { fmt, seededRandom, newSeed, smoothPath, svgDataUri, cssRule } from './shared.js'

export const BACKGROUND_STYLES = [
  { value: 'waves', label: 'Layered waves' },
  { value: 'peaks', label: 'Layered peaks' },
  { value: 'steps', label: 'Layered steps' },
  { value: 'circles', label: 'Scattered circles' },
  { value: 'blobs', label: 'Corner blobs' },
  { value: 'lowpoly', label: 'Low-poly triangles' },
]

const LAYERED = ['waves', 'peaks', 'steps']
const f1 = n => fmt(n, 1)

/** Colour for layer i of n, blended in OKLab from the back colour to the front colour. */
function layerColor(from, to, i, n) {
  return toHex(mix(from, to, n <= 1 ? 1 : i / (n - 1), 'oklab'), { alpha: false })
}

function layeredShapes(o, { width: W, height: H, from, to, random }) {
  const n = Math.max(1, Math.round(o.layers))
  const rough = o.roughness / 100
  const out = []
  for (let i = 0; i < n; i++) {
    const baseline = H * (n === 1 ? 0.6 : 0.32 + (0.5 * i) / (n - 1))
    const amp = H * 0.13 * rough * (1 - (0.35 * i) / Math.max(1, n))
    const fill = layerColor(from, to, i, n)
    const y = () => Math.max(0, Math.min(H, baseline + amp * (random() * 2 - 1)))
    let d
    if (o.style === 'steps') {
      const steps = 4 + Math.round(rough * 6) + Math.floor(random() * 3)
      d = `M0 ${H}V${f1(y())}`
      for (let j = 1; j < steps; j++) d += `H${f1((W * j) / steps)}V${f1(y())}`
      d += `H${W}V${H}Z`
    } else {
      const count = o.style === 'peaks' ? 7 + Math.round(rough * 8) : 5 + Math.round(rough * 4)
      const points = Array.from({ length: count }, (_, j) => [(W * j) / (count - 1), y()])
      d = o.style === 'peaks'
        ? `M0 ${H}${points.map(p => `L${f1(p[0])} ${f1(p[1])}`).join('')}L${W} ${H}Z`
        : `M0 ${H}L${smoothPath(points).slice(1)}L${W} ${H}Z`
    }
    out.push(`<path d="${d}" fill="${fill}"/>`)
  }
  return out
}

function circleShapes(o, { width: W, height: H, from, to, random }) {
  const n = Math.max(1, Math.round(o.circles))
  const small = Math.min(W, H)
  const circles = Array.from({ length: n }, () => ({
    cx: random() * W,
    cy: random() * H,
    r: small * (0.02 + random() ** 2 * 0.2),
    fill: toHex(mix(from, to, random(), 'oklab'), { alpha: false }),
    opacity: 0.55 + random() * 0.4,
  }))
  circles.sort((a, b) => b.r - a.r) // small circles on top
  return circles.map(c => `<circle cx="${f1(c.cx)}" cy="${f1(c.cy)}" r="${f1(c.r)}" fill="${c.fill}" fill-opacity="${fmt(c.opacity, 2)}"/>`)
}

function blobShapes(o, { width: W, height: H, from, to, random }) {
  const n = Math.max(1, Math.round(o.blobs))
  const corners = [[0, 0], [W, H], [W, 0], [0, H]]
  const small = Math.min(W, H)
  const out = []
  for (let i = 0; i < n; i++) {
    const [cx, cy] = i < corners.length ? corners[i] : [W * (0.2 + random() * 0.6), H * (0.2 + random() * 0.6)]
    const radius = small * (i < corners.length ? 0.38 + random() * 0.22 : 0.12 + random() * 0.12)
    const points = Array.from({ length: 8 }, (_, k) => {
      const angle = (Math.PI * 2 * k) / 8
      const r = radius * (0.75 + random() * 0.5)
      return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
    })
    out.push(`<path d="${smoothPath(points, { closed: true })}" fill="${layerColor(from, to, i, n)}"/>`)
  }
  return out
}

function lowPolyShapes(o, { width: W, height: H, from, to, random }) {
  const cols = Math.max(2, Math.round(o.cells))
  const rows = Math.max(2, Math.round((cols * H) / W))
  const cw = W / cols
  const ch = H / rows
  const jitter = 0.38 * (o.roughness / 100)
  const grid = []
  for (let r = 0; r <= rows; r++) {
    const row = []
    for (let c = 0; c <= cols; c++) {
      const edgeX = c === 0 || c === cols
      const edgeY = r === 0 || r === rows
      row.push([
        c * cw + (edgeX ? 0 : (random() * 2 - 1) * jitter * cw),
        r * ch + (edgeY ? 0 : (random() * 2 - 1) * jitter * ch),
      ])
    }
    grid.push(row)
  }
  const out = []
  const triangle = pts => {
    const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3
    const cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3
    const shade = (random() * 2 - 1) * 0.035 * (o.roughness / 100)
    const fill = toHex(shiftLightness(mix(from, to, (cx / W + cy / H) / 2, 'oklab'), shade), { alpha: false })
    // A hairline stroke in the same colour hides the seams anti-aliasing leaves between triangles.
    out.push(`<path d="M${f1(pts[0][0])} ${f1(pts[0][1])}L${f1(pts[1][0])} ${f1(pts[1][1])}L${f1(pts[2][0])} ${f1(pts[2][1])}Z" fill="${fill}" stroke="${fill}" stroke-width="0.6"/>`)
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = grid[r][c], b = grid[r][c + 1], d = grid[r + 1][c], e = grid[r + 1][c + 1]
      if (random() < 0.5) { triangle([a, b, e]); triangle([a, e, d]) } else { triangle([a, b, d]); triangle([b, e, d]) }
    }
  }
  return out
}

/** The SVG markup for a set of options. */
export function backgroundSvg(o) {
  const width = Math.round(o.width)
  const height = Math.round(o.height)
  const ctx = {
    width,
    height,
    from: readColor(o.from, 'Back colour'),
    to: readColor(o.to, 'Front colour'),
    random: seededRandom(o.seed),
  }
  const bg = o.style === 'lowpoly' ? '' : `<rect width="${width}" height="${height}" fill="${toHex(readColor(o.background, 'Background'), { alpha: false })}"/>`
  const shapes = o.style === 'circles' ? circleShapes(o, ctx)
    : o.style === 'blobs' ? blobShapes(o, ctx)
      : o.style === 'lowpoly' ? lowPolyShapes(o, ctx)
        : layeredShapes(o, ctx)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bg}${shapes.join('')}</svg>`
}

export const svgBackground = {
  options: [
    { key: 'style', label: 'Style', type: 'select', default: 'waves', choices: BACKGROUND_STYLES },
    { key: 'background', label: 'Background', type: 'color', default: '#fff7ed', show: o => o.style !== 'lowpoly' },
    { key: 'from', label: 'Back colour', type: 'color', default: '#fdba74' },
    { key: 'to', label: 'Front colour', type: 'color', default: '#9a3412' },
    { key: 'layers', label: 'Layers', type: 'range', min: 1, max: 10, default: 5, show: o => LAYERED.includes(o.style) },
    { key: 'circles', label: 'Circles', type: 'range', min: 1, max: 80, default: 24, show: o => o.style === 'circles' },
    { key: 'blobs', label: 'Blobs', type: 'range', min: 1, max: 8, default: 4, show: o => o.style === 'blobs' },
    { key: 'cells', label: 'Detail', type: 'range', min: 3, max: 30, default: 10, show: o => o.style === 'lowpoly' },
    { key: 'roughness', label: 'Roughness', type: 'range', min: 0, max: 100, default: 55, unit: '%', show: o => LAYERED.includes(o.style) || o.style === 'lowpoly' },
    { key: 'width', label: 'Width', type: 'number', min: 100, max: 4000, default: 1440, unit: 'px' },
    { key: 'height', label: 'Height', type: 'number', min: 100, max: 4000, default: 810, unit: 'px' },
    { key: 'seed', label: 'Layout number', type: 'number', min: 1, max: 999999, default: 12, help: 'Each number gives a different layout; Shuffle picks a new one.' },
  ],
  render(o) {
    const svg = backgroundSvg(o)
    const css = cssRule('.hero', [['background-color', o.style === 'lowpoly' ? cssColor(readColor(o.from, 'Back colour')) : cssColor(readColor(o.background, 'Background'))], ['background-image', `url("${svgDataUri(svg)}")`], ['background-size', 'cover'], ['background-position', 'center']])
    return {
      svg,
      code: [
        { label: 'SVG', text: svg, filename: 'background.svg', type: 'image/svg+xml' },
        { label: 'CSS (SVG embedded as a data URI)', text: css, filename: 'background.css', type: 'text/css' },
      ],
    }
  },
  // Decoration only: a new layout, keeping the colours.
  randomize(o) {
    return { ...o, seed: newSeed() }
  },
  filename: 'background',
}
