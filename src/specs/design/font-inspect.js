// Font inspector (FileTool spec): reads a TTF, OTF, TTC, WOFF or WOFF2 file
// and lists its names, licence, metrics, OpenType features, variable axes and
// the characters it covers. The font is only read as bytes; it is not
// installed or sent anywhere.
//
// WOFF tables are zlib-compressed and WOFF2 tables Brotli-compressed; both are
// unpacked with the browser's DecompressionStream. Where a browser has no
// Brotli support, a WOFF2 file shows only its table list. Inspection runs on drop,
// so the work a file can cause is capped: what is unpacked (MAX_FONT_BYTES), the
// number of tables, the names decoded and the character-map walk.
import { formatBytes, formatNumber } from '../util.js'

// ── Reading bytes ───────────────────────────────────────────────────────────

const tagAt = (view, offset) => String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3))
const fixed = (view, offset) => view.getInt32(offset) / 65536

class FontError extends Error {}

/** True when this runtime can unpack the given DecompressionStream format. */
export function canDecompress(format) {
  try {
    // eslint-disable-next-line no-new
    new DecompressionStream(format)
    return true
  } catch {
    return false
  }
}

// A compressed font is small on disk but can claim huge tables, and a damaged or hostile file
// can unpack to far more than it says. Everything unpacked is capped (the largest real fonts,
// CJK families, unpack to around 20 MB), and unpacking stops as soon as a table passes the
// size it claims.
export const MAX_FONT_BYTES = 32 * 1024 * 1024
export const MAX_FONT_TABLES = 1024

/** Unpacks with DecompressionStream, stopping with `tooBig()` as soon as the output passes `limit` bytes. */
async function decompress(bytes, format, limit, tooBig) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > limit) throw tooBig()
      chunks.push(value)
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length }
  return out
}

const tooLargeNote = bytes => `This font unpacks to ${formatBytes(bytes)}, more than the ${formatBytes(MAX_FONT_BYTES)} this tool reads, so only its list of tables is shown.`

// The 63 known table tags of WOFF2, by index (WOFF2 spec, table directory).
const WOFF2_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT',
  'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH',
  'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar',
  'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
]

function readBase128(view, state) {
  let value = 0
  for (let i = 0; i < 5; i++) {
    const byte = view.getUint8(state.pos++)
    if (i === 0 && byte === 0x80) throw new FontError('bad number in the WOFF2 table directory')
    if (value & 0xfe000000) throw new FontError('number too large in the WOFF2 table directory')
    value = (value << 7) | (byte & 0x7f)
    if (!(byte & 0x80)) return value >>> 0
  }
  throw new FontError('number too long in the WOFF2 table directory')
}

function sfntTables(view, start = 0) {
  const numTables = view.getUint16(start + 4)
  const tables = new Map()
  for (let i = 0; i < numTables; i++) {
    const at = start + 12 + i * 16
    const tag = tagAt(view, at)
    const offset = view.getUint32(at + 8)
    const length = view.getUint32(at + 12)
    if (offset + length > view.byteLength) throw new FontError(`the "${tag}" table runs past the end of the file`)
    tables.set(tag, { length, view: new DataView(view.buffer, view.byteOffset + offset, length) })
  }
  return tables
}

const FLAVORS = { 0x00010000: 'TrueType', 0x74727565: 'TrueType', 0x4f54544f: 'OpenType (CFF)', 0x74746366: 'Collection' }

/**
 * Unwraps a font file into its tables:
 * { format, flavor, tables: Map(tag → { length, view }), fonts, compressed, note }.
 * `brotli` optionally replaces the built-in Brotli decompression (a function
 * from bytes to bytes), or is false to act as if there were none (for tests).
 */
