import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  hasTransparency, candidateTypes, smallest, change, optimizeImages, imageOptimizer, isAnimatedGif, gifFrameCount, isAnimatedPng,
  isAnimatedWebp, isAnimatedAvif, animationKind,
} from './image-edit-optimize.js'
import { specValues, visibleOptions } from '../util.js'

/** A stand-in codec: every encode returns a blob of the size given for its type. */
function fakeCodec({ sizes, width = 100, height = 50, alpha = 255, fail = [], writes = {} } = {}) {
  const calls = []
  return {
    calls,
    pixelReads: 0,
    decode: async (file, { maxSide = Infinity } = {}) => {
      if (fail.includes(file.name)) throw new Error(`${file.name} could not be opened as an image.`)
      const s = Math.min(1, maxSide / Math.max(width, height))
      return { canvas: { id: 'canvas' }, width: Math.round(width * s), height: Math.round(height * s), originalWidth: width, originalHeight: height }
    },
    pixels() {
      this.pixelReads++
      return { data: new Uint8ClampedArray([0, 0, 0, alpha, 0, 0, 0, 255]) }
    },
    flatten: (canvas, color) => ({ ...canvas, flat: color }),
    encode: async (canvas, type, quality) => {
      calls.push([type, quality, canvas.flat || null])
      return new Blob([new Uint8Array(sizes[type] ?? 999)], { type: writes[type] || type })
    },
  }
}

const file = (name, type, size) => new File([new Uint8Array(size)], name, { type })
const run = (files, values, codec) => optimizeImages(files, specValues(imageOptimizer, values), { codec })

test('helpers: transparency, candidates, smallest and change', () => {
  assert.equal(hasTransparency({ data: new Uint8ClampedArray([1, 2, 3, 255]) }), false)
  assert.equal(hasTransparency({ data: new Uint8ClampedArray([1, 2, 3, 254]) }), true)
  assert.deepEqual(candidateTypes('auto', 'image/jpeg', false), ['image/webp', 'image/jpeg'])
  assert.deepEqual(candidateTypes('auto', 'image/png', true), ['image/webp', 'image/png'])
  assert.deepEqual(candidateTypes('auto', 'image/png', false), ['image/webp', 'image/jpeg', 'image/png'])
  assert.deepEqual(candidateTypes('same', 'image/webp', false), ['image/webp'])
  assert.deepEqual(candidateTypes('same', 'image/avif', false), ['image/jpeg'])
  assert.deepEqual(candidateTypes('same', 'image/gif', true), ['image/png'])
  assert.deepEqual(candidateTypes('image/png', 'image/jpeg', false), ['image/png'])
  const a = { blob: { size: 5 } }
  const b = { blob: { size: 5 } }
  assert.equal(smallest([a, b, { blob: { size: 9 } }]), a)
  assert.equal(change(1000, 600), '−40%')
  assert.equal(change(1000, 1050), '+5%')
  assert.equal(change(1000, 1000), '0%')
  assert.equal(change(0, 5), '—')
})

test('the smallest format wins and is named after it', async () => {
  const codec = fakeCodec({ sizes: { 'image/webp': 600, 'image/jpeg': 700 } })
  const out = await run([file('photo.jpg', 'image/jpeg', 1000)], {}, codec)
  assert.equal(out.outputs.length, 1)
  assert.equal(out.outputs[0].name, 'photo.webp')
  assert.equal(out.outputs[0].type, 'image/webp')
  assert.equal(out.outputs[0].data.size, 600)
  assert.deepEqual(out.table.rows[0], ['photo.jpg', '1000 B', '600 B', '−40%', '100 × 50', 'WebP (smallest of WebP, JPG)'])
  assert.deepEqual(out.stats.map(s => s.value), ['1', '1000 B', '600 B', '40%'])
  assert.deepEqual(codec.calls, [['image/webp', 0.8, null], ['image/jpeg', 0.8, null]])
})

