// Test helpers for the image-edit specs (Node only; nothing in the app imports this).

/** A stand-in for ImageData from rows of [r, g, b, a] pixels. */
export function image(rows) {
  const height = rows.length
  const width = rows[0].length
  return { data: new Uint8ClampedArray(rows.flat(2)), width, height }
}

/** A width × height image filled with one [r, g, b, a] colour. */
export function solid(width, height, rgba) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return { data, width, height }
}

/** A width × height image whose pixels come from fn(x, y) => [r, g, b, a]. */
export function paint(width, height, fn) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(fn(x, y), (y * width + x) * 4)
  }
  return { data, width, height }
}

/** The [r, g, b, a] of one pixel. */
export const pixel = (img, x, y) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)]

/** A stand-in for a 2D canvas context that records every call and property change. */
export function recorder() {
  const calls = []
  const state = {}
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === 'calls') return calls
      if (prop in target) return target[prop]
      if (prop === 'measureText') return text => ({ width: String(text).length * 10 })
      return (...args) => { calls.push([prop, ...args]) }
    },
    set(target, prop, value) {
      calls.push(['set', prop, value])
      target[prop] = value
      return true
    },
  })
  return { ctx, calls }
}
