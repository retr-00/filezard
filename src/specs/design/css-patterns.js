// CSS pattern generator (VisualTool spec): background patterns made only of CSS
// gradients (no image files): dots, stripes, checks, diamonds, grids,
// cross-hatching, triangles and zigzags.
import { readColor, cssColor } from './color.js'
import { fmt, cssRule, reactStyle } from './shared.js'

export const CSS_PATTERNS = [
  { value: 'dots', label: 'Dots' },
  { value: 'polka', label: 'Polka dots (offset rows)' },
  { value: 'stripes', label: 'Stripes (any angle)' },
  { value: 'checks', label: 'Checkerboard' },
  { value: 'diamonds', label: 'Diamonds' },
  { value: 'grid', label: 'Grid lines' },
  { value: 'crosshatch', label: 'Cross-hatching' },
  { value: 'triangles', label: 'Triangles' },
  { value: 'zigzag', label: 'Zigzag' },
]

const px = v => `${fmt(v, 2)}px`

/** The background declarations for a pattern: [property, value] pairs. */
export function cssPatternDeclarations(o) {
  const fg = cssColor(readColor(o.color, 'Pattern colour'))
  const bg = cssColor(readColor(o.background, 'Background'))
  const S = Number(o.size)
  const T = Number(o.thickness)
  const size = `${px(S)} ${px(S)}`
  const dot = r => `radial-gradient(circle, ${fg} ${px(r)}, transparent ${px(r + 1)})`
  let layers
  let sizes = null
  let positions = null
  switch (o.pattern) {
    case 'dots':
      layers = [dot(Math.min(T, S / 2 - 1))]
      sizes = [size]
      break
    case 'polka':
      layers = [dot(Math.min(T, S / 4)), dot(Math.min(T, S / 4))]
      sizes = [size, size]
      positions = ['0 0', `${px(S / 2)} ${px(S / 2)}`]
      break
    case 'stripes':
      layers = [`repeating-linear-gradient(${Math.round(o.angle)}deg, ${fg} 0 ${px(Math.min(T, S))}, transparent ${px(Math.min(T, S))} ${px(S)})`]
      break
    case 'checks':
      layers = [`repeating-conic-gradient(${fg} 0 25%, transparent 0 50%)`]
      sizes = [size]
      break
    case 'diamonds':
      layers = [`repeating-conic-gradient(from 45deg, ${fg} 0 25%, transparent 0 50%)`]
      sizes = [size]
      break
    case 'grid':
      layers = [`linear-gradient(${fg} ${px(T)}, transparent ${px(T)})`, `linear-gradient(90deg, ${fg} ${px(T)}, transparent ${px(T)})`]
      sizes = [size, size]
      break
    case 'crosshatch':
      layers = [45, -45].map(a => `repeating-linear-gradient(${a}deg, ${fg} 0 ${px(Math.min(T, S))}, transparent ${px(Math.min(T, S))} ${px(S)})`)
      break
    case 'triangles':
      layers = [`linear-gradient(45deg, ${fg} 50%, transparent 50%)`]
      sizes = [size]
      break
    case 'zigzag':
      // Two triangle rows: the bottom corners of each tile and the top corners of
      // the tile shifted by half a tile join into a zigzag band.
      layers = [135, 225, 315, 45].map(a => `linear-gradient(${a}deg, ${fg} 25%, transparent 25%)`)
      sizes = [size, size, size, size]
      positions = [`${px(-S / 2)} 0`, `${px(-S / 2)} 0`, '0 0', '0 0']
      break
    default:
      throw new Error(`Unknown pattern "${o.pattern}"`)
  }
  return [
    ['background-color', bg],
    ['background-image', layers],
    ['background-size', sizes ? sizes.join(', ') : ''],
    ['background-position', positions ? positions.join(', ') : ''],
  ]
}

const usesThickness = o => !['checks', 'diamonds', 'triangles', 'zigzag'].includes(o.pattern)

export const cssPattern = {
  options: [
    { key: 'pattern', label: 'Pattern', type: 'select', default: 'polka', choices: CSS_PATTERNS },
    { key: 'color', label: 'Pattern colour', type: 'color', default: '#f97316' },
    { key: 'background', label: 'Background', type: 'color', default: '#fff7ed' },
    { key: 'size', label: 'Size', type: 'range', min: 4, max: 200, default: 32, unit: 'px' },
    { key: 'thickness', label: 'Dot size or line width', type: 'range', min: 1, max: 50, default: 5, unit: 'px', show: usesThickness },
    { key: 'angle', label: 'Angle', type: 'range', min: 0, max: 180, default: 45, unit: '°', show: o => o.pattern === 'stripes' },
  ],
  render(o) {
    const declarations = cssPatternDeclarations(o)
    return {
      previewStyle: { ...reactStyle(declarations), width: '100%', height: 260, borderRadius: 12 },
      code: [{ label: 'CSS', text: cssRule('.pattern', declarations), filename: 'pattern.css', type: 'text/css' }],
    }
  },
  filename: 'css-pattern',
}
