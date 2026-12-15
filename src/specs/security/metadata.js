// Removing metadata from JPEG, PNG and WebP files without re-encoding them
// (EXIF Remover, a FileTool spec). The image data is copied byte for byte. Only
// the blocks a viewer needs to show the picture are kept (an allowlist); every
// other block is left out and named in the report, unknown blocks included:
//   JPEG  Removed: APP1 (EXIF, XMP), APP2 blocks other than the colour profile
//         (MPF picture index, FlashPix), APP11 (JUMBF, such as Content
//         Credentials), APP13 (IPTC/Photoshop), every other APPn block, COM
//         (comments), and any data after the end-of-image marker (extra pictures
//         such as HDR gain maps and previews, which carry their own metadata).
//         APP0 is kept only as the standard 16-byte JFIF header (its thumbnail,
//         any extra bytes and other APP0 blocks such as camera data go), and APP14
//         only as the standard 12-byte Adobe colour-transform block.
//   PNG   Kept: IHDR, PLTE, IDAT, IEND (emptied), tRNS, gAMA, cHRM, sRGB, sBIT,
//         pHYs, cICP, mDCv, cLLI (colour and HDR display data), acTL, fcTL, fdAT
//         (APNG), and iCCP unless switched off; chunks of a fixed size only at
//         that size, so they cannot carry extra data. Removed: everything else,
//         such as tEXt, zTXt, iTXt (text and XMP), eXIf (EXIF), tIME, caBX
//         (Content Credentials), unknown chunks, and data after IEND.
//   WebP  Kept: VP8X (rebuilt, its flags matching what is left), VP8, VP8L, ALPH,
//         ANIM, ANMF (each frame keeps only its image data), and ICCP unless
//         switched off. Removed: everything else, such as EXIF, XMP, C2PA (Content
//         Credentials), unknown chunks, and data after the RIFF chunk.
// The EXIF orientation can be kept as a new EXIF block holding nothing else.

import { formatBytes } from '../util.js'

// ── Helpers ─────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/** CRC-32 as PNG uses it. */
export function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const text = (bytes, start, length) => String.fromCharCode(...bytes.subarray(start, start + length))
const startsWith = (bytes, prefix) => bytes.length >= prefix.length && text(bytes, 0, prefix.length) === prefix
const u16be = (b, o) => (b[o] << 8) | b[o + 1]
const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** A chunk or block name that is safe to show: printable ASCII only. */
const printableName = name => name.replace(/[^\x20-\x7e]/g, '?').trim() || '?'

const CONTENT_CREDENTIALS = 'Content Credentials (C2PA)'

/**
 * How the report names a block that is left out: its known name, EXIF when it
 * holds a TIFF structure (so a GPS position in it is counted), or "Unknown block".
 * Returns { what, hasGps }.
 */
function otherBlock(type, data, names) {
  if (names[type]) return { what: names[type], hasGps: false }
  const tiff = data.length >= 8 && startsWith(data, 'Exif\0\0') ? data.subarray(6) : data
  const head = text(tiff, 0, Math.min(4, tiff.length))
  if (tiff.length >= 8 && (head === 'II*\0' || head === 'MM\0*')) {
    const s = tiffSummary(tiff)
    return { what: exifLabel(s), hasGps: s.hasGps }
  }
  return { what: `Unknown block (${printableName(type)})`, hasGps: false }
}

export class ImageFormatError extends Error {}

/** 'jpeg', 'png', 'webp' or null, from the first bytes. */
export function detectFormat(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (bytes.length >= 8 && u32be(bytes, 0) === 0x89504e47 && u32be(bytes, 4) === 0x0d0a1a0a) return 'png'
  if (bytes.length >= 12 && text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') return 'webp'
  return null
}

// ── EXIF (TIFF) ─────────────────────────────────────────────────────────────

/**
 * Orientation (1-8, or null) and whether there is a GPS directory, read from a
 * TIFF block. Never throws: damaged data just reports nothing.
 */
export function tiffSummary(tiff) {
  const none = { orientation: null, hasGps: false }
  if (!tiff || tiff.length < 8) return none
  const order = text(tiff, 0, 2)
  if (order !== 'II' && order !== 'MM') return none
  const le = order === 'II'
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.length)
  if (view.getUint16(2, le) !== 42) return none
  const ifd = view.getUint32(4, le)
  if (ifd + 2 > tiff.length) return none
  const count = view.getUint16(ifd, le)
  let orientation = null
  let hasGps = false
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > tiff.length) break
    const tag = view.getUint16(entry, le)
    if (tag === 0x0112 && view.getUint16(entry + 2, le) === 3) {
      const value = view.getUint16(entry + 8, le)
      if (value >= 1 && value <= 8) orientation = value
    }
    if (tag === 0x8825) hasGps = true
  }
  return { orientation, hasGps }
}

