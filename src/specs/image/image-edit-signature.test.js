import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  maxLine, minLine, paperRadius, paperMap, inkAlpha, cleanUp, inkBounds, expandRect, cropPixels, extractSignature,
  extractSignatures, signatureExtractor, SIGNATURE_MAX_SIDE,
} from './image-edit-signature.js'
import { specValues, visibleOptions } from '../util.js'
import { paint, pixel, solid } from './image-edit-fixtures.js'

const INK = [30, 40, 110, 255]
const PAPER = [245, 245, 245, 255]

/** 60 × 40 paper with a two-pixel blue stroke, a speck of dust and a dark desk along the bottom. */
const photo = () => paint(60, 40, (x, y) => {
  if (y >= 36) return [90, 90, 90, 255]
  if ((y === 19 || y === 20) && x >= 10 && x < 50) return INK
  if (x === 5 && y === 5) return [60, 60, 60, 255]
  return PAPER
})

test('sliding maximum', () => {
  const dst = new Float32Array(5)
  maxLine(new Float32Array([1, 3, 2, 5, 0]), dst, 5, 1, new Int32Array(5))
  assert.deepEqual([...dst], [3, 3, 5, 5, 5])
  maxLine(new Float32Array([4, 1, 1, 1, 1]), dst, 5, 2, new Int32Array(5))
  assert.deepEqual([...dst], [4, 4, 4, 1, 1])
})

test('paper map: even paper stays even, a thin stroke is stepped over', () => {
  const flat = paperMap(new Float32Array(20).fill(200), 5, 4, 2)
  for (const v of flat) assert.ok(Math.abs(v - 200) < 1e-3)
  const L = new Float32Array(9 * 9).fill(240)
  for (let y = 0; y < 9; y++) L[y * 9 + 4] = 40
  const paper = paperMap(L, 9, 9, 2)
  assert.ok(paper[4 * 9 + 4] > 200, `paper under the stroke: ${paper[4 * 9 + 4]}`)
})

test('ink opacity grows with darkness relative to the paper', () => {
  const paper = new Float32Array([240, 240, 240, 240])
  // The step runs from darkness 0.19 to 0.35 with these settings.
  const alpha = inkAlpha(new Float32Array([240, 200, 170, 30]), paper, { sensitivity: 0.5, smoothness: 0.4 })
  assert.equal(alpha[0], 0)
  assert.equal(alpha[1], 0) // darkness 0.17: paper texture
  assert.ok(Math.abs(alpha[2] - 0.699) < 0.01, `${alpha[2]}`) // darkness 0.29: part way up the step
  assert.equal(alpha[3], 1)
  const keen = inkAlpha(new Float32Array([200]), new Float32Array([240]), { sensitivity: 1 })
  assert.ok(keen[0] > alpha[1], 'higher sensitivity keeps fainter strokes')
})

test('clean-up drops specks and areas along the border, keeps strokes that reach the edge', () => {
  const w = 30
  const h = 20
  const alpha = new Float32Array(w * h)
  alpha[2 * w + 2] = 1 // a speck
  for (let x = 0; x < w; x++) { alpha[10 * w + x] = 1; alpha[11 * w + x] = 1 } // a stroke across the whole width
  for (let x = 0; x < w; x++) for (let y = 17; y < h; y++) alpha[y * w + x] = 1 // a dark band along the bottom
  const cleared = cleanUp(alpha, w, h, { minArea: 8, edges: true })
  assert.equal(cleared, 1 + 3 * w)
  assert.equal(alpha[2 * w + 2], 0)
  assert.equal(alpha[19 * w + 5], 0)
  assert.equal(alpha[10 * w + 0], 1, 'the stroke touches the left and right edges at four pixels only')
})

test('bounds, margins and cropping', () => {
  const alpha = new Float32Array(6 * 4)
  alpha[1 * 6 + 2] = 0.5
  alpha[2 * 6 + 4] = 1
  assert.deepEqual(inkBounds(alpha, 6, 4), { x: 2, y: 1, w: 3, h: 2 })
  assert.equal(inkBounds(new Float32Array(4), 2, 2), null)
  assert.deepEqual(expandRect({ x: 2, y: 1, w: 3, h: 2 }, 2, 6, 4), { x: 0, y: 0, w: 6, h: 4 })
  assert.deepEqual(expandRect({ x: 2, y: 1, w: 1, h: 1 }, 1, 6, 4), { x: 1, y: 0, w: 3, h: 3 })
  const img = paint(3, 2, (x, y) => [x, y, 7, 255])
  const crop = cropPixels(img, { x: 1, y: 1, w: 2, h: 1 })
  assert.deepEqual([crop.width, crop.height, ...crop.data], [2, 1, 1, 1, 7, 255, 2, 1, 7, 255])
})

