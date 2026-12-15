// UI style generators (VisualTool specs): glassmorphism, neumorphism and
// neo-brutalism. Each builds one list of CSS declarations that is used both
// for the preview and for the copied code, so the two always match.
import { readColor, cssColor, scaleChannels } from './color.js'
import { px, cssRule, reactStyle, SYSTEM_FONTS } from './shared.js'

// ── Glassmorphism ───────────────────────────────────────────────────────────

/** Colourful scenes to see the frosted glass against (preview only). */
export const GLASS_BACKDROPS = {
  aurora: 'radial-gradient(circle at 22% 28%, #f472b6 0 17%, transparent 17.5%), radial-gradient(circle at 76% 72%, #38bdf8 0 21%, transparent 21.5%), radial-gradient(circle at 62% 18%, #facc15 0 9%, transparent 9.5%), linear-gradient(135deg, #6d28d9, #db2777)',
  ocean: 'radial-gradient(circle at 18% 70%, #22d3ee 0 18%, transparent 18.5%), radial-gradient(circle at 80% 25%, #a3e635 0 14%, transparent 14.5%), linear-gradient(160deg, #1e3a8a, #0f766e)',
  sunset: 'radial-gradient(circle at 70% 30%, #fde047 0 16%, transparent 16.5%), radial-gradient(circle at 25% 75%, #fb7185 0 20%, transparent 20.5%), linear-gradient(180deg, #f97316, #7c2d12)',
  night: 'radial-gradient(circle at 30% 30%, #818cf8 0 15%, transparent 15.5%), radial-gradient(circle at 72% 68%, #f0abfc 0 18%, transparent 18.5%), linear-gradient(135deg, #020617, #1e1b4b)',
}

/** CSS declarations for a glass panel. */
export function glassDeclarations(o) {
  const tint = readColor(o.tint, 'Glass colour')
  const filters = []
  if (o.blur > 0) filters.push(`blur(${px(o.blur)})`)
  if (o.saturation !== 100) filters.push(`saturate(${Math.round(o.saturation)}%)`)
  const filter = filters.join(' ')
  return [
    ['background', cssColor(tint, o.transparency / 100)],
    ['-webkit-backdrop-filter', filter],
    ['backdrop-filter', filter],
    ['border', o.border ? `1px solid ${cssColor(tint, o.borderOpacity / 100)}` : ''],
    ['border-radius', px(o.radius)],
    ['box-shadow', o.shadow ? '0 8px 32px rgba(15, 23, 42, 0.18)' : ''],
  ]
}

export const glassmorphism = {
  options: [
    { key: 'tint', label: 'Glass colour', type: 'color', default: '#ffffff' },
    { key: 'transparency', label: 'Glass opacity', type: 'range', min: 0, max: 100, default: 20, unit: '%' },
    { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 40, default: 14, unit: 'px' },
    { key: 'saturation', label: 'Colour boost', type: 'range', min: 100, max: 250, default: 180, unit: '%', help: 'Makes the colours behind the glass more vivid.' },
    { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 48, default: 20, unit: 'px' },
    { key: 'border', label: 'Light border', type: 'toggle', default: true },
    { key: 'borderOpacity', label: 'Border opacity', type: 'range', min: 0, max: 100, default: 35, unit: '%', show: o => o.border },
    { key: 'shadow', label: 'Soft shadow', type: 'toggle', default: true },
    { key: 'textColor', label: 'Text colour (preview)', type: 'color', default: '#ffffff' },
    {
      key: 'backdrop', label: 'Preview background', type: 'select', default: 'aurora',
      choices: [{ value: 'aurora', label: 'Aurora' }, { value: 'ocean', label: 'Ocean' }, { value: 'sunset', label: 'Sunset' }, { value: 'night', label: 'Night' }],
    },
  ],
  render(o) {
    const declarations = glassDeclarations(o)
    return {
      background: GLASS_BACKDROPS[o.backdrop] || GLASS_BACKDROPS.aurora,
      previewText: 'Frosted glass',
      previewStyle: {
        ...reactStyle(declarations),
        width: 320, maxWidth: '100%', height: 190, display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: cssColor(readColor(o.textColor, 'Text colour')), fontFamily: SYSTEM_FONTS.sans, fontSize: 22, fontWeight: 600,
      },
      code: [{ label: 'CSS', text: cssRule('.glass', declarations), filename: 'glassmorphism.css', type: 'text/css' }],
    }
  },
  filename: 'glassmorphism',
}

