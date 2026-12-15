import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHARSETS, rampFor, rowsFor, artSize, MAX_ROWS, asciiFromPixels, asciiHtml, imageToAscii } from './image-make-ascii.js'
import { specValues } from '../util.js'

/** One row of grey pixels. */
const greys = values => ({ data: new Uint8ClampedArray(values.flatMap(v => [v, v, v, 255])), width: values.length, height: 1 })

test('character sets run from no ink to the most ink', () => {
  assert.deepEqual(rampFor({ charset: 'simple' }), [' ', '.', 'o', 'O', '@'])
  assert.equal(rampFor({ charset: 'blocks' }).length, 5)
  assert.deepEqual(rampFor({ charset: 'custom', custom: ' #' }), [' ', '#'])
  assert.deepEqual(rampFor({ charset: 'custom', custom: 'x' }), Array.from(CHARSETS.standard))
  for (const set of Object.values(CHARSETS)) assert.equal(Array.from(set)[0], ' ')
})

test('rows follow the picture shape, squashed for tall characters', () => {
  assert.equal(rowsFor(800, 600, 80), 30)
  assert.equal(rowsFor(800, 600, 80, 1), 60)
  assert.equal(rowsFor(1000, 1, 20), 1)
})

test('very tall pictures get fewer columns, so the art keeps a drawable size', () => {
  // A 4:3 photo at 300 columns: 113 lines, as asked.
  assert.deepEqual(artSize(4000, 3000, { columns: 300, shape: 0.5 }), { columns: 300, rows: 113, narrowed: false })
  // A long scrolling capture (1080 × 20000) would need 2778 lines at 300 columns.
  const tall = artSize(1080, 20000, { columns: 300, shape: 0.5 })
  assert.equal(tall.narrowed, true)
  assert.equal(tall.columns, 43)
  assert.equal(tall.rows, 398)
  assert.ok(tall.rows <= MAX_ROWS)
  // Even a one-pixel-wide sliver stays within the limit.
  const sliver = artSize(1, 100000, { columns: 20, shape: 1 })
  assert.equal(sliver.columns, 1)
  assert.equal(sliver.rows, MAX_ROWS)
})

test('dark pixels get the most ink on light paper', () => {
  const o = { charset: 'simple', stretch: false }
  assert.deepEqual(asciiFromPixels(greys([255, 191, 128, 64, 0]), o).lines, [' .oO@'])
  // Trailing blanks are trimmed from each line.
  assert.deepEqual(asciiFromPixels(greys([0, 255, 255]), o).lines, ['@'])
})

test('inverted art puts ink where the picture is bright', () => {
  const o = { charset: 'simple', stretch: false, invert: true }
  assert.deepEqual(asciiFromPixels(greys([0, 255]), o).lines, [' @'])
})

test('stretching uses every shade for a low-contrast picture', () => {
  const flat = greys([100, 110, 120])
  assert.deepEqual(asciiFromPixels(flat, { charset: 'simple', stretch: false }).lines, ['ooo'])
  assert.deepEqual(asciiFromPixels(flat, { charset: 'simple', stretch: true }).lines, ['@o'])
})

test('transparent pixels are paper', () => {
  const img = { data: new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255]), width: 2, height: 1 }
  assert.deepEqual(asciiFromPixels(img, { charset: 'simple' }).lines, [' @'])
  assert.deepEqual(asciiFromPixels(img, { charset: 'simple', invert: true }).lines, [''])
})

test('coloured HTML groups characters of one colour and escapes text', () => {
  const html = asciiHtml(['<a'], [[255, 0, 0], [255, 0, 0]], 2)
  assert.match(html, /<span style="color:#ff0000">&lt;a<\/span>/)
  assert.match(html, /^<!DOCTYPE html>/)
  const two = asciiHtml(['ab'], [[0, 0, 0], [0, 0, 255]], 2, { invert: true })
  assert.match(two, /<span style="color:#000000">a<\/span><span style="color:#0000ff">b<\/span>/)
  assert.match(two, /background:#000/)
})

test('defaults', () => {
  const v = specValues(imageToAscii)
  assert.equal(v.columns, 80)
  assert.equal(v.charset, 'standard')
  assert.equal(imageToAscii.auto, true)
})
