import { test } from 'node:test'
import assert from 'node:assert/strict'
import { glassmorphism, neumorphism, neoBrutalism, glassDeclarations, neumorphismDeclarations } from './effects.js'
import { specValues } from '../util.js'

test('glassmorphism CSS has the backdrop filter with the Safari prefix', () => {
  const out = glassmorphism.render(specValues(glassmorphism))
  assert.equal(out.code[0].text, [
    '.glass {',
    '  background: rgba(255, 255, 255, 0.2);',
    '  -webkit-backdrop-filter: blur(14px) saturate(180%);',
    '  backdrop-filter: blur(14px) saturate(180%);',
    '  border: 1px solid rgba(255, 255, 255, 0.35);',
    '  border-radius: 20px;',
    '  box-shadow: 0 8px 32px rgba(15, 23, 42, 0.18);',
    '}',
  ].join('\n'))
  assert.equal(out.previewStyle.backdropFilter, 'blur(14px) saturate(180%)')
  assert.equal(out.previewStyle.WebkitBackdropFilter, 'blur(14px) saturate(180%)')
  assert.match(out.background, /linear-gradient/)
})

test('glassmorphism leaves out what is switched off', () => {
  const decl = Object.fromEntries(glassDeclarations(specValues(glassmorphism, { blur: 0, saturation: 100, border: false, shadow: false })))
  assert.equal(decl['backdrop-filter'], '')
  assert.equal(decl.border, '')
  const css = glassmorphism.render(specValues(glassmorphism, { blur: 0, saturation: 100, border: false, shadow: false })).code[0].text
  assert.ok(!css.includes('backdrop-filter') && !css.includes('border:') && !css.includes('box-shadow'))
})

test('neumorphism shadows come from the base colour', () => {
  const decl = Object.fromEntries(neumorphismDeclarations(specValues(neumorphism)))
  assert.deepEqual(decl['box-shadow'], ['20px 20px 40px #bec3c9', '-20px -20px 40px #ffffff'])
  assert.equal(decl.background, '#e0e5ec')
  const pressed = Object.fromEntries(neumorphismDeclarations(specValues(neumorphism, { shape: 'pressed', light: 'bottom-right' })))
  assert.deepEqual(pressed['box-shadow'], ['inset -20px -20px 40px #bec3c9', 'inset 20px 20px 40px #ffffff'])
  const convex = Object.fromEntries(neumorphismDeclarations(specValues(neumorphism, { shape: 'convex' })))
  assert.match(convex.background, /^linear-gradient\(135deg, #[0-9a-f]{6}, #[0-9a-f]{6}\)$/)
  const out = neumorphism.render(specValues(neumorphism))
  assert.equal(out.background, '#e0e5ec', 'the page matches the surface')
  assert.equal(out.previewStyle.width, 200)
})

test('neo-brutalism hard shadow and press states', () => {
  const out = neoBrutalism.render(specValues(neoBrutalism))
  const css = out.code[0].text
  assert.match(css, /\.neo \{\n  background: #ffd23f;\n  color: #111111;\n  border: 3px solid #111111;\n  border-radius: 6px;\n  box-shadow: 6px 6px 0 #111111;/)
  assert.match(css, /\.neo:hover \{\n  transform: translate\(3px, 3px\);\n  box-shadow: 3px 3px 0 #111111;\n\}/)
  assert.match(css, /\.neo:active \{\n  transform: translate\(6px, 6px\);\n  box-shadow: none;\n\}/)
  assert.equal(out.previewStyle.boxShadow, '6px 6px 0 #111111')
  const pressed = neoBrutalism.render(specValues(neoBrutalism, { state: 'active' }))
  assert.equal(pressed.previewStyle.boxShadow, 'none')
  assert.equal(pressed.previewStyle.transform, 'translate(6px, 6px)')
  const plain = neoBrutalism.render(specValues(neoBrutalism, { hover: false, borderWidth: 0 })).code[0].text
  assert.ok(!plain.includes(':hover') && plain.includes('border: none'))
})
