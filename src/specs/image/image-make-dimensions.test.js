import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tiffTags, jpegMeta, pngDpi, heifRotation, describeImage, describeFile, aspectRatio, printSize, dimensionReport, imageDimensions } from './image-make-dimensions.js'
import { buildIco, PNG_SIGNATURE } from './image-make-ico.js'

const bytes = (...parts) => new Uint8Array(parts.flat())
const ascii = s => [...s].map(c => c.charCodeAt(0))
const be16 = n => [(n >> 8) & 255, n & 255]
const be32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]

/** A JPEG header: optional JFIF density, optional EXIF orientation, and the frame size. */
function jpeg({ width, height, orientation, jfif }) {
  const parts = [[0xff, 0xd8]]
  if (jfif) parts.push([0xff, 0xe0, ...be16(16), ...ascii('JFIF'), 0, 1, 1, jfif.units, ...be16(jfif.x), ...be16(jfif.y), 0, 0])
  if (orientation) {
    // Little-endian TIFF with one IFD entry: orientation (0x0112), SHORT, 1 value.
    const tiff = [...ascii('II'), 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0]
    parts.push([0xff, 0xe1, ...be16(2 + 6 + tiff.length), ...ascii('Exif'), 0, 0, ...tiff])
  }
  parts.push([0xff, 0xc0, ...be16(17), 8, ...be16(height), ...be16(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])
  parts.push([0xff, 0xd9])
  return bytes(...parts)
}

/** A PNG header with an optional pHYs chunk (pixels per metre). */
function png(width, height, ppm) {
  const ihdr = [...be32(13), ...ascii('IHDR'), ...be32(width), ...be32(height), 8, 6, 0, 0, 0, 0, 0, 0, 0]
  const phys = ppm ? [...be32(9), ...ascii('pHYs'), ...be32(ppm), ...be32(ppm), 1, 0, 0, 0, 0] : []
  return bytes(PNG_SIGNATURE, ihdr, phys, [...be32(0), ...ascii('IEND'), 0, 0, 0, 0])
}

test('EXIF tags are read from TIFF blocks in either byte order', () => {
  const le = bytes(ascii('II'), [42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 8, 0, 0, 0])
  assert.equal(tiffTags(le).orientation, 8)
  const be = bytes(ascii('MM'), [0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0])
  assert.equal(tiffTags(be).orientation, 6)
  assert.deepEqual(tiffTags(bytes([1, 2, 3])), {})
})

test('JPEG: sideways phone photos are reported as shown', () => {
  const upright = describeImage(jpeg({ width: 4032, height: 3024 }))
  assert.equal(upright.width, 4032)
  assert.equal(upright.rotated, false)
  const turned = describeImage(jpeg({ width: 4032, height: 3024, orientation: 6 }))
  assert.equal(turned.width, 3024)
  assert.equal(turned.height, 4032)
  assert.deepEqual(turned.stored, { width: 4032, height: 3024 })
  assert.equal(describeImage(jpeg({ width: 40, height: 30, orientation: 3 })).width, 40)
})

test('resolution from JFIF (inches or centimetres) and PNG pHYs', () => {
  assert.deepEqual(jpegMeta(jpeg({ width: 1, height: 1, jfif: { units: 1, x: 300, y: 300 } })).jfif, { x: 300, y: 300 })
  assert.deepEqual(describeImage(jpeg({ width: 10, height: 10, jfif: { units: 2, x: 100, y: 100 } })).dpi, { x: 254, y: 254 })
  assert.equal(describeImage(jpeg({ width: 10, height: 10, jfif: { units: 0, x: 1, y: 1 } })).dpi, null)
  const dpi = pngDpi(png(10, 10, 11811))
  assert.ok(Math.abs(dpi.x - 300) < 0.01)
  assert.equal(pngDpi(png(10, 10)), null)
  assert.equal(describeImage(png(640, 480)).width, 640)
})

test('HEIF rotation boxes turn the reported size', () => {
  assert.equal(heifRotation(bytes([0, 0, 0, 9], ascii('irot'), [1])), 1)
  assert.equal(heifRotation(bytes([0, 0, 0, 9], ascii('irot'), [2])), 2)
  assert.equal(heifRotation(bytes([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), 0)
})

test('SVG and ICO sizes', () => {
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"></svg>')
  assert.deepEqual(describeImage(svg, 'logo.svg'), { format: 'SVG', width: 24, height: 12, vector: true, source: 'viewBox', dpi: null, rotated: false })
  const ico = buildIco([{ png: png(16, 16) }, { png: png(48, 48) }])
  const info = describeImage(ico, 'favicon.ico')
  assert.equal(info.format, 'ICO')
  assert.equal(info.width, 48)
  assert.deepEqual(info.sizes, [16, 48])
  assert.equal(describeImage(new Uint8Array([1, 2, 3]), 'x.bin'), null)
})

test('aspect ratios: exact when simple, nearest common otherwise', () => {
  assert.equal(aspectRatio(1920, 1080).label, '16:9')
  assert.equal(aspectRatio(4032, 3024).label, '4:3')
  assert.equal(aspectRatio(1366, 768).label, '≈ 16:9')
  assert.equal(aspectRatio(1170, 2532).label, '1:2.16')
  assert.equal(aspectRatio(1000, 1000).label, '1:1')
  assert.equal(aspectRatio(0, 10).label, '—')
})

test('print sizes', () => {
  assert.equal(printSize(3000, 2000, { x: 300, y: 300 }), '10 × 6.67 in (25.4 × 16.9 cm)')
})

test('the report: table for people, plain numbers in the CSV', () => {
  const report = dimensionReport([
    { name: '=cmd.jpg', size: 2048, info: { format: 'JPEG', width: 1920, height: 1080, dpi: { x: 72, y: 72 } } },
    { name: 'notes.txt', size: 10, info: null },
  ])
  assert.deepEqual(report.rows[0], ['=cmd.jpg', 'JPEG', '1,920 px', '1,080 px', '16:9', '2.07', '72 dpi', '2.00 KB'])
  assert.equal(report.rows[1][1], 'Not recognised')
  const lines = report.csv.trim().split('\r\n')
  assert.equal(lines[0], 'File,Format,Width (px),Height (px),Aspect ratio,Megapixels,DPI,Bytes')
  assert.equal(lines[1], "'=cmd.jpg,JPEG,1920,1080,16:9,2.07,72,2048")
})

test('only the start of a file is read, unless its size is further in', async () => {
  // A small photo: the first megabyte holds the header.
  const read = []
  const spy = (bytes, name) => {
    const file = new File([bytes], name)
    const slice = file.slice.bind(file)
    file.slice = (start, end) => { read.push(Math.min(end, file.size) - start); return slice(start, end) }
    return file
  }
  const big = new Uint8Array(3 * 1024 * 1024)
  big.set(jpeg({ width: 640, height: 480 }).subarray(0, 23))
  assert.equal((await describeFile(spy(big, 'big.jpg'))).width, 640)
  assert.deepEqual(read, [1024 * 1024])
  // A JPEG whose frame header comes after 1.5 MB of other segments is still measured.
  read.length = 0
  const segment = [0xff, 0xef, 0xff, 0xff, ...new Array(65533).fill(0)]
  const late = bytes([0xff, 0xd8], ...Array.from({ length: 24 }, () => segment), [0xff, 0xc0, ...be16(17), 8, ...be16(300), ...be16(400), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], [0xff, 0xd9])
  const info = await describeFile(spy(late, 'late.jpg'))
  assert.equal(info.width, 400)
  assert.equal(info.height, 300)
  assert.deepEqual(read, [1024 * 1024, late.length])
})

test('the checker runs on files in Node and reports one picture in detail', async () => {
  const file = new File([jpeg({ width: 4032, height: 3024, orientation: 6 })], 'phone.jpg', { type: 'image/jpeg' })
  const result = await imageDimensions.run([file], {}, {})
  assert.equal(result.stats.find(s => s.label === 'Width').value, '3,024 px')
  assert.equal(result.stats.find(s => s.label === 'Orientation').value, 'Portrait')
  assert.match(result.note, /Stored as 4032 × 3024/)
  const two = await imageDimensions.run([file, new File([png(10, 20)], 'a.png')], {}, {})
  assert.equal(two.table.rows.length, 2)
  assert.equal(two.textFilename, 'image-dimensions.csv')
  const none = await imageDimensions.run([new File(['hello'], 'a.txt')], {}, {})
  assert.match(none.error, /not a picture/)
})
