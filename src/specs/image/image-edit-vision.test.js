import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CVD_MATRICES, simulateVision, compareLayout, compareSize, colorBlindnessSimulator, COMPARE_PANELS, COMPARE_MAX_SIDE,
} from './image-edit-vision.js'
import { SRGB_TO_LINEAR, luma } from './image-edit-pixels.js'
import { specValues, visibleOptions } from '../util.js'
import { image, solid, paint, pixel, recorder } from './image-edit-fixtures.js'

const one = (rgb, type, severity = 1) => pixel(simulateVision(image([[[...rgb, 255]]]), type, severity), 0, 0).slice(0, 3)
const linearLuma = ([r, g, b]) => 0.2126 * SRGB_TO_LINEAR[r] + 0.7152 * SRGB_TO_LINEAR[g] + 0.0722 * SRGB_TO_LINEAR[b]
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

test('every matrix row sums to 1, so greys, black and white are unchanged', () => {
  for (const [type, m] of Object.entries(CVD_MATRICES)) {
    for (let row = 0; row < 3; row++) {
      const sum = m[row * 3] + m[row * 3 + 1] + m[row * 3 + 2]
      assert.ok(Math.abs(sum - 1) < 1e-5, `${type} row ${row}: ${sum}`)
    }
    for (const v of [0, 37, 128, 200, 255]) assert.deepEqual(one([v, v, v], type), [v, v, v], `${type} grey ${v}`)
  }
})

test('red-green types bring red and green closer together; protanopes see red darker', () => {
  const red = [220, 30, 30]
  const green = [40, 160, 40]
  for (const type of ['protanopia', 'deuteranopia']) {
    assert.ok(distance(one(red, type), one(green, type)) < distance(red, green) / 2, type)
  }
  assert.ok(linearLuma(one(red, 'protanopia')) < linearLuma(one(red, 'deuteranopia')))
  // Tritanopes confuse blue and green more than red and green.
  const blue = [40, 60, 220]
  assert.ok(distance(one(blue, 'tritanopia'), one(green, 'tritanopia')) < distance(blue, green))
})

test('achromatopsia leaves only brightness', () => {
  const [r, g, b] = one([200, 40, 90], 'achromatopsia')
  assert.ok(r === g && g === b)
  const expected = Math.round(255 * (1.055 * linearLuma([200, 40, 90]) ** (1 / 2.4) - 0.055))
  assert.ok(Math.abs(r - expected) <= 1)
})

test('severity blends with normal vision; unknown types change nothing', () => {
  assert.deepEqual(one([220, 30, 30], 'deuteranopia', 0), [220, 30, 30])
  const half = one([220, 30, 30], 'deuteranopia', 0.5)
  const full = one([220, 30, 30], 'deuteranopia', 1)
  assert.ok(distance(half, [220, 30, 30]) > 0 && distance(half, [220, 30, 30]) < distance(full, [220, 30, 30]))
  assert.deepEqual(one([1, 2, 3], 'nonsense'), [1, 2, 3])
})

test('a rectangle limits the simulation; alpha is kept', () => {
  const img = solid(4, 2, [220, 30, 30, 99])
  simulateVision(img, 'protanopia', 1, { x: 2, y: 0, w: 2, h: 2 })
  assert.deepEqual(pixel(img, 1, 1), [220, 30, 30, 99])
  assert.notDeepEqual(pixel(img, 2, 1), [220, 30, 30, 99])
  assert.equal(pixel(img, 3, 0)[3], 99)
})

test('compare layout splits into four quadrants that tile the image', () => {
  assert.deepEqual(compareLayout(10, 7), [
    { x: 0, y: 0, w: 5, h: 4 }, { x: 5, y: 0, w: 5, h: 4 }, { x: 0, y: 4, w: 5, h: 3 }, { x: 5, y: 4, w: 5, h: 3 },
  ])
  assert.deepEqual(compareSize({ width: 300, height: 200 }), { width: 600, height: 400 })
  // A big photo is shrunk so the grid fits; the preview (scale 0.3) keeps the same proportions.
  const full = compareSize({ width: 4000, height: 3000 })
  assert.ok(full.width <= COMPARE_MAX_SIDE && full.height <= COMPARE_MAX_SIDE)
  const preview = compareSize({ width: 1200, height: 900 }, 0.3)
  assert.ok(Math.abs(preview.width / full.width - 0.3) < 0.01)
})

test('compare view: transform draws four copies with labels, apply simulates three of them', () => {
  const spec = colorBlindnessSimulator
  const values = specValues(spec, { view: 'compare' })
  const plan = spec.transform({ width: 40, height: 30 }, values, { scale: 1 })
  assert.deepEqual([plan.width, plan.height], [80, 60])
  const { ctx, calls } = recorder()
  const source = { width: 40, height: 30 }
  plan.draw(ctx, source)
  assert.deepEqual(calls.filter(c => c[0] === 'drawImage').map(c => c.slice(2)), [[0, 0, 40, 30], [40, 0, 40, 30], [0, 30, 40, 30], [40, 30, 40, 30]])
  assert.deepEqual(calls.filter(c => c[0] === 'fillText').map(c => c[1]), COMPARE_PANELS.map(p => p.label))
  const img = paint(80, 60, () => [220, 30, 30, 255])
  spec.apply(img, values, { scale: 1 })
  assert.deepEqual(pixel(img, 10, 10), [220, 30, 30, 255])
  for (const [x, y] of [[50, 10], [10, 40], [50, 40]]) assert.notDeepEqual(pixel(img, x, y), [220, 30, 30, 255])
  assert.equal(spec.output.suffix(values), '_color-vision')
})

test('single view keeps the size and simulates the chosen type', () => {
  const spec = colorBlindnessSimulator
  const values = specValues(spec, { type: 'tritanopia' })
  const plan = spec.transform({ width: 7, height: 5 }, values, { scale: 1 })
  assert.deepEqual([plan.width, plan.height], [7, 5])
  const img = image([[[40, 60, 220, 255]]])
  spec.apply(img, values, { scale: 1 })
  assert.deepEqual(pixel(img, 0, 0).slice(0, 3), one([40, 60, 220], 'tritanopia'))
  assert.equal(spec.output.suffix(values), '_tritanopia')
  assert.deepEqual(visibleOptions(spec, specValues(spec, { view: 'compare' })).map(o => o.key), ['view'])
  assert.ok(luma(1, 1, 1) > 0)
})
