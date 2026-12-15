// File Info Viewer (FileTool spec): everything a browser can tell about one file
// without uploading it: size, real format, extension check, dates, image size,
// text encoding and line endings, byte entropy, SHA-256 and the first bytes.
import { detectType, extensionVerdict, verdictLabel, hasText, hasHex, indexOfBytes, u16le, u16be, u32le, u32be, HEAD_BYTES, TAIL_BYTES } from './file-type.js'
import { formatBytes, exactBytes, extensionOf, formatDateTime, formatCount, hexDump, entropy, sha256Hex, readSlice, pause } from './files-util.js'

export const HASH_LIMIT = 256 * 1024 * 1024
export const SAMPLE_BYTES = 1024 * 1024
const LINE_CHUNK = 4 * 1024 * 1024

const PNG_COLOUR = { 0: 'grayscale', 2: 'RGB colour', 3: 'indexed colour (palette)', 4: 'grayscale with transparency', 6: 'RGB colour with transparency' }

function jpegInfo(h) {
  let o = 2
  for (let guard = 0; guard < 10000 && o + 9 < h.length; guard++) {
    if (h[o] !== 0xff) return null
    const marker = h[o + 1]
    if (marker === 0xff) { o++; continue }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { o += 2; continue }
    if (marker === 0xd9 || marker === 0xda) return null
    const length = u16be(h, o + 2)
    if (length < 2) return null
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const components = h[o + 9]
      const notes = [components === 1 ? 'grayscale' : components === 4 ? 'CMYK colour' : 'colour']
      if ([0xc2, 0xc6, 0xca, 0xce].includes(marker)) notes.push('progressive')
      return { height: u16be(h, o + 5), width: u16be(h, o + 7), notes }
    }
    o += 2 + length
  }
  return null
}

function webpInfo(h) {
  if (hasText(h, 12, 'VP8 ') && hasHex(h, 23, '9D 01 2A')) {
    return { width: u16le(h, 26) & 0x3fff, height: u16le(h, 28) & 0x3fff, notes: ['lossy'] }
  }
  if (hasText(h, 12, 'VP8L') && h[20] === 0x2f) {
    const bits = u32le(h, 21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, notes: ['lossless'] }
  }
  if (hasText(h, 12, 'VP8X') && h.length >= 30) {
    const flags = h[20]
    const notes = []
    if (flags & 0x02) notes.push('animated')
    if (flags & 0x10) notes.push('with transparency')
    return { width: 1 + (h[24] | (h[25] << 8) | (h[26] << 16)), height: 1 + (h[27] | (h[28] << 8) | (h[29] << 16)), notes }
  }
  return null
}

function bmpInfo(h) {
  const dib = u32le(h, 14)
  if (dib === 12) return { width: u16le(h, 18), height: u16le(h, 20), notes: [`${u16le(h, 24)}-bit`] }
  if (dib < 40 || h.length < 30) return null
  const height = u32le(h, 22) | 0
  return { width: Math.abs(u32le(h, 18) | 0), height: Math.abs(height), notes: [`${u16le(h, 28)}-bit`] }
}

function iconInfo(h) {
  const count = u16le(h, 4)
  let width = 0
  let height = 0
  for (let i = 0; i < count && 6 + i * 16 + 2 <= h.length; i++) {
    const w = h[6 + i * 16] || 256
    const ht = h[7 + i * 16] || 256
    if (w * ht > width * height) { width = w; height = ht }
  }
  return width ? { width, height, notes: [`${count} size${count === 1 ? '' : 's'} inside, largest shown`] } : null
}

/** Pixel size (and a few notes) read from an image header, or null. */
export function imageInfo(h, typeId) {
  switch (typeId) {
    case 'png':
    case 'apng': {
      if (!hasText(h, 12, 'IHDR')) return null
      const notes = [`${h[24]}-bit`, PNG_COLOUR[h[25]] || 'colour']
      if (h[28] === 1) notes.push('interlaced')
      const actl = indexOfBytes(h, 'acTL')
      if (typeId === 'apng' && actl !== -1) notes.push(`animated, ${formatCount(u32be(h, actl + 4))} frames`)
      return { width: u32be(h, 16), height: u32be(h, 20), notes }
    }
    case 'gif': {
      const notes = indexOfBytes(h, 'NETSCAPE2.0') !== -1 ? ['animated'] : []
      return { width: u16le(h, 6), height: u16le(h, 8), notes }
    }
    case 'jpeg': return jpegInfo(h)
    case 'webp': return webpInfo(h)
    case 'bmp': return bmpInfo(h)
    case 'ico':
    case 'cur': return iconInfo(h)
    case 'psd':
    case 'psb': return { width: u32be(h, 18), height: u32be(h, 14), notes: [`${u16be(h, 12)} channels`, `${u16be(h, 22)}-bit`] }
    case 'qoi': return { width: u32be(h, 4), height: u32be(h, 8), notes: [] }
    default: return null
  }
}

