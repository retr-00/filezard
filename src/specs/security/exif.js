// EXIF Viewer (FileTool spec): image details (format, size, camera, GPS) and every
// metadata tag exifr can read (EXIF, GPS, XMP, IPTC, ICC, JFIF, PNG text), plus
// JPEG comments and a list of the metadata blocks the file holds. exifr has no
// WebP reader, so the EXIF and XMP chunks of WebP files are lifted out here and
// handed to it. exifr always gets bytes, never a File or a string (a string
// would be fetched as a URL). A file that is cut short or damaged gets a warning,
// and the complete blocks before the damage are still read and shown.
import * as exifrModule from 'exifr'
import { formatBytes, formatNumber } from '../util.js'
import { imageInfo } from './image-info.js'
import { ImageFormatError, detectFormat, stripMetadata, webpChunks } from './metadata.js'

/**
 * exifr's functions from its module namespace. The browser build (dist/full.esm.mjs,
 * what Vite bundles) has them as named exports and its default export lacks
 * sidecar(); Node loads the UMD build, where they hang off the default export.
 */
export function exifrApi(mod) {
  const pick = name => (typeof mod?.[name] === 'function' ? mod[name] : mod?.default?.[name])
  return { parse: pick('parse'), sidecar: pick('sidecar') }
}
const exifr = exifrApi(exifrModule)

const OPTIONS = {
  tiff: true, ifd0: true, exif: true, gps: true, interop: true, ifd1: true, makerNote: false, userComment: true,
  xmp: true, icc: true, iptc: true, jfif: true, ihdr: true,
  mergeOutput: false, translateKeys: true, translateValues: true, reviveValues: true, sanitize: true, silentErrors: true,
}

const SECTIONS = {
  ifd0: 'Image', exif: 'Camera settings', gps: 'GPS', ifd1: 'Thumbnail', interop: 'Interoperability',
  xmp: 'XMP', iptc: 'IPTC', icc: 'Colour profile', jfif: 'JFIF', ihdr: 'PNG',
}
const SKIP = new Set(['errors', 'xmlns'])
// Groups that describe the file format or colours, not the person or the camera:
// a file with only these has no metadata worth removing.
const TECHNICAL = new Set(['jfif', 'ihdr', 'icc'])

/** Whether any group or comment holds metadata beyond the technical file headers. */
export const hasPersonalMetadata = (groups, comments = []) => comments.length > 0 || Object.keys(groups).some(g => !TECHNICAL.has(g))
const MAX_ROWS = 1500
const MAX_TEXT = 300

const pad = n => String(n).padStart(2, '0')

