import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  sepia, sepiaFilter, invert, invertImage, posterizeTable, posterizeImage, lumaHistogram, otsuLevel, threshold,
  thresholdImage, solarizeTable, solarizeImage, gammaTable, gammaCorrection, shiftHue, hueShift, tint, colorizeImage,
  duotone, duotoneGenerator, DUOTONES,
} from './image-edit-color.js'
import { applyTables } from './image-edit-pixels.js'
import { specValues, visibleOptions } from '../util.js'
import { image, pixel } from './image-edit-fixtures.js'

const row = (...pixels) => image([pixels])

test('sepia uses the CSS sepia() matrix and blends by strength', () => {
  const img = sepia(row([255, 255, 255, 255], [100, 100, 100, 128], [0, 0, 0, 0]))
  assert.deepEqual([...img.data], [255, 255, 239, 255, 135, 120, 94, 128, 0, 0, 0, 0])
  const half = sepia(row([200, 100, 50, 255]), { amount: 0.5 })
  assert.deepEqual([...half.data], [182, 123, 82, 255])
  const none = sepia(row([1, 2, 3, 4]), { amount: 0 })
  assert.deepEqual([...none.data], [1, 2, 3, 4])
})

test('the faded look lifts black and keeps white', () => {
  const img = sepia(row([0, 0, 0, 255], [255, 255, 255, 255]), { amount: 1, fade: 1 })
  assert.deepEqual(pixel(img, 0, 0), [89, 89, 89, 255])
  assert.deepEqual(pixel(img, 1, 0), [255, 255, 245, 255])
})

test('invert: photo negative and lightness only', () => {
  assert.deepEqual([...invert(row([10, 200, 255, 128])).data], [245, 55, 0, 128])
  const light = invert(row([255, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 7], [255, 128, 128, 255]), { mode: 'lightness' })
  assert.deepEqual(pixel(light, 0, 0), [255, 0, 0, 255]) // pure red is already at middle lightness
  assert.deepEqual(pixel(light, 1, 0), [0, 0, 0, 255])
  assert.deepEqual(pixel(light, 2, 0), [255, 255, 255, 7])
  assert.deepEqual(pixel(light, 3, 0), [127, 0, 0, 255]) // light pink becomes dark red
})

test('posterize to evenly spaced levels', () => {
  const two = posterizeTable(2)
  assert.deepEqual([two[0], two[127], two[128], two[255]], [0, 0, 255, 255])
  const four = posterizeTable(4)
  assert.deepEqual([four[0], four[100], four[200], four[255]], [0, 85, 170, 255])
  const img = row([100, 200, 30, 99])
  posterizeImage.apply(img, specValues(posterizeImage))
  assert.deepEqual([...img.data], [85, 170, 0, 99])
})

test("Otsu's level splits two groups in the middle of the gap", () => {
  const hist = new Float64Array(256)
  hist[50] = 10
  hist[200] = 10
  assert.equal(otsuLevel(hist), 126)
  const uneven = new Float64Array(256)
  uneven[10] = 1
  uneven[20] = 1
  uneven[200] = 2
  assert.equal(otsuLevel(uneven), 111)
  assert.equal(otsuLevel(new Float64Array(256)), 128)
  const flat = new Float64Array(256)
  flat[90] = 5
  assert.equal(otsuLevel(flat), 128)
})

test('threshold: fixed level, colours and the automatic level', () => {
  const img = threshold(row([120, 120, 120, 255], [140, 140, 140, 200]), { level: 128, dark: [10, 20, 30], light: [250, 240, 230] })
  assert.deepEqual([...img.data], [10, 20, 30, 255, 250, 240, 230, 200])
  // Transparent pixels do not count towards the automatic level.
  const auto = row([50, 50, 50, 255], [200, 200, 200, 255], [255, 255, 255, 0], [255, 255, 255, 0])
  assert.equal(lumaHistogram(auto)[255], 0)
  thresholdImage.apply(auto, specValues(thresholdImage, { auto: true }))
  assert.deepEqual(pixel(auto, 0, 0), [0, 0, 0, 255])
  assert.deepEqual(pixel(auto, 1, 0), [255, 255, 255, 255])
  assert.deepEqual(visibleOptions(thresholdImage, specValues(thresholdImage, { auto: true })).map(o => o.key), ['auto', 'dark', 'light'])
  // The colour fields also send names and rgb(): they are used, not replaced by black and white.
  const named = row([20, 20, 20, 255], [230, 230, 230, 255])
  thresholdImage.apply(named, specValues(thresholdImage, { dark: 'red', light: 'rgb(0 0 255)' }))
  assert.deepEqual([...named.data], [255, 0, 0, 255, 0, 0, 255, 255])
})

