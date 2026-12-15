// Code blocks that can be downloaded carry the MIME type of their file (VisualTool's
// code[].type), so a .css file is saved as text/css, a .json file as application/json
// and an .svg file as image/svg+xml instead of plain text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { borderRadius } from './border-radius.js'
import { paletteGenerator } from './palette.js'
import { gradientGenerator } from './gradient.js'
import { meshGradient } from './mesh-gradient.js'
import { boxShadow, smoothShadow, textShadow } from './shadows.js'
import { glassmorphism, neumorphism, neoBrutalism } from './effects.js'
import { cssButton } from './button.js'
import { cssBlob } from './blob.js'
import { cssPattern } from './css-patterns.js'
import { cssNoise, noiseTexture } from './noise.js'
import { placeholderImage } from './placeholder.js'
import { svgBackground } from './backgrounds.js'
import { svgPattern } from './patterns.js'
import { specValues } from '../util.js'

const CSS = 'text/css'
const SVG = 'image/svg+xml'

const EXPECTED = [
  ['border radius', borderRadius, [['border-radius.css', CSS]]],
  ['palette', paletteGenerator, [['palette.css', CSS], ['palette.scss', 'text/x-scss'], ['palette.json', 'application/json']]],
  ['gradient', gradientGenerator, [['gradient.css', CSS]]],
  ['mesh gradient', meshGradient, [['mesh-gradient.css', CSS], ['mesh-gradient.svg', SVG]]],
  ['box shadow', boxShadow, [['box-shadow.css', CSS]]],
  ['smooth shadow', smoothShadow, [['box-shadow.css', CSS]]],
  ['text shadow', textShadow, [['text-shadow.css', CSS]]],
  ['glassmorphism', glassmorphism, [['glassmorphism.css', CSS]]],
  ['neumorphism', neumorphism, [['neumorphism.css', CSS]]],
  ['neo-brutalism', neoBrutalism, [['neo-brutalism.css', CSS]]],
  ['button', cssButton, [['button.css', CSS]]],
  ['blob', cssBlob, [['blob.css', CSS]]],
  ['CSS pattern', cssPattern, [['pattern.css', CSS]]],
  ['CSS noise', cssNoise, [['noise.css', CSS], ['noise.svg', SVG]]],
  ['noise texture', noiseTexture, [['noise.css', CSS]]],
  ['placeholder', placeholderImage, [['placeholder.svg', SVG]]],
  ['SVG background', svgBackground, [['background.svg', SVG], ['background.css', CSS]]],
  ['SVG pattern', svgPattern, [['pattern.css', CSS], ['pattern-tile.svg', SVG]]],
]

test('downloadable code blocks name the MIME type of their file', () => {
  for (const [name, spec, files] of EXPECTED) {
    const code = spec.render(specValues(spec)).code
    const downloads = code.filter(block => block.filename)
    assert.deepEqual(downloads.map(block => [block.filename, block.type]), files, name)
    // Blocks without a file (copy-only snippets such as a data URI) have no type either.
    for (const block of code.filter(b => !b.filename)) assert.equal(block.type, undefined, `${name}: ${block.label}`)
  }
})

test('the typed files hold what their type says', () => {
  for (const [name, spec] of EXPECTED) {
    for (const block of spec.render(specValues(spec)).code.filter(b => b.filename)) {
      if (block.type === SVG) assert.match(block.text, /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/, `${name}: ${block.filename}`)
      if (block.type === 'application/json') assert.doesNotThrow(() => JSON.parse(block.text), `${name}: ${block.filename}`)
      if (block.type === CSS) assert.match(block.text, /[{:;]/, `${name}: ${block.filename}`)
    }
  }
})
