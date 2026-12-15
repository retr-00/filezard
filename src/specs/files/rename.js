// Batch Rename Files: rename rules, a conflict-free plan, a two-phase renamer that
// works on File System Access handles (through a small adapter, so tests can use a
// fake folder), and a ZIP of renamed copies for browsers that cannot rename in place.
import { splitName, naturalCompare, formatDate, safeSegment, basename, dirname, formatBytes, quotedName } from './files-util.js'
import { convertCase, removeAccents } from '../text/case.js'
import { escapeRegExp } from '../text/spec-utils.js'

export const MAX_COPY_BYTES = 1024 ** 3

const usesNumber = values => /\{n\}/i.test(values.pattern || '')

export const RENAME_OPTIONS = [
  {
    key: 'pattern', label: 'New name', type: 'text', default: '{name}', placeholder: '{name}', wide: true,
    help: '{name} is the current name, {n} a number, {date} and {time} the last-modified date and time, {folder} the folder name. The extension is kept.',
  },
  { key: 'find', label: 'Find', type: 'text', default: '', placeholder: 'Text to change in each name' },
  { key: 'replace', label: 'Replace with', type: 'text', default: '', placeholder: 'Leave empty to remove it' },
  { key: 'matchCase', label: 'Match upper and lower case', type: 'toggle', default: false, show: v => !!v.find },
  {
    key: 'caseMode', label: 'Letter case', type: 'select', default: 'keep',
    choices: [
      { value: 'keep', label: 'Keep as it is' },
      { value: 'lower', label: 'lowercase' },
      { value: 'upper', label: 'UPPERCASE' },
      { value: 'capitalized', label: 'Capitalize Each Word' },
      { value: 'sentence', label: 'Sentence case' },
      { value: 'kebab', label: 'kebab-case' },
      { value: 'snake', label: 'snake_case' },
      { value: 'camel', label: 'camelCase' },
    ],
  },
  {
    key: 'spaces', label: 'Spaces', type: 'select', default: 'keep',
    choices: [
      { value: 'keep', label: 'Keep spaces' },
      { value: 'underscore', label: 'Replace with _' },
      { value: 'hyphen', label: 'Replace with -' },
      { value: 'remove', label: 'Remove spaces' },
    ],
  },
  {
    key: 'extension', label: 'Extension', type: 'select', default: 'keep',
    choices: [{ value: 'keep', label: 'Keep as it is' }, { value: 'lower', label: 'lowercase (.jpg)' }, { value: 'upper', label: 'UPPERCASE (.JPG)' }],
  },
  { key: 'accents', label: 'Remove accents (é becomes e)', type: 'toggle', default: false },
  { key: 'start', label: 'First number', type: 'number', default: 1, min: 0, max: 999999999, step: 1, show: usesNumber },
  { key: 'step', label: 'Count up by', type: 'number', default: 1, min: 1, max: 1000, step: 1, show: usesNumber },
  { key: 'digits', label: 'Digits', type: 'number', default: 3, min: 1, max: 10, step: 1, show: usesNumber, help: '3 digits give 001, 002, 003…' },
  {
    key: 'order', label: 'Number the files by', type: 'select', default: 'name', show: usesNumber,
    choices: [
      { value: 'name', label: 'Name (A to Z)' },
      { value: 'modified', label: 'Date modified (oldest first)' },
      { value: 'newest', label: 'Date modified (newest first)' },
      { value: 'size', label: 'Size (smallest first)' },
      { value: 'listed', label: 'The order they were added' },
    ],
  },
]

const TOKEN = /\{(name|n|date|time|folder)\}/gi
const pad = n => String(n).padStart(2, '0')