/** A TIFF block holding only the orientation tag. */
export function orientationTiff(orientation) {
  return new Uint8Array([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // big-endian TIFF, IFD0 at offset 8
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, orientation >> 8, orientation & 255, 0x00, 0x00, // Orientation, SHORT, 1
    0x00, 0x00, 0x00, 0x00, // no next IFD
  ])
}

const EXIF_HEADER = 'Exif\0\0'
const exifPayload = bytes => (startsWith(bytes, EXIF_HEADER) ? bytes.subarray(6) : bytes)
const exifLabel = summary => (summary.hasGps ? 'EXIF (with GPS location)' : 'EXIF')

// ── JPEG ────────────────────────────────────────────────────────────────────

const XMP_NS = 'http://ns.adobe.com/xap/1.0/\0'
const XMP_EXTENSION = 'http://ns.adobe.com/xmp/extension/\0'

/** A JPEG marker segment: FF xx, a length that counts itself, then the payload. */
function jpegSegment(marker, payload) {
  const out = new Uint8Array(4 + payload.length)
  out.set([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255])
  out.set(payload, 4)
  return out
}

/** APP11 holding a JUMBF box (JPEG XT: "JP", box instance, packet number, then the box itself). */
const isJumbf = payload => payload.length >= 16 && startsWith(payload, 'JP') && text(payload, 12, 4) === 'jumb'

/**
 * What happens to one JPEG segment:
 *   { remove: true, what, exif? }   left out (exif: its TIFF block, for the summary)
 *   { rebuild, what }               replaced by the cleaned segment `rebuild`; `what` names the part left out
 *   { remove: false, keptAs? }      copied as it is
 * `jumbf` remembers, per JUMBF box instance, whether its first packet named Content Credentials.
 */
function jpegSegmentKind(marker, payload, keepColorProfile, jumbf = new Map()) {
  if (marker === 0xe0) {
    // Only the standard JFIF header is kept: 14 bytes, ending in a 0 × 0 thumbnail.
    if (startsWith(payload, 'JFIF\0') && payload.length >= 14) {
      if (payload.length === 14 && payload[12] === 0 && payload[13] === 0) return { remove: false }
      return {
        rebuild: jpegSegment(0xe0, concat([payload.subarray(0, 12), new Uint8Array(2)])),
        what: payload[12] * payload[13] > 0 ? 'JFIF thumbnail' : 'Extra data in the JFIF header',
      }
    }
    if (startsWith(payload, 'JFXX\0')) return { remove: true, what: 'JFIF thumbnail' }
    if (payload.length >= 14 && text(payload, 6, 8) === 'HEAPJPGM') return { remove: true, what: 'Camera data (CIFF)' }
    return { remove: true, what: 'APP0 data' }
  }
  if (marker === 0xee) {
    // Only the standard 12-byte Adobe block (version, flags, colour transform) is kept.
    if (startsWith(payload, 'Adobe') && payload.length >= 12) {
      if (payload.length === 12) return { remove: false }
      return { rebuild: jpegSegment(0xee, payload.subarray(0, 12)), what: 'Extra data in the Adobe header' }
    }
    return { remove: true, what: 'APP14 data' }
  }
  if (marker === 0xeb && isJumbf(payload)) {
    const instance = u16be(payload, 2)
    if (!jumbf.has(instance)) jumbf.set(instance, text(payload, 0, Math.min(96, payload.length)).includes('c2pa') ? CONTENT_CREDENTIALS : 'JUMBF data')
    return { remove: true, what: jumbf.get(instance) }
  }
  if (marker === 0xe1) {
    if (startsWith(payload, EXIF_HEADER)) return { remove: true, what: 'EXIF', exif: payload.subarray(6) }
    if (startsWith(payload, XMP_NS)) return { remove: true, what: 'XMP' }
    if (startsWith(payload, XMP_EXTENSION)) return { remove: true, what: 'XMP (extended)' }
    return { remove: true, what: 'APP1 data' }
  }
  if (marker === 0xe2) {
    if (startsWith(payload, 'ICC_PROFILE\0')) return keepColorProfile ? { remove: false, keptAs: 'Colour profile' } : { remove: true, what: 'Colour profile (ICC)' }
    if (startsWith(payload, 'MPF\0')) return { remove: true, what: 'Picture index (MPF)' }
    return { remove: true, what: 'APP2 data' }
  }
  if (marker === 0xed) return { remove: true, what: 'IPTC / Photoshop' }
  if (marker === 0xfe) return { remove: true, what: 'Comment' }
  if (marker >= 0xe3 && marker <= 0xef) return { remove: true, what: `APP${marker - 0xe0} data` }
  return { remove: false }
}

