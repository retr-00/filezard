// Image Optimizer (FileTool spec): shrinks images for the web. Each image can be scaled
// down to a largest side, is saved in one or more formats with the browser's own encoders,
// and the smallest result wins. When nothing beats the original file (already well
// compressed, not resized), the original is kept unchanged. The encoders come from a codec
// object so the selection logic is tested in Node with a stand-in.
import { formatBytes, formatNumber } from '../util.js'
import { browserCodec, EXTENSIONS, outputName } from './image-edit-codec.js'
import { num } from './image-edit-pixels.js'

const LABELS = { 'image/png': 'PNG', 'image/jpeg': 'JPG', 'image/webp': 'WebP' }
const GRAPHIC_TYPES = ['image/png', 'image/gif', 'image/bmp']

const ascii = (bytes, at, length) => String.fromCharCode(...bytes.subarray(at, at + length))
const u32be = (bytes, at) => bytes[at] * 16777216 + bytes[at + 1] * 65536 + bytes[at + 2] * 256 + bytes[at + 3]

/**
 * Number of frames (image descriptors) in GIF bytes, found by walking the file's blocks and
 * stopping once `stopAt` frames are seen. A looping block ("NETSCAPE2.0") does not decide it:
 * some still GIFs carry one and some animations do not. Damaged or cut-off files give the
 * frames found before the damage; bytes that are not a GIF give 0.
 */
export function gifFrameCount(bytes, stopAt = Infinity) {
  const n = bytes.length
  if (n < 13 || ascii(bytes, 0, 3) !== 'GIF') return 0
  let p = 13
  if (bytes[10] & 0x80) p += 3 * (1 << ((bytes[10] & 7) + 1)) // global colour table
  const skipSubBlocks = () => {
    while (p < n) {
      const size = bytes[p++]
      if (!size) return true
      p += size
    }
    return false
  }
  let frames = 0
  while (p < n && frames < stopAt) {
    const block = bytes[p++]
    if (block === 0x2c) { // image descriptor: position, size and flags, then the image data
      if (p + 9 > n) break
      const flags = bytes[p + 8]
      p += 9
      if (flags & 0x80) p += 3 * (1 << ((flags & 7) + 1)) // local colour table
      p++ // LZW minimum code size
      frames++
      if (!skipSubBlocks()) break
    } else if (block === 0x21) { // extension: a label, then data sub-blocks
      p++
      if (!skipSubBlocks()) break
    } else break // the trailer (0x3b) or anything that is not a GIF block
  }
  return frames
}

/** Whether GIF bytes hold more than one frame. Browsers would decode only the first. */
export const isAnimatedGif = bytes => gifFrameCount(bytes, 2) > 1

/** Whether PNG bytes are an animated PNG (APNG): an acTL chunk announcing two or more frames, before the image data. */
export function isAnimatedPng(bytes) {
  const n = bytes.length
  if (n < 8 || bytes[0] !== 0x89 || ascii(bytes, 1, 3) !== 'PNG') return false
  for (let p = 8; p + 8 <= n;) {
    const type = ascii(bytes, p + 4, 4)
    if (type === 'acTL') return p + 12 <= n && u32be(bytes, p + 8) > 1
    if (type === 'IDAT' || type === 'IEND') return false
    p += 12 + u32be(bytes, p)
  }
  return false
}

/**
 * Whether AVIF bytes are an image sequence (animated AVIF): the "avis" brand, as the main
 * brand or a compatible one, in the file-type box that starts the file.
 */
export function isAnimatedAvif(bytes) {
  if (bytes.length < 16 || ascii(bytes, 4, 4) !== 'ftyp') return false
  const end = Math.min(bytes.length, u32be(bytes, 0))
  for (let p = 8; p + 4 <= end; p += 4) {
    if (p !== 12 && ascii(bytes, p, 4) === 'avis') return true // bytes 12-15 hold a version number, not a brand
  }
  return false
}

/** Whether WebP bytes are animated: the animation flag (0x02) of the extended "VP8X" header. */
export function isAnimatedWebp(bytes) {
  return bytes.length >= 21 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP' && ascii(bytes, 12, 4) === 'VP8X' && (bytes[20] & 0x02) !== 0
}

