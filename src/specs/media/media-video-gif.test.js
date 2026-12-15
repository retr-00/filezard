import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseGIF, decompressFrames } from 'gifuct-js'
import { gifPlan, samplePalette, samplePixels, createGifWriter, MAX_GIF_FRAMES, PALETTE_SAMPLE_PIXELS } from './media-video-gif.js'

const W = 8
const H = 6
function solid(r, g, b) {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) data.set([r, g, b, 255], i * 4)
  return data
}
function readBack(bytes) {
  const parsed = parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  return { parsed, frames: decompressFrames(parsed, true) }
}

test('gifPlan picks frame times, delays and an even-shaped size', () => {
  const plan = gifPlan({ start: 2, length: 1, duration: 10, fps: 10, width: 480, sourceWidth: 1920, sourceHeight: 1080 })
  assert.equal(plan.frames, 10)
  assert.deepEqual(plan.times.map(t => Math.round(t * 1000) / 1000), [2, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9])
  assert.ok(plan.delays.every(d => d === 100))
  assert.deepEqual([plan.width, plan.height], [480, 270])
})

test('gifPlan stops at the end of the video and never enlarges', () => {
  const plan = gifPlan({ start: 9.5, length: 5, duration: 10, fps: 4, width: 800, sourceWidth: 320, sourceHeight: 240 })
  assert.equal(plan.frames, 2, 'only half a second is left')
  assert.deepEqual([plan.width, plan.height], [320, 240])
})

test('gifPlan refuses GIFs that would be too long or too big', () => {
  assert.match(gifPlan({ start: 0, length: 60, duration: 100, fps: 25, width: 320, sourceWidth: 640, sourceHeight: 360 }).error, new RegExp(`1500 frames; at most ${MAX_GIF_FRAMES}`))
  assert.match(gifPlan({ start: 0, length: 17, duration: 100, fps: 25, width: 1920, sourceWidth: 1920, sourceHeight: 1080 }).error, /too big to make here/)
  assert.match(gifPlan({ start: 20, length: 1, duration: 10, fps: 10, width: 100, sourceWidth: 100, sourceHeight: 100 }).error, /start must be inside/)
  assert.match(gifPlan({ start: 0, length: 0, duration: 10, fps: 10, width: 100, sourceWidth: 100, sourceHeight: 100 }).error, /how long/)
})

test('writes an animated GIF that loops forever with a shared palette', () => {
  const frames = [solid(255, 0, 0), solid(0, 255, 0), solid(0, 0, 255)]
  const palette = samplePalette(frames, 16)
  assert.ok(palette.length >= 3 && palette.length <= 16)
  const writer = createGifWriter({ width: W, height: H, palette, loop: true })
  frames.forEach(f => writer.add(f, 70))
  assert.equal(writer.frames, 3)
  const bytes = writer.finish()
  assert.equal(String.fromCharCode(...bytes.slice(0, 6)), 'GIF89a')
  const { parsed, frames: out } = readBack(bytes)
  assert.equal(out.length, 3)
  assert.deepEqual(out.map(f => f.delay), [70, 70, 70])
  assert.deepEqual(out.map(f => [f.dims.width, f.dims.height]), [[W, H], [W, H], [W, H]])
  assert.deepEqual([...out[0].patch.slice(0, 3)], [255, 0, 0])
  assert.deepEqual([...out[1].patch.slice(0, 3)], [0, 255, 0])
  assert.deepEqual([...out[2].patch.slice(0, 3)], [0, 0, 255])
  const loop = parsed.frames.find(f => f.application)
  assert.equal(loop.application.id, 'NETSCAPE2.0')
  assert.equal(loop.application.blocks[1] | (loop.application.blocks[2] << 8), 0, 'loop count 0 means forever')
  assert.equal(parsed.frames.filter(f => f.image && f.image.descriptor.lct.exists).length, 0, 'no local colour tables')
})

test('per-frame palettes and play-once GIFs', () => {
  const writer = createGifWriter({ width: W, height: H, colors: 8, loop: false })
  writer.add(solid(250, 200, 10), 100)
  writer.add(solid(10, 20, 30), 40)
  const { parsed, frames } = readBack(writer.finish())
  assert.equal(frames.length, 2)
  assert.deepEqual(frames.map(f => f.delay), [100, 40])
  assert.ok(!parsed.frames.some(f => f.application), 'no loop extension: plays once')
  assert.equal(parsed.frames.filter(f => f.image?.descriptor.lct.exists).length, 1, 'the second frame has its own palette')
  const [r, g, b] = frames[0].patch
  assert.ok(Math.abs(r - 250) <= 8 && Math.abs(g - 200) <= 8 && Math.abs(b - 10) <= 8, 'colours survive quantising to RGB565')
})

test('palette sampling stays small however big the frames are', () => {
  const big = new Uint8ClampedArray(1000 * 1000 * 4)
  for (let i = 0; i < big.length; i += 4) big.set([i % 251, 30, 200, 255], i)
  const sample = samplePixels(big, 10_000)
  assert.equal(sample.length / 4, 10_000)
  assert.deepEqual([...sample.slice(0, 4)], [0, 30, 200, 255])
  assert.equal(samplePixels(new Uint8ClampedArray(16), 100).length, 16, 'small images are kept whole')
  const before = process.memoryUsage().heapUsed
  const palette = samplePalette([big, big, big, big], 64)
  assert.ok(palette.length > 1 && palette.length <= 64)
  assert.ok(process.memoryUsage().heapUsed - before < 64 * 1024 * 1024, 'no huge temporary arrays')
  assert.ok(PALETTE_SAMPLE_PIXELS <= 250_000)
})
