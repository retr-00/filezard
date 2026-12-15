import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeHex, hexToRgb, rgbToHex, hslToRgb, rgbToHsl, luminance, contrastRatio, codeColors, escapeXml } from './color-utils.js'

test('hex parsing and formatting', () => {
  assert.equal(normalizeHex('#ABC'), '#aabbcc')
  assert.equal(normalizeHex('112233'), '#112233')
  assert.equal(normalizeHex(' #FfFfFf '), '#ffffff')
  assert.equal(normalizeHex('red'), null)
  assert.equal(normalizeHex('#12345'), null)
  assert.equal(normalizeHex(undefined), null)
  assert.deepEqual(hexToRgb('#ff8000'), [255, 128, 0])
  assert.equal(rgbToHex([255, 128, 0]), '#ff8000')
  assert.equal(rgbToHex([300, -4, 127.5]), '#ff0080', 'clamped and rounded')
})

test('HSL conversions match known colours', () => {
  const round = rgb => rgb.map(Math.round)
  assert.deepEqual(round(hslToRgb(0, 100, 50)), [255, 0, 0])
  assert.deepEqual(round(hslToRgb(120, 100, 50)), [0, 255, 0])
  assert.deepEqual(round(hslToRgb(240, 100, 50)), [0, 0, 255])
  assert.deepEqual(round(hslToRgb(60, 100, 25)), [128, 128, 0])
  assert.deepEqual(round(hslToRgb(0, 0, 50)), [128, 128, 128])
  assert.deepEqual(round(hslToRgb(-120, 100, 50)), [0, 0, 255], 'hue wraps around')
  assert.deepEqual(rgbToHsl([255, 0, 0]).map(Math.round), [0, 100, 50])
  assert.deepEqual(rgbToHsl([0, 128, 128]).map(Math.round), [180, 100, 25])
  assert.deepEqual(rgbToHsl([128, 128, 128]).map(Math.round), [0, 0, 50])
  // Round trip through every 15° of hue.
  for (let h = 0; h < 360; h += 15) {
    const [hh, s, l] = rgbToHsl(hslToRgb(h, 70, 40))
    assert.ok(Math.abs(hh - h) < 0.01 && Math.abs(s - 70) < 0.01 && Math.abs(l - 40) < 0.01, `hue ${h}`)
  }
})

test('WCAG luminance and contrast', () => {
  assert.equal(luminance('#000000'), 0)
  assert.equal(luminance('#ffffff'), 1)
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21)
  assert.equal(contrastRatio('#777777', '#777777'), 1)
  // #767676 on white is the classic 4.54:1 grey.
  assert.equal(contrastRatio('#767676', '#ffffff').toFixed(2), '4.54')
})

test('code colours must be valid and dark on light', () => {
  assert.deepEqual(codeColors('#000', '#fff'), { dark: '#000000', light: '#ffffff' })
  assert.throws(() => codeColors('#ffffff', '#000000'), /darker than the background/)
  assert.throws(() => codeColors('#ffff00', '#ffffff'), /too close/)
  assert.throws(() => codeColors('blue', '#ffffff'), /code colour must be a hex colour/)
  assert.throws(() => codeColors('#000000', 'white'), /background colour/)
  assert.throws(() => codeColors('#ffffff', '#000000', { what: 'bar' }), /light bars/)
  assert.doesNotThrow(() => codeColors('#1e40af', '#dbeafe'))
})

test('XML escaping', () => {
  assert.equal(escapeXml(`<a href="x">Tom & Jerry's</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;')
})
