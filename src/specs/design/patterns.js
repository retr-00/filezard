// SVG pattern generator (VisualTool spec): seamless tiles (dots, grids, stripes,
// zigzags, waves, hexagons…) as an SVG or PNG image of any size, plus CSS that
// repeats the tile as a background. Shapes that cross the tile edge are drawn
// again on the other side, so the tiles join without seams.
import { readColor, toHex } from './color.js'
import { fmt, svgDataUri, cssRule } from './shared.js'

export const SVG_PATTERNS = [
  { value: 'dots', label: 'Dots' },
  { value: 'polka', label: 'Polka dots (offset rows)' },
  { value: 'grid', label: 'Grid lines' },
  { value: 'checks', label: 'Checkerboard' },
  { value: 'stripes-h', label: 'Horizontal stripes' },
  { value: 'stripes-v', label: 'Vertical stripes' },
  { value: 'diagonal', label: 'Diagonal lines /' },
  { value: 'diagonal-back', label: 'Diagonal lines \\' },
  { value: 'zigzag', label: 'Zigzag' },
  { value: 'waves', label: 'Waves' },
  { value: 'crosses', label: 'Plus signs' },
  { value: 'triangles', label: 'Triangles' },
  { value: 'diamonds', label: 'Diamonds' },
  { value: 'rings', label: 'Rings' },
  { value: 'hexagons', label: 'Hexagons (honeycomb)' },
]

const n = v => fmt(v, 2)

/**
 * One tile: { width, height, body } where body is SVG markup in the
 * foreground colour, drawn from (0, 0). S is the tile size, T the thickness.
 */
export function patternTile(pattern, S, T, fg) {
  const fill = `fill="${fg}"`
  const stroke = `fill="none" stroke="${fg}" stroke-width="${n(T)}"`
  switch (pattern) {
    case 'dots':
      return { width: S, height: S, body: `<circle cx="${n(S / 2)}" cy="${n(S / 2)}" r="${n(Math.min(T, S / 2))}" ${fill}/>` }
    case 'polka': {
      const r = n(Math.min(T, S / 4))
      return { width: S, height: S, body: `<circle cx="${n(S / 4)}" cy="${n(S / 4)}" r="${r}" ${fill}/><circle cx="${n((3 * S) / 4)}" cy="${n((3 * S) / 4)}" r="${r}" ${fill}/>` }
    }
    case 'grid':
      return { width: S, height: S, body: `<path d="M0 0H${n(S)}V${n(T)}H0ZM0 0H${n(T)}V${n(S)}H0Z" ${fill}/>` }
    case 'checks':
      return { width: S, height: S, body: `<path d="M0 0H${n(S / 2)}V${n(S / 2)}H0ZM${n(S / 2)} ${n(S / 2)}H${n(S)}V${n(S)}H${n(S / 2)}Z" ${fill}/>` }
    case 'stripes-h':
      return { width: S, height: S, body: `<rect width="${n(S)}" height="${n(Math.min(T, S))}" ${fill}/>` }
    case 'stripes-v':
      return { width: S, height: S, body: `<rect width="${n(Math.min(T, S))}" height="${n(S)}" ${fill}/>` }
    case 'diagonal':
      // The main line plus the two corner pieces that neighbouring tiles' lines spill into.
      return { width: S, height: S, body: `<path d="M${n(-T)} ${n(T)}L${n(T)} ${n(-T)}M0 ${n(S)}L${n(S)} 0M${n(S - T)} ${n(S + T)}L${n(S + T)} ${n(S - T)}" ${stroke} stroke-linecap="square"/>` }
    case 'diagonal-back':
      return { width: S, height: S, body: `<path d="M${n(S - T)} ${n(-T)}L${n(S + T)} ${n(T)}M0 0L${n(S)} ${n(S)}M${n(-T)} ${n(S - T)}L${n(T)} ${n(S + T)}" ${stroke} stroke-linecap="square"/>` }
    case 'zigzag': {
      const h = S / 2
      const rows = [-h, 0, h].map(dy => `M${n(-S / 2)} ${n(dy + h * 0.25)}L0 ${n(dy + h * 0.75)}L${n(S / 2)} ${n(dy + h * 0.25)}L${n(S)} ${n(dy + h * 0.75)}L${n(S * 1.5)} ${n(dy + h * 0.25)}`).join('')
      return { width: S, height: h, body: `<path d="${rows}" ${stroke} stroke-linejoin="round"/>` }
    }
    case 'waves': {
      const h = S / 2
      const a = h * 0.5
      const rows = [-h, 0, h].map(dy => `M0 ${n(dy + h / 2)}Q${n(S / 4)} ${n(dy + h / 2 - a)} ${n(S / 2)} ${n(dy + h / 2)}T${n(S)} ${n(dy + h / 2)}`).join('')
      return { width: S, height: h, body: `<path d="${rows}" ${stroke} stroke-linecap="round"/>` }
    }
    case 'crosses': {
      const len = S * 0.5
      const t = Math.min(T, len)
      const c = S / 2
      return { width: S, height: S, body: `<path d="M${n(c - len / 2)} ${n(c - t / 2)}h${n(len)}v${n(t)}h${n(-len)}ZM${n(c - t / 2)} ${n(c - len / 2)}h${n(t)}v${n(len)}h${n(-t)}Z" ${fill}/>` }
    }
    case 'triangles': {
      const h = (S * Math.sqrt(3)) / 2
      const up = (x, y) => `M${n(x)} ${n(y + h)}L${n(x + S / 2)} ${n(y)}L${n(x + S)} ${n(y + h)}Z`
      return { width: S, height: 2 * h, body: `<path d="${up(0, 0)}${up(-S / 2, h)}${up(S / 2, h)}" ${fill}/>` }
    }
    case 'diamonds':
      return { width: S, height: S, body: `<path d="M${n(S / 2)} 0L${n(S)} ${n(S / 2)}L${n(S / 2)} ${n(S)}L0 ${n(S / 2)}Z" ${fill}/>` }
    case 'rings':
      return { width: S, height: S, body: `<circle cx="${n(S / 2)}" cy="${n(S / 2)}" r="${n(Math.max(0.5, S * 0.32))}" ${stroke}/>` }
    case 'hexagons': {
      const R = S / Math.sqrt(3) // pointy-top hexagons S wide
      const hex = (cx, cy) => {
        const pts = Array.from({ length: 6 }, (_, k) => {
          const angle = (Math.PI / 180) * (60 * k - 90)
          return `${n(cx + R * Math.cos(angle))} ${n(cy + R * Math.sin(angle))}`
        })
        return `M${pts.join('L')}Z`
      }
      let d = ''
      for (let j = -1; j <= 2; j++) {
        for (let i = -1; i <= 1; i++) d += hex(i * S + (Math.abs(j) % 2 ? S / 2 : 0), j * 1.5 * R)
      }
      return { width: S, height: 3 * R, body: `<path d="${d}" ${stroke} stroke-linejoin="round"/>` }
    }
    default:
      throw new Error(`Unknown pattern "${pattern}"`)
  }
}

