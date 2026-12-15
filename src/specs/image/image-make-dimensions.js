// Image Dimensions Checker (FileTool spec): width, height, shape and print size of many
// pictures at once, read from the files' own headers (no decoding, nothing uploaded).
// Rotated phone photos are reported the way they are shown: the EXIF orientation of JPEG
// and TIFF and the rotation box of HEIC/AVIF are taken into account. All of it is pure
// byte reading, tested in Node; the browser decodes a picture only when its header is
// not understood.
import { imageInfo } from '../security/image-info.js'
import { parseSvg, svgSize } from '../design/svg-tools.js'
import { readIco } from './image-make-ico.js'
import { formatBytes, formatNumber } from '../util.js'
import { toCsv } from '../files/files-util.js'

const text = (b, start, length) => String.fromCharCode(...b.subarray(start, start + length))

/** Orientation (1–8) and resolution from a TIFF block (EXIF data or a TIFF file). */
export function tiffTags(b, start = 0) {
  if (start + 8 > b.length) return {}
  const order = text(b, start, 2)
  if (order !== 'II' && order !== 'MM') return {}
  const le = order === 'II'
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const u16 = o => view.getUint16(start + o, le)
  const u32 = o => view.getUint32(start + o, le)
  const ifd = u32(4)
  if (start + ifd + 2 > b.length) return {}
  const count = u16(ifd)
  const out = {}
  const rational = o => {
    const at = u32(o)
    if (start + at + 8 > b.length) return null
    const den = u32(at + 4)
    return den ? u32(at) / den : null
  }
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    if (start + e + 12 > b.length) break
    const tag = u16(e)
    if (tag === 0x0112) out.orientation = u16(e + 8)
    else if (tag === 0x011a) out.xResolution = rational(e + 8)
    else if (tag === 0x011b) out.yResolution = rational(e + 8)
    else if (tag === 0x0128) out.resolutionUnit = u16(e + 8)
  }
  return out
}

/** EXIF tags and JFIF density of a JPEG. */
export function jpegMeta(b) {
  const out = {}
  let pos = 2
  while (pos + 4 <= b.length && b[pos] === 0xff) {
    const marker = b[pos + 1]
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { pos += marker === 0xff ? 1 : 2; continue }
    if (marker === 0xda || marker === 0xd9) break
    const length = (b[pos + 2] << 8) | b[pos + 3]
    if (marker === 0xe0 && text(b, pos + 4, 5) === 'JFIF\0' && pos + 16 <= b.length) {
      const units = b[pos + 11]
      const x = (b[pos + 12] << 8) | b[pos + 13]
      const y = (b[pos + 14] << 8) | b[pos + 15]
      if (units === 1 || units === 2) out.jfif = { x: units === 2 ? x * 2.54 : x, y: units === 2 ? y * 2.54 : y }
    } else if (marker === 0xe1 && text(b, pos + 4, 6) === 'Exif\0\0') {
      out.exif = tiffTags(b, pos + 10)
    }
    pos += 2 + length
  }
  return out
}

/** pHYs density of a PNG in dots per inch, or null. */
export function pngDpi(b) {
  for (let pos = 8; pos + 12 <= b.length;) {
    const length = ((b[pos] << 24) | (b[pos + 1] << 16) | (b[pos + 2] << 8) | b[pos + 3]) >>> 0
    const type = text(b, pos + 4, 4)
    if (type === 'pHYs' && pos + 17 <= b.length) {
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
      if (b[pos + 16] !== 1) return null
      return { x: view.getUint32(pos + 8) * 0.0254, y: view.getUint32(pos + 12) * 0.0254 }
    }
    if (type === 'IDAT' || type === 'IEND') return null
    pos += 12 + length
  }
  return null
}

/** Quarter turns (0–3, anticlockwise) from the first 'irot' box of a HEIF/AVIF file. */
export function heifRotation(b) {
  // A 9-byte box: size, 'irot', then the angle byte at i + 4.
  const limit = Math.min(b.length - 5, 1 << 20)
  for (let i = 4; i <= limit; i++) {
    if (b[i] === 0x69 && b[i + 1] === 0x72 && b[i + 2] === 0x6f && b[i + 3] === 0x74) {
      const size = ((b[i - 4] << 24) | (b[i - 3] << 16) | (b[i - 2] << 8) | b[i - 1]) >>> 0
      if (size === 9) return b[i + 4] & 3
    }
  }
  return 0
}

const dpiOf = (x, y) => (x > 0 && y > 0 ? { x, y } : null)

