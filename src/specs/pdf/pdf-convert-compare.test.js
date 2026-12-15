import { test } from 'node:test'
import assert from 'node:assert/strict'
import { textUnits, compareTexts, diffPixels, changedLabel } from './pdf-convert-compare.js'
import { readPdfText } from './pdf-convert-text.js'
import { useNodeEngines, textPdf } from './pdf-convert-fixtures.js'

useNodeEngines()

test('two versions of a PDF: changes are found with their pages, and line wrapping is ignored', async () => {
  const before = await textPdf([
    'Terms of service\n\nYou may cancel at any time\nwithin thirty days.\n\nFees are paid monthly.',
    'Contact us by post.',
  ])
  const after = await textPdf([
    'Terms of service\n\nYou may cancel at any time within\nthirty days.\n\nFees are paid yearly.',
    'Contact us by post.\n\nA new final clause.',
  ])
  const a = textUnits((await readPdfText(before)).pages)
  const b = textUnits((await readPdfText(after)).pages)
  assert.deepEqual(a.map(u => `${u.page}:${u.text}`), ['1:Terms of service', '1:You may cancel at any time within thirty days.', '1:Fees are paid monthly.', '2:Contact us by post.'])
  const result = compareTexts(a, b)
  assert.equal(result.stats.identical, false)
  const changed = result.rows.filter(r => r.type !== 'same' && r.type !== 'skip')
  assert.deepEqual(changed.map(r => `${r.type}:${r.oldPage ?? '-'}/${r.newPage ?? '-'}:${r.text}`), [
    'removed:1/-:Fees are paid monthly.',
    'added:-/1:Fees are paid yearly.',
    'added:-/2:A new final clause.',
  ])
  // Word-level parts mark only the changed word.
  assert.deepEqual(changed[0].parts.filter(p => p.changed).map(p => p.value.trim()), ['monthly'])
  assert.deepEqual(result.changedPages, { old: [1], new: [1, 2] })
  // By lines, the different wrapping shows as changes.
  const byLines = compareTexts(textUnits((await readPdfText(before)).pages, 'lines'), textUnits((await readPdfText(after)).pages, 'lines'))
  assert.ok(byLines.stats.removed > result.stats.removed)
})

test('identical texts and ignoring case', () => {
  const units = [{ text: 'Hello World', page: 1 }]
  assert.equal(compareTexts(units, [{ text: 'Hello World', page: 1 }]).stats.identical, true)
  assert.equal(compareTexts(units, [{ text: 'hello world', page: 1 }]).stats.identical, false)
  assert.equal(compareTexts(units, [{ text: 'hello world', page: 1 }], { ignoreCase: true }).stats.identical, true)
  assert.equal(compareTexts([], []).stats.identical, true)
})

test('pixel differences: count, bounds and the highlight picture', () => {
  const make = (w, h, fill) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(fill) })
  const a = make(4, 3, 255)
  const b = make(4, 3, 255)
  // Change two pixels: (1,0) a lot, (3,2) a lot; (0,1) only slightly (antialiasing).
  b.data.set([0, 0, 0, 255], (0 * 4 + 1) * 4)
  b.data.set([200, 0, 0, 255], (2 * 4 + 3) * 4)
  b.data.set([240, 240, 240, 255], (1 * 4 + 0) * 4)
  const d = diffPixels(a, b)
  assert.equal(d.changed, 2)
  assert.equal(d.total, 12)
  assert.deepEqual(d.bounds, { x: 1, y: 0, width: 3, height: 3 })
  assert.deepEqual([...d.image.subarray(4, 8)], [229, 50, 45, 255])
  assert.ok(d.image[0] > 240, 'unchanged pixels are faded')
  assert.equal(diffPixels(a, make(4, 3, 255)).bounds, null)
  assert.throws(() => diffPixels(a, make(2, 2, 255)), /same size/)
})

test('changed labels', () => {
  assert.equal(changedLabel(0), 'No change')
  assert.equal(changedLabel(0.0004), 'Under 0.1%')
  assert.equal(changedLabel(0.0234), '2.3%')
  assert.equal(changedLabel(0.5), '50%')
})
