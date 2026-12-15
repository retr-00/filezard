// Hex viewer logic, DOM-free: rows of offset / hex / text, hexdump-style text,
// byte patterns, text encodings, searching, offsets, a data inspector and
// file signatures. The page itself is src/tools/dev/dev-misc/HexViewerTool.jsx,
// which reads files a slice at a time so large files never load whole.

/** An input problem, with a message that can be shown to the user as is. */
export class HexError extends Error {}

/** The printable ASCII character for a byte, or "." */
export function asciiChar(byte) {
  return byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.'
}

const hex2 = (byte, upper) => {
  const s = byte.toString(16).padStart(2, '0')
  return upper ? s.toUpperCase() : s
}

/** Offset label: 8 hex digits (more for files past 4 GB) or a decimal number. */
export function formatOffset(offset, { base = 'hex', uppercase = false, total = 0 } = {}) {
  if (base === 'dec') return String(offset).padStart(Math.max(8, String(total).length), '0')
  const width = Math.max(8, total.toString(16).length)
  const s = offset.toString(16).padStart(width, '0')
  return uppercase ? s.toUpperCase() : s
}

/**
 * Rows for a page of bytes. bytes: the page; start: file offset of bytes[0].
 * Returns [{ offset, offsetText, hex: string[], ascii: string }].
 */
export function hexRows(bytes, start = 0, { bytesPerRow = 16, uppercase = false, offsetBase = 'hex', total = 0 } = {}) {
  const rows = []
  for (let i = 0; i < bytes.length; i += bytesPerRow) {
    const slice = bytes.subarray(i, i + bytesPerRow)
    rows.push({
      offset: start + i,
      offsetText: formatOffset(start + i, { base: offsetBase, uppercase, total }),
      hex: Array.from(slice, b => hex2(b, uppercase)),
      ascii: Array.from(slice, asciiChar).join(''),
    })
  }
  return rows
}

/**
 * Characters the hex column takes for n bytes: two digits each, one space
 * between bytes and one more between groups of 8.
 */
export function hexColumnWidth(n) {
  if (n <= 0) return 0
  return n * 3 - 1 + (Math.ceil(n / 8) - 1)
}

/**
 * Text in the classic `hexdump -C` layout:
 * 00000000  48 65 6c 6c 6f 0a                                 |Hello.|
 * Bytes are grouped by 8 with an extra space between groups.
 */
export function hexDumpText(bytes, start = 0, options = {}) {
  const width = hexColumnWidth(options.bytesPerRow || 16)
  return hexRows(bytes, start, options).map(row => {
    const groups = []
    for (let i = 0; i < row.hex.length; i += 8) groups.push(row.hex.slice(i, i + 8).join(' '))
    return `${row.offsetText}  ${groups.join('  ').padEnd(width)}  |${row.ascii}|`
  }).join('\n')
}

/**
 * Reads a byte pattern: "DE AD be ef", "deadbeef", "0xDE, 0xAD", "de:ad", "\xde\xad".
 * Throws HexError when it is not whole bytes of hex.
 */
export function parseHexBytes(text) {
  const cleaned = String(text ?? '')
    .replace(/0x/gi, '')
    .replace(/\\x/gi, '')
    .replace(/[\s,:;\-_]+/g, '')
  if (!cleaned) throw new HexError('Enter some hex bytes, such as DE AD BE EF.')
  const bad = cleaned.match(/[^0-9a-f]/i)
  if (bad) throw new HexError(`"${bad[0]}" is not a hex digit (0-9, A-F).`)
  if (cleaned.length % 2) throw new HexError('Hex bytes come in pairs of digits; one digit is left over.')
  const out = new Uint8Array(cleaned.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16)
  return out
}

export const ENCODINGS = [
  { value: 'utf8', label: 'UTF-8' },
  { value: 'utf16le', label: 'UTF-16 LE' },
  { value: 'utf16be', label: 'UTF-16 BE' },
  { value: 'latin1', label: 'Latin-1 (ISO-8859-1)' },
]

