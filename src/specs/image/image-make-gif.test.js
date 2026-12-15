import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  pickApi, gifWriter, sharedPalette, playOrder, gifFrameSize, repeatFor, samplePixels, gifLoopCount,
  drawPatch, compositeFrames, readGif, selectFrames, gifMaker, gifFrameExtractor, gifDecodeProblem,
  MAX_GIF_FRAME_PIXELS, MAX_GIF_DECODE_PIXELS,
} from './image-make-gif.js'
import { specValues } from '../util.js'

/** A w × h frame of one RGBA colour. */
const solid = (w, h, rgba) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4)
  return data
}

const pixel = (data, w, x, y) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]

test('module functions are found in both module shapes', () => {
  const f = () => 1
  assert.equal(pickApi({ a: f }, ['a']).a, f)
  assert.equal(pickApi({ default: { a: f } }, ['a']).a, f)
  assert.equal(pickApi({ default: f, a: f }, ['a']).a, f)
})

test('a GIF written here reads back with its frames, delays and loop', () => {
  const writer = gifWriter({ width: 4, height: 3, delay: 500, repeat: 0 })
  writer.add(solid(4, 3, [255, 0, 0, 255]))
  writer.add(solid(4, 3, [0, 0, 255, 255]), 250)
  const bytes = writer.finish()
  assert.deepEqual([...bytes.subarray(0, 6)].map(c => String.fromCharCode(c)).join(''), 'GIF89a')
  const gif = readGif(bytes)
  assert.equal(gif.width, 4)
  assert.equal(gif.height, 3)
  assert.equal(gif.count, 2)
  assert.deepEqual(gif.delays, [500, 250])
  const seen = []
  for (const { pixels } of compositeFrames(gif.width, gif.height, gif.frames)) seen.push(pixel(pixels, 4, 3, 2))
  assert.deepEqual(seen, [[255, 0, 0, 255], [0, 0, 255, 255]])
  assert.equal(gifLoopCount(bytes), 0)
})

test('loop counts: once has no loop block, n repeats are stored', () => {
  const make = repeat => {
    const w = gifWriter({ width: 2, height: 2, repeat })
    w.add(solid(2, 2, [0, 0, 0, 255]))
    return w.finish()
  }
  assert.equal(gifLoopCount(make(-1)), null)
  assert.equal(gifLoopCount(make(4)), 4)
  assert.equal(repeatFor({ loop: 'forever' }), 0)
  assert.equal(repeatFor({ loop: 'once' }), -1)
  assert.equal(repeatFor({ loop: 'times', times: 3 }), 2)
})

test('transparent GIFs keep see-through pixels and clear between frames', () => {
  const half = new Uint8ClampedArray(4 * 2 * 4)
  for (let i = 0; i < 8; i++) half.set(i % 4 < 2 ? [0, 200, 0, 255] : [0, 0, 0, 0], i * 4)
  const w = gifWriter({ width: 4, height: 2, transparent: true })
  w.add(half)
  w.add(solid(4, 2, [0, 0, 0, 0]))
  const gif = readGif(w.finish())
  const frames = []
  for (const { pixels, frame } of compositeFrames(4, 2, gif.frames)) frames.push({ left: pixel(pixels, 4, 0, 0), right: pixel(pixels, 4, 3, 0), disposal: frame.disposalType })
  assert.deepEqual(frames[0].left, [0, 200, 0, 255])
  assert.equal(frames[0].right[3], 0)
  assert.equal(frames[0].disposal, 2)
  // Frame 1 was cleared, so the empty second frame shows nothing.
  assert.equal(frames[1].left[3], 0)
})

