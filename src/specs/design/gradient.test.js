import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gradientGenerator, gradientValue, gradientStops, blendStops } from './gradient.js'
import { parseColor, toHex, rgbToOklab } from './color.js'
import { specValues, visibleOptions } from '../util.js'

const run = overrides => gradientGenerator.render(specValues(gradientGenerator, overrides))

test('default linear gradient CSS', () => {
  const out = run({})
  assert.equal(out.previewStyle.background, 'linear-gradient(90deg, #4f46e5 0%, #ec4899 100%)')
  assert.equal(out.code[0].text, '.gradient {\n  background-color: #4f46e5;\n  background: linear-gradient(90deg, #4f46e5 0%, #ec4899 100%);\n}')
})

test('radial and conic gradients use the shape and centre', () => {
  assert.equal(gradientValue(specValues(gradientGenerator, { type: 'radial', shape: 'circle', position: 'top left' })),
    'radial-gradient(circle at top left, #4f46e5 0%, #ec4899 100%)')
  assert.equal(gradientValue(specValues(gradientGenerator, { type: 'conic', angle: 45, count: 3 })),
    'conic-gradient(from 45deg at center, #4f46e5 0%, #ec4899 50%, #f59e0b 100%)')
})

test('stops are spaced evenly or placed, and sorted by position', () => {
  const even = gradientStops(specValues(gradientGenerator, { count: 4 }))
  assert.deepEqual(even.map(s => Math.round(s.pos * 100) / 100), [0, 33.33, 66.67, 100])
  const placed = gradientStops(specValues(gradientGenerator, { count: 3, even: false, stop1: 80, stop2: 10, stop3: 50 }))
  assert.deepEqual(placed.map(s => s.pos), [10, 50, 80])
  assert.deepEqual(placed.map(s => toHex(s.color)), ['#ec4899', '#f59e0b', '#4f46e5'])
})

test('smooth blending adds OKLab in-between stops', () => {
  const stops = [{ color: parseColor('#0000ff'), pos: 0 }, { color: parseColor('#ffff00'), pos: 100 }]
  const blended = blendStops(stops, 4)
  assert.equal(blended.length, 5)
  assert.deepEqual(blended.map(s => s.pos), [0, 25, 50, 75, 100])
  const mid = rgbToOklab(blended[2].color)
  const a = rgbToOklab(stops[0].color)
  const b = rgbToOklab(stops[1].color)
  assert.ok(Math.abs(mid.l - (a.l + b.l) / 2) < 1e-6)
  const css = gradientValue(specValues(gradientGenerator, { smooth: true, color1: '#0000ff', color2: '#ffff00' }))
  assert.equal((css.match(/#/g) || []).length, 7, '2 colours + 5 in-between stops')
})

test('bad colours give a plain error', () => {
  assert.throws(() => run({ color2: 'blurple' }), /Colour 2: “blurple” is not a colour/)
})

test('position sliders appear only when spacing is manual', () => {
  const keys = overrides => visibleOptions(gradientGenerator, specValues(gradientGenerator, overrides)).map(o => o.key)
  assert.deepEqual(keys({}), ['type', 'angle', 'count', 'even', 'color1', 'color2', 'smooth'])
  assert.deepEqual(keys({ type: 'radial', even: false, count: 3 }), ['type', 'shape', 'position', 'count', 'even', 'color1', 'color2', 'color3', 'stop1', 'stop2', 'stop3', 'smooth'])
})

test('shuffle gives valid colours and angle', () => {
  const next = gradientGenerator.randomize(specValues(gradientGenerator))
  for (const i of [1, 2, 3, 4, 5]) assert.match(next[`color${i}`], /^#[0-9a-f]{6}$/)
  assert.ok(next.angle >= 0 && next.angle <= 360)
  assert.doesNotThrow(() => gradientGenerator.render(next))
})
