// Browser image decoding and encoding for the image-edit FileTool specs (Image Optimizer,
// colour extraction, Signature Extractor). Browser APIs are used only inside the functions,
// never when the module loads, so specs that import this still load in Node; their tests
// pass a stand-in codec, and image-edit-codec.test.js runs these functions against stubbed
// browser globals. Pictures are decoded by the browser itself (createImageBitmap, with an
// <img> fallback for formats such as SVG), so nothing is uploaded.

/** A 2D canvas: a page canvas when there is a document, otherwise an OffscreenCanvas. */
export function makeCanvas(width, height) {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    return canvas
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  throw new Error('This browser cannot draw images.')
}

/** The scale (at most 1) that fits width × height within maxSide and maxPixels. */
export function fitScale(width, height, { maxSide = Infinity, maxPixels = Infinity } = {}) {
  return Math.min(1, maxSide / Math.max(width, height), Math.sqrt(maxPixels / (width * height)))
}

async function openWithImg(file) {
  if (typeof Image === 'undefined' || typeof URL === 'undefined') throw new Error('no decoder')
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch (e) {
    URL.revokeObjectURL(url)
    throw e
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
}

async function openSource(file) {
  try {
    const bitmap = await createImageBitmap(file)
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close?.() }
  } catch {
    return openWithImg(file)
  }
}

/**
 * Decodes an image file onto a canvas, scaled down (never up) to fit maxSide and maxPixels.
 * Returns { canvas, width, height, originalWidth, originalHeight }; throws an Error with a
 * plain message when the browser cannot open the file.
 */
export async function decodeImage(file, limits = {}) {
  let opened
  try {
    opened = await openSource(file)
  } catch {
    throw new Error(`${file?.name || 'This file'} could not be opened as an image. Try a JPG, PNG, WebP or GIF file.`)
  }
  try {
    const { source, width: w0, height: h0 } = opened
    if (!(w0 > 0 && h0 > 0)) throw new Error(`${file?.name || 'This image'} has no pixels.`)
    const s = fitScale(w0, h0, limits)
    const canvas = makeCanvas(w0 * s, h0 * s)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    // Browsers give no drawing context for a canvas beyond their size or memory limits.
    if (!ctx) throw new Error(`${file?.name || 'This image'} is too large for this browser to work with (${canvas.width.toLocaleString('en-US')} × ${canvas.height.toLocaleString('en-US')} pixels).`)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    return { canvas, width: canvas.width, height: canvas.height, originalWidth: w0, originalHeight: h0 }
  } finally {
    opened.close()
  }
}

/** The RGBA pixels of a decoded image (or any canvas). */
export function readPixels({ canvas }) {
  return canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height)
}

/** A canvas holding the given pixels ({ data, width, height }). */
export function canvasFromPixels(pixels) {
  const canvas = makeCanvas(pixels.width, pixels.height)
  const ctx = canvas.getContext('2d')
  const imageData = typeof ImageData !== 'undefined' && !(pixels instanceof ImageData)
    ? new ImageData(pixels.data, pixels.width, pixels.height)
    : pixels
  ctx.putImageData(imageData, 0, 0)
  return canvas
}

/** A copy of a canvas painted over a solid colour (JPEG has no transparency). */
export function flattenCanvas(canvas, color = '#ffffff') {
  const out = makeCanvas(canvas.width, canvas.height)
  const ctx = out.getContext('2d')
  ctx.fillStyle = color
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(canvas, 0, 0)
  return out
}

/**
 * Encodes a canvas. The Blob's own type tells what the browser really wrote: browsers that
 * cannot write the requested type (WebP in some Safari versions) write PNG instead.
 */
export function encodeCanvas(canvas, type = 'image/png', quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('This browser could not save the image.'))), type, quality)
  })
}

export const browserCodec = {
  decode: decodeImage,
  pixels: readPixels,
  fromPixels: canvasFromPixels,
  flatten: flattenCanvas,
  encode: encodeCanvas,
}

export const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** "photo.png" from "photo.jpeg", with an optional suffix: outputName('a.b.jpg', 'png', '_x') is "a.b_x.png". */
export function outputName(name, ext, suffix = '') {
  const base = String(name || '').replace(/\.[^./\\]+$/, '') || 'image'
  return `${base}${suffix}.${ext}`
}
