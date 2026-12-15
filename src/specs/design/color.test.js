import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseColor, readColor, toHex, cssColor, formatColor, colorFormats, NAMED_COLORS,
  rgbToHsl, hslToRgb, rgbToHsv, hsvToRgb, rgbToHwb, hwbToRgb, rgbToCmyk, cmykToRgb,
  rgbToLab, labToRgb, rgbToLch, rgbToOklab, rgbToOklch, oklchToRgb, rgbToXyz,
  srgbToLinear, linearToSrgb, inGamut, toGamut, relativeLuminance, contrastRatio, formatRatio,
  nearestNamedColor, mix, compositeOver, readableOn, scaleChannels, shiftLightness, deltaE,
} from './color.js'

const close = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} expected ${expected} ± ${tolerance}, got ${actual}`)

const RED = { r: 1, g: 0, b: 0, alpha: 1 }
const WHITE = { r: 1, g: 1, b: 1, alpha: 1 }
const BLACK = { r: 0, g: 0, b: 0, alpha: 1 }
const hex = text => toHex(parseColor(text))

test('there are 148 CSS colour names', () => {
  assert.equal(NAMED_COLORS.size, 148)
  assert.equal(NAMED_COLORS.get('rebeccapurple'), '#663399')
})

test('parses hex in every length, with or without #', () => {
  assert.deepEqual(parseColor('#ff0000'), RED)
  assert.deepEqual(parseColor('F00'), RED)
  assert.equal(hex('#0f08'), '#00ff0088')
  assert.equal(parseColor('#3b82f680').alpha, 128 / 255)
  assert.equal(hex('  #ABCDEF  '), '#abcdef')
  assert.equal(parseColor('#12'), null)
  assert.equal(parseColor('#12345'), null)
  assert.equal(parseColor('#ggg'), null)
})

test('parses names, transparent and rgb()/hsl() in old and new syntax', () => {
  assert.equal(hex('RebeccaPurple'), '#663399')
  assert.deepEqual(parseColor('transparent'), { r: 0, g: 0, b: 0, alpha: 0 })
  assert.equal(hex('rgb(59, 130, 246)'), '#3b82f6')
  assert.equal(hex('rgb(59 130 246)'), '#3b82f6')
  assert.equal(hex('rgba(59, 130, 246, 0.5)'), '#3b82f680')
  assert.equal(hex('rgb(59 130 246 / 50%)'), '#3b82f680')
  assert.equal(hex('rgb(100% 0% 0%)'), '#ff0000')
  assert.equal(hex('rgb(300 -20 0)'), '#ff0000', 'out-of-range rgb() values are clamped')
  assert.equal(hex('hsl(120, 100%, 50%)'), '#00ff00')
  assert.equal(hex('hsl(120deg 100% 25%)'), '#008000')
  assert.equal(hex('hsl(0.5turn 100% 50%)'), '#00ffff')
  assert.equal(hex('hsla(240, 100%, 50%, .25)'), '#0000ff40')
  assert.equal(hex('hwb(0 0% 0%)'), '#ff0000')
  assert.equal(hex('hwb(90 60% 60%)'), '#808080', 'whiteness + blackness over 100% is grey')
  assert.equal(parseColor('rgb(1, 2)'), null)
  assert.equal(parseColor('rgb(1 2 3 4)'), null)
  assert.equal(parseColor('rgb(1, 2 3)'), null)
  assert.equal(parseColor('hwb(0, 0%, 0%)'), null, 'hwb() has no comma syntax')
  assert.equal(parseColor('notacolor'), null)
  assert.equal(parseColor(''), null)
  assert.equal(parseColor(undefined), null)
  assert.equal(parseColor('rgb(a b c)'), null)
})

test('CSS lab() and lch() use D50: sRGB red is lab(54.29 80.8 69.89)', () => {
  const lab = rgbToLab(RED)
  close(lab.l, 54.29, 0.01, 'L')
  close(lab.a, 80.80, 0.02, 'a')
  close(lab.b, 69.89, 0.02, 'b')
  const lch = rgbToLch(RED)
  close(lch.c, 106.837, 0.002, 'C')
  close(lch.h, 40.858, 0.002, 'H')
  const green = rgbToLab(parseColor('#00ff00'))
  close(green.l, 87.82, 0.01); close(green.a, -79.27, 0.02); close(green.b, 80.99, 0.02)
  const blue = rgbToLab(parseColor('#0000ff'))
  close(blue.l, 29.57, 0.01); close(blue.a, 68.29, 0.02); close(blue.b, -112.03, 0.02)
  const white = rgbToLab(WHITE)
  close(white.l, 100, 1e-6); close(white.a, 0, 1e-4); close(white.b, 0, 1e-4)
  // Mid grey (128): Y = 0.2158605, L* = 53.585 in any white point.
  close(rgbToLab(parseColor('#808080')).l, 53.585, 0.002)
  assert.equal(formatColor(RED, 'lab'), 'lab(54.29% 80.8 69.89)')
  assert.equal(formatColor(RED, 'lch'), 'lch(54.29% 106.84 40.86)')
})

test('OKLab and OKLCH (D65) match the published values', () => {
  const red = rgbToOklab(RED)
  close(red.l, 0.62796, 0.0001); close(red.a, 0.22486, 0.0001); close(red.b, 0.12585, 0.0001)
  const lch = rgbToOklch(RED)
  close(lch.c, 0.25768, 0.0001); close(lch.h, 29.23, 0.01)
  const green = rgbToOklch(parseColor('#00ff00'))
  close(green.l, 0.86644, 0.0002); close(green.c, 0.29483, 0.0002); close(green.h, 142.5, 0.02)
  const blue = rgbToOklch(parseColor('#0000ff'))
  close(blue.l, 0.45201, 0.0002); close(blue.c, 0.31321, 0.0002); close(blue.h, 264.05, 0.02)
  close(rgbToOklab(WHITE).l, 1, 1e-6)
  close(rgbToOklab(parseColor('#808080')).l, Math.cbrt(srgbToLinear(128 / 255)), 1e-6)
  assert.equal(formatColor(RED, 'oklch'), 'oklch(62.8% 0.2577 29.23)')
})

test('every notation round-trips back to the same hex', () => {
  for (const text of ['#3b82f6', '#000000', '#ffffff', '#ff0000', '#808080', '#663399', '#10b981', '#fef08a', '#7f1d1d']) {
    const color = parseColor(text)
    for (const key of ['hex', 'rgb', 'hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch']) {
      assert.equal(hex(formatColor(color, key)), text, `${text} via ${key}: ${formatColor(color, key)}`)
    }
  }
})

test('HSL, HSV, HWB and CMYK formulas', () => {
  const blue = parseColor('#3b82f6')
  assert.equal(formatColor(blue, 'hsl'), 'hsl(217.2, 91.2%, 59.8%)')
  assert.equal(formatColor(blue, 'hsv'), 'hsv(217.2, 76%, 96.5%)')
  assert.equal(formatColor(blue, 'hwb'), 'hwb(217.2 23.1% 3.5%)')
  assert.equal(formatColor(blue, 'cmyk'), 'cmyk(76%, 47.2%, 0%, 3.5%)')
  assert.equal(formatColor(BLACK, 'cmyk'), 'cmyk(0%, 0%, 0%, 100%)')
  assert.deepEqual(rgbToHsl(parseColor('#808080')), { h: 0, s: 0, l: 128 / 255 })
  assert.equal(rgbToHsl(parseColor('#ffff00')).h, 60)
  assert.equal(rgbToHsl(parseColor('#ff00ff')).h, 300)
  for (const [h, s, l] of [[0, 1, 0.5], [200, 0.4, 0.3], [330, 0.9, 0.8]]) {
    const back = rgbToHsl(hslToRgb(h, s, l))
    close(back.h, h, 1e-9); close(back.s, s, 1e-9); close(back.l, l, 1e-9)
    const hsv = rgbToHsv(hslToRgb(h, s, l))
    const again = rgbToHsl(hsvToRgb(hsv.h, hsv.s, hsv.v))
    close(again.l, l, 1e-9)
  }
  const hwb = rgbToHwb(blue)
  assert.equal(toHex(hwbToRgb(hwb.h, hwb.w, hwb.b)), '#3b82f6')
  const cmyk = rgbToCmyk(blue)
  assert.equal(toHex(cmykToRgb(cmyk.c, cmyk.m, cmyk.y, cmyk.k)), '#3b82f6')
})

test('alpha is kept and shown in each notation', () => {
  const c = parseColor('rgb(59 130 246 / 0.5)')
  assert.equal(formatColor(c, 'rgb'), 'rgba(59, 130, 246, 0.5)')
  assert.equal(formatColor(c, 'hsl'), 'hsla(217.2, 91.2%, 59.8%, 0.5)')
  assert.match(formatColor(c, 'oklch'), / \/ 0\.5\)$/)
  assert.equal(cssColor(c), 'rgba(59, 130, 246, 0.5)')
  assert.equal(cssColor(c, 1), '#3b82f6')
  assert.equal(cssColor(parseColor('#000'), 0.25), 'rgba(0, 0, 0, 0.25)')
  assert.equal(toHex(c, { alpha: false }), '#3b82f6')
})

test('wide-gamut colours are mapped into sRGB by lowering chroma', () => {
  const vivid = parseColor('oklch(70% 0.4 30)')
  assert.equal(inGamut(vivid), false)
  const mapped = toGamut(vivid)
  assert.equal(inGamut(mapped), true)
  close(rgbToOklch(mapped).l, 0.7, 0.01, 'lightness is kept')
  close(rgbToOklch(mapped).h, 30, 1.5, 'hue is kept')
  assert.ok(rgbToOklch(mapped).c < 0.4)
  // The wide-gamut notations still show the colour that was typed.
  assert.equal(formatColor(vivid, 'oklch'), 'oklch(70% 0.4 30)')
  assert.equal(toHex(parseColor('oklch(120% 0.2 30)')), '#ffffff', 'lightness above 100% is white')
  const p3red = parseColor('color(display-p3 1 0 0)')
  assert.equal(inGamut(p3red), false)
  assert.equal(hex('color(display-p3 1 1 1)'), '#ffffff')
  assert.equal(hex('color(srgb 1 0.5 0)'), '#ff8000')
  assert.equal(hex('color(srgb-linear 1 0.21586 0)'), '#ff8000')
  const xyz = rgbToXyz(WHITE)
  assert.equal(hex(`color(xyz-d65 ${xyz.join(' ')})`), '#ffffff')
  assert.equal(parseColor('color(unknown 1 0 0)'), null)
})

test('lab() and oklab() accept percentages for every channel', () => {
  assert.equal(hex('lab(54.29% 80.8 69.89)'), '#ff0000')
  assert.equal(hex('oklab(62.796% 0.22486 0.12585)'), '#ff0000')
  assert.equal(hex('oklch(0.62796 0.25768 29.2339)'), '#ff0000')
  assert.equal(hex('lch(54.29 106.84 40.85)'), '#ff0000')
  assert.equal(hex('oklch(62.796% 64.42% 29.2339)'), '#ff0000', '100% chroma is 0.4')
  assert.equal(toHex(labToRgb(100, 0, 0)), '#ffffff')
})

test('WCAG contrast ratios', () => {
  close(relativeLuminance(WHITE), 1, 1e-12)
  close(relativeLuminance(RED), 0.2126, 1e-9)
  close(contrastRatio(BLACK, WHITE), 21, 1e-9)
  close(contrastRatio(parseColor('#767676'), WHITE), 4.542, 0.001)
  close(contrastRatio(parseColor('#777777'), WHITE), 4.478, 0.001)
  close(contrastRatio(parseColor('#0000ff'), WHITE), 8.592, 0.001)
  close(contrastRatio(RED, WHITE), 3.998, 0.001)
  assert.equal(contrastRatio(WHITE, BLACK), contrastRatio(BLACK, WHITE), 'order does not matter')
  assert.equal(formatRatio(21), '21:1')
  assert.equal(formatRatio(4.4999), '4.49:1', 'rounded down, never up to a passing value')
  assert.equal(formatRatio(contrastRatio(parseColor('#767676'), WHITE)), '4.54:1')
  assert.deepEqual(readableOn(parseColor('#fef08a')), BLACK)
  assert.deepEqual(readableOn(parseColor('#1e3a8a')), WHITE)
})

test('compositing, mixing and lightness helpers', () => {
  assert.equal(toHex(compositeOver(parseColor('rgba(0, 0, 0, 0.5)'), WHITE)), '#808080')
  assert.equal(toHex(compositeOver(parseColor('#ff0000'), WHITE)), '#ff0000')
  assert.equal(toHex(compositeOver(parseColor('rgba(0,0,0,0.5)'), parseColor('rgba(255,255,255,0)'))), '#808080', 'transparent backgrounds count as white')
  assert.equal(toHex(mix(BLACK, WHITE, 0.5)), '#808080')
  assert.equal(toHex(mix(RED, WHITE, 0)), '#ff0000')
  const mid = mix(parseColor('#0000ff'), parseColor('#ffff00'), 0.5, 'oklab')
  close(rgbToOklab(mid).l, (rgbToOklab(parseColor('#0000ff')).l + rgbToOklab(parseColor('#ffff00')).l) / 2, 1e-6)
  assert.equal(toHex(scaleChannels(parseColor('#e0e5ec'), -0.15)), '#bec3c9')
  assert.equal(toHex(scaleChannels(parseColor('#e0e5ec'), 0.15)), '#ffffff')
  close(rgbToOklch(shiftLightness(parseColor('#3b82f6'), -0.1)).l, rgbToOklch(parseColor('#3b82f6')).l - 0.1, 0.002)
  close(deltaE(RED, RED), 0, 1e-12)
})

test('nearest colour name', () => {
  assert.deepEqual(nearestNamedColor(parseColor('#ff0000')), { name: 'red', hex: '#ff0000', distance: 0, exact: true })
  assert.equal(nearestNamedColor(parseColor('#808080')).name, 'gray')
  const near = nearestNamedColor(parseColor('#ff6348'))
  assert.equal(near.name, 'tomato')
  assert.equal(near.exact, false)
})

test('readColor explains what is wrong', () => {
  assert.deepEqual(readColor('#fff'), WHITE)
  assert.throws(() => readColor('#12', 'Background'), /Background: “#12” is not a colour/)
  assert.throws(() => readColor('', 'Text colour'), /Text colour: enter a colour/)
})

test('colorFormats lists every notation', () => {
  const list = colorFormats(parseColor('#663399'))
  assert.deepEqual(list.map(f => f.key), ['hex', 'rgb', 'hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'hsv', 'cmyk'])
  assert.equal(list[0].value, '#663399')
  assert.equal(list[1].value, 'rgb(102, 51, 153)')
  assert.equal(list[2].value, 'hsl(270, 50%, 40%)')
})

test('transfer functions are inverse', () => {
  for (const v of [-0.5, 0, 0.002, 0.04, 0.5, 1, 1.3]) close(linearToSrgb(srgbToLinear(v)), v, 1e-12)
})

test('oklch round trip', () => {
  const c = oklchToRgb(0.7, 0.1, 200)
  const back = rgbToOklch(c)
  // The published OKLab matrices are rounded to 10 digits, so round trips agree to about 1e-8.
  close(back.l, 0.7, 1e-6); close(back.c, 0.1, 1e-6); close(back.h, 200, 1e-4)
})
