// Test helper (not a spec): draws a QR matrix into RGBA pixels and reads it back
// with jsQR, so the generator tests can prove a phone-style decoder gets the text back.
import jsQRModule from 'jsqr'

const jsQR = typeof jsQRModule === 'function' ? jsQRModule : jsQRModule.default

/** RGBA pixels for a matrix: black modules on white, `scale` pixels per module. */
export function rasterize(matrix, { margin = 4, scale = 3 } = {}) {
  const width = (matrix.size + margin * 2) * scale
  const data = new Uint8ClampedArray(width * width * 4)
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const row = Math.floor(y / scale) - margin
      const col = Math.floor(x / scale) - margin
      const dark = row >= 0 && col >= 0 && row < matrix.size && col < matrix.size && matrix.dark(row, col)
      const i = (y * width + x) * 4
      data[i] = data[i + 1] = data[i + 2] = dark ? 0 : 255
      data[i + 3] = 255
    }
  }
  return { data, width, height: width }
}

/** Decoded text of a matrix, or null. */
export function readBack(matrix) {
  const { data, width, height } = rasterize(matrix)
  return jsQR(data, width, height)?.data ?? null
}
