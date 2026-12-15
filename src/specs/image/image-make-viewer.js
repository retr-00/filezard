// View maths for the Image Viewer (bespoke ImageViewerTool): fitting, zooming around a
// point, and finding the picture pixel under the pointer when the picture is moved, zoomed
// and turned. A view is { scale, x, y, rotation }: the picture's centre sits at the stage
// centre plus (x, y), turned by rotation degrees (0, 90, 180 or 270), then scaled.

export const MIN_SCALE = 0.02
export const MAX_SCALE = 64

export const clampScale = s => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))

/** Size of the picture on screen at scale 1 after turning. */
export function turnedSize(image, rotation = 0) {
  return rotation % 180 === 0 ? { width: image.width, height: image.height } : { width: image.height, height: image.width }
}

/** Scale that fits the whole (turned) picture in the stage, with a small margin. */
export function fitScale(image, stage, rotation = 0, margin = 16) {
  const t = turnedSize(image, rotation)
  const w = Math.max(1, stage.width - 2 * margin)
  const h = Math.max(1, stage.height - 2 * margin)
  return clampScale(Math.min(w / t.width, h / t.height))
}

/** The view after zooming by `factor` while keeping the stage point p (from the centre) still. */
export function zoomAt(view, factor, p = { x: 0, y: 0 }) {
  const scale = clampScale(view.scale * factor)
  const k = scale / view.scale
  return { ...view, scale, x: p.x - (p.x - view.x) * k, y: p.y - (p.y - view.y) * k }
}

/**
 * The picture pixel under stage point p (measured from the stage centre), or null when
 * the point is outside the picture.
 */
export function pixelAt(view, image, p) {
  const dx = (p.x - view.x) / view.scale
  const dy = (p.y - view.y) / view.scale
  // Undo the turn.
  const r = (((view.rotation || 0) % 360) + 360) % 360
  const [ux, uy] = r === 90 ? [dy, -dx] : r === 180 ? [-dx, -dy] : r === 270 ? [-dy, dx] : [dx, dy]
  const x = Math.floor(ux + image.width / 2)
  const y = Math.floor(uy + image.height / 2)
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return null
  return { x, y }
}

/** "#rrggbb" for RGB values. */
export function hexColour(r, g, b) {
  return `#${[r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`
}

/** Zoom steps for the buttons: next nice value up or down (…, 50 %, 100 %, 200 %, …). */
export function stepZoom(scale, direction) {
  const steps = [0.02, 0.05, 0.1, 0.125, 0.25, 0.333, 0.5, 0.667, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64]
  if (direction > 0) return steps.find(s => s > scale * 1.001) ?? MAX_SCALE
  return [...steps].reverse().find(s => s < scale / 1.001) ?? MIN_SCALE
}
