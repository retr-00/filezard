import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib'
import { readPdfLayout, buildHtml, escapeHtml } from './pdf-convert-html.js'
import { useNodeEngines } from './pdf-convert-fixtures.js'

useNodeEngines()

async function samplePdf() {
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique)
  const page = doc.addPage([595, 842])
  page.drawText('Annual Report', { x: 50, y: 770, size: 26, font: bold })
  const lines = ['This paragraph is long enough to be wrapped by the', 'layout, and it splits a hyphen-', 'ated word across two lines.']
  lines.forEach((line, i) => page.drawText(line, { x: 50, y: 720 - i * 16, size: 12, font: regular }))
  page.drawText('Watch out: <script>alert(1)</script> & "quotes"', { x: 50, y: 650, size: 12, font: regular })
  page.drawText('• First point', { x: 50, y: 610, size: 12, font: regular })
  page.drawText('• Second point', { x: 50, y: 594, size: 12, font: regular })
  page.drawText('Emphasis here.', { x: 50, y: 560, size: 12, font: italic })
  const second = doc.addPage([400, 300])
  second.drawText('Second page', { x: 40, y: 250, size: 12, font: regular })
  second.setRotation(degrees(90))
  return doc.save()
}

test('escaping', () => {
  assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;')
})

test('positioned runs are read with their fonts and sizes', async () => {
  const { pages, total } = await readPdfLayout(await samplePdf())
  assert.equal(total, 2)
  const [first, second] = pages
  assert.equal(Math.round(first.width), 595)
  const title = first.runs.find(r => r.text === 'Annual Report')
  assert.ok(title)
  assert.equal(Math.round(title.size), 26)
  assert.equal(title.font.bold, true)
  assert.equal(Math.round(title.left), 50)
  assert.ok(title.top < 842 - 770 && title.top > 842 - 770 - 26, `top ${title.top}`)
  assert.ok(Math.abs(title.width - 26 * 0.611 * 'Annual Report'.length) < 60)
  assert.equal(first.runs.find(r => r.text === 'Emphasis here.').font.italic, true)
  // The second page is shown turned: it is 300 wide and 400 high, and its text runs at 90 degrees.
  assert.equal(Math.round(second.width), 300)
  assert.equal(Math.round(second.height), 400)
  const turned = second.runs.find(r => r.text === 'Second page')
  assert.equal(Math.round((turned.angle * 180) / Math.PI), 90)
  assert.equal(first.image, null)
})

test('readable HTML: a heading, paragraphs with rejoined words, a list and escaped text', async () => {
  const { pages } = await readPdfLayout(await samplePdf())
  const { html, body } = buildHtml(pages, { mode: 'flow', title: 'Report <1>' })
  assert.match(html, /^<!DOCTYPE html>/)
  assert.match(html, /<title>Report &lt;1&gt;<\/title>/)
  assert.match(body, /<h1>Annual Report<\/h1>/)
  assert.match(body, /<p>This paragraph is long enough to be wrapped by the layout, and it splits a hyphenated word across two lines\.<\/p>/)
  assert.match(body, /Watch out: &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;quotes&quot;/)
  assert.match(body, /<ul>\n<li>First point<\/li>\n<li>Second point<\/li>\n<\/ul>/)
  assert.match(body, /<em>Emphasis here\.<\/em>/)
  assert.match(body, /<hr class="pdf-page-break">/)
  assert.ok(!/<script>/.test(html))
})

test('page layout HTML places every run and can scale it to the original width', async () => {
  const { pages } = await readPdfLayout(await samplePdf(), { render: async page => `data:image/jpeg;base64,${page.pageNumber}` })
  const measure = (text, font, size) => text.length * size * 0.5
  const { body } = buildHtml(pages, { mode: 'layout', images: true, measure })
  assert.match(body, /<div class="pdf-page with-picture" style="width:595pt;height:842pt">/)
  assert.match(body, /<img class="pdf-picture" src="data:image\/jpeg;base64,1" alt="Page 1">/)
  assert.match(body, /<span style="left:50pt;top:[\d.]+pt;font-size:26pt;font-family:Helvetica, Arial, sans-serif;font-weight:bold;transform:scaleX\([\d.]+\);">Annual Report<\/span>/)
  assert.match(body, /transform:rotate\(90deg\)/)
  assert.match(body, />Watch out: &lt;script&gt;/)
  const plain = buildHtml(pages, { mode: 'layout', images: false }).body
  assert.ok(!plain.includes('<img'))
  assert.ok(!plain.includes('with-picture'))
  assert.ok(!plain.includes('scaleX'), 'no scaling without a measure function')
})

