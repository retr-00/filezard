import { test } from 'node:test'
import assert from 'node:assert/strict'
import { grayOf, toGrayscale, grayscale } from './image-edit-grayscale.js'
import { specValues } from '../util.js'

// A stand-in for the browser's ImageData: RGBA bytes plus size.
function image(pixels) {
  return { data: new Uint8ClampedArray(pixels.flat()), width: pixels.length, height: 1 }
}

test('gray levels by method', () => {
  assert.equal(Math.round(grayOf(255, 0, 0)), 54)
  assert.equal(Math.round(grayOf(0, 255, 0)), 182)
  assert.equal(Math.round(grayOf(0, 0, 255)), 18)
  assert.equal(Math.round(grayOf(255, 255, 255)), 255)
  assert.equal(grayOf(30, 60, 90, 'average'), 60)
  assert.equal(grayOf(30, 60, 90, 'lightness'), 60)
  assert.equal(grayOf(30, 60, 90, 'green'), 60)
})

test('full grayscale makes every channel equal and keeps alpha', () => {
  const img = toGrayscale(image([[255, 0, 0, 255], [10, 200, 30, 128], [0, 0, 0, 0]]))
  assert.deepEqual([...img.data], [54, 54, 54, 255, 147, 147, 147, 128, 0, 0, 0, 0])
})

test('strength blends with the original', () => {
  const half = toGrayscale(image([[255, 0, 0, 255]]), { amount: 50 })
  assert.deepEqual([...half.data], [155, 27, 27, 255])
  const none = toGrayscale(image([[1, 2, 3, 4]]), { amount: 0 })
  assert.deepEqual([...none.data], [1, 2, 3, 4])
})

test('the spec applies with its default options', () => {
  const img = image([[0, 255, 0, 255]])
  grayscale.apply(img, specValues(grayscale), { scale: 1 })
  assert.deepEqual([...img.data], [182, 182, 182, 255])
})
