import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeBmp, encodeGif, canvasResult, gifStillProblem, stillFormatNotes, STILL_FORMATS, MAX_GIF_STILL_PIXELS } from './image-make-still.js'
import { readGif, compositeFrames, gifLoopCount } from './image-make-gif.js'

/** RGBA pixels from a list of [r, g, b, a] in reading order. */
const pixels = list => Uint8ClampedArray.from(list.flat())

/** Reads a 24-bit BMP written by encodeBmp back into [r, g, b] rows (top first), checking its header. */
function readBmp(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert.equal(String.fromCharCode(bytes[0], bytes[1]), 'BM')
  assert.equal(view.getUint32(2, true), bytes.length, 'file size')
  const start = view.getUint32(10, true)
  assert.equal(view.getUint32(14, true), 40, 'BITMAPINFOHEADER')
  const width = view.getInt32(18, true)
  const height = view.getInt32(22, true)
  assert.equal(view.getUint16(26, true), 1)
  assert.equal(view.getUint16(28, true), 24)
  assert.equal(view.getUint32(30, true), 0, 'uncompressed')
  const rowBytes = Math.ceil((width * 3) / 4) * 4
  assert.equal(view.getUint32(34, true), rowBytes * height)
  const rows = []
  for (let y = 0; y < height; y++) {
    const at = start + (height - 1 - y) * rowBytes
    const row = []
    for (let x = 0; x < width; x++) row.push([bytes[at + x * 3 + 2], bytes[at + x * 3 + 1], bytes[at + x * 3]])
    rows.push(row)
  }
  return { width, height, rows }
}

test('BMP: a real 24-bit file, bottom-up, blue-green-red, rows padded to 4 bytes', () => {
  // 3 × 2: a row of 9 bytes is padded to 12.
  const rgba = pixels([
    [255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255],
    [10, 20, 30, 255], [200, 100, 50, 255], [0, 0, 0, 0],
  ])
  const bytes = encodeBmp(rgba, 3, 2)
  assert.equal(bytes.length, 54 + 12 * 2)
  const bmp = readBmp(bytes)
  assert.equal(bmp.width, 3)
  assert.equal(bmp.height, 2)
  assert.deepEqual(bmp.rows, [
    [[255, 0, 0], [0, 255, 0], [0, 0, 255]],
    [[10, 20, 30], [200, 100, 50], [255, 255, 255]],
  ], 'see-through pixels become the white background')
  // The first stored row is the bottom one: its first pixel is (10, 20, 30) as B, G, R.
  assert.deepEqual([...bytes.subarray(54, 57)], [30, 20, 10])
  assert.deepEqual([...bytes.subarray(63, 66)], [0, 0, 0], 'padding bytes are zero')
  // Half see-through red over black.
  assert.deepEqual(readBmp(encodeBmp(pixels([[255, 0, 0, 128]]), 1, 1, [0, 0, 0])).rows[0][0], [128, 0, 0])
})

test('BMP: widths that need no padding and a larger picture', () => {
  const w = 4
  const h = 3
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) rgba.set([i * 10, 255 - i * 10, i, 255], i * 4)
  const bmp = readBmp(encodeBmp(rgba, w, h))
  assert.deepEqual(bmp.rows[2][3], [110, 145, 11])
  assert.deepEqual(bmp.rows[0][0], [0, 255, 0])
})

test('GIF: one frame that reads back with its colours and no loop block', () => {
  const rgba = pixels([
    [255, 0, 0, 255], [0, 0, 255, 255],
    [0, 255, 0, 255], [255, 255, 255, 255],
  ])
  const bytes = encodeGif(rgba, 2, 2)
  assert.equal(String.fromCharCode(...bytes.subarray(0, 6)), 'GIF89a')
  assert.equal(gifLoopCount(bytes), null, 'a still picture, not a looping animation')
  const gif = readGif(bytes)
  assert.equal(gif.count, 1)
  assert.deepEqual([gif.width, gif.height], [2, 2])
  const [{ pixels: out }] = [...compositeFrames(gif.width, gif.height, gif.frames)]
  assert.deepEqual([...out], [...rgba])
})

test('GIF: see-through pixels stay see-through', () => {
  const rgba = pixels([[0, 0, 0, 0], [0, 128, 255, 255]])
  const gif = readGif(encodeGif(rgba, 2, 1))
  const [{ pixels: out }] = [...compositeFrames(2, 1, gif.frames)]
  assert.equal(out[3], 0)
  assert.equal(out[7], 255)
})

test('GIF size limit and canvas results named after what the browser made', () => {
  assert.equal(gifStillProblem(2000, 2000), '')
  assert.match(gifStillProblem(4000, 3000), /4000 × 3000 pixels \(12 megapixels\)\. GIF output here is limited to 4 megapixels/)
  assert.ok(MAX_GIF_STILL_PIXELS >= 2000 * 2000)
  assert.deepEqual(canvasResult('image/webp', 'image/webp'), { mime: 'image/webp', ext: 'webp', label: 'WebP', note: '' })
  // Safari before 17 answers a WebP request with a PNG.
  assert.deepEqual(canvasResult('image/webp', 'image/png'), {
    mime: 'image/png', ext: 'png', label: 'PNG', note: 'This browser cannot save WebP pictures, so it was saved as PNG (and named .png).',
  })
  assert.equal(canvasResult('image/jpeg', '').ext, 'png', 'an unknown type is taken as the PNG every canvas makes')
  assert.deepEqual(STILL_FORMATS.map(f => f.ext), ['png', 'jpg', 'webp', 'gif', 'bmp'])
  assert.ok(STILL_FORMATS.filter(f => !f.canvas).every(f => f.value === 'gif' || f.value === 'bmp'), 'GIF and BMP never come from the canvas')
  for (const f of STILL_FORMATS) assert.ok(stillFormatNotes(f.value).length > 0, f.value)
})
