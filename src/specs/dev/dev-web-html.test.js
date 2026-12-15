import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatHtml, htmlFormatter, tokenizeHtml, minifyHtml, htmlMinifier } from './dev-web-html.js'
import { specValues } from '../util.js'

// Tag names and the visible characters, ignoring white space: a minifier must keep both.
const shape = html => ({
  tags: tokenizeHtml(html).filter(t => t.type === 'open' || t.type === 'close').map(t => `${t.type === 'close' ? '/' : ''}${t.name.toLowerCase()}`),
  text: tokenizeHtml(html).filter(t => t.type === 'text').map(t => t.text).join('').replace(/\s+/g, ''),
})

test('formatter', () => {
  const out = formatHtml('<div><p>Hi <b>there</b></p><ul><li>a</li></ul></div>')
  assert.equal(out, '<div>\n  <p>Hi <b>there</b></p>\n  <ul>\n    <li>a</li>\n  </ul>\n</div>')
  assert.equal(formatHtml('<div><p>x</p></div>', { indent: '4' }), '<div>\n    <p>x</p>\n</div>')
  assert.match(formatHtml('<input type="text" name="q" placeholder="Search" required>', { wrapAttributes: 'force' }), /\n\s+name="q"/)
  const sample = htmlFormatter.run(htmlFormatter.input.sample, specValues(htmlFormatter)).output
  assert.match(sample, /^<!DOCTYPE html>\n<html lang="en">\n<head>\n {2}<meta charset="utf-8">/)
  assert.equal(formatHtml(sample), sample, 'formatting twice changes nothing')
  assert.deepEqual(shape(sample), shape(htmlFormatter.input.sample))
})

test('tokenizer: attributes, raw text and odd markup', () => {
  const [div] = tokenizeHtml('<div title="a > b" data-x=\'y "z"\' hidden data-n=5>')
  assert.deepEqual(div.attrs.map(a => [a.name, a.value, a.quote]), [['title', 'a > b', '"'], ['data-x', 'y "z"', "'"], ['hidden', null, ''], ['data-n', '5', '']])
  const script = tokenizeHtml('<script>if (a < b && c) { x = "</p>" }</script><p>')
  assert.deepEqual(script.map(t => t.type), ['open', 'raw', 'close', 'open'])
  assert.equal(script[1].text, 'if (a < b && c) { x = "</p>" }')
  assert.deepEqual(tokenizeHtml('a < b <3').map(t => t.type), ['text'])
  assert.deepEqual(tokenizeHtml('<!doctype html><!-- c --><?php echo 1 ?><br/>').map(t => t.type), ['doctype', 'comment', 'pi', 'open'])
  assert.equal(tokenizeHtml('<br/>')[0].selfClosing, true)
})

test('minifier: white space', () => {
  assert.equal(minifyHtml('<p>Hello <b>world</b> !</p>'), '<p>Hello <b>world</b> !</p>', 'spaces next to inline elements show')
  assert.equal(minifyHtml('<ul>\n  <li>a</li>\n  <li>b</li>\n</ul>'), '<ul><li>a</li><li>b</li></ul>')
  assert.equal(minifyHtml('<p>\n   Some\n   text   here\n</p>'), '<p>Some text here</p>')
  assert.equal(minifyHtml('<span>a</span>\n\n<span>b</span>'), '<span>a</span> <span>b</span>')
  assert.equal(minifyHtml('<pre>\n  a   b\n</pre>\n<p> x </p>'), '<pre>\n  a   b\n</pre><p>x</p>')
  assert.equal(minifyHtml('<pre><code>  a\n  b</code></pre>'), '<pre><code>  a\n  b</code></pre>')
  assert.equal(minifyHtml('<textarea>\n  keep  this\n</textarea>'), '<textarea>\n  keep  this\n</textarea>')
  assert.equal(minifyHtml('<li>a</li> <li>b</li>', { whitespace: 'conservative' }), '<li>a</li> <li>b</li>')
  assert.equal(minifyHtml('<p>a  \n b</p>', { whitespace: 'keep' }), '<p>a  \n b</p>')
  assert.equal(minifyHtml('</style>\n  <script></script>\n'), '</style><script></script>')
  assert.equal(minifyHtml('<p>a <script>x()</script> b</p>'), '<p>a <script>x()</script> b</p>')
  assert.equal(minifyHtml('a&nbsp; &nbsp;b\u00A0\u00A0c'), 'a&nbsp; &nbsp;b\u00A0\u00A0c', 'no-break spaces are not white space')
})

