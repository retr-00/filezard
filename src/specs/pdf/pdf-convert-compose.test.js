import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFArray } from 'pdf-lib'
import { composePdf, textToBlocks, PAGE_SIZES } from './pdf-convert-compose.js'
import { markdownToBlocks, htmlToBlocks, runsText, safeLink } from './pdf-convert-markup.js'
import { pageTexts } from './pdf-convert-fixtures.js'

const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

async function linksOf(bytes) {
  const doc = await PDFDocument.load(bytes)
  const urls = []
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (!annots) continue
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookup(i)
      urls.push(a.lookup(PDFName.of('A')).lookup(PDFName.of('URI')).decodeText())
    }
  }
  return urls
}

test('only web and mail links are kept', () => {
  assert.equal(safeLink('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(safeLink('mailto:me@example.com'), 'mailto:me@example.com')
  assert.equal(safeLink('javascript:alert(1)'), null)
  assert.equal(safeLink('/relative/path'), null)
  assert.equal(safeLink('#anchor'), null)
  assert.equal(safeLink('https://exämple.com/ü'), 'https://xn--exmple-cua.com/%C3%BC')
})

test('Markdown becomes blocks', () => {
  const blocks = markdownToBlocks([
    '---', 'title: Front matter is skipped', '---',
    '# Title &amp; more', '',
    'Some **bold**, _italic_, ~~gone~~, `code` and [a link](https://example.com) and [bad](javascript:alert(1)).', '',
    '- one', '- two', '  - nested', '- [x] done', '- [ ] open', '',
    '3. third', '4. fourth', '',
    '> quoted', '',
    '```js', 'const a = 1', '```', '',
    '| A | B |', '|:-|-:|', '| 1 | 2 |', '',
    `![pixel](${PNG_1PX})`, '',
    '---', '',
    '<!-- pagebreak -->', '',
    '\\pagebreak', '',
    'line one  ', 'line two',
  ].join('\n'))
  assert.deepEqual(blocks.map(b => b.type), ['heading', 'paragraph', 'list', 'list', 'quote', 'code', 'table', 'image', 'rule', 'pagebreak', 'pagebreak', 'paragraph'])
  assert.equal(runsText(blocks[0].runs), 'Title & more')
  const p = blocks[1].runs
  assert.ok(p.find(r => r.text === 'bold' && r.bold))
  assert.ok(p.find(r => r.text === 'italic' && r.italic))
  assert.ok(p.find(r => r.text === 'gone' && r.strike))
  assert.ok(p.find(r => r.text === 'code' && r.code))
  assert.ok(p.find(r => r.text === 'a link' && r.link === 'https://example.com/'))
  assert.ok(p.find(r => r.text === 'bad' && !r.link))
  const list = blocks[2]
  assert.equal(list.items.length, 4)
  assert.equal(list.items[1].blocks[1].type, 'list')
  assert.deepEqual(list.items.map(i => i.checked), [null, null, true, false])
  assert.equal(blocks[3].ordered, true)
  assert.equal(blocks[3].start, 3)
  assert.deepEqual(blocks[6].align, ['left', 'right'])
  assert.equal(runsText(blocks[6].rows[0][1]), '2')
  assert.equal(blocks[7].alt, 'pixel')
  assert.deepEqual(blocks[11].runs.map(r => r.text), ['line one', '\n', 'line two'])
  assert.deepEqual(markdownToBlocks(''), [])
})

test('HTML becomes blocks without scripts, styles or remote loading', () => {
  const blocks = htmlToBlocks('<style>h1{color:red}</style><h2>Hi</h2><p>Para <b>bold</b> <a href="https://x.org">x</a> <a href="javascript:evil()">y</a></p><div style="page-break-after: always"></div><ul><li>a</li></ul><script>alert(1)</script><img src="https://remote.example/img.png" alt="remote"><table><tr><th>K</th><th>V</th></tr><tr><td>1</td><td>2</td></tr></table>')
  assert.deepEqual(blocks.map(b => b.type), ['heading', 'paragraph', 'pagebreak', 'list', 'image', 'table'])
  const text = JSON.stringify(blocks)
  assert.ok(!text.includes('alert'))
  assert.ok(!text.includes('color:red'))
  assert.ok(!text.includes('evil'))
  assert.equal(blocks[4].src, 'https://remote.example/img.png')
  assert.deepEqual(htmlToBlocks('   '), [])
})

test('a Markdown document becomes a PDF with real text, working links, a table and an image', async () => {
  const md = [
    '# Release notes', '',
    'Version **2.0** is out. Read the [announcement](https://example.com/blog).', '',
    '- First item', '- Second item', '',
    '| Plan | Price |', '|:-|-:|', '| Free | $0 |', '| Pro | $8 |', '',
    '```', 'const answer = 42', '```', '',
    `![pixel](${PNG_1PX})`, '',
    '![remote](https://example.com/photo.png)',
  ].join('\n')
  const out = await composePdf(markdownToBlocks(md), { title: 'Notes ä' })
  assert.equal(out.pageCount, 1)
  assert.deepEqual(out.replaced, [])
  assert.deepEqual(out.skippedImages, ['remote'])
  const [text] = await pageTexts(out.bytes)
  for (const part of ['Release notes', 'Version 2.0 is out. Read the announcement', '• First item', '• Second item', 'Plan Price', 'Free $0', 'Pro $8', 'const answer = 42', '[Image: remote]', '1 / 1']) {
    assert.ok(text.includes(part), `"${part}" in: ${text}`)
  }
  assert.deepEqual(await linksOf(out.bytes), ['https://example.com/blog'])
  const doc = await PDFDocument.load(out.bytes)
  assert.equal(doc.getTitle(), 'Notes ä')
  // One picture is drawn on the page (pdf-lib stores a PNG's transparency as a second, mask image).
  const xobjects = doc.getPage(0).node.Resources().lookup(PDFName.of('XObject'))
  assert.equal(xobjects.keys().length, 1)
})

test('links whose address holds an unbalanced parenthesis keep a valid PDF and the exact address', async () => {
  // Both reach the PDF: a Markdown <…> destination and an HTML href may hold a lone ")" or "(".
  const fromMarkdown = markdownToBlocks('See [the spec](<https://example.com/p)q>) and [mail](mailto:team@example.com?subject=Hi%20there\\(2).')
  const fromHtml = htmlToBlocks('<p><a href="https://example.com/a)b">one</a> <a href="https://example.com/c(d">two</a></p>')
  const out = await composePdf([...fromMarkdown, ...fromHtml], {})
  const expected = ['https://example.com/p)q', 'mailto:team@example.com?subject=Hi%20there(2', 'https://example.com/a)b', 'https://example.com/c(d']
  // A link of several words gets one annotation per word, so compare the distinct addresses.
  const distinct = list => [...new Set(list)]
  assert.deepEqual(distinct(await linksOf(out.bytes)), expected)
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: out.bytes.slice(), verbosity: 0 }).promise
  const annots = await (await doc.getPage(1)).getAnnotations()
  assert.deepEqual(distinct(annots.map(a => a.unsafeUrl)), expected)
  await doc.destroy()
})