/** Text as bytes in an encoding. Latin-1 throws for characters above U+00FF. */
export function encodeText(text, encoding = 'utf8') {
  const s = String(text ?? '')
  if (encoding === 'utf16le' || encoding === 'utf16be') {
    const out = new Uint8Array(s.length * 2)
    for (let i = 0; i < s.length; i++) {
      const unit = s.charCodeAt(i)
      const [first, second] = encoding === 'utf16le' ? [unit & 0xff, unit >> 8] : [unit >> 8, unit & 0xff]
      out[i * 2] = first
      out[i * 2 + 1] = second
    }
    return out
  }
  if (encoding === 'latin1') {
    const out = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i)
      if (code > 0xff) throw new HexError(`"${String.fromCodePoint(s.codePointAt(i))}" cannot be written in Latin-1. Choose UTF-8 instead.`)
      out[i] = code
    }
    return out
  }
  return new TextEncoder().encode(s)
}

/** First index of needle in haystack at or after `from`, or -1. */
export function findBytes(haystack, needle, from = 0) {
  if (!needle.length) return -1
  const first = needle[0]
  const last = haystack.length - needle.length
  for (let i = Math.max(0, from); i <= last; i++) {
    i = haystack.indexOf(first, i)
    if (i === -1 || i > last) return -1
    let j = 1
    while (j < needle.length && haystack[i + j] === needle[j]) j++
    if (j === needle.length) return i
  }
  return -1
}

/** Last index of needle in haystack that starts before `before`, or -1. */
export function findLastBytes(haystack, needle, before = haystack.length) {
  if (!needle.length) return -1
  for (let i = Math.min(before - 1, haystack.length - needle.length); i >= 0; i--) {
    if (haystack[i] !== needle[0]) continue
    let j = 1
    while (j < needle.length && haystack[i + j] === needle[j]) j++
    if (j === needle.length) return i
  }
  return -1
}

const nextTick = () => new Promise(resolve => setTimeout(resolve, 0))

/**
 * Searches a source that is read in pieces ({ size, read(start, end) → Promise<Uint8Array> })
 * so a large file never has to be in memory at once. Looks forwards from `from`
 * (direction 1) or backwards from just before it (direction -1), and wraps around
 * once. Yields to the browser between chunks. Returns { offset, wrapped } or null;
 * null as well when isCancelled() turns true.
 */
export async function searchSource(source, needle, from, direction = 1, { chunkSize = 1 << 20, onProgress, isCancelled = () => false, pause = nextTick } = {}) {
  const { size } = source
  if (!needle.length || needle.length > size) return null
  const start = Math.max(0, Math.min(size, from))
  const overlap = needle.length - 1
  const total = size
  let scanned = 0
  const step = async count => {
    scanned += count
    if (onProgress) onProgress(Math.min(1, scanned / total))
    await pause()
  }
  // Allowed match starts [lo, hi): first the part after (or before) the cursor, then the rest.
  const passes = direction > 0 ? [[start, size], [0, start]] : [[0, start], [start, size]]
  for (let pass = 0; pass < 2; pass++) {
    const [lo, hi] = passes[pass]
    if (hi <= lo) continue
    if (direction > 0) {
      for (let pos = lo; pos < hi; pos += chunkSize) {
        if (isCancelled()) return null
        const end = Math.min(size, Math.min(hi, pos + chunkSize) + overlap)
        const chunk = await source.read(pos, end)
        const i = findBytes(chunk, needle, 0)
        if (i !== -1 && pos + i < hi) return { offset: pos + i, wrapped: pass === 1 }
        await step(Math.min(chunkSize, hi - pos))
      }
    } else {
      for (let top = hi; top > lo; top -= chunkSize) {
        if (isCancelled()) return null
        const bottom = Math.max(lo, top - chunkSize)
        const chunk = await source.read(bottom, Math.min(size, top + overlap))
        const i = findLastBytes(chunk, needle, top - bottom)
        if (i !== -1) return { offset: bottom + i, wrapped: pass === 1 }
        await step(top - bottom)
      }
    }
  }
  return null
}

