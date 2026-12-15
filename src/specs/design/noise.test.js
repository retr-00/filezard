import { test } from 'node:test'
import assert from 'node:assert/strict'
import { XMLValidator } from 'fast-xml-parser'
import { noiseTexture, noisePixels, valueNoise, cssNoise, turbulenceSvg, cssNoiseDeclarations, MAX_NOISE_SIZE } from './noise.js'
import { seededRandom } from './shared.js'
import { specValues } from '../util.js'

test('the same noise number gives the same pixels', () => {
  const o = specValues(noiseTexture, { width: 64, height: 32 })
  const a = noisePixels(o)
  assert.equal(a.width, 64)
  assert.equal(a.height, 32)
  assert.equal(a.data.length, 64 * 32 * 4)
  assert.deepEqual(a.data, noisePixels(o).data)
  assert.notDeepEqual(a.data, noisePixels({ ...o, seed: 2 }).data)
})

test('black-and-white grain: grey pixels, opaque, spread by the contrast', () => {
  const { data } = noisePixels(specValues(noiseTexture, { width: 100, height: 100, contrast: 100 }))
  let min = 255
  let max = 0
  for (let i = 0; i < data.length; i += 4) {
    assert.ok(data[i] === data[i + 1] && data[i + 1] === data[i + 2])
    assert.equal(data[i + 3], 255)
    min = Math.min(min, data[i]); max = Math.max(max, data[i])
  }
  assert.ok(min < 5 && max > 250, `full range at 100% contrast (${min}–${max})`)
  const flat = noisePixels(specValues(noiseTexture, { width: 10, height: 10, contrast: 0 })).data
  for (let i = 0; i < flat.length; i += 4) assert.equal(flat[i], 128, 'no contrast is mid grey')
})

test('opacity, colour and tint modes', () => {
  const half = noisePixels(specValues(noiseTexture, { width: 4, height: 4, opacity: 50 })).data
  assert.equal(half[3], 128)
  const color = noisePixels(specValues(noiseTexture, { width: 50, height: 50, colorMode: 'color' })).data
  let differs = 0
  for (let i = 0; i < color.length; i += 4) if (color[i] !== color[i + 1]) differs++
  assert.ok(differs > 2000, 'channels are independent')
  const tint = noisePixels(specValues(noiseTexture, { width: 50, height: 50, colorMode: 'tint', tint: '#7c3aed', contrast: 0 })).data
  assert.deepEqual([tint[0], tint[1], tint[2]], [124, 58, 237], 'with no contrast the tint colour itself')
})

test('smooth noise is seamless: the wrap-around step is like any other step', () => {
  const W = 128
  const H = 96
  const field = valueNoise(W, H, { scale: 32, octaves: 3, random: seededRandom(9) })
  const at = (x, y) => field[y * W + x]
  let inside = 0
  let wrap = 0
  for (let y = 0; y < H; y++) {
    inside += Math.abs(at(40, y) - at(41, y))
    wrap += Math.abs(at(W - 1, y) - at(0, y))
  }
  assert.ok(wrap < inside * 3 + 0.5, `horizontal seam (wrap ${wrap.toFixed(2)}, inside ${inside.toFixed(2)})`)
  let insideY = 0
  let wrapY = 0
  for (let x = 0; x < W; x++) {
    insideY += Math.abs(at(x, 30) - at(x, 31))
    wrapY += Math.abs(at(x, H - 1) - at(x, 0))
  }
  assert.ok(wrapY < insideY * 3 + 0.5, `vertical seam (wrap ${wrapY.toFixed(2)}, inside ${insideY.toFixed(2)})`)
  // For comparison, two unrelated rows differ far more than neighbours.
  let far = 0
  for (let x = 0; x < W; x++) far += Math.abs(at(x, 0) - at(x, 48))
  assert.ok(far > insideY * 3, 'the test can tell a seam from a smooth join')
  assert.ok(field.every(v => v >= 0 && v <= 1))
})

test('the worst settings stay quick: lattices never get finer than the pixels', () => {
  const started = Date.now()
  const { data } = noisePixels(specValues(noiseTexture, { type: 'smooth', colorMode: 'color', width: MAX_NOISE_SIZE, height: MAX_NOISE_SIZE, scale: 4, octaves: 6 }))
  const seconds = (Date.now() - started) / 1000
  assert.equal(data.length, MAX_NOISE_SIZE * MAX_NOISE_SIZE * 4)
  assert.ok(seconds < 3, `took ${seconds} s`)
  // A tiny image with a small feature size still tiles and stays in range.
  const field = valueNoise(5, 3, { scale: 2, octaves: 6, random: seededRandom(1) })
  assert.equal(field.length, 15)
  assert.ok(field.every(v => v >= 0 && v <= 1))
})

test('the canvas is capped and painted from the pixel function', () => {
  assert.deepEqual(noiseTexture.canvas.size({ width: 5000, height: 20 }), { width: MAX_NOISE_SIZE, height: 20 })
  const o = specValues(noiseTexture, { width: 8, height: 8 })
  const calls = []
  const ctx = {
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (image, x, y) => calls.push({ image, x, y }),
  }
  noiseTexture.canvas.paint(ctx, o, noiseTexture.canvas.size(o))
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].image.data, noisePixels(o).data)
})

test('CSS noise: an feTurbulence tile with seamless stitching', () => {
  const svg = turbulenceSvg(specValues(cssNoise))
  assert.equal(XMLValidator.validate(svg), true)
  assert.match(svg, /<filter id='n' x='0' y='0' width='100%' height='100%'>/)
  assert.match(svg, /<feTurbulence type='fractalNoise' baseFrequency='0\.8' numOctaves='3' seed='0' stitchTiles='stitch'\/><feColorMatrix type='saturate' values='0'\/>/)
  assert.match(svg, /opacity='0\.4'/)
  assert.ok(!turbulenceSvg(specValues(cssNoise, { mono: false })).includes('feColorMatrix'))
})

test('CSS noise layers the grain over the gradient', () => {
  const decl = Object.fromEntries(cssNoiseDeclarations(specValues(cssNoise, { blend: 'overlay' })))
  assert.equal(decl['background-color'], '#6366f1')
  assert.equal(decl['background-image'].length, 2)
  assert.match(decl['background-image'][0], /^url\("data:image\/svg\+xml,/)
  assert.equal(decl['background-image'][1], 'linear-gradient(135deg, #6366f1, #ec4899)')
  assert.equal(decl['background-size'], '200px 200px, 100% 100%')
  assert.equal(decl['background-blend-mode'], 'overlay, normal')
  const solid = Object.fromEntries(cssNoiseDeclarations(specValues(cssNoise, { fill: 'solid' })))
  assert.equal(solid['background-image'].length, 1)
  assert.equal(solid['background-blend-mode'], '')
  const out = cssNoise.render(specValues(cssNoise))
  assert.equal(out.previewStyle.backgroundColor, '#6366f1')
  assert.equal(XMLValidator.validate(out.code[1].text), true)
})
