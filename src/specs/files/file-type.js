// File type detection from content ("magic bytes"), plus the File Type Checker spec.
// Most formats start with a fixed signature; a few are recognised by what a
// container holds (DOCX and EPUB are ZIP files, HEIC and MP4 are ISO media boxes).
// Plain-text formats (CSV, JSON, code) have no signature, so those are best guesses.
import { extensionOf, splitName, plural, readSlice } from './files-util.js'

export const HEAD_BYTES = 64 * 1024
export const TAIL_BYTES = 64 * 1024

// ── Byte helpers ─────────────────────────────────────────────────────────
const hexCache = new Map()
function hexBytes(spec) {
  if (!hexCache.has(spec)) hexCache.set(spec, spec.split(' ').map(h => parseInt(h, 16)))
  return hexCache.get(spec)
}

/** bytes at `offset` equal the hex string ("89 50 4E 47"). */
export function hasHex(h, offset, spec) {
  const pattern = hexBytes(spec)
  if (offset < 0 || offset + pattern.length > h.length) return false
  for (let i = 0; i < pattern.length; i++) if (h[offset + i] !== pattern[i]) return false
  return true
}

/** bytes at `offset` equal the ASCII text. */
export function hasText(h, offset, text) {
  if (offset < 0 || offset + text.length > h.length) return false
  for (let i = 0; i < text.length; i++) if (h[offset + i] !== text.charCodeAt(i)) return false
  return true
}

/** First index of an ASCII (or byte array) needle in h[from, to), or -1. */
export function indexOfBytes(h, needle, from = 0, to = h.length) {
  const n = typeof needle === 'string' ? Array.from(needle, c => c.charCodeAt(0)) : needle
  const end = Math.min(to, h.length) - n.length
  outer: for (let i = Math.max(0, from); i <= end; i++) {
    for (let j = 0; j < n.length; j++) if (h[i + j] !== n[j]) continue outer
    return i
  }
  return -1
}

const utf16 = text => Array.from(text).flatMap(c => [c.charCodeAt(0), 0])

