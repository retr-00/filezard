// 8px grid calculator and spacing scale generator (TextTool generator specs).
// "snap" fits a value to multiples of the grid unit; "scale" builds a spacing
// scale from the unit and writes it as CSS, SCSS, JSON tokens, JS or a list.
// The Spacing Scale Generator page is a preset with the mode fixed to "scale".
import { preset } from '../util.js'
import { cssNumber } from './dev-misc-css-units.js'

export const PROGRESSIONS = {
  design: [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128, 160, 192, 256, 320, 384, 448, 512, 640, 768],
  linear: Array.from({ length: 30 }, (_, i) => i + 1),
  double: Array.from({ length: 30 }, (_, i) => 2 ** (i - 1)),
  fibonacci: (() => {
    const out = [1, 2]
    while (out.length < 30) out.push(out[out.length - 1] + out[out.length - 2])
    return out
  })(),
}

const PROGRESSION_CHOICES = [
  { value: 'design', label: 'Design-system steps (½×, 1×, 1½×, 2×, 3×, 4×, 6×, 8×…)' },
  { value: 'linear', label: 'Every multiple (1×, 2×, 3×, 4×…)' },
  { value: 'double', label: 'Doubling (½×, 1×, 2×, 4×, 8×…)' },
  { value: 'fibonacci', label: 'Fibonacci (1×, 2×, 3×, 5×, 8×…)' },
]

/** Nearest, lower and upper multiples of `unit` (ties round up). */
export function snapToGrid(value, unit) {
  const down = Math.floor(value / unit) * unit
  const up = Math.ceil(value / unit) * unit
  const nearest = value - down < up - value ? down : up
  return { down, up, nearest, steps: nearest / unit, onGrid: down === value }
}

/** T-shirt size names around "md" at the middle: …, xs, sm, md, lg, xl, 2xl, … */
export function tshirtNames(count) {
  const mid = Math.floor((count - 1) / 2)
  return Array.from({ length: count }, (_, i) => {
    const p = i - mid
    if (p === 0) return 'md'
    if (p === -1) return 'sm'
    if (p === -2) return 'xs'
    if (p === 1) return 'lg'
    if (p === 2) return 'xl'
    return p < 0 ? `${-p - 1}xs` : `${p - 1}xl`
  })
}

const multiplierName = m => String(m).replace('.', '-')

/** The scale: [{ key, name, multiplier, px }]. key is the part after the prefix. */
export function spacingScale({ base, count, progression = 'design', naming = 'numeric', prefix = 'space' }) {
  const multipliers = (PROGRESSIONS[progression] || PROGRESSIONS.design).slice(0, count)
  const tshirt = naming === 'tshirt' ? tshirtNames(multipliers.length) : null
  const cleanPrefix = String(prefix ?? '').trim().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '')
  return multipliers.map((multiplier, i) => {
    const key = naming === 'tshirt' ? tshirt[i] : naming === 'multiplier' ? multiplierName(multiplier) : String(i + 1)
    return { key, name: cleanPrefix ? `${cleanPrefix}-${key}` : key, multiplier, px: multiplier * base }
  })
}