/** Reads an offset: 4096, 0x1000, 1000h, or bare hex with letters (1f00). */
export function parseOffset(text) {
  const s = String(text ?? '').trim().replace(/[\s_,]/g, '')
  if (!s) throw new HexError('Enter an offset, such as 0x1000 or 4096.')
  let value
  if (/^0x[0-9a-f]+$/i.test(s)) value = parseInt(s.slice(2), 16)
  else if (/^[0-9a-f]+h$/i.test(s)) value = parseInt(s.slice(0, -1), 16)
  else if (/^\d+$/.test(s)) value = Number(s)
  else if (/^[0-9a-f]+$/i.test(s)) value = parseInt(s, 16)
  else throw new HexError(`"${text}" is not an offset. Write a number like 4096 or hex like 0x1000.`)
  if (!Number.isSafeInteger(value)) throw new HexError('That offset is too large.')
  return value
}

function decodeUtf8At(bytes, index) {
  const b = bytes[index]
  const length = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0
  if (!length || index + length > bytes.length) return null
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(index, index + length))
    return { text, length }
  } catch {
    return null
  }
}

const describeChar = ch => {
  const cp = ch.codePointAt(0)
  const name = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
  return cp < 0x20 || (cp >= 0x7f && cp < 0xa0) ? name : `${ch} (${name})`
}

/**
 * Values that start at bytes[index], as [{ label, value }], in both byte orders
 * where that matters. Values needing more bytes than are left show "—".
 */
export function inspectBytes(bytes, index) {
  if (index < 0 || index >= bytes.length) return []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const left = bytes.length - index
  const both = (size, read) => (left >= size ? `${read(true)} (LE) · ${read(false)} (BE)` : '—')
  const float = n => (Number.isFinite(n) ? String(Number(n.toPrecision(9))) : String(n))
  const byte = bytes[index]
  const utf8 = decodeUtf8At(bytes, index)
  return [
    { label: 'Hex', value: `0x${byte.toString(16).toUpperCase().padStart(2, '0')}` },
    { label: 'Binary', value: byte.toString(2).padStart(8, '0') },
    { label: 'Octal', value: `0${byte.toString(8)}` },
    { label: 'Unsigned 8-bit', value: String(byte) },
    { label: 'Signed 8-bit', value: String(view.getInt8(index)) },
    { label: 'Unsigned 16-bit', value: both(2, le => view.getUint16(index, le)) },
    { label: 'Signed 16-bit', value: both(2, le => view.getInt16(index, le)) },
    { label: 'Unsigned 32-bit', value: both(4, le => view.getUint32(index, le)) },
    { label: 'Signed 32-bit', value: both(4, le => view.getInt32(index, le)) },
    { label: 'Unsigned 64-bit', value: both(8, le => view.getBigUint64(index, le)) },
    { label: 'Float 32-bit', value: both(4, le => float(view.getFloat32(index, le))) },
    { label: 'Float 64-bit', value: both(8, le => float(view.getFloat64(index, le))) },
    { label: 'ASCII', value: byte < 0x80 ? (asciiChar(byte) === '.' && byte !== 0x2e ? `control character ${byte}` : asciiChar(byte)) : 'not ASCII' },
    { label: 'UTF-8 character', value: utf8 ? `${describeChar(utf8.text)}, ${utf8.length} byte${utf8.length === 1 ? '' : 's'}` : 'not the start of a UTF-8 character' },
  ]
}

