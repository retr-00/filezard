import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFRawStream } from 'pdf-lib'
import { specValues } from '../util.js'
import { removePdfMetadata, removeMetadata, stripJpegMetadata } from './pdf-convert-metadata.js'
import { useNodeEngines, richPdf, everythingIn, pageTexts, fileOf, qpdfTransform } from './pdf-convert-fixtures.js'

useNodeEngines()

const bytesOf = (...parts) => Uint8Array.from(parts.flatMap(p => (typeof p === 'string' ? Array.from(p, c => c.charCodeAt(0)) : Array.from(p))))
const segment = (marker, body) => bytesOf([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255], body)
const TINY_JPEG = bytesOf(
  [0xff, 0xd8],
  segment(0xe0, bytesOf('JFIF\u0000', [1, 1, 0, 0, 1, 0, 1, 0, 0])),
  segment(0xe1, bytesOf('Exif\u0000\u0000', 'GPSLatitude 51.5007 GPSLongitude -0.1246 Canon EOS')),
  segment(0xe2, bytesOf('ICC_PROFILE\u0000', [1, 1])),
  segment(0xfe, bytesOf('Shot by Jane')),
  segment(0xdb, bytesOf([0], new Array(64).fill(1))),
  segment(0xc0, bytesOf([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
  segment(0xda, bytesOf([1, 1, 0, 0, 0x3f, 0])),
  [0x00, 0xff, 0xd9],
)

test('JPEG metadata segments are cut out and the picture data is kept', async () => {
  const out = stripJpegMetadata(TINY_JPEG)
  assert.ok(out)
  const text = String.fromCharCode(...out.bytes)
  assert.ok(!text.includes('GPSLatitude'))
  assert.ok(!text.includes('Shot by Jane'))
  assert.ok(text.includes('JFIF'))
  assert.ok(text.includes('ICC_PROFILE'), 'the colour profile stays')
  assert.deepEqual([...out.bytes.subarray(0, 2)], [0xff, 0xd8])
  assert.deepEqual([...out.bytes.subarray(-3)], [0x00, 0xff, 0xd9])
  // Still a JPEG that pdf-lib can read the size of.
  const doc = await PDFDocument.create()
  const embedded = await doc.embedJpg(out.bytes)
  assert.equal(embedded.width, 1)
  assert.equal(stripJpegMetadata(out.bytes), null, 'nothing left to remove')
  assert.equal(stripJpegMetadata(new Uint8Array([1, 2, 3])), null)
  assert.equal(stripJpegMetadata(bytesOf([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])), null, 'a broken length is left alone')
})

async function dirtyPdf() {
  const base = await PDFDocument.load(await richPdf(), { updateMetadata: false })
  const page = base.getPage(0)
  page.node.set(PDFName.of('PieceInfo'), base.context.obj({ Illustrator: { Private: PDFString.of('PieceInfoSecret') } }))
  const note = base.context.register(base.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], Contents: PDFString.of('Please check this'), T: PDFString.of('Commenting Carol'), M: PDFString.of("D:20240101120000Z") }))
  const widget = base.context.register(base.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', Rect: [40, 10, 90, 30], T: PDFString.of('customerName') }))
  page.node.get(PDFName.of('Annots')).push(note)
  page.node.get(PDFName.of('Annots')).push(widget)
  const photo = base.context.register(base.context.stream(TINY_JPEG, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'DCTDecode' }))
  page.node.Resources().get(PDFName.of('XObject')).set(PDFName.of('Photo'), photo)
  base.context.register(base.context.obj({ Leftover: PDFString.of('SECRET-ORPHAN') }))
  return base.save()
}

