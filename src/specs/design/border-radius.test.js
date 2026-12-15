import { test } from 'node:test'
import assert from 'node:assert/strict'
import { radiusShorthand, cornersFor, borderRadius, radiusUnit } from './border-radius.js'
import { specValues, visibleOptions } from '../util.js'

test('shortest CSS shorthand', () => {
  assert.equal(radiusShorthand([8, 8, 8, 8]), '8px')
  assert.equal(radiusShorthand([0, 0, 0, 0]), '0')
  assert.equal(radiusShorthand([10, 20, 10, 20]), '10px 20px')
  assert.equal(radiusShorthand([10, 20, 30, 20]), '10px 20px 30px')
  assert.equal(radiusShorthand([10, 20, 30, 40]), '10px 20px 30px 40px')
  assert.equal(radiusShorthand([50, 0, 50, 0], '%'), '50% 0')
})

test('corner values are clamped and rounded', () => {
  assert.deepEqual(cornersFor({ same: true, all: 12.6, unit: 'px' }), [13, 13, 13, 13])
  assert.deepEqual(cornersFor({ same: true, all: 80, unit: '%' }), [50, 50, 50, 50])
  assert.deepEqual(cornersFor({ same: false, tl: -5, tr: 'x', br: 600, bl: 7, unit: 'px' }), [0, 0, 500, 7])
})

test('render gives a preview style and CSS', () => {
  const out = borderRadius.render(specValues(borderRadius))
  assert.equal(out.previewStyle.borderRadius, '24px')
  assert.deepEqual(out.code, [{ label: 'CSS', text: 'border-radius: 24px;', filename: 'border-radius.css', type: 'text/css' }])
  const custom = borderRadius.render(specValues(borderRadius, { same: false, tl: 0, tr: 40, br: 0, bl: 40 }))
  assert.equal(custom.code[0].text, 'border-radius: 0 40px;')
})

test('corner sliders show only when corners differ', () => {
  assert.deepEqual(visibleOptions(borderRadius).map(o => o.key), ['same', 'all', 'unit', 'fill'])
  assert.deepEqual(visibleOptions(borderRadius, specValues(borderRadius, { same: false })).map(o => o.key), ['same', 'tl', 'tr', 'br', 'bl', 'unit', 'fill'])
})

test('the radius sliders show their value in the chosen unit', () => {
  const sliders = borderRadius.options.filter(o => o.type === 'range')
  assert.deepEqual(sliders.map(o => o.key), ['all', 'tl', 'tr', 'br', 'bl'])
  for (const slider of sliders) {
    assert.equal(slider.unit(specValues(borderRadius)), 'px', slider.key)
    assert.equal(slider.unit(specValues(borderRadius, { unit: '%' })), '%', slider.key)
  }
  assert.equal(radiusUnit({}), 'px')
  // The CSS uses the same unit the sliders show.
  assert.equal(borderRadius.render(specValues(borderRadius, { unit: '%', all: 20 })).code[0].text, 'border-radius: 20%;')
})

test('randomize switches to separate corners within range', () => {
  const next = borderRadius.randomize(specValues(borderRadius, { unit: '%' }))
  assert.equal(next.same, false)
  for (const key of ['tl', 'tr', 'br', 'bl']) assert.ok(next[key] >= 0 && next[key] <= 50)
})

test('in percent the sliders stop at 50, so the label matches the CSS', async () => {
  const { borderRadius } = await import('./border-radius.js')
  const { specValues } = await import('../util.js')
  const values = specValues(borderRadius, { unit: '%', all: 120 })
  assert.equal(values.all, 50)
  assert.match(borderRadius.render(values).code[0].text, /border-radius: 50%;/)
  assert.equal(specValues(borderRadius, { unit: 'px', all: 120 }).all, 120)
})