test('extraction keeps the ink, clears paper, dust and the desk', () => {
  const img = photo()
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 10, y: 19, w: 40, h: 2 })
  assert.deepEqual(pixel(img, 30, 19), INK) // "as written": full-strength ink keeps its colour
  assert.equal(pixel(img, 30, 10)[3], 0)
  assert.equal(pixel(img, 5, 5)[3], 0)
  assert.equal(pixel(img, 30, 38)[3], 0)
  const black = photo()
  extractSignature(black, specValues(signatureExtractor, { ink: 'black' }))
  assert.deepEqual(pixel(black, 30, 20), [17, 17, 17, 255])
  const custom = photo()
  extractSignature(custom, specValues(signatureExtractor, { ink: 'custom', inkColor: '#ff0000' }))
  assert.deepEqual(pixel(custom, 30, 20), [255, 0, 0, 255])
})

test('uneven light across the paper is not mistaken for ink', () => {
  const img = paint(60, 40, (x, y) => ((y === 20 || y === 21) && x > 20 && x < 40 ? INK : [255 - x * 2, 255 - x * 2, 255 - x * 2, 255]))
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 21, y: 20, w: 19, h: 2 })
  assert.equal(pixel(img, 55, 5)[3], 0)
})

test('a tiny signature is kept even though clean-up would call it a speck', () => {
  const img = paint(40, 40, (x, y) => (x >= 20 && x < 22 && y >= 20 && y < 22 ? INK : PAPER))
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 20, y: 20, w: 2, h: 2 })
})

test('run(): trims with a margin, saves PNG, and explains when nothing is found', async () => {
  let asked = null
  const codec = picture => ({
    decode: async (file, limits) => { asked = limits; return { canvas: {}, width: picture.width, height: picture.height, originalWidth: picture.width * 2, originalHeight: picture.height * 2 } },
    pixels: () => picture,
    fromPixels: pixels => pixels,
    encode: async (pixels, type) => Object.assign(new Blob([new Uint8Array(pixels.width * pixels.height)], { type }), { pixels }),
  })
  const file = new File(['x'], 'sig.jpg', { type: 'image/jpeg' })
  const out = await extractSignatures([file], specValues(signatureExtractor, { margin: 2 }), { codec: codec(photo()) })
  assert.deepEqual(asked, { maxSide: SIGNATURE_MAX_SIDE })
  assert.equal(out.outputs[0].name, 'sig_signature.png')
  assert.equal(out.outputs[0].type, 'image/png')
  assert.deepEqual([out.outputs[0].data.pixels.width, out.outputs[0].data.pixels.height], [44, 6])
  assert.equal(out.stats[0].value, '44 × 6 px')
  assert.match(out.note, /worked on at 60 × 40/)
  const whole = await extractSignatures([file], specValues(signatureExtractor, { trim: false }), { codec: codec(photo()) })
  assert.equal(whole.outputs[0].data.pixels.width, 60)
  const blank = await extractSignatures([file], specValues(signatureExtractor), { codec: codec(solid(20, 20, PAPER)) })
  assert.match(blank.error, /No ink was found/)
  assert.deepEqual(await extractSignatures([], specValues(signatureExtractor), { codec: codec(photo()) }), { error: 'Add a photo or scan of a signature.' })
  assert.deepEqual(visibleOptions(signatureExtractor, specValues(signatureExtractor, { trim: false })).map(o => o.key), ['sensitivity', 'smoothness', 'ink', 'cleanup', 'trim'])
})

/** How many pixels of an image are not fully transparent. */
const inked = img => { let n = 0; for (let i = 3; i < img.data.length; i += 4) if (img.data[i]) n++; return n }

