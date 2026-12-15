// Folder scanning and summaries for Folder Contents Viewer, Folder Size Analyzer,
// Duplicate File Finder and Batch Rename Files.
//
// The scanners are written against the shapes of the browser APIs (duck typing),
// so they run in Node tests with small fakes:
//   scanDirectoryHandle  File System Access API (showDirectoryPicker, Chromium)
//   scanEntries          drag-and-drop folders (DataTransferItem.webkitGetAsEntry, all browsers)
//   fromFileList         <input type="file" webkitdirectory> or plain multi-select
// Each returns { rootName, items, folders, truncated, skipped } where an item is
//   { path: 'sub/name.ext', name, size, lastModified, type, file, handle?, parent? }
// and folders lists every folder path seen (so empty folders count too, where the API shows them).
import { basename, dirname, extensionOf, isHiddenPath, isSystemFile, kindOf, naturalCompare, toCsv, formatBytes, formatDateTime, formatCount, splitName } from './files-util.js'

export const MAX_SCAN_FILES = 50000

/**
 * Whether a file or folder with this name exists in a directory handle. The disk
 * answers, so names it treats as the same (letter case, Unicode forms, Windows
 * short names such as REPORT~1.PDF) count as taken.
 */
export async function entryExists(dir, name) {
  for (const get of ['getFileHandle', 'getDirectoryHandle']) {
    try {
      await dir[get](name)
      return true
    } catch (error) {
      if (error?.name === 'TypeMismatchError') return true
      if (error?.name !== 'NotFoundError') throw error
    }
  }
  return false
}

/** A file name not taken yet in a directory handle: "a.txt", then "a (2).txt", "a (3).txt"… */
export async function freeFileName(dir, name) {
  const { stem, ext } = splitName(name)
  let candidate = name
  for (let n = 2; await entryExists(dir, candidate); n++) candidate = `${stem} (${n})${ext ? `.${ext}` : ''}`
  return candidate
}
const BATCH = 32

function abortError() {
  const error = new Error('The scan was stopped.')
  error.name = 'AbortError'
  return error
}

function itemFor(file, path, extra = {}) {
  return { path, name: basename(path), size: file.size, lastModified: file.lastModified || 0, type: file.type || '', file, ...extra }
}

async function* handleChildren(dir) {
  if (typeof dir.values === 'function') yield* dir.values()
  else for await (const [, handle] of dir.entries()) yield handle
}

/** Walks a directory handle (and its subfolders unless recursive is false). */
export async function scanDirectoryHandle(root, { maxFiles = MAX_SCAN_FILES, recursive = true, onProgress, signal } = {}) {
  const items = []
  const folders = []
  let truncated = false
  let skipped = 0
  const walk = async (dir, prefix) => {
    const files = []
    const dirs = []
    for await (const handle of handleChildren(dir)) {
      if (signal?.aborted) throw abortError()
      if (handle.kind === 'directory') dirs.push(handle)
      else if (handle.kind === 'file') files.push(handle)
    }
    files.sort((a, b) => naturalCompare(a.name, b.name))
    dirs.sort((a, b) => naturalCompare(a.name, b.name))
    for (let i = 0; i < files.length; i += BATCH) {
      const room = maxFiles - items.length
      if (room <= 0) { truncated = true; return }
      const batch = files.slice(i, i + Math.min(BATCH, room))
      const read = await Promise.all(batch.map(handle => handle.getFile().then(file => ({ handle, file }), () => null)))
      for (const entry of read) {
        if (!entry) { skipped++; continue }
        items.push(itemFor(entry.file, prefix + entry.handle.name, { handle: entry.handle, parent: dir }))
      }
      if (batch.length < Math.min(BATCH, files.length - i)) { truncated = true; return }
      onProgress?.({ files: items.length, folders: folders.length })
    }
    if (!recursive) return
    for (const sub of dirs) {
      if (signal?.aborted) throw abortError()
      if (items.length >= maxFiles) { truncated = true; return }
      folders.push(prefix + sub.name)
      await walk(sub, `${prefix}${sub.name}/`)
    }
  }
  await walk(root, '')
  return { rootName: root.name || '', items, folders, truncated, skipped }
}

const fileOf = entry => new Promise((resolve, reject) => entry.file(resolve, reject))

async function readAll(dirEntry) {
  const reader = dirEntry.createReader()
  const all = []
  for (;;) {
    // readEntries returns the children in batches until it returns an empty list.
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
    if (!batch.length) return all
    all.push(...batch)
  }
}

/**
 * Walks dropped FileSystemEntry objects (from webkitGetAsEntry). A single dropped
 * folder becomes the root; several dropped items are listed side by side.
 */
