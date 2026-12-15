import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  optionDefaults, withDefaults, numberOption, effectiveValues, preset, specValues, visibleOptions, formatNumber, formatBytes,
} from './util.js'

const OPTIONS = [
  { key: 'mode', label: 'Mode', type: 'select', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
  { key: 'count', label: 'Count', type: 'number', min: 1, max: 10, default: 3 },
  { key: 'limit', label: 'Limit', type: 'number', default: '' },
  { key: 'size', label: 'Size', type: 'range', min: 0, max: 100 },
  { key: 'on', label: 'On', type: 'toggle' },
  { key: 'color', label: 'Colour', type: 'color' },
  { key: 'note', label: 'Note', type: 'text', show: v => v.mode === 'b' },
]

test('optionDefaults follows the shell rules', () => {
  assert.deepEqual(optionDefaults(OPTIONS), { mode: 'a', count: 3, limit: '', size: 0, on: false, color: '#000000', note: '' })
  assert.deepEqual(optionDefaults(), {})
})

test('withDefaults changes only the named defaults', () => {
  const next = withDefaults(OPTIONS, { mode: 'b' })
  assert.equal(next[0].default, 'b')
  assert.equal(OPTIONS[0].default, undefined, 'the original list is not changed')
  assert.equal(next[1], OPTIONS[1])
})

test('numberOption falls back and clamps', () => {
  assert.equal(numberOption('', 5), 5)
  assert.equal(numberOption('abc', 5), 5)
  assert.equal(numberOption(true, 5), 5)
  assert.equal(numberOption('7', 5), 7)
  assert.equal(numberOption(50, 5, 0, 10), 10)
  assert.equal(numberOption(-1, 5, 0, 10), 0)
})

test('effectiveValues cleans numbers and applies fixed values', () => {
  const values = { ...optionDefaults(OPTIONS), count: '', size: 250, limit: '' }
  assert.deepEqual(effectiveValues(OPTIONS, values), { ...values, count: 3, size: 100, limit: '' })
  assert.equal(effectiveValues(OPTIONS, { ...values, count: 99 }).count, 10)
  assert.equal(effectiveValues(OPTIONS, values, { mode: 'b' }).mode, 'b')
  assert.equal(effectiveValues(OPTIONS, values, undefined, { raw: true }).count, '', 'raw keeps blanks for calculators')
})

test('preset removes fixed and hidden options and records them in spec.fixed', () => {
  const spec = { options: OPTIONS, run: (input, v) => `${v.mode}:${v.count}` }
  const p = preset(spec, { fixed: { mode: 'b' }, defaults: { count: 5 }, hide: ['color'], input: { sample: 'x' } })
  assert.deepEqual(p.options.map(o => o.key), ['count', 'limit', 'size', 'on', 'note'])
  assert.deepEqual(p.fixed, { mode: 'b', color: '#000000' })
  assert.equal(p.input.sample, 'x')
  assert.equal(p.run, spec.run, 'nothing is wrapped')
  assert.equal(p.run('', specValues(p)), 'b:5')
  assert.deepEqual(visibleOptions(p).map(o => o.key), ['count', 'limit', 'size', 'on', 'note'], 'show() sees the fixed mode')
  assert.deepEqual(visibleOptions(spec).map(o => o.key), ['mode', 'count', 'limit', 'size', 'on', 'color'])
  // Presets of presets keep the earlier fixed values.
  const again = preset(p, { fixed: { on: true } })
  assert.deepEqual(again.fixed, { mode: 'b', color: '#000000', on: true })
})

test('preset works on calculator specs (inputs)', () => {
  const calc = { inputs: [{ key: 'kind', label: 'Kind', type: 'select', choices: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }] }, { key: 'n', label: 'N', type: 'number' }], compute: v => v }
  const p = preset(calc, { fixed: { kind: 'y' } })
  assert.deepEqual(p.inputs.map(i => i.key), ['n'])
  assert.equal(p.options, undefined)
  assert.deepEqual(specValues(p), { n: 0, kind: 'y' })
  assert.deepEqual(specValues(p, { n: '' }), { n: '', kind: 'y' }, 'calculators keep blank inputs')
})

