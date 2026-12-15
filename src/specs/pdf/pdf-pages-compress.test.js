import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFArray, PDFRawStream, StandardFonts } from 'pdf-lib'
import { compressPdf, compressionSummary, jpegPictures, targetSize, COMPRESSION_LEVELS, levelFor } from './pdf-pages-compress.js'
import { jpegFrame } from './pdf-pages-jpeg.js'
import { makePdf, pageTexts } from './pdf-pages-fixtures.js'

const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, 'latin1'))

/**
 * A JPEG stand-in (pdf-lib reads only the frame header): SOI, an optional EXIF block, SOF0 with
 * the size and components, a scan of `payload` bytes that never form a marker, and EOI.
 */
function fakeJpeg({ width, height, components = 3, payload = 1000, exif = false, seed = 7 }) {
  const ids = Array.from({ length: components }, (_, i) => i + 1)
  const sof = [0xff, 0xc0, 0x00, 8 + 3 * components, 8, height >> 8, height & 255, width >> 8, width & 255, components, ...ids.flatMap(id => [id, 0x11, 0])]
  const sos = [0xff, 0xda, 0x00, 6 + 2 * components, components, ...ids.flatMap(id => [id, 0]), 0, 63, 0]
  const scan = new Uint8Array(payload)
  let x = seed
  for (let i = 0; i < payload; i++) { x = (x * 1103515245 + 12345) >>> 0; scan[i] = (x >>> 16) % 255 } // 0-254: no 0xFF
  const exifData = [...'Exif\0\0GPS-HOME'].map(c => c.charCodeAt(0))
  const app1 = exif ? [0xff, 0xe1, 0x00, exifData.length + 2, ...exifData] : []
  return new Uint8Array([0xff, 0xd8, ...app1, ...sof, ...sos, ...scan, 0xff, 0xd9])
}

/** A re-encoder like the browser's: a JPEG of the asked size whose length follows size and quality. */
function fakeEncoder({ grow = false } = {}) {
  const calls = []
  const encode = async (bytes, { width, height, quality }) => {
    calls.push({ width, height, quality, exif: has(bytes, 'Exif'), icc: has(bytes, 'ICC_PROFILE') })
    const payload = grow ? bytes.length * 2 : Math.round((width * height * quality) / 100)
    return fakeJpeg({ width, height, payload, seed: 11 })
  }
  return { encode, calls }
}

/** The JPEG image streams of a PDF by their size: { 'WxH': { dict, contents } }. */
async function images(pdf) {
  const doc = await PDFDocument.load(pdf)
  const out = {}
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue
    const filter = obj.dict.lookup(PDFName.of('Filter'))
    if (filter !== PDFName.of('DCTDecode') && !(filter instanceof PDFArray && filter.get(0) === PDFName.of('DCTDecode'))) continue
    const size = `${obj.dict.lookup(PDFName.of('Width')).asNumber()}x${obj.dict.lookup(PDFName.of('Height')).asNumber()}`
    out[size] = { dict: obj.dict, contents: obj.contents }
  }
  return out
}

/**
 * A PDF with: a large RGB photo with EXIF (4000x3000), a CMYK and a grey picture, an RGB picture
 * whose soft mask has a Matte (1000x800, must keep its size), and a page whose text stream is
 * stored without compression.
 */
async function picturePdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const photo = await doc.embedJpg(fakeJpeg({ width: 4000, height: 3000, payload: 200_000, exif: true }))
  const cmyk = await doc.embedJpg(fakeJpeg({ width: 800, height: 600, components: 4, payload: 50_000 }))
  const grey = await doc.embedJpg(fakeJpeg({ width: 640, height: 480, components: 1, payload: 40_000 }))
  const matted = await doc.embedJpg(fakeJpeg({ width: 1000, height: 800, payload: 60_000, seed: 3 }))
  for (const [i, image] of [photo, cmyk, grey, matted].entries()) page.drawImage(image, { x: 10 + i * 140, y: 10, width: 120, height: 90 })
  const ctx = doc.context
  const mask = ctx.register(ctx.flateStream(new Uint8Array(1000 * 800).fill(200), { Type: 'XObject', Subtype: 'Image', Width: 1000, Height: 800, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Matte: [0, 0, 0] }))
  await doc.flush()
  ctx.lookup(matted.ref).dict.set(PDFName.of('SMask'), mask)

  const font = await doc.embedFont(StandardFonts.Helvetica)
  const textPage = doc.addPage([300, 300])
  const name = textPage.node.newFontDictionary('F1', font.ref)
  const text = `BT ${name} 12 Tf 20 200 Td (Plain stream ${'words '.repeat(60)}) Tj ET`
  textPage.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(text)))
  return doc.save({ useObjectStreams: false })
}

