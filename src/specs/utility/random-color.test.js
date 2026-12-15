import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  seededRandom, randomColor, palette, formatColor, textColorOn, swatchesSvg, STYLE_RANGES, COLOR_STYLES, randomColorGenerator,
} from './random-color.js'
import { hexToRgb, rgbToHsl } from './color-utils.js'
import { specValues } from '../util.js'

test('the seeded generator is repeatable and spread over [0, 1)', () => {
  const a = seededRandom(42)
  const b = seededRandom(42)
  const first = Array.from({ length: 5 }, a)
  assert.deepEqual(first, Array.from({ length: 5 }, b))
  assert.notDeepEqual(first, Array.from({ length: 5 }, seededRandom(43)))
  const r = seededRandom(7)
  const buckets = new Array(10).fill(0)
  for (let i = 0; i < 20000; i++) {
    const x = r()
    assert.ok(x >= 0 && x < 1)
    buckets[Math.floor(x * 10)]++
  }
  for (const n of buckets) assert.ok(Math.abs(n - 2000) < 300, `bucket ${n}`)
})

test('palettes keep their first colours when more are added', () => {
  const five = palette(123, 5, 'any')
  assert.equal(five.length, 5)
  for (const hex of five) assert.match(hex, /^#[0-9a-f]{6}$/)
  assert.deepEqual(palette(123, 3, 'any'), five.slice(0, 3))
  assert.notDeepEqual(palette(124, 5, 'any'), five)
})

test('every style stays inside its colour range', () => {
  for (const { value: style } of COLOR_STYLES) {
    const rand = seededRandom(99)
    for (let i = 0; i < 200; i++) {
      const hex = randomColor(style, rand)
      assert.match(hex, /^#[0-9a-f]{6}$/)
      const range = STYLE_RANGES[style]
      if (!range) continue
      const [r, g, b] = hexToRgb(hex)
      const [h, s, l] = rgbToHsl([r, g, b])
      if (style === 'gray') { assert.ok(r === g && g === b, hex); continue }
      // Rounding to whole RGB values moves HSL slightly, hence the tolerance.
      assert.ok(l >= range.l[0] - 1.5 && l <= range.l[1] + 1.5, `${style} ${hex} lightness ${l}`)
      if (s > 0 && l > 3 && l < 97) assert.ok(s >= range.s[0] - 4 && s <= range.s[1] + 1, `${style} ${hex} saturation ${s}`)
      if (style === 'warm') assert.ok(h >= 338 || h <= 62, `${style} ${hex} hue ${h}`)
      if (style === 'cool') assert.ok(h >= 138 && h <= 292, `${style} ${hex} hue ${h}`)
    }
  }
})

test('colour codes in HEX, RGB and HSL', () => {
  assert.equal(formatColor('#ff8000', 'hex'), '#ff8000')
  assert.equal(formatColor('#ff8000', 'rgb'), 'rgb(255, 128, 0)')
  assert.equal(formatColor('#ff8000', 'hsl'), 'hsl(30, 100%, 50%)')
  assert.equal(formatColor('#808080', 'hsl'), 'hsl(0, 0%, 50%)')
  assert.equal(textColorOn('#ffffff'), '#000000')
  assert.equal(textColorOn('#000000'), '#ffffff')
  assert.equal(textColorOn('#1e3a8a'), '#ffffff')
  assert.equal(textColorOn('#fde68a'), '#000000')
})

test('swatches are laid out six to a row', () => {
  const two = swatchesSvg(['#ff0000', '#00ff00'], 'hex')
  assert.match(two, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="320" height="190"/)
  assert.ok(two.includes('fill="#ff0000"') && two.includes('>#00ff00</text>'))
  assert.match(swatchesSvg(new Array(7).fill('#123456'), 'rgb'), /width="960" height="380"/)
})

test('render is a pure function of the options; shuffle changes the seed', () => {
  const values = specValues(randomColorGenerator, { seed: 2024, count: 4, format: 'rgb' })
  const a = randomColorGenerator.render(values)
  const b = randomColorGenerator.render(values)
  assert.deepEqual(a, b)
  const codes = a.code[0].text.split('\n')
  assert.equal(codes.length, 4)
  for (const c of codes) assert.match(c, /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/)
  assert.match(a.code[1].text, /^:root \{\n {2}--color-1: rgb\(/)
  assert.equal(a.code[1].filename, 'colors.css')
  assert.equal(a.code[1].type, 'text/css', 'the CSS file downloads as CSS')
  assert.deepEqual([a.code[0].filename, a.code[0].type], ['colors.txt', undefined], 'the plain list stays text/plain')
  const first = randomColorGenerator.render(specValues(randomColorGenerator))
  assert.equal(first.code[0].text.split('\n').length, 5)
  const shuffled = randomColorGenerator.randomize(values)
  assert.ok(Number.isInteger(shuffled.seed) && shuffled.seed >= 0 && shuffled.seed < 2 ** 32)
  assert.equal(shuffled.count, 4)
})