test('every kind of metadata is gone from the saved file, and the pages are unchanged', async () => {
  const dirty = await dirtyPdf()
  const before = await everythingIn(dirty)
  for (const s of ['Jane Example', 'Quarterly report', 'SECRET-ORPHAN', 'GPSLatitude', 'PieceInfoSecret', 'Commenting Carol', 'pdfaid']) assert.ok(before.includes(s), `fixture has ${s}`)

  const result = await removePdfMetadata.run([fileOf(dirty, 'report.pdf')], specValues(removePdfMetadata))
  assert.equal(result.error, undefined)
  const out = result.outputs[0]
  assert.equal(out.name, 'report-no-metadata.pdf')
  const after = await everythingIn(out.data)
  for (const s of ['Jane Example', 'Quarterly report', 'Report Builder', 'Example PDF Library', 'SECRET-ORPHAN', 'GPSLatitude', 'Shot by Jane', 'PieceInfoSecret', 'Commenting Carol', 'pdfaid', 'xmpmeta']) {
    assert.ok(!after.includes(s), `${s} was removed`)
  }
  assert.ok(after.includes('customerName'), 'form field names stay')
  assert.ok(after.includes('Please check this'), 'comments stay')
  assert.ok(after.includes('Attached notes'), 'attachments are not touched')
  assert.deepEqual(await pageTexts(out.data), await pageTexts(dirty))

  const rows = Object.fromEntries(result.table.rows)
  assert.equal(rows.Title, 'Quarterly report')
  assert.equal(rows.Author, 'Jane Example')
  assert.equal(rows['Made into PDF by'], 'Example PDF Library')
  assert.equal(rows.Created, '2024-05-01 11:45:00 UTC')
  assert.match(rows['XMP metadata'], /1 packet/)
  assert.match(rows['Photo details (EXIF, GPS, camera)'], /1 photo/)
  assert.match(rows['Comment authors and dates'], /1 comment/)
  assert.ok(Number(result.stats.find(s => s.label === 'Leftover objects removed').value) >= 3)

  // No new producer or dates were stamped on the copy.
  const reread = await PDFDocument.load(out.data, { updateMetadata: false })
  assert.equal(reread.context.trailerInfo.Info, undefined)
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const viewer = await pdfjs.getDocument({ data: out.data.slice(), verbosity: 0 }).promise
  const meta = await viewer.getMetadata()
  assert.equal(meta.info.Producer, undefined)
  assert.equal(meta.metadata, null)
  await viewer.destroy()
})

test('the title can be kept, other options can be turned off, and the ID changes', async () => {
  const dirty = await dirtyPdf()
  const kept = await removeMetadata(dirty, { keepTitle: true, comments: false, photos: false })
  const doc = await PDFDocument.load(kept.bytes, { updateMetadata: false })
  assert.equal(doc.getTitle(), 'Quarterly report')
  assert.equal(doc.getAuthor(), undefined)
  const text = await everythingIn(kept.bytes)
  assert.ok(text.includes('Commenting Carol'))
  assert.ok(text.includes('GPSLatitude'))
  const original = await PDFDocument.load(dirty, { updateMetadata: false })
  assert.notEqual(String(doc.context.trailerInfo.ID), String(original.context.trailerInfo.ID))
})

test('a PDF with no metadata says so; encrypted and broken files get plain errors', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([100, 100])
  const clean = await removeMetadata(await (await PDFDocument.load(await doc.save(), { updateMetadata: false })).save())
  assert.ok(clean.removed.some(([k]) => k === 'Made into PDF by'), 'pdf-lib stamps a producer when creating')
  const again = await removePdfMetadata.run([fileOf(clean.bytes)], specValues(removePdfMetadata))
  assert.match(again.note, /no metadata to remove/)

  const restricted = await qpdfTransform(await richPdf(), ['--encrypt', '--owner-password=o', '--bits=256', '--'])
  assert.match((await removePdfMetadata.run([fileOf(restricted)], specValues(removePdfMetadata))).error, /encrypted\. Unlock it/)
  assert.match((await removePdfMetadata.run([fileOf(new TextEncoder().encode('%PDF-1.4 junk'))], specValues(removePdfMetadata))).error, /could not be read/)
})

