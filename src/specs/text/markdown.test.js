import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Marked } from 'marked'
import {
  createSlugger, renderMarkdown, wrapHtmlDocument, firstHeading, headingsOf, markdownToc, extractMarkdownLinks,
  splitTableRow, displayWidth, formatMarkdown, markdownToPlainText, markdownLinkExtractor, markdownTocSpec, markdownFormatter,
  splitFrontMatter,
} from './markdown.js'
import { optionDefaults } from './spec-utils.js'

const BS = '\\'

test('slugs follow GitHub’s rules', () => {
  const slug = createSlugger()
  assert.equal(slug('Hello World!'), 'hello-world')
  assert.equal(slug('Hello World'), 'hello-world-1')
  assert.equal(slug('hello world'), 'hello-world-2')
  assert.equal(slug('C++ & C#'), 'c--c')
  assert.equal(slug('Über uns'), 'über-uns')
  assert.equal(slug('snake_case and-dash'), 'snake_case-and-dash')
  assert.equal(slug('Emoji 😀 here'), 'emoji--here')
  const again = createSlugger()
  assert.equal(again('a'), 'a')
  assert.equal(again('a 1'), 'a-1')
  assert.equal(again('a'), 'a-2')
})

test('renderMarkdown adds heading ids and keeps GFM features', () => {
  const html = renderMarkdown('# Hello *World*\n\n## Hello World\n\n- [x] done\n\n~~gone~~\n\n| a |\n|---|\n| 1 |')
  assert.match(html, /<h1 id="hello-world">Hello <em>World<\/em><\/h1>/)
  assert.match(html, /<h2 id="hello-world-1">/)
  assert.match(html, /<input checked="" disabled="" type="checkbox">/)
  assert.match(html, /<del>gone<\/del>/)
  assert.match(html, /<table>/)
  assert.doesNotMatch(renderMarkdown('# A', { headingIds: false }), /id=/)
  assert.match(renderMarkdown('a\nb', { breaks: true }), /a<br>b/)
  assert.match(renderMarkdown('a\r\nb'), /<p>a\nb<\/p>/)
})

test('wrapHtmlDocument escapes the title', () => {
  const doc = wrapHtmlDocument('<p>x</p>', { title: 'A <b> & "c"' })
  assert.match(doc, /<title>A &lt;b&gt; &amp; &quot;c&quot;<\/title>/)
  assert.match(doc, /^<!DOCTYPE html>/)
  assert.match(doc, /<body>\n<p>x<\/p>\n<\/body>/)
})

test('headings and table of contents', () => {
  const md = '# Title\n\n## Install\n\n```\n# not a heading\n```\n\n### From *source*\n\n## Usage\n\n## Usage\n\n> # quoted heading\n'
  assert.deepEqual(headingsOf(md).map(h => [h.level, h.text, h.slug]), [
    [1, 'Title', 'title'], [2, 'Install', 'install'], [3, 'From source', 'from-source'], [2, 'Usage', 'usage'], [2, 'Usage', 'usage-1'],
  ])
  assert.equal(firstHeading(md), 'Title')
  assert.equal(firstHeading('no heading here'), '')
  // 5,000 nested quotes overflow marked's stack; the editor asks for a title on every change and crashed.
  assert.equal(firstHeading(`${'>'.repeat(5000)} deep`), '')
  assert.equal(markdownToc(md).toc, '- [Install](#install)\n  - [From source](#from-source)\n- [Usage](#usage)\n- [Usage](#usage-1)')
  assert.equal(markdownToc(md, { skipTitle: false, maxLevel: 2 }).toc, '- [Title](#title)\n  - [Install](#install)\n  - [Usage](#usage)\n  - [Usage](#usage-1)')
  assert.equal(markdownToc(md, { ordered: true, links: false }).toc, '1. Install\n   1. From source\n2. Usage\n3. Usage')
  assert.equal(markdownToc('# [Brackets]\n\n## a [b] c', { skipTitle: false }).toc, `- [${BS}[Brackets${BS}]](#brackets)\n  - [a ${BS}[b${BS}] c](#a-b-c)`)
  assert.deepEqual(markdownToc('no headings'), { toc: '', count: 0 })
})

test('TOC spec explains empty results', () => {
  const spec = markdownTocSpec
  assert.match(spec.run('plain text', optionDefaults(spec.options)).note, /No headings found/)
  assert.match(spec.run('#### Deep', { ...optionDefaults(spec.options), skipTitle: false }).note, /No headings between H1 and H3/)
  assert.equal(spec.run('## B\n\n## C', { ...optionDefaults(spec.options), minLevel: 3, maxLevel: 2 }).output, '- [B](#b)\n- [C](#c)', 'levels given the wrong way round are swapped')
})

