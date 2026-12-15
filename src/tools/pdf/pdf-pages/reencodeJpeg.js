// Re-encodes a JPEG picture at another size and quality, for Compress PDF
// (src/specs/pdf/pdf-pages-compress.js). Browser only: it needs createImageBitmap and a canvas.
//
// The picture is decoded as PDF readers decode it: the stored pixels, without colour management
// (the bytes it gets have no EXIF orientation or colour profile, and colorSpaceConversion is
// 'none'), so the new JPEG shows the same colours under the PDF's own colour space.

/** Decodes JPEG bytes, scaled to width x height when the browser can do that while decoding. */
async function decode(bytes, width, height) {
  const blob = new Blob([bytes], { type: 'image/jpeg' })
  try {
    return await createImageBitmap(blob, {
      colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: width, resizeHeight: height, resizeQuality: 'high',
    })
  } catch {
    // Older browsers without the resize options: decode at full size, scale while drawing.
    return createImageBitmap(blob, { colorSpaceConversion: 'none' })
  }
}

/**
 * New JPEG bytes of the picture at width x height and the given quality (0-1), or null when this
 * browser cannot decode or encode it (the caller then keeps the picture as it was).
 */
export async function reencodeJpeg(bytes, { width, height, quality }) {
  let bitmap
  try {
    bitmap = await decode(bytes, width, height)
  } catch {
    return null
  }
  try {
    const canvas = typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return null
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = typeof canvas.convertToBlob === 'function'
      ? await canvas.convertToBlob({ type: 'image/jpeg', quality })
      : await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob || blob.type !== 'image/jpeg') return null
    const out = new Uint8Array(await blob.arrayBuffer())
    // Release the canvas memory straight away (large scans are tens of megabytes each).
    canvas.width = 0
    canvas.height = 0
    return out
  } catch {
    return null
  } finally {
    bitmap.close?.()
  }
}
