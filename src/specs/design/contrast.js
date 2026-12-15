// Colour contrast checker (CalcTool spec): the WCAG 2 contrast ratio between a
// text colour and a background, the levels it passes, and the closest colours
// that would pass. Semi-transparent colours are blended first (text over the
// background, the background over white), as a browser would show them.
import { readColor, contrastRatio, formatRatio, compositeOver, toHex, toGamut, rgbToOklch, oklchToRgb, parseColor } from './color.js'

export const WCAG_LEVELS = [
  { key: 'aaNormal', label: 'Normal text, level AA', min: 4.5 },
  { key: 'aaaNormal', label: 'Normal text, level AAA', min: 7 },
  { key: 'aaLarge', label: 'Large text, level AA', min: 3 },
  { key: 'aaaLarge', label: 'Large text, level AAA', min: 4.5 },
  { key: 'ui', label: 'Icons, borders and form controls (AA)', min: 3 },
]

const WHITE = { r: 1, g: 1, b: 1, alpha: 1 }
const COARSE_STEPS = 250
const FINE_STEP = 0.0001

/**
 * The colour closest to `color` (same OKLCH hue and chroma, lightness changed
 * as little as possible) whose contrast with `against` reaches `target`, as
 * { hex, ratio }, or null when no lightness gets there. The rounded hex value
 * itself is measured, so the suggestion really passes. Lightness is searched
 * in coarse steps, then finely next to the best coarse answer.
 */
export function fixContrast(color, against, target) {
  const { l, c, h } = rgbToOklch(toGamut(color))
  let best = null
  const consider = L => {
    const hex = toHex(oklchToRgb(L, c, h), { alpha: false })
    const ratio = contrastRatio(parseColor(hex), against)
    if (ratio >= target && (!best || Math.abs(L - l) < Math.abs(best.L - l))) best = { L, hex, ratio }
  }
  for (let i = 0; i <= COARSE_STEPS; i++) consider(i / COARSE_STEPS)
  if (best) {
    const start = best.L
    const reach = 1 / COARSE_STEPS
    for (let d = -reach; d <= reach; d += FINE_STEP) consider(Math.min(1, Math.max(0, start + d)))
  }
  return best && { hex: best.hex, ratio: best.ratio }
}

/** Opaque versions of the two colours as the browser paints them (blended, 8 bits per channel). */
export function paintedColors(text, background) {
  const opaque = c => parseColor(toHex({ ...c, alpha: 1 }))
  const bg = opaque((background.alpha ?? 1) < 1 ? compositeOver(background, WHITE) : background)
  const fg = opaque((text.alpha ?? 1) < 1 ? compositeOver(text, bg) : text)
  return { fg, bg }
}

export const contrastChecker = {
  inputs: [
    { key: 'text', label: 'Text colour', type: 'color', default: '#6b7280' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff' },
  ],
  compute(v) {
    let text
    let background
    try {
      text = readColor(v.text, 'Text colour')
      background = readColor(v.background, 'Background colour')
    } catch (e) {
      return { error: e.message }
    }
    const { fg, bg } = paintedColors(text, background)
    const ratio = contrastRatio(fg, bg)
    const passes = WCAG_LEVELS.map(level => ({ ...level, pass: ratio >= level.min }))
    const summary = ratio >= 7 ? 'Passes every WCAG level'
      : ratio >= 4.5 ? 'Passes AA for all text'
        : ratio >= 3 ? 'Passes AA only for large text and UI parts'
          : 'Fails every WCAG level'

    const rows = []
    for (const [goal, target] of [['AA, normal text (4.5:1)', 4.5], ['AAA, normal text (7:1)', 7]]) {
      if (ratio >= target) continue
      const newText = fixContrast(fg, bg, target)
      const newBackground = fixContrast(bg, fg, target)
      rows.push([
        goal,
        newText ? `${newText.hex} (${formatRatio(newText.ratio)})` : 'Not possible with this hue',
        newBackground ? `${newBackground.hex} (${formatRatio(newBackground.ratio)})` : 'Not possible with this hue',
      ])
    }

    const blended = (text.alpha ?? 1) < 1 || (background.alpha ?? 1) < 1
    const notes = []
    if (blended) notes.push(`Transparent colours were blended first: the text shows as ${toHex(fg)} on ${toHex(bg)}.`)
    notes.push('Large text means at least 24px (18pt), or 18.66px (14pt) when bold.')
    return {
      results: [
        { label: 'Contrast ratio', value: formatRatio(ratio), primary: true, hint: summary },
        ...passes.map(p => ({ label: `${p.label} (${p.min}:1)`, value: p.pass ? 'Pass' : 'Fail' })),
      ],
      table: rows.length ? { columns: ['To reach', 'Change the text to', 'Or the background to'], rows } : undefined,
      note: notes.join(' '),
    }
  },
  notes: 'Contrast ratio = (L1 + 0.05) ÷ (L2 + 0.05), where L1 and L2 are the relative luminance of the lighter and darker colour (WCAG 2.2). Ratios are rounded down, so 4.499 shows as 4.49:1 and fails 4.5:1. Suggestions keep the hue and change only lightness.',
}
