import { test } from 'node:test'
import assert from 'node:assert/strict'
import { imageInfo } from './image-info.js'
import * as F from './metadata.fixtures.js'

const te = new TextEncoder()
const u16le = n => new Uint8Array([n & 255, n >> 8])
const u32le = n => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255])
const u32be = n => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
const detail = (info, label) => info.details.find(d => d.label === label)?.value

test('JPEG: size and encoding from the frame header, past metadata', () => {
  const baseline = imageInfo(F.concat(F.SOI, F.app0Jfif(), F.app1Exif(F.cameraTiff()), F.jpegTables(), F.jpegScan(), F.EOI))
  assert.equal(baseline.format, 'JPEG')
  assert.equal(baseline.mime, 'image/jpeg')
  assert.equal(baseline.width, 64)
  assert.equal(baseline.height, 48)
  assert.equal(detail(baseline, 'Encoding'), 'Baseline')
  assert.equal(detail(baseline, 'Colour'), 'Colour (YCbCr)')
  const progressive = imageInfo(F.concat(F.SOI, F.segment(0xc2, new Uint8Array([8, 0x0b, 0xb8, 0x0f, 0xa0, 1, 1, 0x11, 0])), F.EOI))
  assert.deepEqual([progressive.width, progressive.height], [4000, 3000])
  assert.equal(detail(progressive, 'Encoding'), 'Progressive')
  assert.equal(detail(progressive, 'Colour'), 'Greyscale')
  // No frame header before the scan: format known, size not.
  assert.deepEqual([imageInfo(F.concat(F.SOI, F.jpegScan(), F.EOI)).width], [null])
})

test('PNG, including animated PNG', () => {
  const png = imageInfo(F.concat(F.PNG_SIGNATURE, F.ihdr(1920, 1080), F.pngIdat(), F.pngIend()))
  assert.deepEqual([png.format, png.width, png.height], ['PNG', 1920, 1080])
  assert.equal(detail(png, 'Colour'), 'RGB with alpha')
  assert.equal(detail(png, 'Animated'), undefined)
  const apng = imageInfo(F.concat(F.PNG_SIGNATURE, F.ihdr(10, 10), F.pngChunk('acTL', new Uint8Array(8)), F.pngIdat(), F.pngIend()))
  assert.equal(detail(apng, 'Animated'), 'Yes (APNG)')
})

test('WebP: extended, lossless and lossy headers', () => {
  const extended = imageInfo(F.webp(F.vp8x(0x10 | 0x02, 3000, 2000), F.vp8l()))
  assert.deepEqual([extended.format, extended.width, extended.height], ['WebP', 3000, 2000])
  assert.equal(detail(extended, 'Transparency'), 'Yes')
  assert.equal(detail(extended, 'Animated'), 'Yes')
  const lossless = imageInfo(F.webp(F.vp8l(640, 480)))
  assert.deepEqual([lossless.width, lossless.height], [640, 480])
  const frame = F.concat(new Uint8Array([0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a]), u16le(800), u16le(600), new Uint8Array(10))
  const lossy = imageInfo(F.webp(F.riffChunk('VP8 ', frame)))
  assert.deepEqual([lossy.width, lossy.height], [800, 600])
  assert.equal(detail(lossy, 'Compression'), 'Lossy (VP8)')
})

test('GIF, BMP and TIFF', () => {
  const gif = imageInfo(F.concat(te.encode('GIF89a'), u16le(320), u16le(200), new Uint8Array(10)))
  assert.deepEqual([gif.format, gif.width, gif.height], ['GIF', 320, 200])
  const bmpHeader = new Uint8Array(54)
  bmpHeader.set(te.encode('BM'), 0)
  bmpHeader.set(u32le(100), 18)
  bmpHeader.set(u32le(-50 >>> 0), 22) // top-down bitmaps store a negative height
  bmpHeader.set(u16le(24), 28)
  const bmp = imageInfo(bmpHeader)
  assert.deepEqual([bmp.format, bmp.width, bmp.height], ['BMP', 100, 50])
  const tiff = F.buildTiff({ ifd0: [{ tag: 256, type: 4, value: [6000] }, { tag: 257, type: 3, value: [4000] }] })
  assert.deepEqual([imageInfo(tiff).format, imageInfo(tiff).width, imageInfo(tiff).height], ['TIFF', 6000, 4000])
  const le = F.buildTiff({ littleEndian: true, ifd0: [{ tag: 256, type: 3, value: [12] }, { tag: 257, type: 3, value: [34] }] })
  assert.deepEqual([imageInfo(le).width, imageInfo(le).height], [12, 34])
})

test('HEIC and AVIF: the largest ispe box is the picture', () => {
  const box = (type, payload) => F.concat(u32be(8 + payload.length), te.encode(type), payload)
  const ispe = (w, h) => box('ispe', F.concat(new Uint8Array(4), u32be(w), u32be(h)))
  const heic = F.concat(box('ftyp', F.concat(te.encode('heic'), new Uint8Array(4), te.encode('mif1heic'))), box('meta', F.concat(ispe(512, 512), ispe(4032, 3024), ispe(256, 192))))
  const info = imageInfo(heic)
  assert.deepEqual([info.format, info.mime, info.width, info.height], ['HEIC', 'image/heic', 4032, 3024])
  const avif = F.concat(box('ftyp', F.concat(te.encode('avif'), new Uint8Array(4))), box('meta', ispe(1200, 800)))
  assert.deepEqual([imageInfo(avif).format, imageInfo(avif).width], ['AVIF', 1200])
})

test('unknown and cut-short data does not throw', () => {
  assert.equal(imageInfo(te.encode('hello world, not an image')), null)
  assert.equal(imageInfo(new Uint8Array(0)), null)
  for (const sample of [F.concat(F.SOI, new Uint8Array([0xff])), F.PNG_SIGNATURE, te.encode('RIFF\0\0\0\0WEBPVP8X'), te.encode('GIF89a'), te.encode('II*\0\x08\0\0\0')]) {
    assert.doesNotThrow(() => imageInfo(sample))
  }
})
