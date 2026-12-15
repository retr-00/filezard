import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { WIN_ANSI, pdfSafe, printsExactly, wrapText, clampLines, luminance, accentColors, createKit, embedFonts, Flow, PAGE_SIZES, stampFooters } from './pdf-kit.js'
import { pdfMoney } from './document-pdf.js'
import { LOCALES } from './money.js'

test('WIN_ANSI matches what pdf-lib can encode with the standard fonts', async () => {
  const pdf = await PDFDocument.create()
  for (const name of [StandardFonts.Helvetica, StandardFonts.TimesRomanBold]) {
    const font = await pdf.embedFont(name)
    const set = new Set(font.getCharacterSet())
    set.delete(0xad)
    assert.deepEqual([...WIN_ANSI].sort((a, b) => a - b), [...set].sort((a, b) => a - b))
  }
})

test('pdfSafe keeps printable text and reports what it had to change', () => {
  assert.deepEqual(pdfSafe('Café «naïve» – 25 € ™'), { text: 'Café «naïve» – 25 € ™', replaced: new Set() })
  const polish = pdfSafe('Łódź')
  assert.equal(polish.text, 'Lódz', 'ó is printable; Ł and ź are not')
  assert.deepEqual([...polish.replaced].sort(), ['Ł', 'ź'])
  assert.equal(pdfSafe('a→b').text, 'a->b')
  assert.equal(pdfSafe('Привет').text, '??????')
  assert.equal(pdfSafe('ok \u{1F44D}\u{1F3FD}').text, 'ok ?', 'an emoji with a skin tone is one "?"')
  assert.equal(pdfSafe('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}').text, '?', 'a joined emoji family is one "?"')
  assert.equal(pdfSafe('e\u0301').text, 'é', 'decomposed accents are recomposed')
  // Spacing and dashes with an exact equivalent change silently.
  const silent = pdfSafe('1\u202F234,50\u00A0€ −5 a\tb soft\u00ADhyphen zero\u200Bwidth \u200Fmark')
  assert.equal(silent.text, '1\u00A0234,50\u00A0€ -5 a    b softhyphen zerowidth mark')
  assert.equal(silent.replaced.size, 0)
  assert.equal(pdfSafe('line one\nline two').text, 'line one\nline two')
  assert.equal(pdfSafe(null).text, '')
  assert.equal(printsExactly('₹1,234'), false)
  assert.equal(printsExactly('$1,234'), true)
})

test('wrapText breaks at spaces, keeps blank lines and splits very long words', () => {
  const measure = s => s.length
  assert.deepEqual(wrapText('the quick brown fox', 10, measure), ['the quick', 'brown fox'])
  assert.deepEqual(wrapText('one\n\ntwo', 10, measure), ['one', '', 'two'])
  assert.deepEqual(wrapText('abcdefghijklmnopqrstuvwxy', 10, measure), ['abcdefghij', 'klmnopqrst', 'uvwxy'])
  assert.deepEqual(wrapText('ab ' + 'x'.repeat(12) + ' cd', 5, measure), ['ab', 'xxxxx', 'xxxxx', 'xx cd'])
  assert.deepEqual(wrapText('', 10, measure), [''])
  assert.deepEqual(wrapText('  spaced   out  ', 20, measure), ['spaced out'])
  const long = wrapText('word '.repeat(2000), 100, measure)
  assert.ok(long.every(line => line.length <= 100))
  assert.deepEqual(clampLines(['a', 'b c', 'd'], 2), { lines: ['a', 'b…'], cut: true })
  assert.deepEqual(clampLines(['a'], 2), { lines: ['a'], cut: false })
})

test('accent colours stay readable', () => {
  assert.ok(luminance('#ffffff') > 0.99)
  assert.ok(luminance('#000000') < 0.01)
  const pale = accentColors('#ffee00')
  assert.equal(pale.onFill.red, 0x11 / 255, 'dark text on a pale band')
  assert.equal(pale.accent.red, 0x1f / 255, 'pale headings are darkened')
  const dark = accentColors('#2b579a')
  assert.equal(dark.onFill.red, 1)
  assert.equal(accentColors('not a colour').fill.red, 0x2b / 255)
})

