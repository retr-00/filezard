import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib'
import { specValues } from '../util.js'
import { croppedBox, targetSize, resizePlan, marginPlan, cropPdf, resizePdf, addMargins } from './pdf-pages-boxes.js'
import { pageFrame } from './pdf-pages-util.js'
import { makePdf, pdfFile, pageTexts, pageSizes } from './pdf-pages-fixtures.js'

const near = (actual, expected, tolerance = 0.05) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)
const MM10 = 720 / 25.4
const frameOf = (rotation, box = [0, 0, 300, 400]) => {
  const [x0, y0, x1, y1] = box
  const turned = rotation % 180 !== 0
  return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0, rotation, displayWidth: turned ? y1 - y0 : x1 - x0, displayHeight: turned ? x1 - x0 : y1 - y0 }
}
const frames = async bytes => (await PDFDocument.load(bytes)).getPages().map(pageFrame)

test('crop boxes follow the displayed sides', () => {
  const m = { top: 10, bottom: 0, left: 5, right: 0 }
  assert.deepEqual(croppedBox(frameOf(0), m), { x: 5, y: 0, width: 295, height: 390 })
  assert.deepEqual(croppedBox(frameOf(90), m), { x: 10, y: 5, width: 290, height: 395 }, 'the displayed top of a page turned 90 degrees is its PDF left edge')
  assert.deepEqual(croppedBox(frameOf(180), m), { x: 0, y: 10, width: 295, height: 390 })
  assert.deepEqual(croppedBox(frameOf(270), m), { x: 0, y: 0, width: 290, height: 395 })
})

test('crop PDF: sets the crop box on the chosen pages', async () => {
  const input = await makePdf([{}, { rotate: 90 }])
  const result = await cropPdf.run([pdfFile(input, 'scan.pdf')], specValues(cropPdf, { top: 10, bottom: 0, left: 0, right: 5, unit: 'pt' }))
  assert.equal(result.outputs[0].name, 'scan-cropped.pdf')
  const [first, second] = await frames(result.outputs[0].data)
  assert.deepEqual([first.x0, first.y0, first.x1, first.y1], [0, 0, 295, 390])
  assert.deepEqual([second.displayWidth, second.displayHeight], [395, 290], 'the turned page loses 10 pt at its displayed top and 5 pt at its displayed right')
  assert.equal(result.stats[0].value, '2')
  assert.equal(result.stats[1].value, '295 × 390 pt')

  const onlyFirst = await cropPdf.run([pdfFile(input)], specValues(cropPdf, { scope: 'first' }))
  const [a, b] = await frames(onlyFirst.outputs[0].data)
  near(a.height, 400 - 2 * MM10)
  assert.equal(b.height, 400, 'the second page is untouched')

  assert.match((await cropPdf.run([pdfFile(input)], specValues(cropPdf, { top: 200 }))).error, /cuts away all of page 1, which is 105\.8 × 141\.1 mm/)
  assert.match((await cropPdf.run([pdfFile(input)], specValues(cropPdf, { top: 0, bottom: 0, left: 0, right: 0 }))).error, /at least one side/)
})

test('resize plans', () => {
  assert.deepEqual(targetSize([612, 792], 'match', frameOf(0)), [612, 792])
  assert.deepEqual(targetSize([612, 792], 'match', frameOf(90)), [792, 612], 'a page shown in landscape stays landscape')
  assert.deepEqual(targetSize([612, 792], 'landscape', frameOf(0)), [792, 612])
  const a4ToLetter = resizePlan(frameOf(0, [0, 0, 595.28, 841.89]), [612, 792])
  near(a4ToLetter.s, 0.94074, 0.0001)
  near(a4ToLetter.tx, 26.0, 0.1)
  assert.equal(a4ToLetter.ty, 0)
  const turned = resizePlan(frameOf(90), [841.89, 595.28])
  assert.deepEqual([turned.width, turned.height], [595.28, 841.89], 'the PDF box of a turned page stays portrait')
  const keep = resizePlan(frameOf(0, [10, 20, 310, 420]), [600, 800], false)
  assert.deepEqual(keep, { width: 600, height: 800, s: 1, tx: 140, ty: 180 })
})

