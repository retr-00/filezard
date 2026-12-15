import { test } from 'node:test'
import assert from 'node:assert/strict'
import { svgTargetSize, svgForSize, svgToPng } from './image-make-svg.js'
import { parseSvg, svgSize } from '../design/svg-tools.js'
import { specValues } from '../util.js'

test('sizes by scale, width or height keep the shape', () => {
  const natural = { width: 100, height: 50 }
  assert.deepEqual(svgTargetSize(natural, specValues(svgToPng)), { width: 200, height: 100 })
  assert.deepEqual(svgTargetSize(natural, specValues(svgToPng, { scale: 0.5 })), { width: 50, height: 25 })
  assert.deepEqual(svgTargetSize(natural, specValues(svgToPng, { sizeBy: 'width', width: 300 })), { width: 300, height: 150 })
  assert.deepEqual(svgTargetSize(natural, specValues(svgToPng, { sizeBy: 'height', height: 25 })), { width: 50, height: 25 })
  assert.deepEqual(svgTargetSize({ width: 3, height: 1000 }, specValues(svgToPng, { sizeBy: 'height', height: 10 })), { width: 1, height: 10 })
})

const prepare = (text, scale = 2) => {
  const parsed = parseSvg(text)
  const natural = svgSize(parsed.root.attrs)
  return svgForSize(text, parsed.root.attrs, natural, svgTargetSize(natural, { sizeBy: 'scale', scale }))
}

test('an SVG without a viewBox gets one, so it scales instead of being cut off', () => {
  const out = prepare('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>')
  assert.match(out, /viewBox="0 0 40 20"/)
  const root = out.slice(0, out.indexOf('>') + 1)
  assert.match(root, /width="80" height="40"/)
  assert.ok(!root.includes('width="40"'))
  assert.match(out, /<rect width="40" height="20"\/>/)
})

test('an existing viewBox is kept and the size replaced', () => {
  const out = prepare('<svg viewBox="0 0 10 5" width="1in" height="0.5in"><circle r="1"/></svg>', 1)
  assert.match(out, /viewBox="0 0 10 5"/)
  assert.match(out, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(out, /width="96" height="48"/)
  const none = prepare('<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>', 1)
  assert.match(none, /viewBox="0 0 300 150"/)
})

test('the converter accepts SVG files only', () => {
  assert.equal(svgToPng.accept, '.svg,image/svg+xml')
  assert.equal(svgToPng.multiple, true)
})
