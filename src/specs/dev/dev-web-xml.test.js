import { test } from 'node:test'
import assert from 'node:assert/strict'
import { XMLParser } from 'fast-xml-parser'
import { tokenizeXml, buildXmlTree, parseXml, printXml, xmlOutline, errorContext, xmlFormatter, xmlValidator, XmlError } from './dev-web-xml.js'
import { specValues } from '../util.js'

const errorOf = xml => {
  try { parseXml(xml) } catch (e) { assert.ok(e instanceof XmlError, String(e)); return e }
  return assert.fail(`expected an error for ${xml}`)
}
// What the document means, ignoring layout whitespace between elements.
const meaning = xml => new XMLParser({ ignoreAttributes: false, preserveOrder: true, commentPropName: '#comment', cdataPropName: '#cdata', trimValues: true }).parse(xml)

test('tokenizer', () => {
  const types = tokenizeXml('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY e "x>y">]><!-- c --><a x="1" y=\'2>\'>t<![CDATA[<b>]]><?pi d?></a>').map(t => t.type)
  assert.deepEqual(types, ['decl', 'doctype', 'comment', 'open', 'text', 'cdata', 'pi', 'close'])
  const open = tokenizeXml('<a x="1" y=\'two words\'/>')[0]
  assert.deepEqual(open.attrs.map(a => [a.name, a.value, a.quote]), [['x', '1', '"'], ['y', 'two words', "'"]])
  assert.equal(open.selfClosing, true)
})

test('pretty printing: indentation, mixed content, CDATA and xml:space', () => {
  const xml = '<r><a x="1"><b>text</b><c/><d></d></a><p>Hello <i>world</i>!</p><pre xml:space="preserve">  a\n  b </pre><s><![CDATA[ <x> ]]></s><!-- note --></r>'
  const tree = parseXml(xml)
  assert.equal(printXml(tree), '<r>\n  <a x="1">\n    <b>text</b>\n    <c/>\n    <d></d>\n  </a>\n  <p>Hello <i>world</i>!</p>\n  <pre xml:space="preserve">  a\n  b </pre>\n  <s><![CDATA[ <x> ]]></s>\n  <!-- note -->\n</r>\n')
  assert.equal(printXml(tree, { indent: '\t' }).split('\n')[2], '\t\t<b>text</b>')
  assert.equal(printXml(tree, { indent: '', comments: false }), '<r><a x="1"><b>text</b><c/><d></d></a><p>Hello <i>world</i>!</p><pre xml:space="preserve">  a\n  b </pre><s><![CDATA[ <x> ]]></s></r>')
  assert.match(printXml(tree, { collapseEmpty: true }), /<d\/>/)
  assert.equal(printXml(parseXml('<a>\n  \n</a>'), { collapseEmpty: true }), '<a/>\n')
})

test('formatting keeps the meaning, and formatting twice changes nothing', () => {
  const docs = [
    xmlFormatter.input.sample,
    '<?xml version="1.0"?>\n<!DOCTYPE note [\n  <!ENTITY sig "Regards">\n]>\n<note  to = "Tove"  from="Jani" >\n   <body>Don\'t forget &sig;!</body>\n</note>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g><rect width="10" height="10"/><text x="1" y="5">Hi &amp; bye</text></g></svg>',
    '<root>\n\n\n<child>  spaced  </child>   <child/>\n</root>',
  ]
  for (const xml of docs) {
    const tree = parseXml(xml)
    for (const indent of ['  ', '']) {
      const out = printXml(tree, { indent })
      assert.deepEqual(meaning(out), meaning(xml), xml.slice(0, 40))
      assert.equal(printXml(parseXml(out), { indent }), out, `idempotent: ${xml.slice(0, 40)}`)
    }
  }
})

test('well-formedness errors that the library alone lets through', () => {
  const cases = [
    ['<a/><b/>', /Only one root element/, 1, 5],
    ['<a/>junk', /Text is not allowed after the root element/, 1, 5],
    ['<a x="<"/>', /contains "<"/, 1, 7],
    ['<a>&nope;</a>', /entity &nope; is not defined/, 1, 4],
    ['<a>&#0;</a>', /character that XML does not allow/, 1, 4],
    ['<a>\u0001</a>', /U\+0001/, 1, 4],
    ['<a><!-- x -- y --></a>', /Comments cannot contain "--"/, 1, 4],
    ['<a>]]></a>', /"]]>" is not allowed/, 1, 4],
    [' <?xml version="1.0"?><a/>', /very first thing/, 1, 2],
  ]
  for (const [xml, message, line, column] of cases) {
    const e = errorOf(xml)
    assert.match(e.message, message, xml)
    assert.deepEqual([e.line, e.column], [line, column], xml)
  }
})