test('a shared palette is used for every frame', () => {
  const red = solid(2, 2, [255, 0, 0, 255])
  const blue = solid(2, 2, [0, 0, 255, 255])
  const sample = new Uint8ClampedArray([...red, ...blue])
  const palette = sharedPalette(sample, 16)
  const w = gifWriter({ width: 2, height: 2, palette })
  w.add(red)
  w.add(blue)
  const gif = readGif(w.finish())
  const colours = []
  for (const { pixels } of compositeFrames(2, 2, gif.frames)) colours.push(pixel(pixels, 2, 1, 1))
  assert.deepEqual(colours, [[255, 0, 0, 255], [0, 0, 255, 255]])
})

test('patches are composited with the disposal rules', () => {
  const W = 3
  const H = 3
  const frames = [
    { dims: { left: 0, top: 0, width: 3, height: 3 }, patch: solid(3, 3, [10, 10, 10, 255]), disposalType: 1 },
    // Drawn at (1, 1), then cleared afterwards (2).
    { dims: { left: 1, top: 1, width: 2, height: 2 }, patch: solid(2, 2, [200, 0, 0, 255]), disposalType: 2 },
    // A transparent pixel lets the canvas show through; restore afterwards (3).
    { dims: { left: 0, top: 0, width: 1, height: 2 }, patch: new Uint8ClampedArray([0, 200, 0, 255, 0, 0, 0, 0]), disposalType: 3 },
    { dims: { left: 2, top: 0, width: 1, height: 1 }, patch: solid(1, 1, [0, 0, 200, 255]), disposalType: 0 },
  ]
  const snaps = []
  for (const { pixels } of compositeFrames(W, H, frames)) snaps.push(pixels.slice())
  assert.deepEqual(pixel(snaps[1], W, 2, 2), [200, 0, 0, 255])
  // After frame 2 is cleared, its area is transparent in frame 3.
  assert.deepEqual(pixel(snaps[2], W, 2, 2), [0, 0, 0, 0])
  assert.deepEqual(pixel(snaps[2], W, 0, 0), [0, 200, 0, 255])
  assert.deepEqual(pixel(snaps[2], W, 0, 1), [10, 10, 10, 255])
  // Frame 3 is undone before frame 4.
  assert.deepEqual(pixel(snaps[3], W, 0, 0), [10, 10, 10, 255])
  assert.deepEqual(pixel(snaps[3], W, 2, 0), [0, 0, 200, 255])
})

test('patches that stick out of the picture are clipped', () => {
  const canvas = new Uint8ClampedArray(2 * 2 * 4)
  drawPatch(canvas, 2, 2, solid(3, 3, [1, 2, 3, 255]), { left: 1, top: 1, width: 3, height: 3 })
  assert.deepEqual([...canvas], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 255])
})