/** Writes the scale as code. format: css | scss | json | js | list. */
export function scaleCode(steps, { format = 'css', unit = 'rem', root = 16, prefix = 'space' }) {
  const value = px => (unit === 'rem' ? `${cssNumber(px / root)}rem` : `${cssNumber(px)}px`)
  const group = String(prefix ?? '').trim().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'space'
  switch (format) {
    case 'scss':
      return steps.map(s => `$${s.name}: ${value(s.px)}; // ${cssNumber(s.px)}px`).join('\n')
    case 'json': {
      const tokens = {}
      for (const s of steps) tokens[s.key] = { $type: 'dimension', $value: value(s.px) }
      return JSON.stringify({ [group]: tokens }, null, 2)
    }
    case 'js': {
      const id = group.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()).replace(/^(\d)/, '_$1')
      const key = k => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`)
      return [`export const ${id} = {`, ...steps.map(s => `  ${key(s.key)}: '${value(s.px)}',`), '}'].join('\n')
    }
    case 'list':
      return steps.map(s => `${s.name.padEnd(12)} ${`${cssNumber(s.px)}px`.padStart(8)}  ${`${cssNumber(s.px / root)}rem`.padStart(10)}`).join('\n')
    default:
      return [':root {', ...steps.map(s => `  --${s.name}: ${value(s.px)}; /* ${cssNumber(s.px)}px */`), '}'].join('\n')
  }
}

const isScale = o => o.mode === 'scale'

// A scale downloads as a file of its code format (SCSS has no registered MIME type; text/x-scss is the usual one).
export const SCALE_DOWNLOADS = {
  css: { filename: 'spacing-scale.css', type: 'text/css' },
  scss: { filename: 'spacing-scale.scss', type: 'text/x-scss' },
  json: { filename: 'spacing-scale.json', type: 'application/json' },
  js: { filename: 'spacing-scale.js', type: 'text/javascript' },
  list: { filename: 'spacing-scale.txt', type: 'text/plain' },
}

export const gridCalculator = {
  input: false,
  options: [
    {
      key: 'mode', label: 'What to do', type: 'select', default: 'snap', wide: true,
      choices: [{ value: 'snap', label: 'Fit a value to the grid' }, { value: 'scale', label: 'Build a spacing scale' }],
    },
    { key: 'base', label: 'Grid unit', type: 'number', default: 8, min: 1, max: 64, unit: 'px', help: '8px is the usual unit; 4px suits dense layouts.' },
    { key: 'value', label: 'Value to fit', type: 'number', default: 37, min: 0, max: 100000, unit: 'px', show: o => !isScale(o) },
    { key: 'root', label: 'Root font size (for rem)', type: 'number', default: 16, min: 1, max: 100, unit: 'px' },
    { key: 'progression', label: 'Steps', type: 'select', default: 'design', choices: PROGRESSION_CHOICES, wide: true, show: isScale },
    { key: 'count', label: 'Number of steps', type: 'number', default: 12, min: 1, max: 30, show: isScale },
    {
      key: 'naming', label: 'Token names', type: 'select', default: 'numeric', show: isScale,
      choices: [{ value: 'numeric', label: 'Numbers (space-1, space-2…)' }, { value: 'multiplier', label: 'Multipliers (space-0-5, space-1…)' }, { value: 'tshirt', label: 'Sizes (xs, sm, md, lg…)' }],
    },
    { key: 'prefix', label: 'Name prefix', type: 'text', default: 'space', placeholder: 'space', show: isScale },
    {
      key: 'format', label: 'Code format', type: 'select', default: 'css', show: isScale,
      choices: [{ value: 'css', label: 'CSS custom properties' }, { value: 'scss', label: 'SCSS variables' }, { value: 'json', label: 'JSON design tokens' }, { value: 'js', label: 'JavaScript object' }, { value: 'list', label: 'Plain list' }],
    },
    { key: 'unit', label: 'Units in the code', type: 'select', default: 'rem', choices: [{ value: 'rem', label: 'rem' }, { value: 'px', label: 'px' }], show: isScale },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'spacing.txt' },
  run(_input, o) {
    const base = Number(o.base)
    const root = Number(o.root)
    if (!(base > 0) || !(root > 0)) return { error: 'The grid unit and the root font size must be more than 0.' }
    const rem = px => `${cssNumber(px / root)}rem`

    if (isScale(o)) {
      const steps = spacingScale({ base, count: Math.round(o.count), progression: o.progression, naming: o.naming, prefix: o.prefix })
      const offGrid = steps.filter(s => s.px % base !== 0)
      return {
        output: scaleCode(steps, { format: o.format, unit: o.unit, root, prefix: o.prefix }),
        // scaleCode writes CSS for a format it does not know.
        ...(SCALE_DOWNLOADS[o.format] || SCALE_DOWNLOADS.css),
        stats: [
          { label: 'Steps', value: steps.length },
          { label: 'Smallest', value: `${cssNumber(steps[0].px)}px` },
          { label: 'Largest', value: `${cssNumber(steps[steps.length - 1].px)}px` },
          { label: 'Grid unit', value: `${cssNumber(base)}px · ${rem(base)}` },
        ],
        table: {
          columns: ['Token', 'Multiplier', 'px', 'rem'],
          rows: steps.map(s => [s.name, `${cssNumber(s.multiplier)}×`, `${cssNumber(s.px)}px`, rem(s.px)]),
        },
        note: offGrid.length ? `${offGrid.map(s => `${cssNumber(s.px)}px`).join(', ')} ${offGrid.length === 1 ? 'is a half step' : 'are half steps'} of the ${cssNumber(base)}px grid, for small gaps such as icon spacing.` : undefined,
      }
    }

    const value = Number(o.value)
    const snap = snapToGrid(value, base)
    const half = snapToGrid(value, base / 2)
    const offBy = value - snap.nearest
    const label = px => `${cssNumber(px)}px (${rem(px)})`
    const first = Math.max(0, Math.round(snap.steps) - 6)
    const rows = []
    for (let n = first; n <= first + 12; n++) {
      const px = n * base
      const tags = []
      if (px === snap.nearest) tags.push('nearest')
      if (px === snap.down && !snap.onGrid) tags.push('round down')
      if (px === snap.up && !snap.onGrid) tags.push('round up')
      rows.push([`${n} × ${cssNumber(base)}`, `${cssNumber(px)}px`, rem(px), tags.join(', ')])
    }
    return {
      output: [
        snap.onGrid
          ? `${cssNumber(value)}px is already on the ${cssNumber(base)}px grid: ${cssNumber(snap.steps)} × ${cssNumber(base)}px (${rem(value)}).`
          : `${cssNumber(value)}px → ${label(snap.nearest)}, ${cssNumber(snap.steps)} × ${cssNumber(base)}px`,
        `Round down: ${label(snap.down)}`,
        `Round up: ${label(snap.up)}`,
        `Nearest half step (${cssNumber(base / 2)}px grid): ${label(half.nearest)}`,
      ].join('\n'),
      stats: [
        { label: 'Nearest on the grid', value: `${cssNumber(snap.nearest)}px` },
        { label: 'Round down', value: `${cssNumber(snap.down)}px` },
        { label: 'Round up', value: `${cssNumber(snap.up)}px` },
        { label: 'Nearest in rem', value: rem(snap.nearest) },
        { label: 'Grid units', value: `${cssNumber(snap.steps)} × ${cssNumber(base)}px` },
        { label: 'Off the grid by', value: offBy === 0 ? '0px' : `${offBy > 0 ? '+' : '−'}${cssNumber(Math.abs(offBy))}px` },
      ],
      table: { columns: ['Multiple', 'px', 'rem', ''], rows },
    }
  },
}

export const spacingScaleGenerator = preset(gridCalculator, {
  fixed: { mode: 'scale' },
  defaults: { base: 4 },
  output: { label: 'Spacing scale', filename: 'spacing-scale.txt' },
})
