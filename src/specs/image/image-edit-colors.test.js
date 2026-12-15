import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  dominantColors, exactColors, orderColors, exportPalette, paletteImage, paletteName, colorReport, extractColors,
  colorExtractor, imagePalette, EXPORT_FORMATS,
} from './image-edit-colors.js'
import { specValues, visibleOptions } from '../util.js'
import { paint } from './image-edit-fixtures.js'

// 60% red, 30% blue, 10% white; one column fully transparent (ignored).
const flag = () => paint(11, 10, x => (x === 10 ? [0, 255, 0, 0] : x < 6 ? [220, 20, 60, 255] : x < 9 ? [30, 60, 200, 255] : [255, 255, 255, 255]))
const rgb = c => [c.r, c.g, c.b]

test('main colours and their shares, skipping transparent pixels', () => {
  const { colors, total } = dominantColors(flag(), 3)
  assert.equal(total, 100)
  assert.deepEqual(colors.map(rgb), [[220, 20, 60], [30, 60, 200], [255, 255, 255]])
  assert.deepEqual(colors.map(c => Math.round(c.share * 100)), [60, 30, 10])
  assert.deepEqual(dominantColors(paint(2, 2, () => [1, 2, 3, 0]), 4), { colors: [], total: 0 })
})

test('exact colours count pixel values', () => {
  const { colors, total, distinct } = exactColors(flag(), 2)
  assert.equal(total, 100)
  assert.equal(distinct, 3)
  assert.deepEqual(colors.map(rgb), [[220, 20, 60], [30, 60, 200]])
  assert.deepEqual(colors.map(c => c.share), [0.6, 0.3])
})

test('exact colours: ties go to the lower colour value, counts are exact on a bigger picture', () => {
  // Two pixels each of #000009 and #000003, one of #050505: the tie is broken by value.
  const tie = paint(5, 1, x => [[0, 0, 9, 255], [0, 0, 3, 255], [5, 5, 5, 255], [0, 0, 9, 255], [0, 0, 3, 255]][x])
  assert.deepEqual(exactColors(tie, 2).colors.map(rgb), [[0, 0, 3], [0, 0, 9]])
  assert.deepEqual(exactColors(tie, 1).colors.map(rgb), [[0, 0, 3]])
  assert.deepEqual(exactColors(tie, 8).colors.map(c => c.weight), [2, 2, 1])
  // 300 × 200: a quarter orange, three quarters a 256-step grey ramp, every tenth row see-through.
  const big = paint(300, 200, (x, y) => (y % 10 === 0 ? [1, 2, 3, 0] : x < 75 ? [255, 128, 0, 255] : [x % 256, x % 256, x % 256, 255]))
  const out = exactColors(big, 3)
  assert.equal(out.total, 300 * 180)
  assert.deepEqual(rgb(out.colors[0]), [255, 128, 0])
  assert.equal(out.colors[0].weight, 75 * 180)
  assert.equal(out.distinct, 1 + 225) // orange plus greys 75…255 and 0…43 (x = 256…299)
})

test('orders: most common, light to dark, around the wheel with greys first', () => {
  const colors = [
    { r: 30, g: 60, b: 200, share: 0.3 }, { r: 255, g: 255, b: 255, share: 0.1 },
    { r: 220, g: 20, b: 60, share: 0.5 }, { r: 40, g: 40, b: 40, share: 0.1 },
  ]
  assert.deepEqual(orderColors(colors, 'share').map(c => c.share), [0.5, 0.3, 0.1, 0.1])
  assert.deepEqual(orderColors(colors, 'light').map(rgb), [[255, 255, 255], [220, 20, 60], [30, 60, 200], [40, 40, 40]])
  assert.deepEqual(orderColors(colors, 'hue').map(rgb), [[255, 255, 255], [40, 40, 40], [220, 20, 60], [30, 60, 200]])
  assert.equal(orderColors(colors, 'hue')[0].lch, undefined) // no helper fields leak out
})

test('code in every export format', () => {
  const colors = [{ r: 255, g: 0, b: 0, share: 0.75 }, { r: 0, g: 128, b: 255, share: 0.25 }]
  assert.equal(exportPalette(colors, 'hex'), '#ff0000\n#0080ff')
  assert.equal(exportPalette(colors, 'rgb'), 'rgb(255, 0, 0)\nrgb(0, 128, 255)')
  assert.equal(exportPalette(colors, 'css', 'sunset'), ':root {\n  --sunset-1: #ff0000;\n  --sunset-2: #0080ff;\n}')
  assert.equal(exportPalette(colors, 'scss', 'sunset'), '$sunset-1: #ff0000;\n$sunset-2: #0080ff;')
  assert.equal(exportPalette(colors, 'tailwind', 'sunset'), '@theme {\n  --color-sunset-1: #ff0000;\n  --color-sunset-2: #0080ff;\n}')
  assert.deepEqual(JSON.parse(exportPalette(colors, 'json')), [{ hex: '#ff0000', rgb: [255, 0, 0], share: 75 }, { hex: '#0080ff', rgb: [0, 128, 255], share: 25 }])
  assert.equal(exportPalette(colors, 'gpl', 'sunset'), 'GIMP Palette\nName: sunset\nColumns: 2\n#\n255   0   0\tsunset-1 #ff0000\n  0 128 255\tsunset-2 #0080ff')
  assert.equal(new Set(EXPORT_FORMATS.map(f => f.value)).size, EXPORT_FORMATS.length)
})

