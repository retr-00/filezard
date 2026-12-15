import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues } from '../util.js'
import { exifViewer, formatValue, formatExposureTime, formatDate, jpegComments, readMetadata, readMetadataReport, intactPart, exifrApi } from './exif.js'
import { stripMetadata, VP8X_FLAGS } from './metadata.js'
import * as F from './metadata.fixtures.js'

const te = new TextEncoder()
const view = (bytes, name = 'photo.jpg') => exifViewer.run([new File([bytes], name)], specValues(exifViewer), {})
const stat = (result, label) => result.stats.find(s => s.label === label)?.value
const row = (result, section, tag) => result.table?.rows.find(r => r[0] === section && r[1] === tag)?.[2]
const DAMAGED = 'This file seems damaged or cut off, so some metadata may be missing.'

const jpeg = () => F.concat(F.SOI, F.app0Jfif(), F.app1Exif(F.cameraTiff()), F.app1Xmp(), F.app13Iptc(), F.comment('Shot on my holiday'), F.jpegTables(), F.jpegScan(), F.EOI)
const png = () => F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngText('Comment', 'png note'), F.pngItxtXmp(), F.pngExif(F.cameraTiff({ littleEndian: true })), F.pngIdat(), F.pngIend())
const webp = () => F.webp(F.vp8x(VP8X_FLAGS.exif | VP8X_FLAGS.xmp), F.vp8l(), F.riffChunk('EXIF', F.concat(te.encode('Exif\0\0'), F.cameraTiff())), F.riffChunk('XMP ', te.encode(F.XMP)))

function assertCameraDetails(result, format) {
  assert.equal(stat(result, 'Format'), format)
  assert.equal(stat(result, 'Dimensions'), '64 × 48 px')
  assert.equal(stat(result, 'Megapixels'), '0 MP')
  assert.equal(stat(result, 'Camera'), 'Filezard Test Camera X100')
  assert.equal(stat(result, 'Lens'), 'Test Lens 4.2mm f/2.8')
  assert.equal(stat(result, 'Taken'), '2024-05-06 07:08:09')
  assert.equal(stat(result, 'Exposure'), '1/125 s · f/2.8 · ISO 200 · 4.2 mm')
  assert.equal(stat(result, 'Location'), '48.858300, 2.294467')
  assert.equal(stat(result, 'Orientation'), 'Rotate 90 CW')
  assert.match(result.note, /records where it was taken \(48\.85830, 2\.29447\)/)
  assert.equal(row(result, 'GPS', 'Latitude (decimal)'), '48.858300')
  assert.equal(row(result, 'XMP', 'CreatorTool'), 'Filezard Test Editor')
  assert.equal(row(result, 'Camera settings', 'ISO'), '200')
  assert.match(result.text, /"Model": "Test Camera X100"/)
}

test('JPEG: details, every section, comments and the blocks in the file', async () => {
  const result = await view(jpeg())
  assertCameraDetails(result, 'JPEG')
  assert.match(result.note, /EXIF Remover strips it\./)
  assert.doesNotMatch(result.note, /damaged/)
  assert.equal(row(result, 'IPTC', 'Byline'), 'Jane Photographer')
  assert.equal(row(result, 'Comment', 'Comment'), 'Shot on my holiday')
  assert.equal(row(result, 'File', 'Encoding'), 'Baseline')
  assert.match(result.note, /Metadata blocks in the file: EXIF \(with GPS location\) \(\d+ B\), XMP \(\d+ B\), IPTC \/ Photoshop \(\d+ B\), Comment \(\d+ B\)\./)
  assert.deepEqual(result.table.columns, ['Section', 'Tag', 'Value'])
  assert.equal(result.textLabel, 'All metadata (JSON)')
})

test('PNG (little-endian EXIF in eXIf) and WebP (EXIF and XMP chunks lifted out for exifr)', async () => {
  const p = await view(png(), 'shot.png')
  assertCameraDetails(p, 'PNG')
  assert.equal(row(p, 'PNG', 'Comment'), 'png note')
  const w = await view(webp(), 'shot.webp')
  assertCameraDetails(w, 'WebP')
  for (const result of [p, w]) assert.doesNotMatch(result.note, /damaged/)
})