test('sliding minimum', () => {
  const dst = new Float32Array(5)
  minLine(new Float32Array([4, 2, 3, 0, 5]), dst, 5, 1, new Int32Array(5))
  assert.deepEqual([...dst], [2, 2, 0, 0, 0])
  minLine(new Float32Array([1, 4, 4, 4, 4]), dst, 5, 2, new Int32Array(5))
  assert.deepEqual([...dst], [1, 1, 1, 4, 4])
})

test('paper radius: 2.5% of the long side, at most a tenth of the short side, at least 4', () => {
  assert.equal(paperRadius(3000, 2250), 75)
  assert.equal(paperRadius(2250, 3000), 75)
  assert.equal(paperRadius(600, 200), 15)
  assert.equal(paperRadius(2000, 120), 12) // a long, low crop: the short side decides
  assert.equal(paperRadius(60, 40), 4)
})

test('paper map keeps a wide dark area and its edge, and fills a stroke inside it', () => {
  // Left half paper at 240, right half in shadow at 130, a 2-pixel stroke down each half.
  const w = 40
  const h = 30
  const L = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) L[y * w + x] = x === 9 || x === 10 || x === 29 || x === 30 ? 40 : x < 20 ? 240 : 130
  const paper = paperMap(L, w, h, 4)
  const row = y => [...paper.subarray(y * w, y * w + w)].map(Math.round)
  for (const y of [0, 15, 29]) {
    const p = row(y)
    assert.deepEqual(p.slice(0, 18), new Array(18).fill(240), 'lit paper, the stroke filled in')
    assert.deepEqual(p.slice(20), new Array(20).fill(130), 'shadow keeps its own brightness right from its edge')
    assert.ok(p[18] <= 240 && p[19] <= 240, 'never brighter than the paper beside the edge')
  }
})

test('a hard-edged shadow across the page leaves no band', () => {
  const img = paint(120, 80, (x, y) => ((y === 40 || y === 41) && x >= 30 && x < 90 ? INK : x >= 60 ? [130, 130, 130, 255] : [240, 240, 240, 255]))
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 30, y: 40, w: 60, h: 2 })
  assert.equal(inked(img), 120, 'only the stroke is left')
  assert.deepEqual(pixel(img, 45, 40), INK)
  assert.deepEqual(pixel(img, 75, 41), INK)
  assert.equal(pixel(img, 61, 10)[3], 0)
})

test('a bold marker stroke in a tightly cropped picture stays solid up to the window, and is found whole beyond it', () => {
  // 600 x 200: the window is 31 pixels. A 24-pixel stroke is stepped over: ink all the way across.
  const stroke = thick => paint(600, 200, (x, y) => (y >= 100 - thick / 2 && y < 100 + thick / 2 && x >= 100 && x < 500 ? INK : PAPER))
  const img = stroke(24)
  assert.deepEqual(extractSignature(img, specValues(signatureExtractor)).bounds, { x: 100, y: 88, w: 400, h: 24 })
  assert.equal(inked(img), 400 * 24)
  for (const y of [88, 99, 100, 111]) assert.deepEqual(pixel(img, 300, y), INK, `row ${y}`)
  // A 40-pixel stroke is wider than the window. It is found whole (its box is right), but it
  // is ink only as far in from its edges as the softer estimate reaches, as it always was:
  // making such a mark solid made a strip of desk solid too, and that cost whole signatures.
  const wide = stroke(40)
  assert.deepEqual(extractSignature(wide, specValues(signatureExtractor)).bounds, { x: 100, y: 80, w: 400, h: 40 })
  for (const y of [80, 85, 114, 119]) assert.deepEqual(pixel(wide, 300, y), INK, `40 px, row ${y}`)
})

test('faint stray pixels are cleared, so they cannot stop the trim', () => {
  // Two pixels a little darker than the paper: about 7% ink, too faint to see or to count as a speck.
  const stray = (x, y) => (x === 3 && y === 3) || (x === 70 && y === 50)
  const make = () => paint(80, 60, (x, y) => ((y === 30 || y === 31) && x >= 20 && x < 60 ? INK : stray(x, y) ? [188, 188, 188, 255] : [240, 240, 240, 255]))
  const img = make()
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 20, y: 30, w: 40, h: 2 })
  assert.equal(pixel(img, 3, 3)[3], 0)
  assert.equal(inked(img), 80)
  // With clean-up off they are left alone.
  const raw = make()
  extractSignature(raw, specValues(signatureExtractor, { cleanup: false }))
  assert.ok(pixel(raw, 3, 3)[3] > 0 && pixel(raw, 3, 3)[3] < 26)
})

