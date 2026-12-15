import { test } from 'node:test'
import assert from 'node:assert/strict'
import { photoGeometry, drawPhoto, toneCurve, lookPixel, LOOKS, grainAt, sharpen, adjustPhoto, photoEditor } from './image-make-photo.js'
import { recordingContext } from './image-make-draw.js'
import { specValues } from '../util.js'

function image(pixels, width = pixels.length, height = 1) {
  return { data: new Uint8ClampedArray(pixels.flat()), width, height }
}

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps

test('quarter turns swap the sides; crops keep the largest area of the shape', () => {
  const g = photoGeometry({ width: 400, height: 200 }, specValues(photoEditor, { rotate: 90, aspect: '1:1' }))
  assert.equal(g.quarter, 1)
  assert.equal(g.rw, 200)
  assert.equal(g.rh, 400)
  assert.deepEqual(g.crop, { x: 0, y: 100, w: 200, h: 200 })
  assert.equal(g.width, 200)
  const wide = photoGeometry({ width: 400, height: 400 }, specValues(photoEditor, { aspect: '16:9', focusY: 0 }))
  assert.deepEqual(wide.crop, { x: 0, y: 0, w: 400, h: 225 })
  const zoomed = photoGeometry({ width: 400, height: 200 }, specValues(photoEditor, { cropZoom: 200, focusX: 100 }))
  assert.deepEqual(zoomed.crop, { x: 200, y: 50, w: 200, h: 100 })
})

test('straightening zooms just enough to hide the corners', () => {
  const g = photoGeometry({ width: 300, height: 200 }, specValues(photoEditor, { straighten: 10 }))
  const a = (10 * Math.PI) / 180
  assert.ok(close(g.zoom, Math.cos(a) + 1.5 * Math.sin(a)))
  assert.equal(g.width, 300)
  assert.equal(g.height, 200)
  // A corner of the frame, turned back into the picture, lands inside it.
  const x = 150 * Math.cos(a) + 100 * Math.sin(a)
  assert.ok(x <= 150 * g.zoom + 1e-9)
  assert.equal(photoGeometry({ width: 300, height: 200 }, specValues(photoEditor)).zoom, 1)
})

test('drawing applies crop, straighten, mirror and turn in that order', () => {
  const size = { width: 40, height: 20 }
  const g = photoGeometry(size, specValues(photoEditor, { rotate: 180, flipX: true, straighten: 5 }))
  const ctx = recordingContext()
  drawPhoto(ctx, 'SRC', size, g)
  const names = ctx.calls.filter(c => c[0] !== 'set').map(c => c[0])
  assert.deepEqual(names, ['save', 'translate', 'translate', 'rotate', 'scale', 'scale', 'rotate', 'drawImage', 'restore'])
  assert.deepEqual(ctx.calls.find(c => c[0] === 'drawImage'), ['drawImage', 'SRC', -20, -10, 40, 20])
  const scales = ctx.calls.filter(c => c[0] === 'scale')
  assert.deepEqual(scales[1].slice(1), [-1, 1])
})

test('tone curve: neutral is the identity, exposure doubles, ends stay put', () => {
  const flat = toneCurve({})
  for (const v of [0, 1, 64, 128, 200, 255]) assert.ok(close(flat[v], v, 1e-3))
  const brighter = toneCurve({ exposure: 50 })
  assert.ok(close(brighter[100], 200, 1e-3))
  assert.equal(brighter[200], 255)
  const shadows = toneCurve({ shadows: 100 })
  assert.equal(shadows[0], 0)
  assert.ok(close(shadows[255], 255, 1e-3))
  assert.ok(shadows[60] > 60 + 20)
  const contrast = toneCurve({ contrast: 50 })
  assert.ok(contrast[64] < 64 && contrast[192] > 192)
  const mid = toneCurve({ brightness: 100 })
  assert.equal(mid[0], 0)
  assert.ok(close(mid[255], 255, 1e-3))
  assert.ok(mid[128] > 170)
})

test('looks: black and white is neutral grey, sepia is warm, none changes nothing', () => {
  const [r, g, b] = lookPixel(LOOKS.bw, 200, 50, 50)
  assert.ok(close(r, g) && close(g, b))
  const [sr, , sb] = lookPixel(LOOKS.sepia, 128, 128, 128)
  assert.ok(sr > sb)
  assert.deepEqual(lookPixel(LOOKS.none, 1, 2, 3), [1, 2, 3])
})

test('grain is repeatable and spread over 0 to 1', () => {
  assert.equal(grainAt(10, 20), grainAt(10, 20))
  assert.notEqual(grainAt(10, 20), grainAt(11, 20))
  let sum = 0
  for (let i = 0; i < 1000; i++) {
    const v = grainAt(i, i * 7)
    assert.ok(v >= 0 && v < 1)
    sum += v
  }
  assert.ok(Math.abs(sum / 1000 - 0.5) < 0.05)
})

test('sharpening leaves flat areas alone and steepens edges', () => {
  const flat = image([[100, 100, 100, 255], [100, 100, 100, 255], [100, 100, 100, 255]])
  sharpen(flat, 1)
  assert.deepEqual([...flat.data], [100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255])
  const edge = image([[50, 50, 50, 255], [50, 50, 50, 255], [200, 200, 200, 255], [200, 200, 200, 255]])
  sharpen(edge, 1)
  assert.ok(edge.data[4] < 50)
  assert.ok(edge.data[8] > 200)
  assert.equal(edge.data[7], 255)
})

test('default settings leave every pixel as it was', () => {
  const img = image([[12, 34, 56, 255], [200, 100, 0, 128], [0, 0, 0, 0]])
  photoEditor.apply(img, specValues(photoEditor), { scale: 1 })
  assert.deepEqual([...img.data], [12, 34, 56, 255, 200, 100, 0, 128, 0, 0, 0, 0])
})

test('saturation −100 makes grey; warmth shifts red against blue; alpha is kept', () => {
  const grey = image([[200, 50, 50, 255]])
  adjustPhoto(grey, specValues(photoEditor, { saturation: -100 }))
  assert.equal(grey.data[0], grey.data[1])
  assert.equal(grey.data[1], grey.data[2])
  const warm = image([[100, 100, 100, 77]])
  adjustPhoto(warm, specValues(photoEditor, { warmth: 100 }))
  assert.deepEqual([...warm.data], [120, 100, 80, 77])
})

test('vignette darkens corners, not the centre', () => {
  const px = Array.from({ length: 9 }, () => [200, 200, 200, 255])
  const img = image(px, 3, 3)
  adjustPhoto(img, specValues(photoEditor, { vignette: 100 }))
  assert.equal(img.data[4 * 4], 200)
  assert.ok(img.data[0] < 100)
})

test('the spec turns the default 64 × 48 test image into the same size', () => {
  const plan = photoEditor.transform({ width: 64, height: 48 }, specValues(photoEditor), { scale: 1 })
  assert.equal(plan.width, 64)
  assert.equal(plan.height, 48)
  assert.equal(photoEditor.output.type(specValues(photoEditor)), 'keep')
  assert.equal(photoEditor.output.type(specValues(photoEditor, { format: 'webp' })), 'image/webp')
})