// ── Neumorphism ─────────────────────────────────────────────────────────────

// Where the light comes from: the dark shadow falls the other way.
const LIGHT = {
  'top-left': { dx: 1, dy: 1, angle: 135 },
  'top-right': { dx: -1, dy: 1, angle: 225 },
  'bottom-right': { dx: -1, dy: -1, angle: 315 },
  'bottom-left': { dx: 1, dy: -1, angle: 45 },
}

/** CSS declarations for a soft-UI ("neumorphic") surface. */
export function neumorphismDeclarations(o) {
  const base = readColor(o.color, 'Colour')
  const amount = o.intensity / 100
  const dark = cssColor(scaleChannels(base, -amount))
  const light = cssColor(scaleChannels(base, amount))
  const { dx, dy, angle } = LIGHT[o.light] || LIGHT['top-left']
  const d = o.distance
  const inset = o.shape === 'pressed' ? 'inset ' : ''
  const shadows = [
    `${inset}${px(dx * d)} ${px(dy * d)} ${px(o.blur)} ${dark}`,
    `${inset}${px(-dx * d)} ${px(-dy * d)} ${px(o.blur)} ${light}`,
  ]
  const lighter = cssColor(scaleChannels(base, amount / 2))
  const darker = cssColor(scaleChannels(base, -amount / 2))
  let background = cssColor(base)
  if (o.shape === 'convex') background = `linear-gradient(${angle}deg, ${lighter}, ${darker})`
  if (o.shape === 'concave') background = `linear-gradient(${angle}deg, ${darker}, ${lighter})`
  return [
    ['border-radius', px(o.radius)],
    ['background', background],
    ['box-shadow', shadows],
  ]
}

export const neumorphism = {
  options: [
    { key: 'color', label: 'Colour', type: 'color', default: '#e0e5ec', help: 'Use the same colour for the page behind it.' },
    {
      key: 'shape', label: 'Shape', type: 'select', default: 'flat',
      choices: [{ value: 'flat', label: 'Flat' }, { value: 'concave', label: 'Concave' }, { value: 'convex', label: 'Convex' }, { value: 'pressed', label: 'Pressed (inset)' }],
    },
    {
      key: 'light', label: 'Light from', type: 'select', default: 'top-left',
      choices: [{ value: 'top-left', label: 'Top left' }, { value: 'top-right', label: 'Top right' }, { value: 'bottom-right', label: 'Bottom right' }, { value: 'bottom-left', label: 'Bottom left' }],
    },
    { key: 'size', label: 'Preview size', type: 'range', min: 60, max: 300, default: 200, unit: 'px' },
    { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 150, default: 40, unit: 'px' },
    { key: 'distance', label: 'Distance', type: 'range', min: 1, max: 50, default: 20, unit: 'px' },
    { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 100, default: 40, unit: 'px' },
    { key: 'intensity', label: 'Intensity', type: 'range', min: 1, max: 50, default: 15, unit: '%' },
  ],
  render(o) {
    const declarations = neumorphismDeclarations(o)
    return {
      background: cssColor(readColor(o.color, 'Colour')),
      // aspect-ratio keeps the preview square when a narrow screen shrinks its width.
      previewStyle: { ...reactStyle(declarations), width: o.size, maxWidth: '100%', aspectRatio: '1 / 1' },
      code: [{ label: 'CSS', text: cssRule('.neumorphic', declarations), filename: 'neumorphism.css', type: 'text/css' }],
    }
  },
  filename: 'neumorphism',
}

// ── Neo-brutalism ───────────────────────────────────────────────────────────

