import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  pixelate, pixelateImage, pixelArt, pixelArtMaker, pixelPalette, PIXEL_PALETTES, dotRadius, rgbToCmyk, halftone,
  halftoneGenerator, buildScreen, screenCoverage, vignette, vignetteEffect, filmGrain, filmGrainEffect, CMYK_ANGLES,
} from './image-edit-stylize.js'
import { blockAverages } from './image-edit-pixels.js'
import { specValues, visibleOptions } from '../util.js'
import { image, solid, paint, pixel } from './image-edit-fixtures.js'

const meanAndSpread = (img, channel = 0) => {
  const values = []
  for (let i = channel; i < img.data.length; i += 4) values.push(img.data[i])
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const spread = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length)
  return { mean, spread }
}

test('pixelate averages blocks, weighting colour by alpha', () => {
  const img = image([
    [[255, 0, 0, 255], [0, 0, 255, 0], [10, 20, 30, 255], [30, 40, 50, 255]],
    [[255, 0, 0, 255], [255, 0, 0, 255], [10, 20, 30, 255], [30, 40, 50, 255]],
  ])
  pixelate(img, 2)
  assert.deepEqual(pixel(img, 0, 0), [255, 0, 0, 191]) // (255 × 3 + 0) / 4 = 191.25
  assert.deepEqual(pixel(img, 1, 1), [255, 0, 0, 191])
  assert.deepEqual(pixel(img, 3, 0), [20, 30, 40, 255])
  const same = image([[[1, 2, 3, 4], [5, 6, 7, 8]]])
  pixelate(same, 1)
  assert.deepEqual([...same.data], [1, 2, 3, 4, 5, 6, 7, 8])
})

test('pixelate block size follows the preview scale, fractions included', () => {
  const make = () => paint(20, 10, (x, y) => [x * 12, y * 25, 100, 255])
  const preview = make()
  pixelateImage.apply(preview, specValues(pixelateImage, { size: 10 }), { scale: 0.25 })
  const direct = pixelate(make(), 2.5)
  assert.deepEqual([...preview.data], [...direct.data])
  assert.match(pixelateImage.notes, /Redact Image/)
})

test('pixel art: fixed palettes, crisp alpha and keeping every colour', () => {
  const gradient = () => paint(8, 4, (x, y) => [x * 32, x * 32, x * 32, y === 0 ? 100 : 255])
  const bw = pixelArt(gradient(), { size: 2, palette: 'bw' })
  for (let i = 0; i < bw.data.length; i += 4) {
    assert.ok(bw.data[i] === 0 || bw.data[i] === 255)
    assert.ok(bw.data[i + 3] === 0 || bw.data[i + 3] === 255)
  }
  // The top row is 100 alpha and the second row 255: their blocks average 177.5, so they stay solid.
  assert.equal(pixel(bw, 0, 0)[3], 255)
  const all = pixelArt(gradient(), { size: 2, palette: 'all', crisp: false })
  assert.deepEqual([...all.data], [...pixelate(gradient(), 2).data])
  assert.equal(PIXEL_PALETTES.retro16.length, 16)
  assert.deepEqual(visibleOptions(pixelArtMaker, specValues(pixelArtMaker, { palette: 'all' })).map(o => o.key), ['size', 'palette', 'crisp'])
})

test('pixel art: an automatic palette keeps the colours of a two-colour picture', () => {
  const img = paint(8, 8, x => (x < 4 ? [200, 30, 30, 255] : [20, 60, 220, 255]))
  const palette = pixelPalette('auto4', blockAverages(img, 2, 3))
  assert.deepEqual(palette.sort(), [[20, 60, 220], [200, 30, 30]].sort())
  pixelArt(img, { size: 2, palette: 'auto16' })
  assert.deepEqual(pixel(img, 0, 0), [200, 30, 30, 255])
  assert.deepEqual(pixel(img, 7, 7), [20, 60, 220, 255])
})

