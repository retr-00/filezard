import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  HTML4_NAMES, namedReference, namedReferenceCount, numericReference, decodeEntities, encodeEntities,
  htmlEntityCodec, htmlEntityDecoder,
} from './dev-encode-html-entities.js'
import { LEGACY_NAMES } from './dev-encode-html-entity-data.js'
import { specValues, visibleOptions } from '../util.js'

const decode = (text, options) => decodeEntities(text, options).text
const encode = (text, options) => encodeEntities(text, options).text

test('the named reference table is complete', () => {
  assert.equal(namedReferenceCount(), 2125)
  assert.equal(LEGACY_NAMES.split(' ').length, 106)
  assert.equal(namedReference('amp'), '&')
  assert.equal(namedReference('eacute'), 'é')
  assert.equal(namedReference('Afr'), '\u{1D504}')
  assert.equal(namedReference('NotEqualTilde'), '≂\u0338', 'two code points')
  assert.equal(namedReference('check'), '✓')
  assert.equal(namedReference('nope'), undefined)
})

test('the HTML 4 names used for encoding all exist and are distinct', () => {
  assert.equal(HTML4_NAMES.length, 252)
  assert.equal(new Set(HTML4_NAMES).size, 252)
  const codePoints = HTML4_NAMES.map(name => {
    const value = namedReference(name)
    assert.ok(value, name)
    assert.equal([...value].length, 1, name)
    return value.codePointAt(0)
  })
  assert.equal(new Set(codePoints).size, 252)
})

test('decoding named references', () => {
  assert.equal(decode('&amp;&lt;&gt;&quot;&apos;'), '&<>"\'')
  assert.equal(decode('Caf&eacute; cr&egrave;me &mdash; &hellip; &euro;5'), 'Café crème — … €5')
  assert.equal(decode('&AMP; &LT; &check; &rarr;'), '& < ✓ →')
  assert.equal(decode('no references here'), 'no references here')
  assert.equal(decode(''), '')
})

test('decoding numeric references follows the HTML standard', () => {
  assert.equal(decode('&#233;&#xE9;&#XE9;&#x1F600;'), 'ééé😀')
  assert.equal(decode('&#0000065;'), 'A')
  assert.equal(decode('&#65'), 'A', 'missing semicolon')
  assert.equal(decode('&#65abc'), 'Aabc')
  assert.equal(decode('&#0;'), '\uFFFD')
  assert.equal(decode('&#x110000;'), '\uFFFD')
  assert.equal(decode('&#99999999999999999999;'), '\uFFFD')
  assert.equal(decode('&#xD800;'), '\uFFFD', 'surrogates are replaced')
  assert.equal(decode('&#128;&#150;&#x92;&#159;'), '€–’Ÿ', 'Windows-1252 remap')
  assert.equal(decode('&#x81;'), '\u0081', 'unmapped C1 control stays')
  assert.equal(decode('&#; &#x; &#xG;'), '&#; &#x; &#xG;', 'not references')
  assert.equal(numericReference(0x41), 'A')
})

test('names without a semicolon follow the attribute rule', () => {
  assert.equal(decode('&copy 2025'), '© 2025')
  assert.equal(decode('Tom &amp Jerry'), 'Tom & Jerry')
  assert.equal(decode('end &amp'), 'end &')
  assert.equal(decode('?a=1&copy=2'), '?a=1&copy=2')
  assert.equal(decode('&copyright'), '&copyright')
  assert.equal(decode('AT&T'), 'AT&T')
  assert.equal(decode('&copy 2025', { legacy: false }), '&copy 2025')
  assert.equal(decode('&eacute without semicolon'), 'é without semicolon')
  assert.equal(decode('&hellip without semicolon'), '&hellip without semicolon', 'not a legacy name')
})

test('unknown names are listed and left alone', () => {
  const result = decodeEntities('&foo; &bar; &foo; &amp;')
  assert.equal(result.text, '&foo; &bar; &foo; &')
  assert.deepEqual(result.unknown, ['&foo;', '&bar;'])
  assert.equal(result.decoded, 1)
})

test('encoding', () => {
  assert.equal(encode('<a href="x">Tom & Jerry\'s</a>'), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;')
  assert.equal(encode('"quotes" stay', { quotes: false }), '"quotes" stay')
  assert.equal(encode('Café © 😀 \u00A0'), 'Café © 😀 \u00A0', 'special scope leaves other characters')
  assert.equal(encode('Café © 😀\u00A0', { scope: 'nonascii' }), 'Caf&eacute; &copy; &#128512;&nbsp;')
  assert.equal(encode('Café 😀', { scope: 'nonascii', numeric: 'hex', named: false }), 'Caf&#xE9; &#x1F600;')
  assert.equal(encode('a\u0001b', { scope: 'nonascii' }), 'a&#1;b', 'control characters')
  assert.equal(encode('Hi\n<', { scope: 'all' }), '&#72;&#105;\n&lt;')
  assert.equal(encode('Hi\n', { scope: 'all', keepBreaks: false }), '&#72;&#105;&#10;')
  assert.equal(encode('⟨x⟩', { scope: 'nonascii' }), '&lang;x&rang;', 'HTML 4 names use the HTML5 code points')
  assert.equal(encodeEntities('a & b < c', {}).count, 2)
})

test('encoding then decoding gives back the original text', () => {
  const samples = [
    'Tom & Jerry <3 "quotes" \'single\'',
    'Grüße 👋🏽 日本語 \u200B zero width \u00AD soft hyphen',
    '&amp; already looks encoded &copy',
    'a\r\nb\tc',
    '',
  ]
  for (const text of samples) {
    for (const scope of ['special', 'nonascii', 'all']) {
      for (const named of [true, false]) {
        for (const numeric of ['dec', 'hex']) {
          assert.equal(decode(encode(text, { scope, named, numeric })), text, `${scope} ${named} ${numeric}: ${text}`)
        }
      }
    }
  }
})

test('the tool and its decoder preset', () => {
  const encoded = htmlEntityCodec.run(htmlEntityCodec.input.sample, specValues(htmlEntityCodec))
  assert.equal(encoded.output, '&lt;p class=&quot;note&quot;&gt;Café &amp; crème brûlée — “5 &gt; 3” © 2025 👋&lt;/p&gt;')
  const decoded = htmlEntityDecoder.run(htmlEntityDecoder.input.sample, specValues(htmlEntityDecoder))
  assert.equal(decoded.output, '<p>Café & crème brûlée — “5 > 3” © 2025 👋</p>')
  assert.equal(decoded.stats[0].value, '15')
  assert.match(htmlEntityDecoder.run('&nope; ok', specValues(htmlEntityDecoder)).note, /1 name is not an HTML reference and was left as written: &nope;/)
  assert.deepEqual(visibleOptions(htmlEntityDecoder).map(o => o.key), ['legacy'])
  assert.deepEqual(visibleOptions(htmlEntityCodec).map(o => o.key), ['mode', 'scope', 'named', 'numeric', 'quotes'])
})

test('long input stays fast', () => {
  const text = '&amp;&#233;'.repeat(50000)
  const start = performance.now()
  assert.equal(decode(text).length, 100000)
  assert.equal(encode('<é>'.repeat(50000), { scope: 'nonascii' }).length, 50000 * 16)
  assert.ok(performance.now() - start < 2000)
})
