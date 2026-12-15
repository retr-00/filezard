import { test } from 'node:test'
import assert from 'node:assert/strict'
import { captionPlan, drawCaption, placeBlock, textPlan, drawText, fontFor, addCaption, addText } from './image-make-text.js'
import { recordingContext } from './image-make-draw.js'
import { specValues } from '../util.js'

// Every character is 10 px wide at any size: easy to check by hand.
const measure = text => String(text).length * 10

test('fonts name the weight, style, size and family', () => {
  assert.equal(fontFor({ font: 'serif', bold: true }, 20), '700 20px Georgia, Cambria, "Times New Roman", Times, serif')
  assert.match(fontFor({ italic: true }, 12.345), /^italic 400 12\.35px system-ui/)
})

test('a caption below adds a band sized to its wrapped lines', () => {
  const o = specValues(addCaption, { text: 'aaaa bbbb cccc', size: 10, padding: 50 })
  // Font 40 px (10 % of 400) and padding 20 px leave 360 px: all 14 characters (140 px) fit on one line.
  const plan = captionPlan({ width: 400, height: 300 }, o, measure)
  assert.equal(plan.lines.length, 1)
  assert.equal(plan.height, 300 + Math.round(40 * 1.3 + 40))
  assert.equal(plan.imageY, 0)
  assert.equal(plan.band.y, 300)
  const narrow = captionPlan({ width: 100, height: 300 }, { ...o, size: 10 }, measure)
  // Font 10 px, padding 5 px: 90 px per line holds 9 characters.
  assert.deepEqual(narrow.lines.map(l => l.text), ['aaaa bbbb', 'cccc'])
})

test('caption positions: above moves the picture down, over keeps the size', () => {
  const o = specValues(addCaption, { text: 'hi', size: 10, padding: 0 })
  const above = captionPlan({ width: 200, height: 100 }, { ...o, position: 'above' }, measure)
  assert.equal(above.imageY, 26)
  assert.equal(above.band.y, 0)
  const over = captionPlan({ width: 200, height: 100 }, { ...o, position: 'over-bottom' }, measure)
  assert.equal(over.height, 100)
  assert.equal(over.band.y, 74)
  assert.equal(over.band.overlay, true)
  const left = captionPlan({ width: 200, height: 100 }, { ...o, align: 'left', padding: 50 }, measure)
  assert.equal(left.lines[0].x, 10)
  assert.equal(left.align, 'left')
})

test('an empty caption leaves the picture as it is', () => {
  const plan = captionPlan({ width: 50, height: 40 }, specValues(addCaption, { text: '   ' }), measure)
  assert.equal(plan.height, 40)
  assert.equal(plan.band, null)
  const ctx = recordingContext()
  drawCaption(ctx, 'SRC', { width: 50, height: 40 }, plan, {})
  assert.deepEqual(ctx.calls, [['drawImage', 'SRC', 0, 0, 50, 40]])
})

test('the caption is drawn in the band with its colours', () => {
  const o = specValues(addCaption, { text: 'hi', position: 'over-top', opacity: 50, background: '#000000', color: '#ffffff' })
  const plan = captionPlan({ width: 200, height: 100 }, o, measure)
  const ctx = recordingContext()
  drawCaption(ctx, 'SRC', { width: 200, height: 100 }, plan, o)
  assert.ok(ctx.calls.some(c => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === 'rgba(0, 0, 0, 0.5)'))
  assert.deepEqual(ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1]), ['hi'])
})

test('blocks are placed by name with a margin', () => {
  assert.deepEqual(placeBlock(100, 80, 20, 10, 'top-left', 5), { x: 5, y: 5 })
  assert.deepEqual(placeBlock(100, 80, 20, 10, 'bottom-right', 5), { x: 75, y: 65 })
  assert.deepEqual(placeBlock(100, 80, 20, 10, 'center', 5), { x: 40, y: 35 })
  assert.deepEqual(placeBlock(100, 80, 20, 10, 'top', 5), { x: 40, y: 5 })
  assert.deepEqual(placeBlock(100, 80, 20, 10, 'left', 5), { x: 5, y: 35 })
})

test('text plan: lines, block and alignment', () => {
  const o = specValues(addText, { text: 'one\ntwo', size: 10, margin: 10, position: 'bottom-right', box: true })
  const plan = textPlan({ width: 200, height: 100 }, o, measure)
  // Font 20 px, box padding 7 px, widest line 30 px.
  assert.equal(plan.fontPx, 20)
  assert.deepEqual(plan.lines.map(l => l.text), ['one', 'two'])
  assert.equal(plan.block.w, 44)
  assert.equal(plan.block.h, 2 * 24 + 14)
  assert.equal(plan.block.x, 200 - 10 - 44)
  assert.equal(plan.block.y, 100 - 10 - 62)
  assert.equal(plan.align, 'right')
  assert.equal(plan.lines[0].x, 200 - 10 - 7)
  assert.equal(textPlan({ width: 10, height: 10 }, { ...o, text: '' }, measure).lines.length, 0)
})

test('text drawing: outline under the fill, shadow scaled for the preview', () => {
  const o = specValues(addText, { text: 'Hi', shadow: true, outline: 'thick', rotate: 90 })
  const plan = textPlan({ width: 100, height: 100 }, o, measure)
  const ctx = recordingContext()
  drawText(ctx, 'SRC', { width: 100, height: 100 }, plan, o, 0.5)
  const names = ctx.calls.map(c => c[0])
  assert.ok(names.indexOf('strokeText') < names.indexOf('fillText'))
  const blur = ctx.calls.find(c => c[0] === 'set' && c[1] === 'shadowBlur')[2]
  assert.equal(blur, plan.fontPx * 0.15 * 0.5)
  assert.ok(ctx.calls.some(c => c[0] === 'rotate' && Math.abs(c[1] - Math.PI / 2) < 1e-9))
})

test('both specs transform with their defaults', () => {
  for (const spec of [addCaption, addText]) {
    const plan = spec.transform({ width: 64, height: 48 }, specValues(spec), { scale: 1, preview: false })
    assert.ok(plan.width >= 64 && plan.height >= 48)
    assert.equal(typeof plan.draw, 'function')
  }
})