/** 'GIF', 'PNG', 'WebP' or 'AVIF' when the bytes are an animation (browsers decode only its first frame), otherwise ''. */
export function animationKind(bytes) {
  if (isAnimatedGif(bytes)) return 'GIF'
  if (isAnimatedPng(bytes)) return 'PNG'
  if (isAnimatedWebp(bytes)) return 'WebP'
  if (isAnimatedAvif(bytes)) return 'AVIF'
  return ''
}

/** Files whose format can hold an animation. */
const mayAnimate = file => ['image/gif', 'image/png', 'image/apng', 'image/webp', 'image/avif'].includes(file.type) || /\.(gif|a?png|webp|avif)$/i.test(file.name)

/** True when the file's bytes start like a JPEG, which cannot hold transparency. */
async function isJpegFile(file) {
  const head = new Uint8Array(await file.slice(0, 3).arrayBuffer())
  return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
}

/** True when any pixel is not fully opaque. */
export function hasTransparency({ data }) {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true
  return false
}

/**
 * Formats to try. 'auto': WebP, plus JPG for pictures without transparency, plus PNG for
 * graphics (sources that were PNG, GIF or BMP). 'same': the source format where browsers can
 * write it (JPG, PNG, WebP), otherwise PNG, or JPG for opaque pictures.
 */
export function candidateTypes(format, sourceType, transparent) {
  if (format === 'auto') {
    return ['image/webp', ...(transparent ? [] : ['image/jpeg']), ...(GRAPHIC_TYPES.includes(sourceType) ? ['image/png'] : [])]
  }
  if (format === 'same') {
    if (EXTENSIONS[sourceType]) return [sourceType]
    return [transparent ? 'image/png' : 'image/jpeg']
  }
  return [LABELS[format] ? format : 'image/webp']
}

/** The smallest of [{ blob, type }] (the first one wins a tie). */
export const smallest = results => results.reduce((best, r) => (r.blob.size < best.blob.size ? r : best))

/** "−42%" or "+5%" (sizes in bytes). */
export function change(before, after) {
  if (!before) return '—'
  const pct = Math.round((after / before - 1) * 100)
  return pct === 0 ? '0%' : pct < 0 ? `−${-pct}%` : `+${pct}%`
}

