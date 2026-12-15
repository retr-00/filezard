// Camera details inside the photos of a PDF: EXIF (with GPS), XMP, comments, extra pictures and
// anything else stored after the image. Removed without re-encoding the picture, which is copied
// byte for byte. Used by Remove PDF Metadata (every image) and Redact PDF (images on pages kept as
// text). DOM-free.
//   JPEG          (DCTDecode) the same cleaning as the EXIF Remover (src/specs/security/metadata.js):
//                 every APPn and COM segment except JFIF, the colour profile and Adobe's colour
//                 transform, wherever it sits, and all data after the end-of-image marker (MPF second
//                 pictures, gain maps, motion-photo videos).
//   JPEG 2000     (JPXDecode) the XML and UUID boxes (XMP, EXIF, GeoJP2 locations) and UUID lists.
//                 A bare codestream has no such boxes and is left as it is.
// A JPEG that is also packed with other filters ([/FlateDecode /DCTDecode]) is unpacked first and
// stored with its JPEG filter alone, which draws the same picture.
import { PDFName, PDFArray, PDFDict, PDFNull, PDFRawStream } from 'pdf-lib'
import { stripJpeg } from '../security/metadata.js'
import { get, filtersOf, arrayItems, decodeStream } from './pdf-convert-pdf.js'

const KIND_OF_FILTER = { DCTDecode: 'jpeg', DCT: 'jpeg', JPXDecode: 'jpx' }

/** 'jpeg', 'jpx' or null: the kind of photo an image stream holds, from its last filter. */
export function photoKind(doc, stream) {
  const filters = filtersOf(doc, stream)
  return KIND_OF_FILTER[filters[filters.length - 1]] || null
}

/** True when inline image filters (abbreviated or not) store a photo. */
export function isPhotoFilter(name) {
  return !!KIND_OF_FILTER[name] || name === 'JPX'
}

const JP2_SIGNATURE = [0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a]
// Top-level JPEG 2000 boxes that hold metadata, not the picture.
const JP2_METADATA = { 'xml ': 'XML (XMP)', uuid: 'UUID data (EXIF, GeoJP2)', uinf: 'UUID list' }

const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const boxType = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/**
 * A JPEG 2000 file without its metadata boxes: { bytes, removed: [{ what, bytes }] }.
 * A bare codestream (no box structure) comes back unchanged. Throws on a damaged box structure.
 */
export function stripJp2(bytes) {
  if (!JP2_SIGNATURE.every((b, i) => bytes[i] === b)) return { bytes, removed: [] }
  const parts = []
  const removed = []
  let pos = 0
  while (pos < bytes.length) {
    if (pos + 8 > bytes.length) throw new Error('This JPEG 2000 picture is cut short.')
    let length = u32(bytes, pos)
    const type = boxType(bytes, pos + 4)
    let header = 8
    if (length === 1) {
      if (pos + 16 > bytes.length) throw new Error('This JPEG 2000 picture is cut short.')
      length = u32(bytes, pos + 8) * 2 ** 32 + u32(bytes, pos + 12)
      header = 16
    } else if (length === 0) length = bytes.length - pos // the last box runs to the end
    if (length < header || pos + length > bytes.length) throw new Error('This JPEG 2000 picture is damaged.')
    if (JP2_METADATA[type]) removed.push({ what: JP2_METADATA[type], bytes: length })
    else parts.push(bytes.subarray(pos, pos + length))
    pos += length
  }
  return { bytes: removed.length ? concat(parts) : bytes, removed }
}

/** The data a photo stream holds once the filters before its photo filter are unpacked. */
async function photoData(doc, stream, filters, limit) {
  if (filters.length === 1) return stream.contents
  const parms = get(doc, stream, 'DecodeParms')
  const parmList = parms instanceof PDFArray ? arrayItems(doc, parms) : []
  const leading = doc.context.obj({ Filter: filters.slice(0, -1).map(f => PDFName.of(f)) })
  if (parmList.length) leading.set(PDFName.of('DecodeParms'), doc.context.obj(parmList.slice(0, filters.length - 1).map(p => (p instanceof PDFDict ? p : PDFNull))))
  return decodeStream(doc, PDFRawStream.of(leading, stream.contents), { limit })
}

/**
 * Removes the camera details of one image stream, in place.
 * Returns null when the stream is not a photo, else { kind, status, removed, what }:
 *   status   'cleaned' (something was removed), 'clean' (nothing to remove) or 'failed' (the
 *            photo could not be read, so it was left as it is and may still hold its details)
 *   removed  bytes removed;  what  labels of what was removed
 */
export async function cleanPhotoStream(doc, stream, { limit = 256 * 1024 * 1024 } = {}) {
  if (!(stream instanceof PDFRawStream)) return null
  const kind = photoKind(doc, stream)
  if (!kind) return null
  const filters = filtersOf(doc, stream)
  try {
    const data = await photoData(doc, stream, filters, limit)
    const result = kind === 'jpeg' ? stripJpeg(data, { keepOrientation: false, keepColorProfile: true }) : stripJp2(data)
    if (!result.removed.length) return { kind, status: 'clean', removed: 0, what: [] }
    stream.contents = result.bytes // pdf-lib writes /Length from the contents when saving
    if (filters.length > 1) {
      // Stored with the photo filter alone from now on (with that filter's own parameters).
      const parms = get(doc, stream, 'DecodeParms')
      const last = parms instanceof PDFArray ? arrayItems(doc, parms)[filters.length - 1] : undefined
      stream.dict.set(PDFName.of('Filter'), PDFName.of(filters[filters.length - 1]))
      if (last instanceof PDFDict) stream.dict.set(PDFName.of('DecodeParms'), last)
      else stream.dict.delete(PDFName.of('DecodeParms'))
    }
    return { kind, status: 'cleaned', removed: result.removed.reduce((n, r) => n + r.bytes, 0), what: [...new Set(result.removed.map(r => r.what))] }
  } catch {
    return { kind, status: 'failed', removed: 0, what: [] }
  }
}
