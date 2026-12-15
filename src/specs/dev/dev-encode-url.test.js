import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toWellFormed, percentEncode, percentDecode, queryParameters, urlCodec, urlDecoder,
  transliterate, slugify, slugGenerator,
} from './dev-encode-url.js'
import { specValues, visibleOptions } from '../util.js'

test('percent-encoding for a component, a whole URL and form data', () => {
  assert.equal(percentEncode('a b&c=d/é'), 'a%20b%26c%3Dd%2F%C3%A9')
  assert.equal(percentEncode("it's (fine)*!"), "it's%20(fine)*!")
  assert.equal(percentEncode("it's (fine)*!", { strict: true }), 'it%27s%20%28fine%29%2A%21')
  assert.equal(percentEncode('https://x.com/a b?q=é&r=1#top', { scope: 'uri' }), 'https://x.com/a%20b?q=%C3%A9&r=1#top')
  assert.equal(percentEncode('a b+c~é', { scope: 'form' }), 'a+b%2Bc%7E%C3%A9')
  assert.equal(percentEncode('😀'), '%F0%9F%98%80')
})

test('form encoding matches URLSearchParams', () => {
  const samples = ['Crème brûlée & coffee? 50% off / today only', "~!*'()-._ 👋\n\t", 'a+b=c&d']
  for (const text of samples) {
    assert.equal(percentEncode(text, { scope: 'form' }), new URLSearchParams({ a: text }).toString().slice(2))
  }
})

test('broken surrogates do not make encoding throw', () => {
  assert.equal(toWellFormed('a\uD800b'), 'a\uFFFDb')
  assert.equal(toWellFormed('😀'), '😀')
  assert.equal(percentEncode('a\uDC00'), 'a%EF%BF%BD')
})

test('decoding is forgiving and reports problems', () => {
  assert.deepEqual(percentDecode('caf%C3%A9%20%F0%9F%98%80'), { text: 'café 😀', stray: 0, badBytes: 0 })
  assert.equal(percentDecode('a+b%2Bc', { plusAsSpace: true }).text, 'a b+c')
  assert.equal(percentDecode('a+b').text, 'a+b')
  assert.deepEqual(percentDecode('100% sure %zz %4'), { text: '100% sure %zz %4', stray: 3, badBytes: 0 })
  const bad = percentDecode('%E9t%C3')
  assert.equal(bad.text, '\uFFFDt\uFFFD')
  assert.equal(bad.badBytes, 2)
  assert.equal(percentDecode('%%41').text, '%A')
})

test('encoding then decoding gives back the original', () => {
  const samples = ['Grüße 👋🏽 & friends', 'a+b c/d?e=f#g', '100% done', '', 'line one\nline two']
  for (const text of samples) {
    assert.equal(percentDecode(percentEncode(text)).text, text)
    assert.equal(percentDecode(percentEncode(text, { strict: true })).text, text)
    assert.equal(percentDecode(percentEncode(text, { scope: 'form' }), { plusAsSpace: true }).text, text)
  }
})

test('query parameters are listed for URLs and query strings', () => {
  assert.deepEqual(queryParameters('https://example.com/s?q=cr%C3%A8me+br%C3%BBl%C3%A9e&tag=a&tag=b#x'), [['q', 'crème brûlée'], ['tag', 'a'], ['tag', 'b']])
  assert.deepEqual(queryParameters('?a=1&b=two%20words'), [['a', '1'], ['b', 'two words']])
  assert.deepEqual(queryParameters('a=1&b=2'), [['a', '1'], ['b', '2']])
  assert.deepEqual(queryParameters('just some text'), [])
  assert.deepEqual(queryParameters('https://example.com/'), [])
  assert.deepEqual(queryParameters(''), [])
})