test('extractMarkdownLinks finds inline, reference, auto, image and HTML links', () => {
  const md = 'See [guide](https://e.com/g "T") and [faq][f]. ![logo](img/l.png)\n\n<https://auto.org> www.example.net\n\n' +
    '<a href="https://html.com/x">html <b>link</b></a> <img src="pic.jpg" alt="Pic">\n\n```\n[not](a-link)\n```\n\n[f]: https://e.com/faq'
  assert.deepEqual(extractMarkdownLinks(md).map(l => [l.kind, l.text, l.url]), [
    ['link', 'guide', 'https://e.com/g'],
    ['link', 'faq', 'https://e.com/faq'],
    ['image', 'logo', 'img/l.png'],
    ['link', 'https://auto.org', 'https://auto.org'],
    ['link', 'www.example.net', 'http://www.example.net'],
    ['link', 'html link', 'https://html.com/x'],
    ['image', 'Pic', 'pic.jpg'],
  ])
})

test('link extractor spec formats', () => {
  const spec = markdownLinkExtractor
  const md = '[a](https://x.com) [b](https://x.com) ![c](y.png) [d, "e"](mailto:z@z.com)'
  assert.equal(spec.run(md, optionDefaults(spec.options)).output, 'https://x.com\ny.png\nmailto:z@z.com')
  assert.equal(spec.run(md, { ...optionDefaults(spec.options), images: false, webOnly: true }).output, 'https://x.com')
  assert.equal(spec.run(md, { ...optionDefaults(spec.options), format: 'markdown', unique: false }).output, '- [a](https://x.com)\n- [b](https://x.com)\n- ![c](y.png)\n- [d, "e"](mailto:z@z.com)')
  assert.equal(spec.run(md, { ...optionDefaults(spec.options), format: 'csv' }).output, 'text,url,kind\na,https://x.com,link\nc,y.png,image\n"d, ""e""",mailto:z@z.com,link')
  assert.equal(spec.run('no links', optionDefaults(spec.options)).note, 'No links found.')
})

test('link extractor downloads follow the output format', () => {
  const spec = markdownLinkExtractor
  const expected = { urls: ['links.txt', 'text/plain'], markdown: ['links.md', 'text/markdown'], csv: ['links.csv', 'text/csv'] }
  assert.deepEqual(Object.keys(expected), spec.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(expected)) {
    const out = spec.run(spec.input.sample, { ...optionDefaults(spec.options), format })
    assert.deepEqual([out.filename, out.type], file, format)
  }
})

test('splitTableRow keeps escaped pipes and code', () => {
  assert.deepEqual(splitTableRow('| a | b \\| c | `x\\|y` |'), ['a', 'b \\| c', '`x\\|y`'])
  assert.deepEqual(splitTableRow('a | b'), ['a', 'b'])
  assert.deepEqual(splitTableRow('| a | |'), ['a', ''])
  assert.equal(displayWidth('ab漢字😀'), 2 + 4 + 2)
})

// The formatter must never change what the document renders to. Whitespace is
// compared loosely: runs count as one space, and space before a block's closing tag is ignored, as browsers do.
const normalise = html => html.replace(/\s+/g, ' ').replace(/> </g, '><').replace(/ <\/(p|h[1-6]|li|td|th|blockquote)>/g, '</$1>').trim()
const render = md => normalise(new Marked({ gfm: true }).parse(md))

const DOCS = [
  markdownFormatter.input.sample,
  'Title\n=====\n\nSub\n---\n\nText  \nwith break\\\nand backslash.\n\n\n\n* a\n* b\n\n  * deep\n\n1. one\n2. two\n   * inner\n\n+ plus\n+ list\n',
  '# Heading ##\n\n> quote  \n> more\n\n    indented code  \n    \n\n<div>\n  html   \n</div>\n\n[ref]: https://x.com\n[two]: https://y.com\n\nUse [ref] and [two].',
  '| Left | Center | Right | None |\n|:-----|:------:|------:|------|\n| a | b | c | d |\n| 漢字 | 😀 | \\| | `x\\|y` |\n| short |\n',
  '- item\n\n  ```\n  * not a bullet  \n  ```\n\n- [ ] task\n- [x] done\n\n***\n___\n- - -\n',
  '- a\n* b\n+ c\n',
  'Setext with hash #\n---\n\n#\n\nPara one.\nPara one continued.   \n\nPara two.',
  '',
]