test('clean-up keeps the soft rim of a stroke and nothing fainter elsewhere', () => {
  const w = 12
  const h = 8
  const alpha = new Float32Array(w * h)
  for (let x = 2; x < 10; x++) { alpha[3 * w + x] = 1; alpha[4 * w + x] = 1 }
  alpha[2 * w + 5] = 0.08 // touches the stroke
  alpha[1 * w + 5] = 0.05 // touches only the faint pixel
  alpha[6 * w + 11] = 0.09 // alone
  const cleared = cleanUp(alpha, w, h, { minArea: 8, edges: true })
  assert.equal(cleared, 2)
  assert.ok(Math.abs(alpha[2 * w + 5] - 0.08) < 1e-6)
  assert.equal(alpha[1 * w + 5], 0)
  assert.equal(alpha[6 * w + 11], 0)
  assert.equal(alpha[3 * w + 2], 1)
})

test('clean-up keeps a signature that a tight crop cuts off, and still drops a strip along the edge', () => {
  // A zigzag whose turns lie on the top and bottom rows: it touches far more than 5% of the border.
  const w = 120
  const h = 40
  const alpha = new Float32Array(w * h)
  const set = (x, y) => { alpha[y * w + x] = 1 }
  for (let k = 0; k < 10; k++) {
    const x0 = 5 + k * 11
    for (let y = 0; y < h; y++) { set(x0, y); set(x0 + 1, y) }
    const turn = k % 2 ? 0 : h - 2
    if (k < 9) for (let x = x0; x < x0 + 13; x++) { set(x, turn); set(x, turn + 1) }
  }
  for (let y = 18; y < 21; y++) for (let x = 112; x < 115; x++) set(x, y) // a dot beside it
  const kept = Float32Array.from(alpha)
  for (let y = 0; y < h; y++) { set(w - 1, y); set(w - 2, y) } // a strip down the right edge
  assert.equal(cleanUp(alpha, w, h, { minArea: 8, edges: true }), 2 * h)
  assert.deepEqual(alpha, kept)
})

test('extraction keeps a signature cut off by the crop and clears a sliver of desk beside it', () => {
  // The same zigzag as a picture: its turns lie on the top and bottom rows of a 120 x 40 crop.
  const zigzag = (x, y) => {
    for (let k = 0; k < 10; k++) {
      const x0 = 5 + k * 11
      if (x === x0 || x === x0 + 1) return true
      const turn = k % 2 ? 0 : 38
      if (k < 9 && x >= x0 && x < x0 + 13 && (y === turn || y === turn + 1)) return true
    }
    return x >= 112 && x < 115 && y >= 18 && y < 21 // a dot beside it
  }
  const img = paint(120, 40, (x, y) => (zigzag(x, y) ? INK : x >= 118 ? [90, 90, 90, 255] : PAPER))
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 5, y: 0, w: 110, h: 40 })
  assert.equal(inked(img), 971, 'every pixel of the zigzag and the dot, nothing else')
  assert.deepEqual(pixel(img, 60, 20), INK)
  assert.deepEqual(pixel(img, 10, 39), INK)
  assert.equal(pixel(img, 119, 20)[3], 0, 'the desk along the right edge')
})

test('a small dot beside the signature is kept, the same dot alone on the page is a speck', () => {
  // 800 x 600: areas under 10 pixels count as specks. A "U" of 4-pixel strokes and two 3 x 3 dots.
  const u = (x, y) => (y >= 280 && y <= 340 && ((x >= 300 && x <= 303) || (x >= 497 && x <= 500))) || (y >= 337 && y <= 340 && x >= 300 && x <= 500)
  const dot = (x, y, cx, cy) => Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1
  const img = paint(800, 600, (x, y) => (u(x, y) || dot(x, y, 400, 270) || dot(x, y, 100, 100) ? INK : PAPER))
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(pixel(img, 400, 270), INK, 'the dot above the signature')
  assert.equal(pixel(img, 100, 100)[3], 0, 'the dot far away')
  assert.deepEqual(bounds, { x: 300, y: 269, w: 201, h: 72 })
  // Areas under 8 pixels are specks wherever they are.
  const tiny = paint(800, 600, (x, y) => (u(x, y) || (x === 400 && y >= 270 && y < 277) ? INK : PAPER))
  extractSignature(tiny, specValues(signatureExtractor))
  assert.equal(pixel(tiny, 400, 272)[3], 0)
})

