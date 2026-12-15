/**
 * Loads an image from a File object.
 * @param {File} file - The image file to load.
 * @returns {Promise<HTMLImageElement>} A promise that resolves with the loaded image.
 */
export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

/**
 * Converts a canvas to a Blob.
 * @param {HTMLCanvasElement} canvas - The canvas to convert.
 * @param {string} [format='image/png'] - The output format.
 * @param {number} [quality=0.92] - The output quality (for lossy formats).
 * @returns {Promise<Blob>} A promise that resolves with the Blob.
 */
export function canvasToBlob(canvas, format = 'image/png', quality = 0.92) {
  return new Promise((resolve) => {
    canvas.toBlob(blob => resolve(blob), format, quality)
  })
}

/**
 * Triggers a download for a Blob object.
 * @param {Blob} blob - The blob to download.
 * @param {string} filename - The name of the file to save as.
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Triggers a download for a Data URL.
 * @param {string} dataURL - The data URL to download.
 * @param {string} filename - The name of the file to save as.
 */
export function downloadDataURL(dataURL, filename) {
  const a = document.createElement('a')
  a.href = dataURL
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

/**
 * Gets the MIME type for a given file extension.
 * @param {string} format - The file extension (e.g., 'jpg', 'png').
 * @returns {string} The corresponding MIME type.
 */
export function getFormatMime(format) {
  const map = {
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'webp': 'image/webp',
    'gif': 'image/gif',
    'bmp': 'image/bmp',
  }
  return map[format] || 'image/png'
}

/**
 * Gets the file extension for a given MIME type.
 * @param {string} mime - The MIME type.
 * @returns {string} The corresponding file extension.
 */
export function getFormatExt(mime) {
  const map = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/bmp': 'bmp',
  }
  return map[mime] || 'png'
}

/**
 * Applies CSS-like filters to a 2D canvas context.
 * @param {CanvasRenderingContext2D} ctx - The canvas context to apply filters to.
 * @param {HTMLCanvasElement} canvas - The canvas element.
 * @param {Object} filters - An object containing filter values.
 */
export function applyFilters(ctx, canvas, filters) {
  const filterParts = []
  if (filters.blur) filterParts.push(`blur(${filters.blur}px)`)
  if (filters.brightness !== undefined) filterParts.push(`brightness(${filters.brightness}%)`)
  if (filters.contrast !== undefined) filterParts.push(`contrast(${filters.contrast}%)`)
  if (filters.saturation !== undefined) filterParts.push(`saturate(${filters.saturation}%)`)
  if (filters.sharpen) {
    // Sharpen via unsharp mask - apply slight blur then blend
    filterParts.push(`contrast(${100 + filters.sharpen}%)`)
  }
  ctx.filter = filterParts.join(' ') || 'none'
}
