// Low-level PDF reading with pdf-lib, shared by the pdf-convert inspectors and the
// metadata remover. DOM-free: everything here also runs in Node tests.
//
// pdf-lib cannot read encrypted files (their object streams are encrypted too), so an
// encrypted file is first decrypted in memory with qpdf when it opens without a password
// (files that only restrict printing or copying). Files that need a password are refused.
import {
  PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString, PDFNumber, PDFBool, PDFNull,
  PDFRawStream, PDFStream, decodePDFRawStream,
} from 'pdf-lib'
import { decryptBytes, isPasswordError, PdfReadError, NEEDS_PASSWORD_MESSAGE, plainMessage } from './pdf-convert-engines.js'

export { PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString, PDFNumber, PDFBool, PDFNull, PDFRawStream, PDFStream }

const latin1 = bytes => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return out
}

/** The bytes as a Latin-1 string (one character per byte), for searching file structure. */
export const bytesToLatin1 = latin1

/** Files above this size are refused by the pdf-lib based tools (they would not fit in a browser tab's memory). */
export const MAX_READ_BYTES = 400 * 1024 * 1024
export const TOO_LARGE_MESSAGE = 'This PDF is larger than 400 MB, which is more than this tool can read in a browser tab.'

/**
 * Every match of a global regular expression in the bytes read as Latin-1, scanned in pieces so a
 * large file never becomes one huge string. Matches must be shorter than `overlap`.
 * Returns [{ index, match }].
 */
export function scanBytes(bytes, regex, { chunk = 8 * 1024 * 1024, overlap = 4096 } = {}) {
  const out = []
  for (let start = 0; start < bytes.length; start += chunk) {
    const end = Math.min(bytes.length, start + chunk + overlap)
    const text = latin1(bytes.subarray(start, end))
    for (const m of text.matchAll(regex)) {
      // A match starting in the overlap is found again (whole) in the next piece.
      if (m.index >= chunk && end < bytes.length) continue
      out.push({ index: start + m.index, match: m })
    }
    if (end >= bytes.length) break
  }
  return out
}

/** The version in the file header ("%PDF-1.7"), or null. */
export function headerVersion(bytes) {
  const head = latin1(bytes.subarray(0, Math.min(bytes.length, 1024)))
  return head.match(/%PDF-(\d+\.\d+)/)?.[1] || null
}

/**
 * Finds the encryption dictionary by reading the file's bytes, without decrypting anything.
 * Returns null for unencrypted files, else { filter, V, R, P, length, method }.
 */
export function readEncryptionInfo(bytes) {
  const matches = scanBytes(bytes, /\/Encrypt\s*(?:(\d+)\s+(\d+)\s+R|<<)/g)
  if (!matches.length) return null
  // The last one belongs to the newest trailer.
  const { index, match: m } = matches[matches.length - 1]
  let dict = ''
  if (m[1]) {
    const objects = scanBytes(bytes, new RegExp(`(?:^|[^0-9])${m[1]}\\s+${m[2]}\\s+obj\\b`, 'g'))
    const at = objects.length ? objects[objects.length - 1].index : -1
    if (at < 0) return { filter: null, V: null, R: null, P: null, length: null, method: 'Unknown' }
    const text = latin1(bytes.subarray(at, Math.min(bytes.length, at + 8192)))
    const end = text.indexOf('endobj')
    dict = text.slice(0, end > 0 ? end : 4000)
  } else {
    dict = latin1(bytes.subarray(index, Math.min(bytes.length, index + 4000)))
  }
  const num = key => {
    const v = dict.match(new RegExp(`/${key}\\s+(-?\\d+)`))?.[1]
    return v === undefined ? null : Number(v)
  }
  const filter = dict.match(/\/Filter\s*\/(\w+)/)?.[1] || null
  const cfm = dict.match(/\/CFM\s*\/(\w+)/)?.[1] || null
  const V = num('V')
  const R = num('R')
  const length = num('Length')
  let method = 'Unknown'
  if (filter && filter !== 'Standard') method = `${filter} (not password based)`
  else if (cfm === 'AESV3' || V === 5) method = 'AES-256'
  else if (cfm === 'AESV2') method = 'AES-128'
  else if (V === 4 && cfm === 'V2') method = 'RC4 128-bit'
  else if (V === 1 || (V === null && R === 2)) method = 'RC4 40-bit'
  else if (V === 2 || V === 3) method = `RC4 ${length || 40}-bit`
  return { filter, V, R, P: num('P'), length, method }
}

