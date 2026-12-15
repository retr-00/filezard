import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cssNumber, toPx, fromPx, pxToRem, viewportUnitPx, convertViewport, viewportUnitConverter, PHI, goldenSplit, goldenRatioCalculator } from './dev-misc-css-units.js'
import { specValues, visibleOptions } from '../util.js'

const results = out => Object.fromEntries(out.results.map(r => [r.label, r.value]))
const primary = out => out.results.filter(r => r.primary).map(r => r.label)

test('CSS number formatting', () => {
  assert.equal(cssNumber(0.6086956), '0.6087')
  assert.equal(cssNumber(1 / 3), '0.3333')
  assert.equal(cssNumber(1600), '1600')
  assert.equal(cssNumber(-0.00001), '0')
  assert.equal(cssNumber(-1.5), '-1.5')
  assert.equal(cssNumber(2.5, 0), '3')
  assert.equal(cssNumber(Number.NaN), '0')
  assert.equal(cssNumber(Infinity), '0')
})

test('px, rem, em, pt and % formulas', () => {
  assert.equal(toPx(1.5, 'rem'), 24)
  assert.equal(toPx(1.5, 'rem', { root: 10 }), 15)
  assert.equal(toPx(2, 'em', { parent: 20 }), 40)
  assert.equal(toPx(12, 'pt'), 16)
  assert.equal(toPx(150, 'percent', { parent: 16 }), 24)
  assert.equal(toPx(24, 'px'), 24)
  assert.deepEqual(fromPx(24), { px: 24, rem: 1.5, em: 1.5, pt: 18, percent: 150 })
})

test('px to rem converter', () => {
  const run = overrides => pxToRem.compute(specValues(pxToRem, overrides))
  const out = run({})
  assert.deepEqual(results(out), { rem: '1.5rem', em: '1.5em', Points: '18pt', 'Percent of parent': '150%' })
  assert.deepEqual(primary(out), ['rem', 'em'])
  assert.deepEqual(out.table.columns, ['px', 'rem', 'pt'])
  assert.deepEqual(out.table.rows.find(r => r[0] === '16px'), ['16px', '1rem', '12pt'])
  assert.deepEqual(out.table.rows.find(r => r[0] === '14px'), ['14px', '0.875rem', '10.5pt'])

  const fromRem = run({ value: 1.5, from: 'rem' })
  assert.deepEqual(primary(fromRem), ['Pixels', 'em'])
  assert.equal(results(fromRem).Pixels, '24px')
  assert.equal(results(run({ root: 10 })).rem, '2.4rem')
  const parent = run({ parent: 20 })
  assert.equal(results(parent).em, '1.2em')
  assert.equal(results(parent)['Percent of parent'], '120%')
  assert.deepEqual(parent.table.columns, ['px', 'rem', 'em', 'pt'])
  assert.equal(results(run({ value: 12, from: 'pt' })).Pixels, '16px')
  assert.equal(results(run({ value: 150, from: 'percent' })).Pixels, '24px')
  assert.equal(results(run({ value: -8 })).rem, '-0.5rem')
  assert.match(run({ root: 0 }).error, /root font size/)
  assert.match(run({ parent: -1 }).error, /parent font size/)
})

test('viewport unit formulas', () => {
  assert.equal(viewportUnitPx('vw', 1440, 900), 14.4)
  assert.equal(viewportUnitPx('vh', 1440, 900), 9)
  assert.equal(viewportUnitPx('vmin', 1440, 900), 9)
  assert.equal(viewportUnitPx('vmax', 1440, 900), 14.4)
  assert.equal(viewportUnitPx('vmin', 390, 844), 3.9)
  assert.equal(convertViewport(50, 'vw', 'px', 1440, 900), 720)
  assert.equal(convertViewport(720, 'px', 'vh', 1440, 900), 80)
  assert.equal(convertViewport(10, 'vmin', 'px', 1000, 500), 50)
})

