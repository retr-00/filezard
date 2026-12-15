import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  whiteDistance, ramp, edgeConnected, removeWhite, removeWhiteBackground, chromaB, chromaR, detectKeyColor, dominantChannel,
  keyDistance, chromaKey, greenScreenRemover, SCREENS, autoKeyColor, isScreenColor,
} from './image-edit-keying.js'
import { specValues, visibleOptions } from '../util.js'
import { image, solid, paint, pixel } from './image-edit-fixtures.js'

test('distance from white and the opacity ramp', () => {
  assert.equal(whiteDistance(255, 255, 255), 0)
  assert.equal(whiteDistance(255, 0, 255), 1)
  assert.equal(whiteDistance(200, 230, 250), 55 / 255)
  assert.equal(ramp(0.1, 0.2, 0.4), 0)
  assert.equal(ramp(0.5, 0.2, 0.4), 1)
  assert.ok(Math.abs(ramp(0.3, 0.2, 0.4) - 0.5) < 1e-12)
  assert.equal(ramp(0.2, 0.2, 0.2), 0)
  assert.equal(ramp(0.21, 0.2, 0.2), 1)
})

test('white vanishes, dark stays, light grey turns partly clear with its colour un-mixed', () => {
  const opts = { tolerance: 0.05, softness: 0.3 }
  const img = removeWhite(image([[[255, 255, 255, 255], [0, 0, 0, 255], [200, 200, 200, 255], [250, 252, 255, 128]]]), opts)
  assert.equal(pixel(img, 0, 0)[3], 0)
  assert.deepEqual(pixel(img, 1, 0), [0, 0, 0, 255])
  // distance 55/255 = 0.2157 → opacity (0.2157 − 0.05) / 0.3 = 0.552; colour 255 − 55 / 0.552 = 155.4
  assert.deepEqual(pixel(img, 2, 0), [155, 155, 155, 141])
  assert.equal(pixel(img, 3, 0)[3], 0)
  // Over white, the un-mixed colour gives back the original grey.
  const [c, , , a] = pixel(img, 2, 0)
  assert.ok(Math.abs((c * a + 255 * (255 - a)) / 255 - 200) < 1)
  const plain = removeWhite(image([[[200, 200, 200, 255]]]), { ...opts, cleanEdges: false })
  assert.deepEqual(pixel(plain, 0, 0), [200, 200, 200, 141])
})

test('only white touching the border goes when asked', () => {
  // A white frame, a black ring, and a white centre the ring encloses.
  const make = () => paint(7, 7, (x, y) => {
    const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3))
    return ring === 2 ? [0, 0, 0, 255] : [255, 255, 255, 255]
  })
  const mask = edgeConnected(make(), 0.1)
  assert.equal(mask[0], 1)
  assert.equal(mask[3 * 7 + 3], 0)
  const kept = removeWhite(make(), { tolerance: 0.1, softness: 0.1, connected: true })
  assert.equal(pixel(kept, 0, 0)[3], 0)
  assert.equal(pixel(kept, 3, 3)[3], 255)
  assert.equal(pixel(kept, 1, 1)[3], 255) // the ring
  const all = removeWhite(make(), { tolerance: 0.1, softness: 0.1 })
  assert.equal(pixel(all, 3, 3)[3], 0)
})

test('the white-background spec saves PNG and runs with its defaults', () => {
  const img = image([[[255, 255, 255, 255], [10, 20, 30, 255]]])
  removeWhiteBackground.apply(img, specValues(removeWhiteBackground), { scale: 1 })
  assert.equal(pixel(img, 0, 0)[3], 0)
  assert.deepEqual(pixel(img, 1, 0), [10, 20, 30, 255])
  assert.equal(removeWhiteBackground.output.type, 'image/png')
})

test('chroma ignores brightness and keying colours are detected from the border', () => {
  assert.ok(Math.abs(chromaB(255, 255, 255)) < 1e-9 && Math.abs(chromaR(90, 90, 90)) < 1e-9)
  const photo = paint(20, 20, (x, y) => (x > 4 && x < 15 && y > 4 && y < 15 ? [220, 170, 140, 255] : [10, 180, 70, 255]))
  assert.deepEqual(detectKeyColor(photo), [10, 180, 70])
  assert.deepEqual(detectKeyColor(solid(3, 3, [5, 6, 7, 0])), [0, 177, 64])
  assert.equal(dominantChannel([0, 177, 64]), 1)
  assert.equal(dominantChannel([0, 71, 187]), 2)
  assert.equal(dominantChannel([120, 110, 100]), -1)
})

test('distance to the screen colour: shadows and bright spots match, greys and skin do not', () => {
  const distance = keyDistance([0, 177, 64])
  assert.ok(distance(0, 177, 64) < 1e-9)
  assert.ok(distance(0, 100, 36) < 0.02, 'a shadow: same hue and saturation, less light')
  assert.ok(distance(120, 255, 150) < 0.3, 'a washed-out bright spot')
  for (const grey of [0, 5, 128, 255]) assert.ok(Math.abs(distance(grey, grey, grey) - 1) < 1e-9, `grey ${grey}`)
  assert.ok(distance(10, 30, 15) > 0.6, 'near-black with a little green is kept')
  assert.ok(distance(224, 172, 140) > 1, 'skin')
})