export async function readFontFile(buffer, { brotli } = {}) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  if (bytes.length < 12) throw new FontError('the file is too short to be a font')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const signature = tagAt(view, 0)
  const sig = view.getUint32(0)

  if (signature === 'wOFF') {
    const flavor = FLAVORS[view.getUint32(4)] || 'Unknown'
    const numTables = view.getUint16(12)
    if (numTables > MAX_FONT_TABLES) throw new FontError(`the font lists ${numTables} tables, more than the ${MAX_FONT_TABLES} this tool reads`)
    if (44 + numTables * 20 > bytes.length) throw new FontError('the table directory runs past the end of the file')
    const entries = []
    let unpacked = 0
    for (let i = 0; i < numTables; i++) {
      const at = 44 + i * 20
      const entry = { tag: tagAt(view, at), offset: view.getUint32(at + 4), compLength: view.getUint32(at + 8), origLength: view.getUint32(at + 12) }
      if (entry.offset + entry.compLength > bytes.length) throw new FontError(`the "${entry.tag}" table runs past the end of the file`)
      entries.push(entry)
      unpacked += entry.origLength
    }
    // Tables may not share bytes (WOFF requires it, and browsers refuse fonts that break it):
    // otherwise one small compressed block could be unpacked again for every table that points at it.
    const byOffset = entries.filter(e => e.compLength > 0).sort((a, b) => a.offset - b.offset)
    for (let i = 1; i < byOffset.length; i++) {
      const prev = byOffset[i - 1]
      if (byOffset[i].offset < prev.offset + prev.compLength) throw new FontError(`the "${byOffset[i].tag}" and "${prev.tag}" tables overlap`)
    }
    if (unpacked > MAX_FONT_BYTES) {
      return {
        format: 'WOFF', flavor, tables: new Map(entries.map(e => [e.tag, { length: e.origLength, view: null }])), fonts: 1, compressed: bytes.length,
        note: tooLargeNote(unpacked),
      }
    }
    const tables = new Map()
    for (const { tag, offset, compLength, origLength } of entries) {
      let data = bytes.subarray(offset, offset + compLength)
      if (compLength < origLength) {
        data = await decompress(data, 'deflate', origLength, () => new FontError(`the "${tag}" table unpacks to more than its stated size`))
      }
      if (data.length !== origLength) throw new FontError(`the "${tag}" table did not unpack to its stated size`)
      tables.set(tag, { length: origLength, view: new DataView(data.buffer, data.byteOffset, data.byteLength) })
    }
    return { format: 'WOFF', flavor, tables, fonts: 1, compressed: bytes.length }
  }

  if (signature === 'wOF2') {
    const flavorCode = view.getUint32(4)
    if (flavorCode === 0x74746366) throw new FontError('WOFF2 font collections are not supported')
    const flavor = FLAVORS[flavorCode] || 'Unknown'
    const numTables = view.getUint16(12)
    if (numTables > MAX_FONT_TABLES) throw new FontError(`the font lists ${numTables} tables, more than the ${MAX_FONT_TABLES} this tool reads`)
    const totalCompressed = view.getUint32(20)
    const state = { pos: 48 }
    const directory = []
    for (let i = 0; i < numTables; i++) {
      const flags = view.getUint8(state.pos++)
      const index = flags & 0x3f
      const version = (flags >> 6) & 3
      let tag
      if (index === 63) { tag = tagAt(view, state.pos); state.pos += 4 } else tag = WOFF2_TAGS[index]
      if (!tag) throw new FontError('unknown table in the WOFF2 directory')
      const origLength = readBase128(view, state)
      const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0
      const length = transformed ? readBase128(view, state) : origLength
      directory.push({ tag, origLength, length, transformed })
    }
    const compressedData = bytes.subarray(state.pos, state.pos + totalCompressed)
    const listOnly = note => ({
      format: 'WOFF2', flavor, tables: new Map(directory.map(d => [d.tag, { length: d.origLength, view: null }])), fonts: 1, compressed: bytes.length, note,
    })
    // The stream holds the tables one after another; a little slack allows for padding.
    const expected = directory.reduce((sum, d) => sum + d.length, 0)
    if (expected > MAX_FONT_BYTES) return listOnly(tooLargeNote(expected))
    const limit = Math.min(MAX_FONT_BYTES, expected + 4 * directory.length)
    const overflow = () => new FontError('the WOFF2 data unpacks to more than its table directory says')
    const unpack = brotli === false ? null : brotli || (canDecompress('brotli') ? data => decompress(data, 'brotli', limit, overflow) : null)
    if (!unpack) {
      return listOnly('This browser cannot unpack WOFF2 (it has no built-in Brotli decompression), so only the list of tables is shown. A TTF, OTF or WOFF copy of the font can be read in full.')
    }
    const data = await unpack(compressedData, limit)
    if (data.length > limit) throw overflow()
    const tables = new Map()
    let offset = 0
    for (const d of directory) {
      if (offset + d.length > data.length) throw new FontError('the WOFF2 data is shorter than its table directory says')
      // glyf, loca and hmtx may be stored transformed; they are not read here.
      tables.set(d.tag, { length: d.origLength, view: d.transformed ? null : new DataView(data.buffer, data.byteOffset + offset, d.length) })
      offset += d.length
    }
    return { format: 'WOFF2', flavor, tables, fonts: 1, compressed: bytes.length }
  }

  if (signature === 'ttcf') {
    const fonts = view.getUint32(8)
    if (!fonts) throw new FontError('the collection has no fonts')
    const first = view.getUint32(12)
    const inner = view.getUint32(first)
    return { format: 'TTC (font collection)', flavor: FLAVORS[inner] || 'Unknown', tables: sfntTables(view, first), fonts }
  }

  if (sig === 0x00010000 || signature === 'true' || signature === 'OTTO') {
    return { format: signature === 'OTTO' ? 'OTF' : 'TTF', flavor: FLAVORS[sig], tables: sfntTables(view), fonts: 1 }
  }
  throw new FontError('this is not a font file Filezard can read (use TTF, OTF, TTC, WOFF or WOFF2)')
}

