// Image format and pixel size read from the file's own header, without decoding
// the picture (DOM-free, so it runs in Node tests too).

const text = (b, start, length) => String.fromCharCode(...b.subarray(start, start + length))
const u16be = (b, o) => (b[o] << 8) | b[o + 1]
const u16le = (b, o) => b[o] | (b[o + 1] << 8)
const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const i32le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)

const JPEG_SOF = {
  0xc0: 'Baseline', 0xc1: 'Extended sequential', 0xc2: 'Progressive', 0xc3: 'Lossless',
  0xc5: 'Differential sequential', 0xc6: 'Differential progressive', 0xc7: 'Differential lossless',
  0xc9: 'Arithmetic sequential', 0xca: 'Arithmetic progressive', 0xcb: 'Arithmetic lossless',
  0xcd: 'Differential arithmetic sequential', 0xce: 'Differential arithmetic progressive', 0xcf: 'Differential arithmetic lossless',
}
const JPEG_COMPONENTS = { 1: 'Greyscale', 3: 'Colour (YCbCr)', 4: 'CMYK' }

function jpegInfo(b) {
  let pos = 2
  while (pos + 4 <= b.length) {
    if (b[pos] !== 0xff) return null
    let m = pos
    while (m + 1 < b.length && b[m + 1] === 0xff) m++
    const marker = b[m + 1]
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { pos = m + 2; continue }
    if (marker === 0xd9 || marker === 0xda) return null
    if (m + 4 > b.length) return null
    const length = u16be(b, m + 2)
    if (JPEG_SOF[marker] && m + 10 <= b.length) {
      return {
        width: u16be(b, m + 7),
        height: u16be(b, m + 5),
        details: [
          { label: 'Encoding', value: JPEG_SOF[marker] },
          { label: 'Colour', value: JPEG_COMPONENTS[b[m + 9]] || `${b[m + 9]} channels` },
          { label: 'Bit depth', value: `${b[m + 4]} bits per channel` },
        ],
      }
    }
    pos = m + 2 + length
  }
  return null
}

const PNG_COLOUR = { 0: 'Greyscale', 2: 'RGB', 3: 'Palette', 4: 'Greyscale with alpha', 6: 'RGB with alpha' }

function pngInfo(b) {
  if (b.length < 29 || text(b, 12, 4) !== 'IHDR') return null
  let animated = false
  for (let pos = 8; pos + 12 <= b.length;) {
    const type = text(b, pos + 4, 4)
    if (type === 'acTL') { animated = true; break }
    if (type === 'IDAT' || type === 'IEND') break
    pos += 12 + u32be(b, pos)
  }
  return {
    width: u32be(b, 16),
    height: u32be(b, 20),
    details: [
      { label: 'Colour', value: PNG_COLOUR[b[25]] || `Type ${b[25]}` },
      { label: 'Bit depth', value: `${b[24]} bits per channel` },
      { label: 'Interlaced', value: b[28] ? 'Yes (Adam7)' : 'No' },
      ...(animated ? [{ label: 'Animated', value: 'Yes (APNG)' }] : []),
    ],
  }
}

function gifInfo(b) {
  if (b.length < 10) return null
  return { width: u16le(b, 6), height: u16le(b, 8), details: [{ label: 'Version', value: text(b, 0, 6) }] }
}

function webpInfo(b) {
  if (b.length < 30) return null
  const kind = text(b, 12, 4)
  if (kind === 'VP8X') {
    const flags = b[20]
    return {
      width: u24le(b, 24) + 1,
      height: u24le(b, 27) + 1,
      details: [
        { label: 'Compression', value: 'Extended (VP8X)' },
        { label: 'Transparency', value: flags & 0x10 ? 'Yes' : 'No' },
        { label: 'Animated', value: flags & 0x02 ? 'Yes' : 'No' },
      ],
    }
  }
  if (kind === 'VP8L' && b[20] === 0x2f) {
    const bits = u32le(b, 21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, details: [{ label: 'Compression', value: 'Lossless (VP8L)' }] }
  }
  if (kind === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff, details: [{ label: 'Compression', value: 'Lossy (VP8)' }] }
  }
  return { width: null, height: null, details: [] }
}

