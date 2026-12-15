import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cssButton, buttonDeclarations } from './button.js'
import { specValues } from '../util.js'

test('default button CSS and HTML', () => {
  const out = cssButton.render(specValues(cssButton))
  assert.equal(out.code[0].text, '<button class="button" type="button">Get started</button>')
  const css = out.code[1].text
  assert.match(css, /^\.button \{\n  display: inline-flex;/)
  assert.match(css, /  padding: 12px 24px;\n/)
  assert.match(css, /  background: #4f46e5;\n/)
  assert.match(css, /  border: 0;\n/)
  assert.match(css, /\.button:hover \{\n  background: #[0-9a-f]{6};\n\}/)
  assert.match(css, /\.button:focus-visible \{\n  outline: 3px solid rgba\(79, 70, 229, 0\.5\);\n  outline-offset: 2px;\n\}/)
  assert.equal(out.previewText, 'Get started')
  assert.equal(out.previewStyle.background, '#4f46e5')
})

test('hover darkens or lightens the fill', () => {
  const dark = Object.fromEntries(buttonDeclarations(specValues(cssButton)).hover).background
  const light = Object.fromEntries(buttonDeclarations(specValues(cssButton, { hover: 'lighten' })).hover).background
  assert.notEqual(dark, '#4f46e5')
  assert.ok(parseInt(dark.slice(1), 16) < parseInt(light.slice(1), 16))
  const hovered = cssButton.render(specValues(cssButton, { state: 'hover' }))
  assert.equal(hovered.previewStyle.background, dark, 'the preview shows the hover colour')
})

test('gradient and outline styles', () => {
  const gradient = Object.fromEntries(buttonDeclarations(specValues(cssButton, { fill: 'gradient' })).base)
  assert.equal(gradient.background, 'linear-gradient(135deg, #4f46e5, #db2777)')
  const outline = buttonDeclarations(specValues(cssButton, { fill: 'outline' }))
  const base = Object.fromEntries(outline.base)
  assert.equal(base.background, 'transparent')
  assert.equal(base.color, '#4f46e5')
  assert.equal(base.border, '1px solid #4f46e5')
  assert.deepEqual(Object.fromEntries(outline.hover), { background: '#4f46e5', color: '#ffffff' })
})

test('the label is escaped in the HTML', () => {
  const out = cssButton.render(specValues(cssButton, { label: '<Buy & save>' }))
  assert.equal(out.code[0].text, '<button class="button" type="button">&lt;Buy &amp; save&gt;</button>')
})

test('shuffle keeps valid colours', () => {
  const next = cssButton.randomize(specValues(cssButton))
  assert.match(next.color1, /^#[0-9a-f]{6}$/)
  assert.doesNotThrow(() => cssButton.render(next))
})
