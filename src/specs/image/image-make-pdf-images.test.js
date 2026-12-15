import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { readFile } from 'node:fs/promises'
import { PDFDocument, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } from 'pdf-lib'
import { toRgba, extractPdfImages, pdfError, extractPdfImagesSpec, BundledWasmFactory } from './image-make-pdf-images.js'
import { crc32 } from '../files/files-util.js'
import { PNG_SIGNATURE } from './image-make-ico.js'

/** A real PNG (8-bit RGBA) whose pixels come from rgba(x, y). */
function makePng(width, height, rgba) {
  const chunk = (type, data) => {
    const body = new Uint8Array(4 + data.length)
    body.set([...type].map(c => c.charCodeAt(0)))
    body.set(data, 4)
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    out.set(body, 4)
    view.setUint32(8 + data.length, crc32(body))
    return out
  }
  const ihdr = new Uint8Array(13)
  const v = new DataView(ihdr.buffer)
  v.setUint32(0, width)
  v.setUint32(4, height)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const raw = new Uint8Array(height * (1 + width * 4))
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(rgba(x, y), y * (1 + width * 4) + 1 + x * 4)
  const parts = [new Uint8Array(PNG_SIGNATURE), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

const gradient = (x, y) => [x * 40, y * 60, 100, 255]
const holey = (x) => [0, 0, 255, x === 1 ? 0 : 255]

async function samplePdf() {
  const doc = await PDFDocument.create()
  const a = await doc.embedPng(makePng(6, 4, gradient))
  const b = await doc.embedPng(makePng(3, 3, holey))
  const tiny = await doc.embedPng(makePng(2, 2, () => [9, 9, 9, 255]))
  const p1 = doc.addPage([200, 200])
  p1.drawImage(a, { x: 10, y: 10, width: 60, height: 40 })
  p1.drawImage(b, { x: 100, y: 100, width: 30, height: 30 })
  p1.drawImage(tiny, { x: 150, y: 150, width: 8, height: 8 })
  const p2 = doc.addPage([200, 200])
  p2.drawImage(a, { x: 10, y: 10, width: 120, height: 80 })
  p2.drawText('No picture here')
  return doc.save()
}

const loadPdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs')

test('pdf.js pixel layouts become RGBA', () => {
  assert.deepEqual([...toRgba({ width: 2, height: 1, kind: 2, data: new Uint8Array([1, 2, 3, 4, 5, 6]) })], [1, 2, 3, 255, 4, 5, 6, 255])
  const rgba = new Uint8ClampedArray([1, 2, 3, 4])
  assert.deepEqual([...toRgba({ width: 1, height: 1, kind: 3, data: rgba })], [1, 2, 3, 4])
  // 1 bit per pixel, rows padded to a byte, set bits white: 10 / 01 on a 2 × 2 image.
  const bits = toRgba({ width: 2, height: 2, kind: 1, data: new Uint8Array([0b10000000, 0b01000000]) })
  assert.deepEqual([...bits], [255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255])
  assert.throws(() => toRgba({ width: 2, height: 2, kind: 9, data: new Uint8Array(5) }), /could not be read/)
})

test('the pictures placed in a PDF come out at their own pixel size and colours', async () => {
  const pdfjs = await loadPdfjs()
  const found = []
  const result = await extractPdfImages(pdfjs, await samplePdf(), {
    minSize: 0,
    onImage: ({ page, index, width, height, image }) => { found.push({ page, index, width, height, rgba: toRgba(image) }) },
  })
  assert.equal(result.pages, 2)
  const sizes = found.map(f => `${f.page}:${f.width}x${f.height}`)
  assert.ok(sizes.includes('1:6x4'), sizes.join(' '))
  assert.ok(sizes.includes('1:3x3'))
  assert.ok(sizes.includes('1:2x2'))
  const a = found.find(f => f.width === 6)
  const px = (img, x, y) => [...img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)]
  assert.deepEqual(px(a, 2, 1), [80, 60, 100, 255])
  assert.deepEqual(px(a, 5, 3), [200, 180, 100, 255])
  // The transparent column of the second picture comes through its soft mask.
  const b = found.find(f => f.width === 3)
  assert.equal(px(b, 1, 0)[3], 0)
  assert.deepEqual(px(b, 0, 0), [0, 0, 255, 255])
})

test('small pictures can be skipped', async () => {
  const pdfjs = await loadPdfjs()
  const found = []
  const result = await extractPdfImages(pdfjs, await samplePdf(), { minSize: 3, onImage: f => { found.push(f) } })
  assert.ok(!found.some(f => f.width === 2))
  assert.equal(result.skipped, 1)
})

test('broken files get plain errors', async () => {
  const pdfjs = await loadPdfjs()
  await assert.rejects(() => extractPdfImages(pdfjs, new Uint8Array([1, 2, 3, 4, 5]), {}), (e) => /not a valid PDF|could not be read/.test(pdfError(e)))
  assert.match(pdfError({ name: 'PasswordException' }), /password/)
  assert.match(pdfError({ name: 'InvalidPDFException' }), /not a valid PDF/)
  assert.equal(extractPdfImagesSpec.accept, '.pdf,application/pdf')
})

test('a PDF that does not open has its loading task (and worker) ended', async () => {
  let destroyed = false
  const failure = Object.assign(new Error('bad'), { name: 'InvalidPDFException' })
  const fake = {
    OPS: { paintImageXObject: 1, paintImageXObjectRepeat: 2, paintInlineImageXObject: 3 },
    getDocument: () => ({ promise: Promise.reject(failure), destroy: async () => { destroyed = true } }),
  }
  await assert.rejects(() => extractPdfImages(fake, new Uint8Array(4)), e => e === failure)
  assert.equal(destroyed, true)
})

// A 4 × 3 JPEG 2000 picture (lossless; pixel (x, y) is [60x, 100y, 200 - 30x]), made for this test.
const JP2 = Buffer.from('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAAwAAAAQAAwcHAAAAAAAPY29scgEAAAAAABAAAACtanAyY/9P/1EALwAAAAAABAAAAAMAAAAAAAAAAAAAAAQAAAADAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAEEBAAB/1wAB0BASEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAMgAB/5PfgCAJXc4h34AgBkKe68+0EAKgMDzD6gMADPePgMHzgwAOBUv/2Q==', 'base64')

/** A one-page PDF showing the JPEG 2000 picture (stored as it is, with /JPXDecode). */
async function jpxPdf() {
  const doc = await PDFDocument.create()
  const stream = doc.context.stream(new Uint8Array(JP2), { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 3, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'JPXDecode' })
  const page = doc.addPage([100, 100])
  const name = page.node.newXObject('Im', doc.context.register(stream))
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(40, 0, 0, 30, 10, 10), drawObject(name), popGraphicsState())
  return doc.save()
}

