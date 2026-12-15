import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dragRect, isTiny, outputSize, pixelBox, overlaps } from './pdf-convert-region.js'

const page = { width: 595, height: 842 }

test('drags become rectangles inside the page, whichever way they go', () => {
  assert.deepEqual(dragRect({ x: 100, y: 200 }, { x: 50, y: 120 }, page), { x: 50, y: 120, width: 50, height: 80 })
  assert.deepEqual(dragRect({ x: -20, y: -5 }, { x: 700, y: 900 }, page), { x: 0, y: 0, width: 595, height: 842 })
  assert.equal(isTiny(dragRect({ x: 10, y: 10 }, { x: 11, y: 30 }, page)), true)
  assert.equal(isTiny({ x: 0, y: 0, width: 10, height: 10 }), false)
  assert.equal(isTiny(null), true)
})

test('output size follows the resolution and stays within browser limits', () => {
  assert.deepEqual(outputSize({ width: 595, height: 842 }, 72), { scale: 1, width: 595, height: 842, capped: false })
  const a4at300 = outputSize({ width: 595.28, height: 841.89 }, 300)
  assert.equal(a4at300.width, 2480)
  assert.equal(a4at300.height, 3508)
  assert.equal(a4at300.capped, false)
  const huge = outputSize({ width: 2384, height: 3370 }, 600)
  assert.equal(huge.capped, true)
  assert.ok(huge.width * huge.height <= 16_000_000 + 10000)
  const strip = outputSize({ width: 14400, height: 20 }, 300)
  assert.ok(strip.width <= 16384)
})

test('pixel boxes grow outwards so no partly covered pixel is missed', () => {
  assert.deepEqual(pixelBox({ x: 10.2, y: 20.7, width: 5, height: 5 }, 2), { x: 20, y: 41, width: 11, height: 11 })
  assert.deepEqual(pixelBox({ x: 10, y: 10, width: 10, height: 10 }, 1, 2), { x: 8, y: 8, width: 14, height: 14 })
  assert.deepEqual(pixelBox({ x: -5, y: -5, width: 20, height: 20 }, 1, 0, { width: 10, height: 10 }), { x: 0, y: 0, width: 10, height: 10 })
})

test('overlap', () => {
  assert.equal(overlaps({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }), true)
  assert.equal(overlaps({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 10, height: 10 }), false)
})
