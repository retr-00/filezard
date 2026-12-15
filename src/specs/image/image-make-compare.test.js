import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareImages, differencePicture, compareSize } from './image-make-compare.js'

const img = (w, h, fill) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let p = 0; p < w * h; p++) data.set(fill(p % w, Math.floor(p / w)), p * 4)
  return { data, width: w, height: h }
}

test('identical pictures', () => {
  const a = img(4, 3, () => [10, 20, 30, 255])
  const r = compareImages(a, img(4, 3, () => [10, 20, 30, 255]))
  assert.deepEqual(r, { total: 12, changed: 0, percent: 0, maxDelta: 0, meanDelta: 0, psnr: Infinity, identical: true, box: null })
})

test('changed pixels, their box and PSNR', () => {
  const a = img(4, 4, () => [0, 0, 0, 255])
  const b = img(4, 4, (x, y) => (x >= 1 && x <= 2 && y === 3 ? [0, 0, 51, 255] : [0, 0, 0, 255]))
  const r = compareImages(a, b)
  assert.equal(r.changed, 2)
  assert.equal(r.percent, 12.5)
  assert.equal(r.maxDelta, 51)
  assert.deepEqual(r.box, { x: 1, y: 3, w: 2, h: 1 })
  // MSE = 2 × 51² / (16 × 3)
  const mse = (2 * 51 * 51) / 48
  assert.ok(Math.abs(r.psnr - 10 * Math.log10((255 * 255) / mse)) < 1e-9)
  assert.equal(r.identical, false)
})

test('tolerance ignores small differences; opacity counts', () => {
  const a = img(2, 1, () => [100, 100, 100, 255])
  const b = img(2, 1, (x) => (x === 0 ? [103, 100, 100, 255] : [100, 100, 100, 0]))
  assert.equal(compareImages(a, b).changed, 2)
  assert.equal(compareImages(a, b, { tolerance: 5 }).changed, 1)
  assert.equal(compareImages(a, b, { tolerance: 255 }).changed, 0)
})

test('different sizes are refused', () => {
  assert.throws(() => compareImages(img(2, 2, () => [0, 0, 0, 0]), img(3, 2, () => [0, 0, 0, 0])), /same size/)
})

test('the difference picture marks changes and fades the rest', () => {
  const a = img(2, 1, () => [0, 0, 0, 255])
  const b = img(2, 1, (x) => (x === 1 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  const out = { data: new Uint8ClampedArray(8), width: 2, height: 1 }
  differencePicture(a, b, out, { highlight: [1, 2, 3] })
  assert.deepEqual([...out.data], [166, 166, 166, 255, 1, 2, 3, 255])
})

test('big pictures are compared at a smaller size', () => {
  assert.deepEqual(compareSize(4000, 3000), { width: 4000, height: 3000, scaled: false })
  const big = compareSize(8000, 6000)
  assert.equal(big.scaled, true)
  assert.ok(big.width * big.height <= 16_000_000)
  assert.equal(Math.round(big.width / big.height * 100), 133)
})
