// Reading ZIP archives safely (used by Extract ZIP and ZIP File Viewer).
// JSZip parses the archive; this module adds what a browser tool needs on top:
//   - names decoded as UTF-8 or, failing that, the old DOS code page (CP437)
//   - every path made safe: no "../", no absolute paths or drive letters, no
//     characters Windows rejects, no device names like CON
//   - ZIP bomb guards: overlapping entries, impossible compression ratios,
//     size limits, and a hard stop when an entry inflates past its declared size
//   - a CRC-32 check of every extracted file
import JSZip from 'jszip'
import { crc32, formatBytes, basename, dirname, splitName, formatCount, safeSegment, toBase64 } from './files-util.js'
import { freeFileName } from './folder.js'

export { safeSegment }

export const MAX_ARCHIVE_BYTES = 2 * 1024 ** 3 // JSZip holds the whole archive in memory
export const MAX_ENTRIES = 50000
export const MAX_TOTAL_BYTES = 4 * 1024 ** 3 // largest total we extract to a folder
export const MAX_MEMORY_ENTRY_BYTES = 1024 ** 3 // largest single file we unpack into memory
const MAX_DEFLATE_RATIO = 1100 // deflate cannot expand data by more than about 1032:1

// CP437 (the original IBM PC code page) for bytes 0x80–0xFF, used by old ZIP tools for names.
const CP437 = [
  0xc7, 0xfc, 0xe9, 0xe2, 0xe4, 0xe0, 0xe5, 0xe7, 0xea, 0xeb, 0xe8, 0xef, 0xee, 0xec, 0xc4, 0xc5,
  0xc9, 0xe6, 0xc6, 0xf4, 0xf6, 0xf2, 0xfb, 0xf9, 0xff, 0xd6, 0xdc, 0xa2, 0xa3, 0xa5, 0x20a7, 0x192,
  0xe1, 0xed, 0xf3, 0xfa, 0xf1, 0xd1, 0xaa, 0xba, 0xbf, 0x2310, 0xac, 0xbd, 0xbc, 0xa1, 0xab, 0xbb,
  0x2591, 0x2592, 0x2593, 0x2502, 0x2524, 0x2561, 0x2562, 0x2556, 0x2555, 0x2563, 0x2551, 0x2557, 0x255d, 0x255c, 0x255b, 0x2510,
  0x2514, 0x2534, 0x252c, 0x251c, 0x2500, 0x253c, 0x255e, 0x255f, 0x255a, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550, 0x256c, 0x2567,
  0x2568, 0x2564, 0x2565, 0x2559, 0x2558, 0x2552, 0x2553, 0x256b, 0x256a, 0x2518, 0x250c, 0x2588, 0x2584, 0x258c, 0x2590, 0x2580,
  0x3b1, 0xdf, 0x393, 0x3c0, 0x3a3, 0x3c3, 0xb5, 0x3c4, 0x3a6, 0x398, 0x3a9, 0x3b4, 0x221e, 0x3c6, 0x3b5, 0x2229,
  0x2261, 0xb1, 0x2265, 0x2264, 0x2320, 0x2321, 0xf7, 0x2248, 0xb0, 0x2219, 0xb7, 0x221a, 0x207f, 0xb2, 0x25a0, 0xa0,
].map(cp => String.fromCharCode(cp))

/** Entry names without the UTF-8 flag: UTF-8 if they decode cleanly, else CP437. */
export function decodeZipName(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    let out = ''
    for (const b of data) out += b < 0x80 ? String.fromCharCode(b) : CP437[b - 0x80]
    return out
  }
}

/**
 * A path from a ZIP entry name that cannot leave the folder it is extracted into.
 * Returns { path, flags } where flags lists what was changed:
 *   'traversal'  a "../" tried to climb out of the folder (dropped)
 *   'absolute'   a leading "/" or drive letter (dropped)
 *   'renamed'    characters or names that are not allowed were replaced
 */
