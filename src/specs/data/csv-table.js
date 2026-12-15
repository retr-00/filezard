// Table model for the CSV viewer and editor: sorting and searching (as index
// lists, so the rows themselves stay in file order), editing operations that
// return new tables without changing the old ones (for undo), and export.
import { sortKey, compareKeys } from './csv-clean.js'
import { valueType, csvLine, uniqueNames } from './csv-core.js'
import { jsonCell } from './csv-convert.js'

export const VIEW_LIMIT = 100000
export const EDIT_LIMIT = 50000

/** Row indexes in sorted order (stable; empty values last). */
export function sortedOrder(rows, column, { descending = false, mode = 'auto' } = {}, base = null) {
  const order = base ? [...base] : rows.map((_, i) => i)
  if (column < 0) return order
  // Each value's sort key is worked out once, not on every comparison.
  const keys = new Map()
  for (const i of order) keys.set(i, sortKey(rows[i][column] ?? '', mode))
  return order.sort((a, b) => compareKeys(keys.get(a), keys.get(b), { mode, descending }) || a - b)
}

/** Row indexes whose cells contain the text (in one column, or any when column is -1). */
export function matchingRows(rows, query, { column = -1, matchCase = false } = {}, base = null) {
  const order = base || rows.map((_, i) => i)
  if (!query) return order
  const needle = matchCase ? query : query.toLocaleLowerCase()
  const has = cell => (matchCase ? cell : cell.toLocaleLowerCase()).includes(needle)
  return order.filter(i => (column >= 0 ? has(rows[i][column] ?? '') : rows[i].some(has)))
}

const KIND_LABELS = { integer: 'Number', decimal: 'Number', bigint: 'Number', boolean: 'True/false', date: 'Date', datetime: 'Date', text: 'Text' }

/** A short label per column from the first `sample` rows: Number, Date, True/false, Text, Mixed or Empty. */
export function columnKinds(rows, width, sample = 2000) {
  const kinds = Array.from({ length: width }, () => new Set())
  for (const row of rows.slice(0, sample)) {
    for (let c = 0; c < width; c++) {
      const type = valueType(row[c] ?? '')
      if (type !== 'empty') kinds[c].add(KIND_LABELS[type])
    }
  }
  return kinds.map(set => (set.size === 0 ? 'Empty' : set.size === 1 ? [...set][0] : 'Mixed'))
}

// ── Editing (each returns a new table: { header, rows }) ───────────────────

export function setCell(table, r, c, value) {
  const rows = table.rows.slice()
  const row = rows[r].slice()
  while (row.length <= c) row.push('')
  row[c] = value
  rows[r] = row
  return { ...table, rows }
}

export function insertRow(table, at = table.rows.length) {
  const rows = table.rows.slice()
  rows.splice(Math.max(0, Math.min(at, rows.length)), 0, Array(table.header.length).fill(''))
  return { ...table, rows }
}

export function deleteRows(table, indexes) {
  const drop = new Set(indexes)
  return { ...table, rows: table.rows.filter((_, i) => !drop.has(i)) }
}

export function renameColumn(table, c, name) {
  const header = table.header.slice()
  header[c] = name
  return { ...table, header }
}

export function insertColumn(table, at = table.header.length, name = '') {
  const position = Math.max(0, Math.min(at, table.header.length))
  const header = table.header.slice()
  header.splice(position, 0, name || uniqueNames([...table.header, `column_${table.header.length + 1}`]).names[table.header.length])
  const rows = table.rows.map(row => {
    const next = row.slice()
    while (next.length < position) next.push('')
    next.splice(position, 0, '')
    return next
  })
  return { header, rows }
}

export function deleteColumn(table, c) {
  return { header: table.header.filter((_, i) => i !== c), rows: table.rows.map(row => row.filter((_, i) => i !== c)) }
}

export function moveColumn(table, c, delta) {
  const target = c + delta
  if (target < 0 || target >= table.header.length) return table
  const swap = list => {
    const next = list.slice()
    while (next.length <= Math.max(c, target)) next.push('')
    ;[next[c], next[target]] = [next[target], next[c]]
    return next
  }
  return { header: swap(table.header), rows: table.rows.map(swap) }
}

/** Puts the rows in sorted order for good. */
export function sortTable(table, column, descending = false) {
  return { ...table, rows: sortedOrder(table.rows, column, { descending }).map(i => table.rows[i]) }
}

/** Replaces text in every cell (or one column). Returns { table, count }. */
export function replaceAll(table, find, replacement, { column = -1, matchCase = false } = {}) {
  if (!find) return { table, count: 0 }
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(escaped, matchCase ? 'g' : 'gi')
  let count = 0
  const rows = table.rows.map(row => {
    let changed = false
    const next = row.map((cell, c) => {
      if (column >= 0 && c !== column) return cell
      const out = cell.replace(re, () => { count++; return replacement })
      if (out !== cell) changed = true
      return out
    })
    return changed ? next : row
  })
  return { table: { ...table, rows }, count }
}

// ── Export ─────────────────────────────────────────────────────────────────

/** The table as CSV, TSV or JSON text. */
export function exportTable(table, format = 'csv', { eol = '\n', types = true } = {}) {
  // A loop rather than Math.max(...rows): Safari allows at most 65,536 spread arguments.
  const width = table.rows.reduce((most, r) => Math.max(most, r.length), table.header.length)
  const header = table.header.length >= width ? table.header : [...table.header, ...Array.from({ length: width - table.header.length }, (_, i) => `column_${table.header.length + i + 1}`)]
  if (format === 'json') {
    const names = uniqueNames(header).names
    const records = table.rows.map(row => {
      const record = {}
      names.forEach((name, i) => Object.defineProperty(record, name, { value: jsonCell(row[i] ?? '', { types }), enumerable: true, writable: true, configurable: true }))
      return record
    })
    return `${JSON.stringify(records, null, 2)}\n`
  }
  const delimiter = format === 'tsv' ? '\t' : ','
  return [header, ...table.rows].map(row => csvLine(row, { delimiter })).join(eol) + eol
}

/**
 * Download name for an export: the input's name with the new extension ("data" for
 * pasted text), "-edited" after editing, and "-first-100000-rows" when only the
 * first rows of a longer file are included.
 */
export function exportFileName(name, format, { edited = false, firstRows = 0 } = {}) {
  const base = String(name || '').replace(/\.[^.]+$/, '') || 'data'
  return `${base}${edited ? '-edited' : ''}${firstRows ? `-first-${firstRows}-rows` : ''}.${format}`
}
