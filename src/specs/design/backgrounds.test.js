import { test } from 'node:test'
import assert from 'node:assert/strict'
import { XMLValidator } from 'fast-xml-parser'
import { svgBackground, backgroundSvg, BACKGROUND_STYLES } from './backgrounds.js'
import { specValues } from '../util.js'

const svgFor = overrides => backgroundSvg(specValues(svgBackground, overrides))
const numbers = text => (text.match(/-?\d+(?:\.\d+)?/g) || []).map(Number)

test('every style gives well-formed SVG of the chosen size', () => {
  for (const { value } of BACKGROUND_STYLES) {
    const svg = svgFor({ style: value, width: 800, height: 400 })
    assert.equal(XMLValidator.validate(svg), true, value)
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="800" height="400" viewBox="0 0 800 400">/, value)
  }
})

test('the same layout number gives the same picture', () => {
  assert.equal(svgFor({ seed: 5 }), svgFor({ seed: 5 }))
  assert.notEqual(svgFor({ seed: 5 }), svgFor({ seed: 6 }))
})

test('layered styles draw one shape per layer, back to front, inside the image', () => {
  for (const style of ['waves', 'peaks', 'steps']) {
    const svg = svgFor({ style, layers: 4, width: 1000, height: 500 })
    const paths = [...svg.matchAll(/<path d="([^"]+)" fill="(#[0-9a-f]{6})"/g)]
    assert.equal(paths.length, 4, style)
    assert.equal(paths[0][2], '#fdba74', `${style}: back layer uses the back colour`)
    assert.equal(paths[3][2], '#9a3412', `${style}: front layer uses the front colour`)
    for (const [, d] of paths) {
      assert.ok(d.startsWith('M0 500'), `${style} starts at the bottom left`)
      assert.ok(d.endsWith('Z'))
      // Curve control points may overshoot slightly; points stay near the image.
      assert.ok(numbers(d).every(v => v >= -60 && v <= 1060), `${style} stays inside: ${d.slice(0, 80)}`)
    }
  }
})

test('circles, blobs and low-poly counts', () => {
  assert.equal((svgFor({ style: 'circles', circles: 30 }).match(/<circle /g) || []).length, 30)
  assert.equal((svgFor({ style: 'blobs', blobs: 3 }).match(/<path /g) || []).length, 3)
  const poly = svgFor({ style: 'lowpoly', cells: 8, width: 800, height: 400 })
  // 8 columns and 4 rows of cells, two triangles each, and no background rectangle.
  assert.equal((poly.match(/<path /g) || []).length, 64)
  assert.ok(!poly.includes('<rect'))
})

test('render offers the SVG and CSS with a data URI', () => {
  const out = svgBackground.render(specValues(svgBackground))
  assert.equal(out.code[0].text, out.svg)
  assert.match(out.code[1].text, /background-image: url\("data:image\/svg\+xml,%3Csvg /)
  assert.match(out.code[1].text, /background-size: cover;/)
  const next = svgBackground.randomize(specValues(svgBackground))
  assert.notEqual(next.seed, 12)
})