test('formatMarkdown keeps the rendered HTML the same', () => {
  for (const doc of DOCS) {
    const formatted = formatMarkdown(doc)
    assert.equal(render(formatted), render(doc), `render changed for:\n${doc}\n---\n${formatted}`)
  }
})

test('formatMarkdown is idempotent', () => {
  for (const doc of DOCS) {
    const once = formatMarkdown(doc)
    assert.equal(formatMarkdown(once), once)
  }
})

test('formatMarkdown output details', () => {
  assert.equal(formatMarkdown('Title\n=====\nText'), '# Title\n\nText\n')
  assert.equal(formatMarkdown('a  \nb   \n\n\n\nc '), `a${BS}\nb\n\nc\n`)
  assert.equal(formatMarkdown('a  \nb', { hardBreaks: 'spaces' }), 'a  \nb\n')
  assert.equal(formatMarkdown('* a\n* b\n    * c'), '- a\n- b\n    - c\n')
  assert.equal(formatMarkdown('* a', { bullet: '+' }), '+ a\n')
  assert.equal(formatMarkdown('- a\n* b'), '- a\n\n* b\n', 'separate lists stay separate')
  assert.equal(formatMarkdown('***'), '---\n')
  assert.equal(formatMarkdown('| a | bb |\n|---|:-:|\n| ccc | d |'), '| a   | bb  |\n| --- | :-: |\n| ccc |  d  |\n')
  assert.equal(formatMarkdown('```\nkeep   \n```'), '```\nkeep   \n```\n')
  assert.equal(formatMarkdown('Hash #\n---'), `## Hash ${BS}#\n`)
  assert.equal(formatMarkdown('a\r\n\r\n\r\nb\r\n'), 'a\n\nb\n')
  assert.equal(formatMarkdown(''), '')
})

test('formatter spec', () => {
  const spec = markdownFormatter
  assert.equal(spec.run('# Tidy\n', optionDefaults(spec.options)).note, 'This Markdown is already tidy.')
  assert.equal(spec.run('   ', optionDefaults(spec.options)), '')
})

test('front matter is kept, not read as a rule and a heading', () => {
  const md = '---\ntitle: X\ntags: a\n---\n\n# Doc\n\n## Part\n'
  assert.deepEqual(splitFrontMatter(md), { front: '---\ntitle: X\ntags: a\n---\n', body: '\n# Doc\n\n## Part\n' })
  assert.equal(formatMarkdown(md), md)
  assert.equal(formatMarkdown('---\na: 1\n---\nDoc\n===\n'), '---\na: 1\n---\n\n# Doc\n')
  assert.equal(formatMarkdown('+++\na = 1\n+++\n'), '+++\na = 1\n+++\n')
  assert.deepEqual(headingsOf(md).map(h => h.text), ['Doc', 'Part'])
  assert.equal(markdownToc(md, { skipTitle: false }).toc, '- [Doc](#doc)\n  - [Part](#part)')
  assert.match(renderMarkdown(md), /^<pre><code class="language-yaml">---\ntitle: X\ntags: a\n---<\/code><\/pre>\n<h1 id="doc">Doc<\/h1>/)
  assert.equal(markdownToPlainText(md), 'Doc\n\nPart')
  // A rule later in the document is not front matter.
  assert.equal(splitFrontMatter('Text\n---\nmore\n---\n').front, '')
  // Nor is a document that opens with a rule and has another one further down.
  const ruled = '---\n\n# Title\n\ntext\n\n---\n\nMore'
  assert.equal(splitFrontMatter(ruled).front, '')
  assert.deepEqual(headingsOf(ruled).map(h => h.text), ['Title'])
  assert.match(renderMarkdown(ruled), /^<hr>\n<h1 id="title">Title<\/h1>/)
  assert.equal(splitFrontMatter('---\n# Note: a heading\n---\n').front, '')
})

test('markdownToPlainText', () => {
  assert.equal(
    markdownToPlainText('# Title\n\nSome **bold** and [a link](https://x.com) &amp; `code`.\n\n- one\n- two\n\n> quoted\n\n```\nraw *code*\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<p>html &amp; more</p>\n\n---\n'),
    'Title\n\nSome bold and a link & code.\n\none\ntwo\n\nquoted\n\nraw *code*\n\na\tb\n1\t2\n\nhtml & more',
  )
  assert.equal(markdownToPlainText(''), '')
  assert.equal(markdownToPlainText('![alt text](x.png)'), 'alt text')
})
