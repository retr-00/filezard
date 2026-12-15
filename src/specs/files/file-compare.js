// Compare Two Files (FileTool spec): a byte-for-byte comparison that reads both
// files in chunks, so large files stay responsive and never load whole.
import { readSlice, pause, formatBytes, formatCount, hexDump, toHex } from './files-util.js'

export const CHUNK_BYTES = 4 * 1024 * 1024
export const MAX_RANGES = 200
const PREVIEW = 8

/**
 * Compares two Files or Blobs.
 * Returns {
 *   identical, sizeA, sizeB, shared (bytes both files have),
 *   firstDiff (offset of the first difference, -1 if none),
 *   differing (differing bytes within the shared length),
 *   ranges: [{ start, end, a, b }] (runs of differing bytes, at most maxRanges; a/b are hex previews),
 *   rangeCount (all runs), line, column (1-based position of the first difference when the start looks like text)
 * }
 */
export async function compareFiles(fileA, fileB, { chunkSize = CHUNK_BYTES, maxRanges = MAX_RANGES, progress } = {}) {
  const sizeA = fileA.size
  const sizeB = fileB.size
  const shared = Math.min(sizeA, sizeB)
  const total = Math.max(shared, 1)
  let firstDiff = -1
  let differing = 0
  let rangeCount = 0
  const ranges = []
  let open = null
  let line = 1
  let column = 1
  let binary = false

  const close = end => {
    if (ranges.length < maxRanges) {
      const length = Math.min(PREVIEW, end - open.start)
      ranges.push({ start: open.start, end, a: toHex(open.a.subarray(0, length)), b: toHex(open.b.subarray(0, length)) })
    }
    open = null
  }

  for (let start = 0; start < shared; start += chunkSize) {
    const end = Math.min(shared, start + chunkSize)
    const [x, y] = await Promise.all([readSlice(fileA, start, end), readSlice(fileB, start, end)])
    for (let i = 0; i < x.length; i++) {
      const byte = x[i]
      if (byte !== y[i]) {
        differing++
        if (firstDiff === -1) firstDiff = start + i
        if (!open) {
          rangeCount++
          open = { start: start + i, a: x.slice(i, i + PREVIEW), b: y.slice(i, i + PREVIEW) }
        }
      } else {
        if (open) close(start + i)
        if (firstDiff === -1) {
          // Position of the first difference, counted in lines and characters.
          if (byte === 0) binary = true
          else if (byte === 0x0a) { line++; column = 1 } else if ((byte & 0xc0) !== 0x80) column++
        }
      }
    }
    progress?.(end / total, 'Comparing')
    await pause()
  }
  if (open) close(shared)
  if (firstDiff === -1 && sizeA !== sizeB) firstDiff = shared
  const identical = firstDiff === -1
  const position = !identical && !binary && firstDiff < Infinity ? { line, column } : {}
  return { identical, sizeA, sizeB, shared, firstDiff, differing, ranges, rangeCount, ...position }
}

/** Share of byte positions that hold the same value in both files (0–1). */
export function similarity({ sizeA, sizeB, shared, differing }) {
  const longest = Math.max(sizeA, sizeB)
  return longest ? (shared - differing) / longest : 1
}

/** "1,234 (0x4D2)" */
export function offsetLabel(offset) {
  return `${formatCount(offset)} (0x${offset.toString(16).toUpperCase()})`
}

/** Hex dumps of both files around an offset; differing bytes appear as [XX]. */
export async function diffContext(fileA, fileB, offset, { before = 16, length = 48 } = {}) {
  const start = Math.max(0, Math.floor((offset - before) / 16) * 16)
  const end = start + length
  const [a, b] = await Promise.all([readSlice(fileA, start, Math.min(end, fileA.size)), readSlice(fileB, start, Math.min(end, fileB.size))])
  const marks = new Set()
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) marks.add(start + i)
  return { a: a.length ? hexDump(a, { start, marks }) : '(the file ends before this point)', b: b.length ? hexDump(b, { start, marks }) : '(the file ends before this point)' }
}

const pct = value => `${(Math.floor(value * 1000) / 10).toFixed(1)}%`

export const compareTwoFiles = {
  accept: '*/*',
  multiple: true,
  minFiles: 2,
  maxFiles: 2,
  ordered: true,
  auto: true,
  monospace: true,
  dropLabel: 'Drop the two files to compare',
  async run(files, options, { progress } = {}) {
    if (files.length !== 2) return { error: `Choose exactly two files to compare (there ${files.length === 1 ? 'is 1' : `are ${files.length}`} now).` }
    const [a, b] = files
    const result = await compareFiles(a, b, { progress })
    const sizes = [
      { label: 'File A size', value: formatBytes(result.sizeA) },
      { label: 'File B size', value: formatBytes(result.sizeB) },
    ]
    if (result.identical) {
      return {
        stats: [{ label: 'Result', value: 'Identical' }, ...sizes, { label: 'Matching bytes', value: '100%' }],
        note: result.sizeA ? `Every one of the ${formatCount(result.sizeA)} bytes is the same in “${a.name}” and “${b.name}”.` : 'Both files are empty.',
      }
    }
    const extra = Math.abs(result.sizeA - result.sizeB)
    const longer = result.sizeA > result.sizeB ? 'A' : 'B'
    const rows = result.ranges.map(r => [offsetLabel(r.start), offsetLabel(r.end - 1), formatCount(r.end - r.start), r.a, r.b])
    if (extra) rows.push([offsetLabel(result.shared), offsetLabel(Math.max(result.sizeA, result.sizeB) - 1), formatCount(extra), longer === 'A' ? 'extra bytes' : '(ended)', longer === 'B' ? 'extra bytes' : '(ended)'])
    const context = await diffContext(a, b, result.firstDiff)
    const notes = []
    if (!result.differing && extra) notes.push(`File ${longer} is the other file plus ${formatCount(extra)} extra byte${extra === 1 ? '' : 's'} at the end.`)
    if (result.rangeCount > result.ranges.length) notes.push(`The table lists the first ${formatCount(result.ranges.length)} of ${formatCount(result.rangeCount)} changed stretches.`)
    if (result.line) notes.push('These look like text files: for a line-by-line view, use the Text Diff tool.')
    const where = result.line ? ` (line ${formatCount(result.line)}, character ${formatCount(result.column)})` : ''
    return {
      stats: [
        { label: 'Result', value: 'Different' },
        ...sizes,
        { label: 'First difference at byte', value: `${offsetLabel(result.firstDiff)}${where}` },
        { label: 'Bytes that differ', value: formatCount(result.differing + extra) },
        { label: 'Matching bytes', value: pct(similarity(result)) },
      ],
      table: { columns: ['From byte', 'To byte', 'Length', `File A (${a.name})`, `File B (${b.name})`], rows },
      text: `File A: ${a.name}\n${context.a}\n\nFile B: ${b.name}\n${context.b}`,
      textLabel: 'Bytes around the first difference ([XX] marks a difference)',
      note: notes.join(' ') || undefined,
    }
  },
}