test('minifier: comments, attributes, CSS and JSON', () => {
  assert.equal(minifyHtml('<!--[if IE]><p>IE</p><![endif]--><!-- gone -->x'), '<!--[if IE]><p>IE</p><![endif]-->x')
  assert.equal(minifyHtml('<!-- keep -->x', { removeComments: false }), '<!-- keep -->x')
  assert.equal(minifyHtml('<input value=a/b disabled=disabled CHECKED="" type=checkbox>'), '<input value="a/b" disabled CHECKED type="checkbox">')
  assert.equal(minifyHtml('<input disabled="disabled">', { collapseBooleans: false }), '<input disabled="disabled">')
  assert.equal(minifyHtml('<div   class="a  b"\n   id="x" >y</div >'), '<div class="a  b" id="x">y</div>')
  assert.equal(minifyHtml('<a href="/x" class="b c" title="d">e</a>', { removeQuotes: true }), '<a href=/x class="b c" title=d>e</a>')
  assert.equal(minifyHtml('<div data-x=\'say "hi"\'></div>'), '<div data-x=\'say "hi"\'></div>')
  assert.equal(minifyHtml('<script type="text/javascript">a()</script><style type="text/css">a { color : red }</style><link rel="stylesheet" type="text/css" href="a.css">'), '<script>a()</script><style>a{color:red}</style><link rel="stylesheet" href="a.css">')
  assert.equal(minifyHtml('<script type="module">a()</script>'), '<script type="module">a()</script>')
  assert.equal(minifyHtml('<p style="color : red ; margin : 0 auto ;">x</p>'), '<p style="color:red;margin:0 auto">x</p>')
  assert.equal(minifyHtml('<p style="font-family:&quot;A B&quot;; color : red">x</p>'), '<p style="font-family:&quot;A B&quot;; color : red">x</p>')
  assert.equal(minifyHtml('<script type="application/ld+json">\n { "a" : [1, 2] }\n</script>'), '<script type="application/ld+json">{"a":[1,2]}</script>')
  assert.equal(minifyHtml('<script type="application/json">{ broken </script>'), '<script type="application/json">{ broken </script>')
  assert.equal(minifyHtml('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>'), '<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>')
})

test('minifying keeps tags and text, and minifying twice changes nothing', () => {
  const corpus = [htmlMinifier.input.sample, htmlFormatter.input.sample, '<table>\n<tr>\n<td> 1 </td>\n<td>2</td>\n</tr>\n</table>\n<p>Hi <a href="#">there</a>, <em>you</em>.</p>']
  for (const html of corpus) {
    const once = minifyHtml(html)
    assert.deepEqual(shape(once), shape(html))
    assert.equal(minifyHtml(once), once)
    assert.ok(once.length <= html.length)
  }
})

test('the minifier spec', () => {
  const out = htmlMinifier.run(htmlMinifier.input.sample, specValues(htmlMinifier))
  assert.match(out.output, /^<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>My {3}page<\/title><style>body\{margin:0;font-family:system-ui,sans-serif\}\.note\{color:#f00\}<\/style><script type="application\/ld\+json">\{"@context"/)
  assert.match(out.output, /<pre>\n {2}keep {3}this\n {5}exactly\n {2}<\/pre>/)
  assert.match(out.output, /<input type="checkbox" checked disabled> <button type="submit">Send<\/button>/)
  assert.match(out.note, /1 inline script was left as written/)
  assert.equal(htmlMinifier.run('Hello world 123', specValues(htmlMinifier)).output, 'Hello world 123')
})