test('every currency in every offered number format can be printed', async () => {
  const pdf = await PDFDocument.create()
  const fonts = await embedFonts(pdf, 'helvetica')
  const kit = createKit(fonts)
  const codes = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : ['USD', 'EUR', 'INR', 'JPY', 'PLN']
  let checked = 0
  for (const { value: locale } of LOCALES) {
    for (const code of codes) {
      const money = pdfMoney(code, locale)
      for (const text of [money.amount(-123456789), money.amount(5)]) {
        assert.doesNotThrow(() => fonts.regular.encodeText(kit.clean(text)), `${code} in ${locale}: ${text}`)
        assert.ok(printsExactly(text), `${code} in ${locale} needed replacing: ${text}`)
        checked++
      }
    }
  }
  assert.ok(checked > 1000)
  // Symbols the fonts lack fall back to the ISO code.
  assert.match(pdfMoney('INR', 'en-IN').amount(123456), /^INR\s1,234\.56$/)
  assert.match(pdfMoney('PLN', 'pl-PL').amount(123456), /PLN/)
  assert.equal(pdfMoney('EUR', 'en-US').amount(123456), '€1,234.56')
})

test('Flow moves to a new page only when content does not fit', async () => {
  const pdf = await PDFDocument.create()
  const flow = new Flow(pdf, { size: PAGE_SIZES.A4, margin: 50, bottom: 60 })
  let headers = 0
  flow.onNewPage = () => { headers++ }
  assert.equal(flow.ensure(100), false)
  flow.y = 100
  assert.equal(flow.ensure(100), true)
  assert.equal(pdf.getPageCount(), 2)
  assert.equal(headers, 1)
  // Something taller than a page goes on the empty page instead of looping.
  assert.equal(flow.ensure(5000), false)
  assert.equal(pdf.getPageCount(), 2)
})

test('a JPEG logo is embedded without its EXIF data (GPS, camera)', async () => {
  const { embedDataImage } = await import('./pdf-kit.js')
  // A 1x1 baseline JPEG with an APP1 Exif segment holding a marker string.
  const exif = [0xff, 0xe1, 0x00, 0x16, ...Buffer.from('Exif\0\0GPS-SECRET-1234')]
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')
  const withExif = Buffer.concat([jpeg.subarray(0, 2), Buffer.from(exif), jpeg.subarray(2)])
  const pdf = await PDFDocument.create()
  const image = await embedDataImage(pdf, `data:image/jpeg;base64,${withExif.toString('base64')}`)
  assert.ok(image, 'the logo is embedded')
  pdf.addPage().drawImage(image, { x: 0, y: 0, width: 10, height: 10 })
  const bytes = Buffer.from(await pdf.save({ useObjectStreams: false }))
  assert.equal(bytes.includes('GPS-SECRET-1234'), false)
})

test('text exactly as wide as its box stays on one line, whatever arithmetic did to the width', async () => {
  const pdf = await PDFDocument.create()
  const fonts = await embedFonts(pdf, 'helvetica')
  const kit = createKit(fonts)
  // "SEK 1,200.00" is 55.538999999999994 points wide at 9 pt, and (w + 10) - 10 comes back
  // smaller than w. A column sized as text + padding used to break it into "SEK 1,200.0" and "0".
  const text = 'SEK\u00A01,200.00'
  const width = kit.measure(text, 9)
  const box = (width + 10) - 10
  assert.ok(box < width, 'this width loses a hair in the round trip')
  assert.deepEqual(kit.wrap(text, box, 9), [text])
  // The slack is far too small to let a wider text in.
  assert.equal(kit.wrap(text, width - 0.01, 9).length, 2)
  assert.deepEqual(wrapText('abcdefghijk', 10, s => s.length), ['abcdefghij', 'k'])
})

