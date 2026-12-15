import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snapToGrid, tshirtNames, spacingScale, scaleCode, gridCalculator, spacingScaleGenerator, PROGRESSIONS } from './dev-misc-grid.js'
import { specValues, visibleOptions } from '../util.js'

const run = overrides => gridCalculator.run('', specValues(gridCalculator, overrides))
const stats = out => Object.fromEntries(out.stats.map(s => [s.label, s.value]))

test('snapping to the grid', () => {
  assert.deepEqual(snapToGrid(37, 8), { down: 32, up: 40, nearest: 40, steps: 5, onGrid: false })
  assert.equal(snapToGrid(35, 8).nearest, 32)
  assert.equal(snapToGrid(36, 8).nearest, 40, 'halfway rounds up')
  assert.deepEqual(snapToGrid(40, 8), { down: 40, up: 40, nearest: 40, steps: 5, onGrid: true })
  assert.deepEqual(snapToGrid(0, 8), { down: 0, up: 0, nearest: 0, steps: 0, onGrid: true })
  assert.equal(snapToGrid(37, 4).nearest, 36)
  assert.equal(snapToGrid(5, 8).nearest, 8)
  assert.equal(snapToGrid(3, 8).nearest, 0)
})

test('progressions and names', () => {
  assert.deepEqual(PROGRESSIONS.design.slice(0, 12), [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16])
  assert.deepEqual(PROGRESSIONS.double.slice(0, 6), [0.5, 1, 2, 4, 8, 16])
  assert.deepEqual(PROGRESSIONS.fibonacci.slice(0, 8), [1, 2, 3, 5, 8, 13, 21, 34])
  assert.deepEqual(PROGRESSIONS.linear.slice(0, 4), [1, 2, 3, 4])
  for (const list of Object.values(PROGRESSIONS)) assert.equal(list.length, 30)
  assert.deepEqual(tshirtNames(5), ['xs', 'sm', 'md', 'lg', 'xl'])
  assert.deepEqual(tshirtNames(12), ['4xs', '3xs', '2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'])
  assert.deepEqual(tshirtNames(1), ['md'])
  assert.deepEqual(spacingScale({ base: 8, count: 4 }).map(s => [s.name, s.px]), [['space-1', 4], ['space-2', 8], ['space-3', 12], ['space-4', 16]])
  assert.deepEqual(spacingScale({ base: 4, count: 3, naming: 'multiplier' }).map(s => s.name), ['space-0-5', 'space-1', 'space-1-5'])
  assert.deepEqual(spacingScale({ base: 8, count: 2, prefix: '' }).map(s => s.name), ['1', '2'])
  assert.deepEqual(spacingScale({ base: 8, count: 2, prefix: ' my gap! ' }).map(s => s.name), ['my-gap-1', 'my-gap-2'])
})

test('scale code formats', () => {
  const steps = spacingScale({ base: 8, count: 3 })
  assert.equal(scaleCode(steps, { format: 'css' }), ':root {\n  --space-1: 0.25rem; /* 4px */\n  --space-2: 0.5rem; /* 8px */\n  --space-3: 0.75rem; /* 12px */\n}')
  assert.equal(scaleCode(steps, { format: 'css', unit: 'px' }).split('\n')[1], '  --space-1: 4px; /* 4px */')
  assert.equal(scaleCode(steps, { format: 'scss' }), '$space-1: 0.25rem; // 4px\n$space-2: 0.5rem; // 8px\n$space-3: 0.75rem; // 12px')
  assert.deepEqual(JSON.parse(scaleCode(steps, { format: 'json' })), {
    space: { 1: { $type: 'dimension', $value: '0.25rem' }, 2: { $type: 'dimension', $value: '0.5rem' }, 3: { $type: 'dimension', $value: '0.75rem' } },
  })
  assert.equal(scaleCode(steps, { format: 'js' }), "export const space = {\n  '1': '0.25rem',\n  '2': '0.5rem',\n  '3': '0.75rem',\n}")
  const tshirt = spacingScale({ base: 8, count: 3, naming: 'tshirt', prefix: 'gap-size' })
  assert.equal(scaleCode(tshirt, { format: 'js', prefix: 'gap-size' }).split('\n')[0], 'export const gapSize = {')
  assert.equal(scaleCode(tshirt, { format: 'js', prefix: 'gap-size' }).split('\n')[1], "  sm: '0.25rem',")
  assert.equal(scaleCode(steps, { format: 'list' }).split('\n')[0], 'space-1           4px     0.25rem')
})