test('an image already smaller than any result is kept as it was', async () => {
  const original = file('tiny.png', 'image/png', 300)
  const out = await run([original], {}, fakeCodec({ sizes: { 'image/webp': 600, 'image/jpeg': 700, 'image/png': 900 } }))
  assert.equal(out.outputs[0].data, original)
  assert.equal(out.outputs[0].name, 'tiny.png')
  assert.match(out.table.rows[0][5], /Kept the original/)
  assert.match(out.note, /already smaller.*metadata/)
  // With the option off, the best new version is used even though it is bigger.
  const forced = await run([original], { keepSmaller: false }, fakeCodec({ sizes: { 'image/webp': 600, 'image/jpeg': 700, 'image/png': 900 } }))
  assert.equal(forced.outputs[0].name, 'tiny.webp')
})

test('scaled-down images always use the new version; an asked-for format is always used', async () => {
  const resized = await run([file('big.jpg', 'image/jpeg', 100)], { maxSide: 50 }, fakeCodec({ sizes: { 'image/webp': 600, 'image/jpeg': 700 } }))
  assert.equal(resized.outputs[0].name, 'big.webp')
  assert.equal(resized.table.rows[0][4], '50 × 25')
  const asked = await run([file('a.jpg', 'image/jpeg', 100)], { format: 'image/webp' }, fakeCodec({ sizes: { 'image/webp': 600 } }))
  assert.equal(asked.outputs[0].name, 'a.webp')
})

test('transparent pictures are never made JPG automatically, and get a white background when JPG is chosen', async () => {
  const codec = fakeCodec({ alpha: 0, sizes: { 'image/webp': 600, 'image/png': 500 } })
  const out = await run([file('logo.png', 'image/png', 1000)], {}, codec)
  assert.deepEqual(codec.calls.map(c => c[0]), ['image/webp', 'image/png'])
  assert.equal(out.outputs[0].name, 'logo.png')
  assert.equal(codec.calls[1][1], undefined) // PNG has no quality setting
  const jpeg = fakeCodec({ alpha: 0, sizes: { 'image/jpeg': 50 } })
  await run([file('logo.png', 'image/png', 1000)], { format: 'image/jpeg' }, jpeg)
  assert.deepEqual(jpeg.calls, [['image/jpeg', 0.8, '#ffffff']])
})

test('a browser that cannot write WebP writes PNG, and the file is named for what it is', async () => {
  const codec = fakeCodec({ sizes: { 'image/webp': 300, 'image/jpeg': 700 }, writes: { 'image/webp': 'image/png' } })
  const out = await run([file('photo.jpg', 'image/jpeg', 1000)], {}, codec)
  assert.equal(out.outputs[0].name, 'photo.png')
  assert.equal(out.outputs[0].type, 'image/png')
})

test('files that cannot be opened are listed and left out', async () => {
  const codec = fakeCodec({ fail: ['broken.jpg'], sizes: { 'image/webp': 10, 'image/jpeg': 20 } })
  const out = await run([file('broken.jpg', 'image/jpeg', 50), file('ok.jpg', 'image/jpeg', 50)], {}, codec)
  assert.equal(out.outputs.length, 1)
  assert.match(out.table.rows[0][5], /could not be opened/)
  assert.match(out.note, /1 file could not be opened/)
  const none = await run([file('broken.jpg', 'image/jpeg', 50)], {}, codec)
  assert.match(none.error, /None of these files/)
  assert.deepEqual(await optimizeImages([], {}, { codec }), { error: 'Add at least one image.' })
})

const ascii = text => [...text].map(c => c.charCodeAt(0))
const bytes = (...parts) => new Uint8Array(parts.flat())