export async function scanEntries(entries, { maxFiles = MAX_SCAN_FILES, onProgress, signal } = {}) {
  const items = []
  const folders = []
  let truncated = false
  let skipped = 0
  const single = entries.length === 1 && entries[0].isDirectory
  const visit = async (entry, prefix) => {
    if (signal?.aborted) throw abortError()
    if (items.length >= maxFiles) { truncated = true; return }
    if (entry.isFile) {
      try { items.push(itemFor(await fileOf(entry), prefix + entry.name)) } catch { skipped++ }
      if (items.length % 200 === 0) onProgress?.({ files: items.length, folders: folders.length })
      return
    }
    if (!entry.isDirectory) return
    let children
    try { children = await readAll(entry) } catch { skipped++; return }
    children.sort((a, b) => (a.isDirectory - b.isDirectory) || naturalCompare(a.name, b.name))
    for (const child of children) {
      if (child.isDirectory) folders.push(prefix + child.name)
      await visit(child, child.isDirectory ? `${prefix}${child.name}/` : prefix)
    }
  }
  if (single) await visit(entries[0], '')
  else {
    for (const entry of entries) {
      if (entry.isDirectory) folders.push(entry.name)
      await visit(entry, entry.isDirectory ? `${entry.name}/` : '')
    }
  }
  return { rootName: single ? entries[0].name : '', items, folders, truncated, skipped }
}

/** Items from a FileList: webkitdirectory gives "Root/sub/file" paths, plain picks give names. */
export function fromFileList(fileList, { maxFiles = MAX_SCAN_FILES } = {}) {
  const files = Array.from(fileList)
  const relative = files.map(f => f.webkitRelativePath || f.name)
  const firsts = new Set(relative.map(p => (p.includes('/') ? p.slice(0, p.indexOf('/')) : null)))
  const rootName = firsts.size === 1 && !firsts.has(null) ? [...firsts][0] : ''
  const items = []
  const folderSet = new Set()
  for (let i = 0; i < files.length && items.length < maxFiles; i++) {
    const path = rootName ? relative[i].slice(rootName.length + 1) : relative[i]
    for (let dir = dirname(path); dir; dir = dirname(dir)) folderSet.add(dir)
    items.push(itemFor(files[i], path))
  }
  return { rootName, items, folders: [...folderSet].sort(naturalCompare), truncated: files.length > maxFiles, skipped: 0 }
}

/** Leaves out hidden files (names starting with a dot) and OS clutter unless asked for. */
export function filterItems(items, { includeHidden = false } = {}) {
  return includeHidden ? items : items.filter(item => !isHiddenPath(item.path) && !isSystemFile(item.path))
}

export const SIZE_BUCKETS = [
  { label: 'Empty', max: 0 },
  { label: 'Under 1 KB', max: 1024 - 1 },
  { label: '1 KB to 100 KB', max: 100 * 1024 - 1 },
  { label: '100 KB to 1 MB', max: 1024 ** 2 - 1 },
  { label: '1 MB to 10 MB', max: 10 * 1024 ** 2 - 1 },
  { label: '10 MB to 100 MB', max: 100 * 1024 ** 2 - 1 },
  { label: '100 MB to 1 GB', max: 1024 ** 3 - 1 },
  { label: '1 GB and over', max: Infinity },
]

const bySizeDesc = (a, b) => b.size - a.size || naturalCompare(a.path, b.path)

/** Totals and breakdowns for a list of items (already filtered). */
export function summarize(items, folders = []) {
  const totalBytes = items.reduce((sum, item) => sum + item.size, 0)
  const folderSet = new Set(folders)
  for (const item of items) for (let dir = dirname(item.path); dir; dir = dirname(dir)) folderSet.add(dir)
  const kinds = new Map()
  const extensions = new Map()
  const buckets = SIZE_BUCKETS.map(b => ({ label: b.label, count: 0, bytes: 0 }))
  let newest = null
  let oldest = null
  let depth = 0
  for (const item of items) {
    const kind = kindOf(item.name)
    const k = kinds.get(kind) || { kind, count: 0, bytes: 0 }
    k.count++; k.bytes += item.size; kinds.set(kind, k)
    const ext = extensionOf(item.name)
    const e = extensions.get(ext) || { ext, count: 0, bytes: 0 }
    e.count++; e.bytes += item.size; extensions.set(ext, e)
    const bucket = buckets[SIZE_BUCKETS.findIndex(b => item.size <= b.max)]
    bucket.count++; bucket.bytes += item.size
    if (item.lastModified > 0) {
      if (!newest || item.lastModified > newest.lastModified) newest = item
      if (!oldest || item.lastModified < oldest.lastModified) oldest = item
    }
    depth = Math.max(depth, item.path.split('/').length - 1)
  }
  const sizes = items.map(i => i.size).sort((a, b) => a - b)
  const mid = sizes.length >> 1
  const median = !sizes.length ? 0 : sizes.length % 2 ? sizes[mid] : (sizes[mid - 1] + sizes[mid]) / 2
  const byBytes = (a, b) => b.bytes - a.bytes || b.count - a.count
  return {
    files: items.length,
    folders: folderSet.size,
    totalBytes,
    averageBytes: items.length ? totalBytes / items.length : 0,
    medianBytes: median,
    emptyFiles: buckets[0].count,
    largest: items.length ? [...items].sort(bySizeDesc)[0] : null,
    newest,
    oldest,
    depth,
    kinds: [...kinds.values()].sort(byBytes),
    extensions: [...extensions.values()].sort(byBytes),
    buckets,
  }
}