test('long documents flow over pages, with page numbers, and characters the fonts lack are reported', async () => {
  const para = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(12)
  const md = Array.from({ length: 30 }, (_, i) => `## Section ${i + 1}\n\n${para}`).join('\n\n') + '\n\nZażółć → 日本'
  const out = await composePdf(markdownToBlocks(md), { pageSize: 'Letter', fontSize: 12 })
  assert.ok(out.pageCount > 5)
  const texts = await pageTexts(out.bytes)
  assert.ok(texts[0].includes(`1 / ${out.pageCount}`))
  assert.ok(texts.at(-1).includes(`${out.pageCount} / ${out.pageCount}`))
  assert.ok(texts.join(' ').includes('Section 30'))
  // ó is one of the Western European letters the standard fonts have.
  assert.deepEqual(new Set(out.replaced), new Set(['ż', 'ł', 'ć', '→', '日', '本']))
  const doc = await PDFDocument.load(out.bytes)
  assert.deepEqual(doc.getPage(0).getSize(), { width: 612, height: 792 })
})

test('page size, landscape and no page numbers', async () => {
  const out = await composePdf(markdownToBlocks('Hello'), { pageSize: 'A5', landscape: true, pageNumbers: false })
  const doc = await PDFDocument.load(out.bytes)
  const { width, height } = doc.getPage(0).getSize()
  assert.deepEqual([Math.round(width), Math.round(height)], [Math.round(PAGE_SIZES.A5[1]), Math.round(PAGE_SIZES.A5[0])])
  assert.deepEqual(await pageTexts(out.bytes), ['Hello'])
})

