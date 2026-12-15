// Border radius generator (VisualTool spec).
// Maintainer exemplar for the visual shell: options drive a live preview through
// previewStyle, the CSS is offered as a code block, and randomize() shuffles values.

const CORNERS = [
  { key: 'tl', label: 'Top left' },
  { key: 'tr', label: 'Top right' },
  { key: 'br', label: 'Bottom right' },
  { key: 'bl', label: 'Bottom left' },
]

/**
 * Shortest border-radius value for four corners (top-left, top-right,
 * bottom-right, bottom-left), following the CSS shorthand rules.
 */
export function radiusShorthand([tl, tr, br, bl], unit = 'px') {
  const v = n => (n === 0 ? '0' : `${n}${unit}`)
  if (tl === tr && tr === br && br === bl) return v(tl)
  if (tl === br && tr === bl) return `${v(tl)} ${v(tr)}`
  if (tr === bl) return `${v(tl)} ${v(tr)} ${v(br)}`
  return `${v(tl)} ${v(tr)} ${v(br)} ${v(bl)}`
}

/** The four corner values for a set of options. */
export function cornersFor(o) {
  const clamp = n => Math.max(0, Math.min(o.unit === '%' ? 50 : 500, Math.round(Number(n) || 0)))
  return o.same ? [o.all, o.all, o.all, o.all].map(clamp) : CORNERS.map(c => clamp(o[c.key]))
}

/** The sliders show their value in the chosen unit: "24px" or "24%". */
export const radiusUnit = o => (o?.unit === '%' ? '%' : 'px')
/** Sliders stop where cornersFor stops for percentages, so the label matches the CSS. */
export const radiusMax = o => (o?.unit === '%' ? 50 : 150)

export const borderRadius = {
  options: [
    { key: 'same', label: 'Same radius on every corner', type: 'toggle', default: true, wide: true },
    { key: 'all', label: 'Radius', type: 'range', min: 0, max: radiusMax, default: 24, unit: radiusUnit, show: o => o.same },
    ...CORNERS.map(c => ({ key: c.key, label: c.label, type: 'range', min: 0, max: radiusMax, default: 24, unit: radiusUnit, show: o => !o.same })),
    { key: 'unit', label: 'Unit', type: 'select', default: 'px', choices: [{ value: 'px', label: 'Pixels (px)' }, { value: '%', label: 'Percent (%) — up to 50' }] },
    { key: 'fill', label: 'Preview colour', type: 'color', default: '#d35400' },
  ],
  render(o) {
    const corners = cornersFor(o)
    const value = radiusShorthand(corners, o.unit)
    return {
      previewStyle: { width: 240, maxWidth: '100%', height: 160, background: o.fill, borderRadius: value },
      code: [{ label: 'CSS', text: `border-radius: ${value};`, filename: 'border-radius.css', type: 'text/css' }],
    }
  },
  // Decoration only, so Math.random is fine here.
  randomize(o) {
    const pick = () => Math.round(Math.random() * (o.unit === '%' ? 50 : 120))
    return { ...o, same: false, tl: pick(), tr: pick(), br: pick(), bl: pick() }
  },
}