// File signatures ("magic numbers") at the start of a file.
const SIGNATURES = [
  { name: 'PNG image', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { name: 'JPEG image', bytes: [0xff, 0xd8, 0xff] },
  { name: 'GIF image', bytes: [0x47, 0x49, 0x46, 0x38] },
  { name: 'WebP image', bytes: [0x52, 0x49, 0x46, 0x46], more: [8, [0x57, 0x45, 0x42, 0x50]] },
  { name: 'WAV audio', bytes: [0x52, 0x49, 0x46, 0x46], more: [8, [0x57, 0x41, 0x56, 0x45]] },
  { name: 'AVI video', bytes: [0x52, 0x49, 0x46, 0x46], more: [8, [0x41, 0x56, 0x49, 0x20]] },
  { name: 'BMP image', bytes: [0x42, 0x4d] },
  { name: 'ICO icon', bytes: [0x00, 0x00, 0x01, 0x00] },
  { name: 'TIFF image', bytes: [0x49, 0x49, 0x2a, 0x00] },
  { name: 'TIFF image', bytes: [0x4d, 0x4d, 0x00, 0x2a] },
  { name: 'PDF document', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { name: 'ZIP archive (also DOCX, XLSX, JAR, APK)', bytes: [0x50, 0x4b, 0x03, 0x04] },
  { name: 'Empty ZIP archive', bytes: [0x50, 0x4b, 0x05, 0x06] },
  { name: 'GZIP archive', bytes: [0x1f, 0x8b] },
  { name: '7-Zip archive', bytes: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c] },
  { name: 'RAR archive', bytes: [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07] },
  { name: 'XZ archive', bytes: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00] },
  { name: 'BZIP2 archive', bytes: [0x42, 0x5a, 0x68] },
  { name: 'Zstandard archive', bytes: [0x28, 0xb5, 0x2f, 0xfd] },
  { name: 'ELF executable (Linux)', bytes: [0x7f, 0x45, 0x4c, 0x46] },
  { name: 'Windows executable (EXE / DLL)', bytes: [0x4d, 0x5a] },
  { name: 'Mach-O executable (macOS)', bytes: [0xcf, 0xfa, 0xed, 0xfe] },
  { name: 'Java class file', bytes: [0xca, 0xfe, 0xba, 0xbe] },
  { name: 'WebAssembly module', bytes: [0x00, 0x61, 0x73, 0x6d] },
  { name: 'SQLite database', bytes: [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00] },
  { name: 'MP3 audio (ID3 tag)', bytes: [0x49, 0x44, 0x33] },
  { name: 'FLAC audio', bytes: [0x66, 0x4c, 0x61, 0x43] },
  { name: 'Ogg media', bytes: [0x4f, 0x67, 0x67, 0x53] },
  { name: 'Matroska / WebM media', bytes: [0x1a, 0x45, 0xdf, 0xa3] },
  { name: 'MP4 / QuickTime media', bytes: [], more: [4, [0x66, 0x74, 0x79, 0x70]] },
  { name: 'MIDI audio', bytes: [0x4d, 0x54, 0x68, 0x64] },
  { name: 'Photoshop image', bytes: [0x38, 0x42, 0x50, 0x53] },
  { name: 'WOFF font', bytes: [0x77, 0x4f, 0x46, 0x46] },
  { name: 'WOFF2 font', bytes: [0x77, 0x4f, 0x46, 0x32] },
  { name: 'OpenType font', bytes: [0x4f, 0x54, 0x54, 0x4f] },
  { name: 'TrueType font', bytes: [0x00, 0x01, 0x00, 0x00, 0x00] },
  { name: 'Text with a UTF-8 byte order mark', bytes: [0xef, 0xbb, 0xbf] },
  { name: 'Text in UTF-16 LE (byte order mark)', bytes: [0xff, 0xfe] },
  { name: 'Text in UTF-16 BE (byte order mark)', bytes: [0xfe, 0xff] },
]

const startsWith = (bytes, signature, at = 0) => signature.every((b, i) => bytes[at + i] === b)

/** The file type its first bytes name, or null. */
export function detectSignature(bytes) {
  for (const s of SIGNATURES) {
    if (bytes.length < s.bytes.length) continue
    if (!startsWith(bytes, s.bytes)) continue
    if (s.more && !startsWith(bytes, s.more[1], s.more[0])) continue
    return s.name
  }
  return null
}

/** How many bytes are printable ASCII or common whitespace, as a share (0-1). */
export function textShare(bytes) {
  if (!bytes.length) return 0
  let count = 0
  for (const b of bytes) if ((b >= 0x20 && b <= 0x7e) || b === 0x09 || b === 0x0a || b === 0x0d) count++
  return count / bytes.length
}
