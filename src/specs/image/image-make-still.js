// Still-image formats for Convert Format (src/tools/image/ConvertTool.jsx). A canvas can save
// only PNG, JPEG and (in most browsers) WebP: asked for anything else it quietly returns a PNG.
// So GIF is written with gifenc and BMP by encodeBmp below, and canvas results are named after
// the type the browser really produced. DOM-free, tested in Node.
import { gifWriter } from './image-make-gif.js'
import { formatNumber } from '../util.js'

/** The formats Convert Format offers: how each is made and what the file is called. */
export const STILL_FORMATS = [
  { value: 'png', label: 'PNG', mime: 'image/png', ext: 'png', canvas: true },
  { value: 'jpg', label: 'JPG', mime: 'image/jpeg', ext: 'jpg', canvas: true, opaque: true },
  { value: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp', canvas: true },
  { value: 'gif', label: 'GIF', mime: 'image/gif', ext: 'gif' },
  { value: 'bmp', label: 'BMP', mime: 'image/bmp', ext: 'bmp', opaque: true },
]

const BY_MIME = new Map(STILL_FORMATS.map(f => [f.mime, f]))

/** Notes for a target format: what it cannot keep. */
export function stillFormatNotes(value) {
  switch (value) {
    case 'jpg': return ['JPG has no transparency: see-through areas become white. It is lossy, at 92% quality.']
    case 'bmp': return ['BMP is saved uncompressed with 24-bit colour, so files are large. It has no transparency: see-through areas become white.']
    case 'gif': return [`GIF holds at most 256 colours, so photos show banding, and a pixel is either fully see-through or solid. Pictures up to ${formatNumber(MAX_GIF_STILL_PIXELS / 1_000_000)} megapixels.`]
    case 'webp': return ['WebP keeps transparency and is saved at 92% quality.']
    default: return ['PNG is lossless and keeps transparency.']
  }
}

/**
 * What a canvas result really is. `asked` is the format's MIME type, `got` the Blob's type.
 * Returns { mime, ext, label, note }: note is '' when the browser saved what was asked.
 */
export function canvasResult(asked, got) {
  const wanted = BY_MIME.get(asked)
  const actual = BY_MIME.get(got) || BY_MIME.get('image/png')
  if (actual.mime === asked) return { mime: actual.mime, ext: actual.ext, label: actual.label, note: '' }
  return {
    mime: actual.mime, ext: actual.ext, label: actual.label,
    note: `This browser cannot save ${wanted?.label || asked} pictures, so it was saved as ${actual.label} (and named .${actual.ext}).`,
  }
}

// gifenc takes about a third of a second per megapixel, on the page's main thread.
export const MAX_GIF_STILL_PIXELS = 4_000_000

/** Why this picture is too large to save as a GIF here, or ''. */
export function gifStillProblem(width, height) {
  if (width * height <= MAX_GIF_STILL_PIXELS) return ''
  return `This picture is ${width} × ${height} pixels (${formatNumber((width * height) / 1_000_000, 1)} megapixels). GIF output here is limited to ${formatNumber(MAX_GIF_STILL_PIXELS / 1_000_000)} megapixels, because choosing its colours would freeze the page. Make it smaller with Resize Image first, or choose PNG.`
}

/**
 * A one-frame GIF from RGBA pixels (width × height), with no loop block. Up to 256 colours;
 * when any pixel is mostly see-through, see-through pixels stay see-through and the rest solid.
 */
export function encodeGif(rgba, width, height) {
  let transparent = false
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 128) { transparent = true; break }
  }
  const writer = gifWriter({ width, height, transparent, repeat: -1 })
  writer.add(rgba)
  return writer.finish()
}

/**
 * A 24-bit BMP from RGBA pixels: a BITMAPINFOHEADER, then rows from the bottom up, each pixel
 * as blue, green, red, each row padded to a multiple of 4 bytes. BMP has no alpha here, so
 * see-through pixels are blended onto `background` ([r, g, b], white by default).
 */
export function encodeBmp(rgba, width, height, background = [255, 255, 255]) {
  const rowBytes = Math.ceil((width * 3) / 4) * 4
  const imageBytes = rowBytes * height
  const out = new Uint8Array(54 + imageBytes)
  const view = new DataView(out.buffer)
  out[0] = 0x42 // "BM"
  out[1] = 0x4d
  view.setUint32(2, out.length, true)
  view.setUint32(10, 54, true) // where the pixels start
  view.setUint32(14, 40, true) // header size
  view.setInt32(18, width, true)
  view.setInt32(22, height, true) // positive: bottom-up
  view.setUint16(26, 1, true) // planes
  view.setUint16(28, 24, true) // bits per pixel
  view.setUint32(30, 0, true) // no compression
  view.setUint32(34, imageBytes, true)
  view.setInt32(38, 2835, true) // 72 dpi in pixels per metre
  view.setInt32(42, 2835, true)
  const [br, bg, bb] = background
  for (let y = 0; y < height; y++) {
    let o = 54 + (height - 1 - y) * rowBytes
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const a = rgba[i + 3] / 255
      out[o++] = Math.round(rgba[i + 2] * a + bb * (1 - a))
      out[o++] = Math.round(rgba[i + 1] * a + bg * (1 - a))
      out[o++] = Math.round(rgba[i] * a + br * (1 - a))
    }
  }
  return out
}
