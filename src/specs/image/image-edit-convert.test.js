import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as convert from './image-edit-convert.js'
import { formatConverter, FORMATS } from './image-edit-convert.js'
import { specValues, visibleOptions } from '../util.js'
import { recorder } from './image-edit-fixtures.js'

const PAIRS = {
  jpgToPng: ['png', 'image/jpeg'], pngToJpg: ['jpeg', 'image/png'], jpgToWebp: ['webp', 'image/jpeg'],
  pngToWebp: ['webp', 'image/png'], webpToJpg: ['jpeg', 'image/webp'], webpToPng: ['png', 'image/webp'],
  avifToJpg: ['jpeg', 'image/avif'], avifToPng: ['png', 'image/avif'], bmpToPng: ['png', 'image/bmp'], gifToPng: ['png', 'image/gif'],
}

test('the converter keeps the picture and saves in the chosen format', () => {
  for (const [format, info] of Object.entries(FORMATS)) {
    const values = specValues(formatConverter, { format, quality: 80 })
    assert.equal(formatConverter.output.type(values), info.type)
    assert.equal(formatConverter.output.quality(values), 0.8)
  }
  assert.equal(formatConverter.output.suffix, '')
  assert.equal(formatConverter.output.type({ format: 'gif' }), 'image/png') // unknown formats fall back to PNG
})

test('JPG gets its background painted before the picture, in the preview too', () => {
  const source = { width: 30, height: 20 }
  const jpeg = recorder()
  const plan = formatConverter.transform({ width: 30, height: 20 }, specValues(formatConverter, { format: 'jpeg', background: '#000000' }), { scale: 1 })
  assert.deepEqual([plan.width, plan.height], [30, 20])
  plan.draw(jpeg.ctx, source)
  assert.deepEqual(jpeg.calls, [['set', 'fillStyle', '#000000'], ['fillRect', 0, 0, 30, 20], ['drawImage', source, 0, 0]])
  const png = recorder()
  formatConverter.transform({ width: 30, height: 20 }, specValues(formatConverter), { scale: 1 }).draw(png.ctx, source)
  assert.deepEqual(png.calls, [['drawImage', source, 0, 0]])
  // A half-typed colour would leave a canvas black: it falls back to white instead.
  const typing = specValues(formatConverter, { format: 'jpeg', background: '#ff' })
  const half = recorder()
  formatConverter.transform({ width: 30, height: 20 }, typing, { scale: 1 }).draw(half.ctx, source)
  assert.deepEqual(half.calls[0], ['set', 'fillStyle', '#ffffff'])
  assert.equal(formatConverter.output.background(typing), '#ffffff')
  assert.equal(formatConverter.output.background(specValues(formatConverter, { background: '#ABCDEF' })), '#abcdef')
})

test('only the options that matter for the format are shown', () => {
  const keys = values => visibleOptions(formatConverter, specValues(formatConverter, values)).map(o => o.key)
  assert.deepEqual(keys({ format: 'png' }), ['format'])
  assert.deepEqual(keys({ format: 'jpeg' }), ['format', 'quality', 'background'])
  assert.deepEqual(keys({ format: 'webp' }), ['format', 'quality'])
})

test('each format pair has its target fixed and accepts its source format', () => {
  for (const [name, [format, mime]] of Object.entries(PAIRS)) {
    const spec = convert[name]
    assert.equal(spec.fixed.format, format, name)
    assert.ok(spec.accept.includes(mime), name)
    assert.equal(spec.output.type(specValues(spec)), FORMATS[format].type, name)
    const keys = visibleOptions(spec).map(o => o.key)
    assert.deepEqual(keys, format === 'png' ? [] : format === 'jpeg' ? ['quality', 'background'] : ['quality'], name)
    assert.ok(Array.isArray(spec.notes) && spec.notes.length >= 2)
  }
  assert.match(convert.avifToJpg.notes[0], /Chrome, Edge and Firefox/)
  assert.match(convert.gifToPng.notes[0], /first frame/)
  // The batch converter and every page whose source can be animated say that only the first
  // frame is kept; JPG and BMP cannot be animated, so their pages do not.
  assert.ok(formatConverter.notes.some(n => /GIF, PNG \(APNG\), WebP and AVIF.*first frame/.test(n)))
  for (const name of ['pngToJpg', 'pngToWebp', 'webpToJpg', 'webpToPng', 'avifToJpg', 'avifToPng', 'gifToPng']) {
    assert.equal(convert[name].notes.filter(n => /first frame/.test(n)).length, 1, name)
  }
  assert.match(convert.webpToPng.notes[0], /animated WebP/)
  for (const name of ['jpgToPng', 'jpgToWebp', 'bmpToPng']) assert.ok(!convert[name].notes.some(n => /first frame/.test(n)), name)
})