// A real 1 × 1 GIF frame: image descriptor, a 2-colour local colour table, LZW code size 2, one data sub-block.
const FRAME = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80, 0, 0, 0, 255, 255, 255, 2, 2, 0x4c, 0x01, 0]
const LOOP = [0x21, 0xff, 0x0b, ...ascii('NETSCAPE2.0'), 3, 1, 0, 0, 0]
const DELAY = [0x21, 0xf9, 4, 0, 10, 0, 0, 0]
/** GIF89a with a 4-colour global colour table, then the given blocks and the trailer. */
const gif = (...blocks) => bytes(ascii('GIF89a'), [1, 0, 1, 0, 0x81, 0, 0], new Array(12).fill(0), ...blocks, [0x3b])

test('GIF frames are counted by walking the blocks, not by the looping block', () => {
  assert.equal(gifFrameCount(gif(FRAME)), 1)
  assert.equal(gifFrameCount(gif(LOOP, DELAY, FRAME, DELAY, FRAME, DELAY, FRAME)), 3)
  assert.equal(gifFrameCount(gif(LOOP, DELAY, FRAME, DELAY, FRAME, DELAY, FRAME), 2), 2) // stops early
  assert.equal(isAnimatedGif(gif(LOOP, FRAME)), false, 'a still GIF with a looping block')
  assert.equal(isAnimatedGif(gif(DELAY, FRAME, DELAY, FRAME)), true, 'an animation that plays once, with no looping block')
  // Cut off inside the second frame's data: two frames were started, so it is an animation.
  const cut = gif(FRAME, FRAME)
  assert.equal(gifFrameCount(cut.subarray(0, cut.length - 4)), 2)
  // Damage after the first frame stops the count there; bytes that are not a GIF give 0.
  assert.equal(gifFrameCount(gif(FRAME, [0x99], FRAME)), 1)
  assert.equal(gifFrameCount(bytes(ascii('\x89PNG NETSCAPE2.0'))), 0)
  assert.equal(gifFrameCount(new Uint8Array([71, 73])), 0)
  assert.equal(gifFrameCount(gif().subarray(0, 20)), 0)
})

const chunk = (type, data) => [0, 0, data.length >> 8, data.length & 255, ...ascii(type), ...data, 0, 0, 0, 0]
const png = (...chunks) => bytes([0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a], chunk('IHDR', new Array(13).fill(0)), ...chunks, chunk('IEND', []))
const webp = flags => bytes(ascii('RIFF'), [30, 0, 0, 0], ascii('WEBPVP8X'), [10, 0, 0, 0, flags], new Array(9).fill(0))

test('animated PNG (APNG) and WebP are recognised', () => {
  assert.equal(isAnimatedPng(png(chunk('acTL', [0, 0, 0, 3, 0, 0, 0, 0]), chunk('IDAT', [1, 2]))), true)
  assert.equal(isAnimatedPng(png(chunk('acTL', [0, 0, 0, 1, 0, 0, 0, 0]), chunk('IDAT', [1, 2]))), false, 'a single frame')
  assert.equal(isAnimatedPng(png(chunk('IDAT', [1, 2]), chunk('acTL', [0, 0, 0, 3, 0, 0, 0, 0]))), false, 'acTL after the image data does not count')
  assert.equal(isAnimatedPng(png(chunk('tEXt', ascii('Comment')), chunk('IDAT', [1]))), false)
  assert.equal(isAnimatedWebp(webp(0x02)), true)
  assert.equal(isAnimatedWebp(webp(0x10)), false, 'alpha only')
  assert.equal(isAnimatedWebp(bytes(ascii('RIFF'), [4, 0, 0, 0], ascii('WEBPVP8 '), new Array(10).fill(2))), false, 'a simple lossy WebP')
  assert.deepEqual([gif(FRAME, FRAME), png(chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])), webp(2), gif(FRAME)].map(animationKind), ['GIF', 'PNG', 'WebP', ''])
})

/** An AVIF file-type box: size, "ftyp", main brand, a 4-byte version, then compatible brands. */
const ftyp = (main, version, ...brands) => bytes([0, 0, 0, 16 + 4 * brands.length], ascii('ftyp'), ascii(main), version, ...brands.map(ascii), ascii('meta'))

