// CSS button generator (VisualTool spec): solid, gradient or outline buttons
// with hover, pressed and keyboard-focus styles. The preview is built from the
// same declarations as the code; pick a state to preview hover or focus.
import { readColor, cssColor, shiftLightness, readableOn, toHex, hslToRgb } from './color.js'
import { px, cssRule, reactStyle, escapeXml, SYSTEM_FONTS, FONT_CHOICES } from './shared.js'

const SHADOWS = {
  none: () => '',
  soft: c => `0 1px 2px rgba(15, 23, 42, 0.12), 0 4px 12px ${cssColor(c, 0.3)}`,
  raised: () => '0 2px 0 rgba(15, 23, 42, 0.25), 0 6px 16px rgba(15, 23, 42, 0.2)',
  glow: c => `0 0 18px ${cssColor(c, 0.55)}`,
}

/** Declarations for the button and its :hover, :active and :focus-visible states. */
export function buttonDeclarations(o) {
  const main = readColor(o.color1, 'Main colour')
  const second = readColor(o.color2, 'Second colour')
  const text = readColor(o.textColor, 'Text colour')
  const fill = (a, b) => (o.fill === 'gradient' ? `linear-gradient(${Math.round(o.angle)}deg, ${cssColor(a)}, ${cssColor(b)})` : cssColor(a))
  const outline = o.fill === 'outline'
  const borderWidth = outline ? Math.max(1, o.borderWidth) : o.borderWidth
  const borderColor = outline ? cssColor(main) : cssColor(readColor(o.borderColor, 'Border colour'))
  const shadow = SHADOWS[o.shadow] ? SHADOWS[o.shadow](main) : ''

  const base = [
    ['display', 'inline-flex'],
    ['align-items', 'center'],
    ['justify-content', 'center'],
    ['gap', '0.5em'],
    ['padding', `${px(o.paddingY)} ${px(o.paddingX)}`],
    ['font-family', SYSTEM_FONTS[o.font] || SYSTEM_FONTS.sans],
    ['font-size', px(o.fontSize)],
    ['font-weight', String(o.weight)],
    ['line-height', '1.2'],
    ['letter-spacing', o.letterSpacing ? px(o.letterSpacing) : ''],
    ['text-transform', o.uppercase ? 'uppercase' : ''],
    ['color', outline ? cssColor(main) : cssColor(text)],
    ['background', outline ? 'transparent' : fill(main, second)],
    ['border', borderWidth > 0 ? `${px(borderWidth)} solid ${borderColor}` : '0'],
    ['border-radius', px(o.radius)],
    ['box-shadow', shadow],
    ['cursor', 'pointer'],
    ['text-decoration', 'none'],
    ['transition', 'background 0.15s ease, color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease'],
  ]

  let hover = []
  if (outline && o.hover !== 'none') {
    hover = [['background', cssColor(main)], ['color', cssColor(readableOn(main))]]
  } else if (o.hover === 'darken' || o.hover === 'lighten') {
    const delta = o.hover === 'darken' ? -0.08 : 0.08
    hover = [['background', fill(shiftLightness(main, delta), shiftLightness(second, delta))]]
  } else if (o.hover === 'lift') {
    hover = [['transform', 'translateY(-2px)'], ['box-shadow', `0 8px 20px ${cssColor(main, 0.35)}`]]
  } else if (o.hover === 'glow') {
    hover = [['box-shadow', `0 0 0 4px ${cssColor(main, 0.25)}, 0 8px 24px ${cssColor(main, 0.45)}`]]
  }
  const active = [['transform', 'translateY(1px)']]
  const focus = [['outline', `3px solid ${cssColor(main, 0.5)}`], ['outline-offset', '2px']]
  return { base, hover, active, focus }
}

