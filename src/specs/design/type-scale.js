// Type scale generator (logic for TypeScaleTool): font sizes that grow by a
// fixed ratio from a base size, as CSS custom properties in rem or px, with an
// optional fluid version that grows with the screen width (CSS clamp()).
import { fmt, FONT_CHOICES } from './shared.js'

export const SCALE_RATIOS = [
  { value: 1.067, label: 'Minor second (1.067)' },
  { value: 1.125, label: 'Major second (1.125)' },
  { value: 1.2, label: 'Minor third (1.2)' },
  { value: 1.25, label: 'Major third (1.25)' },
  { value: 1.333, label: 'Perfect fourth (1.333)' },
  { value: 1.414, label: 'Augmented fourth (1.414)' },
  { value: 1.5, label: 'Perfect fifth (1.5)' },
  { value: 1.618, label: 'Golden ratio (1.618)' },
  { value: 2, label: 'Octave (2)' },
  { value: 'custom', label: 'Custom ratio' },
]

/** Token name for a step: 0 → base, 1 → lg, 2 → xl, 3 → 2xl…, −1 → sm, −2 → xs, −3 → 2xs… */
export function stepName(step) {
  if (step === 0) return 'base'
  if (step === 1) return 'lg'
  if (step === -1) return 'sm'
  if (step === 2) return 'xl'
  if (step === -2) return 'xs'
  return step > 0 ? `${step - 1}xl` : `${-step - 1}xs`
}

const ratioOf = (choice, custom) => (choice === 'custom' ? Number(custom) : Number(choice))

/**
 * The scale, largest first: [{ step, name, px, minPx? }]. minPx is the size on
 * small screens when the scale is fluid.
 */
export function typeScale(o) {
  const ratio = ratioOf(o.ratio, o.customRatio)
  if (!(ratio > 1)) throw new Error('The ratio must be more than 1.')
  const minRatio = ratioOf(o.minRatio, o.minCustomRatio)
  if (o.fluid && !(minRatio > 1)) throw new Error('The small-screen ratio must be more than 1.')
  // fluidClamp divides by the difference: equal widths would give clamp(…, 0rem, …).
  if (o.fluid && !(o.maxViewport > o.minViewport)) throw new Error('The large screen width must be more than the small screen width.')
  const steps = []
  for (let step = Math.round(o.stepsUp); step >= -Math.round(o.stepsDown); step--) {
    const entry = { step, name: stepName(step), px: o.base * ratio ** step }
    if (o.fluid) entry.minPx = o.minBase * minRatio ** step
    steps.push(entry)
  }
  return steps
}

/** clamp() that grows linearly from minPx at minWidth to maxPx at maxWidth (in rem and vw). */
export function fluidClamp(minPx, maxPx, minWidth, maxWidth, root = 16) {
  const slope = (maxPx - minPx) / (maxWidth - minWidth)
  const intercept = minPx - slope * minWidth
  const low = Math.min(minPx, maxPx) / root
  const high = Math.max(minPx, maxPx) / root
  const rem = fmt(intercept / root, 4)
  const vw = fmt(Math.abs(slope) * 100, 4)
  const preferred = vw === '0' ? `${rem}rem` : `${rem}rem ${slope < 0 ? '-' : '+'} ${vw}vw`
  return `clamp(${fmt(low, 4)}rem, ${preferred}, ${fmt(high, 4)}rem)`
}

const cleanPrefix = text => String(text || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'font-size'

/** CSS custom properties and a headings example for a set of options. */
export function typeScaleCss(o) {
  const steps = typeScale(o)
  const prefix = cleanPrefix(o.prefix)
  const root = Number(o.rootSize) || 16
  const value = s => {
    if (o.fluid) return fluidClamp(s.minPx, s.px, o.minViewport, o.maxViewport, root)
    return o.unit === 'px' ? `${fmt(s.px, 2)}px` : `${fmt(s.px / root, 4)}rem`
  }
  const comment = s => (o.fluid ? `/* ${fmt(s.minPx, 2)}px → ${fmt(s.px, 2)}px */` : o.unit === 'px' ? '' : `/* ${fmt(s.px, 2)}px */`)
  const variables = `:root {\n${steps.map(s => `  --${prefix}-${s.name}: ${value(s)};${comment(s) ? ` ${comment(s)}` : ''}`).join('\n')}\n}`
  const up = Math.round(o.stepsUp)
  const headings = [1, 2, 3, 4, 5, 6].map(level => `h${level} { font-size: var(--${prefix}-${stepName(Math.max(0, up - (level - 1)))}); }`)
  const extra = [`body { font-size: var(--${prefix}-base); }`]
  if (Math.round(o.stepsDown) >= 1) extra.push(`small { font-size: var(--${prefix}-sm); }`)
  return { steps, variables, headings: [...headings, ...extra].join('\n') }
}

export const typeScaleOptions = [
  { key: 'base', label: 'Base size', type: 'number', min: 8, max: 64, default: 16, unit: 'px' },
  { key: 'ratio', label: 'Scale ratio', type: 'select', default: 1.25, choices: SCALE_RATIOS },
  { key: 'customRatio', label: 'Custom ratio', type: 'number', min: 1.01, max: 4, step: 0.001, default: 1.3, show: o => o.ratio === 'custom' },
  { key: 'stepsUp', label: 'Steps above the base', type: 'range', min: 1, max: 8, default: 5 },
  { key: 'stepsDown', label: 'Steps below the base', type: 'range', min: 0, max: 4, default: 2 },
  { key: 'unit', label: 'CSS unit', type: 'select', default: 'rem', choices: [{ value: 'rem', label: 'rem (follows the reader’s settings)' }, { value: 'px', label: 'px' }], show: o => !o.fluid },
  { key: 'rootSize', label: 'Root font size (for rem)', type: 'number', min: 8, max: 32, default: 16, unit: 'px', show: o => o.fluid || o.unit !== 'px' },
  { key: 'fluid', label: 'Fluid sizes that grow with the screen (clamp)', type: 'toggle', default: false, wide: true },
  { key: 'minBase', label: 'Base size on small screens', type: 'number', min: 8, max: 64, default: 15, unit: 'px', show: o => o.fluid },
  { key: 'minRatio', label: 'Ratio on small screens', type: 'select', default: 1.2, choices: SCALE_RATIOS, show: o => o.fluid },
  { key: 'minCustomRatio', label: 'Custom small-screen ratio', type: 'number', min: 1.01, max: 4, step: 0.001, default: 1.15, show: o => o.fluid && o.minRatio === 'custom' },
  { key: 'minViewport', label: 'Small screen width', type: 'number', min: 200, max: 1200, default: 360, unit: 'px', show: o => o.fluid },
  { key: 'maxViewport', label: 'Large screen width', type: 'number', min: 600, max: 3000, default: 1280, unit: 'px', show: o => o.fluid },
  { key: 'prefix', label: 'Variable name', type: 'text', default: 'font-size', placeholder: 'font-size' },
  { key: 'font', label: 'Preview font', type: 'select', default: 'sans', choices: FONT_CHOICES },
  { key: 'sample', label: 'Preview text', type: 'text', default: 'Make every word count', wide: true },
]