test('pixel art: dithering mixes black and white blocks for mid grey', () => {
  const gray = () => solid(16, 16, [128, 128, 128, 255])
  const flat = pixelArt(gray(), { size: 2, palette: 'bw' })
  const flatWhite = meanAndSpread(flat).mean
  assert.ok(flatWhite === 0 || flatWhite === 255) // every block rounds the same way
  const dithered = pixelArt(gray(), { size: 2, palette: 'bw', dither: true })
  const { mean } = meanAndSpread(dithered)
  assert.ok(mean > 90 && mean < 165, `mean ${mean}`)
  assert.deepEqual([...pixelArt(gray(), { size: 2, palette: 'bw', dither: true }).data], [...dithered.data])
})

test('halftone dot sizes cover the right share of each cell', () => {
  assert.equal(dotRadius(0), 0)
  assert.ok(Math.abs(dotRadius(Math.PI / 4) - 0.5) < 1e-12)
  assert.ok(Math.abs(dotRadius(1) - Math.SQRT1_2) < 1e-12)
  assert.ok(Math.abs(Math.PI * dotRadius(0.3) ** 2 - 0.3) < 1e-12)
  assert.deepEqual(rgbToCmyk(0, 255, 255), [1, 0, 0, 0])
  assert.deepEqual(rgbToCmyk(0, 0, 0), [0, 0, 0, 1])
  assert.deepEqual(rgbToCmyk(255, 255, 255), [0, 0, 0, 0])
  assert.deepEqual(CMYK_ANGLES, [15, 75, 0, 45])
})

test('halftone: black is all ink, white all paper, grey about half', () => {
  const black = halftone(solid(32, 32, [0, 0, 0, 255]), { cell: 8, angle: 45, ink: [0, 0, 0] })
  assert.equal(meanAndSpread(black).mean, 0)
  const white = halftone(solid(32, 32, [255, 255, 255, 255]), { cell: 8, angle: 30 })
  assert.equal(meanAndSpread(white).mean, 255)
  for (const angle of [0, 45]) {
    const gray = halftone(solid(64, 64, [128, 128, 128, 255]), { cell: 16, angle, ink: [0, 0, 0] })
    const inkShare = 1 - meanAndSpread(gray).mean / 255
    assert.ok(Math.abs(inkShare - (1 - 128 / 255)) < 0.03, `angle ${angle}: ${inkShare}`)
  }
})

test('halftone: CMYK prints pure inks and keeps alpha', () => {
  const cyan = halftone(solid(24, 24, [0, 255, 255, 200]), { cell: 6, style: 'cmyk' })
  assert.deepEqual(pixel(cyan, 11, 13), [0, 255, 255, 200])
  const red = halftone(solid(24, 24, [255, 0, 0, 255]), { cell: 6, style: 'cmyk' })
  assert.deepEqual(pixel(red, 5, 7), [255, 0, 0, 255])
  const colour = halftone(solid(24, 24, [40, 90, 200, 255]), { cell: 6, style: 'color', angle: 20 })
  const p = pixel(colour, 12, 12)
  assert.ok(p[2] >= p[0] && p[2] >= p[1], `${p}`) // dots in the picture's own blue
})

test('halftone: dots too small to draw become their average tone', () => {
  const tone = halftone(solid(4, 4, [128, 128, 128, 77]), { cell: 1.5, ink: [17, 17, 17] })
  assert.deepEqual(pixel(tone, 2, 2), [136, 136, 136, 77]) // 255 + (17 - 255) × (1 - 128 / 255)
  const preview = solid(4, 4, [128, 128, 128, 77])
  halftoneGenerator.apply(preview, specValues(halftoneGenerator, { size: 10 }), { scale: 0.1 })
  assert.deepEqual(pixel(preview, 2, 2), [136, 136, 136, 77])
})

test('screen coverage picks up a big neighbouring dot', () => {
  // A 2-cell screen at 0°: the left cell is black (full dot), the right one white.
  const screen = buildScreen(20, 10, 10, 0, x => (x < 10 ? 0.95 : 0))
  const hit = { cell: -1 }
  assert.equal(screenCoverage(screen, 5, 5, hit), 1)
  assert.equal(screenCoverage(screen, 15.5, 5.5, hit), 0)
  // Just past the left cell's edge, the big dot still covers the pixel.
  assert.ok(screenCoverage(screen, 10.5, 5.5, hit) > 0)
})

