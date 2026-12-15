// DOM-free helpers shared by the file tools (names, paths, bytes, hashes, CSV).
// Everything here also runs in Node, so the specs can be tested with node --test.
export { formatBytes, formatNumber } from '../util.js'
export { formatCount, plural } from '../text/spec-utils.js'

/** "photo.final.JPG" → { stem: 'photo.final', ext: 'JPG' }. Dot files (".bashrc") have no extension. */
export function splitName(name) {
  const value = String(name || '')
  const dot = value.lastIndexOf('.')
  if (dot <= 0 || dot === value.length - 1) return { stem: value, ext: '' }
  return { stem: value.slice(0, dot), ext: value.slice(dot + 1) }
}

/** Lower-case extension without the dot, or ''. */
export function extensionOf(name) {
  return splitName(basename(name)).ext.toLowerCase()
}

/** Last segment of a slash-separated path. */
export function basename(path) {
  const value = String(path || '')
  const i = value.lastIndexOf('/')
  return i === -1 ? value : value.slice(i + 1)
}

/** Everything before the last slash, or '' for a top-level name. */
export function dirname(path) {
  const value = String(path || '')
  const i = value.lastIndexOf('/')
  return i === -1 ? '' : value.slice(0, i)
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(\..*)?$/i

/** One folder or file name, made valid on Windows, macOS and Linux (bad characters become "_"). */
export function safeSegment(segment) {
  let out = String(segment)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*\\/]/g, '_')
    .replace(/[\s.]+$/, '')
  if (RESERVED.test(out)) out = `_${out}`
  if (out.length > 255) {
    const { stem, ext } = splitName(out)
    out = ext && ext.length < 20 ? `${stem.slice(0, 254 - ext.length)}.${ext}` : out.slice(0, 255)
  }
  return out || '_'
}

const SYSTEM_FILES = new Set(['thumbs.db', 'desktop.ini', '.ds_store', 'ehthumbs.db', 'ehthumbs_vista.db', 'icon\r', '.localized'])

/** True for names starting with a dot anywhere in the path (".git/config", "a/.hidden"). */
export function isHiddenPath(path) {
  return String(path || '').split('/').some(part => part.startsWith('.') && part !== '.' && part !== '..')
}

/** Files that operating systems create on their own (Thumbs.db, desktop.ini, .DS_Store). */
export function isSystemFile(path) {
  return SYSTEM_FILES.has(basename(path).toLowerCase())
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/** Natural, case-insensitive order: "file2" before "file10". */
export function naturalCompare(a, b) {
  return collator.compare(String(a), String(b)) || (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)
}

const pad = (n, width = 2) => String(n).padStart(width, '0')

/** "2024-01-02 13:45" in local time, or '—' for a missing date. */
export function formatDateTime(ms, { seconds = false } = {}) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—'
  const d = new Date(ms)
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}${seconds ? `:${pad(d.getSeconds())}` : ''}`
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`
}

/** "2024-01-02" in local time, or '' for a missing date. */
export function formatDate(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Exact byte count with digit grouping: "1,234,567 bytes". */
export function exactBytes(bytes) {
  return `${new Intl.NumberFormat('en-US').format(bytes)} byte${bytes === 1 ? '' : 's'}`
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).toUpperCase().padStart(2, '0'))

/** Bytes as "89 50 4E 47" (or with another separator). */
export function toHex(bytes, separator = ' ') {
  const out = []
  for (let i = 0; i < bytes.length; i++) out.push(HEX[bytes[i]])
  return out.join(separator)
}

/** Lower-case hex string with no separators (for hashes). */
export function hexString(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += HEX[bytes[i]].toLowerCase()
  return out
}

/** A printable character for a byte, or "." for anything else. */
export function printable(byte) {
  return byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '.'
}

/**
 * Classic hex dump lines: "00000010  49 48 44 52 …  IHDR…".
 * `start` is the offset of bytes[0] in the file. Offsets in `marks` are shown as [XX].
 */
export function hexDump(bytes, { start = 0, width = 16, marks = null } = {}) {
  const lines = []
  for (let row = 0; row < bytes.length; row += width) {
    const cells = []
    let text = ''
    for (let i = row; i < row + width; i++) {
      if (i < bytes.length) {
        const cell = HEX[bytes[i]]
        cells.push(marks && marks.has(start + i) ? `[${cell}]` : cell)
        text += printable(bytes[i])
      } else cells.push('  ')
    }
    lines.push(`${(start + row).toString(16).toUpperCase().padStart(8, '0')}  ${cells.join(' ').trimEnd().padEnd(width * 3 - 1)}  ${text}`)
  }
  return lines.join('\n')
}