test('clean-up keeps a small area beside the signature only when it is as solid as a pen mark', () => {
  const w = 40
  const h = 30
  const alpha = new Float32Array(w * h)
  for (let x = 5; x < 35; x++) for (let y = 14; y < 18; y++) alpha[y * w + x] = 1 // the signature: 120 pixels
  for (let x = 10; x < 13; x++) for (let y = 10; y < 13; y++) alpha[y * w + x] = 1 // a 9-pixel pen dot above it
  for (let x = 24; x < 27; x++) for (let y = 10; y < 13; y++) alpha[y * w + x] = 0.3 // 9 pixels of paper texture
  for (let x = 10; x < 13; x++) for (let y = 2; y < 5; y++) alpha[y * w + x] = 1 // the same dot further away
  assert.equal(cleanUp(alpha, w, h, { minArea: 20, dotArea: 8, edges: true }), 18)
  assert.equal(alpha[11 * w + 11], 1)
  assert.equal(alpha[11 * w + 25], 0)
  assert.equal(alpha[3 * w + 11], 0)
  assert.equal(alpha[15 * w + 20], 1)
})

test('a signature that already has a transparent background is read as ink on white paper', () => {
  const make = () => paint(40, 20, (x, y) => ((y === 9 || y === 10) && x >= 8 && x < 32 ? [20, 20, 20, 255] : [0, 0, 0, 0]))
  const img = make()
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 8, y: 9, w: 24, h: 2 })
  assert.deepEqual(pixel(img, 20, 9), [20, 20, 20, 255])
  assert.equal(pixel(img, 2, 2)[3], 0)
  assert.equal(inked(img), 48)
  const blue = make()
  extractSignature(blue, specValues(signatureExtractor, { ink: 'blue' }))
  assert.deepEqual(pixel(blue, 20, 10), [27, 58, 140, 255])
  // Half-transparent grey on nothing is light grey on white: still ink, at its own strength.
  const soft = paint(40, 20, (x, y) => ((y === 9 || y === 10) && x >= 8 && x < 32 ? [20, 20, 20, 128] : [0, 0, 0, 0]))
  assert.deepEqual(extractSignature(soft, specValues(signatureExtractor, { ink: 'black' })).bounds, { x: 8, y: 9, w: 24, h: 2 })
  assert.deepEqual(pixel(soft, 20, 9), [17, 17, 17, 255])
})

test('run(): a photo with stray faint pixels is still trimmed to the signature', async () => {
  const stray = (x, y) => (x === 3 && y === 3) || (x === 70 && y === 50)
  const picture = paint(80, 60, (x, y) => ((y === 30 || y === 31) && x >= 20 && x < 60 ? INK : stray(x, y) ? [188, 188, 188, 255] : [240, 240, 240, 255]))
  const codec = {
    decode: async () => ({ canvas: {}, width: 80, height: 60, originalWidth: 80, originalHeight: 60 }),
    pixels: () => picture,
    fromPixels: pixels => pixels,
    encode: async (pixels, type) => Object.assign(new Blob([new Uint8Array(1)], { type }), { pixels }),
  }
  const out = await extractSignatures([new File(['x'], 'scan.png', { type: 'image/png' })], specValues(signatureExtractor, { margin: 5 }), { codec })
  assert.equal(out.stats[0].value, '50 × 12 px')
  assert.equal(out.note, undefined)
})

/** The lowest opacity (0-255) in a rectangle of an image. */
const faintest = (img, x0, y0, x1, y1) => {
  let min = 255
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) min = Math.min(min, img.data[(y * img.width + x) * 4 + 3])
  return min
}

