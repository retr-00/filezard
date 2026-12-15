import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aspectRatio, nearestCommonRatio, aspectRatioCalculator, resolutionCalculator } from './screen.js'
import { specValues } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('aspect ratios', () => {
  assert.deepEqual(aspectRatio(1920, 1080), ['16', '9'])
  assert.deepEqual(aspectRatio(2560, 1080), ['64', '27'])
  assert.equal(nearestCommonRatio(3440 / 1440).name, '21:9 (ultrawide)')
  const out = run(aspectRatioCalculator)
  assert.equal(out.results[0].value, '16:9')
  assert.equal(result(out, 'As a decimal'), '1.77778:1')
  assert.equal(result(out, 'Closest common ratio'), '16:9 (exact)')
  assert.equal(result(out, 'Pixels'), '2,073,600 (2.074 MP)')
  const ultrawide = run(aspectRatioCalculator, { width: 2560 })
  assert.equal(ultrawide.results[0].value, '64:27')
  assert.equal(ultrawide.results[0].hint, 'About 21:9 (ultrawide)')
  assert.equal(run(aspectRatioCalculator, { width: 1366, height: 768 }).results[0].hint, 'About 16:9')
  assert.equal(result(run(aspectRatioCalculator, { width: 1920, height: 1200 }), 'Closest common ratio'), '16:10 (exact)')
  assert.equal(result(run(aspectRatioCalculator, { width: 1080, height: 1920 }), 'Orientation'), 'Portrait')
  const resized = run(aspectRatioCalculator, { mode: 'resize' })
  assert.equal(resized.results[0].value, '720')
  assert.equal(result(resized, 'New size'), '1,280 × 720')
  assert.equal(run(aspectRatioCalculator, { mode: 'resize', ratioW: 4, ratioH: 3, known: 'height', size: 1080 }).results[0].value, '1,440')
  const odd = run(aspectRatioCalculator, { mode: 'resize', size: 1000 })
  assert.equal(odd.results[0].value, '563')
  assert.equal(odd.results[0].hint, 'Exactly 562.5')
  assert.equal(run(aspectRatioCalculator, { width: 0 }).error, 'Enter a width and a height greater than 0.')
})

test('pixel density and print sizes', () => {
  // √(1920² + 1080²) = 2,202.9 pixels across 24 inches
  const out = run(resolutionCalculator)
  assert.equal(out.results[0].value, '91.79 PPI')
  assert.equal(result(out, 'Dot pitch (pixel size)'), '0.2767 mm')
  assert.equal(result(out, 'Screen width × height'), '20.92 × 11.77 in (53.13 × 29.89 cm)')
  assert.equal(run(resolutionCalculator, { width: 2560, height: 1440, diagonal: 27 }).results[0].value, '108.79 PPI')
  assert.equal(run(resolutionCalculator, { width: 3840, height: 2160, diagonal: 27 }).results[0].value, '163.18 PPI')
  assert.equal(run(resolutionCalculator, { diagonal: 60.96, diagonalUnit: 'cm' }).results[0].value, '91.79 PPI')
  const print = run(resolutionCalculator, { mode: 'print', width: 3000, height: 2000 })
  assert.equal(print.results[0].value, '10 × 6.667 in')
  assert.equal(result(print, 'In centimetres'), '25.4 × 16.93 cm')
  assert.equal(result(print, 'Aspect ratio'), '3:2')
  const pixels = run(resolutionCalculator, { mode: 'pixels' })
  assert.equal(pixels.results[0].value, '2,400 × 3,000')
  assert.equal(result(pixels, 'Megapixels'), '7.2 MP')
  assert.equal(run(resolutionCalculator, { mode: 'pixels', printWidth: 20, printHeight: 30, printUnit: 'cm' }).results[0].value, '2,363 × 3,544')
  assert.equal(run(resolutionCalculator, { diagonal: 0 }).error, 'Enter the screen diagonal.')
})