/** Optimises each file. See imageOptimizer for the options. */
export async function optimizeImages(files, o, { progress, signal, codec = browserCodec } = {}) {
  if (!files.length) return { error: 'Add at least one image.' }
  const maxSide = o.maxSide === '' || o.maxSide === undefined ? Infinity : num(o.maxSide, Infinity, 16, 16384)
  const quality = num(o.quality, 80, 40, 100) / 100
  const format = o.format || 'auto'
  const keepSmaller = o.keepSmaller !== false
  const outputs = []
  const rows = []
  let before = 0
  let after = 0
  let kept = 0
  let failed = 0
  let animated = 0
  for (let n = 0; n < files.length; n++) {
    if (signal?.aborted) return {}
    const file = files[n]
    progress?.(n / files.length, `Optimising ${file.name}`)
    const animation = mayAnimate(file) ? animationKind(new Uint8Array(await file.arrayBuffer())) : ''
    if (animation) {
      animated++
      rows.push([file.name, formatBytes(file.size), '—', '—', '—', `Left out: an animated ${animation} would lose all but its first frame`])
      continue
    }
    let decoded
    try {
      decoded = await codec.decode(file, { maxSide })
    } catch (e) {
      failed++
      rows.push([file.name, formatBytes(file.size), '—', '—', '—', e?.message || 'Could not be opened'])
      continue
    }
    const resized = decoded.width !== decoded.originalWidth || decoded.height !== decoded.originalHeight
    // JPEG photos (the biggest files) cannot be transparent: skip copying all their pixels to check.
    const transparent = (await isJpegFile(file)) ? false : hasTransparency(codec.pixels(decoded))
    const results = []
    for (const type of candidateTypes(format, file.type, transparent)) {
      const canvas = type === 'image/jpeg' && transparent ? codec.flatten(decoded.canvas, '#ffffff') : decoded.canvas
      const blob = await codec.encode(canvas, type, type === 'image/png' ? undefined : quality)
      const real = EXTENSIONS[blob.type] ? blob.type : type
      if (!results.some(r => r.type === real)) results.push({ blob, type: real })
    }
    const best = smallest(results)
    const sameFormat = best.type === file.type || format === 'auto' || format === 'same'
    before += file.size
    const size = `${formatNumber(decoded.width)} × ${formatNumber(decoded.height)}`
    if (keepSmaller && !resized && sameFormat && best.blob.size >= file.size) {
      kept++
      after += file.size
      outputs.push({ name: file.name, data: file, type: file.type })
      rows.push([file.name, formatBytes(file.size), formatBytes(file.size), '0%', size, 'Kept the original (already smaller)'])
      continue
    }
    after += best.blob.size
    outputs.push({ name: outputName(file.name, EXTENSIONS[best.type]), data: best.blob, type: best.type })
    const tried = results.length > 1 ? ` (smallest of ${results.map(r => LABELS[r.type]).join(', ')})` : ''
    rows.push([file.name, formatBytes(file.size), formatBytes(best.blob.size), change(file.size, best.blob.size), size, `${LABELS[best.type]}${tried}`])
  }
  progress?.(1, 'Done')
  const notes = []
  if (kept) notes.push(`${kept} ${kept === 1 ? 'image was' : 'images were'} already smaller than anything this tool could make, so ${kept === 1 ? 'it is' : 'they are'} included unchanged, with ${kept === 1 ? 'its' : 'their'} metadata.`)
  if (failed) notes.push(`${failed} ${failed === 1 ? 'file' : 'files'} could not be opened and ${failed === 1 ? 'is' : 'are'} left out.`)
  if (animated) notes.push(`${animated} animated ${animated === 1 ? 'image is' : 'images are'} left out, because saving ${animated === 1 ? 'it' : 'them'} here would keep only the first frame.`)
  if (!outputs.length) {
    return { error: animated && !failed ? 'Animated images cannot be optimised here: only their first frame would be kept.' : 'None of these files could be opened as images.', table: { columns: COLUMNS, rows } }
  }
  return {
    outputs,
    stats: [
      { label: 'Images', value: String(outputs.length) },
      { label: 'Before', value: formatBytes(before) },
      { label: 'After', value: formatBytes(after) },
      { label: 'Saved', value: before ? `${Math.max(0, Math.round((1 - after / before) * 100))}%` : '0%' },
    ],
    table: { columns: COLUMNS, rows },
    note: notes.join(' ') || undefined,
  }
}

const COLUMNS = ['File', 'Before', 'After', 'Change', 'Pixels', 'Saved as']

export const imageOptimizer = {
  accept: '.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif',
  multiple: true,
  dropLabel: 'Drop the images to optimise',
  actionLabel: 'Optimise images',
  zipName: 'optimized-images.zip',
  options: [
    { key: 'maxSide', label: 'Largest width or height', type: 'number', min: 16, max: 16384, step: 1, default: '', unit: 'px', placeholder: 'Keep the size', help: 'Leave empty to keep each image’s size. Larger images are scaled down to fit; smaller ones are never enlarged.' },
    {
      key: 'format', label: 'Format', type: 'select', default: 'auto',
      choices: [
        { value: 'auto', label: 'Smallest file (tries WebP, JPG and PNG)' },
        { value: 'same', label: 'Keep each image’s format' },
        { value: 'image/webp', label: 'WebP' },
        { value: 'image/jpeg', label: 'JPG' },
        { value: 'image/png', label: 'PNG' },
      ],
    },
    { key: 'quality', label: 'Quality', type: 'range', min: 40, max: 100, default: 80, unit: '%', show: v => v.format !== 'image/png', help: 'For WebP and JPG. 75–85% is hard to tell from the original for most photos.' },
    { key: 'keepSmaller', label: 'Keep the original when it is already smaller', type: 'toggle', default: true },
  ],
  notes: [
    'Images are re-encoded by your browser. Optimised files lose their metadata (camera details, GPS location) and colour profile; wide-colour photos are converted to standard sRGB.',
    'Transparent images are never turned into JPG automatically. PNG files of photos are usually larger than the original JPG, so PNG is only tried for graphics.',
    'Still GIFs are converted like other images. Animated GIF, PNG (APNG), WebP and AVIF files are left out, because only their first frame would be kept.',
  ],
  run: (files, options, context) => optimizeImages(files, options, context),
}