/** Removes metadata from a JPEG. See the comment at the top of this file. */
export function stripJpeg(bytes, { keepOrientation = true, keepColorProfile = true } = {}) {
  if (detectFormat(bytes) !== 'jpeg') throw new ImageFormatError('This is not a JPEG file.')
  const parts = [bytes.subarray(0, 2)]
  const removed = []
  const kept = []
  const jumbf = new Map()
  let summary = { orientation: null, hasGps: false }
  let insertAt = 1
  let pos = 2
  let ended = false
  let first = true
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) throw new ImageFormatError('This JPEG is damaged (a marker is missing), so it was not changed.')
    let m = pos
    while (m + 1 < bytes.length && bytes[m + 1] === 0xff) m++ // fill bytes before a marker
    if (m + 1 >= bytes.length) throw new ImageFormatError('This JPEG is cut short, so it was not changed.')
    const marker = bytes[m + 1]
    if (marker === 0xd9) {
      parts.push(bytes.subarray(pos, m + 2))
      pos = m + 2
      ended = true
      break
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(bytes.subarray(pos, m + 2))
      pos = m + 2
      continue
    }
    if (m + 4 > bytes.length) throw new ImageFormatError('This JPEG is cut short, so it was not changed.')
    const length = u16be(bytes, m + 2)
    const end = m + 2 + length
    if (length < 2 || end > bytes.length) throw new ImageFormatError('This JPEG is cut short or damaged, so it was not changed.')
    const payload = bytes.subarray(m + 4, end)
    const isFirst = first
    first = false

    const kind = jpegSegmentKind(marker, payload, keepColorProfile, jumbf)
    if (kind.rebuild) {
      // A JFIF or Adobe header with extra data: the standard part is kept, the rest goes.
      parts.push(kind.rebuild)
      removed.push({ what: kind.what, bytes: end - pos - kind.rebuild.length })
      if (isFirst && marker === 0xe0) insertAt = parts.length
      pos = end
      continue
    }
    if (kind.remove) {
      if (kind.exif) {
        const s = tiffSummary(kind.exif)
        summary = { orientation: summary.orientation ?? s.orientation, hasGps: summary.hasGps || s.hasGps }
        removed.push({ what: exifLabel(s), bytes: end - pos })
      } else {
        removed.push({ what: kind.what, bytes: end - pos })
      }
      pos = end
      continue
    }
    if (kind.keptAs) kept.push(kind.keptAs)
    parts.push(bytes.subarray(pos, end))
    if (isFirst && marker === 0xe0) insertAt = parts.length
    pos = end

    if (marker === 0xda) {
      // Entropy-coded data runs to the next marker that is not a stuffed 00 or a restart marker.
      let i = pos
      while (i < bytes.length) {
        if (bytes[i] === 0xff && i + 1 < bytes.length) {
          const next = bytes[i + 1]
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { i += 2; continue }
          break
        }
        i++
      }
      parts.push(bytes.subarray(pos, i))
      pos = i
    }
  }
  if (!ended) throw new ImageFormatError('This JPEG has no end marker (it may be cut short), so it was not changed.')
  if (pos < bytes.length) removed.push({ what: 'Data after the image (such as extra pictures or previews)', bytes: bytes.length - pos })
  if (keepOrientation && summary.orientation > 1) {
    const tiff = orientationTiff(summary.orientation)
    const segment = new Uint8Array([0xff, 0xe1, 0, tiff.length + 8, ...new TextEncoder().encode(EXIF_HEADER), ...tiff])
    parts.splice(insertAt, 0, segment)
    kept.push('Rotation setting')
  }
  return { format: 'jpeg', bytes: concat(parts), removed, kept, ...summary }
}

