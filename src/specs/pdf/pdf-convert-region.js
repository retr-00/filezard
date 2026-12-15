// Rectangles on PDF pages, shared by PDF Screenshot and Redact PDF. Rectangles are in points
// (1/72 inch) from the top left of the page as it is shown (rotation applied). DOM-free.

export const MAX_PIXELS = 16_000_000
export const MAX_SIDE = 16384

/** A rectangle from two corners of a drag, kept inside a page of size { width, height }. */
export function dragRect(a, b, page) {
  const clampX = v => Math.min(page.width, Math.max(0, v))
  const clampY = v => Math.min(page.height, Math.max(0, v))
  const x1 = clampX(Math.min(a.x, b.x))
  const y1 = clampY(Math.min(a.y, b.y))
  const x2 = clampX(Math.max(a.x, b.x))
  const y2 = clampY(Math.max(a.y, b.y))
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
}

/** True when a rectangle is too small to be meant (a click rather than a drag). */
export const isTiny = (rect, min = 3) => !rect || rect.width < min || rect.height < min

/**
 * The scale (pixels per point) for a region at a resolution in dots per inch, lowered when the
 * picture would be larger than browsers can draw. Returns { scale, width, height, capped }.
 */
export function outputSize(region, dpi, { maxPixels = MAX_PIXELS, maxSide = MAX_SIDE } = {}) {
  let scale = Math.max(0.01, dpi / 72)
  const area = region.width * region.height
  if (area * scale * scale > maxPixels) scale = Math.sqrt(maxPixels / area)
  if (Math.max(region.width, region.height) * scale > maxSide) scale = maxSide / Math.max(region.width, region.height)
  const capped = scale < dpi / 72 - 1e-9
  return { scale, width: Math.max(1, Math.round(region.width * scale)), height: Math.max(1, Math.round(region.height * scale)), capped }
}

/**
 * A rectangle in whole pixels at `scale`, grown outwards (and by `pad` points) so it covers every
 * pixel the rectangle touches. Used to paint redactions: no partly covered pixel is left.
 */
export function pixelBox(rect, scale, pad = 0, bounds = null) {
  let x1 = Math.floor((rect.x - pad) * scale)
  let y1 = Math.floor((rect.y - pad) * scale)
  let x2 = Math.ceil((rect.x + rect.width + pad) * scale)
  let y2 = Math.ceil((rect.y + rect.height + pad) * scale)
  if (bounds) {
    x1 = Math.max(0, x1)
    y1 = Math.max(0, y1)
    x2 = Math.min(bounds.width, x2)
    y2 = Math.min(bounds.height, y2)
  }
  return { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) }
}

/** True when two rectangles overlap. */
export const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
