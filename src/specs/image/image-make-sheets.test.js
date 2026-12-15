import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contactLayout, fitInCell, contactSheet, spriteLayout, spriteNames, cssPrefix, spriteCss, spriteJson, spriteSheet } from './image-make-sheets.js'
import { specValues } from '../util.js'

test('contact sheet: cells in rows with labels under them', () => {
  const L = contactLayout(10, specValues(contactSheet, { columns: 4, cellSize: 100, gap: 10 }))
  assert.equal(L.sheets.length, 1)
  const sheet = L.sheets[0]
  assert.equal(sheet.width, 450)
  assert.equal(sheet.height, 10 + 3 * 128)
  assert.deepEqual(sheet.cells[5], { index: 5, x: 120, y: 138, w: 100, h: 100, labelY: 242 })
  const titled = contactLayout(2, specValues(contactSheet, { columns: 2, cellSize: 200, title: 'Trip', labels: 'none' }))
  assert.equal(titled.titleH, Math.round(20 * 1.8))
  assert.equal(titled.sheets[0].cells[0].y, 16 + 36)
})

test('contact sheet: pages by rows, and automatic pages when too tall', () => {
  const paged = contactLayout(10, specValues(contactSheet, { columns: 4, rowsPerSheet: 2 }))
  assert.deepEqual(paged.sheets.map(s => s.cells.length), [8, 2])
  assert.equal(paged.sheets[1].cells[0].index, 8)
  assert.equal(paged.autoSplit, false)
  const huge = contactLayout(100, specValues(contactSheet, { columns: 4, cellSize: 2000, cell: 'portrait', labels: 'none' }))
  // Sheets 8080 px wide hold 4 rows of 2683 px (10,748 px tall, 87 megapixels): 16 photos a sheet.
  assert.equal(huge.sheets.length, 7)
  assert.deepEqual(huge.sheets.map(s => s.cells.length), [16, 16, 16, 16, 16, 16, 4])
  assert.ok(huge.autoSplit)
  assert.equal(huge.fitRows, 4)
  assert.ok(huge.sheets.every(s => s.height <= 16384 && s.width * s.height <= 100_000_000))
  // Asking for more rows than fit is overruled, and said so.
  const asked = contactLayout(100, specValues(contactSheet, { columns: 4, cellSize: 2000, cell: 'portrait', labels: 'none', rowsPerSheet: 10 }))
  assert.equal(asked.sheets[0].cells.length, 16)
  assert.ok(asked.autoSplit)
})

test('pictures fit whole or cropped in their cell', () => {
  const cell = { x: 0, y: 0, w: 100, h: 100 }
  assert.deepEqual(fitInCell(200, 100, cell, 'contain'), { src: { x: 0, y: 0, w: 200, h: 100 }, dst: { x: 0, y: 25, w: 100, h: 50 } })
  assert.deepEqual(fitInCell(200, 100, cell, 'cover'), { src: { x: 50, y: 0, w: 100, h: 100 }, dst: { x: 0, y: 0, w: 100, h: 100 } })
})

const sizes = [{ width: 10, height: 10 }, { width: 20, height: 5 }, { width: 5, height: 20 }]

test('sprite grid, row and column layouts', () => {
  const grid = spriteLayout(sizes, specValues(spriteSheet))
  assert.deepEqual(grid.frames.map(f => [f.x, f.y]), [[0, 0], [22, 0], [0, 22]])
  assert.equal(grid.width, 42)
  assert.equal(grid.height, 42)
  const row = spriteLayout(sizes, specValues(spriteSheet, { layout: 'row' }))
  assert.deepEqual(row.frames.map(f => f.x), [0, 12, 34])
  assert.equal(row.width, 39)
  assert.equal(row.height, 20)
  const col = spriteLayout(sizes, specValues(spriteSheet, { layout: 'column', padding: 0 }))
  assert.deepEqual(col.frames.map(f => f.y), [0, 10, 15])
  assert.equal(col.height, 35)
  assert.equal(spriteLayout(sizes, specValues(spriteSheet, { powerOfTwo: true })).width, 64)
  assert.equal(spriteLayout(sizes, specValues(spriteSheet, { columns: 1 })).height, 64)
})

test('packed sprites never overlap and stay on the sheet', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ width: 5 + (i * 7) % 23, height: 4 + (i * 11) % 19 }))
  const L = spriteLayout(many, specValues(spriteSheet, { layout: 'packed', padding: 1 }))
  for (const f of L.frames) assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.w <= L.width && f.y + f.h <= L.height)
  for (let i = 0; i < L.frames.length; i++) {
    for (let j = i + 1; j < L.frames.length; j++) {
      const a = L.frames[i]
      const b = L.frames[j]
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
      assert.ok(apart, `${i} and ${j} overlap`)
    }
  }
  const area = many.reduce((s, m) => s + m.width * m.height, 0)
  assert.ok(L.width * L.height < area * 2.5)
  assert.deepEqual(L.frames.map(f => f.index), many.map((_, i) => i))
})

test('sprite names and CSS', () => {
  assert.deepEqual(spriteNames(['Run 01.png', 'run-01.gif', '3d.png', 'Café.png', '!!.png']), ['run-01', 'run-01-2', 'n3d', 'cafe', 'sprite'])
  assert.equal(cssPrefix('  My Icons! '), 'my-icons')
  assert.equal(cssPrefix('42'), 'sprite')
  const L = spriteLayout(sizes.slice(0, 2), specValues(spriteSheet, { layout: 'row', padding: 0 }))
  const css = spriteCss(L, ['a', 'b'], { prefix: 'icons', image: 'icons.png' })
  assert.match(css, /^\.icons \{\n {2}display: inline-block;/)
  assert.match(css, /\.icons-a \{\n {2}width: 10px;\n {2}height: 10px;\n {2}background-position: 0 0;\n\}/)
  assert.match(css, /\.icons-b \{\n {2}width: 20px;\n {2}height: 5px;\n {2}background-position: -10px 0;\n\}/)
})

test('sprite JSON lists every frame by file name', () => {
  const L = spriteLayout(sizes, specValues(spriteSheet, { layout: 'row', padding: 0 }))
  const json = JSON.parse(spriteJson(L, ['a.png', 'b.png', 'a.png'], { image: 's.png' }))
  assert.deepEqual(Object.keys(json.frames), ['a.png', 'b.png', 'a.png (2)'])
  assert.deepEqual(json.frames['b.png'].frame, { x: 10, y: 0, w: 20, h: 5 })
  assert.deepEqual(json.meta.size, { w: 35, h: 20 })
  assert.equal(json.meta.image, 's.png')
})