/** The n largest items. */
export function largestFiles(items, n = 100) {
  return [...items].sort(bySizeDesc).slice(0, n)
}

/** Folder tree with sizes: { name, path, bytes, files, folders: Map, items: [] }. */
export function buildTree(items, folders = [], rootName = '') {
  const root = { name: rootName, path: '', bytes: 0, files: 0, folders: new Map(), items: [] }
  const nodeFor = path => {
    let node = root
    if (!path) return node
    let current = ''
    for (const part of path.split('/')) {
      current = current ? `${current}/${part}` : part
      if (!node.folders.has(part)) node.folders.set(part, { name: part, path: current, bytes: 0, files: 0, folders: new Map(), items: [] })
      node = node.folders.get(part)
    }
    return node
  }
  for (const folder of folders) nodeFor(folder)
  for (const item of items) {
    const parent = nodeFor(dirname(item.path))
    parent.items.push(item)
    // Add the size to every folder on the way down.
    let node = root
    node.bytes += item.size; node.files++
    for (const part of dirname(item.path) ? dirname(item.path).split('/') : []) {
      node = node.folders.get(part)
      node.bytes += item.size; node.files++
    }
  }
  return root
}

/** Finds the node for a folder path, or null. */
export function nodeAt(root, path) {
  let node = root
  for (const part of path ? path.split('/') : []) {
    node = node.folders.get(part)
    if (!node) return null
  }
  return node
}

/** Children of a node, biggest first: [{ type: 'folder'|'file', name, path, bytes, files, item? }]. */
export function childrenBySize(node) {
  const list = [
    ...[...node.folders.values()].map(f => ({ type: 'folder', name: f.name, path: f.path, bytes: f.bytes, files: f.files })),
    ...node.items.map(item => ({ type: 'file', name: item.name, path: item.path, bytes: item.size, files: 1, item })),
  ]
  return list.sort((a, b) => b.bytes - a.bytes || (a.type === b.type ? naturalCompare(a.name, b.name) : a.type === 'folder' ? -1 : 1))
}

const isoDate = ms => (ms > 0 ? new Date(ms).toISOString() : '')

/** CSV of the file list (opens in Excel, Numbers and Google Sheets), with a byte order mark so Excel reads non-Latin names. */
export function fileListCsv(items) {
  const rows = [['Path', 'Name', 'Folder', 'Extension', 'Size (bytes)', 'Size', 'Last modified', 'Kind']]
  for (const item of [...items].sort((a, b) => naturalCompare(a.path, b.path))) {
    rows.push([item.path, item.name, dirname(item.path), extensionOf(item.name), item.size, formatBytes(item.size), formatDateTime(item.lastModified, { seconds: true }), kindOf(item.name)])
  }
  return toCsv(rows, { bom: true })
}

/** JSON of the file list. */
export function fileListJson(items, rootName = '') {
  const files = [...items].sort((a, b) => naturalCompare(a.path, b.path)).map(item => ({
    path: item.path, size: item.size, lastModified: isoDate(item.lastModified), type: item.type || null,
  }))
  return JSON.stringify({ folder: rootName || null, files: files.length, bytes: items.reduce((s, i) => s + i.size, 0), list: files }, null, 2)
}

/**
 * A text tree like the `tree` command:
 *   Photos/
 *   ├── 2023/
 *   │   └── beach.jpg  (2.1 MB)
 *   └── notes.txt  (2 KB)
 */
export function textTree(items, { rootName = '', folders = [], sizes = true, maxLines = 100000 } = {}) {
  const root = buildTree(items, folders, rootName)
  const lines = [`${rootName || 'Files'}/${sizes ? `  (${formatBytes(root.bytes)}, ${formatCount(root.files)} file${root.files === 1 ? '' : 's'})` : ''}`]
  const walk = (node, prefix) => {
    const subs = [...node.folders.values()].sort((a, b) => naturalCompare(a.name, b.name))
    const files = [...node.items].sort((a, b) => naturalCompare(a.name, b.name))
    const all = [...subs.map(f => ({ folder: f })), ...files.map(item => ({ item }))]
    all.forEach((child, i) => {
      if (lines.length >= maxLines) return
      const last = i === all.length - 1
      const branch = last ? '└── ' : '├── '
      if (child.folder) {
        lines.push(`${prefix}${branch}${child.folder.name}/${sizes ? `  (${formatBytes(child.folder.bytes)})` : ''}`)
        walk(child.folder, prefix + (last ? '    ' : '│   '))
      } else {
        lines.push(`${prefix}${branch}${child.item.name}${sizes ? `  (${formatBytes(child.item.size)})` : ''}`)
      }
    })
  }
  walk(root, '')
  if (lines.length >= maxLines) lines.push(`… (stopped after ${formatCount(maxLines)} lines)`)
  return lines.join('\n')
}