test('levels and sizes', () => {
  assert.deepEqual(COMPRESSION_LEVELS.map(l => [l.value, l.quality, l.maxSide]), [['low', 0.85, 3000], ['medium', 0.72, 2000], ['high', 0.55, 1400]])
  assert.equal(levelFor('nonsense').value, 'medium')
  assert.deepEqual(targetSize(4000, 3000, 2000), { width: 2000, height: 1500 })
  assert.deepEqual(targetSize(1200, 5000, 1400), { width: 336, height: 1400 })
  assert.deepEqual(targetSize(800, 600, 2000), { width: 800, height: 600 }, 'never scaled up')
})

test('only RGB JPEGs that browsers decode exactly may be re-encoded', async () => {
  const doc = await PDFDocument.load(await picturePdf())
  const found = jpegPictures(doc).map(p => `${p.width}x${p.height}:${p.recode ? 'recode' : 'keep'}${p.keepSize ? ':same size' : ''}`).sort()
  assert.deepEqual(found, ['1000x800:recode:same size', '4000x3000:recode', '640x480:keep', '800x600:keep'])
})

test('compress re-encodes and scales down photos, keeps what it cannot re-encode, and saves for real', async () => {
  const input = await picturePdf()
  const { encode, calls } = fakeEncoder()
  const result = await compressPdf(input, { level: 'medium', reencodeJpeg: encode })
  assert.equal(result.unchanged, false)
  assert.equal(result.originalSize, input.length)
  assert.equal(result.size, result.data.length)
  assert.equal(result.saved, input.length - result.data.length, 'the reported saving is the real one')
  assert.ok(result.data.length < input.length / 2, `${input.length} -> ${result.data.length}`)
  assert.deepEqual(result.pictures, { found: 4, recoded: 2, scaled: 1, cleaned: 0 })
  assert.equal(result.streams >= 1, true, 'the plain text stream is compressed')

  // The encoder got the stored pixels to decode: no EXIF (and so no turn), no colour profile.
  assert.deepEqual(calls.map(c => [c.width, c.height, c.quality, c.exif, c.icc]).sort(), [[1000, 800, 0.72, false, false], [2000, 1500, 0.72, false, false]])
  const before = await images(input)
  const after = await images(result.data)
  assert.deepEqual(Object.keys(after).sort(), ['1000x800', '2000x1500', '640x480', '800x600'], 'the photo is now 2000 x 1500; the masked picture keeps its size')
  const photo = after['2000x1500']
  assert.deepEqual(jpegFrame(photo.contents), { bits: 8, width: 2000, height: 1500, components: 3 })
  assert.equal(photo.dict.get(PDFName.of('Filter')), PDFName.of('DCTDecode'))
  assert.equal(photo.dict.get(PDFName.of('ColorSpace')), PDFName.of('DeviceRGB'))
  assert.ok(!has(photo.contents, 'GPS-HOME'))
  assert.ok(after['1000x800'].dict.get(PDFName.of('SMask')), 'the soft mask is still attached')
  assert.deepEqual(after['800x600'].contents, before['800x600'].contents, 'CMYK stays as it was')
  assert.deepEqual(after['640x480'].contents, before['640x480'].contents, 'grey stays as it was')
  const [, second] = await pageTexts(result.data)
  assert.ok(second.some(t => t.str.startsWith('Plain stream words')), 'the compressed text stream still reads the same')
  assert.match(compressionSummary(result), /^Saved \d+(\.\d+)? (KB|MB) \(\d+\.\d%\)\. 2 pictures of 4 re-encoded, 1 of them scaled down; pictures that would not get smaller were kept as they were\.$/)
})