test('paper map: a mark between the two windows is ink when it has paper on both sides', () => {
  // Radius 3 (window 7), wide 8 (window 17). Columns 6-17: a 12-pixel bar 50% darker than the
  // paper; 26-37: a 12-pixel bar 29% darker; 46-75: a 30-pixel band, wider than both windows.
  const w = 80
  const h = 30
  const L = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) L[y * w + x] = x >= 6 && x < 18 ? 120 : x >= 26 && x < 38 ? 170 : x >= 46 && x < 76 ? 120 : 240
  const row = paper => [...paper.subarray(15 * w, 16 * w)].map(Math.round)
  const one = row(paperMap(L, w, h, 3))
  assert.deepEqual(one.slice(6, 18), new Array(12).fill(120), 'one window: wider marks keep their own brightness')
  assert.deepEqual(one.slice(26, 38), new Array(12).fill(170))
  const two = row(paperMap(L, w, h, 3, { wide: 8, soft: 3 }))
  // Both bars get the earlier estimate, however dark they are: the maximum of 3 leaves their
  // middle 6 columns dark, the blur of 3 spreads them. The paper beside them is untouched.
  assert.deepEqual(two.slice(0, 6), new Array(6).fill(240))
  assert.deepEqual(two.slice(6, 18), [223, 206, 189, 171, 154, 137, 137, 154, 171, 189, 206, 223])
  assert.deepEqual(two.slice(18, 24), new Array(6).fill(240))
  assert.deepEqual(two.slice(26, 38), [230, 220, 210, 200, 190, 180, 180, 190, 200, 210, 220, 230])
  assert.deepEqual(two.slice(46, 76), new Array(30).fill(120), 'wider than both windows: left alone, as a shadow must be')
  assert.deepEqual(row(paperMap(L, w, h, 3, { wide: 8 })).slice(26, 38), new Array(12).fill(170), 'without `soft` a lighter mark is left alone')
})

test('a bold stroke in medium-tone ink is ink as far in as the first estimate had it', () => {
  // 450 x 450: the first window is 23 pixels. A grey 24-pixel bar, 53% darker than the paper.
  const grey = paint(450, 450, (x, y) => (y >= 213 && y < 237 && x >= 90 && x < 360 ? [110, 110, 120, 255] : [238, 238, 238, 255]))
  assert.deepEqual(extractSignature(grey, specValues(signatureExtractor)).bounds, { x: 90, y: 213, w: 270, h: 24 })
  assert.equal(inked(grey), 270 * 24)
  assert.equal(faintest(grey, 90, 213, 360, 237), 255)
  assert.deepEqual(pixel(grey, 225, 225), [110, 110, 120, 255])
  // The same bar only 35% darker (a pale marker): ink as far in as the first estimate had it.
  const pale = paint(450, 450, (x, y) => (y >= 213 && y < 237 && x >= 90 && x < 360 ? [155, 155, 155, 255] : [238, 238, 238, 255]))
  assert.deepEqual(extractSignature(pale, specValues(signatureExtractor)).bounds, { x: 90, y: 213, w: 270, h: 24 })
  assert.equal(inked(pale), 270 * 24)
  assert.ok(faintest(pale, 90, 213, 360, 237) >= 230, `${faintest(pale, 90, 213, 360, 237)}`)
  // 600 x 450 (window 31): a green marker stroke 40 pixels wide is found whole; its middle is
  // ink only as far in as the first estimate had it (see the bold marker stroke above).
  const green = paint(600, 450, (x, y) => (y >= 205 && y < 245 && x >= 120 && x < 480 ? [40, 160, 80, 255] : [238, 238, 238, 255]))
  assert.deepEqual(extractSignature(green, specValues(signatureExtractor)).bounds, { x: 120, y: 205, w: 360, h: 40 })
  for (const y of [205, 210, 239, 244]) assert.deepEqual(pixel(green, 300, y), [40, 160, 80, 255], `row ${y}`)
})

test('a strip of desk a little thicker than the first window, or thicker than the second, leaves nothing', () => {
  // 400 x 300: the first window reaches 10 pixels, the wide one 25. A strip of 13 pixels is ink
  // right across in the softer estimate and is cleared as an area along the border; one of 30
  // is not ink at all. (Between the two a band stays, as it always did: crop it off.)
  for (const thick of [13, 30]) {
    const img = paint(400, 300, (x, y) => ((y === 150 || y === 151) && x >= 100 && x < 300 ? INK : y >= 300 - thick ? [75, 75, 75, 255] : [238, 238, 238, 255]))
    const { bounds } = extractSignature(img, specValues(signatureExtractor))
    assert.deepEqual(bounds, { x: 100, y: 150, w: 200, h: 2 }, `${thick} px`)
    assert.equal(inked(img), 400, `${thick} px: only the stroke is left`)
    assert.equal(pixel(img, 200, 300 - thick)[3], 0)
    assert.equal(pixel(img, 200, 299)[3], 0)
  }
})

