import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'
import { orientedPlacement, addPicturePage, picturesToPdf, jpegOrientation, isPngPicture } from './pdf-pages-orientation.js'

const PNG_1X1 = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))

/**
 * The start of a JPEG as phones write it: SOI, an APP1 Exif segment whose first IFD holds the
 * orientation (Intel or Motorola byte order), and the frame header (SOF0) with the stored size,
 * then EOI. pdf-lib reads only the frame header; the bytes are embedded as they are.
 */
function jpegBytes({ width, height, orientation, little = true }) {
  const u16 = v => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff])
  const u32 = v => (little ? [...u16(v & 0xffff), ...u16(v >>> 16)] : [...u16(v >>> 16), ...u16(v & 0xffff)])
  const segments = []
  if (orientation !== undefined) {
    const entry = [...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0]
    const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...entry, ...u32(0)]
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
    segments.push(0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body)
  }
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]
  return new Uint8Array([0xff, 0xd8, ...segments, ...sof, 0xff, 0xd9])
}

/** A point of the image's unit square on the page: [a b c d e f] applied to (u, v). */
const apply = ([a, b, c, d, e, f], [u, v]) => [a * u + c * v + e + 0, b * u + d * v + f + 0]

/** The decoded content streams of a page, and its image XObjects: [{ name, bytes }]. */
function pageParts(doc, page) {
  const contents = page.node.Contents()
  const refs = contents?.asArray ? contents.asArray() : [page.node.get(PDFName.of('Contents'))]
  const content = refs.map(ref => new TextDecoder().decode(decodePDFRawStream(doc.context.lookup(ref)).decode())).join('\n')
  const xobjects = page.node.Resources().lookup(PDFName.of('XObject'))
  const images = xobjects.entries().map(([name, ref]) => ({ name: name.decodeText(), bytes: doc.context.lookup(ref).contents }))
  return { content, images }
}

test('placement: where the stored picture lands for each EXIF orientation', () => {
  // A picture stored 40 × 20. Where its top-left, top-right and bottom-left corners must be
  // on the page (as shown: x to the right, y up), from the EXIF definitions of where the
  // 0th row and 0th column of the stored picture go.
  const corners = { topLeft: [0, 1], topRight: [1, 1], bottomLeft: [0, 0] }
  const expected = {
    1: { size: [40, 20], topLeft: [0, 20], topRight: [40, 20], bottomLeft: [0, 0] }, // row 0 at the top, column 0 on the left
    2: { size: [40, 20], topLeft: [40, 20], topRight: [0, 20], bottomLeft: [40, 0] }, // row 0 at the top, column 0 on the right
    3: { size: [40, 20], topLeft: [40, 0], topRight: [0, 0], bottomLeft: [40, 20] }, // row 0 at the bottom, column 0 on the right
    4: { size: [40, 20], topLeft: [0, 0], topRight: [40, 0], bottomLeft: [0, 20] }, // row 0 at the bottom, column 0 on the left
    5: { size: [20, 40], topLeft: [0, 40], topRight: [0, 0], bottomLeft: [20, 40] }, // row 0 on the left, column 0 at the top
    6: { size: [20, 40], topLeft: [20, 40], topRight: [20, 0], bottomLeft: [0, 40] }, // row 0 on the right, column 0 at the top
    7: { size: [20, 40], topLeft: [20, 0], topRight: [20, 40], bottomLeft: [0, 0] }, // row 0 on the right, column 0 at the bottom
    8: { size: [20, 40], topLeft: [0, 0], topRight: [0, 40], bottomLeft: [20, 0] }, // row 0 on the left, column 0 at the bottom
  }
  for (const [orientation, want] of Object.entries(expected)) {
    const placed = orientedPlacement(Number(orientation), 40, 20)
    assert.deepEqual([placed.width, placed.height], want.size, `size for orientation ${orientation}`)
    for (const [corner, point] of Object.entries(corners)) {
      assert.deepEqual(apply(placed.matrix, point), want[corner], `${corner} for orientation ${orientation}`)
    }
  }
  // Missing or unknown values draw the picture as stored.
  for (const value of [undefined, 0, 9, Number.NaN, '6']) assert.deepEqual(orientedPlacement(value, 40, 20), orientedPlacement(1, 40, 20))
})

