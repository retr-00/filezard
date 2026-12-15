import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colorHistogram, kmeansPalette, nearestIndex, paletteToLab, toLab, fromLab } from './image-edit-quantize.js'

test('the histogram keeps exact mean colours and weights', () => {
  const hist = colorHistogram()
  hist.add(255, 0, 0, 3)
  hist.add(0, 0, 255)
  hist.add(1, 2, 3, 0) // zero weight is ignored
  hist.add(250, 4, 2) // the same bin as pure red, so it is averaged in
  const points = hist.points()
  assert.equal(points.length, 2)
  const red = points.find(p => p.r > 200)
  assert.equal(red.weight, 4)
  assert.deepEqual([red.r, red.g, red.b], [(255 * 3 + 250) / 4, 1, 0.5])
  assert.deepEqual(points.find(p => p.b > 200), { r: 0, g: 0, b: 255, weight: 1 })
})

test('OKLab round trip (the published matrices have 10 decimals, so within 0.001 of a level)', () => {
  for (const c of [[255, 0, 0], [12, 200, 99], [128, 128, 128], [0, 0, 0], [255, 255, 255]]) {
    const back = fromLab(...toLab(...c))
    back.forEach((v, i) => assert.ok(Math.abs(v - c[i]) < 1e-3, `${c} → ${back}`))
  }
})

test('k-means returns the exact colours when there are as many as asked', () => {
  const palette = kmeansPalette([{ r: 0, g: 0, b: 255, weight: 1 }, { r: 255, g: 0, b: 0, weight: 3 }], 2)
  assert.deepEqual(palette.map(({ r, g, b }) => [r, g, b]), [[255, 0, 0], [0, 0, 255]])
  assert.deepEqual(palette.map(p => p.share), [0.75, 0.25])
  // Asking for more colours than exist returns what there is.
  assert.equal(kmeansPalette([{ r: 9, g: 9, b: 9, weight: 2 }], 8).length, 1)
  assert.deepEqual(kmeansPalette([], 4), [])
  assert.deepEqual(kmeansPalette([{ r: 1, g: 1, b: 1, weight: 0 }], 4), [])
})

test('k-means finds three groups of similar colours, the same way every time', () => {
  const points = []
  for (let i = 0; i < 20; i++) {
    points.push({ r: 230 + (i % 5), g: 20 + (i % 3), b: 30, weight: 1 + (i % 4) })
    points.push({ r: 20, g: 180 + (i % 7), b: 40 + (i % 2), weight: 2 })
    points.push({ r: 30 + (i % 4), g: 40, b: 200 + (i % 6), weight: 1 })
  }
  const palette = kmeansPalette(points, 3)
  assert.equal(palette.length, 3)
  const near = (c, r, g, b) => Math.abs(c.r - r) < 12 && Math.abs(c.g - g) < 12 && Math.abs(c.b - b) < 12
  assert.ok(palette.some(c => near(c, 232, 21, 30)), JSON.stringify(palette))
  assert.ok(palette.some(c => near(c, 20, 183, 40)), JSON.stringify(palette))
  assert.ok(palette.some(c => near(c, 31, 40, 202)), JSON.stringify(palette))
  assert.ok(Math.abs(palette.reduce((s, c) => s + c.share, 0) - 1) < 1e-9)
  assert.deepEqual(kmeansPalette(points, 3), palette)
})

test('nearest palette colour', () => {
  const lab = paletteToLab([[0, 0, 0], [255, 255, 255], [255, 0, 0]])
  assert.equal(nearestIndex(lab, ...toLab(20, 20, 20)), 0)
  assert.equal(nearestIndex(lab, ...toLab(230, 240, 235)), 1)
  assert.equal(nearestIndex(lab, ...toLab(200, 30, 40)), 2)
})
