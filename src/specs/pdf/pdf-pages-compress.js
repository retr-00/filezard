// Compress PDF (DOM-free core; the browser part that re-encodes pictures is passed in).
//
// What makes a PDF big is nearly always its pictures: photos and scans stored as JPEG
// (DCTDecode). compressPdf() re-encodes each of them at the chosen level's quality, scaled down
// to the level's largest side, and keeps whichever of the old and new picture is smaller. It
// also takes the metadata out of JPEGs (losslessly, as Images to PDF does), compresses streams
// that were stored without compression (losslessly), drops page thumbnails (readers draw their
// own) and objects nothing uses, and saves with object streams. Text, vector drawings, fonts and
// document details are not changed. The result is never larger than the input: when nothing could
// be saved, the original bytes come back with `unchanged: true`.
//
// Pictures are re-encoded only when the browser can decode them to exactly the colours a PDF
// reader shows: JPEGs in RGB (DeviceRGB, CalRGB or an RGB ICC profile), 8 bits, with no Decode
// array, colour-key mask or ColorTransform setting, and not used as another picture's mask.
// Grey, CMYK and other pictures are left as they are.
//
// reencodeJpeg(jpegBytes, { width, height, quality }) must resolve to new JPEG bytes of that size
// (or null when it cannot); the browser one is src/tools/pdf/pdf-pages/reencodeJpeg.js.
import { PDFRawStream, PDFName, PDFArray, PDFDict, PDFNumber, PDFBool, PDFRef } from 'pdf-lib'
import { loadPdf, collectGarbage, stopIfAborted, plural, formatCount } from './pdf-pages-util.js'
import { jpegForPdf, jpegFrame } from './pdf-pages-jpeg.js'
import { formatBytes } from '../util.js'

const N = name => PDFName.of(name)

/** The levels: JPEG quality (0-1) and the largest side, in pixels, pictures are scaled down to. */
export const COMPRESSION_LEVELS = [
  { value: 'low', label: 'Light: pictures stay sharp', quality: 0.85, maxSide: 3000 },
  { value: 'medium', label: 'Balanced (recommended)', quality: 0.72, maxSide: 2000 },
  { value: 'high', label: 'Strong: smallest file, softer pictures', quality: 0.55, maxSide: 1400 },
]

export const levelFor = value => COMPRESSION_LEVELS.find(l => l.value === value) || COMPRESSION_LEVELS[1]

/** A re-encoded picture is kept only when it is at least this much smaller (no quality lost for a few bytes). */
const MIN_GAIN = 0.03
/** Pictures smaller than this are not worth re-encoding. */
const MIN_PICTURE_BYTES = 4096

const isName = (value, name) => value instanceof PDFName && value === N(name)

/** True for a stream whose only filter is DCTDecode. */
function onlyDct(dict) {
  const filter = dict.get(N('Filter'))
  if (isName(filter, 'DCTDecode')) return true
  return filter instanceof PDFArray && filter.size() === 1 && isName(filter.get(0), 'DCTDecode')
}

/** True when an image's colour space is RGB that a browser decodes to the same values. */
function rgbColorSpace(ctx, dict) {
  const space = ctx.lookup(dict.get(N('ColorSpace')))
  if (isName(space, 'DeviceRGB')) return true
  if (!(space instanceof PDFArray) || space.size() < 2) return false
  const family = space.get(0)
  if (isName(family, 'CalRGB')) return true
  if (!isName(family, 'ICCBased')) return false
  const profile = ctx.lookup(space.get(1))
  const n = profile?.dict?.lookup?.(N('N'))
  return n instanceof PDFNumber && n.asNumber() === 3
}

const numberOf = (ctx, value) => {
  const n = ctx.lookup(value)
  return n instanceof PDFNumber ? n.asNumber() : NaN
}

/** True for a Decode array that changes nothing ([0 1 0 1 0 1]). */
function plainDecode(ctx, dict) {
  const decode = ctx.lookup(dict.get(N('Decode')))
  if (decode === undefined) return true
  if (!(decode instanceof PDFArray)) return false
  return decode.asArray().every((v, i) => numberOf(ctx, v) === (i % 2 ? 1 : 0))
}