test('formatNumber', () => {
  assert.equal(formatNumber(1234567.891), '1,234,567.891')
  assert.equal(formatNumber(1 / 3, 4), '0.3333')
  assert.equal(formatNumber(0.1 + 0.2), '0.3')
  assert.equal(formatNumber(0.1 + 0.2 - 0.3), '0')
  assert.equal(formatNumber(-0), '0')
  assert.equal(formatNumber(2.5e-7), '2.5e-7')
  assert.equal(formatNumber(1e22), '1e+22')
  assert.equal(formatNumber(NaN), '—')
  assert.equal(formatNumber(-Infinity), '−∞')
})

test('formatBytes', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(1023), '1023 B')
  assert.equal(formatBytes(1536), '1.50 KB')
  assert.equal(formatBytes(10 * 1024 * 1024), '10.0 MB')
  assert.equal(formatBytes(5 * 1024 ** 4), '5.00 TB')
  assert.equal(formatBytes(-1), '—')
})

test('parseCssColor reads hex colours', async () => {
  const { parseCssColor } = await import('./util.js')
  assert.deepEqual(parseCssColor('#f00'), { r: 255, g: 0, b: 0, a: 1 })
  assert.deepEqual(parseCssColor('#FF8000'), { r: 255, g: 128, b: 0, a: 1 })
  assert.deepEqual(parseCssColor('  #ff800080 '), { r: 255, g: 128, b: 0, a: 128 / 255 })
  assert.deepEqual(parseCssColor('#0f08'), { r: 0, g: 255, b: 0, a: 0x88 / 255 })
  assert.deepEqual(parseCssColor('#ff80'), { r: 255, g: 255, b: 136, a: 0 }, 'four digits are #rgba')
  for (const bad of ['#', '#ff', '#ff800', '#ff80000', '#ggg', 'ff8000', '#ff8000ff00']) assert.equal(parseCssColor(bad), null, bad)
})

test('parseCssColor reads rgb() and rgba() in both syntaxes', async () => {
  const { parseCssColor } = await import('./util.js')
  const rgb = (r, g, b, a = 1) => ({ r, g, b, a })
  assert.deepEqual(parseCssColor('rgb(255, 128, 0)'), rgb(255, 128, 0))
  assert.deepEqual(parseCssColor('rgba(255,128,0,0.5)'), rgb(255, 128, 0, 0.5))
  assert.deepEqual(parseCssColor('rgba(255, 128, 0, 25%)'), rgb(255, 128, 0, 0.25))
  assert.deepEqual(parseCssColor('rgb(100%, 50%, 0%)'), rgb(255, 128, 0))
  assert.deepEqual(parseCssColor('RGB(255 128 0)'), rgb(255, 128, 0))
  assert.deepEqual(parseCssColor('rgb(0 0 255 / 50%)'), rgb(0, 0, 255, 0.5))
  assert.deepEqual(parseCssColor('rgb(0 0 255/.25)'), rgb(0, 0, 255, 0.25))
  assert.deepEqual(parseCssColor('rgba(10% 255 none)'), rgb(26, 255, 0), 'the space syntax may mix numbers and percentages')
  assert.deepEqual(parseCssColor('rgb(300, -5, 1e2)'), rgb(255, 0, 100), 'clamped like CSS')
  assert.deepEqual(parseCssColor('rgb(0 0 0 / 2)'), rgb(0, 0, 0, 1))
  for (const bad of ['rgb(255, 128)', 'rgb(255 128 0 0.5)', 'rgb(255, 50%, 0)', 'rgb(255 128 0 /)', 'rgb(none, 0, 0)',
    'rgb(255, 128 0)', 'rgb(1 2 3', 'rgb(1 2 3 / 4 / 5)', 'rgb(a b c)', 'rgb(255. 0 0)', 'rgb()']) {
    assert.equal(parseCssColor(bad), null, bad)
  }
})