test('a signed PDF gets a warning that its signature will not survive the change', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([100, 100])
  doc.setAuthor('Signer Sam')
  // A signature dictionary is stored uncompressed, so its byte range can be found in the file.
  const sig = doc.context.register(doc.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', ByteRange: [0, 100, 200, 300] }))
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [doc.context.obj({ FT: 'Sig', T: PDFString.of('Signature1'), V: sig })], SigFlags: 3 }))
  const signed = await doc.save({ useObjectStreams: false })
  const result = await removePdfMetadata.run([fileOf(signed, 'contract.pdf')], specValues(removePdfMetadata))
  assert.equal(result.error, undefined)
  assert.match(result.note, /digitally signed/)
  const plain = await removePdfMetadata.run([fileOf(await richPdf(), 'plain.pdf')], specValues(removePdfMetadata))
  assert.ok(!/signed/.test(plain.note || ''))
})

// A second picture after the first one's end marker (as phones store MPF previews and gain maps),
// carrying its own EXIF with GPS, then a motion-photo video.
const SECOND_PICTURE = bytesOf([0xff, 0xd8], segment(0xe1, bytesOf('Exif\u0000\u0000', 'GPSLatitude 48.8583 SECOND-CAMERA')), segment(0xda, bytesOf([1, 1, 0, 0, 0x3f, 0])), [0x00, 0xff, 0xd9])
const PHONE_JPEG = bytesOf(
  [0xff, 0xd8],
  // The picture index of a multi-picture file (APP2, but not a colour profile).
  segment(0xe2, bytesOf('MPF\u0000', 'MPF-PICTURE-INDEX')),
  TINY_JPEG.subarray(2, TINY_JPEG.length - 3),
  // A comment and an EXIF block between two scans.
  [0x00], segment(0xfe, bytesOf('BETWEEN-SCANS')), segment(0xe1, bytesOf('Exif\u0000\u0000', 'Serial 1234-BETWEEN')),
  segment(0xda, bytesOf([1, 1, 0, 0, 0x3f, 0])), [0x00, 0xff, 0xd9],
  SECOND_PICTURE, bytesOf('....ftypmp42 MOTION-VIDEO'),
)

/** A one-page PDF drawing `photo` (a JPEG), stored with `filter` (default: DCTDecode alone). */
async function photoPdf(photo, { filter = 'DCTDecode', extra = {} } = {}) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([100, 100])
  let stream
  if (Array.isArray(filter)) {
    // Packed with Flate on top of the JPEG data.
    const { deflateSync } = await import('node:zlib')
    stream = doc.context.stream(new Uint8Array(deflateSync(photo)), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: filter, ...extra })
  } else stream = doc.context.stream(photo, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: filter, ...extra })
  const ref = doc.context.register(stream)
  page.node.Resources().set(PDFName.of('XObject'), doc.context.obj({ Im: ref }))
  page.node.addContentStream(doc.context.register(doc.context.stream('q 50 0 0 50 10 10 cm /Im Do Q', {})))
  return doc.save()
}

