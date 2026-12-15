// Duplicate File Finder logic: files can only be duplicates if they have the same
// size, so they are grouped by size first; then a SHA-256 of the first 64 KB splits
// those groups cheaply, and a full SHA-256 fingerprint confirms what is left.
// Everything reads Files/Blobs with slice(), so it also runs in Node tests.
import { readSlice, sha256Hex, hexString, naturalCompare, toCsv, formatBytes, formatDateTime, pause, quotedName } from './files-util.js'

export const QUICK_BYTES = 64 * 1024
export const FINGERPRINT_CHUNK = 16 * 1024 * 1024

function abortError() {
  const error = new Error('The search was stopped.')
  error.name = 'AbortError'
  return error
}

/** Items that share their size with at least one other item: [[item, item, …], …]. */
export function sizeGroups(items, { minSize = 1 } = {}) {
  const bySize = new Map()
  for (const item of items) {
    if (item.size < minSize) continue
    if (!bySize.has(item.size)) bySize.set(item.size, [])
    bySize.get(item.size).push(item)
  }
  return [...bySize.values()].filter(group => group.length > 1)
}

/**
 * A content fingerprint of a File or Blob.
 * Up to `chunkSize` it is the file's SHA-256 (exact: true). Larger files are read in
 * chunks and the fingerprint is the SHA-256 of the chunks' SHA-256 digests
 * (exact: false): just as reliable for finding duplicates, but not the file's own SHA-256.
 */
export async function fingerprint(file, { chunkSize = FINGERPRINT_CHUNK, onBytes, signal } = {}) {
  if (file.size <= chunkSize) {
    const bytes = await readSlice(file, 0, file.size)
    onBytes?.(bytes.length)
    return { hash: await sha256Hex(bytes), exact: true }
  }
  const digests = new Uint8Array(Math.ceil(file.size / chunkSize) * 32)
  let o = 0
  for (let start = 0; start < file.size; start += chunkSize) {
    if (signal?.aborted) throw abortError()
    const bytes = await readSlice(file, start, Math.min(file.size, start + chunkSize))
    digests.set(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)), o)
    o += 32
    onBytes?.(bytes.length)
  }
  return { hash: await sha256Hex(digests), exact: false }
}

/** Splits a group by a key function (async); keeps only sub-groups with 2 or more items. */
async function splitBy(group, keyOf) {
  const byKey = new Map()
  for (const item of group) {
    const key = await keyOf(item)
    if (key === null) continue
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push(item)
  }
  return [...byKey.entries()].filter(([, list]) => list.length > 1)
}

/** The copy to keep: the oldest, then the one with the shortest path. */
export function keeperOf(items) {
  return [...items].sort((a, b) => {
    const ta = a.lastModified > 0 ? a.lastModified : Infinity
    const tb = b.lastModified > 0 ? b.lastModified : Infinity
    return (ta - tb) || (a.path.length - b.path.length) || naturalCompare(a.path, b.path)
  })[0]
}

/**
 * Finds groups of identical files.
 *   items     [{ path, size, lastModified, file }]
 *   minSize   smallest size to consider (1 skips empty files, which are all "identical")
 * Returns {
 *   groups: [{ size, hash, exact, items, keep }] sorted by wasted space,
 *   candidates (files that shared a size), hashedBytes, extraCopies, wastedBytes,
 *   errors: [{ path, message }] for files that could not be read
 * }
 */
