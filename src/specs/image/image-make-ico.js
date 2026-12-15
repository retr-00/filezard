// The ICO container, written and read byte by byte. Each icon size is stored as a PNG
// ("PNG-in-ICO"), which every browser and Windows since Vista reads.
//
// Layout (little-endian):
//   ICONDIR       6 bytes   reserved 0, type 1 (icon) or 2 (cursor), image count
//   ICONDIRENTRY 16 bytes   per image: width, height (0 means 256), colour count, reserved,
//                           planes, bits per pixel, data size, data offset
//   image data              the PNG files, one after another

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

const isPng = (bytes, at = 0) => PNG_SIGNATURE.every((b, i) => bytes[at + i] === b)

/** Width and height from a PNG's IHDR chunk, or null when it is not a PNG. */
export function pngSize(bytes) {
  if (!bytes || bytes.length < 24 || !isPng(bytes) || String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

/**
 * Builds an .ico file from PNG images: [{ png: Uint8Array, width?, height? }].
 * Sizes come from the PNG headers when not given; each side must be 1 to 256 pixels.
 * Images are stored smallest first, as icon editors do.
 */
export function buildIco(images) {
  if (!images?.length) throw new Error('An icon needs at least one image.')
  if (images.length > 255) throw new Error('An icon can hold at most 255 images.')
  const list = images.map((img) => {
    const size = pngSize(img.png)
    if (!size) throw new Error('Every icon image must be a PNG.')
    const width = img.width ?? size.width
    const height = img.height ?? size.height
    if (width < 1 || width > 256 || height < 1 || height > 256) throw new Error(`Icon images can be at most 256 × 256 pixels (got ${width} × ${height}).`)
    return { png: img.png, width, height }
  }).sort((a, b) => a.width * a.height - b.width * b.height)

  const headerSize = 6 + 16 * list.length
  const total = headerSize + list.reduce((sum, img) => sum + img.png.length, 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint16(0, 0, true)
  view.setUint16(2, 1, true)
  view.setUint16(4, list.length, true)
  let offset = headerSize
  list.forEach((img, i) => {
    const e = 6 + 16 * i
    out[e] = img.width >= 256 ? 0 : img.width
    out[e + 1] = img.height >= 256 ? 0 : img.height
    out[e + 2] = 0 // colour count: 0 for true-colour images
    out[e + 3] = 0 // reserved
    view.setUint16(e + 4, 1, true) // colour planes
    view.setUint16(e + 6, 32, true) // bits per pixel
    view.setUint32(e + 8, img.png.length, true)
    view.setUint32(e + 12, offset, true)
    out.set(img.png, offset)
    offset += img.png.length
  })
  return out
}

/**
 * Reads the directory of an .ico or .cur file:
 * { type: 'icon' | 'cursor', entries: [{ width, height, bitCount, size, offset, format }] }
 * format is 'png' or 'bmp'. Throws with a plain message when the file is not an icon.
 */
export function readIco(bytes) {
  if (!bytes || bytes.length < 6) throw new Error('This file is too short to be an icon.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const type = view.getUint16(2, true)
  const count = view.getUint16(4, true)
  if (view.getUint16(0, true) !== 0 || (type !== 1 && type !== 2) || count === 0) throw new Error('This is not an ICO or CUR file.')
  if (bytes.length < 6 + 16 * count) throw new Error('The icon directory is cut short.')
  const entries = []
  for (let i = 0; i < count; i++) {
    const e = 6 + 16 * i
    const size = view.getUint32(e + 8, true)
    const offset = view.getUint32(e + 12, true)
    if (offset + size > bytes.length) throw new Error(`Image ${i + 1} of the icon is cut short.`)
    const png = isPng(bytes, offset)
    const real = png ? pngSize(bytes.subarray(offset, offset + size)) : null
    entries.push({
      width: real?.width ?? (bytes[e] || 256),
      height: real?.height ?? (bytes[e + 1] || 256),
      bitCount: view.getUint16(e + 6, true),
      size,
      offset,
      format: png ? 'png' : 'bmp',
    })
  }
  return { type: type === 2 ? 'cursor' : 'icon', entries }
}
