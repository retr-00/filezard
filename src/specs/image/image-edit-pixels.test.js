import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  hexToRgb, rgbToHex, hexColor, isOpaque, lookupTable, applyTables, lumaMap, rgbToHslInto, hslToRgbInto,
  SRGB_TO_LINEAR, linearToSrgbByte, blurPlan, boxBlurLine, blurLine, blurMap, blurImageData,
  sampleMap, blockIndex, blockAverages, hash3, seededRandom, smoothstep,
} from './image-edit-pixels.js'
import { image } from './image-edit-fixtures.js'

test('hex colours', () => {
  assert.deepEqual(hexToRgb('#ff8000'), [255, 128, 0])
  assert.deepEqual(hexToRgb('0a0'), [0, 170, 0])
  assert.deepEqual(hexToRgb('nonsense', [1, 2, 3]), [1, 2, 3])
  assert.deepEqual(hexToRgb(undefined, [9, 9, 9]), [9, 9, 9])
  assert.equal(rgbToHex([255, 128.4, -3]), '#ff8000')
})

test('colour options: every colour the colour field sends is read, not only hex', () => {
  // The field accepts names, rgb(), hsl() and hex with alpha; the swatch drops the alpha.
  assert.deepEqual(hexToRgb('red', [1, 2, 3]), [255, 0, 0])
  assert.deepEqual(hexToRgb(' RebeccaPurple '), [102, 51, 153])
  assert.deepEqual(hexToRgb('rgb(0 0 255)'), [0, 0, 255])
  assert.deepEqual(hexToRgb('rgba(10, 20, 30, 0.5)'), [10, 20, 30])
  assert.deepEqual(hexToRgb('hsl(120 100% 25%)'), [0, 128, 0])
  assert.deepEqual(hexToRgb('#00ff0080'), [0, 255, 0])
  assert.deepEqual(hexToRgb('#f008'), [255, 0, 0])
  assert.deepEqual(hexToRgb('', [4, 5, 6]), [4, 5, 6])
})

test('colour options for a canvas: typed text that is not a colour gives the fallback', () => {
  assert.equal(hexColor('#00FF00'), '#00ff00')
  assert.equal(hexColor('abc'), '#aabbcc')
  assert.equal(hexColor('red'), '#ff0000')
  assert.equal(hexColor('rgb(0 0 255)'), '#0000ff')
  assert.equal(hexColor('#12'), '#ffffff') // half typed: white, not the canvas's default black
  assert.equal(hexColor(''), '#ffffff')
  assert.equal(hexColor(undefined, '#000000'), '#000000')
  assert.equal(hexColor('nonsense', 'also nonsense'), '#ffffff')
})

test('lookup tables and opacity', () => {
  const img = image([[[10, 20, 30, 40], [250, 0, 5, 255]]])
  assert.equal(isOpaque(img.data), false)
  applyTables(img, lookupTable(v => 255 - v))
  assert.deepEqual([...img.data], [245, 235, 225, 40, 5, 255, 250, 255])
  const red = lookupTable(() => 1)
  const none = lookupTable(v => v)
  applyTables(img, red, none, none)
  assert.deepEqual([...img.data], [1, 235, 225, 40, 1, 255, 250, 255])
  assert.equal(isOpaque(image([[[0, 0, 0, 255]]]).data), true)
})

test('luma map', () => {
  const map = lumaMap(image([[[255, 0, 0, 255], [255, 255, 255, 0]]]))
  assert.ok(Math.abs(map[0] - 54.213) < 1e-3)
  assert.ok(Math.abs(map[1] - 255) < 1e-3)
})

test('HSL round trip and known values', () => {
  const hsl = new Float64Array(3)
  const rgb = new Float64Array(3)
  assert.deepEqual([...rgbToHslInto(1, 0, 0, hsl)], [0, 1, 0.5])
  assert.deepEqual([...rgbToHslInto(0, 0, 1, hsl)], [240, 1, 0.5])
  assert.deepEqual([...rgbToHslInto(0.5, 0.5, 0.5, hsl)], [0, 0, 0.5])
  assert.deepEqual([...hslToRgbInto(120, 1, 0.5, rgb)], [0, 1, 0])
  assert.deepEqual([...hslToRgbInto(480, 1, 0.5, rgb)], [0, 1, 0]) // 480° wraps to 120°
  for (const [r, g, b] of [[0.2, 0.4, 0.6], [0.9, 0.1, 0.3], [0.05, 0.95, 0.5], [1, 1, 0]]) {
    rgbToHslInto(r, g, b, hsl)
    hslToRgbInto(hsl[0], hsl[1], hsl[2], rgb)
    assert.ok(Math.abs(rgb[0] - r) < 1e-9 && Math.abs(rgb[1] - g) < 1e-9 && Math.abs(rgb[2] - b) < 1e-9)
  }
})

