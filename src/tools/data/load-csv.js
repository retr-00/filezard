// Reads CSV (pasted text or a File) into memory for the table and chart pages.
// Uses the streaming reader from the specs, so the page keeps painting while a
// large file is read; `isCancelled` lets a newer request stop an older one.
import { readCsv, genericNames, readingNotes } from '../../specs/data/csv-core.js'

/**
 * Resolves to { header, rows, total, truncated, info, notes } or { cancelled: true }.
 *   limit        rows kept in memory (the rest are only counted unless stopAtLimit)
 *   stopAtLimit  stop reading at the limit (total is then unknown beyond it)
 */
export async function loadCsv(source, { delimiter = 'auto', header = true, limit = Infinity, stopAtLimit = false, onProgress, isCancelled = () => false } = {}) {
  const rows = []
  let names = null
  let total = 0
  let cancelled = false
  const info = await readCsv(source, {
    delimiter,
    progress: onProgress,
    onRow(fields) {
      if (isCancelled()) { cancelled = true; return false }
      if (header && !names) { names = fields; return true }
      total++
      if (rows.length < limit) { rows.push(fields); return true }
      return !stopAtLimit
    },
  })
  if (cancelled) return { cancelled: true }
  const width = Math.max(names?.length || 0, ...rows.slice(0, 5000).map(r => r.length), 0)
  let head = names ? [...names] : genericNames(width)
  if (head.length < width) head = [...head, ...genericNames(width).slice(head.length)]
  return { header: head, rows, total, truncated: total > rows.length || (stopAtLimit && info.stopped), info, notes: readingNotes(info) }
}
