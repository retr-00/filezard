import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  gs1CheckDigit, expandUpcE, completeGs1, completeUpcE, prepareBarcode, encodeBarcode, barcodeSvg, textWidth,
  barcodeGenerator, ean13Barcode, upcaBarcode, valueKey, BARCODE_FORMATS,
} from './barcode.js'
import { specValues, visibleOptions } from '../util.js'

test('GS1 check digits (hand-checked)', () => {
  // EAN-13: 5·1 + 9·3 + 0·1 + … → 83 → 7
  assert.equal(gs1CheckDigit('590123412345'), 7)
  assert.equal(gs1CheckDigit('400638133393'), 1)
  // UPC-A 0 3 6 0 0 0 2 9 1 4 5 → 58 → 2
  assert.equal(gs1CheckDigit('03600029145'), 2)
  // EAN-8 9 6 3 8 5 0 7 → 86 → 4
  assert.equal(gs1CheckDigit('9638507'), 4)
  // ITF-14 / GTIN-14
  assert.equal(gs1CheckDigit('1540014128876'), 3)
  assert.equal(gs1CheckDigit('000000000000'), 0)
  assert.throws(() => gs1CheckDigit('12a'), /digits/)
})

test('UPC-A is EAN-13 with a leading zero: same check digit', () => {
  for (const upc of ['03600029145', '01234567890', '88888888888']) {
    assert.equal(gs1CheckDigit(upc), gs1CheckDigit(`0${upc}`))
  }
})

test('GS1 numbers: check digit added, checked or explained', () => {
  assert.deepEqual(completeGs1('EAN13', '590123412345'), { value: '5901234123457', check: 7, added: true })
  assert.deepEqual(completeGs1('EAN13', '5901234123457'), { value: '5901234123457', check: 7, added: false })
  assert.deepEqual(completeGs1('EAN13', '590 1234-12345'), { value: '5901234123457', check: 7, added: true }, 'spaces and hyphens are ignored')
  assert.throws(() => completeGs1('EAN13', '5901234123458'), /should be 7, not 8/)
  assert.throws(() => completeGs1('EAN13', '59012341234'), /needs 12 digits .* You entered 11/)
  assert.throws(() => completeGs1('EAN13', '59012341234A'), /only digits/)
  assert.throws(() => completeGs1('EAN13', ''), /Enter the 12 digits/)
  assert.deepEqual(completeGs1('UPC', '03600029145'), { value: '036000291452', check: 2, added: true })
  assert.throws(() => completeGs1('UPC', '036000291453'), /UPC-A number should be 2, not 3/)
  assert.equal(completeGs1('EAN8', '9638507').value, '96385074')
  assert.equal(completeGs1('ITF14', '1540014128876').value, '15400141288763')
})

test('UPC-E expands to UPC-A by the rule of its last digit', () => {
  assert.equal(expandUpcE('123450'), '01200000345') // last digit 0–2: manufacturer x1 x2 d 0 0
  assert.equal(expandUpcE('123451'), '01210000345')
  assert.equal(expandUpcE('123453'), '01230000045') // 3: x1 x2 x3 0 0
  assert.equal(expandUpcE('123454'), '01234000005') // 4: x1 x2 x3 x4 0
  assert.equal(expandUpcE('123456'), '01234500006') // 5–9: x1–x5, product 0000d
  assert.equal(expandUpcE('654321', '1'), '16510000432')
  // 0 1 2 3 4 5 0 0 0 0 6 → 45 → 5, the well-known 01234565 ↔ 012345000065 pair.
  assert.deepEqual(completeUpcE('123456'), { value: '123456', full: '01234565', check: 5, added: true })
  assert.deepEqual(completeUpcE('01234565'), { value: '01234565', full: '01234565', check: 5, added: false })
  assert.throws(() => completeUpcE('01234566'), /should be 5, not 6/)
  assert.throws(() => completeUpcE('21234565'), /start with 0 or 1/)
  assert.throws(() => completeUpcE('1234567'), /You entered 7/)
})

