// CSS blob generator (VisualTool spec): an organic shape made with the
// eight-value border-radius syntax, with an optional morphing animation.
// Four handles sit on the edges of the box; each edge's two radii add up to
// 100%, so the curve always touches the edge at the handle.
import { readColor, cssColor, toHex, hslToRgb } from './color.js'
import { cssRule, reactStyle } from './shared.js'

const pct = n => `${Math.round(Math.max(0, Math.min(100, Number(n) || 0)))}%`

/** border-radius for handle positions on the top, right, bottom and left edges (0–100). */
export function blobRadius({ top, right, bottom, left }) {
  const t = Math.round(top), r = Math.round(right), b = Math.round(bottom), l = Math.round(left)
  return `${pct(t)} ${pct(100 - t)} ${pct(100 - b)} ${pct(b)} / ${pct(l)} ${pct(r)} ${pct(100 - r)} ${pct(100 - l)}`
}

/** A second shape for the animation: the handles moved round one edge. */
export function morphTarget({ top, right, bottom, left }) {
  return { top: 100 - left, right: top, bottom: 100 - right, left: bottom }
}

export const cssBlob = {
  options: [
    { key: 'top', label: 'Top handle', type: 'range', min: 0, max: 100, default: 38, unit: '%' },
    { key: 'right', label: 'Right handle', type: 'range', min: 0, max: 100, default: 32, unit: '%' },
    { key: 'bottom', label: 'Bottom handle', type: 'range', min: 0, max: 100, default: 64, unit: '%' },
    { key: 'left', label: 'Left handle', type: 'range', min: 0, max: 100, default: 57, unit: '%' },
    { key: 'width', label: 'Width', type: 'range', min: 80, max: 400, default: 300, unit: 'px' },
    { key: 'height', label: 'Height', type: 'range', min: 80, max: 400, default: 300, unit: 'px' },
    { key: 'fill', label: 'Fill', type: 'select', default: 'gradient', choices: [{ value: 'solid', label: 'Solid colour' }, { value: 'gradient', label: 'Gradient' }] },
    { key: 'color1', label: 'Colour', type: 'color', default: '#8b5cf6' },
    { key: 'color2', label: 'Second colour', type: 'color', default: '#ec4899', show: o => o.fill === 'gradient' },
    { key: 'angle', label: 'Gradient angle', type: 'range', min: 0, max: 360, default: 135, unit: '°', show: o => o.fill === 'gradient' },
    { key: 'animate', label: 'Add a morphing animation to the CSS', type: 'toggle', default: false, wide: true, help: 'The animation runs where you use the CSS; this preview stays still.' },
    { key: 'duration', label: 'Animation length', type: 'range', min: 2, max: 20, default: 8, unit: ' s', show: o => o.animate },
  ],
  render(o) {
    const radius = blobRadius(o)
    const c1 = cssColor(readColor(o.color1, 'Colour'))
    const background = o.fill === 'gradient' ? `linear-gradient(${Math.round(o.angle)}deg, ${c1}, ${cssColor(readColor(o.color2, 'Second colour'))})` : c1
    const declarations = [
      ['width', `${Math.round(o.width)}px`],
      ['height', `${Math.round(o.height)}px`],
      ['border-radius', radius],
      ['background', background],
      ['animation', o.animate ? `blob-morph ${Math.round(o.duration)}s ease-in-out infinite` : ''],
    ]
    let css = cssRule('.blob', declarations)
    if (o.animate) {
      const other = blobRadius(morphTarget(o))
      css += `\n\n@keyframes blob-morph {\n  0%, 100% { border-radius: ${radius}; }\n  50% { border-radius: ${other}; }\n}`
    }
    return {
      // The preview keeps the blob's proportions when a narrow screen shrinks its width.
      previewStyle: {
        ...reactStyle(declarations.filter(([p]) => p !== 'animation')),
        maxWidth: '100%', height: 'auto', aspectRatio: `${Math.round(o.width)} / ${Math.round(o.height)}`,
      },
      code: [{ label: 'CSS', text: css, filename: 'blob.css', type: 'text/css' }],
    }
  },
  // Decoration only.
  randomize(o) {
    const r = () => 15 + Math.round(Math.random() * 70)
    const hue = Math.random() * 360
    return {
      ...o, top: r(), right: r(), bottom: r(), left: r(),
      color1: toHex(hslToRgb(hue, 0.75, 0.6)), color2: toHex(hslToRgb(hue + 60, 0.8, 0.6)),
    }
  },
  filename: 'blob',
}