export const u16le = (h, o) => (o + 2 <= h.length ? h[o] | (h[o + 1] << 8) : -1)
export const u16be = (h, o) => (o + 2 <= h.length ? (h[o] << 8) | h[o + 1] : -1)
export const u32le = (h, o) => (o + 4 <= h.length ? (h[o] | (h[o + 1] << 8) | (h[o + 2] << 16)) + h[o + 3] * 0x1000000 : -1)
export const u32be = (h, o) => (o + 4 <= h.length ? h[o] * 0x1000000 + ((h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) : -1)

function ascii(h, offset, length) {
  let out = ''
  for (let i = offset; i < Math.min(h.length, offset + length); i++) out += String.fromCharCode(h[i])
  return out
}

// ── Containers ──────────────────────────────────────────────────────────
/** Names of ZIP entries visible in the head (local headers) and tail (central directory). */
export function zipNames(head, tail = null) {
  const names = new Set()
  let o = 0
  for (let guard = 0; guard < 2000 && hasHex(head, o, '50 4B 03 04'); guard++) {
    const flags = u16le(head, o + 6)
    const size = u32le(head, o + 18)
    const nameLength = u16le(head, o + 26)
    const extraLength = u16le(head, o + 28)
    if (nameLength < 0 || extraLength < 0 || o + 30 + nameLength > head.length) break
    names.add(ascii(head, o + 30, nameLength))
    if ((flags & 8) && size === 0) break // size only known after the data: cannot skip ahead
    o += 30 + nameLength + extraLength + size
  }
  for (const part of tail ? [head, tail] : [head]) {
    let i = 0
    while ((i = indexOfBytes(part, [0x50, 0x4b, 0x01, 0x02], i)) !== -1) {
      const nameLength = u16le(part, i + 28)
      if (nameLength > 0 && i + 46 + nameLength <= part.length) names.add(ascii(part, i + 46, nameLength))
      i += 46
    }
  }
  return [...names]
}

/** The "mimetype" entry that EPUB and OpenDocument files store first, uncompressed. */
export function zipMimetype(h) {
  if (!hasHex(h, 0, '50 4B 03 04') || u16le(h, 8) !== 0) return ''
  const nameLength = u16le(h, 26)
  if (ascii(h, 30, nameLength) !== 'mimetype') return ''
  const start = 30 + nameLength + u16le(h, 28)
  return ascii(h, start, Math.min(u32le(h, 18), 100)).trim()
}

/** ISO media (MP4, MOV, HEIC, AVIF…): { major, brands } from the ftyp box, or null. */
export function ftypBrands(h) {
  if (!hasText(h, 4, 'ftyp')) return null
  const size = u32be(h, 0)
  if (size < 12 || size > 4096) return null
  const major = ascii(h, 8, 4)
  const brands = [major]
  for (let o = 16; o + 4 <= Math.min(size, h.length); o += 4) brands.push(ascii(h, o, 4))
  return { major, brands }
}

function ftyp(h, ctx) {
  if (ctx.ftyp === undefined) ctx.ftyp = ftypBrands(h)
  return ctx.ftyp
}

function names(h, ctx) {
  if (!ctx.zipNames) ctx.zipNames = zipNames(h, ctx.tail)
  return ctx.zipNames
}

const hasName = (h, ctx, test) => names(h, ctx).some(test)

// OLE2 compound files (old Office formats) store stream names in UTF-16.
function oleHas(h, ctx, name) {
  const needle = utf16(name)
  return indexOfBytes(h, needle) !== -1 || (ctx.tail ? indexOfBytes(ctx.tail, needle) !== -1 : false)
}

function riff(h, form) {
  return hasText(h, 0, 'RIFF') && hasText(h, 8, form)
}

function oggCodec(h, text, offsetShift = 0) {
  if (!hasText(h, 0, 'OggS') || h.length < 28) return false
  const start = 27 + h[26]
  return hasText(h, start + offsetShift, text)
}

// MPEG audio frame header: 11 sync bits, then version, layer, bitrate and sample-rate fields.
// Layer I is left out: it is almost never used, and its header (FF FE…) is also the
// byte-order mark of UTF-16 text.
function mpegAudioLayer(h, o = 0) {
  if (h.length < o + 3 || h[o] !== 0xff || (h[o + 1] & 0xe0) !== 0xe0) return 0
  const version = (h[o + 1] >> 3) & 3
  const layer = (h[o + 1] >> 1) & 3
  const bitrate = h[o + 2] >> 4
  const rate = (h[o + 2] >> 2) & 3
  if (version === 1 || layer === 0 || layer === 3 || bitrate === 15 || rate === 3) return 0
  return 4 - layer // 2 or 3
}

// After an ID3v2 tag: what kind of audio follows?
function afterId3(h) {
  if (!hasText(h, 0, 'ID3') || h.length < 10) return null
  const size = ((h[6] & 0x7f) << 21) | ((h[7] & 0x7f) << 14) | ((h[8] & 0x7f) << 7) | (h[9] & 0x7f)
  const o = 10 + size + (h[5] & 0x10 ? 10 : 0)
  if (o + 4 > h.length) return null
  if (hasText(h, o, 'fLaC')) return 'flac'
  if (h[o] === 0xff && (h[o + 1] & 0xf6) === 0xf0) return 'aac'
  return null
}

function isTrueType(h) {
  if (!(hasHex(h, 0, '00 01 00 00') || hasText(h, 0, 'true'))) return false
  const tables = u16be(h, 4)
  if (tables < 1 || tables > 64) return false
  return u16be(h, 6) === 16 * 2 ** Math.floor(Math.log2(tables))
}

// ── The table ───────────────────────────────────────────────────────────
// Order matters: specific formats come before the containers they are built on.
// `also` lists extensions that are not the format's own but are fine for it
// (camera RAW files are TIFF inside; a .zip may legitimately hold a DOCX).
const F = (id, name, mime, exts, category, test, extra = {}) => ({ id, name, mime, exts: exts.split(' '), category, test, ...extra })

const ZIP_TEST = h => hasHex(h, 0, '50 4B 03 04') || hasHex(h, 0, '50 4B 05 06') || hasHex(h, 0, '50 4B 07 08')
const OLE_TEST = h => hasHex(h, 0, 'D0 CF 11 E0 A1 B1 1A E1')
const TIFF_TEST = h => hasHex(h, 0, '49 49 2A 00') || hasHex(h, 0, '4D 4D 00 2A')
const RAW_EXTS = 'dng nef nrw arw srf sr2 pef srw 3fr erf kdc dcr mos iiq rwl raw mef mrw'
const brandIs = (h, ctx, list) => { const f = ftyp(h, ctx); return !!f && list.includes(f.major) }
const brandHas = (h, ctx, list) => { const f = ftyp(h, ctx); return !!f && f.brands.some(b => list.includes(b)) }

export const SIGNATURES = [
  // Images
  F('apng', 'Animated PNG (APNG)', 'image/apng', 'png apng', 'image', h => {
    if (!hasHex(h, 0, '89 50 4E 47 0D 0A 1A 0A')) return false
    const actl = indexOfBytes(h, 'acTL')
    const idat = indexOfBytes(h, 'IDAT')
    return actl !== -1 && (idat === -1 || actl < idat)
  }),
  F('png', 'PNG image', 'image/png', 'png', 'image', h => hasHex(h, 0, '89 50 4E 47 0D 0A 1A 0A')),
  F('jpeg', 'JPEG image', 'image/jpeg', 'jpg jpeg jpe jfif jif', 'image', h => hasHex(h, 0, 'FF D8 FF')),
  F('gif', 'GIF image', 'image/gif', 'gif', 'image', h => hasText(h, 0, 'GIF87a') || hasText(h, 0, 'GIF89a')),
  F('webp', 'WebP image', 'image/webp', 'webp', 'image', h => riff(h, 'WEBP')),
  F('bmp', 'BMP image', 'image/bmp', 'bmp dib', 'image', h => hasText(h, 0, 'BM') && [12, 16, 40, 52, 56, 64, 108, 124].includes(u32le(h, 14))),
  F('ico', 'Windows icon (ICO)', 'image/x-icon', 'ico', 'image', h => hasHex(h, 0, '00 00 01 00') && u16le(h, 4) >= 1 && h[9] === 0),
  F('cur', 'Windows cursor (CUR)', 'image/x-icon', 'cur', 'image', h => hasHex(h, 0, '00 00 02 00') && u16le(h, 4) >= 1 && h[9] === 0),
  F('cr2', 'Canon RAW photo (CR2)', 'image/x-canon-cr2', 'cr2', 'image', h => hasHex(h, 0, '49 49 2A 00') && hasText(h, 8, 'CR')),
  F('orf', 'Olympus RAW photo (ORF)', 'image/x-olympus-orf', 'orf', 'image', h => hasText(h, 0, 'IIRO') || hasText(h, 0, 'IIRS') || hasText(h, 0, 'MMOR')),
  F('rw2', 'Panasonic RAW photo (RW2)', 'image/x-panasonic-rw2', 'rw2 raw rwl', 'image', h => hasHex(h, 0, '49 49 55 00')),
  F('raf', 'Fujifilm RAW photo (RAF)', 'image/x-fuji-raf', 'raf', 'image', h => hasText(h, 0, 'FUJIFILMCCD-RAW')),
  F('tiff', 'TIFF image', 'image/tiff', 'tif tiff', 'image', TIFF_TEST, { also: RAW_EXTS.split(' '), family: 'TIFF' }),
  F('bigtiff', 'BigTIFF image', 'image/tiff', 'tif tiff btf', 'image', h => hasHex(h, 0, '49 49 2B 00') || hasHex(h, 0, '4D 4D 00 2B')),
  F('psb', 'Photoshop large document (PSB)', 'image/vnd.adobe.photoshop', 'psb', 'image', h => hasText(h, 0, '8BPS') && u16be(h, 4) === 2),
  F('psd', 'Photoshop document (PSD)', 'image/vnd.adobe.photoshop', 'psd', 'image', h => hasText(h, 0, '8BPS')),
  F('jxl', 'JPEG XL image', 'image/jxl', 'jxl', 'image', h => hasHex(h, 0, 'FF 0A') || hasHex(h, 0, '00 00 00 0C 4A 58 4C 20 0D 0A 87 0A')),
  F('jp2', 'JPEG 2000 image', 'image/jp2', 'jp2 jpx jpf jpm j2k', 'image', h => hasHex(h, 0, '00 00 00 0C 6A 50 20 20 0D 0A 87 0A')),
  F('j2k', 'JPEG 2000 codestream', 'image/x-jp2-codestream', 'j2k j2c jpc', 'image', h => hasHex(h, 0, 'FF 4F FF 51')),
  F('icns', 'Apple icon (ICNS)', 'image/icns', 'icns', 'image', h => hasText(h, 0, 'icns') && u32be(h, 4) > 8),
  F('exr', 'OpenEXR image', 'image/x-exr', 'exr', 'image', h => hasHex(h, 0, '76 2F 31 01')),
  F('hdr', 'Radiance HDR image', 'image/vnd.radiance', 'hdr pic', 'image', h => hasText(h, 0, '#?RADIANCE') || hasText(h, 0, '#?RGBE')),
  F('qoi', 'QOI image', 'image/qoi', 'qoi', 'image', h => hasText(h, 0, 'qoif')),
  F('dds', 'DirectDraw texture (DDS)', 'image/vnd-ms.dds', 'dds', 'image', h => hasText(h, 0, 'DDS ') && u32le(h, 4) === 124),
  F('xcf', 'GIMP image (XCF)', 'image/x-xcf', 'xcf', 'image', h => hasText(h, 0, 'gimp xcf ')),
  F('djvu', 'DjVu document', 'image/vnd.djvu', 'djvu djv', 'document', h => hasText(h, 0, 'AT&TFORM') && (hasText(h, 12, 'DJVU') || hasText(h, 12, 'DJVM'))),
  F('fits', 'FITS astronomy image', 'image/fits', 'fits fit fts', 'image', h => hasText(h, 0, 'SIMPLE  =')),
  F('dicom', 'DICOM medical image', 'application/dicom', 'dcm dicom', 'image', h => hasText(h, 128, 'DICM')),

  // ISO media boxes (ftyp): images first, then audio and video
  F('avif', 'AVIF image', 'image/avif', 'avif', 'image', (h, c) => brandIs(h, c, ['avif', 'avis']) || (brandIs(h, c, ['mif1', 'msf1']) && brandHas(h, c, ['avif', 'avis']))),
  F('heic', 'HEIC image', 'image/heic', 'heic heif hif', 'image', (h, c) => brandIs(h, c, ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis']) || (brandIs(h, c, ['mif1', 'msf1']) && brandHas(h, c, ['heic', 'heix']))),
  F('heif', 'HEIF image', 'image/heif', 'heif heic hif', 'image', (h, c) => brandIs(h, c, ['mif1', 'msf1'])),
  F('cr3', 'Canon RAW photo (CR3)', 'image/x-canon-cr3', 'cr3', 'image', (h, c) => brandIs(h, c, ['crx '])),
  F('mov', 'QuickTime video (MOV)', 'video/quicktime', 'mov qt', 'video', (h, c) => brandIs(h, c, ['qt  '])),
  F('m4a', 'MPEG-4 audio (M4A)', 'audio/mp4', 'm4a m4b m4p m4r mp4', 'audio', (h, c) => brandIs(h, c, ['M4A ', 'M4B ', 'M4P '])),
  F('m4v', 'MPEG-4 video (M4V)', 'video/x-m4v', 'm4v mp4', 'video', (h, c) => brandIs(h, c, ['M4V ', 'M4VH', 'M4VP'])),
  F('3g2', '3GPP2 video (3G2)', 'video/3gpp2', '3g2 3gp2 3gp', 'video', (h, c) => !!ftyp(h, c) && ftyp(h, c).major.startsWith('3g2')),
  F('3gp', '3GPP video (3GP)', 'video/3gpp', '3gp 3gpp', 'video', (h, c) => !!ftyp(h, c) && /^3g[pegs]/.test(ftyp(h, c).major)),
  F('mp4', 'MP4 video', 'video/mp4', 'mp4 m4v m4a m4b mov f4v f4a 3gp 3g2 dash cmfv cmfa', 'video', (h, c) => !!ftyp(h, c)),
  F('qt-old', 'QuickTime video (MOV)', 'video/quicktime', 'mov qt mp4', 'video', h => u32be(h, 0) >= 8 && ['moov', 'mdat', 'wide', 'pnot'].some(t => hasText(h, 4, t))),

  // Audio
  F('flac-id3', 'FLAC audio (with ID3 tag)', 'audio/flac', 'flac', 'audio', h => afterId3(h) === 'flac'),
  F('aac-id3', 'AAC audio (with ID3 tag)', 'audio/aac', 'aac', 'audio', h => afterId3(h) === 'aac'),
  F('mp3', 'MP3 audio', 'audio/mpeg', 'mp3', 'audio', h => (hasText(h, 0, 'ID3') && h[3] >= 2 && h[3] <= 4) || mpegAudioLayer(h) === 3),
  F('mpeg-audio', 'MPEG audio (MP2)', 'audio/mpeg', 'mp2 mpa m2a', 'audio', h => mpegAudioLayer(h) === 2),
  F('aac', 'AAC audio (ADTS)', 'audio/aac', 'aac adts', 'audio', h => h[0] === 0xff && (h[1] & 0xf6) === 0xf0),
  F('flac', 'FLAC audio', 'audio/flac', 'flac', 'audio', h => hasText(h, 0, 'fLaC')),
  F('wav', 'WAV audio', 'audio/wav', 'wav wave', 'audio', h => riff(h, 'WAVE')),
  F('avi', 'AVI video', 'video/x-msvideo', 'avi divx', 'video', h => riff(h, 'AVI ')),
  F('ani', 'Animated cursor (ANI)', 'application/x-navi-animation', 'ani', 'image', h => riff(h, 'ACON')),
  F('aiff', 'AIFF audio', 'audio/aiff', 'aif aiff aifc', 'audio', h => hasText(h, 0, 'FORM') && (hasText(h, 8, 'AIFF') || hasText(h, 8, 'AIFC'))),
  F('opus', 'Opus audio (Ogg)', 'audio/ogg', 'opus ogg oga', 'audio', h => oggCodec(h, 'OpusHead')),
  F('vorbis', 'Ogg Vorbis audio', 'audio/ogg', 'ogg oga', 'audio', h => oggCodec(h, 'vorbis', 1)),
  F('theora', 'Ogg Theora video', 'video/ogg', 'ogv ogg', 'video', h => oggCodec(h, 'theora', 1)),
  F('speex', 'Speex audio (Ogg)', 'audio/ogg', 'spx ogg', 'audio', h => oggCodec(h, 'Speex   ')),
  F('ogg-flac', 'FLAC audio (Ogg)', 'audio/ogg', 'oga ogg flac', 'audio', h => oggCodec(h, 'FLAC', 1)),
  F('ogg', 'Ogg media', 'application/ogg', 'ogg oga ogv ogx opus spx', 'audio', h => hasText(h, 0, 'OggS')),
  F('midi', 'MIDI music', 'audio/midi', 'mid midi kar', 'audio', h => hasText(h, 0, 'MThd')),
  F('amr', 'AMR voice recording', 'audio/amr', 'amr awb', 'audio', h => hasText(h, 0, '#!AMR')),
  F('ape', "Monkey's Audio (APE)", 'audio/ape', 'ape', 'audio', h => hasText(h, 0, 'MAC ') && u16le(h, 4) >= 3800 && u16le(h, 4) <= 4200),
  F('caf', 'Core Audio file (CAF)', 'audio/x-caf', 'caf', 'audio', h => hasText(h, 0, 'caff') && u16be(h, 4) === 1),
  F('au', 'Sun audio (AU)', 'audio/basic', 'au snd', 'audio', h => hasText(h, 0, '.snd')),

  // Video
  F('asf', 'Windows Media file (WMV, WMA, ASF)', 'video/x-ms-asf', 'asf wmv wma', 'video', h => hasHex(h, 0, '30 26 B2 75 8E 66 CF 11 A6 D9 00 AA 00 62 CE 6C')),
  F('webm', 'WebM video', 'video/webm', 'webm', 'video', h => hasHex(h, 0, '1A 45 DF A3') && indexOfBytes(h, 'webm', 4, 64) !== -1),
  F('mkv', 'Matroska video (MKV)', 'video/x-matroska', 'mkv mka mks mk3d webm', 'video', h => hasHex(h, 0, '1A 45 DF A3')),
  F('flv', 'Flash video (FLV)', 'video/x-flv', 'flv', 'video', h => hasText(h, 0, 'FLV') && h[3] === 1),
  F('mpeg-ps', 'MPEG video', 'video/mpeg', 'mpg mpeg vob m2p mod tod', 'video', h => hasHex(h, 0, '00 00 01 BA')),
  F('mpeg-video', 'MPEG video stream', 'video/mpeg', 'mpg mpeg m1v m2v mpv', 'video', h => hasHex(h, 0, '00 00 01 B3')),
  F('mpeg-ts', 'MPEG transport stream', 'video/mp2t', 'ts mts m2ts tsv tsa', 'video', h => h.length > 376 && h[0] === 0x47 && h[188] === 0x47 && h[376] === 0x47),
  F('m2ts', 'MPEG-2 transport stream (M2TS)', 'video/mp2t', 'm2ts mts ts', 'video', h => h.length > 388 && h[4] === 0x47 && h[196] === 0x47 && h[388] === 0x47),
  F('rm', 'RealMedia file', 'application/vnd.rn-realmedia', 'rm rmvb ra', 'video', h => hasText(h, 0, '.RMF')),
  F('swf', 'Flash movie (SWF)', 'application/x-shockwave-flash', 'swf', 'video', h => (hasText(h, 0, 'FWS') || hasText(h, 0, 'CWS') || hasText(h, 0, 'ZWS')) && h[3] > 0 && h[3] < 60),

  // Documents
  F('pdf', 'PDF document', 'application/pdf', 'pdf ai', 'document', h => indexOfBytes(h, '%PDF-', 0, 1024) !== -1),
  F('ooxml-encrypted', 'Password-protected Office document', 'application/x-ole-storage', 'docx docm xlsx xlsm xlsb pptx pptm doc xls ppt', 'document', (h, c) => OLE_TEST(h) && oleHas(h, c, 'EncryptedPackage')),
  F('doc', 'Word 97-2003 document (DOC)', 'application/msword', 'doc dot', 'document', (h, c) => OLE_TEST(h) && oleHas(h, c, 'WordDocument')),
  F('xls', 'Excel 97-2003 workbook (XLS)', 'application/vnd.ms-excel', 'xls xlt xla', 'document', (h, c) => OLE_TEST(h) && oleHas(h, c, 'Workbook')),
  F('ppt', 'PowerPoint 97-2003 presentation (PPT)', 'application/vnd.ms-powerpoint', 'ppt pps pot', 'document', (h, c) => OLE_TEST(h) && oleHas(h, c, 'PowerPoint Document')),
  F('msg', 'Outlook email (MSG)', 'application/vnd.ms-outlook', 'msg', 'document', (h, c) => OLE_TEST(h) && oleHas(h, c, '__substg1.0_')),
  F('vsd', 'Visio 2003-2010 drawing (VSD)', 'application/vnd.visio', 'vsd vss vst', 'document', (h, c) => OLE_TEST(h) && oleHas(h, c, 'VisioDocument')),
  F('ole', 'Microsoft compound file (old Office format)', 'application/x-ole-storage', 'doc dot xls xlt ppt pps pot msg msi msp vsd pub mpp wps db', 'document', OLE_TEST, {
    family: 'OLE',
    also: 'docx docm xlsx xlsm xlsb pptx pptm'.split(' '), // password-protected Office files are OLE files
  }),
  F('rtf', 'Rich Text document (RTF)', 'application/rtf', 'rtf', 'document', h => hasText(h, 0, '{\\rtf')),
  F('postscript', 'PostScript document', 'application/postscript', 'ps eps epsf epsi ai', 'document', h => hasText(h, 0, '%!PS')),
  F('eps', 'Encapsulated PostScript (EPS)', 'application/postscript', 'eps epsf', 'document', h => hasHex(h, 0, 'C5 D0 D3 C6')),
  F('mobi', 'Kindle e-book (MOBI, AZW)', 'application/x-mobipocket-ebook', 'mobi azw azw3 prc', 'document', h => hasText(h, 60, 'BOOKMOBI')),
  F('chm', 'Compiled HTML help (CHM)', 'application/vnd.ms-htmlhelp', 'chm', 'document', h => hasText(h, 0, 'ITSF') && u32le(h, 4) === 3),
  F('pst', 'Outlook data file (PST, OST)', 'application/vnd.ms-outlook-pst', 'pst ost', 'document', h => hasText(h, 0, '!BDN')),

  // ZIP-based formats, then plain ZIP
  F('epub', 'EPUB e-book', 'application/epub+zip', 'epub', 'document', h => zipMimetype(h) === 'application/epub+zip'),
  F('odt', 'OpenDocument text (ODT)', 'application/vnd.oasis.opendocument.text', 'odt ott fodt', 'document', h => zipMimetype(h).startsWith('application/vnd.oasis.opendocument.text')),
  F('ods', 'OpenDocument spreadsheet (ODS)', 'application/vnd.oasis.opendocument.spreadsheet', 'ods ots', 'document', h => zipMimetype(h).startsWith('application/vnd.oasis.opendocument.spreadsheet')),
  F('odp', 'OpenDocument presentation (ODP)', 'application/vnd.oasis.opendocument.presentation', 'odp otp', 'document', h => zipMimetype(h).startsWith('application/vnd.oasis.opendocument.presentation')),
  F('odg', 'OpenDocument drawing (ODG)', 'application/vnd.oasis.opendocument.graphics', 'odg otg', 'document', h => zipMimetype(h).startsWith('application/vnd.oasis.opendocument.graphics')),
  F('docx', 'Word document (DOCX)', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx docm dotx dotm', 'document', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n.startsWith('word/'))),
  F('xlsx', 'Excel workbook (XLSX)', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx xlsm xltx xltm xlsb xlam', 'document', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n.startsWith('xl/'))),
  F('pptx', 'PowerPoint presentation (PPTX)', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx pptm ppsx ppsm potx potm', 'document', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n.startsWith('ppt/'))),
  F('vsdx', 'Visio drawing (VSDX)', 'application/vnd.ms-visio.drawing', 'vsdx vsdm vssx vstx', 'document', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n.startsWith('visio/'))),
  F('apk', 'Android app (APK)', 'application/vnd.android.package-archive', 'apk aab apks xapk aar', 'program', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n === 'AndroidManifest.xml' || n.endsWith('/AndroidManifest.xml'))),
  F('jar', 'Java archive (JAR)', 'application/java-archive', 'jar war ear', 'program', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n === 'META-INF/MANIFEST.MF')),
  F('ipa', 'iOS app (IPA)', 'application/x-ios-app', 'ipa', 'program', (h, c) => ZIP_TEST(h) && hasName(h, c, n => /^Payload\/[^/]+\.app\//.test(n))),
  F('whl', 'Python wheel (WHL)', 'application/zip', 'whl', 'program', (h, c) => ZIP_TEST(h) && hasName(h, c, n => /\.dist-info\/(WHEEL|METADATA)$/.test(n))),
  F('nupkg', 'NuGet package', 'application/zip', 'nupkg snupkg', 'program', (h, c) => ZIP_TEST(h) && hasName(h, c, n => !n.includes('/') && n.endsWith('.nuspec'))),
  F('vsix', 'Visual Studio extension (VSIX)', 'application/vsix', 'vsix', 'program', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n === 'extension.vsixmanifest')),
  F('kmz', 'Google Earth file (KMZ)', 'application/vnd.google-earth.kmz', 'kmz', 'document', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n === 'doc.kml')),
  F('3mf', '3D print model (3MF)', 'model/3mf', '3mf', 'other', (h, c) => ZIP_TEST(h) && hasName(h, c, n => n === '3D/3dmodel.model')),
  F('zip', 'ZIP archive', 'application/zip', 'zip zipx', 'archive', ZIP_TEST, {
    family: 'ZIP',
    also: 'docx docm dotx dotm xlsx xlsm xltx xltm xlsb pptx pptm ppsx potx vsdx odt ott ods ots odp otp odg epub jar war ear aar apk aab apks xapk ipa xpi cbz kmz whl nupkg vsix 3mf usdz sketch xd ora idml appx appxbundle msix msixbundle xps oxps mcpack mcworld sb3 crx'.split(' '),
  }),

  // Other archives and disk images
  F('rar', 'RAR archive', 'application/vnd.rar', 'rar cbr', 'archive', h => hasHex(h, 0, '52 61 72 21 1A 07 00') || hasHex(h, 0, '52 61 72 21 1A 07 01 00')),
  F('7z', '7-Zip archive', 'application/x-7z-compressed', '7z cb7', 'archive', h => hasHex(h, 0, '37 7A BC AF 27 1C')),
  F('gzip', 'GZIP compressed file', 'application/gzip', 'gz tgz gzip svgz', 'archive', h => hasHex(h, 0, '1F 8B 08')),
  F('compress', 'Unix compressed file (.Z)', 'application/x-compress', 'z taz tz', 'archive', h => hasHex(h, 0, '1F 9D')),
  F('bzip2', 'BZIP2 compressed file', 'application/x-bzip2', 'bz2 tbz2 tbz bz', 'archive', h => hasText(h, 0, 'BZh') && h[3] >= 0x31 && h[3] <= 0x39),
  F('xz', 'XZ compressed file', 'application/x-xz', 'xz txz', 'archive', h => hasHex(h, 0, 'FD 37 7A 58 5A 00')),
  F('zstd', 'Zstandard compressed file', 'application/zstd', 'zst tzst', 'archive', h => hasHex(h, 0, '28 B5 2F FD')),
  F('lz4', 'LZ4 compressed file', 'application/x-lz4', 'lz4', 'archive', h => hasHex(h, 0, '04 22 4D 18')),
  F('lzip', 'Lzip compressed file', 'application/x-lzip', 'lz', 'archive', h => hasText(h, 0, 'LZIP')),
  F('tar', 'TAR archive', 'application/x-tar', 'tar', 'archive', h => hasText(h, 257, 'ustar')),
  F('cab', 'Windows cabinet (CAB)', 'application/vnd.ms-cab-compressed', 'cab', 'archive', h => hasText(h, 0, 'MSCF')),
  F('iso', 'Disc image (ISO)', 'application/x-iso9660-image', 'iso img', 'archive', h => [32769, 34817, 36865].some(o => hasText(h, o, 'CD001')) || hasText(h, 32769, 'BEA01')),
  F('dmg', 'macOS disk image (DMG)', 'application/x-apple-diskimage', 'dmg', 'archive', (h, c) => !!c.tail && c.size >= 512 && hasText(c.tail, c.tail.length - 512, 'koly')),
  F('deb', 'Debian package (DEB)', 'application/vnd.debian.binary-package', 'deb udeb', 'archive', h => hasText(h, 0, '!<arch>\ndebian')),
  F('ar', 'Unix archive (AR)', 'application/x-archive', 'a ar lib', 'archive', h => hasText(h, 0, '!<arch>\n')),
  F('rpm', 'RPM package', 'application/x-rpm', 'rpm', 'archive', h => hasHex(h, 0, 'ED AB EE DB')),
  F('xar', 'macOS installer package (PKG)', 'application/x-xar', 'pkg xar xip', 'archive', h => hasText(h, 0, 'xar!')),
  F('crx', 'Chrome extension (CRX)', 'application/x-chrome-extension', 'crx', 'program', h => hasText(h, 0, 'Cr24')),
  F('wim', 'Windows image (WIM)', 'application/x-ms-wim', 'wim swm esd', 'archive', h => hasText(h, 0, 'MSWIM\u0000\u0000\u0000')),
  F('vhdx', 'Virtual hard disk (VHDX)', 'application/x-vhdx', 'vhdx avhdx', 'archive', h => hasText(h, 0, 'vhdxfile')),
  F('vhd', 'Virtual hard disk (VHD)', 'application/x-vhd', 'vhd', 'archive', (h, c) => hasText(h, 0, 'conectix') || (!!c.tail && c.size >= 512 && hasText(c.tail, c.tail.length - 512, 'conectix'))),
  F('vmdk', 'VMware disk (VMDK)', 'application/x-vmdk', 'vmdk', 'archive', h => hasText(h, 0, 'KDMV')),
  F('qcow', 'QEMU disk image (QCOW)', 'application/x-qemu-disk', 'qcow qcow2 img', 'archive', h => hasHex(h, 0, '51 46 49 FB')),

  // Programs and code
  F('dll', 'Windows library (DLL)', 'application/vnd.microsoft.portable-executable', 'dll ocx sys drv cpl ax mui exe', 'program', h => {
    const pe = u32le(h, 0x3c)
    return hasText(h, 0, 'MZ') && pe > 0 && hasHex(h, pe, '50 45 00 00') && (u16le(h, pe + 22) & 0x2000) !== 0
  }),
  // A DOS header always holds zero bytes; text that happens to start with "MZ" does not.
  F('exe', 'Windows program (EXE)', 'application/vnd.microsoft.portable-executable', 'exe scr com efi sys cpl dll msstyles', 'program', h => hasText(h, 0, 'MZ') && h.length >= 64 && h.subarray(2, 64).includes(0)),
  F('elf', 'Linux or Unix program (ELF)', 'application/x-elf', 'elf so o ko bin axf out run appimage prx', 'program', h => hasHex(h, 0, '7F 45 4C 46'), { bare: true }),
  F('macho', 'macOS or iOS program (Mach-O)', 'application/x-mach-binary', 'dylib bundle o so kext', 'program', h => ['FE ED FA CE', 'FE ED FA CF', 'CE FA ED FE', 'CF FA ED FE'].some(s => hasHex(h, 0, s)), { bare: true }),
  F('class', 'Java class file', 'application/java-vm', 'class', 'program', h => hasHex(h, 0, 'CA FE BA BE') && u16be(h, 6) >= 45),
  F('macho-fat', 'macOS universal program (Mach-O)', 'application/x-mach-binary', 'dylib bundle o so kext', 'program', h => hasHex(h, 0, 'CA FE BA BE'), { bare: true }),
  F('dex', 'Android Dalvik code (DEX)', 'application/vnd.android.dex', 'dex', 'program', h => hasText(h, 0, 'dex\n')),
  F('wasm', 'WebAssembly module', 'application/wasm', 'wasm', 'program', h => hasHex(h, 0, '00 61 73 6D')),
  F('lnk', 'Windows shortcut (LNK)', 'application/x-ms-shortcut', 'lnk', 'other', h => hasHex(h, 0, '4C 00 00 00 01 14 02 00')),
  F('sqlite', 'SQLite database', 'application/vnd.sqlite3', 'sqlite sqlite3 db db3 s3db sl3 gpkg mbtiles', 'data', h => hasText(h, 0, 'SQLite format 3\u0000')),
  F('parquet', 'Apache Parquet data', 'application/vnd.apache.parquet', 'parquet', 'data', h => hasText(h, 0, 'PAR1')),
  F('arrow', 'Apache Arrow data', 'application/vnd.apache.arrow.file', 'arrow feather', 'data', h => hasText(h, 0, 'ARROW1')),
  F('hdf5', 'HDF5 data', 'application/x-hdf5', 'h5 hdf5 he5 nc', 'data', h => hasHex(h, 0, '89 48 44 46 0D 0A 1A 0A')),
  F('npy', 'NumPy array', 'application/x-npy', 'npy', 'data', h => h[0] === 0x93 && hasText(h, 1, 'NUMPY')),
  F('pcapng', 'Network capture (PCAPNG)', 'application/x-pcapng', 'pcapng pcap', 'data', h => hasHex(h, 0, '0A 0D 0D 0A')),
  F('pcap', 'Network capture (PCAP)', 'application/vnd.tcpdump.pcap', 'pcap cap dmp', 'data', h => ['D4 C3 B2 A1', 'A1 B2 C3 D4', '4D 3C B2 A1', 'A1 B2 3C 4D'].some(s => hasHex(h, 0, s))),
  F('blend', 'Blender scene', 'application/x-blender', 'blend', 'other', h => hasText(h, 0, 'BLENDER')),
  F('glb', '3D model (GLB)', 'model/gltf-binary', 'glb', 'other', h => hasText(h, 0, 'glTF') && u32le(h, 4) === 2),
  F('kdbx', 'KeePass password database', 'application/x-keepass2', 'kdbx', 'data', h => hasHex(h, 0, '03 D9 A2 9A 67 FB 4B B5')),
  F('kdb', 'KeePass 1 password database', 'application/x-keepass', 'kdb', 'data', h => hasHex(h, 0, '03 D9 A2 9A 65 FB 4B B5')),
  F('bplist', 'Apple binary property list', 'application/x-bplist', 'plist bplist', 'data', h => hasText(h, 0, 'bplist0')),
  F('torrent', 'BitTorrent file', 'application/x-bittorrent', 'torrent', 'data', h => hasText(h, 0, 'd8:announce') || hasText(h, 0, 'd13:announce-list') || hasText(h, 0, 'd4:info')),

  // Fonts
  F('woff', 'Web font (WOFF)', 'font/woff', 'woff', 'font', h => hasText(h, 0, 'wOFF')),
  F('woff2', 'Web font (WOFF2)', 'font/woff2', 'woff2', 'font', h => hasText(h, 0, 'wOF2')),
  F('otf', 'OpenType font (OTF)', 'font/otf', 'otf', 'font', h => hasText(h, 0, 'OTTO')),
  F('ttc', 'TrueType font collection (TTC)', 'font/collection', 'ttc otc', 'font', h => hasText(h, 0, 'ttcf')),
  F('ttf', 'TrueType font (TTF)', 'font/ttf', 'ttf tte dfont', 'font', isTrueType),
  F('eot', 'Embedded OpenType font (EOT)', 'application/vnd.ms-fontobject', 'eot', 'font', h => h.length > 36 && hasText(h, 34, 'LP') && u32le(h, 0) > 36),
]

export const SIGNATURE_IDS = SIGNATURES.map(s => s.id)

// ── Text ────────────────────────────────────────────────────────────────
// Extensions of formats that are plain text (any text content "fits" them).
export const TEXT_EXTENSIONS = new Set(('txt text md markdown mdown mkd rst adoc asciidoc org tex bib csv tsv tab psv json jsonl ndjson geojson json5 jsonc ' +
  'xml xsd xsl xslt dtd rss atom opml gpx kml plist svg html htm xhtml shtml css scss sass less styl js mjs cjs jsx ts mts cts tsx vue svelte astro ' +
  'py pyw pyi rb php phtml java kt kts swift go rs c h cc cpp cxx hpp hh hxx m mm cs fs fsx vb sql sh bash zsh fish ksh ps1 psm1 psd1 bat cmd ' +
  'ini cfg conf config cnf toml yaml yml env properties prefs reg inf log out err lst srt vtt ass ssa sub sbv ics ical ifb vcf vcard ' +
  'lua pl pm t r rmd dart scala sc clj cljs edn ex exs erl hrl hs lhs ml mli elm groovy gradle dockerfile makefile mk cmake ' +
  'gitignore gitattributes gitmodules editorconfig npmrc nvmrc htaccess lock diff patch asc pem crt cer csr key pub nfo diz readme license eml mbox ' +
  'ipynb graphql gql proto tf tfvars hcl nix sol vhd vhdl v sv tcl awk sed bas vbs wsf ahk iss nsi map manifest webmanifest srv rc').split(' '))

const TEXT_TYPES = {
  svg: ['SVG image', 'image/svg+xml', 'svg svgz', 'image'],
  html: ['HTML web page', 'text/html', 'html htm xhtml shtml mhtml', 'document'],
  xml: ['XML document', 'application/xml', 'xml xsd xsl xslt rss atom opml gpx kml plist config csproj vbproj resx xaml svg', 'data'],
  rss: ['RSS news feed', 'application/rss+xml', 'rss xml', 'data'],
  atom: ['Atom news feed', 'application/atom+xml', 'atom xml', 'data'],
  plist: ['Apple property list (XML)', 'application/x-plist', 'plist xml', 'data'],
  gpx: ['GPS track (GPX)', 'application/gpx+xml', 'gpx xml', 'data'],
  kml: ['Google Earth file (KML)', 'application/vnd.google-earth.kml+xml', 'kml xml', 'data'],
  json: ['JSON data', 'application/json', 'json geojson json5 jsonc webmanifest ipynb map har', 'data'],
  jsonl: ['JSON Lines data', 'application/jsonl', 'jsonl ndjson json', 'data'],
  pem: ['Certificate or key (PEM)', 'application/x-pem-file', 'pem crt cer key pub csr', 'data'],
  pgp: ['PGP block (ASCII armour)', 'application/pgp-keys', 'asc gpg pgp key pub sig', 'data'],
  ssh: ['OpenSSH key', 'application/x-pem-file', 'key pem pub', 'data'],
  ics: ['Calendar (iCalendar)', 'text/calendar', 'ics ical ifb', 'document'],
  vcf: ['Contact card (vCard)', 'text/vcard', 'vcf vcard', 'document'],
  vtt: ['Subtitles (WebVTT)', 'text/vtt', 'vtt', 'document'],
  srt: ['Subtitles (SRT)', 'application/x-subrip', 'srt', 'document'],
  eml: ['Email message (EML)', 'message/rfc822', 'eml mht mhtml msg', 'document'],
  script: ['Script', 'text/plain', 'sh bash zsh py pl rb js mjs php lua tcl awk command', 'code'],
  text: ['Plain text', 'text/plain', 'txt', 'text'],
}

// Formats that often have no extension at all (README, Makefile, shell scripts).
const BARE_TEXT = new Set(['text', 'script'])

function textType(key, extra = {}) {
  const [name, mime, exts, category] = TEXT_TYPES[key]
  return { id: key === 'text' ? 'text' : `text-${key}`, name, mime, exts: exts.split(' '), category, text: true, bare: BARE_TEXT.has(key), ...extra }
}

// Bytes that never appear in normal text (NUL and most C0 controls).
function controlRatio(h) {
  let bad = 0
  for (let i = 0; i < h.length; i++) {
    const b = h[i]
    if (b === 0) return 1
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c && b !== 0x0b && b !== 0x1b) bad++
    else if (b === 0x7f) bad++
  }
  return h.length ? bad / h.length : 0
}

/** Drops an incomplete UTF-8 sequence at the end of a truncated buffer. */
function trimPartialUtf8(h) {
  let i = h.length - 1
  let back = 0
  while (i >= 0 && back < 3 && (h[i] & 0xc0) === 0x80) { i--; back++ }
  if (i < 0) return h
  const lead = h[i]
  const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1
  return need > back + 1 ? h.subarray(0, i) : h
}

/**
 * Text sniffing: encoding (BOM, UTF-8, ASCII or a legacy 8-bit code page) and a
 * best guess at the format from the first characters. Returns null for binary data.
 */
export function sniffText(h, { complete = true } = {}) {
  let encoding = null
  let body = h
  let text = null
  if (hasHex(h, 0, 'EF BB BF')) { encoding = 'UTF-8 with BOM'; body = h.subarray(3) } else if (hasHex(h, 0, 'FF FE 00 00')) encoding = 'UTF-32 LE (BOM)'
  else if (hasHex(h, 0, '00 00 FE FF')) encoding = 'UTF-32 BE (BOM)'
  else if (hasHex(h, 0, 'FF FE')) encoding = 'UTF-16 LE (BOM)'
  else if (hasHex(h, 0, 'FE FF')) encoding = 'UTF-16 BE (BOM)'

  if (encoding?.startsWith('UTF-32')) return { encoding, text: null }
  if (encoding?.startsWith('UTF-16')) {
    const data = h.subarray(2, 2 + ((h.length - 2) & ~1))
    try { text = new TextDecoder(encoding.includes('LE') ? 'utf-16le' : 'utf-16be').decode(data) } catch { return null }
    // Binary data that happens to start with FF FE decodes to control characters and U+FFFD.
    const odd = (text.match(/[\u0000-\u0008\u000e-\u001a\u001c-\u001f\uFFFD]/g) || []).length
    return text.length && odd / text.length > 0.01 ? null : { encoding, text }
  }
  if (controlRatio(body) > 0.01) return null
  const sample = complete ? body : trimPartialUtf8(body)
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(sample)
    if (!encoding) encoding = /^[\x00-\x7f]*$/.test(text) ? 'ASCII' : 'UTF-8'
  } catch {
    // Not UTF-8 but no binary bytes either: an old single-byte code page.
    text = new TextDecoder('windows-1252').decode(sample)
    encoding = 'Legacy 8-bit (probably Windows-1252 or Latin-1)'
  }
  return { encoding, text }
}

/** Format guess for text content, or plain text. */
export function textFormat(text, { complete = true } = {}) {
  const t = text.replace(/^\uFEFF/, '').trimStart()
  const lower = t.slice(0, 4096).toLowerCase()
  if (lower.startsWith('<?xml')) {
    if (/<svg[\s>]/.test(lower)) return textType('svg')
    if (/<rss[\s>]/.test(lower)) return textType('rss')
    if (/<feed[\s>]/.test(lower)) return textType('atom')
    if (/<plist[\s>]/.test(lower)) return textType('plist')
    if (/<gpx[\s>]/.test(lower)) return textType('gpx')
    if (/<kml[\s>]/.test(lower)) return textType('kml')
    if (/<html[\s>]/.test(lower)) return textType('html')
    return textType('xml')
  }
  if (/^(<!--[\s\S]*?-->\s*)*<svg[\s>]/.test(lower)) return textType('svg')
  if (/^(<!--[\s\S]*?-->\s*)*(<!doctype html|<html[\s>])/.test(lower)) return textType('html')
  if (t.startsWith('{') || t.startsWith('[')) {
    if (complete) {
      try { JSON.parse(t); return textType('json') } catch { /* maybe JSON Lines */ }
      const lines = t.split(/\r?\n/).filter(line => line.trim())
      if (lines.length > 1 && lines.every(line => { try { JSON.parse(line); return true } catch { return false } })) return textType('jsonl')
    } else if (/^[{[]\s*["{[\d\-tfn\]}]/.test(t)) return textType('json', { guess: true })
  }
  if (t.startsWith('#!')) {
    const line = t.slice(0, t.indexOf('\n') === -1 ? 200 : t.indexOf('\n'))
    const lang = /python/.test(line) ? 'Python' : /node|deno|bun/.test(line) ? 'JavaScript' : /perl/.test(line) ? 'Perl' : /ruby/.test(line) ? 'Ruby' : /php/.test(line) ? 'PHP' : /(ba|z|k|da|fi)?sh\b/.test(line) ? 'Shell' : ''
    return textType('script', { name: lang ? `${lang} script` : 'Script' })
  }
  if (t.startsWith('-----BEGIN ')) {
    if (t.startsWith('-----BEGIN PGP')) return textType('pgp')
    if (t.startsWith('-----BEGIN OPENSSH')) return textType('ssh')
    const label = /^-----BEGIN ([A-Z0-9 ]+)-----/.exec(t)?.[1] || ''
    const name = /CERTIFICATE REQUEST/.test(label) ? 'Certificate request (PEM)' : /CERTIFICATE/.test(label) ? 'Certificate (PEM)' : /PRIVATE KEY/.test(label) ? 'Private key (PEM)' : /PUBLIC KEY/.test(label) ? 'Public key (PEM)' : 'PEM data'
    return textType('pem', { name })
  }
  if (/^ssh-(rsa|ed25519|dss) |^ecdsa-sha2-/.test(t)) return textType('ssh', { name: 'OpenSSH public key' })
  if (t.startsWith('BEGIN:VCALENDAR')) return textType('ics')
  if (t.startsWith('BEGIN:VCARD')) return textType('vcf')
  if (t.startsWith('WEBVTT')) return textType('vtt')
  if (/^\d+\r?\n\d\d:\d\d:\d\d[,.]\d{3} --> \d\d:\d\d:\d\d[,.]\d{3}/.test(t)) return textType('srt')
  if (/^(Received|Return-Path|Delivered-To|MIME-Version|Message-ID|X-[\w-]+): /i.test(t) && /^(From|Subject|To): /im.test(t.slice(0, 8192))) return textType('eml')
  return textType('text')
}

// ── Detection ───────────────────────────────────────────────────────────
/**
 * Detects a format from the first bytes of a file.
 *   head  the first bytes (HEAD_BYTES is plenty)
 *   ctx   { tail?: last bytes, size?: total size }
 * Returns { id, name, mime, exts, category, family?, also?, text?, encoding?, guess? } or null.
 */
export function detectType(head, { tail = null, size = head.length } = {}) {
  if (!head || !head.length) return null
  const complete = head.length >= size
  const asText = () => {
    const sniff = sniffText(head, { complete })
    if (!sniff) return null
    const format = sniff.text === null ? textType('text') : textFormat(sniff.text, { complete })
    return { ...format, also: [], encoding: sniff.encoding }
  }
  // A byte-order mark means text, as long as what follows really decodes as text.
  if (hasHex(head, 0, 'EF BB BF') || hasHex(head, 0, 'FF FE') || hasHex(head, 0, 'FE FF')) {
    const text = asText()
    if (text) return text
  }
  // For small files the head is the whole file, so it is also the tail.
  const ctx = { tail: tail || (complete ? head : null), size }
  for (const sig of SIGNATURES) {
    if (sig.test(head, ctx)) {
      const { test, ...type } = sig
      return { ...type, also: type.also || [] }
    }
  }
  return asText()
}

const KNOWN_BINARY_EXTS = new Set()
for (const sig of SIGNATURES) for (const ext of sig.exts) if (!TEXT_EXTENSIONS.has(ext)) KNOWN_BINARY_EXTS.add(ext)

/** The usual extension for a detected type (its first listed one). */
export function preferredExtension(type) {
  return type?.exts?.[0] || ''
}

/**
 * How a file name's extension fits the detected type:
 *   match      the extension is right
 *   container  the extension is a format built on the detected container (a .docx seen as ZIP)
 *   mismatch   the content is a different known format
 *   none       the file has no extension
 *   unknown    the content was not recognised
 *   text       text content with an extension that is not a known text format
 *   empty      the file is empty
 */
export function extensionVerdict(name, type, size = 1) {
  const ext = extensionOf(name)
  if (size === 0) return { status: 'empty', ext }
  if (!type) return { status: ext ? 'unknown' : 'none', ext }
  if (!ext) return type.bare ? { status: 'match', ext } : { status: 'none', ext, suggested: preferredExtension(type) }
  if (type.exts.includes(ext)) return { status: 'match', ext }
  if (type.also?.includes(ext)) return { status: 'container', ext }
  if (type.text) {
    if (TEXT_EXTENSIONS.has(ext)) return { status: 'match', ext }
    if (KNOWN_BINARY_EXTS.has(ext)) return { status: 'mismatch', ext, suggested: preferredExtension(type) }
    return { status: 'text', ext }
  }
  return { status: 'mismatch', ext, suggested: preferredExtension(type) }
}

const VERDICT_TEXT = {
  match: () => 'Matches',
  container: (v, type) => `OK (${type.family || 'container'}-based format)`,
  mismatch: v => `Mismatch: usually .${v.suggested}`,
  none: v => (v.suggested ? `No extension (usually .${v.suggested})` : 'No extension'),
  unknown: () => 'Unknown format',
  text: () => 'Text with an uncommon extension',
  empty: () => 'Empty file',
}

/** Plain-words verdict for the table. */
export function verdictLabel(verdict, type) {
  return VERDICT_TEXT[verdict.status](verdict, type || {})
}

/** Reads the head and tail of a File or Blob and detects its type. */
export async function detectFile(file, { headBytes = HEAD_BYTES, tailBytes = TAIL_BYTES } = {}) {
  const size = file.size
  const head = await readSlice(file, 0, Math.min(size, headBytes))
  const tail = size > headBytes ? await readSlice(file, Math.max(0, size - tailBytes), size) : null
  return { type: detectType(head, { tail, size }), head, tail }
}

/** "photo.png" → "photo.jpg" for a detected JPEG. */
export function withExtension(name, ext) {
  const { stem, ext: old } = splitName(name)
  return old ? `${stem}.${ext}` : `${name}.${ext}`
}

// ── File Type Checker (FileTool spec) ───────────────────────────────────
export const fileTypeChecker = {
  accept: '*/*',
  multiple: true,
  auto: true,
  dropLabel: 'Drop the files to check',
  zipName: 'renamed-files.zip',
  async run(files, options, { progress } = {}) {
    if (!files.length) return { error: 'Add at least one file.' }
    const rows = []
    const outputs = []
    let recognised = 0
    let mismatched = 0
    let unknown = 0
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      progress?.(i / files.length, `Checking ${file.name}`)
      const { type } = file.size ? await detectFile(file) : { type: null }
      const verdict = extensionVerdict(file.name, type, file.size)
      if (type) recognised++
      else if (file.size) unknown++
      if (verdict.status === 'mismatch') mismatched++
      // Offer a correctly named copy when the content has a real signature (not a text guess).
      if (type && !type.text && (verdict.status === 'mismatch' || verdict.status === 'none')) {
        outputs.push({ name: withExtension(file.name, verdict.suggested), data: file, type: type.mime })
      }
      rows.push([
        file.name,
        verdict.ext ? `.${verdict.ext}` : '—',
        type ? type.name + (type.guess ? ' (probably)' : '') : (file.size ? 'Not recognised' : '—'),
        type?.mime || '—',
        verdictLabel(verdict, type),
      ])
    }
    const notes = []
    if (mismatched) notes.push(`${plural(mismatched, 'file')} ${mismatched === 1 ? 'has' : 'have'} an extension that does not match ${mismatched === 1 ? 'its' : 'their'} content.`)
    if (outputs.length) notes.push('You can download a copy with the usual extension below; your original file is not changed.')
    if (unknown) notes.push('“Not recognised” means the file has no signature this tool knows. It is not necessarily damaged.')
    return {
      stats: [
        { label: 'Files checked', value: String(files.length) },
        { label: 'Recognised', value: String(recognised) },
        { label: 'Wrong extension', value: String(mismatched) },
      ],
      table: { columns: ['File', 'Extension', 'Detected as', 'MIME type', 'Verdict'], rows },
      outputs,
      note: notes.join(' ') || undefined,
    }
  },
}