test('very deep documents are refused with a plain message', () => {
  const deep = '<a>'.repeat(5000) + '</a>'.repeat(5000)
  assert.match(errorOf(deep).message, /nested more than 1,000 levels/)
  const ok = '<a>'.repeat(900) + '</a>'.repeat(900)
  assert.equal(printXml(parseXml(ok), { indent: '' }), ok.replace(/<a><\/a>/, '<a></a>'))
})

test('errors reported by the library are reworded', () => {
  assert.match(errorOf('<a><b></a>').message, /Expected closing tag 'b'/)
  assert.match(errorOf('<a>AT&T</a>').message, /bare "&" must be written as &amp;/)
  assert.match(errorOf('<a checked/>').message, /every attribute needs one/)
  assert.match(errorOf('<a x="1" x="2"/>').message, /appears twice/)
  assert.match(errorOf('<a b="1"c="2"/>').message, /separated by a space/)
  assert.match(errorOf('<a>').message, /never closed/)
  assert.match(errorOf('Hello world 123').message, /must start with a tag/)
  assert.match(errorOf('   ').message, /no XML here/)
  const deep = errorOf('<a>\n  <b>\n</a>')
  assert.deepEqual([deep.line, deep.column], [3, 1])
})

test('entities declared in the DOCTYPE are accepted; external DTDs are noted, not checked', () => {
  assert.equal(buildXmlTree('<!DOCTYPE a [<!ENTITY e "x">]><a>&e; &#x1F600; &#65;</a>').root.name, 'a')
  const external = buildXmlTree('<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0//EN" "x.dtd"><html>&nbsp;</html>')
  assert.match(external.warnings[0], /external DTD/)
})

test('namespace prefixes without a declaration produce a warning', () => {
  assert.match(buildXmlTree('<x:a/>').warnings[0], /prefix "x:"/)
  assert.deepEqual(buildXmlTree('<x:a xmlns:x="u"><x:b xml:lang="en"/></x:a>').warnings, [])
})

test('outline and error context', () => {
  const tree = parseXml('<r><item><n/></item><item><n/></item><meta/></r>')
  assert.equal(xmlOutline(tree.root), 'r\n  item ×2\n    n\n  meta')
  assert.equal(errorContext('<a>\n  <b>\n</a>', 3, 1), '2 |   <b>\n3 | </a>\n  | ^')
  assert.equal(errorContext('x', 5, 1), '')
})

test('formatter and validator specs', () => {
  const fmt = xmlFormatter.run(xmlFormatter.input.sample, specValues(xmlFormatter))
  assert.equal(fmt.error, undefined)
  assert.match(fmt.output, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<!-- Book list -->\n<catalog/)
  assert.match(fmt.output, /\n {4}<summary>A <em>short<\/em> guide to tags &amp; attributes\.<\/summary>\n/)
  const min = xmlFormatter.run(xmlFormatter.input.sample, specValues(xmlFormatter, { mode: 'minify' }))
  assert.ok(!min.output.includes('\n  '))
  const bad = xmlFormatter.run('<a><b></a>', specValues(xmlFormatter))
  assert.match(bad.error, /^Line 1, column 7: /)
  assert.match(bad.output, /\^/)

  const ok = xmlValidator.run(xmlFormatter.input.sample, {})
  assert.equal(ok.stats[0].value, 'Yes')
  assert.equal(ok.stats[1].value, '<catalog>')
  assert.match(ok.note, /does not validate it against a DTD or XSD schema/)
  assert.match(ok.output, /book ×2/)
  const sample = xmlValidator.run(xmlValidator.input.sample, {})
  assert.match(sample.error, /^Not well-formed\. Line 3, column \d+: Expected closing tag 'author'/)
  assert.ok(xmlValidator.run('Hello world 123', {}).error)
})

test('the formatter saves its problem report as text, not as .xml', () => {
  const bad = xmlFormatter.run('<a><b></a>', specValues(xmlFormatter))
  assert.ok(bad.error && bad.output)
  assert.deepEqual([bad.filename, bad.type], ['xml-error.txt', 'text/plain'])
  const fmt = xmlFormatter.run(xmlFormatter.input.sample, specValues(xmlFormatter))
  assert.equal(fmt.filename, undefined, 'formatted XML keeps formatted.xml')
  assert.deepEqual([xmlFormatter.output.filename, xmlFormatter.output.type], ['formatted.xml', 'application/xml'])
})