/** True when DecodeParms says nothing about ColorTransform (the only DCT parameter). */
function plainParms(ctx, dict) {
  const parms = ctx.lookup(dict.get(N('DecodeParms')))
  const list = parms instanceof PDFArray ? parms.asArray().map(p => ctx.lookup(p)) : [parms]
  return list.every(p => !(p instanceof PDFDict) || p.get(N('ColorTransform')) === undefined)
}

/**
 * The JPEG pictures of a document: [{ ref, stream, width, height, recode, keepSize }].
 * `recode` says whether the picture may be re-encoded (see the top of this file); every JPEG
 * may lose its metadata. `keepSize`: its soft mask has a Matte, which needs the same size.
 */
export function jpegPictures(doc) {
  const ctx = doc.context
  const images = []
  const masks = new Set()
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || !isName(obj.dict.get(N('Subtype')), 'Image')) continue
    images.push([ref, obj])
    for (const key of ['SMask', 'Mask']) {
      const mask = obj.dict.get(N(key))
      if (mask instanceof PDFRef) masks.add(mask)
    }
  }
  const out = []
  for (const [ref, stream] of images) {
    const dict = stream.dict
    if (!onlyDct(dict)) continue
    const width = numberOf(ctx, dict.get(N('Width')))
    const height = numberOf(ctx, dict.get(N('Height')))
    const bits = dict.get(N('BitsPerComponent')) === undefined ? 8 : numberOf(ctx, dict.get(N('BitsPerComponent')))
    const smask = ctx.lookup(dict.get(N('SMask')))
    const recode = width > 0 && height > 0 && bits === 8 && !masks.has(ref)
      && dict.get(N('ImageMask')) !== PDFBool.True && !(ctx.lookup(dict.get(N('Mask'))) instanceof PDFArray)
      && rgbColorSpace(ctx, dict) && plainDecode(ctx, dict) && plainParms(ctx, dict)
    const keepSize = smask instanceof PDFRawStream && smask.dict.get(N('Matte')) !== undefined
    out.push({ ref, stream, width, height, recode, keepSize })
  }
  return out
}

/**
 * Replaces an image stream's data. A re-encoded picture gets a plain DCTDecode dictionary with
 * its new size; a picture that only lost its metadata keeps its dictionary exactly as it was
 * (its DecodeParms may hold a ColorTransform that its colours depend on).
 */
function replacePicture(ctx, picture, bytes, { recoded, width, height }) {
  const dict = picture.stream.dict.clone(ctx)
  if (recoded) {
    dict.set(N('Filter'), N('DCTDecode'))
    dict.delete(N('DecodeParms'))
    dict.set(N('Width'), PDFNumber.of(width))
    dict.set(N('Height'), PDFNumber.of(height))
    dict.set(N('BitsPerComponent'), PDFNumber.of(8))
  }
  ctx.assign(picture.ref, PDFRawStream.of(dict, bytes))
}

/** Size a picture is re-encoded at: scaled down to fit maxSide, never up. */
export function targetSize(width, height, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Streams stored without compression get FlateDecode when that makes them smaller. Returns how many. */
function compressPlainStreams(ctx) {
  let count = 0
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(N('Filter')) !== undefined) continue
    if (obj.dict.get(N('F')) !== undefined) continue // its data is in another file
    const type = obj.dict.get(N('Type'))
    // XMP metadata stays readable by tools that do not decompress (PDF/A asks for that).
    if (isName(type, 'Metadata') || isName(type, 'XRef') || isName(type, 'ObjStm')) continue
    if (obj.contents.length < 64) continue
    const packed = ctx.flateStream(obj.contents)
    if (packed.contents.length >= obj.contents.length - 16) continue
    for (const [key, value] of obj.dict.entries()) {
      if (key !== N('Length') && key !== N('Filter') && key !== N('DecodeParms')) packed.dict.set(key, value)
    }
    ctx.assign(ref, packed)
    count++
  }
  return count
}

/**
 * Compresses PDF bytes. Options: level ('low' | 'medium' | 'high'), reencodeJpeg (see above),
 * name (for messages), signal, progress(fraction, label). Returns
 * { data, unchanged, originalSize, size, saved, pictures: { found, recoded, scaled, cleaned }, streams, thumbnails }.
 */
