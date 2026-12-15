// Redact Image: the logic behind src/tools/image/image-edit/RedactTool.jsx (DOM-free,
// tested in Node). Boxes are { x, y, w, h } in pixels of the full-size image. Redacting
// writes new pixel values into the covered areas, so the saved file holds no trace of
// what was under a solid box; the browser then encodes a brand-new image file, which does
// not carry over the original's metadata or embedded thumbnail.
import { clamp, hexToRgb } from './image-edit-pixels.js'

export const REDACT_STYLES = [
  { value: 'black', label: 'Solid black boxes' },
  { value: 'white', label: 'Solid white boxes' },
  { value: 'color', label: 'Solid boxes in a colour' },
  { value: 'pixelate', label: 'Pixelate (weaker: never for text or numbers)' },
]

/** A pixelated area never gets more blocks than this across its shorter side, so a big face is not left detailed. */
export const PIXELATE_MAX_BLOCKS = 6

export const REDACT_OPTIONS = [
  { key: 'style', label: 'Cover with', type: 'select', default: 'black', choices: REDACT_STYLES },
  { key: 'color', label: 'Box colour', type: 'color', default: '#000000', show: v => v.style === 'color' },
  { key: 'block', label: 'Smallest block size', type: 'range', min: 6, max: 80, default: 20, unit: ' px', show: v => v.style === 'pixelate', help: 'Bigger blocks hide more. Large areas get bigger blocks, never more than six across, so a big face does not keep its detail.' },
]

export const REDACT_NOTES = [
  'Solid boxes replace the pixels underneath, so what they cover cannot be recovered from the saved file. The saved copy is a new image without the original’s metadata (camera, GPS location, embedded thumbnail).',
  'Pixelation hides a face from a quick look, but someone who knows the person may still recognise them, and pixelated text and numbers can sometimes be read back. Use solid boxes for anything that must stay private.',
  'The preview shows exactly what will be saved, apart from the red outlines.',
]

/** A box with whole-pixel edges, kept inside width × height; null when nothing is left. */
export function clampBox(box, width, height) {
  if (!box) return null
  const x0 = clamp(Math.floor(Math.min(box.x, box.x + box.w)), 0, width)
  const y0 = clamp(Math.floor(Math.min(box.y, box.y + box.h)), 0, height)
  const x1 = clamp(Math.ceil(Math.max(box.x, box.x + box.w)), 0, width)
  const y1 = clamp(Math.ceil(Math.max(box.y, box.y + box.h)), 0, height)
  return x1 - x0 >= 1 && y1 - y0 >= 1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

/** The box spanned by two corner points (in any order), clamped to the image. */
export function boxFromPoints(a, b, width, height) {
  return clampBox({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }, width, height)
}

/** A box scaled by k (for a preview drawn k times the full size). */
export const scaleBox = (box, k) => ({ x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k })

/** Index of the last (topmost) box containing the point, or -1. */
export function hitBox(boxes, x, y) {
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i]
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return i
  }
  return -1
}

/** The box moved by (dx, dy) without leaving the image. */
export function moveBox(box, dx, dy, width, height) {
  return {
    ...box,
    x: Math.round(clamp(box.x + dx, 0, Math.max(0, width - box.w))),
    y: Math.round(clamp(box.y + dy, 0, Math.max(0, height - box.h))),
  }
}

/** A new box centred in the image, a third of its size (for adding boxes without a mouse). */
export function centredBox(width, height) {
  const w = Math.max(1, Math.round(width / 3))
  const h = Math.max(1, Math.round(height / 3))
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h }
}

/**
 * Pixelates one area in blocks anchored at its top-left corner; the result is fully opaque.
 * Pixel x belongs to block floor(x / size), as in Pixelate Image, so fractional (preview)
 * sizes tile the same way.
 */
function pixelateArea({ data, width }, box, size) {
  const s = Math.max(1, size)
  for (let by = 0; by < box.h; by += s) {
    for (let bx = 0; bx < box.w; bx += s) {
      const x0 = box.x + Math.ceil(bx)
      const y0 = box.y + Math.ceil(by)
      const x1 = Math.min(box.x + box.w, box.x + Math.ceil(bx + s))
      const y1 = Math.min(box.y + box.h, box.y + Math.ceil(by + s))
      let r = 0
      let g = 0
      let b = 0
      let weight = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
          const a = data[i + 3] + 1 // +1 so a clear area still averages to its (hidden) colour
          r += data[i] * a
          g += data[i + 1] * a
          b += data[i + 2] * a
          weight += a
        }
      }
      if (!weight) continue
      for (let y = y0; y < y1; y++) {
        for (let x = x0, i = (y * width + x0) * 4; x < x1; x++, i += 4) {
          data[i] = r / weight
          data[i + 1] = g / weight
          data[i + 2] = b / weight
          data[i + 3] = 255
        }
      }
    }
  }
}

/**
 * Redacts every box in place. style 'black', 'white' or 'color' paints solid, opaque
 * boxes; 'pixelate' replaces each area with opaque blocks of at least `block` pixels, made
 * bigger where needed so no area has more than PIXELATE_MAX_BLOCKS blocks across its shorter
 * side. Box sizes and `block` scale together, so a preview tiles like the full-size file.
 */
export function redactPixels(imageData, boxes, { style = 'black', color = '#000000', block = 20 } = {}) {
  const { data, width, height } = imageData
  const fill = style === 'white' ? [255, 255, 255] : style === 'color' ? hexToRgb(color, [0, 0, 0]) : [0, 0, 0]
  for (const raw of boxes) {
    const box = clampBox(raw, width, height)
    if (!box) continue
    if (style === 'pixelate') {
      pixelateArea(imageData, box, Math.max(block, Math.min(box.w, box.h) / PIXELATE_MAX_BLOCKS))
      continue
    }
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x, i = (y * width + box.x) * 4; x < box.x + box.w; x++, i += 4) {
        data[i] = fill[0]
        data[i + 1] = fill[1]
        data[i + 2] = fill[2]
        data[i + 3] = 255
      }
    }
  }
  return imageData
}

/** Output type for a source file: JPEG, PNG and WebP keep their format, anything else becomes PNG. */
export function redactOutputType(fileType) {
  return ['image/jpeg', 'image/png', 'image/webp'].includes(fileType) ? fileType : 'image/png'
}