/** Serves pdf.js's decoders from node_modules, as BundledWasmFactory does from the built site. */
class NodeWasmFiles {
  async fetch({ filename }) {
    return new Uint8Array(await readFile(new URL(`../../../node_modules/pdfjs-dist/wasm/${filename}`, import.meta.url)))
  }
}

test('JPEG 2000 pictures are decoded with the bundled decoder, and counted when they cannot be', async () => {
  const pdfjs = await loadPdfjs()
  // Without the decoder pdf.js hands back nothing for the picture: it is counted, not lost silently.
  const none = []
  const without = await extractPdfImages(pdfjs, await jpxPdf(), { onImage: f => { none.push(f) } })
  assert.equal(none.length, 0)
  assert.equal(without.failed, 1)
  assert.equal(without.found, 0)
  const found = []
  const result = await extractPdfImages(pdfjs, await jpxPdf(), { WasmFactory: NodeWasmFiles, onImage: f => { found.push(f) } })
  assert.equal(result.failed, 0)
  assert.equal(found.length, 1)
  assert.equal(found[0].width, 4)
  assert.equal(found[0].height, 3)
  const rgba = toRgba(found[0].image)
  for (const [x, y] of [[0, 0], [3, 0], [1, 2], [3, 2]]) {
    assert.deepEqual([...rgba.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4)], [60 * x, 100 * y, 200 - 30 * x, 255])
  }
})

test('the bundled decoder factory only serves files it knows', async () => {
  await assert.rejects(() => new BundledWasmFactory().fetch({ filename: 'qcms_bg.wasm' }), /No bundled decoder/)
})
