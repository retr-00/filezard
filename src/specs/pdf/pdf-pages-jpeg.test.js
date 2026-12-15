import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import { jpegForPdf, jpegOrientation } from './pdf-pages-jpeg.js'
import { picturesToPdf } from './pdf-pages-orientation.js'
import { buildPlanPdf } from './pdf-pages-plan.js'

// Real JPEGs (to check that nothing but metadata changes) need an encoder and a decoder in Node.
// pdfjs-dist installs @napi-rs/canvas as an optional dependency; without it those checks are skipped.
let canvas = null
try {
  canvas = await import('@napi-rs/canvas')
} catch {
  canvas = null
}

const ascii = text => [...text].map(c => c.charCodeAt(0))
const segment = (marker, payload) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload]
const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, 'latin1'))

/** EXIF as phones write it: the orientation, the camera make, and a GPS directory (52.52 N, 13.41 E). */
function exifSegment(orientation = 6) {
  const t = []
  const u16 = v => t.push(v & 255, v >> 8)
  const u32 = v => t.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255)
  t.push(0x49, 0x49); u16(42); u32(8) // little-endian TIFF, IFD0 at 8
  u16(3) // IFD0: Orientation, Make, GPSInfo (8 + 2 + 36 + 4 = 50)
  u16(0x0112); u16(3); u32(1); u16(orientation); u16(0)
  u16(0x010f); u16(2); u32(12); u32(50) // Make -> 50
  u16(0x8825); u16(4); u32(1); u32(62) // GPSInfo -> 62
  u32(0)
  t.push(...ascii('PhoneMaker\0\0')) // 50..61
  u16(2) // GPS IFD at 62: latitude ref and latitude (2 + 24 + 4 = 30) -> rationals at 92
  u16(1); u16(2); u32(2); t.push(0x4e, 0, 0, 0)
  u16(2); u16(5); u32(3); u32(92)
  u32(0)
  for (const [n, d] of [[52, 1], [31, 1], [1200, 100]]) { u32(n); u32(d) }
  return segment(0xe1, [...ascii('Exif\0\0'), ...t])
}

const ICC = segment(0xe2, ascii('ICC_PROFILE\0\x01\x01fake-profile'))
const ADOBE = segment(0xee, ascii('Adobe\0\x64\0\0\0\0\x01'))

/** Everything a phone or an editor may add to a JPEG, before its own segments and after its end. */
function withMetadata(jpeg, orientation = 6) {
  const head = [
    ...exifSegment(orientation),
    ...segment(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>CreatorTool=SecretApp</x:xmpmeta>')),
    ...ICC,
    ...segment(0xe2, ascii('MPF\0picture-index')),
    ...segment(0xed, ascii('Photoshop 3.0\0IPTC-caption')),
    ...segment(0xe0, ascii('CIFF\0canon-maker-notes')),
    ...segment(0xfe, ascii('a secret comment')),
    ...ADOBE,
  ]
  const tail = ascii('....ftypmp42 motion-photo-video')
  return new Uint8Array([0xff, 0xd8, ...head, ...jpeg.subarray(2), ...tail])
}

// A synthetic JPEG with tables, a frame header and two scans (as progressive files have).
const DQT = segment(0xdb, [0, ...new Array(64).fill(1)])
const SOF2 = segment(0xc2, [8, 0, 16, 0, 16, 1, 1, 0x11, 0])
const DHT = segment(0xc4, [0, ...new Array(16).fill(0)])
const SOS = segment(0xda, [1, 1, 0, 0, 63, 0])
const SCAN1 = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56] // a stuffed byte and a restart marker inside
const SCAN2 = [0x78, 0x9a]
const IMAGE = [...DQT, ...SOF2, ...DHT, ...SOS, ...SCAN1, ...DHT, ...SOS, ...SCAN2]

/** The synthetic JPEG, with a comment between its two scans. */
function syntheticJpeg() {
  return new Uint8Array([0xff, 0xd8, ...DQT, ...SOF2, ...DHT, ...SOS, ...SCAN1, ...segment(0xfe, ascii('between scans')), ...DHT, ...SOS, ...SCAN2, 0xff, 0xd9])
}

const METADATA = ['Exif', 'PhoneMaker', 'ns.adobe.com/xap', 'SecretApp', 'MPF', 'Photoshop', 'IPTC-caption', 'CIFF', 'canon-maker-notes', 'a secret comment', 'ftypmp42', 'between scans']