export function safeEntryPath(name) {
  const flags = new Set()
  const parts = String(name || '').replace(/\\/g, '/').split('/')
  const out = []
  parts.forEach((part, i) => {
    if (part === '' || part === '.') {
      if (i === 0 && parts.length > 1 && part === '') flags.add('absolute')
      return
    }
    if (part === '..') {
      if (out.length) out.pop()
      else flags.add('traversal')
      return
    }
    if (i === 0 && /^[a-z]:$/i.test(part)) { flags.add('absolute'); return }
    const safe = safeSegment(part)
    if (safe !== part) flags.add('renamed')
    out.push(safe)
  })
  return { path: out.join('/'), flags: [...flags] }
}

/** "2024-01-02 13:45" from a ZIP date. ZIP times are wall-clock times; JSZip stores them as UTC fields. */
export function formatZipDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '—'
  const pad = n => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

/** Plain-words message for an error from JSZip. */
export function zipErrorMessage(error) {
  const message = String(error?.message || error)
  if (/encrypted/i.test(message)) return 'This ZIP is password-protected. Encrypted ZIP files cannot be opened here.'
  if (/compression .* unknown/i.test(message)) return 'This ZIP uses a compression method this tool cannot unpack (only Stored and Deflate are supported).'
  if (/end of central directory|corrupted zip|end of data|invalid signature|is this a zip/i.test(message)) return 'This file is not a ZIP archive, or it is damaged.'
  return 'This ZIP could not be read. It may be damaged or use features this tool does not support.'
}

/**
 * How a disk may compare a path: ignoring letter case (Windows, macOS), Unicode
 * normal forms (macOS stores "é" and "e" + accent as one name) and trailing dots
 * and spaces (Windows drops them).
 */
const pathKey = path => path.normalize('NFC').toLowerCase().split('/').map(part => part.replace(/[ .]+$/, '')).join('/')

/** Gives later duplicates of a path a counter: "a.txt", "a (2).txt", comparing paths as a disk may (see pathKey). */
export function uniquePaths(paths) {
  const used = new Set()
  return paths.map(path => {
    if (!used.has(pathKey(path))) { used.add(pathKey(path)); return path }
    const dir = dirname(path)
    const { stem, ext } = splitName(basename(path))
    let n = 2
    let next
    do {
      next = `${dir ? `${dir}/` : ''}${stem} (${n})${ext ? `.${ext}` : ''}`
      n++
    } while (used.has(pathKey(next)))
    used.add(pathKey(next))
    return next
  })
}

/**
 * Opens a ZIP from bytes (Uint8Array, ArrayBuffer or Blob).
 * Returns { zip, entries, folders, comment, size, totalSize, totalCompressed, warnings, blocked }.
 * Each entry: { key, name, path, size, compressedSize, method, date, crc, flags, problem }.
 * `blocked` explains why nothing should be extracted (ZIP bomb signs); listing is still safe.
 */
