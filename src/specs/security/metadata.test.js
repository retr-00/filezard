import { test } from 'node:test'
import assert from 'node:assert/strict'
import exifr from 'exifr'
import { specValues } from '../util.js'
import {
  crc32, detectFormat, tiffSummary, orientationTiff, stripJpeg, stripPng, stripWebp, stripMetadata, webpChunks,
  ImageFormatError, VP8X_FLAGS, uniqueNames, removalSummary, exifRemover,
} from './metadata.js'
import * as F from './metadata.fixtures.js'

const te = new TextEncoder()
const EXIF_JPEG_HEADER = te.encode('Exif\0\0')
const orientationApp1 = o => F.segment(0xe1, F.concat(EXIF_JPEG_HEADER, orientationTiff(o)))
const whats = result => result.removed.map(r => r.what)
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

test('CRC-32 check value and PNG chunk CRCs', () => {
  assert.equal(crc32(te.encode('123456789')), 0xcbf43926)
  assert.equal(crc32(new Uint8Array(0)), 0)
  // The CRC of an IEND chunk is a well-known constant.
  assert.deepEqual([...F.pngIend().subarray(8)], [0xae, 0x42, 0x60, 0x82])
})

test('EXIF summary: orientation and GPS, in both byte orders, and garbage', () => {
  assert.deepEqual(tiffSummary(F.cameraTiff()), { orientation: 6, hasGps: true })
  assert.deepEqual(tiffSummary(F.cameraTiff({ littleEndian: true, orientation: 3 })), { orientation: 3, hasGps: true })
  assert.deepEqual(tiffSummary(F.cameraTiff({ gps: false, orientation: 1 })), { orientation: 1, hasGps: false })
  assert.deepEqual(tiffSummary(new Uint8Array([1, 2, 3])), { orientation: null, hasGps: false })
  assert.deepEqual(tiffSummary(te.encode('MM\0*\0\0\xff\xff')), { orientation: null, hasGps: false })
  assert.deepEqual(tiffSummary(orientationTiff(8)), { orientation: 8, hasGps: false })
})

test('the orientation-only EXIF block is valid EXIF that holds nothing else', async () => {
  const tags = await exifr.parse(orientationTiff(6), { mergeOutput: true, translateValues: false })
  assert.deepEqual(tags, { Orientation: 6 })
})

// A JPEG with every kind of metadata, then the image structure, then extra data after the end.
function richJpeg() {
  const parts = {
    jfif: F.app0Jfif(), exif: F.app1Exif(F.cameraTiff()), xmp: F.app1Xmp(), icc: F.app2Icc(), mpf: F.app2Mpf(),
    iptc: F.app13Iptc(), com: F.comment('Shot on my holiday'), adobe: F.app14Adobe(), tables: F.jpegTables(), scan: F.jpegScan(),
    trailing: new Uint8Array(100).fill(0x77),
  }
  const bytes = F.concat(F.SOI, parts.jfif, parts.exif, parts.xmp, parts.icc, parts.mpf, parts.iptc, parts.com, parts.adobe, parts.tables, parts.scan, F.EOI, parts.trailing)
  return { bytes, parts }
}

test('JPEG: metadata segments go, image segments stay byte for byte', () => {
  const { bytes, parts } = richJpeg()
  const result = stripJpeg(bytes)
  assert.deepEqual(result.bytes, F.concat(F.SOI, parts.jfif, orientationApp1(6), parts.icc, parts.adobe, parts.tables, parts.scan, F.EOI))
  assert.deepEqual(whats(result), ['EXIF (with GPS location)', 'XMP', 'Picture index (MPF)', 'IPTC / Photoshop', 'Comment', 'Data after the image (such as extra pictures or previews)'])
  assert.deepEqual(result.removed.map(r => r.bytes), [parts.exif.length, parts.xmp.length, parts.mpf.length, parts.iptc.length, parts.com.length, 100])
  assert.deepEqual(result.kept, ['Colour profile', 'Rotation setting'])
  assert.equal(result.orientation, 6)
  assert.equal(result.hasGps, true)

  const bare = stripJpeg(bytes, { keepOrientation: false, keepColorProfile: false })
  assert.deepEqual(bare.bytes, F.concat(F.SOI, parts.jfif, parts.adobe, parts.tables, parts.scan, F.EOI))
  assert.ok(whats(bare).includes('Colour profile (ICC)'))
})