/** Everything about one file's pixel size: null when it is not a picture we can read. */
export function describeImage(bytes, name = '') {
  const info = imageInfo(bytes)
  if (info) {
    let swapped = false
    let dpi = null
    if (info.format === 'JPEG') {
      const meta = jpegMeta(bytes)
      swapped = (meta.exif?.orientation ?? 1) >= 5
      if (meta.exif?.xResolution && meta.exif.resolutionUnit !== 1) {
        const k = meta.exif.resolutionUnit === 3 ? 2.54 : 1
        dpi = dpiOf(meta.exif.xResolution * k, (meta.exif.yResolution ?? meta.exif.xResolution) * k)
      }
      if (meta.jfif) dpi = dpiOf(meta.jfif.x, meta.jfif.y) || dpi
    } else if (info.format === 'TIFF') {
      const tags = tiffTags(bytes)
      swapped = (tags.orientation ?? 1) >= 5
      if (tags.xResolution && tags.resolutionUnit !== 1) {
        const k = tags.resolutionUnit === 3 ? 2.54 : 1
        dpi = dpiOf(tags.xResolution * k, (tags.yResolution ?? tags.xResolution) * k)
      }
    } else if (info.format === 'PNG') {
      dpi = pngDpi(bytes)
    } else if (info.format === 'HEIC' || info.format === 'HEIF' || info.format === 'AVIF') {
      swapped = heifRotation(bytes) % 2 === 1
    }
    if (!info.width || !info.height) return { format: info.format, width: null, height: null, dpi, rotated: false }
    return {
      format: info.format,
      width: swapped ? info.height : info.width,
      height: swapped ? info.width : info.height,
      stored: swapped ? { width: info.width, height: info.height } : null,
      rotated: swapped,
      dpi,
    }
  }
  if (/\.svgz?$/i.test(name) || /^\s*(<\?xml|<svg|<!--)/i.test(new TextDecoder().decode(bytes.subarray(0, 256)))) {
    const parsed = parseSvg(new TextDecoder().decode(bytes))
    if (parsed.error) return null
    const size = svgSize(parsed.root.attrs)
    return { format: 'SVG', width: size.width, height: size.height, vector: true, source: size.source, dpi: null, rotated: false }
  }
  if (bytes.length >= 6 && bytes[0] === 0 && bytes[1] === 0 && (bytes[2] === 1 || bytes[2] === 2) && bytes[3] === 0) {
    try {
      const ico = readIco(bytes)
      const largest = ico.entries.reduce((a, e) => (e.width * e.height > a.width * a.height ? e : a))
      return { format: ico.type === 'cursor' ? 'CUR' : 'ICO', width: largest.width, height: largest.height, sizes: ico.entries.map(e => e.width), dpi: null, rotated: false }
    } catch {
      return null
    }
  }
  return null
}

const COMMON_RATIOS = [[1, 1], [5, 4], [4, 3], [3, 2], [16, 10], [16, 9], [2, 1], [21, 9], [3, 1], [4, 5], [3, 4], [2, 3], [10, 16], [9, 16], [1, 2]]
const gcd = (a, b) => (b ? gcd(b, a % b) : a)

/** "16:9", or "≈ 16:9" when the exact ratio has big numbers, plus the decimal ratio. */
export function aspectRatio(width, height) {
  const w = Math.round(width)
  const h = Math.round(height)
  if (!(w > 0 && h > 0)) return { label: '—', decimal: null }
  const d = gcd(w, h)
  const rw = w / d
  const rh = h / d
  const decimal = w / h
  if (rw <= 32 && rh <= 32) return { label: `${rw}:${rh}`, decimal }
  const [nw, nh] = COMMON_RATIOS.reduce((best, r) => (Math.abs(Math.log(r[0] / r[1] / decimal)) < Math.abs(Math.log(best[0] / best[1] / decimal)) ? r : best))
  if (Math.abs(Math.log(nw / nh / decimal)) < 0.02) return { label: `≈ ${nw}:${nh}`, decimal }
  return { label: decimal >= 1 ? `${formatNumber(decimal, 2)}:1` : `1:${formatNumber(1 / decimal, 2)}`, decimal }
}

/** "13.33 × 10 in (33.9 × 25.4 cm)" for a size printed at dpi. */
export function printSize(width, height, dpi) {
  const wi = width / dpi.x
  const hi = height / dpi.y
  return `${formatNumber(wi, 2)} × ${formatNumber(hi, 2)} in (${formatNumber(wi * 2.54, 1)} × ${formatNumber(hi * 2.54, 1)} cm)`
}