// ── PNG ─────────────────────────────────────────────────────────────────────

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

// The chunks a viewer needs to show the picture, each with a check of its data
// length: chunks of a fixed size are kept only at that size, so they cannot carry
// extra data. iCCP (kept unless switched off) and IEND (always written empty) are
// handled on their own. Every other chunk is removed.
const PNG_KEEP = new Map(Object.entries({
  IHDR: () => true, PLTE: () => true, IDAT: () => true,
  tRNS: n => n <= 256, gAMA: n => n === 4, cHRM: n => n === 32, sRGB: n => n === 1, sBIT: n => n >= 1 && n <= 4, pHYs: n => n === 9,
  cICP: n => n === 4, mDCv: n => n === 24, cLLI: n => n === 8, // colour space and HDR display data
  acTL: n => n === 8, fcTL: n => n === 26, fdAT: n => n >= 4, // animation (APNG)
}))

// Names for chunks that are removed, beyond text, EXIF and the colour profile.
const PNG_NAMES = {
  caBX: CONTENT_CREDENTIALS, tIME: 'Last-modified time', bKGD: 'Background colour', hIST: 'Palette histogram', sPLT: 'Suggested palette',
  oFFs: 'Image offset', pCAL: 'Pixel calibration', sCAL: 'Physical scale', sTER: 'Stereo layout', dSIG: 'Digital signature',
  iDOT: 'Apple decoding hint', vpAg: 'Virtual page size', gIFg: 'GIF animation data', gIFx: 'GIF application data', gIFt: 'GIF text',
}

const PNG_IEND = new Uint8Array([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]) // an empty IEND chunk with its CRC

/** Removes metadata from a PNG. See the comment at the top of this file. */
export function stripPng(bytes, { keepOrientation = true, keepColorProfile = true } = {}) {
  if (detectFormat(bytes) !== 'png') throw new ImageFormatError('This is not a PNG file.')
  const parts = [bytes.subarray(0, 8)]
  const removed = []
  const kept = []
  let summary = { orientation: null, hasGps: false }
  let insertAt = 1
  let pos = 8
  let ended = false
  while (pos + 12 <= bytes.length) {
    const length = u32be(bytes, pos)
    const type = text(bytes, pos + 4, 4)
    const end = pos + 12 + length
    if (end > bytes.length) throw new ImageFormatError('This PNG is cut short, so it was not changed.')
    const data = bytes.subarray(pos + 8, pos + 8 + length)
    if (type === 'IEND') {
      parts.push(PNG_IEND)
      if (length) removed.push({ what: 'Extra data in the end chunk', bytes: length })
      pos = end
      ended = true
      break
    }
    const fits = PNG_KEEP.get(type)
    if (fits?.(length) || (type === 'iCCP' && keepColorProfile)) {
      if (type === 'iCCP') kept.push('Colour profile')
      parts.push(bytes.subarray(pos, end))
      if (type === 'IHDR') insertAt = parts.length
      pos = end
      continue
    }
    let what
    if (fits) {
      what = `${type} chunk of an unexpected size`
    } else if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      // PNG keywords are 1-79 bytes; a damaged chunk without its NUL must not be read whole.
      const keyword = text(data, 0, Math.min(79, Math.max(0, data.indexOf(0)))) || 'text'
      what = keyword === 'XML:com.adobe.xmp' ? 'XMP' : `Text (${keyword})`
    } else if (type === 'eXIf') {
      const s = tiffSummary(exifPayload(data))
      summary = { orientation: summary.orientation ?? s.orientation, hasGps: summary.hasGps || s.hasGps }
      what = exifLabel(s)
    } else if (type === 'iCCP') {
      what = 'Colour profile (ICC)'
    } else {
      const other = otherBlock(type, data, PNG_NAMES)
      if (other.hasGps) summary = { ...summary, hasGps: true }
      what = other.what
    }
    removed.push({ what, bytes: end - pos })
    pos = end
  }
  if (!ended) throw new ImageFormatError('This PNG has no end chunk (it may be cut short), so it was not changed.')
  if (pos < bytes.length) removed.push({ what: 'Data after the image', bytes: bytes.length - pos })
  if (keepOrientation && summary.orientation > 1) {
    parts.splice(insertAt, 0, pngChunk('eXIf', orientationTiff(summary.orientation)))
    kept.push('Rotation setting')
  }
  return { format: 'png', bytes: concat(parts), removed, kept, ...summary }
}

