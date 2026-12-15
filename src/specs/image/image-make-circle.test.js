import { test } from 'node:test'
import assert from 'node:assert/strict'
import { circleCrop } from './image-make-circle.js'
import { profilePictureCropper } from '../social/image-resize.js'
import { specValues } from '../util.js'

test('the circle is fixed and its option is gone from the form', () => {
  assert.equal(circleCrop.fixed.shape, 'circle')
  assert.ok(!circleCrop.options.some(o => o.key === 'shape'))
  assert.ok(profilePictureCropper.options.some(o => o.key === 'shape'))
})

test('the output is a PNG named _circle at a profile size', () => {
  const values = specValues(circleCrop)
  assert.equal(values.shape, 'circle')
  assert.equal(circleCrop.output.type, 'image/png')
  assert.equal(circleCrop.output.suffix, '_circle')
  const plan = circleCrop.transform({ width: 640, height: 480 }, values, { scale: 1 })
  assert.equal(plan.width, 400)
  assert.equal(plan.height, 400)
  const large = circleCrop.transform({ width: 640, height: 480 }, specValues(circleCrop, { size: 'profile-800' }), { scale: 1 })
  assert.equal(large.width, 800)
})
