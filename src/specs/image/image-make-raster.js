// Browser drawing helpers shared by the image-make specs: decoding image files, making
// canvases, measuring text and encoding the result. Nothing here touches the DOM when the
// module is imported, so the spec modules that use it still load in Node, where their pure
// layout and pixel code is tested. These functions are only called from draw() and from
// run() in the browser.
import { graphemes } from '../text/spec-utils.js'

/** Browsers refuse canvases with a side over 16384 px (some phones allow less). */
export const MAX_SIDE = 16384
/** Above about 100 million pixels (400 MB of colour data) most browsers fail to draw. */
export const MAX_PIXELS = 100_000_000

/** A canvas: a DOM canvas in a page, an OffscreenCanvas elsewhere (workers). */
export function createCanvas(width, height) {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    return canvas
  }
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h)
  throw new Error('Drawing images needs a web browser.')
}

/** Plain words for a size the browser cannot draw, or '' when it fits. */
export function sizeProblem(width, height) {
  if (width > MAX_SIDE || height > MAX_SIDE) {
    return `The result would be ${Math.round(width)} × ${Math.round(height)} pixels, but browsers cannot make images over ${MAX_SIDE} pixels on a side.`
  }
  if (width * height > MAX_PIXELS) {
    return `The result would be ${Math.round(width)} × ${Math.round(height)} pixels (${Math.round(width * height / 1e6)} megapixels), more than a browser can draw at once.`
  }
  return ''
}

/**
 * Decodes an image file (rotated by its EXIF orientation, as browsers show it).
 * Returns { image, width, height, close() }; call close() when done to free memory.
 */
export async function decodeImageFile(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close?.() }
    } catch {
      // SVG and a few other formats only decode through <img>.
    }
  }
  if (typeof Image !== 'function') throw new Error(`${file.name || 'This file'} could not be read as an image.`)
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const width = img.naturalWidth || 512
    const height = img.naturalHeight || 512
    const canvas = createCanvas(width, height)
    canvas.getContext('2d').drawImage(img, 0, 0, width, height)
    return { image: canvas, width, height, close: () => { canvas.width = 1; canvas.height = 1 } }
  } catch {
    throw new Error(`${file.name || 'This file'} could not be read as an image. It may be damaged, or a format this browser cannot open.`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Draws (part of) a source scaled into a rectangle, halving big reductions step by step so
 * small results (icons, thumbnails) stay smooth instead of grainy.
 * src = { x, y, w, h } in source pixels, dst = { x, y, w, h } on ctx.
 */
export function drawScaled(ctx, source, src, dst) {
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  let image = source
  let { x: sx, y: sy, w: sw, h: sh } = src
  while (sw / 2 >= Math.abs(dst.w) && sh / 2 >= Math.abs(dst.h) && sw > 2 && sh > 2) {
    const half = createCanvas(Math.max(1, Math.round(sw / 2)), Math.max(1, Math.round(sh / 2)))
    const hctx = half.getContext('2d')
    hctx.imageSmoothingEnabled = true
    hctx.imageSmoothingQuality = 'high'
    hctx.drawImage(image, sx, sy, sw, sh, 0, 0, half.width, half.height)
    image = half
    sx = 0
    sy = 0
    sw = half.width
    sh = half.height
  }
  ctx.drawImage(image, sx, sy, sw, sh, dst.x, dst.y, dst.w, dst.h)
}

/** Encodes a canvas. type is a MIME type; quality 0–1 for JPEG and WebP. */
export function canvasToBlob(canvas, type = 'image/png', quality = 0.92) {
  if (typeof canvas.convertToBlob === 'function' && typeof canvas.toBlob !== 'function') {
    return canvas.convertToBlob({ type, quality })
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('The browser could not save this image. It may be too large for this device.'))),
      type,
      quality,
    )
  })
}

/** RGBA pixels of a canvas as { data, width, height }. */
export function pixelsOf(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** A canvas holding RGBA pixels ({ data, width, height }). */
export function canvasFromPixels({ data, width, height }) {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  const imageData = ctx.createImageData(width, height)
  imageData.data.set(data)
  ctx.putImageData(imageData, 0, 0)
  return canvas
}

let measureContext

/**
 * Width of text in a CSS font ("700 32px system-ui"). Measured on a canvas in the browser;
 * estimated in Node (0.56 em per character, 1 em for wide ones), where only layouts run.
 */
export function measureText(text, font, sizePx) {
  try {
    if (measureContext === undefined) {
      measureContext = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(8, 8).getContext('2d')
        : typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
    }
    if (measureContext) {
      measureContext.font = font
      return measureContext.measureText(text).width
    }
  } catch {
    measureContext = null
  }
  return estimateTextWidth(text, sizePx)
}

/** Rough width of text at a font size, for Node (no canvas). */
export function estimateTextWidth(text, sizePx) {
  let em = 0
  for (const ch of graphemes(String(text))) {
    const cp = ch.codePointAt(0)
    em += cp > 0x2e7f ? 1 : ch === ' ' ? 0.3 : 0.56
  }
  return em * sizePx
}