test('parseCssColor reads hsl(), hsla() and hwb()', async () => {
  const { parseCssColor } = await import('./util.js')
  const rgb = (r, g, b, a = 1) => ({ r, g, b, a })
  assert.deepEqual(parseCssColor('hsl(120, 100%, 25%)'), rgb(0, 128, 0), 'the CSS "green"')
  assert.deepEqual(parseCssColor('hsla(240, 100%, 50%, 0.3)'), rgb(0, 0, 255, 0.3))
  assert.deepEqual(parseCssColor('hsl(0 100% 50% / 50%)'), rgb(255, 0, 0, 0.5))
  assert.deepEqual(parseCssColor('hsl(0.5turn 100% 50%)'), rgb(0, 255, 255))
  assert.deepEqual(parseCssColor('hsl(-120deg 100 50)'), rgb(0, 0, 255), 'numbers count as percentages in the space syntax')
  assert.deepEqual(parseCssColor('hsl(200grad 100% 50%)'), rgb(0, 255, 255))
  assert.deepEqual(parseCssColor('hsl(3.14159265rad 100% 50%)'), rgb(0, 255, 255))
  assert.deepEqual(parseCssColor('hsl(0 0% 100%)'), rgb(255, 255, 255))
  assert.deepEqual(parseCssColor('hwb(0 0% 0%)'), rgb(255, 0, 0))
  assert.deepEqual(parseCssColor('hwb(240 20% 20%)'), rgb(51, 51, 204))
  assert.deepEqual(parseCssColor('hwb(90 60% 60% / 0.5)'), rgb(128, 128, 128, 0.5), 'whiteness + blackness over 100% is grey')
  for (const bad of ['hsl(120, 100, 50)', 'hsl(120%, 100%, 50%)', 'hwb(0, 0%, 0%)', 'hsl(120 100%)', 'hsl(red 100% 50%)']) {
    assert.equal(parseCssColor(bad), null, bad)
  }
})

test('parseCssColor reads colour names and transparent, and nothing else', async () => {
  const { parseCssColor } = await import('./util.js')
  assert.deepEqual(parseCssColor('red'), { r: 255, g: 0, b: 0, a: 1 })
  assert.deepEqual(parseCssColor(' RebeccaPurple '), { r: 102, g: 51, b: 153, a: 1 })
  assert.deepEqual(parseCssColor('grey'), parseCssColor('gray'))
  assert.deepEqual(parseCssColor('transparent'), { r: 0, g: 0, b: 0, a: 0 })
  for (const bad of ['', '   ', null, undefined, 12, {}, 'currentcolor', 'lab(50 0 0)', 'color(srgb 1 0 0)', 'notacolor', 'red blue', `#${'f'.repeat(300)}`, 'rgb(1 2 3) x']) {
    assert.equal(parseCssColor(bad), null, String(bad))
  }
})

test('parseCssColor agrees with the design tools’ colour parser', async () => {
  const { parseCssColor } = await import('./util.js')
  const { NAMED_COLORS, parseColor, rgb255 } = await import('./design/color.js')
  assert.equal(NAMED_COLORS.size, 148)
  for (const name of NAMED_COLORS.keys()) {
    const ours = parseCssColor(name)
    const theirs = rgb255(parseColor(name))
    assert.deepEqual([ours.r, ours.g, ours.b, ours.a], [theirs.r, theirs.g, theirs.b, 1], name)
  }
  const samples = ['#1e90ff', 'rgb(12 34 56 / 0.4)', 'rgba(255, 0, 128, 0.75)', 'hsl(210 65% 40%)', 'hsl(33, 80%, 61%)',
    'hsla(300, 20%, 90%, 0.1)', 'hwb(150 10% 30%)', 'hwb(15 5% 5% / 40%)', 'rgb(40% 60% 80%)', 'hsl(725deg 50% 50%)']
  for (const text of samples) {
    const ours = parseCssColor(text)
    const theirs = rgb255(parseColor(text))
    for (const k of ['r', 'g', 'b']) assert.ok(Math.abs(ours[k] - theirs[k]) <= 1, `${text}: ${k} ${ours[k]} vs ${theirs[k]}`)
    assert.ok(Math.abs(ours.a - theirs.alpha) < 1e-9, `${text}: alpha`)
  }
})

test('min and max may be functions of the values', async () => {
  const { effectiveValues, optionDefaults, limitOf } = await import('./util.js')
  const options = [
    { key: 'unit', type: 'select', choices: [{ value: 'px', label: 'px' }, { value: '%', label: '%' }] },
    { key: 'size', type: 'range', min: 0, max: v => (v.unit === '%' ? 50 : 500), default: 24 },
  ]
  assert.equal(limitOf(options[1], 'max', { unit: '%' }), 50)
  assert.equal(effectiveValues(options, { unit: '%', size: 80 }).size, 50)
  assert.equal(effectiveValues(options, { unit: 'px', size: 80 }).size, 80)
  assert.equal(effectiveValues(options, { size: 80 }, { unit: '%' }).size, 50, 'fixed values count')
  assert.deepEqual(optionDefaults(options), { unit: 'px', size: 24 })
})