/** EXIF dates have no time zone; exifr reads them as local time, so they are written back the same way. */
export function formatDate(date) {
  if (Number.isNaN(date.getTime())) return 'Invalid date'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

const shorten = s => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}… (${formatNumber(s.length)} characters)` : s)

/** A tag value as display text. */
export function formatValue(value) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return formatDate(value)
  if (ArrayBuffer.isView(value)) return `(${formatNumber(value.byteLength)} bytes of binary data)`
  if (Array.isArray(value)) {
    const shown = value.slice(0, 24).map(formatValue).join(', ')
    return value.length > 24 ? `${shown}, … (${formatNumber(value.length)} values)` : shown
  }
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : formatNumber(value, 6)
  if (typeof value === 'object') return shorten(JSON.stringify(value, (_, v) => (ArrayBuffer.isView(v) ? `(${v.byteLength} bytes)` : v instanceof Date ? formatDate(v) : v)))
  return shorten(String(value).trim())
}

/** "1/125 s", "2.5 s". */
export function formatExposureTime(seconds) {
  if (!(seconds > 0)) return ''
  if (seconds >= 1) return `${formatNumber(seconds, 1)} s`
  return `1/${Math.round(1 / seconds)} s`
}

/** Text of the comment (COM) segments of a JPEG, which exifr does not read. */
export function jpegComments(bytes) {
  const out = []
  let pos = 2
  while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
    const marker = bytes[pos + 1]
    if (marker === 0xda || marker === 0xd9) break
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { pos += marker === 0xff ? 1 : 2; continue }
    const length = (bytes[pos + 2] << 8) | bytes[pos + 3]
    if (marker === 0xfe) out.push(new TextDecoder('utf-8').decode(bytes.subarray(pos + 4, pos + 2 + length)).replace(/\0+$/, ''))
    pos += 2 + length
  }
  return out
}

const DAMAGED_NOTE = 'This file seems damaged or cut off, so some metadata may be missing.'

const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const JPEG_END = [0xff, 0xd9]
const PNG_END = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82] // an empty IEND chunk with its CRC

function closeWith(start, end) {
  const out = new Uint8Array(start.length + end.length)
  out.set(start)
  out.set(end, start.length)
  return out
}

/**
 * The complete start of a JPEG or PNG: every complete block before any damage
 * (for a JPEG, before the image data, which comes after the metadata), closed
 * with an end marker; data after a PNG's end chunk is left out. exifr reads
 * nothing at all from a file in which one block runs past the end, or from a PNG
 * with data after its end chunk, but it reads this. Other formats are returned as they are.
 */
export function intactPart(bytes) {
  const format = detectFormat(bytes)
  if (format === 'jpeg') {
    let pos = 2
    while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
      const marker = bytes[pos + 1]
      if (marker === 0xda || marker === 0xd9) break
      if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { pos += marker === 0xff ? 1 : 2; continue }
      const length = (bytes[pos + 2] << 8) | bytes[pos + 3]
      if (length < 2 || pos + 2 + length > bytes.length) break
      pos += 2 + length
    }
    return closeWith(bytes.subarray(0, pos), JPEG_END)
  }
  if (format === 'png') {
    let pos = 8
    while (pos + 12 <= bytes.length) {
      const end = pos + 12 + u32be(bytes, pos)
      if (end > bytes.length || String.fromCharCode(...bytes.subarray(pos + 4, pos + 8)) === 'IEND') break
      pos = end
    }
    return closeWith(bytes.subarray(0, pos), PNG_END)
  }
  return bytes
}

/**
 * All metadata exifr finds, as { groups: { group: { tag: value } }, failed }.
 * failed is true when exifr hit an error while reading, so part of the metadata
 * is damaged or missing. GIF, BMP and some HEIF files are formats exifr does not
 * read at all: they simply have nothing to show.
 */
export async function readMetadataReport(bytes) {
  const format = detectFormat(bytes)
  const groups = {}
  let failed = false
  const add = out => {
    if (out?.errors?.length) failed = true
    Object.assign(groups, out || {})
  }
  if (format === 'webp') {
    const { chunks } = webpChunks(bytes)
    const exif = chunks.find(c => c.fourcc === 'EXIF')
    const xmp = chunks.find(c => c.fourcc === 'XMP ')
    if (exif) {
      const tiff = String.fromCharCode(...exif.data.subarray(0, 6)) === 'Exif\0\0' ? exif.data.subarray(6) : exif.data
      add(await exifr.parse(tiff.slice(), OPTIONS))
    }
    if (xmp) add(await exifr.sidecar(xmp.data.slice(), { xmp: true, mergeOutput: false, silentErrors: true }, 'xmp'))
  } else if (imageInfo(bytes)) {
    try {
      add(await exifr.parse(bytes, OPTIONS))
    } catch (e) {
      if (!/unknown file format/i.test(String(e?.message))) failed = true
    }
  }
  for (const key of SKIP) delete groups[key]
  return { groups, failed }
}

/** All metadata exifr finds, as { group: { tag: value } }. */
export async function readMetadata(bytes) {
  return (await readMetadataReport(bytes)).groups
}

function cameraName(ifd0 = {}) {
  const make = String(ifd0.Make || '').trim()
  const model = String(ifd0.Model || '').trim()
  if (!model) return make
  return make && !model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? `${make} ${model}` : model
}

const firstOf = (...values) => values.find(v => v !== undefined && v !== null && v !== '')

/** The summary tiles and notes for one image. `damaged`: the file seems cut short or damaged. */
export function summarize(file, info, groups, comments, blocks, { damaged = false } = {}) {
  const ifd0 = groups.ifd0 || {}
  const exif = groups.exif || {}
  const gps = groups.gps || {}
  const xmp = groups.xmp || {}
  const stats = [{ label: 'Format', value: info?.format || 'Unknown' }]
  if (info?.width && info?.height) {
    stats.push({ label: 'Dimensions', value: `${formatNumber(info.width)} × ${formatNumber(info.height)} px` })
    stats.push({ label: 'Megapixels', value: `${formatNumber((info.width * info.height) / 1e6, 1)} MP` })
  }
  stats.push({ label: 'File size', value: formatBytes(file.size) })
  const camera = cameraName(ifd0)
  if (camera) stats.push({ label: 'Camera', value: camera })
  const lens = firstOf(exif.LensModel, xmp.Lens, xmp.LensModel)
  if (lens) stats.push({ label: 'Lens', value: String(lens) })
  const taken = firstOf(exif.DateTimeOriginal, exif.CreateDate, ifd0.ModifyDate, xmp.DateCreated, xmp.CreateDate)
  if (taken) stats.push({ label: 'Taken', value: formatValue(taken) })
  const exposure = [
    exif.ExposureTime && formatExposureTime(exif.ExposureTime),
    exif.FNumber && `f/${formatNumber(exif.FNumber, 1)}`,
    exif.ISO && `ISO ${exif.ISO}`,
    exif.FocalLength && `${formatNumber(exif.FocalLength, 1)} mm`,
  ].filter(Boolean)
  if (exposure.length) stats.push({ label: 'Exposure', value: exposure.join(' · ') })
  const hasLocation = Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)
  if (hasLocation) stats.push({ label: 'Location', value: `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}` })
  if (ifd0.Orientation && !/normal/i.test(String(ifd0.Orientation))) stats.push({ label: 'Orientation', value: String(ifd0.Orientation) })

  const found = hasPersonalMetadata(groups, comments)
  const notes = []
  if (damaged) notes.push(DAMAGED_NOTE)
  // EXIF Remover leaves cut-short files unchanged, so it is only suggested for whole ones.
  if (hasLocation) notes.push(`This image records where it was taken (${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}). Anyone you send the original file to can see it.${damaged ? '' : ' EXIF Remover strips it.'}`)
  // In a damaged file, finding nothing does not mean there is nothing.
  if (!found && !damaged) notes.push(info ? 'No EXIF, XMP or IPTC metadata was found in this image.' : 'This does not look like an image file this tool can read.')
  if (blocks.length) notes.push(`Metadata blocks in the file: ${blocks.map(b => `${b.what} (${formatBytes(b.bytes)})`).join(', ')}.`)
  return { stats, note: notes.join(' ') || undefined }
}

/** Table rows: [section, tag, value] for every tag, capped at MAX_ROWS. */
export function metadataRows(info, groups, comments) {
  const rows = []
  for (const d of info?.details || []) rows.push(['File', d.label, d.value])
  for (const c of comments) rows.push(['Comment', 'Comment', shorten(c)])
  for (const [group, tags] of Object.entries(groups)) {
    if (!tags || typeof tags !== 'object') continue
    for (const [tag, value] of Object.entries(tags)) {
      if (tag === 'latitude' || tag === 'longitude') continue
      rows.push([SECTIONS[group] || group.toUpperCase(), tag, formatValue(value)])
    }
  }
  if (groups.gps && Number.isFinite(groups.gps.latitude)) {
    rows.push(['GPS', 'Latitude (decimal)', groups.gps.latitude.toFixed(6)])
    rows.push(['GPS', 'Longitude (decimal)', groups.gps.longitude.toFixed(6)])
  }
  return rows.slice(0, MAX_ROWS)
}

const toJson = groups => JSON.stringify(groups, (_, v) => (ArrayBuffer.isView(v) ? `(${v.byteLength} bytes of binary data)` : v instanceof Date ? formatDate(v) : v), 2)

/** The metadata blocks EXIF Remover would take out. Throws ImageFormatError for a JPEG, PNG or WebP that is cut short or damaged. */
const metadataBlocks = bytes => stripMetadata(bytes, { keepOrientation: false, keepColorProfile: true }).removed

/** readMetadataReport, counting a throw (from a WebP cut short) as a failed read. */
async function tryRead(bytes) {
  try {
    return await readMetadataReport(bytes)
  } catch {
    return { groups: {}, failed: true }
  }
}

const groupCount = read => Object.keys(read.groups).length

export const exifViewer = {
  accept: 'image/*,.jpg,.jpeg,.jfif,.png,.webp,.heic,.heif,.avif,.tif,.tiff,.gif,.bmp',
  multiple: false,
  auto: true,
  dropLabel: 'Drop a photo to see its details and hidden metadata',
  async run(files) {
    const file = files[0]
    if (!file) return { error: 'Add an image.' }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const info = imageInfo(bytes)
    if (!info) return { error: 'This does not look like an image file. JPEG, PNG, WebP, HEIC, AVIF, TIFF, GIF and BMP files can be read.' }
    // A JPEG, PNG or WebP that EXIF Remover refuses (no end marker, a block that
    // runs past the end) is cut short or damaged: its complete blocks are listed.
    const format = detectFormat(bytes)
    let cutShort = false
    let blocks = []
    if (format) {
      try {
        blocks = metadataBlocks(bytes)
      } catch (e) {
        // Any other failure only leaves the list out.
        if (e instanceof ImageFormatError) {
          cutShort = true
          try {
            blocks = metadataBlocks(intactPart(bytes))
          } catch {
            // Nothing complete to list (a damaged WebP is read as it is).
          }
        }
      }
    }
    // When exifr fails on the whole file, its complete start is read instead, so
    // what survived is still shown. Whichever read finds more is kept.
    let readable = bytes
    let read = await tryRead(bytes)
    if (read.failed && (format === 'jpeg' || format === 'png')) {
      const part = intactPart(bytes)
      const again = await tryRead(part)
      if (groupCount(again) >= groupCount(read)) {
        read = again
        readable = part
      }
    }
    const { groups } = read
    const damaged = cutShort || read.failed
    const comments = info.format === 'JPEG' ? jpegComments(readable) : []
    const { stats, note } = summarize(file, info, groups, comments, blocks, { damaged })
    const rows = metadataRows(info, groups, comments)
    return {
      stats,
      table: rows.length ? { columns: ['Section', 'Tag', 'Value'], rows } : undefined,
      text: hasPersonalMetadata(groups) ? toJson(groups) : undefined,
      textLabel: 'All metadata (JSON)',
      note,
    }
  },
}