/** Number of entries recorded at the end of a ZIP file, or null. */
export function zipEntryCount(tail) {
  let o = -1
  for (let i = tail.length - 22; i >= Math.max(0, tail.length - 22 - 65535); i--) {
    if (hasHex(tail, i, '50 4B 05 06')) { o = i; break }
  }
  if (o === -1) return null
  const count = u16le(tail, o + 10)
  return count === 0xffff ? 'more than 65,535' : formatCount(count)
}

/** Line breaks in bytes: { crlf, lf, cr, endsWithBreak }. `state` carries a CR across chunks. */
export function countBreaks(bytes, state = { crlf: 0, lf: 0, cr: 0, pendingCr: false, last: -1 }) {
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (state.pendingCr) {
      state.pendingCr = false
      if (b === 0x0a) { state.crlf++; state.last = b; continue }
      state.cr++
    }
    if (b === 0x0d) state.pendingCr = true
    else if (b === 0x0a) state.lf++
    state.last = b
  }
  return state
}

/** Finishes countBreaks: { lines, crlf, lf, cr }. */
export function finishBreaks(state, size) {
  const result = { crlf: state.crlf, lf: state.lf, cr: state.cr + (state.pendingCr ? 1 : 0) }
  const breaks = result.crlf + result.lf + result.cr
  const endsWithBreak = state.last === 0x0a || state.last === 0x0d
  result.lines = size === 0 ? 0 : breaks + (endsWithBreak ? 0 : 1)
  return result
}

/** "Windows (CRLF)", "Unix and macOS (LF)", "Mixed: …" or "No line breaks". */
export function lineEndingLabel({ crlf, lf, cr }) {
  const kinds = [[crlf, 'Windows (CRLF)'], [lf, 'Unix and macOS (LF)'], [cr, 'Classic Mac (CR)']].filter(([n]) => n > 0)
  if (!kinds.length) return 'No line breaks'
  if (kinds.length === 1) return kinds[0][1]
  return `Mixed: ${kinds.map(([n, label]) => `${formatCount(n)} ${label}`).join(', ')}`
}

/** Plain-words reading of an entropy value. */
export function entropyLabel(bits) {
  if (bits >= 7.5) return 'looks compressed or encrypted'
  if (bits >= 6) return 'dense binary data'
  if (bits >= 3) return 'typical of text or structured data'
  return 'very repetitive'
}

const ZIP_BASED = new Set(['zip', 'docx', 'xlsx', 'pptx', 'vsdx', 'epub', 'odt', 'ods', 'odp', 'odg', 'jar', 'apk', 'ipa', 'whl', 'nupkg', 'vsix', 'kmz', '3mf'])

const KIND_LABEL = { image: 'Image', audio: 'Audio', video: 'Video', document: 'Document', archive: 'Archive or disk image', program: 'Program or app package', data: 'Data', font: 'Font', text: 'Text', code: 'Code', other: 'Other' }

async function countFileLines(file, progress) {
  const state = { crlf: 0, lf: 0, cr: 0, pendingCr: false, last: -1 }
  for (let start = 0; start < file.size; start += LINE_CHUNK) {
    progress?.(0.2 + 0.6 * (start / file.size), 'Counting lines')
    countBreaks(await readSlice(file, start, Math.min(file.size, start + LINE_CHUNK)), state)
    await pause()
  }
  return finishBreaks(state, file.size)
}