test('JPEG: the cleaned file has no EXIF, GPS, XMP or IPTC left', async () => {
  const { bytes } = richJpeg()
  const before = await exifr.parse(bytes, { mergeOutput: false, xmp: true, iptc: true, gps: true })
  assert.ok(before.gps && before.xmp && before.iptc)
  const after = await exifr.parse(stripJpeg(bytes).bytes, { mergeOutput: false, xmp: true, iptc: true, gps: true, translateValues: false })
  assert.deepEqual(after.ifd0, { Orientation: 6 })
  for (const group of ['exif', 'gps', 'xmp', 'iptc']) assert.equal(after[group], undefined, group)
  assert.equal(await exifr.parse(stripJpeg(bytes, { keepOrientation: false }).bytes, { gps: true, xmp: true, iptc: true }), undefined)
})

test('JPEG: the orientation goes after the JFIF header, or straight after SOI without one', () => {
  const noJfif = F.concat(F.SOI, F.app1Exif(F.cameraTiff({ orientation: 8 })), F.jpegTables(), F.jpegScan(), F.EOI)
  assert.deepEqual(stripJpeg(noJfif).bytes, F.concat(F.SOI, orientationApp1(8), F.jpegTables(), F.jpegScan(), F.EOI))
  // Orientation 1 (normal) needs no EXIF block at all.
  const upright = F.concat(F.SOI, F.app1Exif(F.cameraTiff({ orientation: 1 })), F.jpegTables(), F.jpegScan(), F.EOI)
  assert.deepEqual(stripJpeg(upright).bytes, F.concat(F.SOI, F.jpegTables(), F.jpegScan(), F.EOI))
})

test('JPEG: JFIF thumbnails are dropped and the JFIF header kept', () => {
  const withThumb = F.concat(F.SOI, F.app0Jfif({ w: 2, h: 2 }), F.jpegTables(), F.jpegScan(), F.EOI)
  const result = stripJpeg(withThumb)
  assert.deepEqual(result.bytes, F.concat(F.SOI, F.app0Jfif(), F.jpegTables(), F.jpegScan(), F.EOI))
  assert.deepEqual(result.removed, [{ what: 'JFIF thumbnail', bytes: 12 }])
  const jfxx = F.segment(0xe0, F.concat(te.encode('JFXX\0'), new Uint8Array([0x10, 1, 2, 3])))
  assert.deepEqual(stripJpeg(F.concat(F.SOI, F.app0Jfif(), jfxx, F.jpegTables(), F.jpegScan(), F.EOI)).bytes, F.concat(F.SOI, F.app0Jfif(), F.jpegTables(), F.jpegScan(), F.EOI))
})

test('JPEG: fill bytes, restart markers, stuffed bytes and metadata between scans', () => {
  const scan2 = F.concat(F.segment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])), new Uint8Array([0xab, 0xff, 0x00, 0xcd, 0xff, 0xd7, 0xef]))
  const progressive = F.concat(
    F.SOI, new Uint8Array([0xff, 0xff]), F.comment('padded'), F.jpegTables(), F.jpegScan(),
    F.segment(0xc4, new Uint8Array(10).fill(9)), F.comment('between scans'), scan2, F.EOI,
  )
  const result = stripJpeg(progressive)
  assert.deepEqual(result.bytes, F.concat(F.SOI, F.jpegTables(), F.jpegScan(), F.segment(0xc4, new Uint8Array(10).fill(9)), scan2, F.EOI))
  assert.deepEqual(whats(result), ['Comment', 'Comment'])
  assert.equal(result.removed[0].bytes, 2 + F.comment('padded').length, 'fill bytes go with the removed segment')
})