function readPattern(o) {
  const fg = toHex(readColor(o.color, 'Pattern colour'), { alpha: false })
  const bg = o.transparent ? null : toHex(readColor(o.background, 'Background'), { alpha: false })
  const tile = patternTile(o.pattern, Number(o.size), Number(o.thickness), fg)
  return { fg, bg, tile }
}

/** A single tile as an SVG file (with its background unless transparent). */
export function tileSvg({ tile, bg }) {
  const w = n(tile.width)
  const h = n(tile.height)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${tile.body}</svg>`
}

/** A width × height image filled with the pattern. */
export function patternImageSvg({ tile, bg }, width, height) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><pattern id="tile" width="${n(tile.width)}" height="${n(tile.height)}" patternUnits="userSpaceOnUse">${tile.body}</pattern></defs>` +
    `${bg ? `<rect width="${width}" height="${height}" fill="${bg}"/>` : ''}<rect width="${width}" height="${height}" fill="url(#tile)"/></svg>`
}

export const svgPattern = {
  options: [
    { key: 'pattern', label: 'Pattern', type: 'select', default: 'dots', choices: SVG_PATTERNS },
    { key: 'color', label: 'Pattern colour', type: 'color', default: '#6366f1' },
    { key: 'background', label: 'Background', type: 'color', default: '#eef2ff', show: o => !o.transparent },
    { key: 'transparent', label: 'Transparent background', type: 'toggle', default: false },
    { key: 'size', label: 'Tile size', type: 'range', min: 8, max: 200, default: 32, unit: 'px' },
    { key: 'thickness', label: 'Dot size or line width', type: 'range', min: 1, max: 40, default: 4, unit: 'px', show: o => !['checks', 'diamonds', 'triangles'].includes(o.pattern) },
    { key: 'width', label: 'Image width', type: 'number', min: 16, max: 4000, default: 800, unit: 'px' },
    { key: 'height', label: 'Image height', type: 'number', min: 16, max: 4000, default: 500, unit: 'px' },
  ],
  render(o) {
    const parts = readPattern(o)
    const width = Math.round(o.width)
    const height = Math.round(o.height)
    const tileOnly = tileSvg({ tile: parts.tile, bg: null })
    const css = cssRule('.pattern', [
      ['background-color', parts.bg || ''],
      ['background-image', `url("${svgDataUri(tileOnly)}")`],
      ['background-size', `${n(parts.tile.width)}px ${n(parts.tile.height)}px`],
    ])
    return {
      svg: patternImageSvg(parts, width, height),
      code: [
        { label: 'CSS (repeating background)', text: css, filename: 'pattern.css', type: 'text/css' },
        { label: 'SVG tile', text: tileSvg(parts), filename: 'pattern-tile.svg', type: 'image/svg+xml' },
      ],
    }
  },
  filename: 'pattern',
}
