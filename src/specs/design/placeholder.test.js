import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeholderImage, placeholderSvg, fitFontSize } from './placeholder.js'
import { specValues } from '../util.js'

test('default placeholder shows its size', () => {
  const out = placeholderImage.render(specValues(placeholderImage))
  assert.match(out.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1200" height="630" viewBox="0 0 1200 630">/)
  assert.match(out.svg, />1200 × 630<\/text><\/svg>$/)
  assert.match(out.svg, /<rect width="1200" height="630" fill="#cbd5e1"\/>/)
  assert.equal(out.code.length, 3)
  assert.match(out.code[1].text, /^data:image\/svg\+xml,%3Csvg /)
  assert.match(out.code[2].text, /^<img src="data:image\/svg\+xml,[^"]+" width="1200" height="630" alt="Placeholder image">$/)
})

test('labels are escaped and sizes clamped by the shell', () => {
  const svg = placeholderSvg(specValues(placeholderImage, { text: '<b>Hero & "logo"</b>', width: 5000 }))
  assert.match(svg, /&lt;b&gt;Hero &amp; &quot;logo&quot;&lt;\/b&gt;/)
  assert.match(svg, /width="4000"/)
  assert.ok(!svg.includes('<b>'))
})

test('the label size fits the box', () => {
  assert.equal(fitFontSize('300 × 250', 300, 250), Math.floor((300 * 0.82) / (9 * 0.58)))
  assert.equal(fitFontSize('A', 1000, 100), 30, 'limited by height')
  const fixed = placeholderSvg(specValues(placeholderImage, { fontSize: 48 }))
  assert.match(fixed, /font-size="48"/)
})

test('optional wireframe cross and fonts', () => {
  const svg = placeholderSvg(specValues(placeholderImage, { cross: true, width: 200, height: 100, font: 'mono' }))
  assert.match(svg, /<path d="M0 0L200 100M200 0L0 100"/)
  assert.match(svg, /font-family="ui-monospace/)
})

test('data URI survives HTML attribute decoding', () => {
  const out = placeholderImage.render(specValues(placeholderImage))
  assert.ok(!out.code[2].text.slice(10).includes('&'), 'no raw ampersands inside the src attribute')
})