export async function compressPdf(bytes, { level = 'medium', reencodeJpeg, name = 'This file', signal, progress } = {}) {
  const settings = levelFor(level)
  progress?.(0.02, 'Reading the PDF')
  const doc = await loadPdf(bytes, name)
  const ctx = doc.context

  // Thumbnails are small pictures of each page that readers can draw themselves.
  let thumbnails = 0
  for (const page of doc.getPages()) {
    if (page.node.get(N('Thumb')) !== undefined) { page.node.delete(N('Thumb')); thumbnails++ }
  }
  collectGarbage(doc)

  const pictures = jpegPictures(doc)
  const stats = { found: pictures.length, recoded: 0, scaled: 0, cleaned: 0 }
  for (const [i, picture] of pictures.entries()) {
    stopIfAborted(signal)
    progress?.(0.05 + (0.85 * i) / Math.max(1, pictures.length), `Compressing picture ${formatCount(i + 1)} of ${formatCount(pictures.length)}`)
    const original = picture.stream.contents
    // Without metadata first: never larger, nothing re-encoded.
    let best = jpegForPdf(original)
    if (best.length >= original.length || !jpegFrame(best)) best = original
    let size = { width: picture.width, height: picture.height }
    let recoded = false
    if (picture.recode && typeof reencodeJpeg === 'function' && best.length >= MIN_PICTURE_BYTES) {
      const target = picture.keepSize ? size : targetSize(picture.width, picture.height, settings.maxSide)
      let encoded = null
      try {
        // Decoded as PDF readers do: stored pixels, no EXIF turn, no colour profile.
        encoded = await reencodeJpeg(jpegForPdf(original, { keepColorProfile: false }), { ...target, quality: settings.quality })
      } catch {
        encoded = null
      }
      const frame = jpegFrame(encoded)
      const fits = frame && frame.components === 3 && frame.bits === 8 && frame.width > 0 && frame.height > 0
        && (!picture.keepSize || (frame.width === picture.width && frame.height === picture.height))
      if (fits && encoded.length <= best.length * (1 - MIN_GAIN)) {
        best = encoded
        size = { width: frame.width, height: frame.height }
        recoded = true
        stats.recoded++
        if (frame.width < picture.width || frame.height < picture.height) stats.scaled++
      }
    }
    if (best === original) continue
    if (!recoded) stats.cleaned++
    replacePicture(ctx, picture, best, { recoded, ...size })
  }
  stopIfAborted(signal)
  progress?.(0.9, 'Saving')
  const streams = compressPlainStreams(ctx)
  collectGarbage(doc)
  const out = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false })
  const result = { originalSize: bytes.length, pictures: stats, streams, thumbnails }
  if (out.length >= bytes.length) return { ...result, data: bytes, unchanged: true, size: bytes.length, saved: 0 }
  return { ...result, data: out, unchanged: false, size: out.length, saved: bytes.length - out.length }
}

/** Plain words for a compressPdf() result. */
export function compressionSummary(result) {
  const { pictures, unchanged } = result
  if (unchanged) {
    return pictures.found
      ? 'This PDF could not be made smaller at this level, so it was left as it is. Its pictures are already compressed at least this much; a stronger level may still help.'
      : 'This PDF could not be made smaller, so it was left as it is. It has no JPEG photos or scans to compress, and its text and drawings are already stored compactly.'
  }
  const parts = [`Saved ${formatBytes(result.saved)} (${(Math.round((result.saved / result.originalSize) * 1000) / 10).toFixed(1)}%).`]
  if (pictures.found) {
    const recoded = `${plural(pictures.recoded, 'picture')} of ${formatCount(pictures.found)} re-encoded`
    parts.push(`${recoded}${pictures.scaled ? `, ${formatCount(pictures.scaled)} of them scaled down` : ''}; pictures that would not get smaller were kept as they were.`)
  } else {
    parts.push('This PDF has no JPEG photos or scans, so only its structure was compacted.')
  }
  return parts.join(' ')
}