test('photo details are removed from the whole JPEG: between scans, extra pictures and data after the end', async () => {
  const pdf = await photoPdf(PHONE_JPEG)
  const before = await everythingIn(pdf)
  for (const s of ['BETWEEN-SCANS', '1234-BETWEEN', 'SECOND-CAMERA', 'MOTION-VIDEO', 'MPF-PICTURE-INDEX']) assert.ok(before.includes(s), s)
  const result = await removePdfMetadata.run([fileOf(pdf)], specValues(removePdfMetadata))
  const after = await everythingIn(result.outputs[0].data)
  for (const s of ['GPSLatitude', 'Canon EOS', 'BETWEEN-SCANS', '1234-BETWEEN', 'SECOND-CAMERA', 'MOTION-VIDEO', 'ftypmp42', 'MPF-PICTURE-INDEX']) assert.ok(!after.includes(s), `${s} was removed`)
  assert.ok(after.includes('JFIF'), 'the JFIF header stays')
  assert.ok(after.includes('ICC_PROFILE'), 'the colour profile stays')
  assert.match(Object.fromEntries(result.table.rows)['Photo details (EXIF, GPS, camera)'], /1 photo/)
  // The picture itself ends at its first end marker, still a JPEG pdf-lib can read.
  const doc = await PDFDocument.load(result.outputs[0].data)
  const [, img] = doc.context.enumerateIndirectObjects().find(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')
  assert.deepEqual([...img.contents.subarray(-2)], [0xff, 0xd9])
  assert.equal((await (await PDFDocument.create()).embedJpg(img.contents)).width, 1)
  // The old helper keeps its shape.
  const stripped = stripJpegMetadata(PHONE_JPEG)
  assert.ok(stripped.removed > 0 && !String.fromCharCode(...stripped.bytes).includes('SECOND-CAMERA'))
})

test('a JPEG packed with Flate on top ([/FlateDecode /DCTDecode]) is cleaned and stored as a plain JPEG', async () => {
  const pdf = await photoPdf(TINY_JPEG, { filter: ['FlateDecode', 'DCTDecode'], extra: { DecodeParms: [null, { ColorTransform: 0 }] } })
  const result = await removeMetadata(pdf)
  assert.match(Object.fromEntries(result.removed)['Photo details (EXIF, GPS, camera)'], /1 photo/)
  const after = await everythingIn(result.bytes)
  assert.ok(!after.includes('GPSLatitude') && !after.includes('Shot by Jane'))
  const doc = await PDFDocument.load(result.bytes)
  const [, img] = doc.context.enumerateIndirectObjects().find(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')
  assert.equal(img.dict.get(PDFName.of('Filter')).toString(), '/DCTDecode')
  assert.equal(img.dict.lookup(PDFName.of('DecodeParms')).get(PDFName.of('ColorTransform')).asNumber(), 0)
  assert.deepEqual([...img.contents.subarray(0, 2)], [0xff, 0xd8])
  assert.equal((await (await PDFDocument.create()).embedJpg(img.contents)).width, 1)
})

test('photos that cannot be read are named in the note instead of being passed over', async () => {
  const broken = bytesOf([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x40], 'Exif GPSLatitude cut short')
  const result = await removePdfMetadata.run([fileOf(await photoPdf(broken))], specValues(removePdfMetadata))
  assert.equal(result.error, undefined)
  assert.match(result.note, /Not removed: 1 photo could not be read/)
  assert.ok(!(result.table?.rows || []).some(([k]) => k.startsWith('Photo details')))
})

test('JPEG 2000 photos lose their XML and UUID boxes (XMP, EXIF, GeoJP2)', async () => {
  const box = (type, body) => bytesOf([0, 0, (body.length + 8) >> 8, (body.length + 8) & 255], type, body)
  const jp2 = bytesOf(
    [0, 0, 0, 0x0c, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a],
    box('ftyp', bytesOf('jp2 ', [0, 0, 0, 0], 'jp2 ')),
    box('jp2h', box('ihdr', bytesOf([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 7, 7, 0, 0]))),
    box('xml ', bytesOf('<x:xmpmeta>JP2-XMP-AUTHOR</x:xmpmeta>')),
    box('uuid', bytesOf('GEOJP2-UUID-GPS-48.85')),
    box('jp2c', bytesOf([0xff, 0x4f, 0xff, 0x51], 'CODESTREAM')),
  )
  const pdf = await photoPdf(jp2, { filter: 'JPXDecode' })
  const result = await removeMetadata(pdf)
  const after = await everythingIn(result.bytes)
  assert.ok(!after.includes('JP2-XMP-AUTHOR') && !after.includes('GEOJP2-UUID'))
  assert.ok(after.includes('CODESTREAM'), 'the picture stays')
  assert.match(Object.fromEntries(result.removed)['Photo details (EXIF, GPS, camera)'], /1 photo/)
})

test('modification dates on links and form fields go too; form field names stay', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], M: PDFString.of('D:20261201090000'), Border: [0, 0, 0] }))
  const widget = doc.context.register(doc.context.obj({ Subtype: 'Widget', FT: 'Tx', T: PDFString.of('applicant'), Rect: [20, 20, 90, 40], M: PDFString.of('D:20261202100000') }))
  page.node.set(PDFName.of('Annots'), doc.context.obj([link, widget]))
  const result = await removeMetadata(await doc.save())
  const after = await everythingIn(result.bytes)
  assert.ok(!after.includes('D:20261201090000') && !after.includes('D:20261202100000'))
  assert.ok(after.includes('applicant'))
  assert.match(Object.fromEntries(result.removed)['Dates on links, form fields and other annotations'], /2 annotations/)
})

