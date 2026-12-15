// Browser helpers for drawing PDF pages with pdf.js (loaded through the app's own loader in
// src/utils/pdfUtils.js, via the pdf-convert engine seam).
import { PdfReadError } from '../../../specs/pdf/pdf-convert-engines.js'

// Browsers refuse canvases much larger than this (Safari's limit is about 16.7 million pixels).
export const MAX_CANVAS_PIXELS = 16_000_000
export const MAX_CANVAS_SIDE = 16384

/** The largest scale not above `wanted` at which a page of this size still fits in a canvas. */
export function safeScale(width, height, wanted) {
  const byArea = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height))
  const bySide = MAX_CANVAS_SIDE / Math.max(1, width, height)
  return Math.max(0.05, Math.min(wanted, byArea, bySide))
}

/**
 * Draws a page into a canvas. `region` ({ x, y, width, height } in points at scale 1, from the top
 * left of the page as shown) draws only that part. `annotationMode` is passed to pdf.js when given
 * (0 draws the page without comments, links and form fields). Returns { canvas, viewport, task }
 * once done; task.cancel() stops a draw in progress (the promise then rejects with
 * RenderingCancelledException).
 */
export function renderPage(page, { scale = 1, canvas, region, background = '#ffffff', annotationMode } = {}) {
  const target = canvas || document.createElement('canvas')
  const viewport = page.getViewport({
    scale,
    offsetX: region ? -region.x * scale : 0,
    offsetY: region ? -region.y * scale : 0,
  })
  target.width = Math.max(1, Math.round((region ? region.width : viewport.width / scale) * scale))
  target.height = Math.max(1, Math.round((region ? region.height : viewport.height / scale) * scale))
  const ctx = target.getContext('2d')
  const task = page.render({ canvasContext: ctx, viewport, background, ...(annotationMode === undefined ? {} : { annotationMode }) })
  return { canvas: target, viewport, task, done: task.promise.then(() => ({ canvas: target, viewport })) }
}

/** canvas.toBlob as a promise. Some browsers cannot write WebP and return PNG instead: check blob.type. */
export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new PdfReadError('The picture could not be made. The page may be too large for this browser.'))), type, quality)
  })
}

export const EXTENSION_OF = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** True for the error pdf.js gives when a draw was cancelled on purpose. */
export const isCancelled = error => error?.name === 'RenderingCancelledException' || error?.name === 'AbortError'