test('jpegForPdf leaves out EXIF, GPS, XMP, IPTC, comments, vendor blocks and data after the image', () => {
  const plain = syntheticJpeg()
  const photo = withMetadata(plain)
  for (const text of METADATA.filter(t => t !== 'between scans')) assert.ok(has(photo, text), `the test photo holds ${text}`)
  assert.equal(jpegOrientation(photo), 6)
  const out = jpegForPdf(photo)
  for (const text of METADATA) assert.ok(!has(out, text), `${text} is left out`)
  assert.ok(has(out, 'ICC_PROFILE') && has(out, 'Adobe'), 'the colour profile and the Adobe colour marker stay')
  assert.equal(jpegOrientation(out), 1, 'the orientation goes too (read it first)')
  // The colour segments, then the tables, frame header and both scans, byte for byte.
  assert.deepEqual(out, new Uint8Array([0xff, 0xd8, ...ICC, ...ADOBE, ...IMAGE, 0xff, 0xd9]))
  assert.deepEqual(jpegForPdf(out), out, 'cleaning twice changes nothing')
})

test('jpegForPdf keeps damaged JPEGs readable without keeping their metadata', () => {
  const photo = withMetadata(syntheticJpeg())
  // Cut short: no end marker (stripJpeg refuses it).
  const cut = photo.subarray(0, photo.length - 40)
  const fromCut = jpegForPdf(cut)
  for (const text of METADATA) assert.ok(!has(fromCut, text), `${text} is left out of a cut-short file`)
  assert.deepEqual([...fromCut.subarray(-2)], [0xff, 0xd9], 'an end marker is added')
  assert.ok(has(fromCut, '\xff\xc2'), 'the frame header is kept')
  // Stray bytes between two segments (another thing stripJpeg refuses).
  const exif = exifSegment()
  const stray = new Uint8Array([0xff, 0xd8, ...exif, 0x00, 0x00, 0x13, ...syntheticJpeg().subarray(2)])
  const fromStray = jpegForPdf(stray)
  assert.deepEqual(fromStray, new Uint8Array([0xff, 0xd8, ...IMAGE, 0xff, 0xd9]))
  // No frame header at all: an empty JPEG, never the original.
  assert.deepEqual([...jpegForPdf(new Uint8Array([0xff, 0xd8, 0xff, ...exif.slice(1)]))], [0xff, 0xd8, 0xff, 0xd9])
  // Not a JPEG: returned as it is, for the PDF library to refuse.
  const text = new TextEncoder().encode('not a picture')
  assert.equal(jpegForPdf(text), text)
})

test('jpegForPdf: a real photo decodes to exactly the same pixels', { skip: canvas ? false : 'needs @napi-rs/canvas (an optional dependency of pdfjs-dist)' }, async () => {
  const c = canvas.createCanvas(48, 32)
  const ctx = c.getContext('2d')
  const gradient = ctx.createLinearGradient(0, 0, 48, 32)
  gradient.addColorStop(0, '#123456')
  gradient.addColorStop(1, '#fedcba')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 48, 32)
  const plain = new Uint8Array(c.toBuffer('image/jpeg'))
  const photo = withMetadata(plain, 1)
  const out = jpegForPdf(photo)
  for (const text of METADATA) assert.ok(!has(out, text), `${text} is left out`)
  const pixels = async (bytes) => {
    const image = await canvas.loadImage(Buffer.from(bytes))
    const draw = canvas.createCanvas(image.width, image.height)
    draw.getContext('2d').drawImage(image, 0, 0)
    return draw.getContext('2d').getImageData(0, 0, image.width, image.height).data
  }
  assert.deepEqual(await pixels(out), await pixels(plain))
})

/** The bytes of every JPEG image stream in a PDF. */
async function embeddedJpegs(pdf) {
  const doc = await PDFDocument.load(pdf)
  const out = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Filter')) === PDFName.of('DCTDecode')) out.push(obj.contents)
  }
  return out
}

test('Images to PDF and PDF Page Studio embed photos without their metadata, still turned the right way', async () => {
  const photo = withMetadata(syntheticJpeg(), 6)
  const fromImages = await picturesToPdf([{ bytes: photo, type: 'image/jpeg' }])
  const [embedded] = await embeddedJpegs(fromImages)
  for (const text of METADATA) assert.ok(!has(embedded, text), `${text} is not in the Images to PDF file`)
  const page = (await PDFDocument.load(fromImages)).getPage(0)
  assert.deepEqual([page.getWidth(), page.getHeight()], [16, 16], 'the 16 x 16 picture gets its own page')

  const base = await PDFDocument.create()
  base.addPage([200, 200]).drawText('Cover', { x: 20, y: 150, size: 12, font: await base.embedFont(StandardFonts.Helvetica) })
  const sources = [{ kind: 'pdf', bytes: await base.save(), name: 'a.pdf' }, { kind: 'image', bytes: photo, type: 'image/jpeg', name: 'photo.jpg' }]
  const fromStudio = await buildPlanPdf(sources, [{ id: 'a', source: 0, page: 0, rotate: 0 }, { id: 'b', source: 1, page: 0, rotate: 0 }])
  const [inStudio] = await embeddedJpegs(fromStudio)
  for (const text of METADATA) assert.ok(!has(inStudio, text), `${text} is not in the PDF Page Studio file`)
})