export async function openZip(data, { maxEntries = MAX_ENTRIES } = {}) {
  const size = data.byteLength ?? data.size ?? 0
  if (size > MAX_ARCHIVE_BYTES) throw new Error(`This ZIP is ${formatBytes(size)}; archives up to ${formatBytes(MAX_ARCHIVE_BYTES)} can be opened in the browser.`)
  let zip
  try {
    zip = await JSZip.loadAsync(data, { decodeFileName: decodeZipName })
  } catch (error) {
    throw new Error(zipErrorMessage(error))
  }
  const files = []
  let folders = 0
  zip.forEach((key, file) => {
    if (file.dir) folders++
    else files.push(file)
  })
  if (files.length > maxEntries) throw new Error(`This ZIP holds ${formatCount(files.length)} files; up to ${formatCount(maxEntries)} can be listed in the browser.`)

  const entries = files.map(file => {
    const info = file._data || {}
    const name = file.unsafeOriginalName || file.name
    const { path, flags } = safeEntryPath(name)
    const method = info.compression?.magic === '\u0000\u0000' ? 'Stored' : 'Deflate'
    const entry = {
      key: file.name,
      name,
      path,
      size: info.uncompressedSize ?? 0,
      compressedSize: info.compressedSize ?? 0,
      method,
      date: file.date instanceof Date ? file.date : null,
      crc: typeof info.crc32 === 'number' ? info.crc32 >>> 0 : undefined, // JSZip keeps it as a signed int
      comment: file.comment || '',
      flags,
      problem: null,
    }
    if (!path) entry.problem = 'Its name is empty after removing unsafe parts.'
    else if (method === 'Stored' && entry.size !== entry.compressedSize) entry.problem = 'Its sizes do not add up, so it may be damaged or a ZIP bomb.'
    else if (entry.size > 0 && entry.compressedSize === 0) entry.problem = 'It claims to hold data but stores none, so it may be damaged or a ZIP bomb.'
    else if (method === 'Deflate' && entry.size / Math.max(1, entry.compressedSize) > MAX_DEFLATE_RATIO) entry.problem = 'It claims to expand more than compression allows: a sign of a ZIP bomb.'
    return entry
  })
  const outPaths = uniquePaths(entries.map(e => e.path || '_'))
  entries.forEach((entry, i) => { entry.outPath = outPaths[i] })

  const totalSize = entries.reduce((sum, e) => sum + e.size, 0)
  const totalCompressed = entries.reduce((sum, e) => sum + e.compressedSize, 0)
  const warnings = []
  let blocked = null
  if (totalCompressed > size) blocked = 'The files in this ZIP overlap each other, a trick used by ZIP bombs. Nothing will be extracted.'
  else if (totalSize > MAX_TOTAL_BYTES) blocked = `This ZIP would expand to ${formatBytes(totalSize)}, more than the ${formatBytes(MAX_TOTAL_BYTES)} this tool extracts at once. You can still save single files.`
  const climbing = entries.filter(e => e.flags.includes('traversal') || e.flags.includes('absolute')).length
  if (climbing) warnings.push(`${formatCount(climbing)} name${climbing === 1 ? '' : 's'} tried to point outside the folder (like “../” or “/”). They are kept inside it.`)
  const renamed = entries.filter(e => e.flags.includes('renamed')).length
  if (renamed) warnings.push(`${formatCount(renamed)} name${renamed === 1 ? '' : 's'} had characters that are not allowed in file names; they were replaced with “_”.`)
  const suspicious = entries.filter(e => e.problem).length
  if (suspicious) warnings.push(`${formatCount(suspicious)} file${suspicious === 1 ? '' : 's'} will not be extracted because ${suspicious === 1 ? 'it looks' : 'they look'} damaged or unsafe.`)
  return { zip, entries, folders, comment: zip.comment || '', size, totalSize, totalCompressed, warnings, blocked }
}

/**
 * Unpacks one entry. Stops as soon as it produces more than its declared size
 * (or `limit`), and checks the CRC-32 at the end.
 *   onChunk(chunk)  optional async sink (for writing to disk); otherwise the bytes are returned
 * Resolves to a Uint8Array (no onChunk) or the number of bytes written.
 */
export function readEntry(zip, entry, { limit = entry.size, onChunk } = {}) {
  return new Promise((resolve, reject) => {
    const file = zip.file(entry.key)
    if (!file) { reject(new Error(`“${entry.path}” is missing from the archive.`)); return }
    if (entry.problem) { reject(new Error(`“${entry.path}” was not extracted: ${entry.problem}`)); return }
    if (entry.size > limit) { reject(new Error(`“${entry.path}” is ${formatBytes(entry.size)}, too large to open here.`)); return }
    const helper = file.internalStream('uint8array')
    const chunks = []
    let produced = 0
    let crc = 0
    let failed = false
    let ended = false
    let pending = 0
    let chain = Promise.resolve()
    // `cause` keeps the sink's own error, so callers can explain it by its name (a full disk, say).
    const fail = (message, cause) => {
      if (failed) return
      failed = true
      helper.pause()
      chunks.length = 0
      reject(cause ? new Error(message, { cause }) : new Error(message))
    }
    helper.on('data', chunk => {
      if (failed) return
      produced += chunk.length
      if (produced > entry.size || produced > limit) {
        fail(`“${entry.path}” unpacks to more data than the ZIP declares, which is how ZIP bombs work. It was not extracted.`)
        return
      }
      crc = crc32(chunk, crc)
      if (!onChunk) { chunks.push(chunk); return }
      pending++
      if (pending >= 8) helper.pause()
      chain = chain.then(() => (failed ? undefined : onChunk(chunk))).then(() => {
        pending--
        if (!pending && !failed && !ended) helper.resume()
      }, error => fail(`“${entry.path}” could not be saved.`, error || new Error('write failed')))
    })
    helper.on('error', () => fail(`“${entry.path}” could not be unpacked; the ZIP may be damaged.`))
    helper.on('end', () => {
      ended = true
      chain.then(() => {
        if (failed) return
        if (produced !== entry.size) fail(`“${entry.path}” is damaged (its size does not match).`)
        else if (typeof entry.crc === 'number' && crc !== entry.crc) fail(`“${entry.path}” is damaged (its checksum does not match).`)
        else if (onChunk) resolve(produced)
        else {
          const out = new Uint8Array(produced)
          let o = 0
          for (const c of chunks) { out.set(c, o); o += c.length }
          resolve(out)
        }
      })
    })
    helper.resume()
  })
}