test('a stroke that runs into a strip of desk does not take the signature with it', () => {
  // 450 x 150: the first window reaches 11 pixels, the wide one 28. A zigzag signature, one
  // downstroke of it ending 3 pixels inside a strip of desk 20 or 26 pixels thick, and a dot.
  // Read as one solid piece, the strip joined the signature and clean-up cleared both: the
  // result was the dot alone, and no error.
  const zigzag = (x, y) => {
    for (let k = 0; k <= 10; k++) {
      const x0 = 100 + k * 20
      if ((x === x0 || x === x0 + 1) && y >= 40 && y < (k === 5 ? 133 : 112)) return true
      const turn = k % 2 ? 40 : 110
      if (k < 10 && x >= x0 && x < x0 + 22 && (y === turn || y === turn + 1)) return true
    }
    return x >= 380 && x < 384 && y >= 60 && y < 64 // the dot
  }
  for (const thick of [20, 26]) {
    const img = paint(450, 150, (x, y) => (zigzag(x, y) ? INK : y >= 150 - thick ? [70, 70, 70, 255] : [238, 238, 238, 255]))
    const { bounds } = extractSignature(img, specValues(signatureExtractor))
    assert.ok(bounds.x <= 100 && bounds.y === 40 && bounds.x + bounds.w >= 384, `${thick} px: ${JSON.stringify(bounds)}`)
    for (let y = 40; y < 150 - thick; y++) for (let x = 100; x < 384; x++) if (zigzag(x, y)) assert.deepEqual(pixel(img, x, y), INK, `${thick} px: ${x},${y}`)
  }
})

test('the dark streaks of a grainy desk along an edge are cleared together', () => {
  // A 36-pixel strip of wood: columns of 4 pixels, some of them much darker than the rest.
  const img = paint(400, 300, (x, y) => {
    if ((y === 150 || y === 151) && x >= 100 && x < 300) return INK
    if (y < 264) return [238, 238, 238, 255]
    const v = [140, 80, 125, 95, 140, 110][(x >> 2) % 6]
    return [v, v, v, 255]
  })
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(bounds, { x: 100, y: 150, w: 200, h: 2 })
  assert.equal(inked(img), 400)
  assert.equal(pixel(img, 5, 290)[3], 0, 'a dark streak')
})

test('clean-up adds up the areas along one side of the border: many streaks go, a few stroke ends stay', () => {
  // 100 x 60: the border is 320 pixels long, so 16 of them must be touched. Each streak touches 2.
  const w = 100
  const h = 60
  const make = (streaks, strip = false) => {
    const alpha = new Float32Array(w * h)
    for (let k = 0; k < streaks; k++) for (let y = 50; y < h; y++) { alpha[y * w + 4 + 8 * k] = 1; alpha[y * w + 5 + 8 * k] = 1 }
    for (let x = 30; x < 70; x++) for (let y = 20; y < 24; y++) alpha[y * w + x] = 1 // the signature
    for (let y = 0; y < 10; y++) { alpha[y * w + 20] = 1; alpha[y * w + 21] = 1; alpha[y * w + 80] = 1; alpha[y * w + 81] = 1 } // two stroke ends cut off at the top
    if (strip) for (let y = 30; y < 50; y++) { alpha[y * w + w - 1] = 1; alpha[y * w + w - 2] = 1 } // a strip down part of the right edge
    return alpha
  }
  const few = make(4)
  assert.equal(cleanUp(few, w, h, { minArea: 8, edges: true, edgeDepth: 12 }), 0)
  assert.equal(few[55 * w + 4], 1)
  const many = make(8)
  assert.equal(cleanUp(many, w, h, { minArea: 8, edges: true, edgeDepth: 12 }), 8 * 20, 'the streaks, not the stroke ends on another side')
  assert.equal(many[55 * w + 4], 0)
  assert.equal(many[5 * w + 20], 1)
  assert.equal(many[5 * w + 81], 1)
  assert.equal(many[21 * w + 40], 1)
  // A strip that is long enough by itself goes, and takes nothing else with it.
  const both = make(4, true)
  assert.equal(cleanUp(both, w, h, { minArea: 8, edges: true, edgeDepth: 12 }), 2 * 20)
  assert.equal(both[40 * w + w - 1], 0)
  assert.equal(both[55 * w + 4], 1)
  assert.equal(both[5 * w + 20], 1)
  // With `edges` off nothing along the border is cleared.
  assert.equal(cleanUp(make(8), w, h, { minArea: 8, edges: false }), 0)
})