test('grid calculator: fitting a value', () => {
  const out = run({})
  assert.equal(out.output.split('\n')[0], '37px → 40px (2.5rem), 5 × 8px')
  assert.deepEqual(stats(out), {
    'Nearest on the grid': '40px', 'Round down': '32px', 'Round up': '40px', 'Nearest in rem': '2.5rem', 'Grid units': '5 × 8px', 'Off the grid by': '−3px',
  })
  assert.equal(out.table.rows.length, 13)
  assert.deepEqual(out.table.rows.find(r => r[1] === '40px'), ['5 × 8', '40px', '2.5rem', 'nearest, round up'])
  assert.deepEqual(out.table.rows.find(r => r[1] === '32px'), ['4 × 8', '32px', '2rem', 'round down'])
  assert.match(out.output, /Nearest half step \(4px grid\): 36px \(2\.25rem\)/)

  const on = run({ value: 48 })
  assert.equal(on.output.split('\n')[0], '48px is already on the 8px grid: 6 × 8px (3rem).')
  assert.equal(stats(on)['Off the grid by'], '0px')
  assert.equal(stats(run({ value: 33 }))['Off the grid by'], '+1px')
  assert.equal(stats(run({ base: 4, value: 37, root: 10 }))['Nearest in rem'], '3.6rem')
})

test('grid calculator: building a scale', () => {
  const out = run({ mode: 'scale' })
  assert.deepEqual(out.table.rows.map(r => r[2]), ['4px', '8px', '12px', '16px', '24px', '32px', '40px', '48px', '64px', '80px', '96px', '128px'])
  assert.equal(out.output.split('\n')[1], '  --space-1: 0.25rem; /* 4px */')
  assert.deepEqual(stats(out), { Steps: 12, Smallest: '4px', Largest: '128px', 'Grid unit': '8px · 0.5rem' })
  assert.match(out.note, /4px, 12px are half steps of the 8px grid/)
  assert.equal(run({ mode: 'scale', progression: 'linear', count: 3 }).note, undefined)
  assert.equal(run({ mode: 'scale', format: 'scss', count: 1 }).output, '$space-1: 0.25rem; // 4px')
})

test('options per mode, and the spacing scale preset', () => {
  const keys = overrides => visibleOptions(gridCalculator, specValues(gridCalculator, overrides)).map(o => o.key)
  assert.deepEqual(keys({}), ['mode', 'base', 'value', 'root'])
  assert.deepEqual(keys({ mode: 'scale' }), ['mode', 'base', 'root', 'progression', 'count', 'naming', 'prefix', 'format', 'unit'])
  assert.equal(spacingScaleGenerator.options.some(o => o.key === 'mode'), false)
  const values = specValues(spacingScaleGenerator)
  assert.equal(values.base, 4)
  const out = spacingScaleGenerator.run('', values)
  assert.deepEqual(out.table.rows.slice(0, 4).map(r => r[2]), ['2px', '4px', '6px', '8px'])
  assert.match(out.note, /2px, 6px are half steps of the 4px grid/)
  assert.equal(spacingScaleGenerator.output.filename, 'spacing-scale.txt')
})

test('a scale downloads as a file of its code format; a fitted value stays plain text', () => {
  const expected = {
    css: ['spacing-scale.css', 'text/css'],
    scss: ['spacing-scale.scss', 'text/x-scss'],
    json: ['spacing-scale.json', 'application/json'],
    js: ['spacing-scale.js', 'text/javascript'],
    list: ['spacing-scale.txt', 'text/plain'],
  }
  assert.deepEqual(Object.keys(expected), gridCalculator.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(expected)) {
    const preset = spacingScaleGenerator.run('', specValues(spacingScaleGenerator, { format }))
    assert.deepEqual([preset.filename, preset.type], file, `preset, ${format}`)
    const scale = run({ mode: 'scale', format })
    assert.deepEqual([scale.filename, scale.type], file, `calculator, ${format}`)
  }
  assert.doesNotThrow(() => JSON.parse(run({ mode: 'scale', format: 'json' }).output), 'the .json file holds JSON')
  const snap = run({})
  assert.equal(snap.filename, undefined, 'snap mode keeps the spec\'s spacing.txt')
  assert.equal(snap.type, undefined)
})
