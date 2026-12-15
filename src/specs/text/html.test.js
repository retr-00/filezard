import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeEntities, htmlToText, countTags } from './html.js'

test('decodeEntities', () => {
  assert.equal(decodeEntities('5 &lt; 6 &amp;&amp; 7 &gt; 3'), '5 < 6 && 7 > 3')
  assert.equal(decodeEntities('&#169; &#xA9; &#XA9; &copy;'), '© © © ©')
  assert.equal(decodeEntities('&eacute;&Eacute;&szlig;&yuml;&nbsp;&iquest;'), 'éÉßÿ\u00A0¿')
  assert.equal(decodeEntities('&euro;&mdash;&hellip;&rsquo;&trade;&alpha;&Omega;'), '€—…’™αΩ')
  assert.equal(decodeEntities('&unknown; &amp no semicolon'), '&unknown; &amp no semicolon')
  assert.equal(decodeEntities('&#0; &#xD800; &#x110000;'), '\uFFFD \uFFFD \uFFFD')
  assert.equal(decodeEntities('&#128512;'), '😀')
  assert.equal(decodeEntities('&amp;lt;'), '&lt;', 'decodes only once')
})

test('htmlToText: structure and hidden elements', () => {
  assert.equal(htmlToText('<p>Hello <b>world</b></p><p>Second</p>'), 'Hello world\n\nSecond')
  assert.equal(htmlToText('<script>alert(1)</script><style>p{}</style>Text'), 'Text')
  assert.equal(htmlToText('<html><head><title>T</title></head><body>Body</body></html>'), 'Body')
  assert.equal(htmlToText('<a title="a>b" href="x">link</a>'), 'link')
  assert.equal(htmlToText('<!-- comment -->Visible<!-- unterminated'), 'Visible')
  assert.equal(htmlToText('<!DOCTYPE html><p>x</p>'), 'x')
  assert.equal(htmlToText('<ul><li>One</li><li>Two</li></ul>'), 'One\nTwo')
  assert.equal(htmlToText('Line one<br>Line two<br/>Line three<BR />end'), 'Line one\nLine two\nLine three\nend')
  assert.equal(htmlToText('<table><tr><td>a</td><td>b</td></tr><tr><th>c</th> <th>d</th></tr></table>'), 'a\tb\nc\td')
  assert.equal(htmlToText('<p>\n   Spaced\n   text   </p>'), 'Spaced text')
  assert.equal(htmlToText('<script>alert(1)'), '')
  assert.equal(htmlToText(''), '')
})

test('htmlToText: line breaks between neighbouring blocks', () => {
  assert.equal(htmlToText('<div>a</div><div>b</div>'), 'a\nb')
  assert.equal(htmlToText('a<br><br>b'), 'a\n\nb')
  assert.equal(htmlToText('<p>a<br>b</p><p>c</p>'), 'a\nb\n\nc')
  assert.equal(htmlToText('<h1>T</h1>\n<p>Body</p>\n<ul>\n <li>1</li>\n <li>2</li>\n</ul>'), 'T\n\nBody\n\n1\n2')
  assert.equal(htmlToText('text with \u0001 marker-like characters'), 'text with marker-like characters')
})

test('htmlToText: text that only looks like markup is kept', () => {
  assert.equal(htmlToText('a < b and c > d'), 'a < b and c > d')
  assert.equal(htmlToText('I <3 you'), 'I <3 you')
  assert.equal(htmlToText('&lt;b&gt;not a tag&lt;/b&gt;'), '<b>not a tag</b>')
})

test('htmlToText: pre keeps its spacing', () => {
  assert.equal(htmlToText('<p>Code:</p><pre>\n  keep\n    this &amp; that</pre><p>after</p>'), 'Code:\n\n  keep\n    this & that\n\nafter')
})

test('htmlToText options', () => {
  assert.equal(htmlToText('<a href="https://x.com">X</a> and <a href="#top">top</a>', { links: true }), 'X (https://x.com) and top')
  assert.equal(htmlToText('<a href="https://x.com">https://x.com</a>', { links: true }), 'https://x.com')
  assert.equal(htmlToText('<p>a &amp; b</p>', { decode: false }), 'a &amp; b')
  assert.equal(htmlToText('<p>a</p><p>b</p>', { lineBreaks: false }), 'ab')
  assert.equal(htmlToText('<b>a  \n b</b>', { collapse: false, lineBreaks: false }), 'a  \n b')
  assert.equal(htmlToText('a&nbsp;&nbsp;b'), 'a\u00A0\u00A0b', 'no-break spaces are not collapsed')
})

test('countTags', () => {
  assert.equal(countTags('<p>a <b>b</b></p>'), 4)
  assert.equal(countTags('no tags < here'), 0)
})