// ── WebP ────────────────────────────────────────────────────────────────────

// VP8X flag bits (WebP container specification): ICC 0x20, alpha 0x10, EXIF 0x08, XMP 0x04, animation 0x02.
export const VP8X_FLAGS = { icc: 0x20, alpha: 0x10, exif: 0x08, xmp: 0x04, animation: 0x02 }

/** The chunks of a WebP file: [{ fourcc, start, end, data }], `end` including the pad byte. */
export function webpChunks(bytes) {
  if (detectFormat(bytes) !== 'webp') throw new ImageFormatError('This is not a WebP file.')
  const riffEnd = 8 + u32le(bytes, 4)
  if (riffEnd > bytes.length) throw new ImageFormatError('This WebP file is cut short, so it was not changed.')
  const chunks = []
  let pos = 12
  while (pos + 8 <= riffEnd) {
    const size = u32le(bytes, pos + 4)
    const dataEnd = pos + 8 + size
    if (dataEnd > riffEnd) throw new ImageFormatError('This WebP file is damaged, so it was not changed.')
    const end = Math.min(riffEnd, dataEnd + (size % 2))
    chunks.push({ fourcc: text(bytes, pos, 4), start: pos, end, data: bytes.subarray(pos + 8, dataEnd) })
    pos = end
  }
  return { chunks, riffEnd }
}

function riffChunk(fourcc, data) {
  const out = new Uint8Array(8 + data.length + (data.length % 2))
  for (let i = 0; i < 4; i++) out[i] = fourcc.charCodeAt(i)
  new DataView(out.buffer).setUint32(4, data.length, true)
  out.set(data, 8)
  return out
}

// Image data chunks: kept at the top level and inside animation frames.
const WEBP_IMAGE = new Set(['VP8 ', 'VP8L', 'ALPH'])
const WEBP_NAMES = { C2PA: CONTENT_CREDENTIALS }

/**
 * An animation frame (ANMF) with only its image data: the 16-byte frame header
 * (reserved bits cleared), then its ALPH, VP8 and VP8L sub-chunks. Unknown
 * sub-chunks, which the format allows after the image data, are removed.
 */
function cleanFrame(data, removed) {
  if (data.length < 16) return riffChunk('ANMF', data)
  const header = data.slice(0, 16)
  header[15] &= 0x03 // 6 reserved bits, then the blending and disposal bits
  const keep = [header]
  let pos = 16
  while (pos + 8 <= data.length) {
    const size = u32le(data, pos + 4)
    const dataEnd = pos + 8 + size
    if (dataEnd > data.length) break
    const end = Math.min(data.length, dataEnd + (size % 2))
    const fourcc = text(data, pos, 4)
    if (WEBP_IMAGE.has(fourcc)) keep.push(data.subarray(pos, end))
    else removed.push({ what: otherBlock(fourcc, data.subarray(pos + 8, dataEnd), WEBP_NAMES).what, bytes: end - pos })
    pos = end
  }
  if (pos < data.length) removed.push({ what: 'Extra data in an animation frame', bytes: data.length - pos })
  return riffChunk('ANMF', concat(keep))
}