const orientationOf = (w, h) => (w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait')
/** Headers are read from the first megabyte; more only when the size is not there (SVG, TIFF with its directory at the end). */
const HEAD_READ = 1024 * 1024
const MAX_READ = 64 * 1024 * 1024

/** What describeImage() makes of a file, reading as little of it as it can. */
export async function describeFile(file) {
  let info = describeImage(new Uint8Array(await file.slice(0, HEAD_READ).arrayBuffer()), file.name)
  if ((!info || !info.width) && file.size > HEAD_READ) {
    info = describeImage(new Uint8Array(await file.slice(0, MAX_READ).arrayBuffer()), file.name)
  }
  return info
}

/** The report rows for described files: [{ name, size, info }]. */
export function dimensionReport(items) {
  const columns = ['File', 'Format', 'Width', 'Height', 'Aspect ratio', 'Megapixels', 'Resolution', 'File size']
  const rows = []
  const raw = []
  for (const { name, size, info } of items) {
    if (!info || !info.width) {
      rows.push([name, info?.format || 'Not recognised', '—', '—', '—', '—', '—', formatBytes(size)])
      raw.push([name, info?.format || '', '', '', '', '', '', String(size)])
      continue
    }
    const w = Math.round(info.width)
    const h = Math.round(info.height)
    const ratio = aspectRatio(w, h).label
    const mp = (w * h) / 1e6
    rows.push([
      name, info.format, `${formatNumber(w)} px`, `${formatNumber(h)} px`, ratio,
      info.vector ? 'Vector' : formatNumber(mp, 2),
      info.dpi ? `${formatNumber(info.dpi.x, 0)} dpi` : '—',
      formatBytes(size),
    ])
    raw.push([name, info.format, String(w), String(h), ratio, info.vector ? '' : String(Math.round(mp * 100) / 100), info.dpi ? String(Math.round(info.dpi.x)) : '', String(size)])
  }
  // The spreadsheet gets plain numbers: pixels, dots per inch and bytes.
  const csvColumns = ['File', 'Format', 'Width (px)', 'Height (px)', 'Aspect ratio', 'Megapixels', 'DPI', 'Bytes']
  return { columns, rows, csv: toCsv([csvColumns, ...raw]) }
}

export const imageDimensions = {
  accept: 'image/*,.svg,.ico,.cur,.heic,.heif,.avif,.tif,.tiff',
  multiple: true,
  auto: true,
  dropLabel: 'Drop pictures to measure',
  notes: 'Sizes are read from each file’s header, so even large folders of photos are measured quickly. Phone photos that are stored sideways are shown the way they appear.',
  async run(files, o, { progress, signal } = {}) {
    const items = []
    for (let i = 0; i < files.length; i++) {
      signal?.throwIfAborted?.()
      const file = files[i]
      progress?.(i / files.length, `Reading ${file.name}`)
      let info = await describeFile(file)
      if ((!info || !info.width) && typeof createImageBitmap === 'function') {
        // A format the headers did not tell us about: let the browser decode it.
        try {
          const bitmap = await createImageBitmap(file)
          info = { format: info?.format || (file.type.replace(/^image\//, '').toUpperCase() || 'Image'), width: bitmap.width, height: bitmap.height, dpi: null, rotated: false }
          bitmap.close?.()
        } catch {
          // Not a picture this browser can open either.
        }
      }
      items.push({ name: file.name, size: file.size, info })
    }
    const report = dimensionReport(items)
    const readable = items.filter(item => item.info?.width)
    if (!readable.length) return { error: files.length === 1 ? 'This file is not a picture whose size could be read.' : 'None of these files are pictures whose size could be read.' }
    const result = { table: { columns: report.columns, rows: report.rows } }
    if (items.length === 1) {
      const { info, size } = items[0]
      const w = Math.round(info.width)
      const h = Math.round(info.height)
      const ratio = aspectRatio(w, h)
      result.stats = [
        { label: 'Width', value: `${formatNumber(w)} px` },
        { label: 'Height', value: `${formatNumber(h)} px` },
        { label: 'Aspect ratio', value: ratio.label, hint: ratio.decimal ? `${formatNumber(ratio.decimal, 3)} to 1` : undefined },
        { label: 'Megapixels', value: info.vector ? 'Vector' : formatNumber((w * h) / 1e6, 2) },
        { label: 'Orientation', value: orientationOf(w, h) },
        { label: 'Format', value: info.format },
        { label: info.dpi ? `Print size at ${formatNumber(info.dpi.x, 0)} dpi` : 'Print size at 300 dpi', value: printSize(w, h, info.dpi || { x: 300, y: 300 }) },
        { label: 'File size', value: formatBytes(size) },
      ]
      const notes = []
      if (info.rotated) notes.push(`Stored as ${info.stored.width} × ${info.stored.height} and turned when shown, as phone cameras do.`)
      if (info.vector) notes.push(`SVG is a vector format: it can be drawn at any size. This is its own size (from its ${info.source}).`)
      if (info.sizes?.length > 1) notes.push(`The icon holds ${info.sizes.length} sizes; the largest is shown.`)
      if (notes.length) result.note = notes.join(' ')
    } else {
      result.stats = [
        { label: 'Pictures', value: String(readable.length) },
        { label: 'Largest', value: (() => { const big = readable.reduce((a, b) => (b.info.width * b.info.height > a.info.width * a.info.height ? b : a)); return `${Math.round(big.info.width)} × ${Math.round(big.info.height)}` })() },
      ]
      result.text = report.csv
      result.textLabel = 'Spreadsheet (CSV)'
      result.textFilename = 'image-dimensions.csv'
      if (readable.length < items.length) result.note = `${items.length - readable.length} file${items.length - readable.length === 1 ? ' is' : 's are'} not ${items.length - readable.length === 1 ? 'a picture' : 'pictures'} whose size could be read.`
    }
    return result
  },
}
