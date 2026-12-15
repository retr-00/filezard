import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampScale, turnedSize, fitScale, zoomAt, pixelAt, hexColour, stepZoom, MAX_SCALE } from './image-make-viewer.js'

const image = { width: 400, height: 200 }

test('fitting, with and without a turn', () => {
  assert.equal(fitScale(image, { width: 232, height: 1000 }), 0.5)
  assert.deepEqual(turnedSize(image, 90), { width: 200, height: 400 })
  assert.equal(fitScale(image, { width: 1000, height: 432 }, 90), 1)
  assert.equal(fitScale({ width: 16, height: 16 }, { width: 10032, height: 10032 }), MAX_SCALE)
  assert.equal(clampScale(0), 0.02)
})

test('zooming keeps the point under the pointer still', () => {
  const view = { scale: 1, x: 10, y: -5, rotation: 0 }
  const p = { x: 100, y: 50 }
  const before = pixelAt(view, image, p)
  const after = zoomAt(view, 2, p)
  assert.equal(after.scale, 2)
  assert.deepEqual(pixelAt(after, image, p), before)
  // Zooming at the centre of an unmoved picture does not move it.
  assert.deepEqual(zoomAt({ scale: 1, x: 0, y: 0 }, 4), { scale: 4, x: 0, y: 0 })
})

test('the pixel under the pointer follows moves and turns', () => {
  assert.deepEqual(pixelAt({ scale: 1, x: 0, y: 0, rotation: 0 }, image, { x: 0, y: 0 }), { x: 200, y: 100 })
  assert.deepEqual(pixelAt({ scale: 2, x: 0, y: 0, rotation: 0 }, image, { x: -399, y: -199 }), { x: 0, y: 0 })
  assert.equal(pixelAt({ scale: 1, x: 0, y: 0, rotation: 0 }, image, { x: 201, y: 0 }), null)
  // Turned a quarter clockwise, the top-left pixel is at the top right on screen.
  assert.deepEqual(pixelAt({ scale: 1, x: 0, y: 0, rotation: 90 }, image, { x: 99.5, y: -199.5 }), { x: 0, y: 0 })
  assert.deepEqual(pixelAt({ scale: 1, x: 0, y: 0, rotation: 180 }, image, { x: 199.5, y: 99.5 }), { x: 0, y: 0 })
  assert.deepEqual(pixelAt({ scale: 1, x: 0, y: 0, rotation: 270 }, image, { x: -99.5, y: 199.5 }), { x: 0, y: 0 })
})

test('colours and zoom steps', () => {
  assert.equal(hexColour(255, 128, 0), '#ff8000')
  assert.equal(stepZoom(1, 1), 1.5)
  assert.equal(stepZoom(1, -1), 0.667)
  assert.equal(stepZoom(0.7, 1), 1)
  assert.equal(stepZoom(64, 1), 64)
  assert.equal(stepZoom(0.02, -1), 0.02)
})