function timeOf(ms) {
  if (!(ms > 0)) return ''
  const d = new Date(ms)
  return `${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
}

/** Replaces every occurrence of `find` (plain text, optionally ignoring case). */
export function replaceText(text, find, replacement, matchCase = false) {
  if (!find) return text
  return text.replace(new RegExp(escapeRegExp(find), matchCase ? 'g' : 'gi'), () => replacement)
}

function applyCase(text, mode) {
  switch (mode) {
    case 'lower': return text.toLowerCase()
    case 'upper': return text.toUpperCase()
    case 'capitalized':
    case 'sentence':
    case 'kebab':
    case 'snake':
    case 'camel': return convertCase(text, mode)
    default: return text
  }
}

function applySpaces(text, mode) {
  if (mode === 'underscore') return text.replace(/\s+/g, '_')
  if (mode === 'hyphen') return text.replace(/\s+/g, '-')
  if (mode === 'remove') return text.replace(/\s+/g, '')
  return text
}

/**
 * The new name for one file. `index` is its position in numbering order.
 * Returns { name, error? }; names that need no change come back unchanged.
 */
export function newName(item, index, options, { folderName = '' } = {}) {
  const { stem, ext } = splitName(item.name)
  const base = replaceText(stem, options.find, options.replace ?? '', options.matchCase)
  const start = Number.isFinite(options.start) ? options.start : 1
  const step = Number.isFinite(options.step) ? options.step : 1
  const digits = Number.isFinite(options.digits) ? options.digits : 1
  const number = String(start + index * step).padStart(digits, '0')
  const values = { name: base, n: number, date: formatDate(item.lastModified) || 'no-date', time: timeOf(item.lastModified) || 'no-time', folder: folderName }
  let next = (options.pattern || '{name}').replace(TOKEN, (_, token) => values[token.toLowerCase()])
  if (options.accents) next = removeAccents(next)
  next = applySpaces(applyCase(next, options.caseMode), options.spaces)
  let extension = ext
  if (options.extension === 'lower') extension = ext.toLowerCase()
  else if (options.extension === 'upper') extension = ext.toUpperCase()
  if (!next.trim()) return { name: item.name, error: 'The new name would be empty, so this file keeps its name.' }
  const candidate = extension ? `${next}.${extension}` : next
  if (candidate === item.name) return { name: item.name }
  return { name: safeSegment(candidate) }
}

/** Items in numbering order. */
export function numberingOrder(items, order = 'name') {
  const list = [...items]
  const byPath = (a, b) => naturalCompare(a.path, b.path)
  if (order === 'name') return list.sort(byPath)
  if (order === 'modified') return list.sort((a, b) => (a.lastModified - b.lastModified) || byPath(a, b))
  if (order === 'newest') return list.sort((a, b) => (b.lastModified - a.lastModified) || byPath(a, b))
  if (order === 'size') return list.sort((a, b) => (a.size - b.size) || byPath(a, b))
  return list
}

/**
 * The rename plan: one row per item, in numbering order.
 *   occupied  Map of folder path → names already there that are not being renamed
 *             (unselected files and subfolders), so nothing gets overwritten
 * Row: { item, dir, from, to, status: 'same' | 'rename' | 'adjusted' | 'error', message }
 * Two files never end up with the same name in one folder (compared ignoring case,
 * as Windows and macOS do); later ones get " (2)", " (3)"…
 */
export function planRenames(items, options, { occupied = new Map(), rootName = '' } = {}) {
  const rows = numberingOrder(items, options.order).map((item, index) => {
    const dir = dirname(item.path)
    const { name, error } = newName(item, index, options, { folderName: dir ? basename(dir) : rootName })
    return { item, dir, from: item.name, to: name, status: error ? 'error' : name === item.name ? 'same' : 'rename', message: error || '' }
  })
  const taken = new Map()
  const takenIn = dir => {
    if (!taken.has(dir)) taken.set(dir, new Set((occupied.get(dir) || []).map(n => n.toLowerCase())))
    return taken.get(dir)
  }
  for (const row of rows) if (row.status === 'same' || row.status === 'error') takenIn(row.dir).add(row.from.toLowerCase())
  for (const row of rows) {
    if (row.status !== 'rename') continue
    const used = takenIn(row.dir)
    if (used.has(row.to.toLowerCase())) {
      const { stem, ext } = splitName(row.to)
      let n = 2
      let next
      do { next = `${stem} (${n})${ext ? `.${ext}` : ''}`; n++ } while (used.has(next.toLowerCase()))
      row.to = next
      row.status = 'adjusted'
      row.message = 'Another file would get the same name, so a number was added.'
    }
    used.add(row.to.toLowerCase())
  }
  return rows
}

/** Counts for a plan. */
export function planCounts(rows) {
  const counts = { total: rows.length, changing: 0, same: 0, adjusted: 0, errors: 0 }
  for (const row of rows) {
    if (row.status === 'rename' || row.status === 'adjusted') counts.changing++
    if (row.status === 'same') counts.same++
    if (row.status === 'adjusted') counts.adjusted++
    if (row.status === 'error') counts.errors++
  }
  return counts
}

function randomToken() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** Temporary names start with this, the run's token and a dash, then the old name. */
export const TEMP_PREFIX = 'renaming-'
const MAX_NAME_BYTES = 255 // the file name limit of NTFS, APFS and ext4, counted in UTF-8 bytes
const utf8 = new TextEncoder()
const byteLength = text => utf8.encode(text).length

/**
 * The temporary name a file has between the two phases: "renaming-<token>-<old name>",
 * so a file left behind by an interrupted run still shows its old name, and taking the
 * start away gives it back. `attempt` 2, 3… adds a number when the name is taken.
 * Names too long for that are shortened (keeping the extension, marked with "…");
 * the recovery note lists them in full.
 */
export function tempNameFor(name, token, { prefix = TEMP_PREFIX, attempt = 1 } = {}) {
  const head = `${prefix}${token}-${attempt > 1 ? `${attempt}-` : ''}`
  if (byteLength(head + name) <= MAX_NAME_BYTES) return head + name
  const { stem, ext } = splitName(name)
  const tail = ext && byteLength(`${head}….${ext}`) <= MAX_NAME_BYTES ? `….${ext}` : '…'
  const chars = Array.from(ext && tail !== '…' ? stem : name) // whole code points, never half a surrogate pair
  let size = byteLength(head + tail)
  let kept = ''
  for (const c of chars) {
    const next = byteLength(c)
    if (size + next > MAX_NAME_BYTES) break
    kept += c
    size += next
  }
  return head + kept + tail
}

/** The name of the recovery note an in-place rename keeps in the folder while it runs. */
export function recoveryNoteName(token) {
  return `${TEMP_PREFIX}${token} recovery note.txt`
}

const pathOf = (row, name) => (row.dir ? `${row.dir}/${name}` : name)

/** The text of the recovery note: what is happening, how to undo it, and every file's old, temporary and new name. */
export function recoveryNoteText(plan, token, { now = Date.now(), prefix = TEMP_PREFIX } = {}) {
  const start = `${prefix}${token}-`
  const d = new Date(now)
  const pad = n => String(n).padStart(2, '0')
  const lines = [
    'Batch Rename (Filezard): recovery note',
    `Started: ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} (this device's time)`,
    '',
    'The files below are being renamed in two steps: each file first gets a temporary name,',
    'then its new name. This note is deleted when the renaming finishes. If it is still here,',
    'the renaming stopped part way (for example, the page was closed), so some files may',
    'still have their temporary name.',
    '',
    `Every temporary name starts with "${start}" and goes on with the file's old name.`,
    `To give such a file its old name back, delete "${start}" from the start of its name.`,
    `Batch Rename can do that for all of them at once: Find "${start}", Replace with nothing.`,
    'If the old name now belongs to another file (names that were swapped or shifted, such as',
    '001 to 002, when the other file already has its new name), give the file its new name',
    'from the list instead. Names too long for a temporary name were shortened (they end in',
    '"…"); the list has them in full.',
    '',
    'Each line: "old name" -> "temporary name" -> "new name", from the folder you chose:',
    ...plan.map(({ row, temp }) => `${quotedName(pathOf(row, row.from))} -> ${quotedName(pathOf(row, temp))} -> ${quotedName(pathOf(row, row.to))}`),
    '',
  ]
  return lines.join('\r\n')
}