/**
 * What the /P value of an encryption dictionary allows (PDF 32000 table 22).
 * Bits are counted from 1. `R` is the security handler's revision when known: revision 2
 * (40-bit) files have no bits 9 to 12 (they are reserved, and set), so there bit 4 also
 * governs page changes, bit 6 form filling, and printing is all or nothing.
 */
export function permissionsFromP(P, R) {
  if (typeof P !== 'number') return null
  const bit = n => ((P >>> 0) & (1 << (n - 1))) !== 0
  if (typeof R === 'number' && R < 3) {
    return { print: bit(3) ? 'full' : 'none', modify: bit(4), copy: bit(5), annotate: bit(6), fillForms: bit(6), accessibility: bit(5), assemble: bit(4) }
  }
  return {
    print: bit(3) ? (bit(12) ? 'full' : 'low') : 'none',
    modify: bit(4),
    copy: bit(5),
    annotate: bit(6),
    fillForms: bit(9) || bit(6),
    accessibility: bit(10),
    assemble: bit(11),
  }
}

/**
 * Loads a PDF with pdf-lib for reading its structure.
 * Encrypted files that open without a password are decrypted in memory first (with qpdf).
 * Returns { doc, bytes, encryption } where bytes are the (decrypted) bytes pdf-lib read,
 * and encryption is null or readEncryptionInfo() of the original.
 * Throws PdfReadError with a plain message on failure.
 */
export async function loadPdf(bytes, { updateMetadata = false } = {}) {
  if (!bytes || bytes.length < 8 || !/%PDF-/.test(latin1(bytes.subarray(0, Math.min(bytes.length, 1024))))) {
    throw new PdfReadError('This file is not a PDF.', 'invalid')
  }
  if (bytes.length > MAX_READ_BYTES) throw new PdfReadError(TOO_LARGE_MESSAGE, 'other')
  let encryption = readEncryptionInfo(bytes)
  let source = bytes
  if (encryption) {
    try {
      source = await decryptBytes(bytes)
    } catch (error) {
      if (isPasswordError(error)) throw new PdfReadError(NEEDS_PASSWORD_MESSAGE, 'password')
      // An older revision was encrypted but the current one is not.
      if (error?.name === 'PdfNotEncryptedError') encryption = null
      else throw new PdfReadError(plainMessage(error, 'This encrypted PDF could not be read.'), 'other')
    }
  }
  try {
    const doc = await PDFDocument.load(source, { ignoreEncryption: true, updateMetadata, throwOnInvalidObject: false })
    return { doc, bytes: source, encryption }
  } catch {
    throw new PdfReadError('This PDF could not be read. It may be damaged.', 'invalid')
  }
}

// ── Objects ─────────────────────────────────────────────────────────────────

/** Follows a reference (safely: a broken one gives undefined). */
export function resolve(doc, obj) {
  if (!(obj instanceof PDFRef)) return obj
  try {
    return doc.context.lookup(obj)
  } catch {
    return undefined
  }
}

/** dict.get(key) with the reference followed. */
export function get(doc, dict, key) {
  const d = dict instanceof PDFStream ? dict.dict : dict
  if (!(d instanceof PDFDict)) return undefined
  return resolve(doc, d.get(PDFName.of(key)))
}

/** The dictionary of a dict or a stream. */
export const dictOf = obj => (obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null)

/** A name's text without the slash ("FontFile2"), or null. */
export function nameText(obj) {
  if (!(obj instanceof PDFName)) return null
  try {
    return obj.decodeText()
  } catch {
    return obj.asString().slice(1)
  }
}

/** The text of a PDF string (UTF-16 or PDFDocEncoding), a name or a number; null for anything else. */
export function textOf(obj) {
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    try {
      return obj.decodeText().replace(/\u0000+$/, '')
    } catch {
      return ''
    }
  }
  if (obj instanceof PDFName) return nameText(obj)
  if (obj instanceof PDFNumber) return String(obj.asNumber())
  if (obj instanceof PDFBool) return String(obj.asBoolean())
  return null
}

