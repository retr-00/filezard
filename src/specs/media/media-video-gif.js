// GIF writing for Video to GIF: plans the frames, builds a shared palette from sample
// frames, and encodes RGBA frames with gifenc. DOM-free, so it is tested in Node with
// synthetic frames and read back with gifuct-js.
import * as gifencModule from 'gifenc'
import { gifDelays } from './media-video-math.js'

// gifenc ships CommonJS for Node and an ES module for bundlers; the names sit in
// different places in each.
const gifenc = gifencModule.GIFEncoder ? gifencModule : gifencModule.default

/** Most frames one GIF may have here; long GIFs get huge and slow to encode. */
export const MAX_GIF_FRAMES = 450
/** Most pixels (width × height × frames) one GIF may have, to keep encoding to about a minute. */
export const MAX_GIF_PIXELS = 160_000_000

/**
 * Which moments to take frames from and how long each is shown.
 * Returns { times, delays, width, height, frames } or { error } in plain words.
 */
export function gifPlan({ start, length, duration, fps, speed = 1, width, sourceWidth, sourceHeight }) {
  if (!(duration > 0)) return { error: 'The length of this video could not be read.' }
  if (!(start >= 0) || start >= duration) return { error: 'The start must be inside the video.' }
  if (!(length > 0)) return { error: 'Choose how long the GIF should be.' }
  const end = Math.min(duration, start + length)
  const count = Math.max(1, Math.round((end - start) * fps))
  if (count > MAX_GIF_FRAMES) {
    return { error: `That makes ${count} frames; at most ${MAX_GIF_FRAMES} fit in one GIF here. Make it shorter or use fewer frames per second.` }
  }
  const outWidth = Math.max(16, Math.min(Math.round(width || sourceWidth), sourceWidth || width))
  const outHeight = Math.max(16, Math.round(outWidth * sourceHeight / sourceWidth))
  if (outWidth * outHeight * count > MAX_GIF_PIXELS) {
    return { error: `A ${outWidth} × ${outHeight} GIF with ${count} frames is too big to make here. Choose a smaller width, fewer frames per second or a shorter part.` }
  }
  const times = Array.from({ length: count }, (_, i) => start + i / fps)
  return { times, delays: gifDelays(count, fps, speed), width: outWidth, height: outHeight, frames: count, end }
}

/**
 * Evenly spread pixels of an RGBA image, at most `maxPixels` of them, as a new RGBA array
 * (alpha set to opaque). Used to keep palette sampling small whatever the frame size.
 */
export function samplePixels(rgba, maxPixels) {
  const pixels = Math.floor(rgba.length / 4)
  const stride = Math.max(1, Math.ceil(pixels / Math.max(1, maxPixels)))
  const out = new Uint8Array(Math.ceil(pixels / stride) * 4)
  let o = 0
  for (let p = 0; p < pixels; p += stride) {
    const i = p * 4
    out[o++] = rgba[i]
    out[o++] = rgba[i + 1]
    out[o++] = rgba[i + 2]
    out[o++] = 255
  }
  return out
}

/** Pixels sampled from all sample frames together when building a shared palette. */
export const PALETTE_SAMPLE_PIXELS = 240_000

/**
 * One palette for the whole GIF, built from a few sample frames (RGBA arrays). Sharing a
 * palette avoids colours flickering between frames and keeps files smaller. At most
 * `budget` pixels are used in total, so big frames cost no more than small ones.
 */
export function samplePalette(frames, colors = 256, budget = PALETTE_SAMPLE_PIXELS) {
  const each = Math.max(1, Math.floor(budget / Math.max(1, frames.length)))
  const parts = frames.map(rgba => samplePixels(rgba, each))
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.length }
  return gifenc.quantize(all, colors, { format: 'rgb565' })
}

/**
 * A GIF being written frame by frame.
 *   palette  a shared palette (from samplePalette) or null for one palette per frame
 *   loop     true to repeat forever, false to play once
 * add(rgba, delayMs) then finish() → Uint8Array.
 */
export function createGifWriter({ width, height, colors = 256, palette = null, loop = true }) {
  const gif = gifenc.GIFEncoder()
  let count = 0
  return {
    add(rgba, delay) {
      const own = palette || gifenc.quantize(rgba, colors, { format: 'rgb565' })
      const index = gifenc.applyPalette(rgba, own, 'rgb565')
      const options = { delay }
      // The first frame carries the global palette and the loop setting; frames with their
      // own palettes carry a local colour table.
      if (count === 0) Object.assign(options, { palette: own, repeat: loop ? 0 : -1 })
      else if (!palette) options.palette = own
      gif.writeFrame(index, width, height, options)
      count++
    },
    get frames() { return count },
    finish() {
      gif.finish()
      return gif.bytes()
    },
  }
}