test('animated AVIF (an image sequence) is recognised by its brand', () => {
  assert.equal(isAnimatedAvif(ftyp('avis', [0, 0, 0, 0], 'avif', 'mif1', 'msf1')), true)
  assert.equal(isAnimatedAvif(ftyp('avif', [0, 0, 0, 0], 'mif1', 'avis')), true, 'as a compatible brand')
  assert.equal(isAnimatedAvif(ftyp('avif', [0, 0, 0, 0], 'avif', 'mif1', 'miaf')), false, 'a still AVIF')
  assert.equal(isAnimatedAvif(ftyp('avif', ascii('avis'), 'mif1')), false, 'the version number is not a brand')
  // A brand past the end of the file-type box does not count.
  assert.equal(isAnimatedAvif(bytes([0, 0, 0, 16], ascii('ftypavif'), [0, 0, 0, 0], ascii('avis'))), false)
  assert.equal(animationKind(ftyp('avis', [0, 0, 0, 0], 'avif')), 'AVIF')
})

test('animations are left out instead of silently losing their frames; stills are optimised', async () => {
  const codec = fakeCodec({ sizes: { 'image/webp': 10, 'image/jpeg': 20, 'image/png': 30 } })
  const anim = new File([gif(LOOP, DELAY, FRAME, DELAY, FRAME)], 'dance.gif', { type: 'image/gif' })
  const still = new File([gif(LOOP, FRAME), new Uint8Array(200)], 'logo.gif', { type: 'image/gif' })
  const apng = new File([png(chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0]), chunk('IDAT', [1]))], 'spinner.png', { type: 'image/png' })
  const out = await run([anim, still, apng], {}, codec)
  assert.equal(out.outputs.length, 1)
  assert.equal(out.outputs[0].name, 'logo.webp')
  assert.match(out.table.rows[0][5], /Left out: an animated GIF/)
  assert.match(out.table.rows[2][5], /Left out: an animated PNG/)
  assert.match(out.note, /2 animated images are left out/)
  const only = await run([anim], {}, codec)
  assert.match(only.error, /Animated images cannot be optimised here/)
  assert.ok(imageOptimizer.notes.some(n => /APNG/.test(n) && /WebP/.test(n)))
})

test('JPEG photos are not scanned for transparency (they cannot have any); other files are', async () => {
  const jpeg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], 'photo.jpg', { type: 'image/jpeg' })
  const codec = fakeCodec({ sizes: { 'image/webp': 5, 'image/jpeg': 6 } })
  await run([jpeg], {}, codec)
  assert.equal(codec.pixelReads, 0)
  assert.deepEqual(codec.calls.map(c => c[0]), ['image/webp', 'image/jpeg'])
  // A PNG that was only named .jpg is still checked, so its transparency is not lost to JPG.
  const renamed = new File([png(chunk('IDAT', [1]))], 'logo.jpg', { type: 'image/jpeg' })
  const clear = fakeCodec({ alpha: 0, sizes: { 'image/webp': 5, 'image/png': 6 } })
  await run([renamed], {}, clear)
  assert.equal(clear.pixelReads, 1)
  assert.deepEqual(clear.calls.map(c => c[0]), ['image/webp'])
})

test('a stopped run returns nothing', async () => {
  const controller = new AbortController()
  controller.abort()
  const out = await optimizeImages([file('a.jpg', 'image/jpeg', 5)], specValues(imageOptimizer), { codec: fakeCodec({ sizes: {} }), signal: controller.signal })
  assert.deepEqual(out, {})
})

test('options: quality hides for PNG, size is blank by default', () => {
  assert.equal(specValues(imageOptimizer).maxSide, '')
  assert.deepEqual(visibleOptions(imageOptimizer, specValues(imageOptimizer, { format: 'image/png' })).map(o => o.key), ['maxSide', 'format', 'keepSmaller'])
})