// ── Tables ──────────────────────────────────────────────────────────────────

// Mac OS Roman, bytes 0x80–0xFF, as code points (for old Macintosh name records).
const MAC_ROMAN = [
  0xc4, 0xc5, 0xc7, 0xc9, 0xd1, 0xd6, 0xdc, 0xe1, 0xe0, 0xe2, 0xe4, 0xe3, 0xe5, 0xe7, 0xe9, 0xe8,
  0xea, 0xeb, 0xed, 0xec, 0xee, 0xef, 0xf1, 0xf3, 0xf2, 0xf4, 0xf6, 0xf5, 0xfa, 0xf9, 0xfb, 0xfc,
  0x2020, 0xb0, 0xa2, 0xa3, 0xa7, 0x2022, 0xb6, 0xdf, 0xae, 0xa9, 0x2122, 0xb4, 0xa8, 0x2260, 0xc6, 0xd8,
  0x221e, 0xb1, 0x2264, 0x2265, 0xa5, 0xb5, 0x2202, 0x2211, 0x220f, 0x3c0, 0x222b, 0xaa, 0xba, 0x3a9, 0xe6, 0xf8,
  0xbf, 0xa1, 0xac, 0x221a, 0x192, 0x2248, 0x2206, 0xab, 0xbb, 0x2026, 0xa0, 0xc0, 0xc3, 0xd5, 0x152, 0x153,
  0x2013, 0x2014, 0x201c, 0x201d, 0x2018, 0x2019, 0xf7, 0x25ca, 0xff, 0x178, 0x2044, 0x20ac, 0x2039, 0x203a, 0xfb01, 0xfb02,
  0x2021, 0xb7, 0x201a, 0x201e, 0x2030, 0xc2, 0xca, 0xc1, 0xcb, 0xc8, 0xcd, 0xce, 0xcf, 0xcc, 0xd3, 0xd4,
  0xf8ff, 0xd2, 0xda, 0xdb, 0xd9, 0x131, 0x2c6, 0x2dc, 0xaf, 0x2d8, 0x2d9, 0x2da, 0xb8, 0x2dd, 0x2db, 0x2c7,
]

function decodeName(view, offset, length, platform) {
  if (platform === 1) {
    let out = ''
    for (let i = 0; i < length; i++) {
      const b = view.getUint8(offset + i)
      out += String.fromCodePoint(b < 0x80 ? b : MAC_ROMAN[b - 0x80])
    }
    return out
  }
  let out = ''
  for (let i = 0; i + 1 < length; i += 2) out += String.fromCharCode(view.getUint16(offset + i))
  return out
}

