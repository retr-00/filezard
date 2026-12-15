import { test } from 'node:test'
import assert from 'node:assert/strict'
import { XMLValidator } from 'fast-xml-parser'
import { paletteGenerator, generatePalette, paletteCode, paletteSvg, HARMONIES } from './palette.js'
import { parseColor, toHex, rgbToOklch, inGamut } from './color.js'
import { specValues } from '../util.js'

const hexes = palette => palette.colors.map(c => toHex(c.color))

test('HSL wheel harmonies of pure red', () => {
  const red = parseColor('#ff0000')
  assert.deepEqual(hexes(generatePalette(red, 'complementary', 'hsl')), ['#ff0000', '#00ffff'])
  assert.deepEqual(hexes(generatePalette(red, 'triadic', 'hsl')), ['#ff0000', '#00ff00', '#0000ff'])
  assert.deepEqual(hexes(generatePalette(red, 'square', 'hsl')), ['#ff0000', '#80ff00', '#00ffff', '#8000ff'])
  assert.deepEqual(hexes(generatePalette(red, 'split', 'hsl')), ['#ff0000', '#00ff80', '#0080ff'])
  assert.equal(generatePalette(red, 'analogous', 'hsl').baseIndex, 2)
})

test('OKLCH harmonies keep lightness and turn the hue', () => {
  const base = parseColor('#3b82f6')
  const { l, h } = rgbToOklch(base)
  const palette = generatePalette(base, 'triadic', 'oklch')
  palette.colors.forEach(({ color }, i) => {
    assert.ok(inGamut(color))
    const c = rgbToOklch(color)
    assert.ok(Math.abs(c.l - l) < 0.01, 'same lightness')
    const expected = (h + [0, 120, 240][i]) % 360
    const diff = Math.abs(((c.h - expected + 540) % 360) - 180)
    assert.ok(diff < 2, `hue ${c.h} vs ${expected}`)
  })
})

test('shade scale: 11 steps from light to dark with the base at its closest step', () => {
  const base = parseColor('#3b82f6')
  const palette = generatePalette(base, 'shades')
  assert.deepEqual(palette.colors.map(c => c.name), ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'])
  assert.equal(palette.baseIndex, 5)
  assert.equal(toHex(palette.colors[5].color), '#3b82f6')
  const lightness = palette.colors.map(c => rgbToOklch(c.color).l)
  for (let i = 1; i < lightness.length; i++) assert.ok(lightness[i] < lightness[i - 1], 'each step is darker')
  assert.ok(palette.colors.every(c => inGamut(c.color)))
  const pale = generatePalette(parseColor('#fefce8'), 'shades')
  assert.equal(pale.baseIndex, 0)
})

test('monochromatic palettes keep the hue', () => {
  const palette = generatePalette(parseColor('#10b981'), 'monochromatic')
  assert.equal(palette.colors.length, 5)
  const hues = palette.colors.map(c => rgbToOklch(c.color).h)
  assert.ok(hues.every(h => Math.abs(h - hues[0]) < 6), hues.join(', '))
})

test('code snippets use the chosen name', () => {
  const palette = generatePalette(parseColor('#ff0000'), 'complementary', 'hsl')
  const [css, tailwind, scss, json, list] = paletteCode(palette, 'My Brand!')
  assert.equal(css.text, ':root {\n  --my-brand-1: #ff0000;\n  --my-brand-2: #00ffff;\n}')
  assert.equal(tailwind.text, '@theme {\n  --color-my-brand-1: #ff0000;\n  --color-my-brand-2: #00ffff;\n}')
  assert.equal(scss.text, '$my-brand-1: #ff0000;\n$my-brand-2: #00ffff;')
  assert.deepEqual(JSON.parse(json.text), { 1: '#ff0000', 2: '#00ffff' })
  assert.equal(list.text, '#ff0000\n#00ffff')
  assert.match(paletteCode(palette, '')[0].text, /--color-1/)
})

test('swatch image', () => {
  const svg = paletteSvg(generatePalette(parseColor('#3b82f6'), 'shades'))
  assert.equal(XMLValidator.validate(svg), true)
  assert.equal((svg.match(/<rect /g) || []).length, 11)
  assert.match(svg, />500 \(base\)<\/text>/)
  assert.match(svg, />#3b82f6<\/text>/)
  for (const { value } of HARMONIES) {
    const out = paletteGenerator.render(specValues(paletteGenerator, { harmony: value }))
    assert.equal(XMLValidator.validate(out.svg), true, value)
  }
  const next = paletteGenerator.randomize(specValues(paletteGenerator))
  assert.match(next.base, /^#[0-9a-f]{6}$/)
})