const nameKey = name => String(name).normalize('NFC').toLowerCase()

/**
 * Renames files in place in two phases, so swaps (a→b, b→a) and chains work: first
 * every file gets a temporary name ("renaming-<token>-<old name>"), then each
 * temporary name becomes the final one. No file is ever moved onto a name that is
 * taken, because the browser's move() would replace what is there:
 *   - before anything moves, every new name that the plan does not free itself must
 *     be free (a file added after the folder was read stops the run: { stale: true });
 *   - each move checks its target just before it happens, and a file whose new name
 *     is taken goes back to its old name only if that is still free; otherwise it
 *     keeps its temporary name, which holds the old name.
 *   adapter.rename(row, fromName, toName)  renames the row's file within its folder
 *   adapter.exists(row, name)              whether that name is taken in the row's folder
 *   note { write(name, text), remove(name) }  optional: a recovery note kept in the
 *                                          folder while files have temporary names
 * If phase 1 fails, every file whose old name is still free is put back and { error } is returned.
 * Returns { renamed: rows, failed: [{ row, message, restored, temp? }], error?, stale?, leftovers?, note? }
 * (note: the name of the recovery note left in the folder, when a file still has a temporary name).
 */
export async function executeRenames(rows, adapter, { progress, tempPrefix = TEMP_PREFIX, note, now } = {}) {
  const moving = rows.filter(r => r.status === 'rename' || r.status === 'adjusted')
  if (!moving.length) return { renamed: [], failed: [] }
  const total = Math.max(1, moving.length * 2)
  let step = 0

  // Before anything moves: the new names must be free, apart from names this plan frees.
  const freed = new Set(moving.map(row => `${row.dir}/${nameKey(row.from)}`))
  for (const row of moving) {
    if (freed.has(`${row.dir}/${nameKey(row.to)}`)) continue
    try {
      if (await adapter.exists(row, row.to)) {
        return { renamed: [], failed: [], stale: true, error: `“${pathOf(row, row.to)}” already exists; it may have been added after the folder was read.` }
      }
    } catch (error) {
      return { renamed: [], failed: [], error: renameErrorMessage(error, row) }
    }
  }

  const token = randomToken()
  const plan = moving.map(row => ({ row, temp: tempNameFor(row.from, token, { prefix: tempPrefix }) }))
  const noteName = recoveryNoteName(token)
  let noteKept = false
  if (note) {
    try {
      await note.write(noteName, recoveryNoteText(plan, token, { now, prefix: tempPrefix }))
      noteKept = true
    } catch {
      // The temporary names still hold the old names, so the renaming goes on without a note.
    }
  }
  const finish = async (result, stranded) => {
    if (noteKept && !stranded) {
      try { await note.remove(noteName); noteKept = false } catch { /* it stays, and is named */ }
    }
    return noteKept ? { ...result, note: noteName } : result
  }
  // Moves a file back to its old name, only if nothing has taken that name meanwhile.
  const putBack = async (row, temp) => {
    try {
      if (await adapter.exists(row, row.from)) return false
      await adapter.rename(row, temp, row.from)
      return true
    } catch {
      return false
    }
  }

  const temps = []
  for (const entry of plan) {
    const { row } = entry
    try {
      let temp = entry.temp
      for (let attempt = 2; await adapter.exists(row, temp); attempt++) temp = tempNameFor(row.from, token, { prefix: tempPrefix, attempt })
      await adapter.rename(row, row.from, temp)
      temps.push({ row, temp })
    } catch (error) {
      const leftovers = []
      for (const { row: done, temp } of temps.reverse()) {
        if (!(await putBack(done, temp))) leftovers.push(`${pathOf(done, temp)} (was ${done.from})`)
      }
      return finish({ renamed: [], failed: [], error: renameErrorMessage(error, row), leftovers }, leftovers.length > 0)
    }
    progress?.(++step / total)
  }
  const renamed = []
  const failed = []
  for (const { row, temp } of temps) {
    try {
      if (await adapter.exists(row, row.to)) throw Object.assign(new Error('taken'), { name: 'NameTaken' })
      await adapter.rename(row, temp, row.to)
      renamed.push(row)
    } catch (error) {
      const message = renameErrorMessage(error, row)
      if (await putBack(row, temp)) failed.push({ row, message, restored: true })
      else failed.push({ row, message, restored: false, temp })
    }
    progress?.(++step / total)
  }
  return finish({ renamed, failed }, failed.some(f => !f.restored))
}