test('after EXIF Remover the viewer finds nothing but the rotation setting', async () => {
  for (const [bytes, name] of [[jpeg(), 'a.jpg'], [png(), 'a.png'], [webp(), 'a.webp']]) {
    const before = await readMetadata(bytes)
    assert.ok(before.gps && before.exif && before.xmp, `${name} has metadata before`)
    const kept = await view(stripMetadata(bytes).bytes, name)
    assert.equal(stat(kept, 'Location'), undefined, name)
    assert.equal(stat(kept, 'Camera'), undefined, name)
    assert.equal(stat(kept, 'Orientation'), 'Rotate 90 CW', name)
    assert.deepEqual(Object.keys(await readMetadata(stripMetadata(bytes).bytes)).filter(g => g !== 'jfif' && g !== 'ihdr'), ['ifd0'], name)
    const bare = await view(stripMetadata(bytes, { keepOrientation: false }).bytes, name)
    assert.match(bare.note, /No EXIF, XMP or IPTC metadata was found/, name)
    assert.equal(bare.text, undefined)
    for (const result of [kept, bare]) assert.doesNotMatch(result.note, /damaged/, name)
  }
})

test('a JPEG without its end marker, or cut in the image data, still shows all its metadata, with a warning', async () => {
  const bytes = jpeg()
  const blocks = /Metadata blocks in the file: EXIF \(with GPS location\) \(432 B\), XMP \(398 B\), IPTC \/ Photoshop \(70 B\), Comment \(22 B\)\./
  for (const cut of [bytes.slice(0, -2), bytes.slice(0, -6)]) {
    const result = await view(cut)
    assertCameraDetails(result, 'JPEG')
    assert.ok(result.note.startsWith(`${DAMAGED} This image records where it was taken`), result.note)
    assert.match(result.note, blocks)
    assert.equal(row(result, 'IPTC', 'Byline'), 'Jane Photographer')
    assert.equal(row(result, 'Comment', 'Comment'), 'Shot on my holiday')
    // The remover refuses cut-short files, and finding nothing would not prove there is nothing.
    assert.doesNotMatch(result.note, /EXIF Remover|No EXIF/)
    assert.equal(result.error, undefined)
  }
})

test('a JPEG cut inside a metadata block: the complete blocks before it are still read', async () => {
  const bytes = jpeg()
  const beforeIptc = F.concat(F.SOI, F.app0Jfif(), F.app1Exif(F.cameraTiff()), F.app1Xmp())
  const cut = bytes.slice(0, beforeIptc.length + 30)
  // exifr reads nothing from the cut file itself, so the viewer reads its complete start, closed with an end marker.
  assert.deepEqual(Object.keys(await readMetadata(cut)), [])
  assert.deepEqual(intactPart(cut), F.concat(beforeIptc, F.EOI))
  const result = await view(cut)
  assert.equal(stat(result, 'Camera'), 'Filezard Test Camera X100')
  assert.equal(stat(result, 'Location'), '48.858300, 2.294467')
  assert.equal(stat(result, 'Dimensions'), undefined) // the frame header comes after the cut
  assert.equal(row(result, 'XMP', 'CreatorTool'), 'Filezard Test Editor')
  assert.equal(row(result, 'IPTC', 'Byline'), undefined)
  assert.equal(result.note, `${DAMAGED} This image records where it was taken (48.85830, 2.29447). Anyone you send the original file to can see it. Metadata blocks in the file: EXIF (with GPS location) (432 B), XMP (398 B).`)

  // Cut inside the EXIF block: only the JFIF header survives. No "No EXIF … found" claim.
  const early = await view(bytes.slice(0, F.concat(F.SOI, F.app0Jfif()).length + 100))
  assert.equal(early.note, DAMAGED)
  assert.equal(early.error, undefined)
  assert.equal(stat(early, 'Format'), 'JPEG')
  assert.equal(row(early, 'JFIF', 'XResolution'), '72')
  assert.equal(early.text, undefined)
})