test('frame choices: range, every nth, and stopping early', () => {
  assert.deepEqual(selectFrames(10, specValues(gifFrameExtractor)), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.deepEqual(selectFrames(10, specValues(gifFrameExtractor, { from: 3, to: 8, every: 2 })), [2, 4, 6])
  assert.deepEqual(selectFrames(5, { from: 9, to: '', every: 1 }), [4])
  let n = 0
  for (const step of compositeFrames(1, 1, [1, 2, 3].map(() => ({ dims: { left: 0, top: 0, width: 1, height: 1 }, patch: solid(1, 1, [0, 0, 0, 255]) })), { last: 1 })) n += step.index + 1
  assert.equal(n, 3)
})

/**
 * A hand-made GIF: a `screen` logical screen and one image descriptor per entry of `frames`
 * ([width, height]), each with 1 byte of LZW data (clear, end) — a few dozen bytes in all.
 */
function craftedGif(screen, frames) {
  const b = []
  const u16 = v => b.push(v & 255, (v >> 8) & 255)
  b.push(...[...'GIF89a'].map(c => c.charCodeAt(0)))
  u16(screen[0]); u16(screen[1]); b.push(0x00, 0, 0)
  for (const [w, h] of frames) {
    b.push(0x2c); u16(0); u16(0); u16(w); u16(h)
    b.push(0x80, 0, 0, 0, 255, 255, 255) // a 2-colour local table
    b.push(2, 1, 0x2c, 0) // LZW minimum code size, one sub-block (clear, end), terminator
  }
  b.push(0x3b)
  return new Uint8Array(b)
}

test('a tiny GIF claiming a huge frame is refused before anything is decoded', async () => {
  const bomb = craftedGif([1, 1], [[65535, 65535]])
  assert.ok(bomb.length < 40)
  const started = Date.now()
  assert.throws(() => readGif(bomb), /Frame 1 of this GIF claims to be 65535 × 65535 pixels \(4,294\.8 megapixels\), more than the 50 megapixels/)
  // Bigger than the cap but small enough that the old decoder would have finished: the run must not decode it.
  const file = new File([craftedGif([1, 1], [[8192, 8192]])], 'bomb.gif', { type: 'image/gif' })
  const out = await gifFrameExtractor.run([file], specValues(gifFrameExtractor), {})
  assert.match(out.error, /Frame 1 of this GIF claims to be 8192 × 8192 pixels/)
  assert.equal(out.outputs, undefined)
  assert.ok(Date.now() - started < 1000, `refused in ${Date.now() - started} ms`)
})

test('the picture size and the total decoding work are capped too', async () => {
  assert.throws(() => readGif(craftedGif([10000, 10000], [[1, 1]])), /This GIF is 10000 × 10000 pixels \(100 megapixels\), more than the 50 megapixels this tool opens/)
  // 11 frames of 7000 × 7000: each is allowed, all of them together are not.
  const side = 7000
  assert.ok(side * side <= MAX_GIF_FRAME_PIXELS && 11 * side * side > MAX_GIF_DECODE_PIXELS)
  const gif = readGif(craftedGif([side, side], Array.from({ length: 11 }, () => [side, side])))
  assert.equal(gif.count, 11)
  assert.deepEqual(gif.areas, Array(11).fill(side * side))
  assert.equal(gifDecodeProblem(gif, 9), '', 'ten frames fit')
  assert.match(gifDecodeProblem(gif, 10), /Frames 1 to 11 of this GIF add up to 539 megapixels, more than the 500 megapixels/)
  const file = new File([craftedGif([side, side], Array.from({ length: 11 }, () => [side, side]))], 'big.gif', { type: 'image/gif' })
  const started = Date.now()
  const out = await gifFrameExtractor.run([file], specValues(gifFrameExtractor, { from: 11 }), {})
  assert.match(out.error, /Choose an earlier “To frame”/)
  assert.ok(Date.now() - started < 1000, 'refused without decoding')
  // A normal GIF stays well inside the limits.
  const w = gifWriter({ width: 4, height: 3 })
  w.add(solid(4, 3, [255, 0, 0, 255]))
  const small = readGif(w.finish())
  assert.deepEqual(small.areas, [12])
  assert.equal(gifDecodeProblem(small, 0), '')
})

test('bad files and helpers', () => {
  assert.throws(() => readGif(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])), /GIF/)
  assert.deepEqual(playOrder(4, true), [0, 1, 2, 3, 2, 1])
  assert.deepEqual(playOrder(2, true), [0, 1])
  assert.deepEqual(gifFrameSize({ width: 1600, height: 900 }, specValues(gifMaker)), { width: 480, height: 270 })
  // A tall first picture keeps its 1:10 shape: 120 × 1200 rather than 400 wide with bars.
  assert.deepEqual(gifFrameSize({ width: 100, height: 1000 }, specValues(gifMaker, { width: 400 })), { width: 120, height: 1200 })
  assert.deepEqual(gifFrameSize({ width: 300, height: 1200 }, specValues(gifMaker, { width: 300 })), { width: 300, height: 1200 })
  const sample = samplePixels(solid(10, 10, [1, 2, 3, 4]), 10)
  assert.equal(sample.length, 40)
  assert.deepEqual([...sample.subarray(0, 4)], [1, 2, 3, 4])
})