test('serif and monospace runs keep their whole style attribute (font stacks with quotes are escaped)', async () => {
  const doc = await PDFDocument.create()
  const times = await doc.embedFont(StandardFonts.TimesRoman)
  const courier = await doc.embedFont(StandardFonts.Courier)
  const page = doc.addPage([400, 300])
  page.drawText('Serif words', { x: 40, y: 250, size: 14, font: times })
  page.drawText('Mono words', { x: 40, y: 200, size: 14, font: courier, rotate: degrees(30) })
  const { pages } = await readPdfLayout(await doc.save())
  const { body } = buildHtml(pages, { mode: 'layout', images: false, measure: (text, font, size) => text.length * size * 0.4 })
  // Every attribute value is one quoted string: no raw double quote inside it.
  const serif = body.match(/<span style="([^"]*)">Serif words<\/span>/)
  assert.ok(serif, body)
  assert.match(serif[1], /font-family:&quot;Times New Roman&quot;, Times, serif;/)
  assert.match(serif[1], /transform:scaleX\([\d.]+\);$/, 'the width scaling after the font is kept')
  const mono = body.match(/<span style="([^"]*)">Mono words<\/span>/)
  assert.ok(mono, body)
  assert.match(mono[1], /font-family:&quot;Courier New&quot;, Courier, monospace;/)
  assert.match(mono[1], /transform:rotate\(-30deg\)/, 'the turn after the font is kept')
})

test('same layout: text in fonts pdf.js has no metrics for (Symbol, ZapfDingbats) is still placed', async () => {
  // pdf.js reports NaN ascent and descent for these fonts; the run was written as left:NaNpt;top:NaNpt.
  const doc = await PDFDocument.create()
  const symbol = await doc.embedFont(StandardFonts.Symbol)
  const dingbats = await doc.embedFont(StandardFonts.ZapfDingbats)
  const page = doc.addPage([300, 200])
  page.drawText('αβγ', { x: 20, y: 100, size: 14, font: symbol })
  page.drawText('✓✔', { x: 60, y: 50, size: 10, font: dingbats })
  const { pages } = await readPdfLayout(await doc.save())
  const greek = pages[0].runs.find(r => r.text === 'αβγ')
  assert.ok(greek)
  assert.equal(Math.round(greek.left), 20)
  // The top of the text is above its baseline (100 pt from the top of the page) by 0.8 of its size.
  assert.equal(Math.round(greek.top * 100) / 100, 88.8)
  const { body } = buildHtml(pages, { mode: 'layout', images: false })
  assert.doesNotMatch(body, /NaN/)
  assert.match(body, /<span style="left:60pt;top:[\d.]+pt;font-size:10pt;/)
})

test('readable HTML: text inside a form XObject is not glued to the line before it', async () => {
  const doc = await PDFDocument.create()
  const inner = await PDFDocument.create()
  inner.addPage([200, 100]).drawText('Inside a form', { x: 10, y: 50, size: 12, font: await inner.embedFont(StandardFonts.Courier) })
  const [embedded] = await doc.embedPdf(await inner.save())
  const page = doc.addPage([400, 600])
  page.drawText('Before the form', { x: 50, y: 550, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) })
  page.drawPage(embedded, { x: 100, y: 100 })
  const { pages } = await readPdfLayout(await doc.save())
  const { body } = buildHtml(pages, { mode: 'flow' })
  assert.equal(body, '<p>Before the form</p>\n<p>Inside a form</p>')
})

test('the preview holds the first pages only, made exactly as in the full HTML', async () => {
  const { pages } = await readPdfLayout(await samplePdf())
  for (const mode of ['flow', 'layout']) {
    const all = buildHtml(pages, { mode })
    assert.equal(all.preview, all.body, 'short documents preview everything')
    const first = buildHtml(pages, { mode, previewPages: 1 })
    assert.equal(first.body, all.body)
    assert.ok(first.preview.includes('Annual Report'))
    assert.ok(!first.preview.includes('Second page'))
    assert.ok(first.body.startsWith(first.preview))
  }
})

test('a page range and an empty PDF', async () => {
  const { pages } = await readPdfLayout(await samplePdf(), { pages: [2] })
  assert.deepEqual(pages.map(p => p.number), [2])
  const blank = await PDFDocument.create()
  blank.addPage([200, 200])
  const empty = await readPdfLayout(await blank.save())
  assert.equal(buildHtml(empty.pages, { mode: 'flow' }).body, '')
})