/** Rows that undo a finished rename. */
export function undoRows(renamed) {
  return renamed.map(row => ({ ...row, from: row.to, to: row.from, status: 'rename', message: '' }))
}

/** Plain-words message for a failed rename. */
export function renameErrorMessage(error, row) {
  const name = error?.name || ''
  if (name === 'NameTaken') return `“${row.to}” already exists in that folder.`
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The browser was not allowed to change the folder. Choose the folder again and allow editing.'
  if (name === 'NotFoundError') return `“${row.from}” is no longer there.`
  if (name === 'NoModificationAllowedError' || name === 'InvalidModificationError') return `“${row.from}” is in use or read-only.`
  if (name === 'TypeError' || name === 'NotSupportedError') return 'This browser cannot rename files in place.'
  return `“${row.from}” could not be renamed.`
}

/** A ZIP date that shows the same wall-clock time after extraction (ZIP times have no time zone). */
export function zipDate(ms) {
  const d = new Date(ms > 0 ? ms : Date.now())
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
}

/** Every file of the plan, under its new name, in a ZIP (stored, not recompressed). */
export async function renamedCopiesZip(rows, { progress } = {}) {
  const total = rows.reduce((sum, row) => sum + row.item.size, 0)
  if (total > MAX_COPY_BYTES) throw new Error(`These files add up to ${formatBytes(total)}; renamed copies can be zipped for up to ${formatBytes(MAX_COPY_BYTES)} at a time.`)
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const path = row.dir ? `${row.dir}/${row.to}` : row.to
    zip.file(path, new Uint8Array(await row.item.file.arrayBuffer()), { date: zipDate(row.item.lastModified), binary: true })
    progress?.(0.5 * (i + 1) / rows.length, 'Reading files')
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' }, meta => progress?.(0.5 + meta.percent / 200, 'Building the ZIP'))
}
