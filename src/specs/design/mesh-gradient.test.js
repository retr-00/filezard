import { test } from 'node:test'
import assert from 'node:assert/strict'
import { XMLValidator } from 'fast-xml-parser'
import { meshGradient, meshPoints, meshLayers, meshSvg, farthestCornerRadii } from './mesh-gradient.js'
import { parseColor } from './color.js'
import { specValues } from '../util.js'

test('CSS farthest-corner ellipse sizes', () => {
  // A centre at (100, 50) in a 400 × 200 box: farthest sides 300 and 150, times √2.
  const { rx, ry } = farthestCornerRadii(100, 50, 400, 200)
  assert.ok(Math.abs(rx - 300 * Math.SQRT2) < 1e-9)
  assert.ok(Math.abs(ry - 150 * Math.SQRT2) < 1e-9)
  // The ellipse passes through the farthest corner (400, 200).
  assert.ok(Math.abs(((400 - 100) / rx) ** 2 + ((200 - 50) / ry) ** 2 - 1) < 1e-12)
})

test('the SVG draws the same ellipses as the CSS, top layer last', () => {
  const points = [
    { x: 25, y: 25, color: parseColor('#ff0000') },
    { x: 100, y: 100, color: parseColor('#0000ff') },
  ]
  const svg = meshSvg({ points, base: parseColor('#ffffff'), width: 400, height: 200, spread: 50 })
  assert.equal(XMLValidator.validate(svg), true)
  assert.match(svg, /<radialGradient id="m0" gradientUnits="userSpaceOnUse" cx="100" cy="50" r="424\.26" gradientTransform="matrix\(1 0 0 0\.5 0 25\)">/)
  assert.match(svg, /<stop offset="0" stop-color="#ff0000"\/><stop offset="0\.5" stop-color="#ff0000" stop-opacity="0"\/>/)
  // Corner point: centre (400, 200), farthest sides 400 and 200.
  assert.match(svg, /id="m1" gradientUnits="userSpaceOnUse" cx="400" cy="200" r="565\.69" gradientTransform="matrix\(1 0 0 0\.5 0 100\)"/)
  assert.ok(svg.indexOf('url(#m1)') < svg.indexOf('url(#m0)'), 'the first CSS layer is painted last (on top)')
  assert.deepEqual(meshLayers(points, 50), [
    'radial-gradient(at 25% 25%, #ff0000 0%, transparent 50%)',
    'radial-gradient(at 100% 100%, #0000ff 0%, transparent 50%)',
  ])
})

test('points are reproducible from the layout number and spread out', () => {
  const o = specValues(meshGradient, { count: 6 })
  const a = meshPoints(o)
  assert.deepEqual(a.map(p => [p.x, p.y]), meshPoints(o).map(p => [p.x, p.y]))
  assert.notDeepEqual(a.map(p => [p.x, p.y]), meshPoints({ ...o, seed: 8 }).map(p => [p.x, p.y]))
  assert.equal(a.length, 6)
  let closest = Infinity
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) closest = Math.min(closest, Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y))
  assert.ok(closest > 10, `points keep apart (closest ${closest})`)
  assert.ok(a.every(p => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100))
})

test('render gives an SVG of the chosen size and matching CSS', () => {
  const out = meshGradient.render(specValues(meshGradient))
  assert.match(out.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1200" height="800"/)
  assert.equal(XMLValidator.validate(out.svg), true)
  assert.equal((out.svg.match(/<radialGradient /g) || []).length, 4)
  const css = out.code[0].text
  assert.match(css, /^\.mesh-gradient \{\n  background-color: #fdf2f8;\n  background-image:\n    radial-gradient\(at \d+% \d+%, #ff9a8b 0%, transparent 55%\),\n/)
  assert.equal((css.match(/radial-gradient/g) || []).length, 4)
  assert.match(out.code[0].label, /1200:800/)
})

test('shuffle changes the layout, and the colours unless asked not to', () => {
  const o = specValues(meshGradient)
  const next = meshGradient.randomize(o)
  assert.notEqual(next.seed, o.seed)
  assert.match(next.color1, /^#[0-9a-f]{6}$/)
  const kept = meshGradient.randomize({ ...o, shuffleColors: false })
  assert.equal(kept.color1, o.color1)
  assert.doesNotThrow(() => meshGradient.render(next))
})
