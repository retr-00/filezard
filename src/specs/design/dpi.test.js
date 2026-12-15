import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dpiCalculator, aspectRatio, pixelsFor, toInches, printQuality, printUnit } from './dpi.js'
import { specValues, visibleOptions } from '../util.js'

const run = overrides => dpiCalculator.compute(specValues(dpiCalculator, overrides))

test('print size from pixels and DPI', () => {
  const out = run({})
  assert.deepEqual(out.results[0], { label: 'Print size at 300 DPI', value: '10 × 6.67 in', primary: true, hint: 'Photo quality: sharp even up close' })
  assert.equal(out.results[1].value, '25.4 × 16.93 cm')
  assert.equal(out.results[2].value, '254 × 169.33 mm')
  assert.equal(out.results[3].value, '6 MP')
  assert.equal(out.results[4].value, '3:2')
  assert.deepEqual(out.table.rows[4], ['300 DPI', '10 × 6.67 in', 'Photo quality: sharp even up close'])
  assert.deepEqual(out.table.rows[0], ['72 DPI', '41.67 × 27.78 in', 'Screens only'])
  assert.equal(run({ unit: 'cm' }).results[0].value, '25.4 × 16.93 cm')
})

test('pixels needed for well-known paper sizes', () => {
  assert.equal(pixelsFor(toInches(210, 'mm'), 300), 2480)
  assert.equal(pixelsFor(toInches(297, 'mm'), 300), 3508)
  const a4 = run({ mode: 'pixels', unit: 'cm', printWidth: 21, printHeight: 29.7 })
  assert.equal(a4.results[0].value, '2,480 × 3,508 px')
  assert.equal(a4.results[1].value, '8.7 MP')
  const rows = Object.fromEntries(run({ mode: 'pixels' }).table.rows)
  assert.equal(rows['US Letter'], '2,550 × 3,300 px')
  assert.equal(rows['4 × 6 in photo'], '1,200 × 1,800 px')
  assert.equal(rows.A4, '2,480 × 3,508 px')
  assert.equal(run({ mode: 'pixels' }).results[0].value, '3,000 × 2,400 px')
})

test('resolution of an image printed at a size', () => {
  const out = run({ mode: 'dpi' })
  assert.equal(out.results[0].value, '250 DPI')
  assert.equal(out.results[0].hint, 'Good for prints held in the hand')
  assert.equal(out.results[1].value, '300 DPI')
  assert.equal(out.results[2].value, '250 DPI')
  assert.match(out.note, /different shapes/)
  assert.equal(run({ mode: 'dpi', printWidth: 10, printHeight: 6.6667 }).note, undefined)
})

test('aspect ratios and quality labels', () => {
  assert.equal(aspectRatio(1920, 1080), '16:9')
  assert.equal(aspectRatio(1366, 768), '1.78:1')
  assert.equal(aspectRatio(1000, 1000), '1:1')
  assert.equal(printQuality(72), 'Likely to look blurry or pixelated')
  assert.equal(printQuality(150), 'Fine for posters seen from a distance')
})

test('zero and negative values give a plain error', () => {
  assert.equal(run({ dpi: 0 }).error, 'Enter the image size in pixels and a resolution above 0.')
  assert.equal(run({ mode: 'pixels', printWidth: -2 }).error, 'Enter a print width, height and resolution above 0.')
  assert.equal(run({ mode: 'dpi', widthPx: 0 }).error, 'Enter the image size in pixels and a print size above 0.')
})

test('each mode shows only its inputs', () => {
  const keys = mode => visibleOptions(dpiCalculator, specValues(dpiCalculator, { mode })).map(o => o.key)
  assert.deepEqual(keys('size'), ['mode', 'widthPx', 'heightPx', 'dpi', 'unit'])
  assert.deepEqual(keys('pixels'), ['mode', 'dpi', 'printWidth', 'printHeight', 'unit'])
  assert.deepEqual(keys('dpi'), ['mode', 'widthPx', 'heightPx', 'printWidth', 'printHeight', 'unit'])
})

test('the print size fields show the unit chosen in "Print size in"', () => {
  const field = key => dpiCalculator.inputs.find(i => i.key === key)
  for (const [unit, short] of [['in', 'in'], ['cm', 'cm'], ['mm', 'mm']]) {
    const values = specValues(dpiCalculator, { mode: 'pixels', unit })
    assert.equal(field('printWidth').unit(values), short)
    assert.equal(field('printHeight').unit(values), short)
    assert.equal(printUnit(values), short)
  }
  assert.equal(printUnit({}), 'in', 'inches until a unit is chosen')
  assert.equal(printUnit({ unit: 'constructor' }), 'in', 'only the listed units')
  // A4 in millimetres at 300 DPI: 210 × 297 mm is 2480 × 3508 px, as typed in that unit.
  assert.equal(run({ mode: 'pixels', unit: 'mm', printWidth: 210, printHeight: 297, dpi: 300 }).results[0].value, '2,480 × 3,508 px')
})