export const cssButton = {
  options: [
    { key: 'label', label: 'Button text', type: 'text', default: 'Get started' },
    {
      key: 'fill', label: 'Style', type: 'select', default: 'solid',
      choices: [{ value: 'solid', label: 'Solid colour' }, { value: 'gradient', label: 'Gradient' }, { value: 'outline', label: 'Outline' }],
    },
    { key: 'color1', label: 'Main colour', type: 'color', default: '#4f46e5' },
    { key: 'color2', label: 'Second colour', type: 'color', default: '#db2777', show: o => o.fill === 'gradient' },
    { key: 'angle', label: 'Gradient angle', type: 'range', min: 0, max: 360, default: 135, unit: '°', show: o => o.fill === 'gradient' },
    { key: 'textColor', label: 'Text colour', type: 'color', default: '#ffffff', show: o => o.fill !== 'outline' },
    { key: 'fontSize', label: 'Text size', type: 'range', min: 10, max: 32, default: 16, unit: 'px' },
    {
      key: 'weight', label: 'Text weight', type: 'select', default: 600,
      choices: [{ value: 400, label: 'Regular (400)' }, { value: 500, label: 'Medium (500)' }, { value: 600, label: 'Semibold (600)' }, { value: 700, label: 'Bold (700)' }, { value: 800, label: 'Extra bold (800)' }],
    },
    { key: 'font', label: 'Font', type: 'select', default: 'sans', choices: FONT_CHOICES },
    { key: 'letterSpacing', label: 'Letter spacing', type: 'range', min: 0, max: 4, step: 0.5, default: 0, unit: 'px' },
    { key: 'uppercase', label: 'Capital letters', type: 'toggle', default: false },
    { key: 'paddingY', label: 'Padding (top and bottom)', type: 'range', min: 2, max: 32, default: 12, unit: 'px' },
    { key: 'paddingX', label: 'Padding (sides)', type: 'range', min: 4, max: 64, default: 24, unit: 'px' },
    { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 40, default: 10, unit: 'px' },
    { key: 'borderWidth', label: 'Border width', type: 'range', min: 0, max: 6, default: 0, unit: 'px' },
    { key: 'borderColor', label: 'Border colour', type: 'color', default: '#312e81', show: o => o.fill !== 'outline' && o.borderWidth > 0 },
    {
      key: 'shadow', label: 'Shadow', type: 'select', default: 'soft',
      choices: [{ value: 'none', label: 'None' }, { value: 'soft', label: 'Soft' }, { value: 'raised', label: 'Raised' }, { value: 'glow', label: 'Glow' }],
    },
    {
      key: 'hover', label: 'On hover', type: 'select', default: 'darken',
      choices: [{ value: 'darken', label: 'Darken' }, { value: 'lighten', label: 'Lighten' }, { value: 'lift', label: 'Lift up' }, { value: 'glow', label: 'Glow' }, { value: 'none', label: 'No change' }],
    },
    {
      key: 'state', label: 'Show in preview', type: 'select', default: 'normal',
      choices: [{ value: 'normal', label: 'Normal' }, { value: 'hover', label: 'Hover' }, { value: 'active', label: 'Pressed' }, { value: 'focus', label: 'Keyboard focus' }],
      help: 'The preview cannot react to your mouse, so pick a state to see it.',
    },
  ],
  render(o) {
    const { base, hover, active, focus } = buttonDeclarations(o)
    const shown = { hover, active: [...hover, ...active], focus }[o.state] || []
    const label = String(o.label || 'Button').slice(0, 80)
    const css = [
      cssRule('.button', base),
      hover.length ? cssRule('.button:hover', hover) : '',
      cssRule('.button:active', active),
      cssRule('.button:focus-visible', focus),
    ].filter(Boolean).join('\n\n')
    return {
      background: '#ffffff',
      previewText: label,
      previewStyle: { ...reactStyle([...base, ...shown]), maxWidth: '100%' },
      code: [
        { label: 'HTML', text: `<button class="button" type="button">${escapeXml(label)}</button>` },
        { label: 'CSS', text: css, filename: 'button.css', type: 'text/css' },
      ],
    }
  },
  // Decoration only.
  randomize(o) {
    const hue = Math.random() * 360
    const radii = [0, 4, 8, 12, 40]
    return {
      ...o,
      color1: toHex(hslToRgb(hue, 0.75, 0.48)),
      color2: toHex(hslToRgb(hue + 40 + Math.random() * 80, 0.75, 0.52)),
      radius: radii[Math.floor(Math.random() * radii.length)],
    }
  },
  filename: 'button',
}