test('green screen: the screen and its shadows go, people and greys stay', () => {
  const key = [0, 177, 64]
  const img = chromaKey(image([[[0, 177, 64, 255], [0, 100, 36, 255], [224, 172, 140, 255], [128, 128, 128, 255], [255, 255, 255, 255], [120, 255, 150, 255]]]), { key, tolerance: 0.4, softness: 0.15 })
  assert.equal(pixel(img, 0, 0)[3], 0)
  assert.equal(pixel(img, 1, 0)[3], 0) // a shadow on the screen
  assert.equal(pixel(img, 2, 0)[3], 255) // skin
  assert.equal(pixel(img, 3, 0)[3], 255)
  assert.equal(pixel(img, 4, 0)[3], 255)
  assert.equal(pixel(img, 5, 0)[3], 0) // a bright spot on the screen
})

test('despill takes the green cast off edges; a background colour replaces the screen', () => {
  const hair = chromaKey(image([[[90, 120, 80, 255]]]), { key: [0, 177, 64], tolerance: 0.1, softness: 0.1, despill: 0.7 })
  assert.deepEqual(pixel(hair, 0, 0), [90, 99, 80, 255])
  const none = chromaKey(image([[[90, 120, 80, 255]]]), { key: [0, 177, 64], tolerance: 0.1, softness: 0.1, despill: 0 })
  assert.deepEqual(pixel(none, 0, 0), [90, 120, 80, 255])
  const placed = chromaKey(image([[[0, 177, 64, 255], [200, 40, 40, 255]]]), { key: [0, 177, 64], background: [255, 255, 255] })
  assert.deepEqual(pixel(placed, 0, 0), [255, 255, 255, 255])
  assert.deepEqual(pixel(placed, 1, 0), [200, 40, 40, 255])
})

test('the green-screen spec: detection, fixed screens and output format', () => {
  const photo = paint(20, 20, (x, y) => (x > 4 && x < 15 && y > 4 && y < 15 ? [220, 170, 140, 255] : [10, 180, 70, 255]))
  greenScreenRemover.apply(photo, specValues(greenScreenRemover), { scale: 1 })
  assert.equal(pixel(photo, 0, 0)[3], 0)
  assert.equal(pixel(photo, 10, 10)[3], 255)
  const blue = image([[[0, 71, 187, 255]]])
  greenScreenRemover.apply(blue, specValues(greenScreenRemover, { screen: 'blue' }), { scale: 1 })
  assert.equal(pixel(blue, 0, 0)[3], 0)
  assert.equal(SCREENS.blue, '#0047bb')
  assert.equal(greenScreenRemover.output.type(specValues(greenScreenRemover)), 'image/png')
  assert.equal(greenScreenRemover.output.type(specValues(greenScreenRemover, { background: 'color' })), 'keep')
  assert.deepEqual(visibleOptions(greenScreenRemover).map(o => o.key), ['screen', 'tolerance', 'softness', 'despill', 'background'])
})

test('detection does not key a white, grey or muted border: the picture is left as it is', () => {
  // A dark and a mid-grey subject on a white wall: keying "white" would remove every grey too.
  const wall = () => paint(20, 20, (x, y) => (x > 3 && x < 16 && y > 3 && y < 16 ? (x < 10 ? [30, 30, 30, 255] : [128, 128, 128, 255]) : [250, 250, 250, 255]))
  assert.equal(autoKeyColor(wall()), null)
  const img = wall()
  greenScreenRemover.apply(img, specValues(greenScreenRemover), { scale: 1 })
  assert.deepEqual([...img.data], [...wall().data])
  // Beige, pastel and near-black edges are muted too; a dim but clearly green screen, and
  // vivid screens of other colours (cyan, yellow, blue), are still found.
  for (const muted of [[220, 200, 170], [200, 230, 200], [10, 20, 10], [128, 128, 128], [80, 105, 85]]) {
    assert.equal(isScreenColor(muted), false, `${muted}`)
    assert.equal(autoKeyColor(solid(10, 10, [...muted, 255])), null, `${muted}`)
  }
  for (const vivid of [[0, 177, 64], [0, 71, 187], [40, 90, 50], [0, 200, 200], [220, 220, 0]]) assert.equal(isScreenColor(vivid), true, `${vivid}`)
  assert.deepEqual(autoKeyColor(solid(10, 10, [40, 90, 50, 255])), [40, 90, 50])
  const cyan = paint(20, 20, (x, y) => (x > 4 && x < 15 && y > 4 && y < 15 ? [220, 170, 140, 255] : [0, 200, 200, 255]))
  greenScreenRemover.apply(cyan, specValues(greenScreenRemover), { scale: 1 })
  assert.equal(pixel(cyan, 0, 0)[3], 0)
  assert.equal(pixel(cyan, 10, 10)[3], 255)
  const dim = paint(20, 20, (x, y) => (x > 4 && x < 15 && y > 4 && y < 15 ? [220, 170, 140, 255] : [40, 90, 50, 255]))
  greenScreenRemover.apply(dim, specValues(greenScreenRemover), { scale: 1 })
  assert.equal(pixel(dim, 0, 0)[3], 0)
  assert.equal(pixel(dim, 10, 10)[3], 255)
  // Choosing the screen by hand still keys whatever the edges look like.
  const chosen = wall()
  greenScreenRemover.apply(chosen, specValues(greenScreenRemover, { screen: 'custom', keyColor: '#fafafa' }), { scale: 1 })
  assert.equal(pixel(chosen, 0, 0)[3], 0)
})