test('resize PDF: content is scaled, centred and links move with it', async () => {
  const input = await makePdf([{ label: 'Hello' }], { links: [{ from: 0, to: 0 }] })
  const result = await resizePdf.run([pdfFile(input, 'a.pdf')], specValues(resizePdf))
  assert.equal(result.outputs[0].name, 'a-resized.pdf')
  assert.deepEqual(await pageSizes(result.outputs[0].data), [[595.28, 841.89]])
  const [[hello]] = await pageTexts(result.outputs[0].data)
  // s = 595.28 / 300; the 400 pt height becomes 793.71, centred with 24.09 pt above and below.
  near(hello.x, 19.84, 0.1)
  near(hello.y, 841.89 - (24.09 + 370 * (595.28 / 300)), 0.1)
  const doc = await PDFDocument.load(result.outputs[0].data)
  const rect = doc.getPage(0).node.Annots().lookup(0, PDFDict).lookup(PDFName.of('Rect')).asArray().map(n => n.asNumber())
  const s = 595.28 / 300
  rect.forEach((v, i) => near(v, [10, 10, 110, 40][i] * s + (i % 2 ? 24.09 : 0), 0.1))

  const kept = await resizePdf.run([pdfFile(input)], specValues(resizePdf, { scaling: 'none' }))
  const [[same]] = await pageTexts(kept.outputs[0].data)
  near(same.x, 157.64, 0.1)
  near(same.y, 841.89 - (220.95 + 370), 0.1)

  const custom = await resizePdf.run([pdfFile(input)], specValues(resizePdf, { size: 'custom', width: 4, height: 6, unit: 'in' }))
  assert.deepEqual(await pageSizes(custom.outputs[0].data), [[288, 432]])
  assert.equal(custom.stats[1].value, '4 × 6 in')
  assert.match((await resizePdf.run([pdfFile(input)], specValues(resizePdf, { size: 'custom', width: 2, height: 2, unit: 'mm' }))).error, /too small/)
  assert.match((await resizePdf.run([pdfFile(input)], specValues(resizePdf, { size: 'custom', width: 300, height: 10, unit: 'in' }))).error, /too large/)
})

test('resize PDF: turned pages keep their displayed orientation', async () => {
  const result = await resizePdf.run([pdfFile(await makePdf([{ rotate: 90 }]))], specValues(resizePdf, { size: 'letter' }))
  const [frame] = await frames(result.outputs[0].data)
  assert.deepEqual([frame.displayWidth, frame.displayHeight, frame.rotation], [792, 612, 90])
})

test('margin plans', () => {
  const grow = marginPlan(frameOf(0), { top: 10, bottom: 20, left: 30, right: 40 })
  assert.deepEqual(grow, { box: { x: -30, y: -20, width: 370, height: 430 }, s: 1, tx: 0, ty: 0 })
  const turned = marginPlan(frameOf(90), { top: 10, bottom: 20, left: 30, right: 40 })
  assert.deepEqual(turned.box, { x: -10, y: -30, width: 330, height: 470 }, 'the displayed top of a turned page is its PDF left edge')
  const shrink = marginPlan(frameOf(0), { top: 50, bottom: 50, left: 0, right: 0 }, 'shrink')
  assert.deepEqual([shrink.s, shrink.tx, shrink.ty], [0.75, 37.5, 50])
  assert.equal(marginPlan(frameOf(0), { top: 300, bottom: 300, left: 0, right: 0 }, 'shrink'), null)
  assert.equal(marginPlan(frameOf(0), { top: 0, bottom: 0, left: 20000, right: 0 }), null)
})

test('add margins: bigger pages, mirrored margins, or shrunk content', async () => {
  const input = await makePdf([{ label: 'One' }, { label: 'Two' }, { label: 'Three' }])
  const grown = await addMargins.run([pdfFile(input, 'b.pdf')], specValues(addMargins, { top: 10, bottom: 10, left: 10, right: 10 }))
  assert.equal(grown.outputs[0].name, 'b-margins.pdf')
  const [first] = await frames(grown.outputs[0].data)
  near(first.width, 300 + 2 * MM10)
  near(first.x0, -MM10)
  const [[one]] = await pageTexts(grown.outputs[0].data)
  near(one.x, 10 + MM10, 0.1)

  const mirrored = await addMargins.run([pdfFile(input)], specValues(addMargins, { top: 0, bottom: 0, left: 20, right: 5, mirror: true }))
  const [odd, even] = await frames(mirrored.outputs[0].data)
  near(odd.x0, -2 * MM10)
  near(odd.x1, 300 + MM10 / 2)
  near(even.x0, -MM10 / 2)
  near(even.x1, 300 + 2 * MM10)

  const shrunk = await addMargins.run([pdfFile(input)], specValues(addMargins, { mode: 'shrink', top: 10, bottom: 10, left: 10, right: 10, scope: 'odd' }))
  assert.deepEqual(await pageSizes(shrunk.outputs[0].data), [[300, 400], [300, 400], [300, 400]])
  const texts = await pageTexts(shrunk.outputs[0].data)
  const s = (300 - 2 * MM10) / 300
  near(texts[0][0].x, MM10 + 10 * s, 0.1)
  near(texts[0][0].y, 400 - (MM10 + (400 - 2 * MM10 - 400 * s) / 2 + 370 * s), 0.1)
  near(texts[1][0].x, 10, 0.1)
  assert.equal(shrunk.note, '1 page left as it was.')

  assert.match((await addMargins.run([pdfFile(input)], specValues(addMargins, { mode: 'shrink', top: 100, bottom: 100 }))).error, /no room on page 1/)
  assert.match((await addMargins.run([pdfFile(input)], specValues(addMargins, { top: 0, bottom: 0, left: 0, right: 0 }))).error, /at least one side/)
})