/** Removes metadata from a WebP. See the comment at the top of this file. */
export function stripWebp(bytes, { keepOrientation = true, keepColorProfile = true } = {}) {
  const { chunks, riffEnd } = webpChunks(bytes)
  const parts = []
  const removed = []
  const kept = []
  let summary = { orientation: null, hasGps: false }
  let vp8x = null // { index, data } of the extended-format header, rebuilt at the end
  let iccKept = false
  for (const chunk of chunks) {
    const { fourcc, data } = chunk
    const size = chunk.end - chunk.start
    if (fourcc === 'VP8X' && !vp8x) {
      vp8x = { index: parts.length, data }
      parts.push(null)
      if (data.length > 10) removed.push({ what: 'Extra data in the VP8X header', bytes: size - 18 })
      continue
    }
    if (WEBP_IMAGE.has(fourcc)) {
      parts.push(bytes.subarray(chunk.start, chunk.end))
      continue
    }
    if (fourcc === 'ANIM') {
      // Background colour and loop count: 6 bytes; anything after them goes.
      if (data.length > 6) {
        const anim = riffChunk('ANIM', data.subarray(0, 6))
        parts.push(anim)
        removed.push({ what: 'Extra data in the animation header', bytes: size - anim.length })
      } else parts.push(bytes.subarray(chunk.start, chunk.end))
      continue
    }
    if (fourcc === 'ANMF') {
      parts.push(cleanFrame(data, removed))
      continue
    }
    if (fourcc === 'ICCP' && keepColorProfile) {
      iccKept = true
      kept.push('Colour profile')
      parts.push(bytes.subarray(chunk.start, chunk.end))
      continue
    }
    let what
    if (fourcc === 'EXIF') {
      const s = tiffSummary(exifPayload(data))
      summary = { orientation: summary.orientation ?? s.orientation, hasGps: summary.hasGps || s.hasGps }
      what = exifLabel(s)
    } else if (fourcc === 'XMP ') {
      what = 'XMP'
    } else if (fourcc === 'ICCP') {
      what = 'Colour profile (ICC)'
    } else {
      const other = otherBlock(fourcc, data, WEBP_NAMES)
      if (other.hasGps) summary = { ...summary, hasGps: true }
      what = other.what
    }
    removed.push({ what, bytes: size })
  }
  const addExif = keepOrientation && summary.orientation > 1 && !!vp8x
  if (addExif) {
    parts.push(riffChunk('EXIF', orientationTiff(summary.orientation)))
    kept.push('Rotation setting')
  }
  if (vp8x) {
    // Flags that match what is left: alpha and animation as they were, ICC and EXIF
    // only for the chunks kept or added, XMP and the reserved bits cleared.
    const flags = ((vp8x.data[0] ?? 0) & (VP8X_FLAGS.alpha | VP8X_FLAGS.animation)) | (iccKept ? VP8X_FLAGS.icc : 0) | (addExif ? VP8X_FLAGS.exif : 0)
    let header
    if (vp8x.data.length >= 10) {
      header = new Uint8Array(10)
      header[0] = flags
      header.set(vp8x.data.subarray(4, 10), 4) // canvas width and height; the 3 reserved bytes stay 0
    } else {
      header = vp8x.data.slice() // too short to rebuild (damaged): only its flags are fixed
      if (header.length) header[0] = flags
    }
    parts[vp8x.index] = riffChunk('VP8X', header)
  }
  if (riffEnd < bytes.length) removed.push({ what: 'Data after the image', bytes: bytes.length - riffEnd })
  const body = concat(parts)
  const out = new Uint8Array(12 + body.length)
  out.set(bytes.subarray(0, 4), 0)
  new DataView(out.buffer).setUint32(4, 4 + body.length, true)
  out.set(bytes.subarray(8, 12), 8)
  out.set(body, 12)
  return { format: 'webp', bytes: out, removed, kept, ...summary }
}

// ── Any supported file ──────────────────────────────────────────────────────

const STRIPPERS = { jpeg: stripJpeg, png: stripPng, webp: stripWebp }
const MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
export const FORMAT_NAMES = { jpeg: 'JPEG', png: 'PNG', webp: 'WebP' }

/** Removes metadata from a JPEG, PNG or WebP. Throws ImageFormatError with a plain message otherwise. */
export function stripMetadata(bytes, options = {}) {
  const format = detectFormat(bytes)
  if (!format) throw new ImageFormatError('Only JPEG, PNG and WebP images are supported.')
  return STRIPPERS[format](bytes, options)
}