test('JPEG: nothing to remove leaves the file identical; damaged files are refused', () => {
  const plain = F.concat(F.SOI, F.app0Jfif(), F.jpegTables(), F.jpegScan(), F.EOI)
  const result = stripJpeg(plain)
  assert.deepEqual(result.bytes, plain)
  assert.deepEqual(result.removed, [])
  assert.throws(() => stripJpeg(plain.subarray(0, plain.length - 2)), ImageFormatError)
  assert.throws(() => stripJpeg(F.concat(F.SOI, new Uint8Array([0xff, 0xe1, 0x40, 0x00, 1, 2]))), /cut short/)
  assert.throws(() => stripJpeg(F.concat(F.SOI, F.app0Jfif(), new Uint8Array([0x12, 0x34]))), /damaged/)
  assert.throws(() => stripJpeg(new Uint8Array([0x89, 0x50])), /not a JPEG/)
})

test('PNG: text, XMP, EXIF and timestamps go; CRCs of new and kept chunks are valid', async () => {
  const parts = {
    ihdr: F.ihdr(), text: F.pngText('Comment', 'my secret note'), ztxt: F.pngZtxt('Author', 'Jane'), xmp: F.pngItxtXmp(),
    exif: F.pngExif(F.cameraTiff()), time: F.pngTime(), iccp: F.pngIccp(), idat: F.pngIdat(), iend: F.pngIend(),
  }
  const bytes = F.concat(F.PNG_SIGNATURE, parts.ihdr, parts.text, parts.ztxt, parts.xmp, parts.exif, parts.time, parts.iccp, parts.idat, parts.iend, new Uint8Array(9))
  const result = stripPng(bytes)
  const newExif = F.pngChunk('eXIf', orientationTiff(6))
  assert.deepEqual(result.bytes, F.concat(F.PNG_SIGNATURE, parts.ihdr, newExif, parts.iccp, parts.idat, parts.iend))
  assert.deepEqual(whats(result), ['Text (Comment)', 'Text (Author)', 'XMP', 'EXIF (with GPS location)', 'Last-modified time', 'Data after the image'])
  assert.deepEqual(result.kept, ['Colour profile', 'Rotation setting'])
  // Every chunk of the result has a correct CRC.
  for (let pos = 8; pos < result.bytes.length;) {
    const view = new DataView(result.bytes.buffer, result.bytes.byteOffset)
    const length = view.getUint32(pos)
    assert.equal(view.getUint32(pos + 8 + length), crc32(result.bytes.subarray(pos + 4, pos + 8 + length)))
    pos += 12 + length
  }
  const after = await exifr.parse(result.bytes, { mergeOutput: false, xmp: true, gps: true, ihdr: true, translateValues: false })
  assert.deepEqual(after.ifd0, { Orientation: 6 })
  assert.equal(after.gps, undefined)
  assert.equal(after.xmp, undefined)
  assert.equal(after.ihdr.Comment, undefined)

  const bare = stripPng(bytes, { keepOrientation: false, keepColorProfile: false })
  assert.deepEqual(bare.bytes, F.concat(F.PNG_SIGNATURE, parts.ihdr, parts.idat, parts.iend))
})

test('PNG: clean and damaged files', () => {
  const clean = F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngIdat(), F.pngIend())
  assert.deepEqual(stripPng(clean).bytes, clean)
  // Damaged text chunks (keyword NUL missing, or far beyond the 79-byte limit) are still removed.
  const lateNul = new Uint8Array(200000).fill(0x41)
  lateNul[199999] = 0
  const odd = stripPng(F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngChunk('tEXt', lateNul), F.pngChunk('zTXt', new Uint8Array(500).fill(0x42)), F.pngIdat(), F.pngIend()))
  assert.deepEqual(odd.bytes, clean)
  assert.deepEqual(whats(odd), [`Text (${'A'.repeat(79)})`, 'Text (text)'])
  assert.throws(() => stripPng(F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngIdat())), /no end chunk/)
  assert.throws(() => stripPng(clean.subarray(0, 40)), /cut short/)
})