export const NAME_IDS = {
  0: 'Copyright', 1: 'Family', 2: 'Style', 3: 'Unique ID', 4: 'Full name', 5: 'Version', 6: 'PostScript name',
  7: 'Trademark', 8: 'Manufacturer', 9: 'Designer', 10: 'Description', 11: 'Vendor website', 12: 'Designer website',
  13: 'Licence', 14: 'Licence URL', 16: 'Typographic family', 17: 'Typographic style', 19: 'Sample text',
}

// Name strings may overlap, so a small table can describe thousands of long names that all
// point at the same bytes. Each name is cut at MAX_NAME_CHARS and decoding stops at
// MAX_NAMES_CHARS in all (real fonts use a few thousand characters).
const MAX_NAME_CHARS = 16_000
const MAX_NAMES_CHARS = 1_000_000

/** Name records, best English record per name ID: Map(nameID → text). */
export function readNames(view) {
  const count = view.getUint16(2)
  const stringOffset = view.getUint16(4)
  const best = new Map()
  const score = (platform, encoding, language) => {
    if (platform === 3 && (encoding === 1 || encoding === 10)) return language === 0x409 ? 6 : (language & 0xff) === 0x09 ? 5 : 3
    if (platform === 0) return 4
    if (platform === 3 && encoding === 0) return 2
    if (platform === 1 && encoding === 0) return language === 0 ? 1.5 : 0.5
    return 0
  }
  // Pick the best record for each name first, then decode only those.
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12
    const platform = view.getUint16(at)
    const encoding = view.getUint16(at + 2)
    const language = view.getUint16(at + 4)
    const nameId = view.getUint16(at + 6)
    const length = view.getUint16(at + 8)
    const offset = view.getUint16(at + 10)
    const s = score(platform, encoding, language)
    if (!s || stringOffset + offset + length > view.byteLength) continue
    if (!best.has(nameId) || best.get(nameId).score < s) best.set(nameId, { score: s, offset: stringOffset + offset, length, platform })
  }
  const names = new Map()
  let budget = MAX_NAMES_CHARS
  for (const [id, record] of best) {
    if (budget <= 0) break
    const bytesPerChar = record.platform === 1 ? 1 : 2
    const chars = Math.min(record.length / bytesPerChar, MAX_NAME_CHARS, budget)
    const text = decodeName(view, record.offset, Math.floor(chars) * bytesPerChar, record.platform).replace(/\0/g, '')
    names.set(id, chars < record.length / bytesPerChar ? `${text}…` : text)
    budget -= chars
  }
  return names
}

