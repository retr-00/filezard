import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cosSin, multiply, transformMatrix, transformedSize, planTransform, drawTransform, exposesCorners, imageTransform,
  batchRotateImages, checkOutputSize, ratioOf, cropRect, batchCropImages, ANCHORS, MAX_SIDE,
} from './image-edit-geometry.js'
import { specValues, visibleOptions } from '../util.js'
import { recorder } from './image-edit-fixtures.js'

const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9)
const plan = (w, h, values) => imageTransform.transform({ width: w, height: h }, specValues(imageTransform, values), { scale: 1 })

test('matrices: exact quarter turns, flips, scale and skew', () => {
  assert.deepEqual(cosSin(90), [0, 1])
  assert.deepEqual(cosSin(-90), [0, -1])
  assert.deepEqual(cosSin(450), [0, 1])
  assert.deepEqual(transformMatrix({}), [1, 0, 0, 1])
  assert.deepEqual(transformMatrix({ turn: 90 }), [0, 1, -1, 0])
  assert.deepEqual(transformMatrix({ flip: 'horizontal' }), [-1, 0, 0, 1])
  assert.deepEqual(transformMatrix({ flip: 'both', scale: 2 }), [-2, 0, 0, -2])
  assert.ok(close(transformMatrix({ skewX: 45 }), [1, 0, 1, 1]))
  // Two quarter turns make a half turn (+ 0 turns the -0 of 0 × -1 into 0).
  assert.deepEqual(multiply([0, 1, -1, 0], [0, 1, -1, 0]).map(v => v + 0), [-1, 0, 0, -1])
})

test('output sizes grow to fit the turned or skewed picture', () => {
  assert.deepEqual(transformedSize(100, 50, transformMatrix({ turn: 90 })), { width: 50, height: 100 })
  const quarter = plan(100, 50, { turn: 90 })
  assert.deepEqual([quarter.width, quarter.height], [50, 100])
  const tilted = plan(100, 100, { angle: 45 })
  assert.deepEqual([tilted.width, tilted.height], [142, 142]) // 100 √2 = 141.42, rounded up
  const skewed = plan(100, 100, { skewX: 45 })
  assert.deepEqual([skewed.width, skewed.height], [200, 100])
  const half = plan(100, 50, { scale: 50, flip: 'vertical' })
  assert.deepEqual([half.width, half.height], [50, 25])
  const kept = plan(100, 50, { angle: 30, fit: 'crop' })
  assert.deepEqual([kept.width, kept.height], [100, 50])
})

test('drawing centres the picture through the matrix without resetting the context', () => {
  const p = planTransform({ width: 30, height: 20 }, { turn: 90, background: 'color', color: '#123456' })
  const { ctx, calls } = recorder()
  const source = { width: 30, height: 20 }
  drawTransform(ctx, source, p)
  const steps = calls.filter(c => c[0] !== 'set')
  assert.deepEqual(steps, [
    ['fillRect', 0, 0, 20, 30],
    ['save'],
    ['translate', 10, 15],
    ['transform', 0, 1, -1, 0, 0, 0],
    ['drawImage', source, -15, -10, 30, 20],
    ['restore'],
  ])
  assert.ok(calls.some(c => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === '#123456'))
  assert.ok(!calls.some(c => c[0] === 'setTransform' || c[0] === 'resetTransform'))
  // Transparent corners: no fill.
  const clear = recorder()
  drawTransform(clear.ctx, source, planTransform({ width: 30, height: 20 }, { angle: 10 }))
  assert.equal(clear.calls.filter(c => c[0] === 'fillRect').length, 0)
})

test('PNG when the result has transparent corners, otherwise the same format', () => {
  const type = values => imageTransform.output.type(specValues(imageTransform, values))
  assert.equal(type({ turn: 90 }), 'keep')
  assert.equal(type({ flip: 'horizontal', scale: 50 }), 'keep')
  assert.equal(type({ angle: 3 }), 'image/png')
  assert.equal(type({ skewY: -10 }), 'image/png')
  assert.equal(type({ turn: 90, fit: 'crop' }), 'image/png')
  assert.equal(type({ angle: 3, background: 'color' }), 'keep')
  assert.equal(imageTransform.output.background(specValues(imageTransform, { background: 'color', color: '#00ff00' })), '#00ff00')
  assert.equal(exposesCorners({ turn: 180 }), false)
  // A half-typed corner colour fills white rather than the canvas's default black.
  assert.equal(planTransform({ width: 30, height: 20 }, { angle: 5, background: 'color', color: '#00f0f' }).fill, '#ffffff')
  // Any colour the field accepts is used, as its swatch shows it (alpha dropped).
  assert.equal(planTransform({ width: 30, height: 20 }, { angle: 5, background: 'color', color: '#00f0' }).fill, '#0000ff')
  assert.equal(imageTransform.output.background(specValues(imageTransform, { background: 'color', color: 'navy' })), '#000080')
  assert.equal(imageTransform.output.background(specValues(imageTransform, { background: 'color', color: 'x' })), '#ffffff')
})