/** Declarations for the element, its hover state and its pressed state. */
export function brutalDeclarations(o) {
  const shadowColor = cssColor(readColor(o.shadowColor, 'Shadow colour'))
  const border = o.borderWidth > 0 ? `${px(o.borderWidth)} solid ${cssColor(readColor(o.borderColor, 'Border colour'))}` : 'none'
  const shadow = (x, y) => (x === 0 && y === 0 ? 'none' : `${px(x)} ${px(y)} 0 ${shadowColor}`)
  const half = v => Math.round(v / 2)
  const base = [
    ['background', cssColor(readColor(o.fill, 'Fill colour'))],
    ['color', cssColor(readColor(o.textColor, 'Text colour'))],
    ['border', border],
    ['border-radius', px(o.radius)],
    ['box-shadow', shadow(o.shadowX, o.shadowY)],
    ['font-weight', String(o.weight)],
    ['padding', o.element === 'card' ? '24px' : '12px 24px'],
    ['transition', o.hover ? 'transform 0.1s ease, box-shadow 0.1s ease' : ''],
  ]
  const hover = [['transform', `translate(${px(o.shadowX - half(o.shadowX))}, ${px(o.shadowY - half(o.shadowY))})`], ['box-shadow', shadow(half(o.shadowX), half(o.shadowY))]]
  const active = [['transform', `translate(${px(o.shadowX)}, ${px(o.shadowY)})`], ['box-shadow', 'none']]
  return { base, hover, active }
}

export const neoBrutalism = {
  options: [
    { key: 'element', label: 'Element', type: 'select', default: 'button', choices: [{ value: 'button', label: 'Button' }, { value: 'card', label: 'Card' }] },
    { key: 'text', label: 'Text', type: 'text', default: 'Click me' },
    { key: 'fill', label: 'Fill colour', type: 'color', default: '#ffd23f' },
    { key: 'textColor', label: 'Text colour', type: 'color', default: '#111111' },
    { key: 'borderWidth', label: 'Border width', type: 'range', min: 0, max: 10, default: 3, unit: 'px' },
    { key: 'borderColor', label: 'Border colour', type: 'color', default: '#111111' },
    { key: 'shadowX', label: 'Shadow offset (horizontal)', type: 'range', min: -20, max: 20, default: 6, unit: 'px' },
    { key: 'shadowY', label: 'Shadow offset (vertical)', type: 'range', min: -20, max: 20, default: 6, unit: 'px' },
    { key: 'shadowColor', label: 'Shadow colour', type: 'color', default: '#111111' },
    { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 32, default: 6, unit: 'px' },
    {
      key: 'weight', label: 'Text weight', type: 'select', default: 800,
      choices: [{ value: 600, label: 'Semibold (600)' }, { value: 700, label: 'Bold (700)' }, { value: 800, label: 'Extra bold (800)' }, { value: 900, label: 'Black (900)' }],
    },
    { key: 'page', label: 'Page colour', type: 'color', default: '#fff7e6' },
    { key: 'hover', label: 'Press in on hover and click', type: 'toggle', default: true },
    {
      key: 'state', label: 'Show in preview', type: 'select', default: 'normal', show: o => o.hover,
      choices: [{ value: 'normal', label: 'Normal' }, { value: 'hover', label: 'Hover' }, { value: 'active', label: 'Pressed' }],
      help: 'The preview cannot react to your mouse, so pick a state to see it.',
    },
  ],
  render(o) {
    const { base, hover, active } = brutalDeclarations(o)
    const state = o.hover && o.state === 'hover' ? hover : o.hover && o.state === 'active' ? active : []
    const rules = [cssRule('.neo', base)]
    if (o.hover) rules.push(cssRule('.neo:hover', hover), cssRule('.neo:active', active))
    const card = o.element === 'card'
    return {
      background: cssColor(readColor(o.page, 'Page colour')),
      previewText: String(o.text || (card ? 'Card' : 'Button')).slice(0, 200),
      previewStyle: {
        ...reactStyle([...base, ...state]),
        fontFamily: SYSTEM_FONTS.sans,
        fontSize: card ? 18 : 17,
        lineHeight: 1.4,
        ...(card ? { width: 300, maxWidth: '100%', minHeight: 120 } : { display: 'inline-block', maxWidth: '100%' }),
      },
      code: [{ label: 'CSS', text: rules.join('\n\n'), filename: 'neo-brutalism.css', type: 'text/css' }],
    }
  },
  filename: 'neo-brutalism',
}
