import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contrastChecker, fixContrast, paintedColors } from './contrast.js'
import { parseColor, contrastRatio, toHex } from './color.js'
import { specValues } from '../util.js'

const run = overrides => contrastChecker.compute(specValues(contrastChecker, overrides))
const white = parseColor('#ffffff')

test('grey 500 on white passes AA but not AAA', () => {
  const out = run({})
  assert.deepEqual(out.results[0], { label: 'Contrast ratio', value: '4.83:1', primary: true, hint: 'Passes AA for all text' })
  assert.deepEqual(out.results.slice(1).map(r => r.value), ['Pass', 'Fail', 'Pass', 'Pass', 'Pass'])
  assert.equal(out.table.rows.length, 1)
  assert.equal(out.table.rows[0][0], 'AAA, normal text (7:1)')
  assert.match(out.table.rows[0][1], /^#[0-9a-f]{6} \(7\.\d\d:1\)$/)
  assert.equal(out.table.rows[0][2], 'Not possible with this hue', 'no background reaches 7:1 with this text')
})

test('well-known ratios', () => {
  assert.equal(run({ text: '#000000' }).results[0].value, '21:1')
  assert.equal(run({ text: '#000000' }).results[0].hint, 'Passes every WCAG level')
  assert.equal(run({ text: '#767676' }).results[0].value, '4.54:1')
  assert.equal(run({ text: '#777777' }).results[0].value, '4.47:1')
  assert.equal(run({ text: '#777777' }).results[1].value, 'Fail')
  assert.equal(run({ text: '#ffffff' }).results[0].hint, 'Fails every WCAG level')
  assert.equal(run({ text: '#949494' }).results[0].hint, 'Passes AA only for large text and UI parts')
})

test('the AA fix for #777777 on white is #767676, the lightest grey that passes', () => {
  const fix = fixContrast(parseColor('#777777'), white, 4.5)
  assert.equal(fix.hex, '#767676')
  assert.ok(fix.ratio >= 4.5)
  assert.match(run({ text: '#777777' }).table.rows[0][1], /^#767676 \(4\.54:1\)$/)
})

test('suggestions keep the hue and really pass', () => {
  const brand = parseColor('#3b82f6')
  const fix = fixContrast(brand, white, 4.5)
  assert.ok(contrastRatio(parseColor(fix.hex), white) >= 4.5)
  assert.ok(fix.ratio < 4.8, 'changes lightness as little as possible')
  const lighter = fixContrast(parseColor('#1e3a8a'), parseColor('#111827'), 4.5)
  assert.ok(contrastRatio(parseColor(lighter.hex), parseColor('#111827')) >= 4.5)
  assert.equal(fixContrast(parseColor('#808080'), parseColor('#808080'), 22), null, 'nothing reaches 22:1')
})

test('transparent colours are blended before measuring', () => {
  const { fg, bg } = paintedColors(parseColor('rgba(0, 0, 0, 0.5)'), white)
  assert.equal(toHex(fg), '#808080')
  assert.equal(toHex(bg), '#ffffff')
  const out = run({ text: 'rgba(0, 0, 0, 0.5)' })
  assert.match(out.note, /blended first: the text shows as #808080 on #ffffff/)
  assert.equal(out.results[0].value, '3.94:1')
})

test('bad colours give a plain error', () => {
  assert.match(run({ text: 'nope' }).error, /^Text colour: “nope” is not a colour/)
  assert.match(run({ background: '' }).error, /^Background colour: enter a colour/)
})