test('results too big for a browser are refused in plain words, already in the preview', () => {
  assert.throws(() => plan(8000, 8000, { scale: 400 }), /more than a browser can draw/)
  // The preview of the same photo (10 %) is small, but the download would not be.
  const preview = () => imageTransform.transform({ width: 800, height: 800 }, specValues(imageTransform, { scale: 400 }), { scale: 0.1, preview: true })
  assert.throws(preview, /32,000 × 32,000/)
  assert.doesNotThrow(() => imageTransform.transform({ width: 800, height: 800 }, specValues(imageTransform, { scale: 100 }), { scale: 0.1, preview: true }))
  assert.doesNotThrow(() => checkOutputSize(MAX_SIDE, 100))
  assert.throws(() => checkOutputSize(12000, 12000), /144,000,000|12,000 × 12,000/)
})

test('batch rotate turns 90° by default and hides scale and skew', () => {
  const values = specValues(batchRotateImages)
  assert.equal(values.turn, 90)
  assert.deepEqual(visibleOptions(batchRotateImages).map(o => o.key), ['turn', 'angle', 'flip', 'fit', 'background'])
  const p = batchRotateImages.transform({ width: 40, height: 10 }, values, { scale: 1 })
  assert.deepEqual([p.width, p.height], [10, 40])
  assert.equal(batchRotateImages.output.suffix, '_rotated')
})

test('crop rectangles: ratios with anchors', () => {
  assert.equal(ratioOf({ ratio: '16:9' }), 16 / 9)
  assert.equal(ratioOf({ ratio: 'custom', ratioW: 2, ratioH: 1 }), 2)
  assert.equal(ratioOf({ ratio: 'nonsense' }), 1)
  const size = { width: 400, height: 300 }
  assert.deepEqual(cropRect(size, { mode: 'ratio', ratio: '1:1' }), { x: 50, y: 0, w: 300, h: 300 })
  assert.deepEqual(cropRect(size, { mode: 'ratio', ratio: '1:1', anchor: 'left' }), { x: 0, y: 0, w: 300, h: 300 })
  assert.deepEqual(cropRect(size, { mode: 'ratio', ratio: '1:1', anchor: 'bottom-right' }), { x: 100, y: 0, w: 300, h: 300 })
  assert.deepEqual(cropRect(size, { mode: 'ratio', ratio: '16:9', anchor: 'top' }), { x: 0, y: 0, w: 400, h: 225 })
  assert.deepEqual(cropRect(size, { mode: 'ratio', ratio: '16:9', anchor: 'bottom' }), { x: 0, y: 75, w: 400, h: 225 })
  assert.equal(Object.keys(ANCHORS).length, 9)
})

test('crop rectangles: exact sizes and trimmed edges, scaled for previews', () => {
  const size = { width: 400, height: 300 }
  assert.deepEqual(cropRect(size, { mode: 'size', width: 100, height: 50, anchor: 'top-left' }), { x: 0, y: 0, w: 100, h: 50 })
  assert.deepEqual(cropRect(size, { mode: 'size', width: 1000, height: 50 }), { x: 0, y: 125, w: 400, h: 50 })
  // A preview of the same photo at 30 %: 100 × 50 px of the full image is 30 × 15 px here.
  assert.deepEqual(cropRect({ width: 120, height: 90 }, { mode: 'size', width: 100, height: 50, anchor: 'top-left' }, 0.3), { x: 0, y: 0, w: 30, h: 15 })
  assert.deepEqual(cropRect(size, { mode: 'margins', unit: 'percent', top: 10, right: 25, bottom: 0, left: 25 }), { x: 100, y: 30, w: 200, h: 270 })
  assert.deepEqual(cropRect(size, { mode: 'margins', unit: 'px', top: 0, right: 40, bottom: 20, left: 60 }), { x: 60, y: 0, w: 300, h: 280 })
  assert.deepEqual(cropRect({ width: 200, height: 150 }, { mode: 'margins', unit: 'px', left: 60, right: 40 }, 0.5), { x: 30, y: 0, w: 150, h: 150 })
  // Trimming everything still leaves one pixel.
  const tiny = cropRect(size, { mode: 'margins', unit: 'percent', left: 60, right: 60 })
  assert.equal(tiny.w, 1)
  assert.ok(tiny.x + tiny.w <= 400)
})

test('batch crop transform draws the chosen part', () => {
  const spec = batchCropImages
  const p = spec.transform({ width: 64, height: 48 }, specValues(spec), { scale: 1 })
  assert.deepEqual([p.width, p.height], [48, 48])
  const { ctx, calls } = recorder()
  const source = { width: 64, height: 48 }
  p.draw(ctx, source)
  assert.deepEqual(calls, [['drawImage', source, 8, 0, 48, 48, 0, 0, 48, 48]])
  const keys = values => visibleOptions(spec, specValues(spec, values)).map(o => o.key)
  assert.deepEqual(keys({}), ['mode', 'ratio', 'anchor'])
  assert.deepEqual(keys({ ratio: 'custom' }), ['mode', 'ratio', 'ratioW', 'ratioH', 'anchor'])
  assert.deepEqual(keys({ mode: 'size' }), ['mode', 'width', 'height', 'anchor'])
  assert.deepEqual(keys({ mode: 'margins' }), ['mode', 'unit', 'top', 'right', 'bottom', 'left'])
})
