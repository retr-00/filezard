import { test } from 'node:test'
import assert from 'node:assert/strict'
import { XMLValidator } from 'fast-xml-parser'
import { svgPattern, patternTile, tileSvg, SVG_PATTERNS } from './patterns.js'
import { cssPattern, cssPatternDeclarations, CSS_PATTERNS } from './css-patterns.js'
import { specValues } from '../util.js'

test('every SVG pattern gives a well-formed tile and image', () => {
  for (const { value } of SVG_PATTERNS) {
    const out = svgPattern.render(specValues(svgPattern, { pattern: value }))
    assert.equal(XMLValidator.validate(out.svg), true, value)
    assert.equal(XMLValidator.validate(out.code[1].text), true, `${value} tile`)
    assert.match(out.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="800" height="500"/)
    assert.match(out.code[0].text, /background-image: url\("data:image\/svg\+xml,/)
  }
})

test('tile sizes', () => {
  assert.deepEqual([patternTile('dots', 40, 4, '#000').width, patternTile('dots', 40, 4, '#000').height], [40, 40])
  assert.equal(patternTile('zigzag', 40, 4, '#000').height, 20)
  assert.ok(Math.abs(patternTile('triangles', 40, 4, '#000').height - 40 * Math.sqrt(3)) < 1e-9, 'two rows of equilateral triangles')
  assert.ok(Math.abs(patternTile('hexagons', 30, 2, '#000').height - 30 * Math.sqrt(3)) < 1e-9, 'two rows of hexagons 30 wide')
})

test('diagonal lines include the corner pieces that make tiles join', () => {
  assert.equal(patternTile('diagonal', 20, 2, '#000').body,
    '<path d="M-2 2L2 -2M0 20L20 0M18 22L22 18" fill="none" stroke="#000" stroke-width="2" stroke-linecap="square"/>')
  assert.equal(patternTile('diagonal-back', 20, 2, '#000').body,
    '<path d="M18 -2L22 2M0 0L20 20M-2 18L2 22" fill="none" stroke="#000" stroke-width="2" stroke-linecap="square"/>')
})

test('zigzag rows meet at the tile edges', () => {
  const { body, width } = patternTile('zigzag', 40, 4, '#000')
  const row = body.match(/M-20 5L0 15L20 5L40 15L60 5/)
  assert.ok(row, body)
  // y at x = 0 and x = width is the same, so the next tile continues the line.
  assert.equal(width, 40)
})

test('dot radius cannot exceed the tile', () => {
  assert.match(patternTile('dots', 10, 40, '#000').body, /r="5"/)
})

test('tile file has its background; CSS tile leaves it to background-color', () => {
  const out = svgPattern.render(specValues(svgPattern))
  assert.match(out.code[1].text, /<rect width="32" height="32" fill="#eef2ff"\/>/)
  assert.match(out.code[0].text, /^\.pattern \{\n  background-color: #eef2ff;\n  background-image: url\("data:image\/svg\+xml,%3Csvg[^"]+"\);\n  background-size: 32px 32px;\n\}$/)
  const clear = svgPattern.render(specValues(svgPattern, { transparent: true }))
  assert.ok(!clear.code[0].text.includes('background-color'))
  assert.ok(!clear.svg.includes('fill="#eef2ff"'))
  assert.equal(tileSvg({ tile: { width: 10, height: 10, body: '' }, bg: null }), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"></svg>')
})

test('CSS patterns', () => {
  const decl = overrides => Object.fromEntries(cssPatternDeclarations(specValues(cssPattern, overrides)))
  assert.deepEqual(decl({ pattern: 'dots' }), {
    'background-color': '#fff7ed',
    'background-image': ['radial-gradient(circle, #f97316 5px, transparent 6px)'],
    'background-size': '32px 32px',
    'background-position': '',
  })
  assert.equal(decl({})['background-position'], '0 0, 16px 16px', 'polka rows are offset by half a tile')
  assert.deepEqual(decl({ pattern: 'stripes', angle: 90, thickness: 8 })['background-image'], ['repeating-linear-gradient(90deg, #f97316 0 8px, transparent 8px 32px)'])
  assert.deepEqual(decl({ pattern: 'checks' })['background-image'], ['repeating-conic-gradient(#f97316 0 25%, transparent 0 50%)'])
  assert.deepEqual(decl({ pattern: 'diamonds' })['background-image'], ['repeating-conic-gradient(from 45deg, #f97316 0 25%, transparent 0 50%)'])
  assert.deepEqual(decl({ pattern: 'grid', thickness: 2 })['background-image'], ['linear-gradient(#f97316 2px, transparent 2px)', 'linear-gradient(90deg, #f97316 2px, transparent 2px)'])
  const zig = decl({ pattern: 'zigzag', size: 40 })
  assert.equal(zig['background-image'].length, 4)
  assert.equal(zig['background-position'], '-20px 0, -20px 0, 0 0, 0 0')
  for (const { value } of CSS_PATTERNS) assert.doesNotThrow(() => cssPattern.render(specValues(cssPattern, { pattern: value })), value)
})

test('CSS pattern preview uses the same declarations as the code', () => {
  const out = cssPattern.render(specValues(cssPattern))
  assert.equal(out.previewStyle.backgroundColor, '#fff7ed')
  assert.equal(out.previewStyle.backgroundImage, 'radial-gradient(circle, #f97316 5px, transparent 6px), radial-gradient(circle, #f97316 5px, transparent 6px)')
  assert.equal(out.previewStyle.backgroundPosition, '0 0, 16px 16px')
  assert.match(out.code[0].text, /background-image:\n    radial-gradient\(circle, #f97316 5px, transparent 6px\),\n    radial-gradient/)
})
