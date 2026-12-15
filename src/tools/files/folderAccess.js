// Browser folder access for the file tools. Uses the File System Access API where it
// exists (Chrome, Edge and Opera on computers) and falls back to folder inputs and
// drag-and-drop elsewhere. The scanning itself lives in src/specs/files/folder.js.
import { entryExists } from '../../specs/files/folder.js'

export { entryExists }

export function supportsFolderPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

/** Plain-words message for a failed folder pick or write. */
export function folderErrorMessage(error) {
  const name = error?.name
  if (name === 'SecurityError' || name === 'NotAllowedError') {
    return 'The browser did not allow access to that folder. Web pages cannot open system folders (such as Windows, Program Files or a whole drive); choose a folder inside them.'
  }
  if (name === 'NotFoundError') return 'That folder is no longer there.'
  if (name === 'QuotaExceededError') return 'The disk is full.'
  return 'That folder could not be opened.'
}

/** Opens the folder picker. Returns the handle, or null if the person cancelled. */
export async function pickFolder({ mode = 'read', id = 'filezard-folder' } = {}) {
  try {
    return await window.showDirectoryPicker({ mode, id })
  } catch (error) {
    if (error?.name === 'AbortError') return null
    throw new Error(folderErrorMessage(error))
  }
}

/**
 * Entries of dropped folders and files. Must be called during the drop event:
 * the browser empties the drop data as soon as the event is over.
 */
export function droppedEntries(dataTransfer) {
  const entries = []
  for (const item of Array.from(dataTransfer?.items || [])) {
    if (item.kind !== 'file') continue
    const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    if (entry) entries.push(entry)
  }
  return entries
}

/** A name not used yet in a directory: "photos", then "photos (2)", … */
export async function freeName(dir, name) {
  let candidate = name
  for (let n = 2; await entryExists(dir, candidate); n++) candidate = `${name} (${n})`
  return candidate
}

/** Creates (or opens) nested folders below a directory handle. */
export async function ensureFolders(root, segments) {
  let dir = root
  for (const segment of segments) dir = await dir.getDirectoryHandle(segment, { create: true })
  return dir
}

/**
 * Text notes in a folder, for executeRenames' recovery note: { write(name, text), remove(name) }.
 * A note never replaces a file that is already there.
 */
export function folderNotes(dir) {
  return {
    async write(name, text) {
      if (await entryExists(dir, name)) throw new Error('A file with that name is already there.')
      const handle = await dir.getFileHandle(name, { create: true })
      const writable = await handle.createWritable()
      try {
        await writable.write(text)
        await writable.close()
      } catch (error) {
        await writable.abort().catch(() => {})
        await dir.removeEntry(name).catch(() => {})
        throw error
      }
    },
    async remove(name) {
      await dir.removeEntry(name)
    },
  }
}

/** Rename adapter for executeRenames (src/specs/files/rename.js) on File System Access handles. */
export const handleRenameAdapter = {
  async exists(row, name) {
    return entryExists(row.item.parent, name)
  },
  async rename(row, from, to) {
    const handle = row.item.handle
    if (typeof handle?.move !== 'function') {
      const error = new Error('Renaming is not supported')
      error.name = 'NotSupportedError'
      throw error
    }
    await handle.move(to)
  },
}