export function numberOf(obj) {
  return obj instanceof PDFNumber ? obj.asNumber() : null
}

/** Array items with references followed. */
export function arrayItems(doc, obj) {
  const arr = resolve(doc, obj)
  if (!(arr instanceof PDFArray)) return []
  const out = []
  for (let i = 0; i < arr.size(); i++) out.push(resolve(doc, arr.get(i)))
  return out
}

/** Numbers of a rectangle array [x1 y1 x2 y2], normalised so x1 < x2 and y1 < y2; null if not a rectangle. */
export function rectOf(doc, obj) {
  const items = arrayItems(doc, obj).map(numberOf)
  if (items.length !== 4 || items.some(v => v === null || !Number.isFinite(v))) return null
  const [a, b, c, d] = items
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]
}

/** A stable key for an object: "12 0 R" for indirect objects, else a per-object id. */
const directIds = new WeakMap()
let nextDirectId = 1
export function keyOf(ref, obj) {
  if (ref instanceof PDFRef) return ref.toString()
  const target = obj ?? ref
  if (target && typeof target === 'object') {
    if (!directIds.has(target)) directIds.set(target, `direct-${nextDirectId++}`)
    return directIds.get(target)
  }
  return String(target)
}

// ── Dates ───────────────────────────────────────────────────────────────────

/**
 * Formats a PDF date ("D:20240501134500+02'00'") as "2024-05-01 13:45:00 +02:00",
 * keeping the time zone written in the file. Unreadable dates are returned as written.
 */
