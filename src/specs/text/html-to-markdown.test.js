import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Marked } from 'marked'
import { htmlToMarkdown, htmlToMarkdownSpec } from './html-to-markdown.js'
import { optionDefaults } from './spec-utils.js'

test('basic structure', () => {
  assert.equal(htmlToMarkdown('<h1>Title</h1><p>Some <strong>bold</strong> and <em>italic</em> text.</p>'), '# Title\n\nSome **bold** and _italic_ text.')
  assert.equal(htmlToMarkdown('<p>a<br>b</p>'), 'a  \nb')
  assert.equal(htmlToMarkdown('<a href="https://x.com" title="X">link</a>'), '[link](https://x.com "X")')
  assert.equal(htmlToMarkdown('<img src="a.png" alt="Alt">'), '![Alt](a.png)')
  assert.equal(htmlToMarkdown('<blockquote><p>quoted</p></blockquote>'), '> quoted')
  assert.equal(htmlToMarkdown('<hr>'), '---')
  assert.equal(htmlToMarkdown(''), '')
  assert.equal(htmlToMarkdown('   '), '')
})

test('non-content elements are dropped with their contents', () => {
  assert.equal(htmlToMarkdown('<html><head><title>T</title><style>p{}</style></head><body><p>Hi</p><script>alert(1)</script><noscript>x</noscript></body></html>'), 'Hi')
  assert.equal(htmlToMarkdown('<iframe src="https://e.com">fallback</iframe><p>ok</p>'), 'ok')
})

test('lists use one space after the marker and keep start numbers', () => {
  assert.equal(htmlToMarkdown('<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>'), '- a\n  - b\n  - c\n- d')
  assert.equal(htmlToMarkdown('<ol start="3"><li>three</li><li>four</li></ol>'), '3. three\n4. four')
  assert.equal(htmlToMarkdown('<ul><li>x</li></ul>', { bullet: '*' }), '* x')
})

test('GitHub extras: strikethrough, task lists, tables', () => {
  assert.equal(htmlToMarkdown('<p><del>old</del> <s>gone</s> <strike>x</strike></p>'), '~~old~~ ~~gone~~ ~~x~~')
  assert.equal(htmlToMarkdown('<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox">todo</li></ul>'), '- [x] done\n- [ ] todo')
  assert.equal(
    htmlToMarkdown('<table><thead><tr><th>A</th><th align="right">B</th><th style="text-align: center">C</th></tr></thead><tbody><tr><td>1</td><td>2|3</td><td><p>multi</p><p>para</p></td></tr></tbody></table>'),
    '| A   |    B |     C      |\n| --- | ---: | :--------: |\n| 1   | 2\\|3 | multi para |',
  )
  // A table without <thead> uses its first row as the header.
  assert.equal(htmlToMarkdown('<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>'), '| a   | b   |\n| --- | --- |\n| c   | d   |')
})

test('code blocks keep their language', () => {
  assert.equal(htmlToMarkdown('<pre><code class="language-js">let a = 1\n</code></pre>'), '```js\nlet a = 1\n```')
  assert.equal(htmlToMarkdown('<pre><code>x</code></pre>', { codeBlockStyle: 'indented' }), '    x')
})

test('options', () => {
  assert.equal(htmlToMarkdown('<h2>Sub</h2>', { headingStyle: 'setext' }), 'Sub\n---')
  assert.equal(htmlToMarkdown('<em>i</em> <strong>b</strong>', { emDelimiter: '*', strongDelimiter: '__' }), '*i* __b__')
  assert.match(htmlToMarkdown('<a href="https://x.com">x</a>', { linkStyle: 'referenced' }), /\[x\]\[1\]\n\n\[1\]: https:\/\/x\.com/)
  assert.equal(htmlToMarkdown('<table><tr><td>a</td><td>bbbb</td></tr></table>', { tidy: false }), '| a | bbbb |\n| --- | --- |')
})

test('Markdown → HTML → Markdown keeps the meaning', () => {
  const md = '# Title\n\nA **bold** and _italic_ line with a [link](https://x.com).\n\n- one\n- two\n\n1. first\n2. second\n\n> quote\n\n```js\ncode()\n```\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n\n~~struck~~'
  const marked = new Marked({ gfm: true })
  const html = marked.parse(md)
  assert.equal(marked.parse(htmlToMarkdown(html)), html)
})

test('spec', () => {
  const spec = htmlToMarkdownSpec
  const result = spec.run(spec.input.sample, optionDefaults(spec.options))
  assert.match(result.output, /^# Release notes/)
  assert.doesNotMatch(result.output, /not copied/)
  assert.equal(spec.run('<script>x</script>', optionDefaults(spec.options)).note, 'This HTML has no visible content to convert.')
})