test('a JPEG with an EXIF orientation is embedded without its metadata, not re-encoded, and drawn turned on a page of its shown size', async () => {
  for (const [orientation, little] of [[6, true], [8, false], [3, true], [2, false], [5, true], [7, false], [4, true]]) {
    const bytes = jpegBytes({ width: 40, height: 20, orientation, little })
    assert.equal(jpegOrientation(bytes), orientation)
    const doc = await PDFDocument.load(await picturesToPdf([{ bytes, type: 'image/jpeg' }]))
    const page = doc.getPage(0)
    const placed = orientedPlacement(orientation, 40, 20)
    assert.deepEqual([page.getWidth(), page.getHeight()], [placed.width, placed.height])
    const { content, images } = pageParts(doc, page)
    assert.equal(images.length, 1)
    assert.equal(content.trim(), `q\n${placed.matrix.join(' ')} cm\n/${images[0].name} Do\nQ`)
    // The frame header and end marker, byte for byte, without the EXIF block.
    assert.deepEqual(images[0].bytes, new Uint8Array([0xff, 0xd8, ...bytes.subarray(bytes.indexOf(0xc0) - 1)]))
    assert.ok(!Buffer.from(images[0].bytes).includes('Exif'), 'no EXIF in the PDF')
  }
  // A phone photo stored landscape and turned a quarter (orientation 6) becomes a portrait page.
  const doc = await PDFDocument.load(await picturesToPdf([{ bytes: jpegBytes({ width: 4032, height: 3024, orientation: 6 }), type: 'image/jpeg' }]))
  assert.deepEqual([doc.getPage(0).getWidth(), doc.getPage(0).getHeight()], [3024, 4032])
})

test('pictures without an orientation, with orientation 1, and PNGs are placed exactly as before', async () => {
  const pictures = [
    { bytes: jpegBytes({ width: 40, height: 20 }), type: 'image/jpeg' },
    { bytes: jpegBytes({ width: 30, height: 50, orientation: 1 }), type: 'image/jpeg' },
    { bytes: PNG_1X1, type: 'image/png' },
    { bytes: jpegBytes({ width: 40, height: 20, orientation: 6 }), type: 'image/jpeg' },
  ]
  // What the tool did before: every picture drawn as stored, one point per pixel.
  const before = await PDFDocument.create()
  for (const { bytes, type } of pictures) {
    const image = type === 'image/png' ? await before.embedPng(bytes) : await before.embedJpg(bytes)
    before.addPage([image.width, image.height]).drawImage(image, { x: 0, y: 0, width: image.width, height: image.height })
  }
  const old = await PDFDocument.load(await before.save())
  const now = await PDFDocument.load(await picturesToPdf(pictures))
  assert.equal(now.getPageCount(), 4)
  for (const i of [0, 1, 2]) {
    assert.deepEqual([now.getPage(i).getWidth(), now.getPage(i).getHeight()], [old.getPage(i).getWidth(), old.getPage(i).getHeight()])
    assert.equal(pageParts(now, now.getPage(i)).content, pageParts(old, old.getPage(i)).content, `page ${i + 1} is drawn the same way`)
  }
  // Only the turned photo differs.
  assert.deepEqual([now.getPage(3).getWidth(), now.getPage(3).getHeight()], [20, 40])
  assert.deepEqual([old.getPage(3).getWidth(), old.getPage(3).getHeight()], [40, 20])
})

test('addPicturePage works on any document, and an unreadable picture is reported by its position', async () => {
  const doc = await PDFDocument.create()
  const image = await doc.embedJpg(jpegBytes({ width: 10, height: 30, orientation: 8 }))
  const page = addPicturePage(doc, image, 8)
  assert.deepEqual([page.getWidth(), page.getHeight()], [30, 10])
  assert.deepEqual([addPicturePage(doc, image).getWidth(), addPicturePage(doc, image, 1).getHeight()], [10, 30])
  await assert.rejects(
    picturesToPdf([{ bytes: PNG_1X1, type: 'image/png' }, { bytes: new Uint8Array([1, 2, 3, 4]), type: 'image/jpeg' }]),
    error => error.index === 1 && /Picture 2/.test(error.message),
  )
  await assert.rejects(picturesToPdf([{ bytes: new TextEncoder().encode('not a picture'), type: 'image/png' }]), error => error.index === 0)
})

test('a PNG saved as .jpg, or a JPEG saved as .png, is read by its bytes', async () => {
  assert.equal(isPngPicture(PNG_1X1, 'image/jpeg'), true)
  assert.equal(isPngPicture(jpegBytes({ width: 8, height: 8 }), 'image/png'), false)
  assert.equal(isPngPicture(new Uint8Array([1, 2, 3]), 'image/png'), true, 'unknown bytes: the type decides')
  assert.equal(isPngPicture(new Uint8Array([1, 2, 3]), 'image/jpeg'), false)
  const doc = await PDFDocument.load(await picturesToPdf([
    { bytes: PNG_1X1, type: 'image/jpeg' },
    { bytes: jpegBytes({ width: 40, height: 20, orientation: 6 }), type: 'image/png' },
  ]))
  assert.deepEqual(doc.getPages().map(page => [page.getWidth(), page.getHeight()]), [[1, 1], [20, 40]], 'the photo is still turned by its EXIF orientation')
})