// A WebP with every flag set and an odd-sized EXIF chunk (so it carries a pad byte).
function richWebp() {
  const tiff = F.concat(F.cameraTiff(), new Uint8Array([0])) // odd length
  assert.equal(tiff.length % 2, 1)
  const parts = {
    vp8x: F.vp8x(VP8X_FLAGS.icc | VP8X_FLAGS.alpha | VP8X_FLAGS.exif | VP8X_FLAGS.xmp),
    iccp: F.riffChunk('ICCP', new Uint8Array(40).fill(0x33)),
    image: F.vp8l(),
    exif: F.riffChunk('EXIF', tiff),
    xmp: F.riffChunk('XMP ', te.encode(F.XMP)),
  }
  const bytes = F.concat(F.webp(parts.vp8x, parts.iccp, parts.image, parts.exif, parts.xmp), new Uint8Array(5).fill(1))
  return { bytes, parts }
}

test('WebP: EXIF and XMP chunks go, RIFF size and VP8X flags are fixed', () => {
  const { bytes, parts } = richWebp()
  assert.equal(parts.exif.length % 2, 0, 'the chunk includes its pad byte')
  const result = stripWebp(bytes)
  const flags = VP8X_FLAGS.icc | VP8X_FLAGS.alpha | VP8X_FLAGS.exif
  assert.deepEqual(result.bytes, F.webp(F.vp8x(flags), parts.iccp, parts.image, F.riffChunk('EXIF', orientationTiff(6))))
  assert.equal(u32le(result.bytes, 4), result.bytes.length - 8, 'RIFF size')
  assert.equal(result.bytes[20], flags, 'XMP flag cleared, EXIF flag kept for the orientation')
  assert.deepEqual(whats(result), ['EXIF (with GPS location)', 'XMP', 'Data after the image'])
  assert.deepEqual(webpChunks(result.bytes).chunks.map(c => c.fourcc), ['VP8X', 'ICCP', 'VP8L', 'EXIF'])

  const bare = stripWebp(bytes, { keepOrientation: false, keepColorProfile: false })
  assert.deepEqual(bare.bytes, F.webp(F.vp8x(VP8X_FLAGS.alpha), parts.image))
  assert.equal(bare.bytes[20], VP8X_FLAGS.alpha)
  assert.equal(u32le(bare.bytes, 4), bare.bytes.length - 8)
})

test('WebP: a simple lossy or lossless file without metadata is unchanged', () => {
  const simple = F.webp(F.vp8l())
  assert.deepEqual(stripWebp(simple).bytes, simple)
  assert.throws(() => stripWebp(simple.subarray(0, 20)), /cut short/)
})

test('stripMetadata picks the format and refuses others', () => {
  assert.equal(detectFormat(richJpeg().bytes), 'jpeg')
  assert.equal(detectFormat(richWebp().bytes), 'webp')
  assert.equal(stripMetadata(richWebp().bytes).format, 'webp')
  assert.throws(() => stripMetadata(te.encode('GIF89a......')), /Only JPEG, PNG and WebP/)
  assert.throws(() => stripMetadata(new Uint8Array(0)), ImageFormatError)
})

test('names are made unique for the ZIP', () => {
  assert.deepEqual(uniqueNames(['a.jpg', 'A.jpg', 'a.jpg', 'b', 'b']), ['a.jpg', 'A (2).jpg', 'a (3).jpg', 'b', 'b (2)'])
})

// ── Allowlists: only what the picture needs is kept; everything else is removed and named ──