export const fileInfoViewer = {
  accept: '*/*',
  auto: true,
  monospace: true,
  dropLabel: 'Drop a file to inspect',
  options: [
    { key: 'hash', label: 'Calculate the SHA-256 checksum', type: 'toggle', default: true, help: 'For files up to 256 MB.' },
    {
      key: 'dump', label: 'First bytes (hex)', type: 'select', default: 256,
      choices: [{ value: 0, label: 'Hide' }, { value: 256, label: 'Show 256 bytes' }, { value: 1024, label: 'Show 1 KB' }, { value: 4096, label: 'Show 4 KB' }],
    },
  ],
  async run(files, options, { progress } = {}) {
    const file = files[0]
    if (!file) return { error: 'Add a file to inspect.' }
    const size = file.size
    progress?.(0.05, 'Reading the start of the file')
    const sample = await readSlice(file, 0, Math.min(size, SAMPLE_BYTES))
    const tail = size > sample.length ? await readSlice(file, Math.max(0, size - TAIL_BYTES), size) : null
    const type = size ? detectType(sample.length > HEAD_BYTES && !looksTextual(sample) ? sample.subarray(0, HEAD_BYTES) : sample, { tail, size }) : null
    const verdict = extensionVerdict(file.name, type, size)
    const ext = extensionOf(file.name)
    const rows = [
      ['File name', file.name],
      ['Size', `${exactBytes(size)} (${formatBytes(size)})`],
      ['Extension', ext ? `.${ext}` : 'None'],
      ['Type given by your browser', file.type || 'None (your browser did not recognise the extension)'],
      ['Detected format', type ? `${type.name}${type.text ? ' (judged from the content)' : ''}` : size ? 'Not recognised' : 'Empty file'],
    ]
    if (type) rows.push(['MIME type of the content', type.mime], ['Kind', KIND_LABEL[type.category] || 'Other'])
    rows.push(['Extension check', verdictLabel(verdict, type)])
    rows.push(['Last modified', formatDateTime(file.lastModified, { seconds: true })])

    const image = type && imageInfo(sample, type.id)
    if (image && image.width && image.height) {
      rows.push(['Image size', `${formatCount(image.width)} × ${formatCount(image.height)} pixels${image.notes.length ? ` (${image.notes.join(', ')})` : ''}`])
    }
    if (type?.id === 'pdf') {
      const version = /%PDF-(\d\.\d)/.exec(new TextDecoder('latin1').decode(sample.subarray(0, 1024)))?.[1]
      if (version) rows.push(['PDF version', version])
    }
    if (type && ZIP_BASED.has(type.id)) {
      const count = zipEntryCount(tail || sample)
      if (count) rows.push(['Items inside', count])
    }
    if (type?.text) {
      rows.push(['Text encoding', type.encoding || 'Unknown'])
      if (!/^UTF-(16|32)/.test(type.encoding || '')) {
        const breaks = size <= sample.length ? finishBreaks(countBreaks(sample), size) : await countFileLines(file, progress)
        rows.push(['Lines', formatCount(breaks.lines)], ['Line endings', lineEndingLabel(breaks)])
      }
    }
    if (size) {
      const bits = entropy(sample)
      rows.push([`Byte entropy${size > sample.length ? ' (first 1 MB)' : ''}`, `${bits.toFixed(2)} of 8 bits per byte: ${entropyLabel(bits)}`])
    }

    let hash = null
    let note
    if (options.hash) {
      if (size <= HASH_LIMIT) {
        progress?.(0.85, 'Calculating SHA-256')
        try {
          hash = await sha256Hex(size <= sample.length ? sample : await file.arrayBuffer())
          rows.push(['SHA-256', hash])
        } catch {
          note = 'The SHA-256 checksum could not be calculated (the browser ran out of memory).'
        }
      } else note = `The SHA-256 checksum is only calculated for files up to ${formatBytes(HASH_LIMIT)}.`
    }

    const dump = Number(options.dump) || 0
    return {
      stats: [
        { label: 'Size', value: formatBytes(size) },
        { label: 'Format', value: type ? type.name : size ? 'Not recognised' : 'Empty' },
        { label: 'Extension', value: verdict.status === 'match' || verdict.status === 'container' ? 'Matches' : verdict.status === 'mismatch' ? 'Does not match' : verdict.status === 'none' ? 'None' : '—' },
        { label: 'Modified', value: formatDateTime(file.lastModified) },
      ],
      table: { columns: ['Property', 'Value'], rows },
      text: dump && size ? hexDump(sample.subarray(0, dump)) : undefined,
      textLabel: dump && size ? `First ${formatBytes(Math.min(dump, size))} as hex` : undefined,
      note,
    }
  },
}

// Text files are judged on the whole 1 MB sample; binary signatures only need the head.
function looksTextual(bytes) {
  const n = Math.min(bytes.length, 4096)
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return false
  return true
}