export function formatPdfDate(value) {
  if (!value) return ''
  const m = String(value).trim().match(/^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?\s*(Z|[+-]\d{2}'?\d{0,2}'?)?/)
  if (!m) return String(value)
  const [, y, mo = '01', d = '01', h, mi, s, zone] = m
  let out = `${y}-${mo}-${d}`
  if (h !== undefined) out += ` ${h}:${mi ?? '00'}:${s ?? '00'}`
  if (zone === 'Z') out += ' UTC'
  else if (zone) {
    const z = zone.replace(/'/g, '')
    out += ` ${z.slice(0, 3)}:${z.slice(3, 5) || '00'}`
  }
  return out
}

// ── Streams ─────────────────────────────────────────────────────────────────

export class StreamTooLargeError extends Error {
  constructor(limit) {
    super(`The data is larger than ${Math.round(limit / 1024 / 1024)} MB once unpacked.`)
    this.name = 'StreamTooLargeError'
  }
}

export class StreamDecodeError extends Error {
  constructor(message) {
    super(message)
    this.name = 'StreamDecodeError'
  }
}

/** Filter names of a stream, in order. */
export function filtersOf(doc, stream) {
  const f = get(doc, stream, 'Filter')
  if (f instanceof PDFName) return [nameText(f)]
  if (f instanceof PDFArray) return arrayItems(doc, f).map(nameText).filter(Boolean)
  return []
}

const DECODABLE = new Set(['FlateDecode', 'Fl', 'LZWDecode', 'LZW', 'ASCIIHexDecode', 'AHx', 'ASCII85Decode', 'A85', 'RunLengthDecode', 'RL'])

async function inflateLimited(data, limit) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))
  const reader = stream.getReader()
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) {
      reader.cancel().catch(() => {})
      throw new StreamTooLargeError(limit)
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

function hasPredictor(doc, stream) {
  const parms = get(doc, stream, 'DecodeParms')
  const list = parms instanceof PDFArray ? arrayItems(doc, parms) : [parms]
  return list.some(p => p instanceof PDFDict && (numberOf(get(doc, p, 'Predictor')) || 1) > 1)
}

/**
 * The decoded bytes of a stream, refusing to unpack more than `limit` bytes
 * (a few bytes of compressed data can expand to gigabytes).
 * Throws StreamDecodeError for image codecs (JPEG, JPEG 2000, JBIG2, fax) and predictors,
 * which these tools do not decode, and StreamTooLargeError past the limit.
 */
export async function decodeStream(doc, stream, { limit = 64 * 1024 * 1024 } = {}) {
  if (!(stream instanceof PDFRawStream)) {
    if (stream instanceof PDFStream && typeof stream.getUnencodedContents === 'function') return stream.getUnencodedContents()
    throw new StreamDecodeError('Not a stream.')
  }
  const filters = filtersOf(doc, stream)
  if (!filters.length) {
    if (stream.contents.length > limit) throw new StreamTooLargeError(limit)
    return stream.contents
  }
  const unsupported = filters.find(f => !DECODABLE.has(f))
  if (unsupported) throw new StreamDecodeError(`${unsupported} data is not unpacked by this tool.`)
  if (hasPredictor(doc, stream)) throw new StreamDecodeError('This data uses a predictor, which this tool does not unpack.')
  // Flate on its own: unpack with the browser's own decoder, which can stop at the limit.
  if (filters.length === 1 && (filters[0] === 'FlateDecode' || filters[0] === 'Fl') && typeof DecompressionStream === 'function') {
    try {
      return await inflateLimited(stream.contents, limit)
    } catch (error) {
      if (error instanceof StreamTooLargeError) throw error
      // Damaged or truncated data: fall back to pdf-lib, which keeps what it can read.
    }
  }
  // Abbreviated names (only legal in inline images) are not understood by pdf-lib.
  const decoded = decodePDFRawStream(stream).decode()
  if (decoded.length > limit) throw new StreamTooLargeError(limit)
  return decoded
}

// ── Walking the document ────────────────────────────────────────────────────

/** The pages with their index; an unreadable page tree gives an empty list. */
export function pagesOf(doc) {
  try {
    return doc.getPages()
  } catch {
    return []
  }
}

/** Decoded content of a page (its content streams joined with spaces). Null when unreadable. */
export async function pageContent(doc, page, { limit } = {}) {
  const contents = page.node.get(PDFName.of('Contents'))
  const target = resolve(doc, contents)
  const streams = target instanceof PDFArray ? arrayItems(doc, target) : [target]
  const parts = []
  let ok = true
  for (const s of streams) {
    if (!(s instanceof PDFStream)) continue
    try {
      parts.push(await decodeStream(doc, s, { limit }))
    } catch {
      ok = false
    }
  }
  const total = parts.reduce((n, p) => n + p.length + 1, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length; out[at++] = 0x0a }
  return { bytes: out, complete: ok }
}

/**
 * Every object reachable from the trailer (Root, Info, Encrypt), as a Set of "n g R" keys.
 * Page objects' /Parent links are followed too, which is harmless: the tree is reachable anyway.
 */
export function reachableRefs(doc, { roots } = {}) {
  const seen = new Set()
  const stack = []
  const trailer = doc.context.trailerInfo
  for (const r of roots || [trailer.Root, trailer.Info, trailer.Encrypt]) if (r) stack.push(r)
  while (stack.length) {
    const item = stack.pop()
    let obj = item
    if (item instanceof PDFRef) {
      const key = item.toString()
      if (seen.has(key)) continue
      seen.add(key)
      obj = resolve(doc, item)
    }
    if (!obj) continue
    if (obj instanceof PDFStream) obj = obj.dict
    if (obj instanceof PDFDict) for (const [, v] of obj.entries()) stack.push(v)
    else if (obj instanceof PDFArray) for (let i = 0; i < obj.size(); i++) stack.push(obj.get(i))
  }
  return seen
}

/** Deletes every indirect object nothing refers to; returns how many were removed. */
export function removeUnreachable(doc) {
  const keep = reachableRefs(doc)
  let removed = 0
  for (const [ref] of doc.context.enumerateIndirectObjects()) {
    if (!keep.has(ref.toString())) {
      doc.context.delete(ref)
      removed++
    }
  }
  return removed
}

/** How many times the file was saved on top of itself (incremental updates), from its %%EOF markers. */
export function revisionCount(bytes) {
  const eofs = scanBytes(bytes, /%%EOF/g).length
  // Linearized files have an extra end-of-file marker after their first page section.
  return Math.max(1, eofs - (isLinearized(bytes) && eofs > 1 ? 1 : 0))
}

/** True when the first object declares the file "linearized" (fast web view). */
export function isLinearized(bytes) {
  return /\/Linearized\s/.test(latin1(bytes.subarray(0, Math.min(bytes.length, 2048))))
}
