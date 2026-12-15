// Pixel comparison for Compare Images (used by the bespoke ImageCompareTool).
// Works on two RGBA pictures of the same size ({ data, width, height }); the tool scales
// the second picture to the first when their sizes differ. Pure, tested in Node.

/**
 * How two same-sized pictures differ. A pixel counts as changed when any channel (red,
 * green, blue or opacity) differs by more than `tolerance` (0–255).
 * Returns { total, changed, percent, maxDelta, meanDelta, psnr, identical, box }:
 * psnr in dB over the colour channels (Infinity when they are the same), box the smallest
 * rectangle holding every change (null when there is none).
 */
export function compareImages(a, b, { tolerance = 0 } = {}) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Pictures must be the same size to compare pixels.')
  const { width, height } = a
  const total = width * height
  const da = a.data
  const db = b.data
  let changed = 0
  let maxDelta = 0
  let sumDelta = 0
  let sumSquares = 0
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const dr = Math.abs(da[i] - db[i])
      const dg = Math.abs(da[i + 1] - db[i + 1])
      const dbl = Math.abs(da[i + 2] - db[i + 2])
      const dal = Math.abs(da[i + 3] - db[i + 3])
      const delta = Math.max(dr, dg, dbl, dal)
      sumSquares += dr * dr + dg * dg + dbl * dbl
      sumDelta += delta
      if (delta > maxDelta) maxDelta = delta
      if (delta > tolerance) {
        changed++
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  const mse = total ? sumSquares / (total * 3) : 0
  return {
    total,
    changed,
    percent: total ? (changed / total) * 100 : 0,
    maxDelta,
    meanDelta: total ? sumDelta / total : 0,
    psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse),
    identical: maxDelta === 0,
    box: maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
  }
}

/**
 * A picture of the differences, written into out.data (same size): changed pixels in the
 * highlight colour, everything else a faded grey copy of the first picture.
 */
export function differencePicture(a, b, out, { tolerance = 0, highlight = [255, 0, 90] } = {}) {
  const da = a.data
  const db = b.data
  const o = out.data
  for (let i = 0; i < da.length; i += 4) {
    const delta = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]), Math.abs(da[i + 3] - db[i + 3]))
    if (delta > tolerance) {
      o[i] = highlight[0]
      o[i + 1] = highlight[1]
      o[i + 2] = highlight[2]
      o[i + 3] = 255
    } else {
      // Grey, faded towards white, over white where the picture is see-through.
      const alpha = da[i + 3] / 255
      const grey = (0.2126 * da[i] + 0.7152 * da[i + 1] + 0.0722 * da[i + 2]) * alpha + 255 * (1 - alpha)
      const faded = 255 - (255 - grey) * 0.35
      o[i] = faded
      o[i + 1] = faded
      o[i + 2] = faded
      o[i + 3] = 255
    }
  }
  return out
}

/** Size to compare at: the first picture's size, shrunk to at most maxPixels. */
export function compareSize(width, height, maxPixels = 16_000_000) {
  const k = Math.min(1, Math.sqrt(maxPixels / (width * height)))
  if (k === 1) return { width, height, scaled: false }
  return { width: Math.max(1, Math.floor(width * k)), height: Math.max(1, Math.floor(height * k)), scaled: true }
}