test('each level asks for its own quality and size', async () => {
  const input = await picturePdf()
  for (const [level, quality, size] of [['low', 0.85, [3000, 2250]], ['high', 0.55, [1400, 1050]]]) {
    const { encode, calls } = fakeEncoder()
    const result = await compressPdf(input, { level, reencodeJpeg: encode })
    const photoCall = calls.find(c => c.width !== 1000)
    assert.deepEqual([photoCall.width, photoCall.height, photoCall.quality], [...size, quality], level)
    assert.ok(Object.keys(await images(result.data)).includes(size.join('x')), level)
  }
})

test('a picture that would grow is kept, but still loses its metadata', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 300])
  const original = fakeJpeg({ width: 800, height: 600, payload: 30_000, exif: true })
  page.drawImage(await doc.embedJpg(original), { x: 0, y: 0, width: 400, height: 300 })
  const input = await doc.save()
  const { encode } = fakeEncoder({ grow: true })
  const result = await compressPdf(input, { reencodeJpeg: encode })
  assert.deepEqual(result.pictures, { found: 1, recoded: 0, scaled: 0, cleaned: 1 })
  const [kept] = Object.values(await images(result.data))
  assert.ok(!has(kept.contents, 'Exif') && !has(kept.contents, 'GPS-HOME'))
  assert.deepEqual(kept.contents, new Uint8Array([0xff, 0xd8, ...original.subarray(20)]), 'the image data itself is unchanged')
  // The same without any re-encoder (or when the browser cannot decode the picture).
  const lossless = await compressPdf(input, { reencodeJpeg: async () => null })
  assert.deepEqual(Object.values(await images(lossless.data))[0].contents, kept.contents)
})

test('a picture that only loses its metadata keeps its dictionary, ColorTransform included', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 300])
  const original = fakeJpeg({ width: 800, height: 600, payload: 30_000, exif: true })
  const image = await doc.embedJpg(original)
  page.drawImage(image, { x: 0, y: 0, width: 400, height: 300 })
  await doc.flush()
  const dict = doc.context.lookup(image.ref).dict
  dict.set(PDFName.of('DecodeParms'), doc.context.obj({ ColorTransform: 0 }))
  dict.set(PDFName.of('Filter'), doc.context.obj(['DCTDecode']))
  const input = await doc.save()
  const { encode, calls } = fakeEncoder()
  const result = await compressPdf(input, { reencodeJpeg: encode })
  assert.deepEqual(calls, [], 'a ColorTransform setting means the browser could decode other colours: not re-encoded')
  assert.deepEqual(result.pictures, { found: 1, recoded: 0, scaled: 0, cleaned: 1 })
  const [kept] = Object.values(await images(result.data))
  assert.ok(!has(kept.contents, 'GPS-HOME'), 'the metadata is gone')
  assert.equal(kept.dict.lookup(PDFName.of('DecodeParms')).lookup(PDFName.of('ColorTransform')).asNumber(), 0, 'ColorTransform 0 is kept')
  assert.equal(kept.dict.lookup(PDFName.of('Filter')).toString(), '[ /DCTDecode ]', 'the filter is left as it was')
})

test('the result is never larger: a compact PDF comes back unchanged, with a plain note', async () => {
  const compact = await makePdf([{ label: 'One' }, { label: 'Two' }])
  const { encode, calls } = fakeEncoder()
  const result = await compressPdf(compact, { level: 'low', reencodeJpeg: encode })
  assert.equal(result.unchanged, true)
  assert.equal(result.data, compact, 'the original bytes, not a re-saved copy')
  assert.deepEqual([result.size, result.saved], [compact.length, 0])
  assert.deepEqual(calls, [])
  assert.match(compressionSummary(result), /could not be made smaller, so it was left as it is\. It has no JPEG photos or scans/)
})

test('compress stops when asked, and refuses what is not a PDF', async () => {
  const input = await picturePdf()
  await assert.rejects(compressPdf(input, { reencodeJpeg: fakeEncoder().encode, signal: { aborted: true } }), /Stopped/)
  await assert.rejects(compressPdf(new TextEncoder().encode('not a pdf'), { name: 'notes.pdf' }), /“notes\.pdf” is not a PDF file/)
})