let crcTable = null

/** CRC-32 (the checksum ZIP files use). Pass the previous result to continue over several chunks. */
export function crc32(bytes, previous = 0) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let c = (previous ^ 0xffffffff) >>> 0
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** SHA-256 of bytes as lower-case hex, using the browser's (or Node's) Web Crypto. */
export async function sha256Hex(data) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data)
  return hexString(new Uint8Array(digest))
}

/** Bytes as Base64 (btoa works in browsers and in Node). */
export function toBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Reads part of a File or Blob as bytes. */
export async function readSlice(file, start, end) {
  return new Uint8Array(await file.slice(start, end).arrayBuffer())
}

/** Lets the page breathe between chunks of long work. */
export function pause() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

/** Shannon entropy in bits per byte (0 = one repeated byte, 8 = evenly random). */
export function entropy(bytes) {
  if (!bytes.length) return 0
  const counts = new Uint32Array(256)
  for (let i = 0; i < bytes.length; i++) counts[bytes[i]]++
  let bits = 0
  for (let i = 0; i < 256; i++) {
    if (!counts[i]) continue
    const p = counts[i] / bytes.length
    bits -= p * Math.log2(p)
  }
  return bits
}

/**
 * A name on one line, in quotes: names with line breaks, quotes or invisible
 * characters are written with JSON escapes, so no name can pass for another.
 */
export function quotedName(name) {
  // JSON.stringify escapes quotes, backslashes and C0 controls; these are escaped too.
  return JSON.stringify(String(name)).replace(/[\u007f-\u009f\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

// Cells starting with these characters run as formulas when a CSV is opened in a spreadsheet.
const FORMULA_START = /^[=+\-@\t\r]/

/** One CSV field: quoted when needed; formula-like text gets a leading apostrophe. */
export function csvField(value) {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (typeof value !== 'number' && FORMULA_START.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * Rows of values to CSV text (CRLF line ends, as RFC 4180 and Excel expect).
 * `bom` starts it with a UTF-8 byte order mark: without one, Excel on Windows reads
 * accented and non-Latin characters wrongly. Numbers and Google Sheets accept it.
 */
export function toCsv(rows, { bom = false } = {}) {
  return (bom ? '\uFEFF' : '') + rows.map(row => row.map(csvField).join(',')).join('\r\n') + '\r\n'
}

// File kinds by extension, for overviews ("Images", "Video", …).
const KIND_EXTENSIONS = {
  Images: 'jpg jpeg jpe jfif png gif webp bmp dib tif tiff heic heif hif avif svg ico icns psd psb ai eps raw cr2 cr3 nef nrw arw srf sr2 dng orf rw2 raf pef srw x3f jxl jp2 exr hdr tga xcf qoi dds',
  Video: 'mp4 m4v mov qt mkv webm avi wmv asf flv f4v mpg mpeg m2v mts m2ts ts vob 3gp 3g2 ogv rm rmvb divx',
  Audio: 'mp3 wav wave flac aac m4a m4b ogg oga opus wma aif aiff aifc mid midi amr ape caf au snd mka alac dsf',
  Documents: 'pdf doc docx docm dot dotx odt ott rtf txt text md markdown tex xls xlsx xlsm xlsb ods csv tsv ppt pptx pptm pps ppsx odp key pages numbers epub mobi azw azw3 djvu xps oxps one vsd vsdx pub',
  Archives: 'zip zipx rar 7z tar gz tgz bz2 tbz2 xz txz zst lz4 lz z cab iso img dmg vhd vhdx vmdk wim jar war apk aab ipa deb rpm pkg xar cbz cbr',
  Code: 'js mjs cjs jsx ts tsx json jsonl xml html htm xhtml css scss sass less vue svelte py rb php java kt kts swift go rs c h cc cpp cxx hpp cs fs vb sql sh bash zsh ps1 bat cmd yml yaml toml ini cfg conf env lua pl r dart scala clj ex exs erl hs ml elm groovy gradle ipynb wasm',
  Fonts: 'ttf otf woff woff2 ttc eot fon',
  Programs: 'exe msi dll so dylib app appimage bin com scr sys efi msix appx',
}
const KIND_OF = new Map()
for (const [kind, list] of Object.entries(KIND_EXTENSIONS)) for (const ext of list.split(' ')) KIND_OF.set(ext, kind)

export const FILE_KINDS = [...Object.keys(KIND_EXTENSIONS), 'Other']

/** "Images", "Video", … or "Other" for a file name. */
export function kindOf(name) {
  return KIND_OF.get(extensionOf(name)) || 'Other'
}