test('text formats are validated in plain words', () => {
  assert.deepEqual(prepareBarcode('CODE128', 'Hello, World! 123'), { value: 'Hello, World! 123', display: 'Hello, World! 123' })
  assert.throws(() => prepareBarcode('CODE128', 'Café'), /basic Latin/)
  assert.throws(() => prepareBarcode('CODE128', ''), /Enter the text/)
  assert.equal(prepareBarcode('CODE39', 'ABC-1234 $/+%.').value, 'ABC-1234 $/+%.')
  assert.throws(() => prepareBarcode('CODE39', 'abc'), /capital letters/)
  assert.equal(prepareBarcode('ITF', '1234 5670').value, '12345670')
  assert.throws(() => prepareBarcode('ITF', '123'), /even number/)
  assert.deepEqual(prepareBarcode('codabar', 'a40156b'), { value: 'A40156B', display: '40156' })
  assert.deepEqual(prepareBarcode('codabar', '12-34'), { value: '12-34', display: '12-34' })
  assert.throws(() => prepareBarcode('codabar', 'A123'), /start and one end letter/)
  assert.throws(() => prepareBarcode('nope', '1'), /Choose a barcode type/)
})

// Reference EAN tables (GS1): L codes, R = L inverted, G = R reversed; parity by first digit.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const R = L.map(code => [...code].map(b => (b === '1' ? '0' : '1')).join(''))
const G = R.map(code => [...code].reverse().join(''))
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
function referenceEan13(number) {
  const d = [...number].map(Number)
  const left = d.slice(1, 7).map((digit, i) => (PARITY[d[0]][i] === 'L' ? L : G)[digit]).join('')
  const right = d.slice(7).map(digit => R[digit]).join('')
  return `101${left}01010${right}101`
}
const bars = encodings => encodings.filter(e => /1/.test(e.data)).map(e => e.data).join('')

test('EAN-13 and UPC-A bars match the GS1 tables', () => {
  assert.equal(bars(encodeBarcode('EAN13', '5901234123457')), referenceEan13('5901234123457'))
  assert.equal(bars(encodeBarcode('EAN13', '4006381333931')), referenceEan13('4006381333931'))
  // 95 modules: 3 + 42 + 5 + 42 + 3
  assert.equal(bars(encodeBarcode('EAN13', '5901234123457')).length, 95)
  // UPC-A 036000291452 prints the same bars as EAN-13 0036000291452.
  assert.equal(bars(encodeBarcode('UPC', '036000291452')), referenceEan13('0036000291452'))
})

test('JsBarcode agrees with our UPC-E check digit and refuses bad input', () => {
  const upce = encodeBarcode('UPCE', '123456')
  assert.equal(upce.map(e => e.text).join(''), '01234565')
  assert.throws(() => encodeBarcode('EAN13', '5901234123458'), /cannot be encoded/)
})

test('SVG layout: bars, quiet zone and text', () => {
  // The label (12 px) is wider than the bars (8 px), so the bars are centred under it.
  const svg = barcodeSvg([{ data: '1101', text: 'AB', options: { fontSize: 10 } }], { width: 2, height: 30, margin: 4, textMargin: 2 })
  assert.equal(
    svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="50" viewBox="0 0 20 50"><rect width="20" height="50" fill="#ffffff"/>' +
    '<g fill="#000000" shape-rendering="crispEdges"><rect x="6" y="4" width="4" height="30"/><rect x="12" y="4" width="2" height="30"/></g>' +
    '<g fill="#000000" font-family="monospace"><text x="10" y="46" font-size="10" text-anchor="middle">AB</text></g></svg>',
  )
  assert.equal(textWidth('12345', 20), 60)
  const noText = barcodeSvg([{ data: '101', text: 'X', options: {} }], { width: 1, height: 10, margin: 0, displayValue: false })
  assert.ok(!noText.includes('<text'))
  assert.match(noText, /width="3" height="10"/)
  assert.ok(barcodeSvg([{ data: '1', text: '<&>', options: {} }]).includes('&lt;&amp;&gt;'))
})