const has = (bytes, s) => Buffer.from(bytes).includes(Buffer.from(s, 'latin1'))
// A JUMBF box as Content Credentials (C2PA) store it, holding a stand-in identity and GPS assertion.
const JUMBF = F.concat(
  new Uint8Array([0, 0, 0, 0x50]), te.encode('jumb'), new Uint8Array([0, 0, 0, 0x19]), te.encode('jumd'), te.encode('c2pa'), new Uint8Array(12), new Uint8Array([3]),
  te.encode('c2pa\0'), te.encode('cawg.identity Jane Doe; stds.exif GPSLatitude 48.85'),
)
const removeAll = async (name, bytes) => exifRemover.run([new File([bytes], name)], specValues(exifRemover), {})

test('PNG: chunks needed to show the picture stay byte for byte; every other chunk goes and is named', () => {
  const keep = {
    gama: F.pngChunk('gAMA', new Uint8Array([0, 0, 0xb1, 0x8f])),
    chrm: F.pngChunk('cHRM', new Uint8Array(32).fill(1)),
    srgb: F.pngChunk('sRGB', new Uint8Array([0])),
    sbit: F.pngChunk('sBIT', new Uint8Array([8, 8, 8, 8])),
    phys: F.pngChunk('pHYs', new Uint8Array([0, 0, 0x0b, 0x13, 0, 0, 0x0b, 0x13, 1])),
    cicp: F.pngChunk('cICP', new Uint8Array([9, 16, 0, 1])),
    mdcv: F.pngChunk('mDCv', new Uint8Array(24).fill(2)),
    clli: F.pngChunk('cLLI', new Uint8Array(8).fill(3)),
    plte: F.pngChunk('PLTE', new Uint8Array([255, 0, 0, 0, 255, 0])),
    trns: F.pngChunk('tRNS', new Uint8Array([0, 128])),
    actl: F.pngChunk('acTL', new Uint8Array([0, 0, 0, 2, 0, 0, 0, 0])),
    fctl: F.pngChunk('fcTL', new Uint8Array(26)),
    fdat: F.pngChunk('fdAT', F.concat(new Uint8Array([0, 0, 0, 2]), new Uint8Array(20).fill(9))),
  }
  const drop = {
    cabx: F.pngChunk('caBX', JUMBF),
    bkgd: F.pngChunk('bKGD', new Uint8Array(8)),
    idot: F.pngChunk('iDOT', te.encode('Apple decoding hint')),
    custom: F.pngChunk('prVW', te.encode('Owner=Jane Doe; a preview of the uncropped photo')),
    oldExif: F.pngChunk('exIf', F.cameraTiff()), // a pre-standard EXIF chunk name, holding GPS
    bigGama: F.pngChunk('gAMA', F.concat(new Uint8Array([0, 0, 0xb1, 0x8f]), te.encode('Jane Doe'))), // a known chunk carrying extra bytes
    critical: F.pngChunk('CgBI', new Uint8Array([0x50, 0, 0x20, 2])), // an unknown required chunk
  }
  const iendWithData = F.pngChunk('IEND', te.encode('Jane Doe'))
  const bytes = F.concat(
    F.PNG_SIGNATURE, F.ihdr(), drop.critical, keep.gama, keep.chrm, keep.srgb, keep.sbit, keep.phys, keep.cicp, keep.mdcv, keep.clli, drop.cabx,
    keep.plte, drop.bkgd, keep.trns, drop.bigGama, keep.actl, keep.fctl, F.pngIdat(), drop.idot, keep.fdat, drop.custom, drop.oldExif, iendWithData,
  )
  const result = stripPng(bytes)
  assert.deepEqual(result.bytes, F.concat(
    F.PNG_SIGNATURE, F.ihdr(), keep.gama, keep.chrm, keep.srgb, keep.sbit, keep.phys, keep.cicp, keep.mdcv, keep.clli,
    keep.plte, keep.trns, keep.actl, keep.fctl, F.pngIdat(), keep.fdat, F.pngIend(),
  ))
  assert.deepEqual(whats(result), [
    'Unknown block (CgBI)', 'Content Credentials (C2PA)', 'Background colour', 'gAMA chunk of an unexpected size', 'Apple decoding hint',
    'Unknown block (prVW)', 'EXIF (with GPS location)', 'Extra data in the end chunk',
  ])
  assert.deepEqual(result.removed.map(r => r.bytes), [...[drop.critical, drop.cabx, drop.bkgd, drop.bigGama, drop.idot, drop.custom, drop.oldExif].map(c => c.length), 8])
  assert.equal(result.hasGps, true, 'GPS in an unknown EXIF-shaped chunk is counted')
  assert.equal(result.orientation, null, 'only the standard eXIf chunk sets the kept rotation')
  for (const secret of ['Jane Doe', 'c2pa', 'Test Camera']) assert.ok(!has(result.bytes, secret), secret)
})

