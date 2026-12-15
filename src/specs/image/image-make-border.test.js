import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lengthPx, borderWidths, borderPlan, drawBorder, cornerRadii, imageBorder, roundCorners } from './image-make-border.js'
import { recordingContext } from './image-make-draw.js'
import { specValues } from '../util.js'

const size = { width: 400, height: 200 }

test('lengths follow the preview scale in pixels and the image in percent', () => {
  assert.equal(lengthPx(40, 'px', size, 1), 40)
  assert.equal(lengthPx(40, 'px', size, 0.25), 10)
  assert.equal(lengthPx(10, 'percent', size, 0.25), 20)
  assert.equal(lengthPx(80, 'percent', size), 100) // capped at 50 %
})

test('border widths for even, custom and instant-photo borders', () => {
  assert.deepEqual(borderWidths(size, specValues(imageBorder)), { top: 40, right: 40, bottom: 40, left: 40 })
  assert.deepEqual(borderWidths(size, specValues(imageBorder, { style: 'print', size: 20 })), { top: 20, right: 20, bottom: 70, left: 20 })
  assert.deepEqual(
    borderWidths(size, specValues(imageBorder, { sides: 'custom', top: 1, right: 2, bottom: 3, left: 4 })),
    { top: 1, right: 2, bottom: 3, left: 4 },
  )
  assert.deepEqual(borderWidths(size, specValues(imageBorder, { unit: 'percent', percent: 5 })), { top: 10, right: 10, bottom: 10, left: 10 })
  // The preview of a large image is drawn at a quarter size: borders shrink with it.
  assert.deepEqual(borderWidths(size, specValues(imageBorder, { size: 40 }), 0.25), { top: 10, right: 10, bottom: 10, left: 10 })
})

test('border plan: size, image position and concentric corners', () => {
  const plan = borderPlan(size, specValues(imageBorder, { size: 10, radius: 10 }))
  assert.equal(plan.width, 420)
  assert.equal(plan.height, 220)
  assert.deepEqual(plan.image, { x: 10, y: 10, w: 400, h: 200 })
  assert.equal(plan.outer, 22)
  assert.deepEqual(plan.inner, [12, 12, 12, 12])
  const square = borderPlan(size, specValues(imageBorder, { size: 10 }))
  assert.equal(square.outer, 0)
  assert.deepEqual(square.inner, [0, 0, 0, 0])
})

test('drawing a rounded border clips twice and draws the picture in place', () => {
  const plan = borderPlan(size, specValues(imageBorder, { size: 10, radius: 10, color: '#ff0000' }))
  const ctx = recordingContext()
  drawBorder(ctx, 'SOURCE', plan, '#ff0000')
  assert.equal(ctx.calls.filter(c => c[0] === 'clip').length, 2)
  assert.deepEqual(ctx.calls.find(c => c[0] === 'drawImage'), ['drawImage', 'SOURCE', 10, 10, 400, 200])
})

test('the border spec transforms with its defaults and keeps the format unless rounded', () => {
  const values = specValues(imageBorder)
  const plan = imageBorder.transform({ width: 64, height: 48 }, values, { scale: 1 })
  assert.equal(plan.width, 144)
  assert.equal(plan.height, 128)
  assert.equal(imageBorder.output.type(values), 'keep')
  assert.equal(imageBorder.output.type({ ...values, radius: 5 }), 'image/png')
})

test('corner radii by corner set, unit and fit', () => {
  const v = specValues(roundCorners)
  assert.deepEqual(cornerRadii(size, v), [40, 40, 40, 40])
  assert.deepEqual(cornerRadii(size, { ...v, corners: 'top', radius: 20 }), [20, 20, 0, 0])
  assert.deepEqual(cornerRadii(size, { ...v, corners: 'bl', radius: 20 }), [0, 0, 0, 20])
  assert.deepEqual(cornerRadii(size, { ...v, unit: 'percent', percent: 50 }), [100, 100, 100, 100])
  assert.deepEqual(cornerRadii(size, { ...v, radius: 500 }), [100, 100, 100, 100])
  assert.deepEqual(cornerRadii(size, { ...v, radius: 40 }, 0.5), [20, 20, 20, 20])
})

test('round corners: PNG by default, JPEG fills the corners', () => {
  const v = specValues(roundCorners)
  assert.equal(roundCorners.output.type(v), 'image/png')
  const ctx = recordingContext()
  roundCorners.transform({ width: 64, height: 48 }, { ...v, format: 'jpeg', fill: '#00ff00' }).draw(ctx, 'SRC')
  assert.deepEqual(ctx.calls[1], ['set', 'fillStyle', '#00ff00'])
  assert.equal(roundCorners.output.type({ ...v, format: 'jpeg' }), 'image/jpeg')
  const png = recordingContext()
  roundCorners.transform({ width: 64, height: 48 }, v).draw(png, 'SRC')
  assert.ok(!png.calls.some(c => c[0] === 'fillRect'))
})