test('plain text keeps lines and indentation; a form feed starts a new page; long lines wrap', async () => {
  const long = 'word '.repeat(60).trim()
  const out = await composePdf(textToBlocks(`Title line\n    indented\n\nafter a blank line\n${long}\fsecond page`, { mono: true }), { font: 'mono' })
  assert.equal(out.pageCount, 2)
  const texts = await pageTexts(out.bytes)
  assert.ok(texts[0].startsWith('Title line indented after a blank line word word'))
  assert.ok(texts[1].startsWith('second page'))
  // The long line was wrapped: pdf.js sees more than one line of "word".
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: out.bytes.slice(), verbosity: 0 }).promise
  const items = (await (await doc.getPage(1)).getTextContent()).items.filter(i => i.str.includes('word'))
  assert.ok(new Set(items.map(i => Math.round(i.transform[5]))).size >= 2)
  await doc.destroy()
})

test('an empty document still makes one blank page, and a very long word is broken', async () => {
  const empty = await composePdf([], {})
  assert.equal(empty.pageCount, 1)
  const word = await composePdf(markdownToBlocks('x'.repeat(400)), { pageNumbers: false })
  assert.equal((await pageTexts(word.bytes))[0].replace(/\s/g, ''), 'x'.repeat(400))
})

test('tables repeat their header on each page', async () => {
  const rows = Array.from({ length: 120 }, (_, i) => `| Row ${i + 1} | ${i * 2} |`).join('\n')
  const out = await composePdf(markdownToBlocks(`| Name | Value |\n|-|-|\n${rows}`), {})
  assert.ok(out.pageCount >= 2)
  const texts = await pageTexts(out.bytes)
  for (const t of texts) assert.ok(t.startsWith('Name Value'), t.slice(0, 40))
  assert.ok(texts.join(' ').includes('Row 120 238'))
})

test('a table row taller than a page is split between pages, and nothing is drawn below the margin', async () => {
  const words = Array.from({ length: 900 }, (_, i) => `w${i + 1}`).join(' ')
  const out = await composePdf(markdownToBlocks(`| Key | Long text |\n|-|-|\n| first | ${words} |\n| second | short |`), { pageSize: 'A5' })
  assert.ok(out.pageCount >= 3, `pages: ${out.pageCount}`)
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: out.bytes.slice(), verbosity: 0 }).promise
  const seen = new Set()
  for (let n = 1; n <= doc.numPages; n++) {
    const items = (await (await doc.getPage(n)).getTextContent()).items.filter(i => i.str.trim())
    for (const item of items) {
      if (/^\d+ \/ \d+$/.test(item.str.trim())) continue // the page number
      assert.ok(item.transform[5] >= 56, `"${item.str}" on page ${n} is at y=${item.transform[5]}`)
      for (const w of item.str.split(/\s+/)) seen.add(w)
    }
  }
  await doc.destroy()
  for (const w of ['w1', 'w450', 'w900', 'second', 'short']) assert.ok(seen.has(w), w)
})
