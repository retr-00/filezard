import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampNumber, fitRadii, roundedRect, paintBackground, hexToRgb, hexOf, rgba, baseName, mimeOf, qualityOf, recordingContext } from './image-make-draw.js'
import { estimateTextWidth, measureText, sizeProblem } from './image-make-raster.js'

test('clampNumber reads option values', () => {
  assert.equal(clampNumber('12', 0, 10), 10)
  assert.equal(clampNumber('', 0, 10, 4), 4)
  assert.equal(clampNumber(true, 0, 10, 4), 4)
  assert.equal(clampNumber(-3, 0, 10), 0)
  assert.equal(clampNumber(2.5, 0, 10), 2.5)
})

test('fitRadii shrinks radii that do not fit, like CSS', () => {
  assert.deepEqual(fitRadii(10, 100, 50), [10, 10, 10, 10])
  assert.deepEqual(fitRadii(40, 100, 50), [25, 25, 25, 25])
  assert.deepEqual(fitRadii([30, 0, 0, 30], 100, 40), [20, 0, 0, 20])
  assert.deepEqual(fitRadii([-5, 'x', 3, 0], 10, 10), [0, 0, 3, 0])
})

test('roundedRect traces a closed path', () => {
  const ctx = recordingContext()
  roundedRect(ctx, 0, 0, 100, 50, 10)
  const names = ctx.calls.map(c => c[0])
  assert.equal(names[0], 'moveTo')
  assert.equal(names.at(-1), 'closePath')
  assert.equal(names.filter(n => n === 'arcTo').length, 4)
  const square = recordingContext()
  roundedRect(square, 0, 0, 10, 10, 0)
  assert.equal(square.calls.filter(c => c[0] === 'arcTo').length, 0)
})

test('paintBackground fills solids and gradients and skips none', () => {
  const solid = recordingContext()
  paintBackground(solid, 20, 10, { type: 'solid', color: '#123456' })
  assert.deepEqual(solid.calls, [['set', 'fillStyle', '#123456'], ['fillRect', 0, 0, 20, 10]])
  const none = recordingContext()
  paintBackground(none, 20, 10, { type: 'none' })
  assert.equal(none.calls.length, 0)
  const grad = recordingContext()
  paintBackground(grad, 100, 100, { type: 'gradient', from: '#000000', to: '#ffffff', angle: 90 })
  const line = grad.calls.find(c => c[0] === 'createLinearGradient')
  // 90° runs left to right through the middle.
  assert.deepEqual(line.slice(1).map(n => Math.round(n)), [0, 50, 100, 50])
})

test('colour helpers', () => {
  assert.deepEqual(hexToRgb('#ff8000'), [255, 128, 0])
  assert.deepEqual(hexToRgb('#abc'), [170, 187, 204])
  assert.deepEqual(hexToRgb('ff8000'), [255, 128, 0], 'bare hex digits still work')
  assert.deepEqual(hexToRgb('nonsense'), [0, 0, 0])
  assert.equal(rgba('#ffffff', 0.5), 'rgba(255, 255, 255, 0.5)')
  assert.equal(rgba('#000000', 7), 'rgba(0, 0, 0, 1)')
})

test('colour helpers read every colour the colour field sends, not only hex', () => {
  assert.deepEqual(hexToRgb('red'), [255, 0, 0])
  assert.deepEqual(hexToRgb('rgb(0 128 255)'), [0, 128, 255])
  assert.deepEqual(hexToRgb('hsl(120, 100%, 25%)'), [0, 128, 0])
  assert.deepEqual(hexToRgb('#00ff0080'), [0, 255, 0], 'alpha is dropped')
  assert.equal(rgba('teal', 0.6), 'rgba(0, 128, 128, 0.6)')
  assert.equal(rgba('rgb(255 0 0 / 50%)', 0.5), 'rgba(255, 0, 0, 0.25)', 'the colour’s own alpha is kept')
  assert.equal(rgba('transparent', 0.6), 'rgba(0, 0, 0, 0)')
  assert.equal(hexOf('Navy', '#ffffff'), '#000080')
  assert.equal(hexOf('hwb(240 20% 20%)', '#ffffff'), '#3333cc')
  assert.equal(hexOf('#ABC', '#ffffff'), '#aabbcc')
  assert.equal(hexOf('nope', '#ffffff'), '#ffffff')
})

test('names and formats', () => {
  assert.equal(baseName('holiday.photo.JPG'), 'holiday.photo')
  assert.equal(baseName(''), 'image')
  assert.equal(baseName('a/b:c.png'), 'a-b-c')
  assert.equal(mimeOf('jpeg'), 'image/jpeg')
  assert.equal(mimeOf('keep'), 'keep')
  assert.equal(qualityOf({ quality: 75 }), 0.75)
  assert.equal(qualityOf({}), 0.9)
})

test('text widths are estimated in Node and sizes are checked', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)
  near(estimateTextWidth('ab', 10), 11.2)
  near(estimateTextWidth('a b', 10), 14.2)
  near(measureText('ab', '10px sans-serif', 10), 11.2)
  assert.equal(sizeProblem(1000, 1000), '')
  assert.match(sizeProblem(20000, 10), /16384/)
  assert.match(sizeProblem(12000, 12000), /megapixels/)
})