test('names from phone photos that start with a digit still make valid SCSS variables', () => {
  const colors = [{ r: 255, g: 0, b: 0, share: 1 }]
  const name = paletteName('20240501_093012.jpg')
  assert.equal(name, '20240501-093012')
  assert.equal(exportPalette(colors, 'scss', name), '$palette-20240501-093012-1: #ff0000;')
  assert.equal(exportPalette(colors, 'css', name), ':root {\n  --palette-20240501-093012-1: #ff0000;\n}')
  assert.equal(exportPalette(colors, 'scss', 'sunset'), '$sunset-1: #ff0000;')
  // The report's file name keeps the plain name.
  assert.equal(colorReport(flag(), specValues(colorExtractor, { format: 'scss' }), '20240501_093012.jpg').textFilename, '20240501-093012-palette.scss')
})

test('names and swatches', () => {
  assert.equal(paletteName('My Photo.final.JPG'), 'my-photo-final')
  assert.equal(paletteName('???.png'), 'palette')
  const strip = paletteImage([{ r: 1, g: 2, b: 3 }, { r: 9, g: 8, b: 7 }], 4)
  assert.deepEqual([strip.width, strip.height], [8, 4])
  assert.deepEqual([...strip.data.slice(0, 4)], [1, 2, 3, 255])
  assert.deepEqual([...strip.data.slice((3 * 8 + 7) * 4, (3 * 8 + 7) * 4 + 4)], [9, 8, 7, 255])
})

test('the report: stats, table, code and notes', () => {
  const report = colorReport(flag(), specValues(colorExtractor, { count: 3 }), 'Flag.png')
  assert.deepEqual(report.stats.map(s => s.value), ['3', '#dc143c', '100'])
  assert.deepEqual(report.table.rows[0], ['1', '#dc143c', 'rgb(220, 20, 60)', report.table.rows[0][3], '60%', 'crimson'])
  assert.match(report.table.rows[0][3], /^hsl\(/)
  assert.equal(report.text, '#dc143c\n#1e3cc8\n#ffffff')
  assert.equal(report.textFilename, 'flag-palette.txt')
  const many = colorReport(flag(), specValues(colorExtractor, { count: 8 }), 'flag.png')
  assert.match(many.note, /only has 3 distinct colours/)
  const clear = colorReport(paint(2, 2, () => [0, 0, 0, 0]), specValues(colorExtractor))
  assert.match(clear.error, /fully transparent/)
})

test('run(): decodes small for main colours, larger for exact ones, and adds a swatch PNG', async () => {
  const asked = []
  const codec = {
    decode: async (file, limits) => { asked.push(limits); return { canvas: {}, width: 11, height: 10, originalWidth: 11, originalHeight: 10 } },
    pixels: () => flag(),
    fromPixels: pixels => ({ pixels }),
    encode: async (canvas, type) => new Blob([new Uint8Array(canvas.pixels.width)], { type }),
  }
  const file = new File(['x'], 'flag.png', { type: 'image/png' })
  const out = await extractColors([file], specValues(imagePalette, { count: 3 }), { codec })
  assert.deepEqual(asked[0], { maxSide: 400 })
  assert.equal(out.outputs[0].name, 'flag-palette.png')
  assert.equal(out.outputs[0].type, 'image/png')
  assert.equal(out.outputs[0].data.size, 3 * 120) // three 120-pixel swatches wide
  assert.equal(out.textFilename, 'flag-palette.css')
  await extractColors([file], specValues(colorExtractor, { method: 'exact' }), { codec })
  assert.deepEqual(asked[1], { maxPixels: 4_000_000 })
  assert.deepEqual(await extractColors([], specValues(colorExtractor), { codec }), { error: 'Add an image.' })
})

test('the palette page fixes main colours and starts with six, in hue order, as CSS', () => {
  const values = specValues(imagePalette)
  assert.equal(values.method, 'dominant')
  assert.deepEqual([values.count, values.order, values.format], [6, 'hue', 'css'])
  assert.deepEqual(visibleOptions(imagePalette).map(o => o.key), ['count', 'order', 'format'])
  assert.equal(colorExtractor.auto, true)
})