test('viewport unit converter', () => {
  const run = overrides => viewportUnitConverter.compute(specValues(viewportUnitConverter, overrides))
  const out = run({})
  const r = results(out)
  assert.equal(r['Pixels (px)'], '720px')
  assert.equal(r['vh (% of the height)'], '80vh')
  assert.equal(r['vmin (% of the smaller side)'], '80vmin')
  assert.equal(r['vmax (% of the larger side)'], '50vmax')
  assert.deepEqual(primary(out), ['Pixels (px)'])
  assert.equal(out.table.rows.length, 11)
  assert.deepEqual(out.table.rows[0], ['Desktop', '1920 × 1080', '960px'])

  const phone = run({ value: 360, from: 'px', screen: '390x844' })
  assert.equal(results(phone)['vw (% of the width)'], '92.3077vw')
  assert.equal(results(phone)['vh (% of the height)'], '42.654vh')
  assert.deepEqual(primary(phone), ['vw (% of the width)', 'vh (% of the height)'])
  assert.equal(results(run({ value: 10, from: 'vmin', screen: 'custom', width: 1000, height: 500 }))['Pixels (px)'], '50px')
  assert.match(run({ screen: 'custom', width: 0 }).error, /more than 0/)
  const keys = screen => visibleOptions(viewportUnitConverter, specValues(viewportUnitConverter, { screen })).map(o => o.key)
  assert.deepEqual(keys('1440x900'), ['value', 'from', 'screen'])
  assert.deepEqual(keys('custom'), ['value', 'from', 'screen', 'width', 'height'])
})

test('golden ratio formulas', () => {
  assert.equal(PHI, 1.618033988749895)
  const fromLong = goldenSplit(100, 'long')
  assert.ok(Math.abs(fromLong.short - 61.80339887) < 1e-8)
  assert.ok(Math.abs(fromLong.total - 161.80339887) < 1e-8)
  const fromShort = goldenSplit(100, 'short')
  assert.ok(Math.abs(fromShort.long - 161.80339887) < 1e-8)
  assert.ok(Math.abs(fromShort.total - 261.80339887) < 1e-8)
  const fromTotal = goldenSplit(100, 'total')
  assert.ok(Math.abs(fromTotal.long - 61.80339887) < 1e-8)
  assert.ok(Math.abs(fromTotal.short - 38.19660113) < 1e-8)
  assert.ok(Math.abs(fromTotal.long + fromTotal.short - 100) < 1e-9)
  for (const known of ['long', 'short', 'total']) {
    const s = goldenSplit(37, known)
    assert.ok(Math.abs(s.long / s.short - PHI) < 1e-12)
    assert.ok(Math.abs(s.total / s.long - PHI) < 1e-12)
  }
})

test('golden ratio calculator', () => {
  const run = overrides => goldenRatioCalculator.compute(specValues(goldenRatioCalculator, overrides))
  const r = results(run({}))
  assert.equal(r['Longer part (a)'], '100')
  assert.equal(r['Shorter part (b)'], '61.8')
  assert.equal(r['Whole (a + b)'], '161.8')
  assert.equal(r['Golden ratio φ'], '1.6180339887')
  assert.equal(r['Golden rectangle'], '100 × 61.8')
  assert.equal(results(run({ known: 'total', value: 960 }))['Longer part (a)'], '593.31')
  assert.equal(results(run({ known: 'total', value: 960 }))['Shorter part (b)'], '366.69')
  assert.equal(results(run({ known: 'short', value: 16, decimals: 3 }))['Longer part (a)'], '25.889')
  const table = run({ value: 16, decimals: 3 }).table
  assert.equal(table.rows.length, 9)
  // Steps run from ÷ φ³ to × φ⁵, so the given length is the fourth row.
  assert.deepEqual(table.rows[3], ['16 (your length)', '16'])
  assert.deepEqual(table.rows[4], ['× φ', '25.889'])
  assert.deepEqual(table.rows[2], ['÷ φ', '9.889'])
  assert.deepEqual(table.rows[0], ['÷ φ³', '3.777'])
  assert.deepEqual(table.rows[8], ['× φ⁵', '177.443'])
  assert.match(run({ value: 0 }).error, /greater than 0/)
  assert.match(run({ value: -5 }).error, /greater than 0/)
})

test('unit converters put a copy button on every CSS length; the golden ratio does not', () => {
  // copyResults: CalcTool shows a copy button on every row, primary or not.
  assert.equal(pxToRem.copyResults, true)
  assert.equal(viewportUnitConverter.copyResults, true)
  assert.equal(goldenRatioCalculator.copyResults, undefined)
  // Every row really is a CSS length, so each copied value pastes as is.
  for (const out of [pxToRem.compute(specValues(pxToRem)), pxToRem.compute(specValues(pxToRem, { from: 'rem', value: 1.5 }))]) {
    for (const r of out.results) assert.match(r.value, /^-?[\d.]+(px|rem|em|pt|%)$/, r.label)
  }
  assert.deepEqual(results(pxToRem.compute(specValues(pxToRem))), { rem: '1.5rem', em: '1.5em', Points: '18pt', 'Percent of parent': '150%' })
  for (const r of viewportUnitConverter.compute(specValues(viewportUnitConverter)).results) assert.match(r.value, /^-?[\d.]+(px|vw|vh|vmin|vmax)$/, r.label)
})