test('a PNG cut in its image data or without its end chunk still shows its metadata, with a warning', async () => {
  const bytes = png()
  const beforeIdat = F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngText('Comment', 'png note'), F.pngItxtXmp(), F.pngExif(F.cameraTiff({ littleEndian: true })))
  const inIdat = bytes.slice(0, beforeIdat.length + 40)
  assert.deepEqual(intactPart(inIdat), F.concat(beforeIdat, F.pngIend()))
  assert.deepEqual(intactPart(bytes.slice(0, -12)), bytes) // only IEND missing: it is put back
  for (const cut of [inIdat, bytes.slice(0, -12)]) {
    const result = await view(cut, 'shot.png')
    assertCameraDetails(result, 'PNG')
    assert.equal(row(result, 'PNG', 'Comment'), 'png note')
    assert.ok(result.note.startsWith(DAMAGED), result.note)
    assert.doesNotMatch(result.note, /EXIF Remover|No EXIF/)
  }
})

test('a WebP cut short gets the warning; its file details are still shown', async () => {
  const bytes = webp()
  const cut = bytes.slice(0, -10) // inside the XMP chunk at the end
  assert.equal(intactPart(cut), cut) // WebP files are read as they are
  const result = await view(cut, 'shot.webp')
  assert.equal(result.note, DAMAGED)
  assert.equal(result.error, undefined)
  assert.equal(stat(result, 'Format'), 'WebP')
  assert.equal(stat(result, 'Dimensions'), '64 × 48 px')
})

test('a broken EXIF block in a complete JPEG counts as damage; the other blocks are still shown', async () => {
  const bytes = F.concat(F.SOI, F.app0Jfif(), F.app1Exif(F.cameraTiff().slice(0, 60)), F.app1Xmp(), F.jpegTables(), F.jpegScan(), F.EOI)
  assert.equal(stripMetadata(bytes).format, 'jpeg') // the file structure is fine
  const report = await readMetadataReport(bytes)
  assert.equal(report.failed, true)
  assert.equal(report.groups.errors, undefined) // exifr's error text is never shown
  const result = await view(bytes)
  assert.equal(result.note, `${DAMAGED} Metadata blocks in the file: EXIF (70 B), XMP (398 B).`)
  assert.equal(row(result, 'XMP', 'CreatorTool'), 'Filezard Test Editor')
  assert.equal(stat(result, 'Dimensions'), '64 × 48 px')
  assert.equal((await readMetadataReport(jpeg())).failed, false)
})

test('stray bytes between JPEG blocks: the warning shows, and the blocks after them are still read', async () => {
  const bytes = F.concat(F.SOI, F.app0Jfif(), F.app1Exif(F.cameraTiff()), new Uint8Array([0, 0]), F.app1Xmp(), F.jpegTables(), F.jpegScan(), F.EOI)
  const result = await view(bytes)
  assert.ok(result.note.startsWith(DAMAGED), result.note)
  assert.equal(stat(result, 'Camera'), 'Filezard Test Camera X100')
  assert.equal(row(result, 'XMP', 'CreatorTool'), 'Filezard Test Editor')
})

test('whole files with thumbnails, picture indexes, extra pictures or data after the end are not called damaged', async () => {
  const exifChunk = F.riffChunk('EXIF', F.concat(te.encode('Exif\0\0'), F.cameraTiff()))
  const files = [
    ['a.jpg', F.concat(F.SOI, F.app0Jfif({ w: 2, h: 2 }), F.app1Exif(F.cameraTiff()), F.app2Mpf(), F.app14Adobe(), F.app1Xmp(), F.jpegTables(), F.jpegScan(), F.EOI, F.SOI, F.jpegTables(), F.jpegScan(), F.EOI)],
    // exifr alone reads nothing from a PNG with data after IEND; the viewer reads the PNG without it.
    ['a.png', F.concat(png(), F.pngZtxt('Comment', 'zipped'), new Uint8Array([1, 2, 3, 4]))],
    ['b.png', F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngTime(), F.pngZtxt('Comment', 'zipped'), F.pngItxtXmp(), F.pngExif(F.cameraTiff({ littleEndian: true })), F.pngIdat(), F.pngIend())],
    ['a.webp', F.concat(F.webp(F.vp8x(VP8X_FLAGS.exif | VP8X_FLAGS.xmp | VP8X_FLAGS.icc), F.riffChunk('ICCP', new Uint8Array(64).fill(0x33)), F.vp8l(), exifChunk, F.riffChunk('XMP ', te.encode(F.XMP))), new Uint8Array([9, 9, 9]))],
  ]
  for (const [name, bytes] of files) {
    const result = await view(bytes, name)
    assertCameraDetails(result, { jpg: 'JPEG', png: 'PNG', webp: 'WebP' }[name.split('.')[1]])
    assert.doesNotMatch(result.note, /damaged/, name)
    assert.match(result.note, /EXIF Remover strips it\./, name)
  }
})