test('the URL tool and its decoder preset', () => {
  const encoded = urlCodec.run(urlCodec.input.sample, specValues(urlCodec))
  assert.equal(encoded.output, 'Cr%C3%A8me%20br%C3%BBl%C3%A9e%20%26%20coffee%3F%2050%25%20off%20%2F%20today%20only')
  assert.equal(urlCodec.run('a b\r\nc d', specValues(urlCodec)).output, 'a%20b\r\nc%20d', 'line breaks kept')
  assert.equal(urlCodec.run('a b\nc', specValues(urlCodec, { eachLine: false })).output, 'a%20b%0Ac')
  const decoded = urlDecoder.run(urlDecoder.input.sample, specValues(urlDecoder))
  assert.equal(decoded.output, 'https://example.com/search?q=crème brûlée&tags=dessert,french&page=2')
  assert.deepEqual(decoded.table.rows, [['q', 'crème brûlée'], ['tags', 'dessert,french'], ['page', '2']])
  assert.match(urlDecoder.run('50% off', specValues(urlDecoder)).note, /1 “%” sign not followed by two hex digits was left as written/)
  assert.deepEqual(visibleOptions(urlDecoder).map(o => o.key), ['plusAsSpace', 'eachLine'])
  assert.deepEqual(visibleOptions(urlCodec).map(o => o.key), ['mode', 'scope', 'strict', 'eachLine'])
})

test('transliteration to plain letters', () => {
  assert.equal(transliterate('Crème brûlée'), 'Creme brulee')
  assert.equal(transliterate('Straße in Łódź'), 'Strasse in Lodz')
  assert.equal(transliterate('Привет, мир! Ёлка, йогурт'), 'Privet, mir! Yolka, yogurt')
  assert.equal(transliterate('Αθήνα, Ελληνικά'), 'Athina, Ellinika')
  assert.equal(transliterate('Їжак і ґанок'), 'Yizhak i ganok')
})

test('slugs', () => {
  assert.equal(slugify('Hello, World!'), 'hello-world')
  assert.equal(slugify('  --Crème Brûlée: A Recipe--  '), 'creme-brulee-a-recipe')
  assert.equal(slugify('Tom & Jerry'), 'tom-and-jerry')
  assert.equal(slugify('Tom & Jerry', { ampersand: false }), 'tom-jerry')
  assert.equal(slugify('Don’t Stop Believin\''), 'dont-stop-believin')
  assert.equal(slugify('Привет, мир'), 'privet-mir')
  assert.equal(slugify('The Lord of the Rings', { stopWords: true }), 'lord-rings')
  assert.equal(slugify('The A', { stopWords: true }), 'the-a', 'keeps words when nothing else is left')
  assert.equal(slugify('Hello World', { separator: '_' }), 'hello_world')
  assert.equal(slugify('Hello World', { lowercase: false }), 'Hello-World')
  assert.equal(slugify('日本語のタイトル'), '')
  assert.equal(slugify('日本語 タイトル', { ascii: false }), '日本語-タイトル')
  assert.equal(slugify('Crème Brûlée', { ascii: false }), 'crème-brûlée')
  assert.equal(slugify('हिन्दी भाषा', { ascii: false }), 'हिन्दी-भाषा', 'combining vowel signs stay in the word')
  assert.equal(slugify('Emoji 👋 party 🎉'), 'emoji-party')
})

test('maximum length cuts at a word boundary', () => {
  assert.equal(slugify('the quick brown fox', { maxLength: 10 }), 'the-quick')
  assert.equal(slugify('the quick brown fox', { maxLength: 9 }), 'the-quick')
  assert.equal(slugify('the quick brown fox', { maxLength: 12 }), 'the-quick')
  assert.equal(slugify('supercalifragilistic', { maxLength: 5 }), 'super', 'one long word is cut')
  assert.equal(slugify('the quick', { maxLength: '' }), 'the-quick')
  assert.equal(slugify('a b c d', { maxLength: 100 }), 'a-b-c-d')
})

test('the slug tool works line by line', () => {
  const result = slugGenerator.run(slugGenerator.input.sample, specValues(slugGenerator))
  assert.equal(result.output, 'how-to-make-creme-brulee-at-home\n10-tips-and-tricks-for-faster-pages\nprivet-mir\nthe-lord-of-the-rings-dont-panic')
  assert.equal(slugGenerator.run('One\n\nTwo\n', specValues(slugGenerator)).output, 'one\n\ntwo\n')
  assert.equal(slugGenerator.run('One\nTwo', specValues(slugGenerator, { eachLine: false })).output, 'one-two')
  assert.match(slugGenerator.run('日本語', specValues(slugGenerator)).note, /1 line had no letters or digits left/)
})