test('PNG or WebP holding only Content Credentials: removed, named, and never called "No metadata was found"', async () => {
  const clean = F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngIdat(), F.pngIend())
  const png = F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngChunk('caBX', JUMBF), F.pngIdat(), F.pngIend())
  const webp = F.webp(F.vp8x(0), F.vp8l(), F.riffChunk('C2PA', JUMBF))
  for (const [name, bytes, expected] of [['photo.png', png, clean], ['photo.webp', webp, F.webp(F.vp8x(0), F.vp8l())]]) {
    const result = await removeAll(name, bytes)
    assert.equal(result.table.rows[0][2], 'Content Credentials (C2PA)', name)
    assert.doesNotMatch(result.note, /No metadata was found/, name)
    assert.match(result.note, /Content Credentials \(C2PA\)/, name)
    assert.deepEqual(result.outputs[0].data, expected, name)
    assert.ok(!has(result.outputs[0].data, 'Jane Doe'), name)
    assert.equal(result.stats.find(s => s.label === 'Metadata removed').value === '0 B', false, name)
  }
})

test('WebP: only VP8X, VP8, VP8L, ALPH, ANIM, ANMF and ICCP stay; frames keep only their image data', () => {
  const vp8 = F.riffChunk('VP8 ', new Uint8Array(31).fill(0x11)) // odd size, so it is padded
  const alph = F.riffChunk('ALPH', new Uint8Array([0, 1, 2]))
  const anim = F.riffChunk('ANIM', new Uint8Array([255, 255, 255, 255, 0, 0]))
  const frameHeader = new Uint8Array(16)
  frameHeader[15] = 0xfe // reserved bits set, blending bit set, disposal bit clear
  const anmf = F.riffChunk('ANMF', F.concat(frameHeader, alph, vp8, F.riffChunk('NOTE', te.encode('Jane Doe'))))
  const vp8xRaw = F.vp8x(VP8X_FLAGS.animation | VP8X_FLAGS.alpha | VP8X_FLAGS.xmp | 0xc1) // stale XMP flag, reserved bits
  vp8xRaw[9] = 0x77 // a reserved byte
  const bytes = F.webp(vp8xRaw, F.riffChunk('ICCP', new Uint8Array(40).fill(0x33)), anim, anmf, F.riffChunk('C2PA', JUMBF), F.riffChunk('ABCD', te.encode('Owner=Jane Doe')))
  const result = stripWebp(bytes)
  const cleanFrameHeader = frameHeader.slice()
  cleanFrameHeader[15] = 0x02
  assert.deepEqual(result.bytes, F.webp(
    F.vp8x(VP8X_FLAGS.animation | VP8X_FLAGS.alpha | VP8X_FLAGS.icc), F.riffChunk('ICCP', new Uint8Array(40).fill(0x33)), anim,
    F.riffChunk('ANMF', F.concat(cleanFrameHeader, alph, vp8)),
  ))
  assert.deepEqual(whats(result), ['Unknown block (NOTE)', 'Content Credentials (C2PA)', 'Unknown block (ABCD)'])
  assert.equal(u32le(result.bytes, 4), result.bytes.length - 8, 'RIFF size')
  assert.ok(!has(result.bytes, 'Jane Doe'))

  // A simple (VP8L only) file with a trailing unknown chunk loses that chunk too.
  const simple = stripWebp(F.webp(F.vp8l(), F.riffChunk('meta', te.encode('Owner=Jane Doe'))))
  assert.deepEqual(simple.bytes, F.webp(F.vp8l()))
  assert.deepEqual(whats(simple), ['Unknown block (meta)'])
  // Extra bytes after the standard VP8X and ANIM data go as well.
  const long = stripWebp(F.webp(F.riffChunk('VP8X', F.concat(F.vp8x(0).subarray(8), te.encode('Jane'))), F.vp8l()))
  assert.deepEqual(long.bytes, F.webp(F.vp8x(0), F.vp8l()))
  assert.deepEqual(long.removed, [{ what: 'Extra data in the VP8X header', bytes: 4 }])
  const longAnim = stripWebp(F.webp(F.vp8x(VP8X_FLAGS.animation), F.riffChunk('ANIM', F.concat(new Uint8Array(6), te.encode('Jane Doe'))), F.riffChunk('ANMF', new Uint8Array(16))))
  assert.deepEqual(longAnim.bytes, F.webp(F.vp8x(VP8X_FLAGS.animation), F.riffChunk('ANIM', new Uint8Array(6)), F.riffChunk('ANMF', new Uint8Array(16))))
  assert.deepEqual(whats(longAnim), ['Extra data in the animation header'])
})

