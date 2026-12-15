import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFDict, PDFArray } from 'pdf-lib'
import {
  itemsForSource, blankItem, moveItems, moveItemsTo, nudgeItem, rotateItems, removeItems, duplicateItems, insertItem, reverseItems,
  originalOrder, orderFromText, imagePageSize, buildPlanPdf, planSummary, jpegOrientation,
} from './pdf-pages-plan.js'
import { makePdf, pageLabels, pageSizes, bytesInclude } from './pdf-pages-fixtures.js'

const cards = n => Array.from({ length: n }, (_, i) => ({ id: 'abcdefgh'[i], source: 0, page: i, rotate: 0 }))
const order = items => items.map(it => it.id).join('')
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('moving cards', () => {
  assert.equal(order(moveItems(cards(5), ['b', 'd'], 0)), 'bdace')
  assert.equal(order(moveItems(cards(5), ['b', 'd'], 5)), 'acebd')
  assert.equal(order(moveItems(cards(5), ['b', 'd'], 3)), 'acbde', 'dropped before the card that was third')
  assert.equal(order(moveItems(cards(5), new Set(['e']), 0)), 'eabcd')
  assert.equal(order(moveItems(cards(5), ['a'], 2)), 'bacde')
  const same = cards(3)
  assert.equal(moveItems(same, [], 1), same)
  assert.equal(order(moveItemsTo(cards(5), ['b', 'd'], 0)), 'bdace')
  assert.equal(order(moveItemsTo(cards(5), ['a', 'b'], 2)), 'cdabe', 'the first moved card lands at position 3')
  assert.equal(order(moveItemsTo(cards(5), ['a'], Infinity)), 'bcdea')
  assert.equal(order(moveItemsTo(cards(5), ['e'], -3)), 'eabcd')
  assert.equal(order(nudgeItem(cards(3), 'a', 1)), 'bac')
  assert.equal(order(nudgeItem(cards(3), 'a', -1)), 'abc')
  assert.equal(order(nudgeItem(cards(3), 'c', 1)), 'abc')
})

test('rotating, deleting, duplicating and inserting cards', () => {
  let items = rotateItems(cards(3), ['b'], 90)
  assert.deepEqual(items.map(it => it.rotate), [0, 90, 0])
  items = rotateItems(items, ['b'], 270)
  assert.equal(items[1].rotate, 0)
  assert.equal(rotateItems(cards(1), ['a'], -90)[0].rotate, 270)
  assert.equal(order(removeItems(cards(4), ['a', 'c'])), 'bd')
  const doubled = duplicateItems(cards(3), ['b'])
  assert.equal(doubled.length, 4)
  assert.equal(doubled[2].page, 1)
  assert.notEqual(doubled[2].id, 'b')
  const blank = blankItem([100, 200])
  assert.deepEqual([blank.blank, blank.width, blank.height, blank.rotate], [true, 100, 200, 0])
  assert.equal(insertItem(cards(2), blank, 1)[1], blank)
  assert.equal(insertItem(cards(2), blank)[2], blank)
  assert.equal(insertItem(cards(2), blank, -5)[0], blank)
  const fresh = itemsForSource(2, 3)
  assert.deepEqual(fresh.map(it => [it.source, it.page]), [[2, 0], [2, 1], [2, 2]])
  assert.equal(new Set(fresh.map(it => it.id)).size, 3)
})

test('reversing, restoring and typing an order', () => {
  assert.equal(order(reverseItems(cards(4))), 'dcba')
  assert.equal(order(reverseItems(cards(5), ['a', 'c', 'e'])), 'ebcda', 'only the chosen cards swap places')
  assert.equal(order(reverseItems(cards(3), ['b'])), 'cba', 'one chosen card reverses everything')
  const shuffled = [{ id: 'x', blank: true }, { id: 'c', source: 1, page: 0 }, { id: 'b', source: 0, page: 1 }, { id: 'a', source: 0, page: 0 }]
  assert.equal(order(originalOrder(shuffled)), 'abcx')
  const typed = orderFromText(cards(4), '3, 1')
  assert.equal(order(typed.items), 'cabd')
  assert.equal(typed.left, 2)
  assert.equal(order(orderFromText(cards(4), '2, 2, 4-3').items), 'bdca')
  assert.equal(orderFromText(cards(4), '9').error, 'There is no page 9: there are 4 pages.')
  assert.match(orderFromText(cards(4), '').error, /Enter the pages/)
})