test('threshold: an exact grey at the level counts as light, one step darker as dark', () => {
  // Floating point puts the luma of 62 greys a hair under their own value (grey 5 gives 4.999…).
  for (let v = 1; v < 256; v++) {
    const img = threshold(row([v, v, v, 255], [v - 1, v - 1, v - 1, 255]), { level: v })
    assert.deepEqual(pixel(img, 0, 0), [255, 255, 255, 255], `grey ${v} at level ${v}`)
    assert.deepEqual(pixel(img, 1, 0), [0, 0, 0, 255], `grey ${v - 1} at level ${v}`)
  }
  // The automatic level splits where Otsu's histogram (rounded luma) put the line:
  // pure red has luma 54.2 (bin 54), so a split at 54 makes it light.
  const hist = new Float64Array(256)
  hist[54] = 1
  hist[20] = 1
  const level = otsuLevel(hist)
  assert.ok(level > 20 && level <= 54, `level ${level}`)
  const red = threshold(row([255, 0, 0, 255]), { level: 54 })
  assert.deepEqual(pixel(red, 0, 0), [255, 255, 255, 255])
})

test('solarize inverts only the bright tones', () => {
  const t = solarizeTable(128)
  assert.deepEqual([t[100], t[128], t[129], t[200], t[255]], [100, 128, 126, 55, 0])
  const img = row([100, 200, 255, 9])
  solarizeImage.apply(img, specValues(solarizeImage))
  assert.deepEqual([...img.data], [100, 55, 0, 9])
})

test('gamma brightens or darkens midtones and leaves black and white alone', () => {
  const g2 = gammaTable(2)
  assert.deepEqual([g2[0], g2[64], g2[255]], [0, 128, 255])
  const half = gammaTable(0.5)
  assert.deepEqual([half[0], half[128], half[255]], [0, 64, 255])
  assert.equal(applyTables(row([7, 8, 9, 10]), gammaTable(1)).data[1], 8)
  const red = row([64, 64, 64, 255])
  gammaCorrection.apply(red, specValues(gammaCorrection, { gamma: 2, channel: 'red' }))
  assert.deepEqual([...red.data], [128, 64, 64, 255])
})

test('hue shift turns colours around the wheel and keeps greys', () => {
  const img = shiftHue(row([255, 0, 0, 255], [0, 255, 0, 255], [90, 90, 90, 255]), { degrees: 120 })
  assert.deepEqual([...img.data], [0, 255, 0, 255, 0, 0, 255, 255, 90, 90, 90, 255])
  const back = shiftHue(row([255, 0, 0, 255]), { degrees: -120 })
  assert.deepEqual(pixel(back, 0, 0), [0, 0, 255, 255])
  const gray = shiftHue(row([255, 0, 0, 255]), { degrees: 0, saturation: 0 })
  assert.deepEqual(pixel(gray, 0, 0), [128, 128, 128, 255])
  const spec = row([255, 0, 0, 255])
  hueShift.apply(spec, specValues(hueShift, { degrees: -120 }))
  assert.deepEqual(pixel(spec, 0, 0), [0, 0, 255, 255])
  // The slider stops at 180°, so a typed 240° is clamped to 180° (red becomes cyan).
  const clamped = row([255, 0, 0, 255])
  hueShift.apply(clamped, specValues(hueShift, { degrees: 240 }))
  assert.deepEqual(pixel(clamped, 0, 0), [0, 255, 255, 255])
})

test('tint keeps brightness and takes the hue of the chosen colour', () => {
  const img = tint(row([128, 128, 128, 255], [0, 0, 0, 255], [255, 255, 255, 3]), { color: [255, 0, 0], amount: 1 })
  assert.deepEqual([...img.data], [255, 1, 1, 255, 0, 0, 0, 255, 255, 255, 255, 3])
  assert.deepEqual([...tint(row([10, 20, 30, 40]), { color: [0, 0, 255], amount: 0 }).data], [10, 20, 30, 40])
  assert.match(colorizeImage.notes, /does not/)
})

test('duotone maps dark to the shadow colour and light to the highlight colour', () => {
  const opts = { dark: [0, 0, 100], light: [200, 100, 0] }
  const img = duotone(row([0, 0, 0, 255], [255, 255, 255, 255], [51, 51, 51, 10]), opts)
  assert.deepEqual([...img.data], [0, 0, 100, 255, 200, 100, 0, 255, 40, 20, 80, 10])
  const punchy = duotone(row([51, 51, 51, 255]), { ...opts, contrast: 1 })
  assert.deepEqual(pixel(punchy, 0, 0), [0, 0, 100, 255])
  const preset = row([0, 0, 0, 255])
  duotoneGenerator.apply(preset, specValues(duotoneGenerator))
  assert.deepEqual(pixel(preset, 0, 0), [27, 42, 74, 255]) // #1b2a4a
  const custom = row([255, 255, 255, 255])
  duotoneGenerator.apply(custom, specValues(duotoneGenerator, { palette: 'custom', light: '#00ff00' }))
  assert.deepEqual(pixel(custom, 0, 0), [0, 255, 0, 255])
  assert.equal(new Set(DUOTONES.map(d => d.value)).size, DUOTONES.length)
})

test('every colour spec runs with its defaults and names its files', () => {
  for (const spec of [sepiaFilter, invertImage, posterizeImage, thresholdImage, solarizeImage, gammaCorrection, hueShift, colorizeImage, duotoneGenerator]) {
    const img = row([12, 34, 56, 255], [200, 150, 100, 0])
    spec.apply(img, specValues(spec), { scale: 1, preview: false })
    assert.equal(img.data[7], 0, 'alpha is kept')
    assert.equal(spec.output.type, 'keep')
    assert.match(spec.output.suffix, /^_[a-z]+$/)
  }
})