/** Files to extract: entries without problems, in archive order. */
export function extractable(entries) {
  return entries.filter(e => !e.problem)
}

/**
 * Extracts the entries into a new, empty folder: a directory handle of the File
 * System Access API (duck-typed, so tests can use a fake). Only the disk knows which
 * names it treats as one (letter case, Unicode forms, Windows short names such as
 * REPORT~1.PDF), so each name is checked there before its file is created: a name
 * that is taken can only belong to an earlier entry, and this one gets " (2)", " (3)"…
 * instead of replacing it. When a file fails, only the file this entry created is removed.
 *   progress(done, total, path)  called before each file
 *   stopped()                    true to stop before the next file
 * Returns { saved, failed: [{ path, error }], renamed: [{ path, savedAs }], stopped }:
 * `renamed` lists every file saved under another name than its own path in the list.
 */
export async function extractEntriesTo(zip, entries, target, { progress, stopped } = {}) {
  const list = extractable(entries)
  const failed = []
  const renamed = []
  let saved = 0
  let i = 0
  for (; i < list.length; i++) {
    if (stopped?.()) break
    const entry = list[i]
    progress?.(i, list.length, entry.outPath)
    const parts = entry.outPath.split('/')
    try {
      let dir = target
      for (const segment of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(segment, { create: true })
      const name = await freeFileName(dir, parts[parts.length - 1])
      const handle = await dir.getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      try {
        await readEntry(zip, entry, { onChunk: chunk => writable.write(chunk) })
        await writable.close()
      } catch (error) {
        try { await writable.abort() } catch { /* already closed */ }
        await dir.removeEntry(name).catch(() => {}) // the name was free, so this file is this entry's own
        throw error
      }
      saved++
      const savedAs = [...parts.slice(0, -1), name].join('/')
      if (savedAs !== entry.path) renamed.push({ path: entry.path, savedAs })
    } catch (error) {
      failed.push({ path: entry.outPath, error })
    }
  }
  return { saved, failed, renamed, stopped: i < list.length }
}

// Image previews. A blob: URL has the page's own origin: an SVG (which can hold
// scripts) opened from one in a new tab would run as this site. So only raster
// formats, under these fixed types, get a blob: URL; SVG is shown through a data:
// URL, which opens with an origin of its own.
const RASTER_PREVIEW = { png: 'image/png', apng: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif' }
export const MAX_SVG_PREVIEW_BYTES = 5 * 1024 * 1024

/**
 * How to preview an entry of a detected type (from detectType) as an image:
 * { via: 'blob', mime }, { via: 'data', url } for SVG, { via: 'none' } for an SVG too
 * large to inline, or null when it is not an image this viewer shows.
 */
export function imagePreview(type, bytes) {
  if (!type) return null
  if (Object.hasOwn(RASTER_PREVIEW, type.id)) return { via: 'blob', mime: RASTER_PREVIEW[type.id] }
  if (type.id === 'text-svg') {
    if (bytes.length > MAX_SVG_PREVIEW_BYTES) return { via: 'none' }
    return { via: 'data', url: `data:image/svg+xml;base64,${toBase64(bytes)}` }
  }
  return null
}

/** Share saved by compression, "62%". */
export function savedPercent(size, compressed) {
  if (!size) return '0%'
  return `${Math.max(0, Math.round((1 - compressed / size) * 100))}%`
}

/** Folder name for "extract into a new folder": the ZIP's name without .zip, made safe. */
export function extractFolderName(zipName) {
  const { stem } = splitName(basename(String(zipName || '')))
  return safeSegment(stem || 'extracted')
}