test('stroke ends cut off by the crop stay when a sliver of desk on another side is cleared', () => {
  // 600 x 200: a stroke, two stroke ends leaving through the top, one through the left edge, a 15-pixel desk along the bottom.
  for (const grainy of [false, true]) {
    const img = paint(600, 200, (x, y) => {
      if ((y === 100 || y === 101) && x >= 150 && x < 450) return INK
      if (y < 24 && (x === 180 || x === 181 || x === 420 || x === 421)) return INK
      if (x < 20 && (y === 90 || y === 91)) return INK
      if (y < 185) return PAPER
      const v = grainy ? [140, 80, 125, 95, 140, 110][(x >> 2) % 6] : 75
      return [v, v, v, 255]
    })
    const { bounds } = extractSignature(img, specValues(signatureExtractor))
    assert.deepEqual(bounds, { x: 0, y: 0, w: 450, h: 102 }, grainy ? 'grainy' : 'plain')
    assert.equal(inked(img), 600 + 2 * 48 + 40)
    assert.deepEqual(pixel(img, 180, 10), INK)
    assert.deepEqual(pixel(img, 5, 90), INK)
    assert.equal(pixel(img, 300, 195)[3], 0)
    assert.equal(pixel(img, 5, 195)[3], 0)
  }
})

test('a dot counts as beside the signature only when it is near one of its parts', () => {
  // A "U" (60 x 20) with a printed line under it that runs across the picture. The rectangle
  // around both is 31 high, so a dot may be 16 pixels from the U or from the line.
  const w = 200
  const h = 80
  const alpha = new Float32Array(w * h)
  for (let x = 120; x < 180; x++) for (let y = 30; y < 50; y++) if (x < 124 || x >= 176 || y >= 46) alpha[y * w + x] = 1
  for (let x = 10; x < 190; x++) alpha[60 * w + x] = 1
  const dot = (cx, cy) => { for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) alpha[y * w + x] = 1 }
  dot(150, 24) // above the U
  dot(30, 40) // inside the rectangle around everything, but 20 above the line and 90 from the U
  assert.equal(cleanUp(alpha, w, h, { minArea: 20, dotArea: 8, edges: true }), 9)
  assert.equal(alpha[24 * w + 150], 1)
  assert.equal(alpha[40 * w + 30], 0)
  assert.equal(alpha[60 * w + 100], 1)
})

test('dust over a printed line far from the signature is not kept as a dot', () => {
  const u = (x, y) => (y >= 280 && y <= 340 && ((x >= 300 && x <= 303) || (x >= 497 && x <= 500))) || (y >= 337 && y <= 340 && x >= 300 && x <= 500)
  const dot = (x, y, cx, cy) => Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1
  const line = (x, y) => (y === 360 || y === 361) && x >= 60 && x < 740
  const img = paint(800, 600, (x, y) => (u(x, y) || line(x, y) || dot(x, y, 400, 270) || dot(x, y, 120, 310) || dot(x, y, 650, 300) ? INK : PAPER))
  const { bounds } = extractSignature(img, specValues(signatureExtractor))
  assert.deepEqual(pixel(img, 400, 270), INK, 'the dot above the signature')
  assert.equal(pixel(img, 120, 310)[3], 0, 'dust 50 pixels above the line, 180 left of the signature')
  assert.equal(pixel(img, 650, 300)[3], 0, 'dust 60 pixels above the line, 150 right of the signature')
  assert.deepEqual(bounds, { x: 60, y: 269, w: 680, h: 93 })
})