test('vignette darkens the corners and leaves the centre', () => {
  const img = vignette(solid(9, 9, [255, 255, 255, 255]), { amount: 1, size: 0.5, softness: 0.1 })
  assert.deepEqual(pixel(img, 4, 4), [255, 255, 255, 255])
  assert.deepEqual(pixel(img, 0, 0), [0, 0, 0, 255])
  const half = vignette(solid(9, 9, [255, 255, 255, 9]), { amount: 0.5, size: 0.5, softness: 0.1 })
  assert.deepEqual(pixel(half, 8, 8), [128, 128, 128, 9])
  const white = vignette(solid(9, 9, [0, 0, 0, 255]), { amount: 1, size: 0.5, softness: 0.1, color: [255, 255, 255], shape: 'circle' })
  assert.deepEqual(pixel(white, 0, 8), [255, 255, 255, 255])
  const none = vignetteEffect.apply(solid(3, 3, [5, 6, 7, 8]), specValues(vignetteEffect, { amount: 0 }))
  assert.deepEqual(pixel(none, 0, 0), [5, 6, 7, 8])
})

test('film grain: centred noise of the expected strength, repeatable, alpha kept', () => {
  const grain = filmGrain(solid(64, 64, [128, 128, 128, 200]), { amount: 1, size: 1.5 })
  const { mean, spread } = meanAndSpread(grain)
  assert.ok(Math.abs(mean - 128) < 4, `mean ${mean}`)
  assert.ok(spread > 15 && spread < 60, `spread ${spread}`)
  for (let i = 0; i < grain.data.length; i += 4) {
    assert.ok(grain.data[i] === grain.data[i + 1] && grain.data[i] === grain.data[i + 2], 'grey grain on grey')
    assert.equal(grain.data[i + 3], 200)
  }
  const again = filmGrain(solid(64, 64, [128, 128, 128, 200]), { amount: 1, size: 1.5 })
  assert.deepEqual([...again.data], [...grain.data])
  const colour = filmGrain(solid(16, 16, [128, 128, 128, 255]), { amount: 1, size: 1, color: true })
  let differs = 0
  for (let i = 0; i < colour.data.length; i += 4) if (colour.data[i] !== colour.data[i + 1]) differs++
  assert.ok(differs > 100)
  const none = filmGrain(solid(4, 4, [9, 9, 9, 9]), { amount: 0 })
  assert.deepEqual(pixel(none, 1, 1), [9, 9, 9, 9])
})

test('film grain smaller than a preview pixel is shown weaker, as it would average out', () => {
  const full = meanAndSpread(filmGrain(solid(64, 64, [128, 128, 128, 255]), { amount: 1, size: 1.5 }, 1)).spread
  const preview = meanAndSpread(filmGrain(solid(64, 64, [128, 128, 128, 255]), { amount: 1, size: 1.5 }, 0.1)).spread
  assert.ok(preview < full / 3, `${preview} vs ${full}`)
})

test('every stylize spec runs with its defaults, keeps alpha (or makes it crisp) and names its files', () => {
  for (const spec of [pixelateImage, pixelArtMaker, halftoneGenerator, vignetteEffect, filmGrainEffect]) {
    for (const scale of [1, 0.15]) {
      const img = paint(16, 12, (x, y) => [(x * 16) % 256, (y * 20) % 256, 90, 255])
      spec.apply(img, specValues(spec), { scale, preview: scale < 1 })
      assert.equal(img.data.length, 16 * 12 * 4)
    }
    assert.equal(spec.output.type, 'keep')
    assert.match(spec.output.suffix, /^_[a-z-]+$/)
  }
  for (const spec of [halftoneGenerator, vignetteEffect, filmGrainEffect]) {
    const img = paint(16, 12, (x, y) => [(x * 16) % 256, (y * 20) % 256, 90, x === 3 ? 0 : 255])
    spec.apply(img, specValues(spec), { scale: 1 })
    assert.equal(pixel(img, 3, 4)[3], 0)
  }
})
