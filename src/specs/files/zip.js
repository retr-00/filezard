// Create ZIP (FileTool spec).
// Maintainer exemplar for the file shell: run() reads File objects with
// arrayBuffer(), reports progress, and returns outputs plus stats. It runs in
// Node tests unchanged (Node has File and JSZip works there).
import JSZip from 'jszip'
import { formatBytes } from '../util.js'

const LEVELS = { store: 0, fast: 1, normal: 6, max: 9 }

/** A safe file name for the archive: no folders, no characters Windows rejects. */
export function archiveName(name) {
  const base = String(name || '')
    .replace(/\.zip$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '-')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return `${base || 'archive'}.zip`
}

/** Gives repeated names a counter: report.pdf, report (2).pdf, report (3).pdf. */
export function uniqueNames(names) {
  const used = new Set()
  return names.map(name => {
    const lower = n => n.toLowerCase()
    if (!used.has(lower(name))) { used.add(lower(name)); return name }
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    let n = 2
    while (used.has(lower(`${stem} (${n})${ext}`))) n++
    const next = `${stem} (${n})${ext}`
    used.add(lower(next))
    return next
  })
}

export const createZip = {
  accept: '*/*',
  multiple: true,
  dropLabel: 'Drop the files to put in the ZIP',
  actionLabel: 'Create ZIP',
  options: [
    { key: 'name', label: 'Archive name', type: 'text', default: 'archive', placeholder: 'archive' },
    {
      key: 'level', label: 'Compression', type: 'select', default: 'normal',
      choices: [
        { value: 'store', label: 'None (fastest, for photos and videos)' },
        { value: 'fast', label: 'Fast' },
        { value: 'normal', label: 'Normal' },
        { value: 'max', label: 'Maximum (slowest)' },
      ],
      help: 'Photos, videos and other ZIPs are already compressed and barely shrink.',
    },
  ],
  async run(files, options, { progress } = {}) {
    if (!files.length) return { error: 'Add at least one file.' }
    const zip = new JSZip()
    const names = uniqueNames(files.map(f => f.name || 'file'))
    let total = 0
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      progress?.(i / files.length * 0.3, `Reading ${file.name}`)
      const bytes = new Uint8Array(await file.arrayBuffer())
      total += bytes.length
      zip.file(names[i], bytes, { date: file.lastModified ? new Date(file.lastModified) : new Date() })
    }
    const level = LEVELS[options.level] ?? LEVELS.normal
    const data = await zip.generateAsync(
      { type: 'uint8array', compression: level === 0 ? 'STORE' : 'DEFLATE', compressionOptions: { level: level || 1 } },
      meta => progress?.(0.3 + (meta.percent / 100) * 0.7, 'Compressing'),
    )
    const saved = total ? Math.max(0, 1 - data.length / total) : 0
    const renamed = names.filter((n, i) => n !== files[i].name).length
    return {
      outputs: [{ name: archiveName(options.name), data, type: 'application/zip' }],
      stats: [
        { label: 'Files', value: String(files.length) },
        { label: 'Original size', value: formatBytes(total) },
        { label: 'ZIP size', value: formatBytes(data.length) },
        { label: 'Saved', value: `${Math.round(saved * 100)}%` },
      ],
      note: renamed ? `${renamed} file${renamed === 1 ? ' had' : 's had'} the same name as another, so a number was added.` : undefined,
    }
  },
}