test('the generator renders every format from its defaults', () => {
  for (const f of BARCODE_FORMATS) {
    const out = barcodeGenerator.render(specValues(barcodeGenerator, { format: f.value }))
    assert.match(out.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+"/, f.value)
    assert.ok(out.code[0].text.length > 0)
  }
  const ean = barcodeGenerator.render(specValues(barcodeGenerator, { format: 'EAN13' }))
  assert.deepEqual(ean.code[0], { label: 'Full number (check digit 7 added)', text: '5901234123457' })
  assert.throws(() => barcodeGenerator.render(specValues(barcodeGenerator, { format: 'EAN13', [valueKey('EAN13')]: '123' })), /You entered 3/)
  assert.throws(() => barcodeGenerator.render(specValues(barcodeGenerator, { lineColor: '#ffffff', background: '#000000' })), /light bars/)
  const quiet = barcodeGenerator.render(specValues(barcodeGenerator, { quiet: 0, showText: false }))
  assert.match(quiet.svg, /<rect x="0" y="0"/, 'no margin puts the first bar at the edge')
})

test('only the chosen format shows its value field', () => {
  const keys = visibleOptions(barcodeGenerator, specValues(barcodeGenerator, { format: 'UPCE' })).map(o => o.key)
  assert.deepEqual(keys.slice(0, 2), ['format', 'value_UPCE'])
  assert.equal(keys.filter(k => k.startsWith('value_')).length, 1)
  assert.equal(visibleOptions(barcodeGenerator, specValues(barcodeGenerator, { showText: false })).some(o => o.key === 'fontSize'), false)
})

test('EAN-13 and UPC-A presets', () => {
  assert.equal(ean13Barcode.options.some(o => o.key === 'format'), false)
  assert.deepEqual(visibleOptions(ean13Barcode).map(o => o.key).slice(0, 1), ['value_EAN13'])
  assert.equal(ean13Barcode.render(specValues(ean13Barcode)).code[0].text, '5901234123457')
  assert.equal(upcaBarcode.render(specValues(upcaBarcode)).code[0].text, '036000291452')
  assert.equal(upcaBarcode.render(specValues(upcaBarcode, { value_UPC: '036000291452' })).code[0].label, 'Full number (check digit 2 checked)')
  assert.equal(upcaBarcode.filename, 'upc-a-barcode')
})

// Blank modules (bar widths) between the edges of the image and the first and last bar.
function quietModules(svg, barWidth) {
  const total = Number(svg.match(/^<svg[^>]* width="(\d+)"/)[1])
  const bars = [...svg.matchAll(/<rect x="(\d+)" y="[\d.]+" width="(\d+)"/g)].map(m => [Number(m[1]), Number(m[2])])
  const first = Math.min(...bars.map(([x]) => x))
  const end = Math.max(...bars.map(([x, w]) => x + w))
  return [first / barWidth, (total - end) / barWidth]
}

test('EAN-13 and UPC-A keep the GS1 quiet zones at the default margin, with or without the number', () => {
  assert.equal(specValues(barcodeGenerator).quiet, 11)
  // GS1 minimums in modules, [left, right]: EAN-13 11 and 7, UPC-A 9 and 9.
  const minimum = { EAN13: [11, 7], UPC: [9, 9] }
  // Default margin 11; the digit printed left of an EAN-13 adds 12 blank modules, UPC-A's outer digits 8 each.
  const expected = {
    EAN13: { text: [23, 11], noText: [11, 11] },
    UPC: { text: [19, 19], noText: [11, 11] },
  }
  for (const [format, spec] of [['EAN13', ean13Barcode], ['UPC', upcaBarcode]]) {
    for (const showText of [true, false]) {
      for (const barWidth of [1, 2, 3]) {
        const want = expected[format][showText ? 'text' : 'noText']
        const label = `${format}, number ${showText ? 'shown' : 'hidden'}, bar width ${barWidth}`
        const fromPreset = quietModules(spec.render(specValues(spec, { showText, barWidth })).svg, barWidth)
        const fromGenerator = quietModules(barcodeGenerator.render(specValues(barcodeGenerator, { format, showText, barWidth })).svg, barWidth)
        assert.deepEqual(fromPreset, want, label)
        assert.deepEqual(fromGenerator, want, `${label} (Barcode Generator)`)
        for (const [left, right] of [fromPreset, fromGenerator]) {
          assert.ok(left >= minimum[format][0] && right >= minimum[format][1], `${label}: ${left} and ${right} modules`)
        }
      }
    }
  }
  // The margin is still the user's choice: 0 puts the bars at the edge.
  assert.deepEqual(quietModules(ean13Barcode.render(specValues(ean13Barcode, { quiet: 0, showText: false })).svg, 2), [0, 0])
})