test('blocks exifr cannot read, such as Content Credentials, are still listed', async () => {
  const jumbf = F.concat(new Uint8Array([0, 0, 0, 0x30]), te.encode('jumb'), new Uint8Array([0, 0, 0, 0x19]), te.encode('jumd'), te.encode('c2pa'), te.encode('cawg.identity Jane Doe'))
  const png = F.concat(F.PNG_SIGNATURE, F.ihdr(), F.pngChunk('caBX', jumbf), F.pngIdat(), F.pngIend())
  const result = await view(png, 'credentials.png')
  assert.match(result.note, /Metadata blocks in the file: Content Credentials \(C2PA\) \(\d+ B\)\./)
  const webp = F.webp(F.vp8x(0), F.vp8l(), F.riffChunk('C2PA', jumbf))
  assert.match((await view(webp, 'credentials.webp')).note, /Metadata blocks in the file: Content Credentials \(C2PA\) \(\d+ B\)\./)
})

test('formats without EXIF, and files that are not images', async () => {
  const gif = await view(F.concat(te.encode('GIF89a'), new Uint8Array([10, 0, 20, 0]), new Uint8Array(20)), 'a.gif')
  assert.equal(stat(gif, 'Format'), 'GIF')
  assert.equal(stat(gif, 'Dimensions'), '10 × 20 px')
  assert.match(gif.note, /No EXIF/)
  assert.doesNotMatch(gif.note, /damaged/) // exifr cannot read GIF at all: that is not damage
  const text = await view(te.encode('just some text'), 'notes.txt')
  assert.match(text.error, /does not look like an image/)
  assert.deepEqual(await exifViewer.run([], specValues(exifViewer), {}), { error: 'Add an image.' })
})

test('value formatting', () => {
  assert.equal(formatDate(new Date(2024, 0, 2, 3, 4, 5)), '2024-01-02 03:04:05')
  assert.equal(formatDate(new Date('nope')), 'Invalid date')
  assert.equal(formatValue(new Uint8Array(1234)), '(1,234 bytes of binary data)')
  assert.equal(formatValue([48, 51, 29.88]), '48, 51, 29.88')
  assert.equal(formatValue(Array.from({ length: 30 }, (_, i) => i)).endsWith('… (30 values)'), true)
  assert.equal(formatValue(0.1 + 0.2), '0.3')
  assert.equal(formatValue('  padded  '), 'padded')
  assert.match(formatValue('x'.repeat(500)), /… \(500 characters\)$/)
  assert.equal(formatValue({ a: 1 }), '{"a":1}')
  assert.equal(formatValue(null), '')
  assert.equal(formatExposureTime(0.008), '1/125 s')
  assert.equal(formatExposureTime(1 / 3), '1/3 s')
  assert.equal(formatExposureTime(2.5), '2.5 s')
  assert.equal(formatExposureTime(0), '')
})

test('exifr is found in both its builds: the UMD one Node loads and the ESM one browsers get', async () => {
  const node = exifrApi(await import('exifr'))
  const browser = exifrApi(await import('exifr/dist/full.esm.mjs'))
  for (const api of [node, browser]) {
    assert.equal(typeof api.parse, 'function')
    assert.equal(typeof api.sidecar, 'function')
    const tags = await api.parse(F.cameraTiff(), { mergeOutput: false, gps: true })
    assert.equal(tags.gps.latitude, 48.8583)
    const xmp = await api.sidecar(te.encode(F.XMP), { xmp: true, mergeOutput: false }, 'xmp')
    assert.equal(xmp.xmp.CreatorTool, 'Filezard Test Editor')
  }
  // The browser build's default export has no sidecar(), which is why exifrApi prefers named exports.
  assert.equal(typeof (await import('exifr/dist/full.esm.mjs')).default.sidecar, 'undefined')
})

test('JPEG comments are read up to the image data', () => {
  const bytes = F.concat(F.SOI, F.comment('first'), F.app0Jfif(), F.comment('second\0'), F.jpegTables(), F.jpegScan(), F.comment('after scan'), F.EOI)
  assert.deepEqual(jpegComments(bytes), ['first', 'second'])
})