test('JPEG orientation from EXIF, in both byte orders, and files without it', () => {
  // SOI, a JFIF APP0, then an APP1 Exif segment whose first IFD has an Orientation entry.
  const jfif = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]
  const exif = (little, orientation, extraEntryFirst = false) => {
    const u16 = v => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff])
    const u32 = v => (little ? [...u16(v & 0xffff), ...u16(v >>> 16)] : [...u16(v >>> 16), ...u16(v & 0xffff)])
    const entry = (tag, value) => [...u16(tag), ...u16(3), ...u32(1), ...u16(value), 0, 0]
    const entries = extraEntryFirst ? [entry(0x010f, 7), entry(0x0112, orientation)] : [entry(0x0112, orientation)]
    const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(entries.length), ...entries.flat(), ...u32(0)]
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
    return [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]
  }
  const jpeg = (...segments) => new Uint8Array([0xff, 0xd8, ...segments.flat(), 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9])
  assert.equal(jpegOrientation(jpeg(jfif, exif(true, 6))), 6, 'Intel byte order, turned a quarter')
  assert.equal(jpegOrientation(jpeg(exif(false, 3))), 3, 'Motorola byte order, upside down')
  assert.equal(jpegOrientation(jpeg(jfif, exif(false, 8, true))), 8, 'the orientation entry is not the first')
  assert.equal(jpegOrientation(jpeg(jfif, exif(true, 1))), 1)
  assert.equal(jpegOrientation(jpeg(jfif)), 1, 'no EXIF')
  assert.equal(jpegOrientation(jpeg(exif(true, 42))), 1, 'a value out of range is ignored')
  assert.equal(jpegOrientation(PNG_1X1), 1, 'not a JPEG')
  assert.equal(jpegOrientation(jpeg(jfif, exif(true, 6)).slice(0, 30)), 1, 'cut short')
  assert.equal(jpegOrientation(new Uint8Array(0)), 1)
})

test('image pages and summaries', () => {
  assert.deepEqual(imagePageSize(2000, 1000), [841.89, 595.28])
  assert.deepEqual(imagePageSize(100, 200), [595.28, 841.89])
  assert.equal(planSummary(cards(3), [{}]), '3 pages')
  assert.equal(planSummary([...cards(2), { id: 'z', source: 1, page: 0 }, { id: 'y', blank: true }], [{}, {}]), '4 pages from 2 files (1 blank page)')
})

test('building a PDF from a plan: two PDFs, a turned page, a blank page and a picture', async () => {
  const a = await makePdf([{ label: 'A1' }, { label: 'A2' }, { label: 'A3', marker: 'A3-CONTENT' }], { outline: [1] })
  const b = await makePdf([{ label: 'B1', width: 200, height: 250 }, { label: 'B2' }])
  const sources = [
    { kind: 'pdf', bytes: a, name: 'a.pdf' },
    { kind: 'pdf', bytes: b, name: 'b.pdf' },
    { kind: 'image', bytes: PNG_1X1, type: 'image/png', name: 'dot.png' },
  ]
  const items = [
    { id: '1', source: 1, page: 0, rotate: 0 },
    { id: '2', source: 0, page: 1, rotate: 90 },
    { id: '3', blank: true, width: 300, height: 300, rotate: 0 },
    { id: '4', source: 2, page: 0, rotate: 0 },
    { id: '5', source: 0, page: 0, rotate: 0 },
  ]
  const seen = []
  const out = await buildPlanPdf(sources, items, { progress: f => seen.push(f) })
  assert.deepEqual(await pageLabels(out), [['B1'], ['A2'], [], [], ['A1']])
  assert.deepEqual(await pageSizes(out), [[200, 250], [300, 400], [300, 300], [595.28, 841.89], [300, 400]])
  assert.equal(bytesInclude(out, 'A3-CONTENT'), false, 'the page left out of the plan is gone')
  const doc = await PDFDocument.load(out)
  assert.deepEqual(doc.getPages().map(p => p.getRotation().angle), [0, 90, 0, 0, 0])
  const bookmark = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict).lookup(PDFName.of('First'), PDFDict)
  assert.equal(bookmark.lookup(PDFName.of('Dest'), PDFArray).get(0), doc.getPage(1).ref, "a.pdf's bookmark still points at its page 2")
  const xobjects = doc.getPage(3).node.Resources().lookup(PDFName.of('XObject'), PDFDict)
  assert.equal(xobjects.keys().length, 1, 'the picture is drawn on its page')
  assert.ok(seen.length && seen.every(f => f >= 0 && f <= 1))
})

test('building a plan where a copied page is turned and the original is not', async () => {
  const sources = [{ kind: 'pdf', bytes: await makePdf([{ label: 'A1' }]), name: 'a.pdf' }]
  const out = await buildPlanPdf(sources, [{ id: '1', source: 0, page: 0, rotate: 90 }, { id: '2', source: 0, page: 0, rotate: 0 }])
  assert.deepEqual((await PDFDocument.load(out)).getPages().map(p => p.getRotation().angle), [90, 0])
  assert.deepEqual(await pageLabels(out), [['A1'], ['A1']])
})

test('building from pictures and blank pages only, and refusing an empty plan', async () => {
  const out = await buildPlanPdf([{ kind: 'image', bytes: PNG_1X1, type: 'image/png', name: 'dot.png' }], [{ id: '1', source: 0, page: 0, rotate: 0 }, blankItem([100, 100])])
  assert.deepEqual(await pageSizes(out), [[595.28, 841.89], [100, 100]])
  await assert.rejects(buildPlanPdf([], []), /no pages to save/)
  await assert.rejects(buildPlanPdf([{ kind: 'image', bytes: new Uint8Array([1, 2, 3]), type: 'image/png', name: 'bad.png' }], [{ id: '1', source: 0, page: 0 }]), /could not be read/)
  // A PNG saved as .jpg is read by its bytes, not its name.
  const renamed = await buildPlanPdf([{ kind: 'image', bytes: PNG_1X1, type: 'image/jpeg', name: 'dot.jpg' }], [{ id: '1', source: 0, page: 0, rotate: 0 }])
  assert.deepEqual(await pageSizes(renamed), [[595.28, 841.89]])
})