export async function findDuplicates(items, { minSize = 1, quickBytes = QUICK_BYTES, chunkSize = FINGERPRINT_CHUNK, progress, signal } = {}) {
  const bySize = sizeGroups(items, { minSize })
  const candidates = bySize.reduce((sum, g) => sum + g.length, 0)
  const errors = []
  let hashedBytes = 0
  const unreadable = item => (error) => {
    errors.push({ path: item.path, message: error?.name === 'NotFoundError' ? 'The file is gone.' : 'The file could not be read.' })
    return null
  }

  // Stage 1: SHA-256 of the first bytes. For small files this is already the whole file.
  let done = 0
  const quick = []
  for (const group of bySize) {
    if (signal?.aborted) throw abortError()
    const split = await splitBy(group, async item => {
      // Checked for every file: one size group can hold thousands of files.
      if (signal?.aborted) throw abortError()
      done++
      if (done % 50 === 0) { progress?.(0.3 * done / Math.max(1, candidates), 'Comparing the start of each file'); await pause() }
      try {
        const bytes = await readSlice(item.file, 0, Math.min(item.size, quickBytes))
        hashedBytes += bytes.length
        return hexString(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)))
      } catch (error) {
        return unreadable(item)(error)
      }
    })
    for (const [hash, list] of split) quick.push({ size: list[0].size, hash, list })
  }

  // Stage 2: full fingerprints for files larger than the quick read.
  const groups = []
  const fullBytes = quick.filter(g => g.size > quickBytes).reduce((sum, g) => sum + g.size * g.list.length, 0)
  let fullDone = 0
  for (const g of quick) {
    if (signal?.aborted) throw abortError()
    if (g.size <= quickBytes) {
      groups.push({ size: g.size, hash: g.hash, exact: true, items: g.list })
      continue
    }
    const exactBySize = g.size <= chunkSize
    const split = await splitBy(g.list, async item => {
      if (signal?.aborted) throw abortError()
      try {
        const { hash } = await fingerprint(item.file, {
          chunkSize,
          signal,
          onBytes: n => {
            fullDone += n
            hashedBytes += n
            progress?.(0.3 + 0.7 * fullDone / Math.max(1, fullBytes), 'Checking the full contents')
          },
        })
        return hash
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        return unreadable(item)(error)
      }
    })
    for (const [hash, list] of split) groups.push({ size: g.size, hash, exact: exactBySize, items: list })
  }

  // A stop during the last file still counts as a stop, not as a finished search.
  if (signal?.aborted) throw abortError()
  for (const group of groups) {
    group.items.sort((a, b) => naturalCompare(a.path, b.path))
    group.keep = keeperOf(group.items)
  }
  groups.sort((a, b) => b.size * (b.items.length - 1) - a.size * (a.items.length - 1) || naturalCompare(a.items[0].path, b.items[0].path))
  const extraCopies = groups.reduce((sum, g) => sum + g.items.length - 1, 0)
  const wastedBytes = groups.reduce((sum, g) => sum + g.size * (g.items.length - 1), 0)
  progress?.(1, 'Done')
  return { groups, candidates, hashedBytes, extraCopies, wastedBytes, errors }
}

/** CSV report: one row per file, grouped. It starts with a byte order mark so Excel reads non-Latin names. */
export function duplicatesCsv(groups) {
  const rows = [['Group', 'Path', 'Size (bytes)', 'Size', 'Last modified', 'Suggested', 'Content fingerprint (SHA-256)']]
  groups.forEach((group, i) => {
    for (const item of group.items) {
      rows.push([i + 1, item.path, item.size, formatBytes(item.size), formatDateTime(item.lastModified, { seconds: true }), item === group.keep ? 'keep' : 'extra copy', group.hash])
    }
  })
  return toCsv(rows, { bom: true })
}

/**
 * The extra copies (every file except the suggested keeper) as a JSON array of paths,
 * one per line. A plain one-path-per-line list is ambiguous: a name may hold a line
 * break (legal on macOS and Linux), so one path could read as two, naming a different
 * file. In JSON every path is one quoted string; line breaks, other control and
 * invisible characters are written as escapes, and JSON.parse gives the exact paths back.
 */
export function extraCopiesJson(groups) {
  const paths = groups.flatMap(group => group.items.filter(item => item !== group.keep).map(item => item.path))
  return paths.length ? `[\n${paths.map(path => `  ${quotedName(path)}`).join(',\n')}\n]\n` : '[]\n'
}