test('JPEG: APP0 is kept only as a standard JFIF header and APP14 only as the standard Adobe block', () => {
  const tail = F.concat(F.jpegTables(), F.jpegScan(), F.EOI)
  const ciff = F.segment(0xe0, F.concat(te.encode('II'), new Uint8Array([0x1a, 0, 0, 0]), te.encode('HEAPJPGM'), te.encode('OwnerName=Jane Doe')))
  const jfifExtra = F.segment(0xe0, F.concat(te.encode('JFIF\0'), new Uint8Array([1, 1, 0, 0, 1, 0, 1, 0, 0]), te.encode('EXTRA: Jane Doe')))
  const vendor14 = F.segment(0xee, te.encode('VendorBlock Serial=ABC123 Owner=Jane Doe'))
  const adobeExtra = F.segment(0xee, F.concat(te.encode('Adobe'), new Uint8Array([0, 100, 0, 0, 0, 0, 1]), te.encode('Owner=Jane Doe')))
  const app11 = F.segment(0xeb, F.concat(te.encode('JP'), new Uint8Array([0, 1, 0, 0, 0, 1]), JUMBF))
  const app11More = F.segment(0xeb, F.concat(te.encode('JP'), new Uint8Array([0, 1, 0, 0, 0, 2]), JUMBF.subarray(0, 8), te.encode('more of the same store')))

  const jfifOut = F.segment(0xe0, F.concat(te.encode('JFIF\0'), new Uint8Array([1, 1, 0, 0, 1, 0, 1, 0, 0])))
  const result = stripJpeg(F.concat(F.SOI, jfifExtra, ciff, vendor14, adobeExtra, app11, app11More, tail))
  assert.deepEqual(result.bytes, F.concat(F.SOI, jfifOut, F.segment(0xee, F.concat(te.encode('Adobe'), new Uint8Array([0, 100, 0, 0, 0, 0, 1]))), tail))
  assert.deepEqual(whats(result), ['Extra data in the JFIF header', 'Camera data (CIFF)', 'APP14 data', 'Extra data in the Adobe header', 'Content Credentials (C2PA)', 'Content Credentials (C2PA)'])
  assert.deepEqual(result.removed.map(r => r.bytes), [jfifExtra.length - jfifOut.length, ciff.length, vendor14.length, 14, app11.length, app11More.length])
  assert.ok(!has(result.bytes, 'Jane Doe'))

  // Standard JFIF and Adobe blocks are copied as they are.
  const standard = F.concat(F.SOI, F.app0Jfif(), F.app14Adobe(), tail)
  assert.deepEqual(stripJpeg(standard).bytes, standard)
  assert.deepEqual(stripJpeg(standard).removed, [])
  // A JPEG whose only APP0 is camera data: removed, so the page does not say nothing was found.
  const onlyCiff = F.concat(F.SOI, ciff, tail)
  assert.deepEqual(stripJpeg(onlyCiff).bytes, F.concat(F.SOI, tail))
})