function bmpInfo(b) {
  if (b.length < 30) return null
  return { width: Math.abs(i32le(b, 18)), height: Math.abs(i32le(b, 22)), details: [{ label: 'Bit depth', value: `${u16le(b, 28)} bits per pixel` }] }
}

function tiffInfo(b) {
  const le = b[0] === 0x49
  const view = new DataView(b.buffer, b.byteOffset, b.length)
  const ifd = view.getUint32(4, le)
  if (ifd + 2 > b.length) return null
  let width = null
  let height = null
  const count = view.getUint16(ifd, le)
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > b.length) break
    const tag = view.getUint16(e, le)
    const type = view.getUint16(e + 2, le)
    const value = type === 3 ? view.getUint16(e + 8, le) : view.getUint32(e + 8, le)
    if (tag === 256) width = value
    if (tag === 257) height = value
  }
  return { width, height, details: [] }
}

// HEIF and AVIF keep sizes in 'ispe' boxes; grid images also have one per tile,
// so the largest one is the picture.
function heifInfo(b) {
  let best = null
  // An ispe box is 20 bytes: size, 'ispe', version and flags, width, height.
  const limit = Math.min(b.length - 16, 1 << 20)
  for (let i = 4; i <= limit; i++) {
    if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65 && u32be(b, i - 4) === 20) {
      const width = u32be(b, i + 8)
      const height = u32be(b, i + 12)
      if (!best || width * height > best.width * best.height) best = { width, height }
    }
  }
  return { width: best?.width ?? null, height: best?.height ?? null, details: [] }
}

const HEIF_BRANDS = { heic: 'HEIC', heix: 'HEIC', hevc: 'HEIC', heim: 'HEIC', heis: 'HEIC', mif1: 'HEIF', msf1: 'HEIF', avif: 'AVIF', avis: 'AVIF' }

/**
 * { format, mime, width, height, details: [{ label, value }] } for JPEG, PNG,
 * GIF, WebP, BMP, TIFF, HEIC/HEIF and AVIF, or null for anything else.
 * width and height are null when the header does not say.
 */
export function imageInfo(bytes) {
  const b = bytes
  let format = null
  let mime = null
  let info = null
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) { format = 'JPEG'; mime = 'image/jpeg'; info = jpegInfo(b) }
  else if (b.length >= 8 && u32be(b, 0) === 0x89504e47) { format = 'PNG'; mime = 'image/png'; info = pngInfo(b) }
  else if (b.length >= 6 && /^GIF8[79]a$/.test(text(b, 0, 6))) { format = 'GIF'; mime = 'image/gif'; info = gifInfo(b) }
  else if (b.length >= 12 && text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP') { format = 'WebP'; mime = 'image/webp'; info = webpInfo(b) }
  else if (b.length >= 2 && text(b, 0, 2) === 'BM') { format = 'BMP'; mime = 'image/bmp'; info = bmpInfo(b) }
  else if (b.length >= 8 && (text(b, 0, 4) === 'II*\0' || text(b, 0, 4) === 'MM\0*')) { format = 'TIFF'; mime = 'image/tiff'; info = tiffInfo(b) }
  else if (b.length >= 12 && text(b, 4, 4) === 'ftyp' && HEIF_BRANDS[text(b, 8, 4)]) {
    format = HEIF_BRANDS[text(b, 8, 4)]
    mime = format === 'AVIF' ? 'image/avif' : 'image/heic'
    info = heifInfo(b)
  }
  if (!format) return null
  return { format, mime, width: info?.width ?? null, height: info?.height ?? null, details: info?.details || [] }
}