/** A signed-looking PDF: a signature field whose value names the signer, plus signature permissions and validation data. */
async function signedPdf() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  const cert = doc.context.register(doc.context.stream('CERT-jane.doe@example.com', {}))
  const sig = doc.context.register(doc.context.obj({
    Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', ByteRange: [0, 100, 200, 300],
    Contents: PDFHexString.fromText('PKCS7-CERT-Jane Doe'), Name: PDFString.of('Jane Doe'), Location: PDFString.of('12 Elm Street, Springfield'),
    ContactInfo: PDFString.of('jane.doe@example.com'), Reason: PDFString.of('I approve'), M: PDFString.of("D:20261201101010+01'00'"),
  }))
  const field = doc.context.register(doc.context.obj({ FT: 'Sig', T: PDFString.of('Signature1'), V: sig, Subtype: 'Widget', Type: 'Annot', Rect: [10, 10, 100, 40], F: 4 }))
  page.node.set(PDFName.of('Annots'), doc.context.obj([field]))
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [field], SigFlags: 3 }))
  doc.catalog.set(PDFName.of('Perms'), doc.context.obj({ DocMDP: sig }))
  doc.catalog.set(PDFName.of('DSS'), doc.context.obj({ Certs: [cert] }))
  return doc.save({ useObjectStreams: false })
}

test('digital signatures go with the signer’s name, place, contact details, reason, time and certificate', async () => {
  const signed = await signedPdf()
  const result = await removePdfMetadata.run([fileOf(signed, 'contract.pdf')], specValues(removePdfMetadata))
  assert.equal(result.error, undefined)
  const after = await everythingIn(result.outputs[0].data)
  for (const s of ['Jane Doe', '12 Elm Street', 'jane.doe@example.com', 'I approve', 'D:20261201101010', 'PKCS7-CERT', 'CERT-jane']) assert.ok(!after.includes(s), `${s} was removed`)
  assert.ok(after.includes('Signature1'), 'the field itself stays')
  const rows = result.table.rows.filter(([k]) => k === 'Digital signature')
  assert.equal(rows.length, 1)
  assert.match(rows[0][1], /Jane Doe, signed 2026-12-01 10:10:10 \+01:00, 12 Elm Street/)
  assert.match(result.note, /signatures were removed with the signer’s details/)
  const out = await PDFDocument.load(result.outputs[0].data)
  assert.equal(out.catalog.get(PDFName.of('Perms')), undefined)
  assert.equal(out.catalog.get(PDFName.of('DSS')), undefined)
  assert.equal(out.catalog.lookup(PDFName.of('AcroForm')).get(PDFName.of('SigFlags')), undefined)

  // Kept on request, and then the note says exactly what stays.
  const keep = await removePdfMetadata.run([fileOf(signed, 'contract.pdf')], { ...specValues(removePdfMetadata), signatures: false })
  assert.ok((await everythingIn(keep.outputs[0].data)).includes('Jane Doe'))
  assert.match(keep.note, /signatures were kept: they still hold the signer’s name, certificate and signing time/)
})

test('photos stored inside the page drawing are named in the note as not checked', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([100, 100])
  const data = String.fromCharCode(...TINY_JPEG)
  page.node.addContentStream(doc.context.register(doc.context.stream(`q 10 0 0 10 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /DCT /L ${TINY_JPEG.length} ID ${data} EI Q`, {})))
  const result = await removePdfMetadata.run([fileOf(await doc.save())], specValues(removePdfMetadata))
  assert.match(result.note, /1 small picture stored inside the page drawing \(inline image\) was not checked/)
})

test('replaced JPEG streams keep a correct length', async () => {
  const dirty = await dirtyPdf()
  const { bytes } = await removeMetadata(dirty)
  const doc = await PDFDocument.load(bytes)
  const images = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Filter'))?.toString() === '/DCTDecode')
  assert.equal(images.length, 1)
  const [, img] = images[0]
  assert.equal(img.dict.get(PDFName.of('Length')).asNumber(), img.contents.length)
  assert.deepEqual([...img.contents.subarray(-2)], [0xff, 0xd9])
})