test('the page says the file is unchanged only when it is byte for byte the same', async () => {
  // Nothing to remove, but the VP8X header still flags an XMP block that is not there: the flag is cleared.
  const stale = F.webp(F.vp8x(VP8X_FLAGS.xmp), F.vp8l())
  const result = await removeAll('stale.webp', stale)
  assert.equal(result.table.rows[0][2], 'Nothing found')
  assert.deepEqual(result.outputs[0].data, F.webp(F.vp8x(0), F.vp8l()))
  assert.doesNotMatch(result.note, /unchanged\./)
  assert.match(result.note, /^No metadata was found\./)
  const clean = await removeAll('clean.webp', F.webp(F.vp8x(0), F.vp8l()))
  assert.match(clean.note, /^No metadata was found, so the file is unchanged\./)
})

test('the remover page: outputs, table, stats and what it says it removed', async () => {
  const files = [
    new File([richJpeg().bytes], 'holiday.jpg', { type: 'image/jpeg' }),
    new File([richWebp().bytes], 'holiday.jpg', { type: 'image/webp' }),
    new File(['GIF89a not supported'], 'anim.gif', { type: 'image/gif' }),
  ]
  const progress = []
  const result = await exifRemover.run(files, specValues(exifRemover), { progress: f => progress.push(f) })
  assert.deepEqual(result.outputs.map(o => [o.name, o.type]), [['holiday.jpg', 'image/jpeg'], ['holiday (2).jpg', 'image/webp']])
  assert.deepEqual(result.outputs[0].data, stripJpeg(richJpeg().bytes).bytes)
  assert.deepEqual(result.table.columns, ['File', 'Format', 'Removed', 'Kept', 'Size'])
  assert.equal(result.table.rows[0][2], 'EXIF (with GPS location), XMP, Picture index (MPF), IPTC / Photoshop, Comment, Data after the image (such as extra pictures or previews)')
  assert.equal(result.table.rows[0][3], 'Colour profile, Rotation setting')
  assert.match(result.table.rows[2][2], /^Not changed: Only JPEG, PNG and WebP/)
  assert.deepEqual(result.stats.map(s => s.value).slice(0, 1), ['2 of 3'])
  assert.equal(result.stats.find(s => s.label === 'GPS locations removed').value, '2')
  assert.equal(result.note, removalSummary(specValues(exifRemover)))
  assert.match(result.note, /^Removed: EXIF \(camera, settings, dates, GPS location\), XMP, IPTC/)
  assert.match(result.note, /Kept: the picture itself, untouched \(it is not re-encoded\); the rotation setting, so photos stay upright; the colour profile, so colours stay accurate\.$/)
  assert.equal(result.error, undefined)
  assert.equal(progress.at(-1), 1)

  const nothing = await exifRemover.run([new File([F.concat(F.SOI, F.jpegTables(), F.jpegScan(), F.EOI)], 'clean.jpg')], specValues(exifRemover), {})
  assert.match(nothing.note, /^No metadata was found, so the file is unchanged\./)
  const failed = await exifRemover.run([new File(['nope'], 'x.txt')], specValues(exifRemover), {})
  assert.equal(failed.error, 'Only JPEG, PNG and WebP images are supported.')
  assert.equal(failed.outputs.length, 0)
  assert.match(removalSummary({ keepOrientation: false, keepColorProfile: false }), /Kept: the picture itself, untouched \(it is not re-encoded\)\.$/)
})
