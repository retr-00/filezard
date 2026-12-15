// JPEG pictures that go into a PDF (DOM-free; no pdf-lib, so the PDF editor can use it cheaply).
//
// Phone photos carry EXIF (GPS position, camera, capture time), XMP, comments and sometimes extra
// pictures or a video clip after the image (motion photos). A PDF reader needs none of it, but a
// JPEG embedded as it is keeps all of it inside the PDF, where nobody expects it. jpegForPdf()
// takes it out without re-encoding: the image data is copied byte for byte. The EXIF orientation
// goes too (PDF readers ignore it), so read it first with jpegOrientation() when the picture must
// be drawn turned. Used by Images to PDF, PDF Page Studio, Edit PDF and Sign PDF.
import { stripJpeg } from '../security/metadata.js'

/**
 * The EXIF orientation (1 to 8) of JPEG bytes, or 1 when there is none. Browsers show a photo
 * turned the way this says, but a PDF shows the pixels as stored, so a photo whose value is
 * not 1 must be redrawn upright before it goes into a PDF.
 */
export function jpegOrientation(bytes) {
  if (!(bytes?.length > 4) || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1
  let i = 2
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return 1
    const marker = bytes[i + 1]
    if (marker === 0xff) { i += 1; continue } // fill byte
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue } // markers without a length
    if (marker === 0xda || marker === 0xd9) return 1 // image data starts: no EXIF before it
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    if (length < 2) return 1
    const end = Math.min(bytes.length, i + 2 + length)
    const isExif = marker === 0xe1 && end - i >= 18 && [0x45, 0x78, 0x69, 0x66, 0, 0].every((b, k) => bytes[i + 4 + k] === b)
    if (isExif) {
      const tiff = i + 10
      const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49
      if (!little && !(bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d)) return 1
      const u16 = p => (little ? bytes[p] | (bytes[p + 1] << 8) : (bytes[p] << 8) | bytes[p + 1])
      const u32 = p => (little ? u16(p) + u16(p + 2) * 65536 : u16(p) * 65536 + u16(p + 2))
      const ifd = tiff + u32(tiff + 4)
      if (ifd + 2 > end) return 1
      const entries = u16(ifd)
      for (let e = 0; e < entries; e++) {
        const at = ifd + 2 + e * 12
        if (at + 12 > end) break
        if (u16(at) === 0x0112) {
          const value = u16(at + 8)
          return value >= 1 && value <= 8 ? value : 1
        }
      }
      return 1
    }
    i += 2 + length
  }
  return 1
}

const isJpeg = bytes => bytes?.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
const startsWith = (bytes, at, text) => [...text].every((c, k) => bytes[at + k] === c.charCodeAt(0))

/**
 * Segments a decoder needs, for the fallback below: frame headers (SOF0-15 but DHT, JPG and DAC
 * at C4, C8 and CC), DHT, DAC, DQT, DNL, DRI, DHP, EXP, the colour profile (APP2 ICC_PROFILE)
 * and the Adobe colour transform (APP14). Everything else (APP0 to APP15 otherwise, comments,
 * JPG extensions) is left out.
 */
function neededSegment(marker, bytes, payloadAt, keepColorProfile) {
  if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) return true
  if (marker >= 0xdb && marker <= 0xdf) return true
  if (marker === 0xe2) return keepColorProfile && startsWith(bytes, payloadAt, 'ICC_PROFILE\0')
  if (marker === 0xee) return startsWith(bytes, payloadAt, 'Adobe')
  return false
}

/**
 * Keeps only the segments decoders need, and the image data, from JPEG bytes: bytes between
 * segments are skipped, everything after the end marker is dropped, and a file cut short gets
 * an end marker. Returns null when there is no frame header (no size, so no picture).
 */
function keepImageData(bytes, keepColorProfile) {
  const parts = [new Uint8Array([0xff, 0xd8])]
  let sawFrame = false
  let i = 2
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue } // stray bytes: look for the next marker
    let m = i
    while (m + 1 < bytes.length && bytes[m + 1] === 0xff) m++
    if (m + 1 >= bytes.length) break
    const marker = bytes[m + 1]
    if (marker === 0x00 || marker === 0xd8) { i = m + 2; continue } // not a marker here
    if (marker === 0xd9) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i = m + 2; continue } // restart markers outside image data
    if (m + 4 > bytes.length) break
    const end = Math.min(bytes.length, m + 2 + ((bytes[m + 2] << 8) | bytes[m + 3]))
    if (end < m + 4) { i = m + 2; continue }
    if (marker === 0xda) {
      // Image data runs to the next marker that is not a stuffed 00 or a restart marker.
      let k = end
      while (k < bytes.length) {
        if (bytes[k] === 0xff && k + 1 < bytes.length && bytes[k + 1] !== 0x00 && !(bytes[k + 1] >= 0xd0 && bytes[k + 1] <= 0xd7)) break
        k++
      }
      parts.push(bytes.subarray(m, k))
      i = k
      continue
    }
    if (neededSegment(marker, bytes, m + 4, keepColorProfile)) {
      parts.push(bytes.subarray(m, end))
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) sawFrame = true
    }
    i = end
  }
  if (!sawFrame) return null
  parts.push(new Uint8Array([0xff, 0xd9]))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/**
 * JPEG bytes ready to embed in a PDF: the same picture, not re-encoded, without EXIF (GPS,
 * camera, time, orientation), XMP, IPTC, comments, thumbnails or data after the image. The
 * colour profile and the Adobe colour marker stay, as decoders need them. Bytes that are not a
 * JPEG are returned as they are (the PDF library then reports them as unreadable).
 *
 * The EXIF Remover's cleaner (stripJpeg) does the removing; then only the segments a decoder
 * needs are kept, which also covers vendor blocks it keeps and damaged files it refuses. A file
 * with no image data in it comes back as an empty JPEG, never as it was.
 * `keepColorProfile: false` also leaves out the colour profile (for decoding the stored pixels
 * as they are, as PDF readers do).
 */
export function jpegForPdf(bytes, { keepColorProfile = true } = {}) {
  if (!isJpeg(bytes)) return bytes
  let cleaned = bytes
  try {
    cleaned = stripJpeg(bytes, { keepOrientation: false, keepColorProfile }).bytes
  } catch { /* damaged (a missing marker, cut short): the pass below keeps what can be decoded */ }
  return keepImageData(cleaned, keepColorProfile) || new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
}

/**
 * The frame header of JPEG bytes: { width, height, components, bits }, or null when there is
 * none before the image data.
 */
export function jpegFrame(bytes) {
  if (!isJpeg(bytes)) return null
  let i = 2
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1]
    if (marker === 0xff) { i += 1; continue }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue }
    if (marker === 0xda || marker === 0xd9) return null
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    if (length < 2) return null
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 10 > bytes.length) return null
      return {
        bits: bytes[i + 4],
        height: (bytes[i + 5] << 8) | bytes[i + 6],
        width: (bytes[i + 7] << 8) | bytes[i + 8],
        components: bytes[i + 9],
      }
    }
    i += 2 + length
  }
  return null
}
