import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  clampBox, boxFromPoints, scaleBox, hitBox, moveBox, centredBox, redactPixels, redactOutputType, REDACT_OPTIONS, REDACT_STYLES,
  REDACT_NOTES, PIXELATE_MAX_BLOCKS,
} from './image-edit-redact.js'
import { optionDefaults, visibleOptions } from '../util.js'
import { paint, pixel, solid } from './image-edit-fixtures.js'

test('boxes are whole pixels inside the image', () => {
  assert.deepEqual(clampBox({ x: 1.6, y: 2.2, w: 3, h: 1.5 }, 10, 10), { x: 1, y: 2, w: 4, h: 2 })
  assert.deepEqual(clampBox({ x: -5, y: 8, w: 8, h: 10 }, 10, 10), { x: 0, y: 8, w: 3, h: 2 })
  assert.deepEqual(clampBox({ x: 6, y: 6, w: -4, h: -2 }, 10, 10), { x: 2, y: 4, w: 4, h: 2 })
  assert.equal(clampBox({ x: 20, y: 0, w: 5, h: 5 }, 10, 10), null)
  assert.equal(clampBox({ x: 3, y: 3, w: 0, h: 5 }, 10, 10), null)
  assert.equal(clampBox(null, 10, 10), null)
})

test('drawing, hitting, moving and adding boxes', () => {
  assert.deepEqual(boxFromPoints({ x: 8, y: 1 }, { x: 2, y: 5 }, 10, 10), { x: 2, y: 1, w: 6, h: 4 })
  assert.deepEqual(scaleBox({ x: 10, y: 20, w: 30, h: 40 }, 0.5), { x: 5, y: 10, w: 15, h: 20 })
  const boxes = [{ x: 0, y: 0, w: 5, h: 5 }, { x: 3, y: 3, w: 5, h: 5 }]
  assert.equal(hitBox(boxes, 4, 4), 1) // the box drawn last is on top
  assert.equal(hitBox(boxes, 1, 1), 0)
  assert.equal(hitBox(boxes, 9, 9), -1)
  assert.deepEqual(moveBox({ id: 7, x: 2, y: 2, w: 4, h: 4 }, 10, -10, 10, 10), { id: 7, x: 6, y: 0, w: 4, h: 4 })
  assert.deepEqual(centredBox(90, 30), { x: 30, y: 10, w: 30, h: 10 })
})

test('solid boxes replace every covered pixel and are opaque', () => {
  const img = paint(6, 4, (x, y) => [x * 40, y * 60, 99, x === 3 ? 0 : 255])
  redactPixels(img, [{ x: 2, y: 1, w: 2, h: 2 }], { style: 'black' })
  assert.deepEqual(pixel(img, 2, 1), [0, 0, 0, 255])
  assert.deepEqual(pixel(img, 3, 2), [0, 0, 0, 255]) // was transparent: now covered too
  assert.deepEqual(pixel(img, 1, 1), [40, 60, 99, 255])
  assert.deepEqual(pixel(img, 4, 2), [160, 120, 99, 255])
  const white = redactPixels(solid(3, 3, [1, 2, 3, 255]), [{ x: 0, y: 0, w: 1, h: 1 }], { style: 'white' })
  assert.deepEqual(pixel(white, 0, 0), [255, 255, 255, 255])
  const coloured = redactPixels(solid(3, 3, [1, 2, 3, 255]), [{ x: 1, y: 1, w: 9, h: 9 }], { style: 'color', color: '#ff8800' })
  assert.deepEqual(pixel(coloured, 2, 2), [255, 136, 0, 255])
  assert.deepEqual(pixel(coloured, 0, 0), [1, 2, 3, 255])
})

test('pixelate averages blocks inside the box only', () => {
  const img = paint(4, 2, x => (x % 2 ? [200, 0, 0, 255] : [0, 0, 200, 255]))
  redactPixels(img, [{ x: 0, y: 0, w: 2, h: 2 }], { style: 'pixelate', block: 2 })
  assert.deepEqual(pixel(img, 0, 0), [100, 0, 100, 255])
  assert.deepEqual(pixel(img, 1, 1), [100, 0, 100, 255])
  assert.deepEqual(pixel(img, 2, 0), [0, 0, 200, 255])
  // Fractional block sizes (previews) still tile the box.
  const preview = paint(5, 1, x => [x * 50, 0, 0, 255])
  redactPixels(preview, [{ x: 0, y: 0, w: 5, h: 1 }], { style: 'pixelate', block: 2.5 })
  assert.deepEqual([0, 1, 2, 3, 4].map(x => pixel(preview, x, 0)[0]), [50, 50, 50, 175, 175])
})

test('pixelation never leaves more than six blocks across an area, so a big face keeps no detail', () => {
  const img = paint(60, 60, (x, y) => [x * 4, y * 4, 0, 255])
  redactPixels(img, [{ x: 0, y: 0, w: 60, h: 60 }], { style: 'pixelate', block: 6 })
  // Blocks are 10 px (60 ÷ 6), not the 6 px asked for: x 0-9 share one colour, x 10 starts the next.
  assert.deepEqual(pixel(img, 0, 0), [18, 18, 0, 255]) // the mean of 0, 4, … 36
  assert.deepEqual(pixel(img, 9, 9), [18, 18, 0, 255])
  assert.deepEqual(pixel(img, 10, 0), [58, 18, 0, 255])
  const across = new Set(Array.from({ length: 60 }, (_, x) => pixel(img, x, 0).join()))
  assert.equal(across.size, PIXELATE_MAX_BLOCKS)
  // A small area keeps the chosen block size; the preview (half size) tiles the same way.
  const small = paint(12, 12, x => [x * 20, 0, 0, 255])
  redactPixels(small, [{ x: 0, y: 0, w: 12, h: 12 }], { style: 'pixelate', block: 6 })
  assert.deepEqual([pixel(small, 5, 0)[0], pixel(small, 6, 0)[0]], [50, 170])
  const half = paint(30, 30, (x, y) => [x * 8, y * 8, 0, 255])
  redactPixels(half, [scaleBox({ x: 0, y: 0, w: 60, h: 60 }, 0.5)], { style: 'pixelate', block: 6 * 0.5 })
  assert.equal(new Set(Array.from({ length: 30 }, (_, x) => pixel(half, x, 0).join())).size, PIXELATE_MAX_BLOCKS)
  // The label and notes do not oversell pixelation.
  assert.match(REDACT_STYLES.find(s => s.value === 'pixelate').label, /never for text/)
  assert.ok(REDACT_NOTES.some(n => /may still recognise/.test(n)))
})

test('boxes outside the image are ignored; output keeps common formats', () => {
  const img = solid(2, 2, [5, 5, 5, 255])
  redactPixels(img, [{ x: 10, y: 10, w: 2, h: 2 }])
  assert.deepEqual(pixel(img, 1, 1), [5, 5, 5, 255])
  assert.equal(redactOutputType('image/jpeg'), 'image/jpeg')
  assert.equal(redactOutputType('image/gif'), 'image/png')
  assert.equal(redactOutputType(''), 'image/png')
})

test('options: colour and block size show only for their style', () => {
  const values = optionDefaults(REDACT_OPTIONS)
  assert.equal(values.style, 'black')
  const spec = { options: REDACT_OPTIONS }
  assert.deepEqual(visibleOptions(spec, { ...values, style: 'color' }).map(o => o.key), ['style', 'color'])
  assert.deepEqual(visibleOptions(spec, { ...values, style: 'pixelate' }).map(o => o.key), ['style', 'block'])
  assert.equal(REDACT_STYLES.length, 4)
})