test('sRGB and linear light', () => {
  assert.equal(SRGB_TO_LINEAR[0], 0)
  assert.equal(SRGB_TO_LINEAR[255], 1)
  assert.ok(Math.abs(SRGB_TO_LINEAR[128] - 0.2158605) < 1e-6)
  for (let v = 0; v < 256; v++) assert.equal(linearToSrgbByte(SRGB_TO_LINEAR[v]), v)
  assert.equal(linearToSrgbByte(-1), 0)
  assert.equal(linearToSrgbByte(2), 255)
  assert.equal(linearToSrgbByte(NaN), 0)
})

test('blur plans: exact kernels for small sigma, three boxes for large', () => {
  assert.equal(blurPlan(0), null)
  const small = blurPlan(1)
  assert.equal(small.radius, 3)
  assert.ok(Math.abs(small.kernel.reduce((a, b) => a + b, 0) - 1) < 1e-6)
  assert.ok(Math.abs(small.kernel[3] - 0.39905) < 1e-4) // 1 / (1 + 2(e^-0.5 + e^-2 + e^-4.5))
  const large = blurPlan(10)
  assert.equal(large.boxes.length, 3)
  // The three boxes have the variance of the Gaussian: sum of (w² - 1) / 12 = sigma².
  const variance = large.boxes.reduce((sum, r) => sum + ((2 * r + 1) ** 2 - 1) / 12, 0)
  assert.ok(Math.abs(variance - 100) < 12, `variance ${variance}`)
})

test('box blur repeats the end values and keeps the total away from the ends', () => {
  const src = new Float32Array([0, 0, 0, 9, 0, 0, 0])
  const dst = new Float32Array(7)
  boxBlurLine(src, dst, 7, 1)
  assert.deepEqual([...dst], [0, 0, 3, 3, 3, 0, 0])
  const edge = new Float32Array([6, 0, 0])
  boxBlurLine(edge, dst, 3, 1)
  assert.deepEqual([...dst.slice(0, 3)], [4, 2, 0]) // (6 + 6 + 0) / 3 at the left end
  boxBlurLine(new Float32Array([5, 7]), dst, 2, 10) // a radius longer than the line
  assert.ok(Math.abs(dst[0] - (5 * 11 + 7 * 10) / 21) < 1e-6)
})

test('a blurred line of one value stays that value', () => {
  for (const sigma of [0.4, 1, 3, 12]) {
    const line = new Float32Array(50).fill(77)
    blurLine(line, new Float32Array(50), 50, blurPlan(sigma))
    for (const v of line) assert.ok(Math.abs(v - 77) < 1e-3)
  }
})

test('blurMap spreads a point evenly in both directions', () => {
  const map = new Float32Array(15 * 15)
  map[7 * 15 + 7] = 1000
  blurMap(map, 15, 15, 1.5)
  const total = map.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(total - 1000) < 0.5)
  assert.ok(Math.abs(map[7 * 15 + 6] - map[7 * 15 + 8]) < 1e-3)
  assert.ok(Math.abs(map[6 * 15 + 7] - map[7 * 15 + 6]) < 1e-3)
  assert.ok(map[7 * 15 + 7] > map[7 * 15 + 8])
})

test('RGBA blur: an even image is unchanged, edges do not darken', () => {
  const img = image(Array.from({ length: 6 }, () => Array.from({ length: 8 }, () => [200, 100, 50, 255])))
  blurImageData(img, 4)
  for (let i = 0; i < img.data.length; i += 4) assert.deepEqual([...img.data.slice(i, i + 4)], [200, 100, 50, 255])
})