/** Gives repeated names a counter so a ZIP does not overwrite files: a.jpg, a (2).jpg. */
export function uniqueNames(names) {
  const used = new Set()
  return names.map(name => {
    let candidate = name
    const dot = name.lastIndexOf('.')
    for (let n = 2; used.has(candidate.toLowerCase()); n++) {
      candidate = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}

/** What the page says was removed and kept, for the options in use. */
export function removalSummary({ keepOrientation = true, keepColorProfile = true } = {}) {
  const keptList = ['the picture itself, untouched (it is not re-encoded)']
  if (keepOrientation) keptList.push('the rotation setting, so photos stay upright')
  if (keepColorProfile) keptList.push('the colour profile, so colours stay accurate')
  return `Removed: EXIF (camera, settings, dates, GPS location), XMP, IPTC, comments, thumbnails, Content Credentials (C2PA), PNG text and timestamps, every other block the picture does not need (unknown ones included), and data after the image. Kept: ${keptList.join('; ')}.`
}

export const exifRemover = {
  accept: '.jpg,.jpeg,.jfif,.png,.webp,image/jpeg,image/png,image/webp',
  multiple: true,
  dropLabel: 'Drop JPEG, PNG or WebP images',
  actionLabel: 'Remove metadata',
  zipName: 'images-without-metadata.zip',
  options: [
    { key: 'keepOrientation', label: 'Keep the rotation setting', type: 'toggle', default: true, help: 'Keeps photos upright. Only the orientation number is kept, nothing else.' },
    { key: 'keepColorProfile', label: 'Keep the colour profile', type: 'toggle', default: true, help: 'Keeps colours accurate. Profiles describe colours, though some name the device or app.' },
  ],
  async run(files, options, { progress } = {}) {
    if (!files.length) return { error: 'Add at least one image.' }
    const names = uniqueNames(files.map(f => f.name || 'image'))
    const outputs = []
    const rows = []
    let removedBytes = 0
    let removedBlocks = 0
    let changedAnyway = 0 // files that lost nothing but still changed (header flags fixed)
    let gps = 0
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      progress?.(i / files.length, `Cleaning ${file.name}`)
      const bytes = new Uint8Array(await file.arrayBuffer())
      try {
        const result = stripMetadata(bytes, options)
        const total = result.removed.reduce((n, r) => n + r.bytes, 0)
        removedBytes += total
        removedBlocks += result.removed.length
        if (!result.removed.length && !sameBytes(result.bytes, bytes)) changedAnyway++
        if (result.hasGps) gps++
        outputs.push({ name: names[i], data: result.bytes, type: MIME[result.format] })
        rows.push([
          file.name,
          FORMAT_NAMES[result.format],
          result.removed.length ? [...new Set(result.removed.map(r => r.what))].join(', ') : 'Nothing found',
          result.kept.length ? result.kept.join(', ') : '—',
          `${formatBytes(bytes.length)} → ${formatBytes(result.bytes.length)}`,
        ])
      } catch (e) {
        if (!(e instanceof ImageFormatError)) throw e
        rows.push([file.name, FORMAT_NAMES[detectFormat(bytes)] || '—', `Not changed: ${e.message}`, '—', formatBytes(bytes.length)])
      }
    }
    progress?.(1, 'Done')
    const result = {
      outputs,
      table: { columns: ['File', 'Format', 'Removed', 'Kept', 'Size'], rows },
      stats: [
        { label: 'Images cleaned', value: `${outputs.length} of ${files.length}` },
        { label: 'Metadata removed', value: formatBytes(removedBytes) },
        { label: 'GPS locations removed', value: String(gps) },
      ],
      note: removalSummary(options),
    }
    if (!outputs.length) result.error = files.length === 1 ? rows[0][2].replace(/^Not changed: /, '') : 'None of these files could be cleaned. Only JPEG, PNG and WebP images are supported.'
    else if (removedBlocks === 0 && outputs.length === files.length) {
      // "Unchanged" only when every output is byte for byte its input.
      result.note = changedAnyway
        ? `No metadata was found. Only header flags were corrected to match what is in the file; the picture is untouched. ${removalSummary(options)}`
        : `No metadata was found, so ${files.length === 1 ? 'the file is' : 'the files are'} unchanged. ${removalSummary(options)}`
    }
    return result
  },
}