/** Code point ranges the font maps to a glyph: [[first, last], …] sorted. */
export function readCmapRanges(view) {
  const numTables = view.getUint16(2)
  const subtables = []
  for (let i = 0; i < numTables; i++) {
    const at = 4 + i * 8
    const platform = view.getUint16(at)
    const encoding = view.getUint16(at + 2)
    const offset = view.getUint32(at + 4)
    if (offset + 2 > view.byteLength) continue
    subtables.push({ platform, encoding, offset, format: view.getUint16(offset) })
  }
  const rank = s => {
    if (s.format === 12 && (s.platform === 0 || (s.platform === 3 && s.encoding === 10))) return 5
    if (s.format === 4 && (s.platform === 0 || (s.platform === 3 && s.encoding === 1))) return 4
    if (s.format === 4 && s.platform === 3 && s.encoding === 0) return 3
    if (s.format === 12 || s.format === 4) return 2
    return 0
  }
  const chosen = subtables.filter(rank).sort((a, b) => rank(b) - rank(a))[0]
  if (!chosen) return []
  const ranges = []
  const push = (first, last) => {
    const prev = ranges[ranges.length - 1]
    if (prev && first <= prev[1] + 1) prev[1] = Math.max(prev[1], last)
    else ranges.push([first, last])
  }
  const o = chosen.offset
  if (chosen.format === 12) {
    const groups = view.getUint32(o + 12)
    const list = []
    for (let g = 0; g < groups; g++) {
      const at = o + 16 + g * 12
      const first = view.getUint32(at)
      const last = Math.min(view.getUint32(at + 4), 0x10ffff)
      if (last >= first) list.push([first, last])
    }
    list.sort((a, b) => a[0] - b[0]).forEach(([a, b]) => push(a, b))
    return ranges
  }
  const segCount = view.getUint16(o + 6) / 2
  const ends = o + 14
  const starts = ends + segCount * 2 + 2
  const deltas = starts + segCount * 2
  const rangeOffsets = deltas + segCount * 2
  // Segments come in order of their end and do not overlap, so each code point is looked at
  // once: `next` skips what earlier segments covered. A damaged or hostile table that repeats
  // a full range in every segment would otherwise cost segments × 65,535 steps.
  let next = 0
  for (let s = 0; s < segCount; s++) {
    const end = view.getUint16(ends + s * 2)
    const start = view.getUint16(starts + s * 2)
    const delta = view.getUint16(deltas + s * 2)
    const rangeOffset = view.getUint16(rangeOffsets + s * 2)
    const from = Math.max(start, next)
    if (end >= next) next = end + 1
    for (let c = from; c <= end && c !== 0xffff; c++) {
      let glyph
      if (rangeOffset === 0) glyph = (c + delta) & 0xffff
      else {
        const at = rangeOffsets + s * 2 + rangeOffset + (c - start) * 2
        const raw = at + 2 <= view.byteLength ? view.getUint16(at) : 0
        glyph = raw === 0 ? 0 : (raw + delta) & 0xffff
      }
      if (glyph !== 0) push(c, c)
    }
  }
  return ranges
}

/** Unique OpenType feature tags in a GSUB or GPOS table. */
export function readFeatureTags(view) {
  const listOffset = view.getUint16(6)
  if (!listOffset) return []
  const count = view.getUint16(listOffset)
  const tags = new Set()
  for (let i = 0; i < count; i++) tags.add(tagAt(view, listOffset + 2 + i * 6))
  return [...tags].sort()
}

/** Variable font axes: [{ tag, min, default, max, nameId }]. */
export function readAxes(view) {
  const axesOffset = view.getUint16(4)
  const count = view.getUint16(8)
  const size = view.getUint16(10)
  const instances = view.getUint16(12)
  const axes = []
  for (let i = 0; i < count; i++) {
    const at = axesOffset + i * size
    axes.push({ tag: tagAt(view, at), min: fixed(view, at + 4), default: fixed(view, at + 8), max: fixed(view, at + 12), nameId: view.getUint16(at + 18) })
  }
  return { axes, instances }
}

const longDate = (view, offset) => {
  const seconds = Number(view.getBigInt64(offset))
  const ms = Date.UTC(1904, 0, 1) + seconds * 1000
  return Number.isFinite(ms) && seconds > 0 ? new Date(ms) : null
}

// ── Coverage ────────────────────────────────────────────────────────────────