test('RGBA blur of a single bright pixel in a row matches the kernel', () => {
  const row = Array.from({ length: 21 }, (_, x) => (x === 10 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  const img = image([row])
  blurImageData(img, 1)
  assert.equal(img.data[10 * 4], 102) // 255 × 0.39905
  assert.equal(img.data[9 * 4], img.data[11 * 4])
  assert.equal(img.data[10 * 4 + 3], 255)
})

test('RGBA blur weighs colours by alpha and keeps alpha unless asked', () => {
  const pair = () => image([[[255, 0, 0, 255], [0, 0, 255, 0]]])
  const kept = blurImageData(pair(), 1)
  assert.deepEqual([...kept.data], [255, 0, 0, 255, 255, 0, 0, 0])
  const soft = blurImageData(pair(), 1, { blurAlpha: true })
  assert.deepEqual([...soft.data.slice(0, 3)], [255, 0, 0]) // still pure red: the clear pixel adds no blue
  assert.ok(soft.data[3] < 255 && soft.data[7] > 0)
})

test('RGBA blur keeps semi-transparent colours exact (no premultiplied rounding)', () => {
  const img = image(Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => [80, 90, 100, 77])))
  blurImageData(img, 2)
  for (let i = 0; i < img.data.length; i += 4) assert.deepEqual([...img.data.slice(i, i + 4)], [80, 90, 100, 77])
  blurImageData(img, 2, { blurAlpha: true })
  assert.deepEqual([...img.data.slice(0, 4)], [80, 90, 100, 77])
})

test('bilinear sampling with clamped edges', () => {
  const map = new Float32Array([0, 10, 20, 30]) // 2 × 2
  assert.equal(sampleMap(map, 2, 2, 0.5, 0.5), 0)
  assert.equal(sampleMap(map, 2, 2, 1, 0.5), 5)
  assert.equal(sampleMap(map, 2, 2, 1, 1), 15)
  assert.equal(sampleMap(map, 2, 2, -5, 9), 20)
})

test('block indexes with fractional sizes', () => {
  const { count, of, pixels } = blockIndex(5, 2)
  assert.equal(count, 3)
  assert.deepEqual([...of], [0, 0, 1, 1, 2])
  assert.deepEqual([...pixels], [2, 2, 1])
  assert.deepEqual([...blockIndex(5, 2.5).of], [0, 0, 0, 1, 1])
  assert.deepEqual([...blockIndex(3, 0.3).of], [0, 1, 2]) // sizes below 1 act as 1
})

test('block averages weigh colour by alpha', () => {
  const img = image([[[255, 0, 0, 255], [0, 0, 255, 0], [10, 20, 30, 255]]])
  const blocks = blockAverages(img, 2)
  assert.equal(blocks.cols, 2)
  assert.deepEqual([...blocks.values.slice(0, 3)], [255, 0, 0])
  assert.equal(blocks.alpha[0], 127.5)
  assert.deepEqual([...blocks.values.slice(3, 6)], [10, 20, 30])
  assert.equal(blocks.alpha[1], 255)
  const gray = blockAverages(img, 3, 1)
  assert.ok(Math.abs(gray.values[0] - (54.213 + 18.596) / 2) < 0.01) // luma of (10, 20, 30) is 18.596
})

test('hash and seeded random numbers are repeatable and spread out', () => {
  assert.equal(hash3(1, 2, 3), hash3(1, 2, 3))
  assert.notEqual(hash3(1, 2, 3), hash3(2, 1, 3))
  let sum = 0
  for (let i = 0; i < 10000; i++) {
    const v = hash3(i % 100, Math.floor(i / 100))
    assert.ok(v >= 0 && v < 1)
    sum += v
  }
  assert.ok(Math.abs(sum / 10000 - 0.5) < 0.02)
  const a = seededRandom(42)
  const b = seededRandom(42)
  for (let i = 0; i < 5; i++) assert.equal(a(), b())
})

test('smoothstep', () => {
  assert.equal(smoothstep(0.2, 0.4, 0.1), 0)
  assert.equal(smoothstep(0.2, 0.4, 0.5), 1)
  assert.ok(Math.abs(smoothstep(0.2, 0.4, 0.3) - 0.5) < 1e-12)
  assert.ok(Math.abs(smoothstep(0, 1, 0.25) - 0.15625) < 1e-12) // 0.25² × (3 - 0.5)
  assert.equal(smoothstep(0.3, 0.3, 0.29), 0)
  assert.equal(smoothstep(0.3, 0.3, 0.3), 1)
})
