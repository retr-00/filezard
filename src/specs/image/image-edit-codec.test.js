// Runs the real browser code paths of the codec against stubbed browser globals
// (each test file has its own Node process, so the stubs cannot leak into other tests).
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  makeCanvas, fitScale, decodeImage, readPixels, canvasFromPixels, flattenCanvas, encodeCanvas, outputName, browserCodec,
} from './image-edit-codec.js'

const saved = {}
for (const key of ['document', 'createImageBitmap', 'OffscreenCanvas', 'Image', 'ImageData']) saved[key] = globalThis[key]
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete globalThis[key]
    else globalThis[key] = value
  }
})

/** A fake canvas whose context records calls and hands out blank pixels. */
function fakeDocument(log) {
  return {
    createElement(tag) {
      assert.equal(tag, 'canvas')
      const canvas = {
        width: 0,
        height: 0,
        getContext() {
          return {
            set fillStyle(v) { log.push(['fillStyle', v]) },
            set imageSmoothingEnabled(v) { log.push(['smoothing', v]) },
            set imageSmoothingQuality(v) { log.push(['quality', v]) },
            fillRect: (...a) => log.push(['fillRect', ...a]),
            drawImage: (...a) => log.push(['drawImage', ...a]),
            putImageData: (...a) => log.push(['putImageData', ...a]),
            getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
          }
        },
        toBlob(callback, type, quality) {
          log.push(['toBlob', type, quality])
          callback(new Blob([new Uint8Array(10)], { type: type === 'image/webp' ? 'image/png' : type }))
        },
      }
      log.push(['canvas', canvas])
      return canvas
    },
  }
}

test('canvas sizes and fitting', () => {
  const log = []
  globalThis.document = fakeDocument(log)
  const canvas = makeCanvas(10.4, 0.2)
  assert.deepEqual([canvas.width, canvas.height], [10, 1])
  assert.equal(fitScale(4000, 2000, { maxSide: 1000 }), 0.25)
  assert.equal(fitScale(100, 100, { maxSide: 1000 }), 1)
  assert.equal(fitScale(4000, 4000, { maxPixels: 4e6 }), 0.5)
})

test('without a document or OffscreenCanvas, drawing fails in plain words', () => {
  delete globalThis.document
  delete globalThis.OffscreenCanvas
  assert.throws(() => makeCanvas(5, 5), /cannot draw images/)
})

test('decoding draws the bitmap scaled to fit and closes it', async () => {
  const log = []
  let closed = false
  globalThis.document = fakeDocument(log)
  const bitmap = { width: 4000, height: 2000, close() { closed = true } }
  globalThis.createImageBitmap = async () => bitmap
  const decoded = await decodeImage(new Blob(['x']), { maxSide: 1000 })
  assert.deepEqual([decoded.width, decoded.height, decoded.originalWidth, decoded.originalHeight], [1000, 500, 4000, 2000])
  assert.deepEqual(log.find(c => c[0] === 'drawImage'), ['drawImage', bitmap, 0, 0, 1000, 500])
  assert.ok(log.some(c => c[0] === 'quality' && c[1] === 'high'))
  assert.equal(closed, true)
  const pixels = readPixels(decoded)
  assert.deepEqual([pixels.width, pixels.height, pixels.data.length], [1000, 500, 2000000])
})

test('a picture too large for a canvas gives a plain error, and the bitmap is still closed', async () => {
  let closed = false
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) }
  globalThis.createImageBitmap = async () => ({ width: 40000, height: 30000, close() { closed = true } })
  const file = new File(['x'], 'panorama.jpg', { type: 'image/jpeg' })
  await assert.rejects(decodeImage(file), /panorama\.jpg is too large for this browser to work with \(40,000 × 30,000 pixels\)/)
  assert.equal(closed, true)
})

test('files the browser cannot open give a plain error naming the file', async () => {
  globalThis.document = fakeDocument([])
  globalThis.createImageBitmap = async () => { throw new Error('InvalidStateError') }
  delete globalThis.Image
  const file = new File(['not an image'], 'notes.txt', { type: 'text/plain' })
  await assert.rejects(decodeImage(file), /notes\.txt could not be opened as an image/)
})

test('pixels go back onto a canvas, flattening paints a background', async () => {
  const log = []
  globalThis.document = fakeDocument(log)
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }) } }
  const canvas = canvasFromPixels({ data: new Uint8ClampedArray(16), width: 2, height: 2 })
  assert.deepEqual([canvas.width, canvas.height], [2, 2])
  const put = log.find(c => c[0] === 'putImageData')
  assert.ok(put[1] instanceof globalThis.ImageData)
  const flat = flattenCanvas(canvas, '#123456')
  assert.deepEqual([flat.width, flat.height], [2, 2])
  assert.ok(log.some(c => c[0] === 'fillStyle' && c[1] === '#123456'))
  assert.ok(log.some(c => c[0] === 'drawImage' && c[1] === canvas))
})

test('encoding reports the type the browser really wrote', async () => {
  globalThis.document = fakeDocument([])
  const canvas = makeCanvas(2, 2)
  const jpeg = await encodeCanvas(canvas, 'image/jpeg', 0.8)
  assert.equal(jpeg.type, 'image/jpeg')
  const webp = await encodeCanvas(canvas, 'image/webp', 0.8) // this stub, like old Safari, writes PNG instead
  assert.equal(webp.type, 'image/png')
  const offscreen = { convertToBlob: async ({ type, quality }) => new Blob([String(quality)], { type }) }
  assert.equal((await encodeCanvas(offscreen, 'image/webp', 0.5)).type, 'image/webp')
  assert.equal(typeof browserCodec.decode, 'function')
})

test('output names', () => {
  assert.equal(outputName('photo.jpeg', 'png'), 'photo.png')
  assert.equal(outputName('a.b.jpg', 'png', '_x'), 'a.b_x.png')
  assert.equal(outputName('noext', 'webp'), 'noext.webp')
  assert.equal(outputName('', 'png'), 'image.png')
  assert.equal(outputName('.hidden', 'png'), 'image.png')
})