export const UNICODE_BLOCKS = [
  ['Basic Latin', 0x20, 0x7e], ['Latin-1 Supplement', 0xa0, 0xff], ['Latin Extended-A', 0x100, 0x17f], ['Latin Extended-B', 0x180, 0x24f],
  ['IPA Extensions', 0x250, 0x2af], ['Greek and Coptic', 0x370, 0x3ff], ['Cyrillic', 0x400, 0x4ff], ['Armenian', 0x530, 0x58f],
  ['Hebrew', 0x590, 0x5ff], ['Arabic', 0x600, 0x6ff], ['Devanagari', 0x900, 0x97f], ['Bengali', 0x980, 0x9ff], ['Tamil', 0xb80, 0xbff],
  ['Thai', 0xe00, 0xe7f], ['Georgian', 0x10a0, 0x10ff], ['Latin Extended Additional (Vietnamese)', 0x1e00, 0x1eff], ['Greek Extended', 0x1f00, 0x1fff],
  ['General Punctuation', 0x2000, 0x206f], ['Currency Symbols', 0x20a0, 0x20cf], ['Letterlike Symbols', 0x2100, 0x214f], ['Number Forms', 0x2150, 0x218f],
  ['Arrows', 0x2190, 0x21ff], ['Mathematical Operators', 0x2200, 0x22ff], ['Box Drawing', 0x2500, 0x257f], ['Geometric Shapes', 0x25a0, 0x25ff],
  ['Miscellaneous Symbols', 0x2600, 0x26ff], ['Dingbats', 0x2700, 0x27bf], ['CJK Symbols and Punctuation', 0x3000, 0x303f], ['Hiragana', 0x3040, 0x309f],
  ['Katakana', 0x30a0, 0x30ff], ['CJK Unified Ideographs', 0x4e00, 0x9fff], ['Hangul Syllables', 0xac00, 0xd7af], ['Private Use Area', 0xe000, 0xf8ff],
  ['Alphabetic Presentation Forms (ligatures)', 0xfb00, 0xfb4f], ['Emoji and pictographs', 0x1f300, 0x1faff],
]

/** Characters mapped in each Unicode block: [{ block, count, size }] for blocks with any. */
export function blockCoverage(ranges) {
  const out = []
  for (const [block, first, last] of UNICODE_BLOCKS) {
    let count = 0
    for (const [a, b] of ranges) {
      const lo = Math.max(a, first)
      const hi = Math.min(b, last)
      if (hi >= lo) count += hi - lo + 1
    }
    if (count) out.push({ block, count, size: last - first + 1 })
  }
  return out
}

const countRanges = ranges => ranges.reduce((sum, [a, b]) => sum + b - a + 1, 0)

// ── Report ──────────────────────────────────────────────────────────────────

const WEIGHTS = { 100: 'Thin', 200: 'Extra Light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi Bold', 700: 'Bold', 800: 'Extra Bold', 900: 'Black' }
const WIDTHS = ['', 'Ultra-condensed', 'Extra-condensed', 'Condensed', 'Semi-condensed', 'Normal', 'Semi-expanded', 'Expanded', 'Extra-expanded', 'Ultra-expanded']

/** What the OS/2 fsType embedding bits allow. */
export function embeddingRights(fsType) {
  const usage = fsType & 0xf
  let text = usage === 0 ? 'Installable: may be embedded and installed'
    : usage & 8 ? 'Editable: may be embedded in documents that are edited'
      : usage & 4 ? 'Preview and print: may be embedded read-only'
        : usage & 2 ? 'Restricted: must not be embedded without permission'
          : 'Unknown setting'
  if (fsType & 0x100) text += '; no subsetting'
  if (fsType & 0x200) text += '; bitmap embedding only'
  return text
}

const FEATURE_NAMES = {
  liga: 'standard ligatures', dlig: 'discretionary ligatures', kern: 'kerning', smcp: 'small caps', c2sc: 'caps to small caps',
  onum: 'old-style figures', lnum: 'lining figures', tnum: 'tabular figures', pnum: 'proportional figures', frac: 'fractions',
  sups: 'superscript', subs: 'subscript', zero: 'slashed zero', case: 'case-sensitive forms', calt: 'contextual alternates',
  swsh: 'swashes', salt: 'stylistic alternates', ordn: 'ordinals', mark: 'mark positioning', mkmk: 'mark-to-mark', locl: 'localised forms',
  ccmp: 'glyph composition', aalt: 'access all alternates', rlig: 'required ligatures', init: 'initial forms', medi: 'medial forms',
  fina: 'final forms', isol: 'isolated forms', cpsp: 'capital spacing', sinf: 'scientific inferiors', numr: 'numerators', dnom: 'denominators',
}
const describeFeature = tag => (FEATURE_NAMES[tag] ? `${tag} (${FEATURE_NAMES[tag]})` : /^ss\d\d$/.test(tag) ? `${tag} (stylistic set)` : /^cv\d\d$/.test(tag) ? `${tag} (character variant)` : tag)

const MAX_AXES_SHOWN = 64

