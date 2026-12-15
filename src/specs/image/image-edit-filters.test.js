import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  blurImage, unsharpMask, sharpenImage, emboss, embossImage, edgeStrength, detectEdges, edgeDetection,
  pencilSketch, photoToSketch, LIGHTS,
} from './image-edit-filters.js'
import { blurImageData } from './image-edit-pixels.js'
import { specValues } from '../util.js'
import { image, solid, paint, pixel } from './image-edit-fixtures.js'

const grayRow = values => image([values.map(v => [v, v, v, 255])])
const reds = img => Array.from({ length: img.width }, (_, x) => pixel(img, x, 0)[0])

test('blur: the strength is scaled for previews of smaller copies', () => {
  const make = () => paint(9, 9, (x, y) => (x === 4 && y === 4 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  const preview = make()
  blurImage.apply(preview, specValues(blurImage, { radius: 4 }), { scale: 0.25, preview: true })
  const direct = blurImageData(make(), 1)
  assert.deepEqual([...preview.data], [...direct.data])
  const even = solid(5, 4, [30, 60, 90, 255])
  blurImage.apply(even, specValues(blurImage), { scale: 1 })
  assert.deepEqual(pixel(even, 0, 0), [30, 60, 90, 255])
})

test('unsharp mask: overshoot on both sides of an edge, smooth areas kept by the threshold', () => {
  // Blurred with sigma 1 the row reads 51, 59, 95, 155, 191, 199: each pixel moves away
  // from its blurred value by the same distance, unless that is under the threshold (3).
  const img = unsharpMask(grayRow([50, 50, 50, 200, 200, 200]), { amount: 1, sigma: 1, threshold: 3 })
  assert.deepEqual(reds(img), [50, 41, 5, 245, 209, 200])
  const loose = unsharpMask(grayRow([50, 50, 50, 200, 200, 200]), { amount: 1, sigma: 1, threshold: 0 })
  assert.equal(reds(loose)[0], 49) // a tiny difference far from the edge is sharpened too
  const flat = unsharpMask(solid(4, 4, [80, 90, 100, 77]), { amount: 3, sigma: 2 })
  assert.deepEqual(pixel(flat, 2, 2), [80, 90, 100, 77])
  const spec = grayRow([50, 50, 50, 200, 200, 200])
  sharpenImage.apply(spec, specValues(sharpenImage, { radius: 1 }), { scale: 1 })
  assert.deepEqual(reds(spec), [50, 41, 5, 245, 209, 200])
})

test('emboss: lit slopes turn bright, flat areas mid grey or unchanged', () => {
  const step = () => grayRow([0, 0, 0, 0, 255, 255, 255, 255])
  assert.deepEqual(reds(emboss(step(), { light: 'left', depth: 1, strength: 1.5 })), [128, 128, 128, 255, 255, 128, 128, 128])
  assert.deepEqual(reds(emboss(step(), { light: 'right', depth: 1, strength: 1.5 })), [128, 128, 128, 0, 0, 128, 128, 128])
  const flat = emboss(solid(3, 3, [10, 200, 30, 40]), { light: 'top-left', depth: 2 })
  assert.deepEqual(pixel(flat, 1, 1), [128, 128, 128, 40])
  const colour = emboss(solid(3, 3, [10, 200, 30, 255]), { style: 'color' })
  assert.deepEqual(pixel(colour, 1, 1), [10, 200, 30, 255])
  assert.equal(Object.keys(LIGHTS).length, 8)
  const spec = step()
  embossImage.apply(spec, specValues(embossImage, { light: 'left', depth: 2, strength: 150 }), { scale: 0.5 })
  assert.deepEqual(reds(spec), [128, 128, 128, 255, 255, 128, 128, 128])
})

test('edges: strongest at a step, nothing on flat ground', () => {
  const step = grayRow([0, 0, 0, 0, 255, 255, 255, 255])
  const strength = edgeStrength(step, 1)
  assert.ok(strength[3] > 200 && strength[4] > 200)
  assert.ok(strength[0] < 1 && strength[7] < 1)
  assert.ok(Math.abs(strength[2] - strength[5]) < 1e-3)
  const lines = detectEdges(grayRow([0, 0, 0, 0, 255, 255, 255, 255]), { half: 1, strength: 2, cutoff: 0.1 })
  const e = reds(lines)
  assert.deepEqual([e[0], e[3], e[4], e[7]], [0, 255, 255, 0])
  const drawing = detectEdges(solid(4, 4, [90, 90, 90, 200]), { style: 'black-on-white' })
  assert.deepEqual(pixel(drawing, 1, 1), [255, 255, 255, 200])
  // Orange (luma 197) against black is a strong edge, so the line keeps the full colour.
  const colour = detectEdges(image([[[255, 200, 0, 255], [255, 200, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]]]), { half: 1, strength: 4, cutoff: 0, style: 'color' })
  assert.deepEqual(pixel(colour, 1, 0), [255, 200, 0, 255])
  // Red alone is dark (luma 42), so the same step is a weaker, darker line.
  const red = detectEdges(image([[[200, 0, 0, 255], [200, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]]]), { half: 1, strength: 4, cutoff: 0, style: 'color' })
  assert.ok(pixel(red, 1, 0)[0] < 200 && pixel(red, 1, 0)[0] > 50)
})

test('edges: line width scales with the preview', () => {
  const make = () => paint(12, 6, x => (x < 6 ? [20, 20, 20, 255] : [230, 230, 230, 255]))
  const full = make()
  edgeDetection.apply(full, specValues(edgeDetection, { width: 2 }), { scale: 1 })
  const preview = make()
  edgeDetection.apply(preview, specValues(edgeDetection, { width: 4 }), { scale: 0.5 })
  assert.deepEqual([...preview.data], [...full.data])
})

test('pencil sketch: flat areas turn to paper, a dark line stays dark', () => {
  const flat = pencilSketch(solid(5, 5, [120, 60, 30, 255]), { width: 3 })
  assert.deepEqual(pixel(flat, 2, 2), [255, 255, 255, 255])
  const black = pencilSketch(solid(3, 3, [0, 0, 0, 255]), { width: 3 })
  assert.deepEqual(pixel(black, 1, 1), [255, 255, 255, 255])
  const line = pencilSketch(paint(9, 9, x => (x === 4 ? [0, 0, 0, 255] : [255, 255, 255, 128])), { width: 2 })
  assert.deepEqual(pixel(line, 4, 4), [0, 0, 0, 255])
  assert.deepEqual(pixel(line, 0, 4), [255, 255, 255, 128])
  // A coloured line is drawn in its own colour, mixed with paper as lightly as the grey sketch.
  const coloured = pencilSketch(paint(9, 9, x => (x === 4 ? [200, 20, 20, 255] : [255, 255, 255, 255])), { width: 2, color: true })
  const [r, g, b] = pixel(coloured, 4, 4)
  assert.ok(r > 150 && g < 100 && g === b, `${r}, ${g}, ${b}`)
  const gray = pencilSketch(paint(9, 9, x => (x === 4 ? [200, 20, 20, 255] : [255, 255, 255, 255])), { width: 2 })
  const s = pixel(gray, 4, 4)[0]
  // green = 255 - (255 - 20) × k, where k = 1 - s / 255 is the grey sketch's darkness
  assert.ok(Math.abs((255 - g) / 235 - (1 - s / 255)) < 0.01)
  assert.deepEqual(pixel(coloured, 0, 0), [255, 255, 255, 255])
})

test('every filter spec runs with its defaults, keeps alpha and names its files', () => {
  for (const spec of [blurImage, sharpenImage, embossImage, edgeDetection, photoToSketch]) {
    for (const scale of [1, 0.2]) {
      const img = paint(16, 12, (x, y) => [(x * 16) % 256, (y * 20) % 256, 90, x === 3 ? 0 : 255])
      spec.apply(img, specValues(spec), { scale, preview: scale < 1 })
      assert.equal(pixel(img, 3, 5)[3], 0, 'alpha is kept')
      assert.equal(pixel(img, 4, 5)[3], 255)
    }
    assert.equal(spec.output.type, 'keep')
    assert.match(spec.output.suffix, /^_[a-z]+$/)
  }
})