test('a shortened line keeps its "…" inside the box', async () => {
  const fits = s => s.length <= 10
  // One long word fills the last kept line: letters make room for the "…".
  assert.deepEqual(clampLines(['abcdefghij', 'klmnopqrst', 'uvwxy'], 2, fits), { lines: ['abcdefghij', 'klmnopqrs…'], cut: true })
  // A last word is dropped only when the "…" needs its room, and nothing changes when all lines are kept.
  assert.deepEqual(clampLines(['one two', 'three four', 'five'], 2, fits), { lines: ['one two', 'three…'], cut: true })
  assert.deepEqual(clampLines(['one two', 'three', 'five'], 2, fits), { lines: ['one two', 'three…'], cut: true })
  assert.deepEqual(clampLines(['one', 'two x', 'five'], 2, fits), { lines: ['one', 'two x…'], cut: true })
  assert.deepEqual(clampLines(['one', 'two x', 'five'], 2), { lines: ['one', 'two…'], cut: true })
  assert.deepEqual(clampLines(['one', 'two'], 2, fits), { lines: ['one', 'two'], cut: false })
  const pdf = await PDFDocument.create()
  const fonts = await embedFonts(pdf, 'helvetica')
  const kit = createKit(fonts)
  for (const [text, max] of [['W'.repeat(120), 2], ['d'.repeat(1000), 12], ['Registered office '.repeat(30), 3]]) {
    const out = kit.clamp(text, 240, max, 9)
    assert.equal(out.cut, true)
    assert.equal(out.lines.length, max)
    assert.ok(out.lines[max - 1].endsWith('…'))
    for (const line of out.lines) assert.ok(fonts.regular.widthOfTextAtSize(line, 9) <= 240 + 1e-6, `too wide: ${line}`)
  }
  assert.deepEqual(kit.clamp('short', 240, 2, 9), { lines: ['short'], cut: false })
})

test('stampFooters wraps the footer upwards and says when it had to shorten it', async () => {
  const draws = []
  const build = async pageCount => {
    const pdf = await PDFDocument.create()
    for (let i = 0; i < pageCount; i++) pdf.addPage(PAGE_SIZES.A4)
    const kit = createKit(await embedFonts(pdf, 'helvetica'))
    draws.length = 0
    const draw = kit.draw
    kit.draw = (page, text, options) => { draws.push({ page: pdf.getPages().indexOf(page), text, y: options.y, x: options.x, align: options.align || 'left' }); return draw(page, text, options) }
    return { pdf, kit }
  }
  const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')

  // Three lines, the last one on the footer line (y), the others above it; nothing is lost.
  let { pdf, kit } = await build(1)
  assert.deepEqual(stampFooters(pdf, kit, { left: words, maxLines: 3 }), { cut: false })
  assert.deepEqual(draws.map(d => d.y), [48, 38, 28])
  assert.equal(draws.map(d => d.text).join(' '), words)

  // One line by default: the rest is cut, with "…" and cut: true (it used to vanish silently).
  ;({ pdf, kit } = await build(1))
  assert.deepEqual(stampFooters(pdf, kit, { left: words }), { cut: true })
  assert.equal(draws.length, 1)
  assert.ok(draws[0].text.endsWith('…'))
  assert.ok(words.startsWith(draws[0].text.slice(0, -1)))

  // Several pages: every page gets the footer and its number, and the text leaves room for the number.
  ;({ pdf, kit } = await build(2))
  assert.deepEqual(stampFooters(pdf, kit, { left: 'Company no. 0000000', maxLines: 3 }), { cut: false })
  assert.deepEqual(draws.map(d => `${d.page}:${d.text}`), ['0:Company no. 0000000', '0:Page 1 of 2', '1:Company no. 0000000', '1:Page 2 of 2'])
  ;({ pdf, kit } = await build(2))
  stampFooters(pdf, kit, { left: words, maxLines: 3 })
  const numberLeft = PAGE_SIZES.A4[0] - 48 - kit.measure('Page 1 of 2', 8)
  for (const d of draws.filter(d => d.align === 'left')) assert.ok(d.x + kit.measure(d.text, 8) < numberLeft, `"${d.text}" runs into the page number`)

  // No footer text: only page numbers, and none on a single page.
  ;({ pdf, kit } = await build(1))
  assert.deepEqual(stampFooters(pdf, kit, { left: '  ' }), { cut: false })
  assert.equal(draws.length, 0)
})