/** Reads a font file's bytes and returns { stats, table, text, note } or { error }. */
export async function inspectFont(buffer, { brotli, fileName = '' } = {}) {
  let file
  try {
    file = await readFontFile(buffer, { brotli })
  } catch (e) {
    return { error: e instanceof FontError ? `Could not read ${fileName || 'the file'}: ${e.message}.` : `Could not read ${fileName || 'the file'}: the font data is damaged or incomplete.` }
  }
  try {
    const t = tag => file.tables.get(tag)?.view || null
    // Listed but not unpacked (WOFF2 without Brotli): its contents are unknown, not absent.
    const unread = tag => file.tables.has(tag) && !t(tag)
    const rows = []
    const add = (label, value) => { if (value !== undefined && value !== null && value !== '') rows.push([label, String(value)]) }
    // Each table is read on its own, so one damaged table drops its rows, not the report.
    const damaged = []
    const section = (tag, read) => {
      if (!t(tag)) return
      try {
        read(t(tag))
      } catch {
        damaged.push(tag.trim())
      }
    }

    let names = new Map()
    section('name', view => { names = readNames(view) })
    for (const [id, label] of Object.entries(NAME_IDS)) add(label, names.get(Number(id)))

    section('head', head => {
      add('Font revision', fixed(head, 4).toFixed(3))
      add('Units per em', head.getUint16(18))
      const created = longDate(head, 20)
      const modified = longDate(head, 28)
      if (created) add('Created', created.toISOString().slice(0, 10))
      if (modified) add('Modified', modified.toISOString().slice(0, 10))
      add('Bounding box', `${head.getInt16(36)}, ${head.getInt16(38)} to ${head.getInt16(40)}, ${head.getInt16(42)}`)
    })
    let weight = null
    section('OS/2', os2 => {
      weight = os2.getUint16(4)
      add('Weight class', `${weight}${WEIGHTS[weight] ? ` (${WEIGHTS[weight]})` : ''}`)
      add('Width class', `${os2.getUint16(6)}${WIDTHS[os2.getUint16(6)] ? ` (${WIDTHS[os2.getUint16(6)]})` : ''}`)
      add('Embedding', embeddingRights(os2.getUint16(8)))
      if (os2.byteLength >= 62) add('Vendor ID', tagAt(os2, 58).trim())
      if (os2.byteLength >= 78) {
        add('Ascender / descender / line gap (typo)', `${os2.getInt16(68)} / ${os2.getInt16(70)} / ${os2.getInt16(72)}`)
        add('Windows ascent / descent', `${os2.getUint16(74)} / ${os2.getUint16(76)}`)
      }
      if (os2.getUint16(0) >= 2 && os2.byteLength >= 90) {
        add('x-height', os2.getInt16(86))
        add('Cap height', os2.getInt16(88))
      }
    })
    section('hhea', hhea => add('Ascender / descender / line gap (hhea)', `${hhea.getInt16(4)} / ${hhea.getInt16(6)} / ${hhea.getInt16(8)}`))
    section('post', post => {
      add('Italic angle', `${fixed(post, 4)}°`)
      add('Underline position / thickness', `${post.getInt16(8)} / ${post.getInt16(10)}`)
      add('Monospaced', post.getUint32(12) ? 'Yes' : 'No')
    })

    const outlines = file.tables.has('CFF2') ? 'CFF2 (PostScript, variable)' : file.tables.has('CFF ') ? 'CFF (PostScript)' : file.tables.has('glyf') ? 'TrueType' : 'None (bitmap or colour only)'
    add('Outlines', outlines)
    const colour = ['COLR', 'SVG ', 'CBDT', 'sbix'].filter(tag => file.tables.has(tag)).map(tag => tag.trim())
    add('Colour glyphs', colour.length ? colour.join(', ') : 'No')

    let axes = []
    // Real fonts have a handful of axes; a damaged table can list thousands that all reuse one long name.
    const axisName = id => {
      const name = names.get(id)
      return name ? ` ${name.length > 100 ? `${name.slice(0, 100)}…` : name}` : ''
    }
    const more = (list, max) => (list.length > max ? `; and ${formatNumber(list.length - max)} more` : '')
    section('fvar', view => {
      const fvar = readAxes(view)
      axes = fvar.axes
      add('Variable axes', axes.slice(0, MAX_AXES_SHOWN).map(a => `${a.tag} ${a.min}–${a.max} (default ${a.default})${axisName(a.nameId)}`).join('; ') + more(axes, MAX_AXES_SHOWN))
      add('Named instances', fvar.instances)
    })
    const features = new Set()
    for (const tag of ['GSUB', 'GPOS']) section(tag, view => readFeatureTags(view).forEach(f => features.add(f)))
    if (file.tables.has('kern')) features.add('kern')
    add('OpenType features', features.size ? [...features].sort().map(describeFeature).join(', ') : ['GSUB', 'GPOS'].some(unread) ? '—' : 'None')

    let ranges = []
    section('cmap', view => { ranges = readCmapRanges(view) })
    const characters = countRanges(ranges)
    const coverage = blockCoverage(ranges)
    add('Writing systems and symbols', coverage.map(c => `${c.block} ${formatNumber(c.count)}`).join('; '))
    add('Tables', [...file.tables].map(([tag, info]) => `${tag.trim()} ${formatBytes(info.length)}`).join(', '))
    if (file.fonts > 1) add('Fonts in the collection', `${file.fonts} (showing the first)`)
    let glyphs = '—'
    section('maxp', maxp => { glyphs = formatNumber(maxp.getUint16(4)) })
    if (damaged.length) add('Damaged tables', `${damaged.join(', ')} (skipped)`)

    let sample = ''
    let capped = false
    for (const [a, b] of ranges) {
      for (let c = a; c <= b && sample.length < 4000; c++) {
        const ch = String.fromCodePoint(c)
        if (!/[\p{C}\p{Z}]/u.test(ch)) sample += ch
      }
      if (sample.length >= 4000) { capped = true; break }
    }

    const family = names.get(16) || names.get(1)
    const style = names.get(17) || names.get(2)
    return {
      stats: [
        { label: 'Family', value: family || '—' },
        { label: 'Style', value: style || '—' },
        { label: 'Format', value: `${file.format}${file.flavor && !file.format.startsWith(file.flavor) ? ` · ${file.flavor}` : ''}` },
        { label: 'Glyphs', value: glyphs },
        { label: 'Characters', value: t('cmap') ? formatNumber(characters) : '—' },
        { label: 'Weight', value: weight ? String(weight) : '—' },
        { label: 'Variable', value: axes.length ? axes.slice(0, MAX_AXES_SHOWN).map(a => a.tag).join(', ') + (axes.length > MAX_AXES_SHOWN ? ', …' : '') : unread('fvar') ? '—' : 'No' },
      ],
      table: { columns: ['Property', 'Value'], rows },
      text: sample || undefined,
      // A big font (CJK) has tens of thousands: say the box holds only the first ones.
      textLabel: capped ? `The first ${formatNumber([...sample].length)} characters in this font (copy them to test)` : 'Characters in this font (copy them to test)',
      note: file.note,
    }
  } catch (e) {
    return { error: `Could not read ${fileName || 'the file'}: the font data is damaged or incomplete.` }
  }
}

export const fontInspector = {
  accept: '.ttf,.otf,.ttc,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,application/font-woff',
  dropLabel: 'Drop a font file (TTF, OTF, WOFF or WOFF2)',
  auto: true,
  notes: `The font is only read, on this device. A WOFF or WOFF2 font that unpacks to more than ${formatBytes(MAX_FONT_BYTES)} shows only its list of tables.`,
  async run(files, options, { progress } = {}) {
    const file = files[0]
    if (!file) return { error: 'Add a font file.' }
    progress?.(0.2, `Reading ${file.name}`)
    const result = await inspectFont(await file.arrayBuffer(), { fileName: file.name })
    progress?.(1, 'Done')
    if (result.error) return result
    return { ...result, stats: [{ label: 'File size', value: formatBytes(file.size) }, ...result.stats] }
  },
}
