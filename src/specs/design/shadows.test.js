import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxShadow, smoothShadow, textShadow, shadowText, layeredShadow, boxShadowLayers, textShadowLayers } from './shadows.js'
import { parseColor, contrastRatio } from './color.js'
import { specValues, visibleOptions } from '../util.js'

const black = parseColor('#000')

test('one shadow as CSS text', () => {
  assert.equal(shadowText({ x: 0, y: 10, blur: 30, spread: -5, color: black, alpha: 0.25 }), '0 10px 30px -5px rgba(0, 0, 0, 0.25)')
  assert.equal(shadowText({ x: 2, y: 2, blur: 0, color: black }), '2px 2px 0 #000000', 'no spread when it is 0')
  assert.equal(shadowText({ x: 0, y: 1, blur: 2, color: black, alpha: 0.5, inset: true }), 'inset 0 1px 2px rgba(0, 0, 0, 0.5)')
})

test('default box shadow', () => {
  const out = boxShadow.render(specValues(boxShadow))
  assert.equal(out.previewStyle.boxShadow, '0 10px 30px -6px rgba(15, 23, 42, 0.25)')
  assert.equal(out.code[0].text, '.shadow {\n  box-shadow: 0 10px 30px -6px rgba(15, 23, 42, 0.25);\n}')
  assert.equal(out.background, '#e2e8f0')
})

test('layered shadows double in size and add up to the chosen darkness', () => {
  const layers = layeredShadow({ layers: 4, distance: 32, blur: 64, opacity: 0.4, angle: 90 })
  assert.deepEqual(layers.map(l => Math.round(l.y)), [4, 8, 16, 32])
  assert.deepEqual(layers.map(l => Math.round(l.blur)), [8, 16, 32, 64])
  assert.ok(layers.every(l => Math.abs(l.x) < 1e-9), '90° falls straight down')
  const combined = 1 - layers.reduce((p, l) => p * (1 - l.alpha), 1)
  assert.ok(Math.abs(combined - 0.4) < 1e-12)
  const right = layeredShadow({ layers: 2, distance: 10, blur: 0, opacity: 0.5, angle: 0 })
  assert.ok(Math.abs(right[1].x - 10) < 1e-9 && Math.abs(right[1].y) < 1e-9)
})

test('the smooth shadow preset fixes the layered mode', () => {
  assert.equal(smoothShadow.options.some(o => o.key === 'mode'), false)
  assert.deepEqual(visibleOptions(smoothShadow).map(o => o.key), ['layers', 'distance', 'layerBlur', 'layerOpacity', 'angle', 'color', 'boxColor', 'background', 'radius'])
  const layers = boxShadowLayers(specValues(smoothShadow))
  assert.equal(layers.length, 5)
  assert.equal(layers[4], '0 40px 64px rgba(15, 23, 42, 0.069)')
  const css = smoothShadow.render(specValues(smoothShadow)).code[0].text
  assert.match(css, /^\.shadow \{\n  box-shadow:\n    0 2\.5px 4px rgba\(15, 23, 42, 0\.069\),\n/)
})

test('shuffle works without the preset’s fixed keys', () => {
  // The shell passes raw form state (no fixed keys) to randomize.
  const raw = { ...specValues(smoothShadow) }
  delete raw.mode
  const next = smoothShadow.randomize(raw)
  assert.equal(next.mode, undefined)
  assert.doesNotThrow(() => smoothShadow.render({ ...next, ...smoothShadow.fixed }))
  assert.doesNotThrow(() => boxShadow.render(boxShadow.randomize(specValues(boxShadow))))
})

test('text shadow styles', () => {
  const layers = style => textShadowLayers(specValues(textShadow, { style }))
  assert.deepEqual(layers('simple'), ['4px 4px 8px rgba(0, 0, 0, 0.35)'])
  assert.deepEqual(layers('glow'), [4, 8, 16, 32].map(b => `0 0 ${b}px rgba(34, 211, 238, 0.9)`))
  const outline = layers('outline')
  assert.equal(outline.length, 16)
  assert.equal(outline[0], '2px 0 0 #3b82f6')
  assert.equal(outline[4], '0 2px 0 #3b82f6')
  // The default outline must stand out from the default text colour, or the style looks like plain text.
  const { textColor, outlineColor } = specValues(textShadow)
  assert.notEqual(outlineColor, textColor)
  assert.ok(contrastRatio(parseColor(outlineColor), parseColor(textColor)) >= 3, 'outline visible against the text')
  const deep = layers('long')
  assert.equal(deep.length, 10)
  assert.equal(deep[0], '0.71px 0.71px 0 #9a3412')
  assert.equal(deep[9], '7.07px 7.07px 0 #9a3412')
  assert.deepEqual(layers('retro'), ['4px 4px 0 #f472b6', '8px 8px 0 #22d3ee'])
  const faded = textShadowLayers(specValues(textShadow, { style: 'long', depth: 3, fade: true }))
  assert.match(faded[0], / #9a3412$/, 'the layer next to the text stays solid')
  assert.match(faded[1], /rgba\(154, 52, 18, 0\.75\)$/)
  assert.match(faded[2], /rgba\(154, 52, 18, 0\.5\)$/)
})

test('text shadow preview matches the CSS', () => {
  const out = textShadow.render(specValues(textShadow, { text: 'Hello' }))
  assert.equal(out.previewText, 'Hello')
  assert.equal(out.previewStyle.color, '#1e293b')
  assert.equal(out.previewStyle.textShadow, '4px 4px 8px rgba(0, 0, 0, 0.35)')
  assert.equal(out.code[0].text, '.text-shadow {\n  color: #1e293b;\n  text-shadow: 4px 4px 8px rgba(0, 0, 0, 0.35);\n}')
  assert.deepEqual(visibleOptions(textShadow, specValues(textShadow, { style: 'retro' })).map(o => o.key).slice(0, 5), ['style', 'text', 'retroOffset', 'retroColor1', 'retroColor2'])
})
