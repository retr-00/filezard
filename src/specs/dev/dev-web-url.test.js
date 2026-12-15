import { test } from 'node:test'
import assert from 'node:assert/strict'
import { domainToUnicode } from 'node:url'
import {
  readUrl, punycodeDecode, hostnameToUnicode, splitQuery, parseUrlParts, urlParser,
  isTrackingParam, unwrapRedirect, cleanUrl, findUrls, cleanUrlsInText, urlCleaner, utmCleaner,
  pairsToObject, queryFromInput, queryStringParser, encodeComponent, readPairLines, jsonToPairs, buildQuery, appendQuery,
  queryStringBuilder, utmValue, buildUtmUrl, utmBuilder,
} from './dev-web-url.js'
import { specValues } from '../util.js'

test('readUrl adds a scheme only when one is clearly missing', () => {
  assert.equal(readUrl('example.com/a?b=1').url.href, 'https://example.com/a?b=1')
  assert.equal(readUrl('example.com').assumed, 'https://')
  assert.equal(readUrl('localhost:3000/api').url.href, 'https://localhost:3000/api')
  assert.equal(readUrl('//cdn.example.com/x.js').url.href, 'https://cdn.example.com/x.js')
  assert.equal(readUrl('http://example.com').assumed, '')
  assert.equal(readUrl('mailto:ada@example.com').url.protocol, 'mailto:')
  assert.equal(readUrl('münchen.de/karte').url.hostname, 'xn--mnchen-3ya.de')
  assert.match(readUrl('').error, /Enter a URL/)
  assert.match(readUrl('https://exa mple.com').error, /spaces/)
  assert.match(readUrl('Hello world 123').error, /spaces/)
  assert.match(readUrl('http://').error, /not a valid URL/)
})

test('Punycode decoding matches Node for international domain names', () => {
  assert.equal(punycodeDecode('mnchen-3ya'), 'münchen')
  assert.equal(punycodeDecode('bcher-kva'), 'bücher')
  for (const host of ['例子.测试', 'пример.испытание', 'مثال.إختبار', 'bücher.example', 'ñandú.com.ar', '😀.example']) {
    const ascii = new URL(`http://${host}/`).hostname
    assert.equal(hostnameToUnicode(ascii), domainToUnicode(ascii), host)
  }
  assert.equal(hostnameToUnicode('example.com'), 'example.com')
  assert.equal(hostnameToUnicode('xn--!!!.com'), 'xn--!!!.com', 'invalid labels are left alone')
  assert.throws(() => punycodeDecode('99999999999'))
})

test('splitQuery decodes names and values and keeps the raw text', () => {
  assert.deepEqual(splitQuery('?a=1&b=caf%C3%A9+au+lait&c&d=').map(p => [p.key, p.value, p.hasEquals]), [['a', '1', true], ['b', 'café au lait', true], ['c', '', false], ['d', '', true]])
  assert.equal(splitQuery('x=a+b', { plusAsSpace: false })[0].value, 'a+b')
  const broken = splitQuery('x=%E0%A4%A')[0]
  assert.equal(broken.broken, true)
  assert.equal(broken.value, '%E0%A4%A')
  assert.deepEqual(splitQuery(''), [])
  assert.deepEqual(splitQuery('&&a=1&&').map(p => p.key), ['a'])
})

test('URL parser lists every part', () => {
  const { parts, json } = parseUrlParts('https://ana:s3cret@xn--mnchen-3ya.example.de:8443/shop/caf%C3%A9/menu.html?lang=de&tag=a&tag=b#top')
  const get = label => parts.find(p => p[0] === label)?.[1]
  assert.equal(get('Scheme'), 'https')
  assert.equal(get('Username'), 'ana')
  assert.equal(get('Password'), 's3cret')
  assert.equal(get('Host'), 'xn--mnchen-3ya.example.de')
  assert.equal(get('Host (as people read it)'), 'münchen.example.de')
  assert.equal(get('Port'), '8443')
  assert.equal(get('Path (decoded)'), '/shop/café/menu.html')
  assert.equal(get('Path segment 2'), 'café')
  assert.equal(get('Query: lang'), 'de')
  assert.equal(get('Fragment'), 'top')
  assert.equal(get('Top-level domain'), 'de')
  assert.deepEqual(json.query.tag, ['a', 'b'])
  assert.equal(parseUrlParts('http://127.0.0.1/').parts.find(p => p[0] === 'Host type')[1], 'IPv4 address')
  assert.equal(parseUrlParts('https://example.com').parts.find(p => p[0] === 'Port')[1], '443 (default for https)')
  const out = urlParser.run(urlParser.input.sample, specValues(urlParser))
  assert.equal(JSON.parse(out.output).hostnameUnicode, 'münchen.example.de')
  assert.ok(out.table.rows.length > 10)
  assert.match(urlParser.run('example.com', {}).note, /https:\/\/ was assumed/)
  assert.ok(urlParser.run('Hello world 123', {}).error)
})

test('tracking parameters are recognised, site rules apply only on their sites', () => {
  for (const name of ['utm_source', 'UTM_Medium', 'utm_whatever', 'fbclid', 'gclid', 'msclkid', 'mc_eid', '_hsenc', 'hsa_cam', 'mtm_campaign']) {
    assert.equal(isTrackingParam(name, 'example.com'), true, name)
  }
  for (const name of ['id', 'page', 'q', 'ref', 'si', 'tag', 't', 'v', 'pk']) assert.equal(isTrackingParam(name, 'example.com'), false, name)
  assert.equal(isTrackingParam('si', 'youtu.be'), true)
  assert.equal(isTrackingParam('t', 'youtu.be'), false, 'the timestamp stays')
  assert.equal(isTrackingParam('ref', 'www.amazon.co.uk'), true)
  assert.equal(isTrackingParam('pd_rd_w', 'www.amazon.de'), true)
  assert.equal(isTrackingParam('ved', 'www.google.com'), true)
  assert.equal(isTrackingParam('q', 'www.google.com'), false)
  assert.equal(isTrackingParam('fbclid', 'example.com', 'utm'), false)
  assert.equal(isTrackingParam('anything', 'example.com', 'all'), true)
})

test('cleanUrl removes only what it should and keeps the rest exactly', () => {
  assert.equal(cleanUrl('https://example.com/p?id=42&utm_source=x&utm_medium=y&b=%20c#frag').url, 'https://example.com/p?id=42&b=%20c#frag')
  assert.equal(cleanUrl('https://example.com/?utm_source=x').url, 'https://example.com/')
  assert.equal(cleanUrl('https://example.com/?a=1&fbclid=abc', { removeHash: true }).url, 'https://example.com/?a=1')
  assert.equal(cleanUrl('https://example.com/?a=1#x', { removeHash: true }).url, 'https://example.com/?a=1')
  assert.equal(cleanUrl('https://example.com/?a=1&b=2', { mode: 'all' }).url, 'https://example.com/')
  assert.equal(cleanUrl('https://example.com/?ref=1&sid=2', { extra: ['s*'] }).url, 'https://example.com/?ref=1')
  assert.equal(cleanUrl('https://example.com/?utm_source=a&gclid=b', { keep: ['gclid'] }).url, 'https://example.com/?gclid=b')
  assert.equal(cleanUrl('https://example.com/?a=1').url, 'https://example.com/?a=1')
  assert.equal(cleanUrl('https://example.com/?').url, 'https://example.com/?')
  const r = cleanUrl('https://example.com/?utm_campaign=spring%20sale&x=1')
  assert.deepEqual(r.removed, [{ key: 'utm_campaign', value: 'spring sale' }])
})

test('redirect links are unwrapped to their destination', () => {
  assert.equal(unwrapRedirect('https://www.google.com/url?q=https://example.org/a?b%3D1&sa=D'), 'https://example.org/a?b=1')
  assert.equal(unwrapRedirect('https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.org%2F%3Fx%3D1&h=AT0'), 'https://example.org/?x=1')
  assert.equal(unwrapRedirect('https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.org%2Fpage&data=05'), 'https://example.org/page')
  assert.equal(unwrapRedirect('https://www.google.com/url?q=javascript:alert(1)'), null, 'only web addresses')
  assert.equal(unwrapRedirect('https://example.com/url?q=https://x.org'), null)
  const r = cleanUrl('https://www.google.com/url?q=https://shop.example.org/item?color%3Dred%26utm_source%3Dg&sa=D')
  assert.equal(r.url, 'https://shop.example.org/item?color=red')
  assert.equal(r.unwrapped, true)
  assert.equal(cleanUrl('https://www.google.com/url?q=https://example.org/', { unwrap: false }).url, 'https://www.google.com/url?q=https://example.org/')
})

test('URLs are found in text without the punctuation around them', () => {
  assert.deepEqual(findUrls('See https://example.com/a?b=1. And (https://example.com/wiki/Foo_(bar)), ok?').map(f => f.url), [
    'https://example.com/a?b=1', 'https://example.com/wiki/Foo_(bar)',
  ])
  assert.deepEqual(findUrls('no links here'), [])
  const { output, results } = cleanUrlsInText('A https://a.com/?utm_source=x, B http://b.com/?fbclid=1!', { mode: 'tracking', unwrap: true, keep: [], extra: [] })
  assert.equal(output, 'A https://a.com/, B http://b.com/!')
  assert.equal(results.length, 2)
})

test('URL cleaner and UTM cleaner specs', () => {
  const out = urlCleaner.run(urlCleaner.input.sample, specValues(urlCleaner))
  assert.match(out.output, /^Read this: https:\/\/www\.example\.com\/blog\/post\?id=42\.$/m)
  assert.match(out.output, /^https:\/\/shop\.example\.org\/item\?color=red&size=M$/m)
  assert.match(out.output, /^https:\/\/youtu\.be\/dQw4w9WgXcQ\?t=42$/m)
  assert.equal(out.stats[0].value, '3')
  assert.equal(urlCleaner.run('Hello world 123', specValues(urlCleaner)).note, 'No web addresses starting with http:// or https:// were found.')
  assert.equal(urlCleaner.run('https://a.com/?x=1', specValues(urlCleaner)).note, 'These links are already clean.')

  assert.ok(!utmCleaner.options.some(o => ['mode', 'unwrap', 'keep', 'extra'].includes(o.key)))
  const utm = utmCleaner.run('https://a.com/?utm_source=x&fbclid=y&utm_medium=z', specValues(utmCleaner))
  assert.equal(utm.output, 'https://a.com/?fbclid=y')
  const google = utmCleaner.run('https://www.google.com/url?q=https://a.com/', specValues(utmCleaner))
  assert.equal(google.output, 'https://www.google.com/url?q=https://a.com/', 'the UTM page does not unwrap links')
  assert.match(utmCleaner.run(utmCleaner.input.sample, specValues(utmCleaner)).output, /^https:\/\/www\.example\.com\/pricing\?plan=pro$/m)
})

test('query string parser builds JSON, with or without nested brackets', () => {
  const pairs = splitQuery('a=1&a=2&f[color]=red&f[size][]=M&f[size][]=L&list[]=x&__proto__=p')
  const flat = pairsToObject(pairs).object
  assert.deepEqual(JSON.parse(JSON.stringify(flat)), { a: ['1', '2'], 'f[color]': 'red', 'f[size][]': ['M', 'L'], 'list[]': 'x', ['__proto__']: 'p' })
  const nested = pairsToObject(pairs, { nested: true })
  assert.equal(nested.clashed, false)
  assert.equal(JSON.stringify(nested.object), '{"a":["1","2"],"f":{"color":"red","size":["M","L"]},"list":["x"],"__proto__":"p"}')
  assert.equal(Object.getPrototypeOf({}).polluted, undefined)
  const clash = pairsToObject(splitQuery('a=1&a[b]=2'), { nested: true })
  assert.equal(clash.clashed, true)
  assert.deepEqual(JSON.parse(JSON.stringify(clash.object)), { a: '1', 'a[b]': '2' })
  assert.deepEqual(queryFromInput('https://x.com/p?a=1#h'), { query: '?a=1', from: 'url' })
  assert.deepEqual(queryFromInput('https://x.com/cb#access_token=abc&state=1'), { query: 'access_token=abc&state=1', from: 'hash' })
  assert.deepEqual(queryFromInput('?a=1'), { query: 'a=1', from: 'text' })
  assert.deepEqual(queryFromInput('/path?a=1#x'), { query: 'a=1', from: 'text' })

  const run = (input, o = {}) => queryStringParser.run(input, specValues(queryStringParser, o))
  const sample = run(queryStringParser.input.sample)
  assert.deepEqual(JSON.parse(sample.output), { q: 'café au lait', page: '2', filter: { color: 'red', size: ['M', 'L'] }, debug: '', empty: '' })
  assert.equal(sample.table.rows.find(r => r[1] === 'debug')[2], '(no value)')
  assert.equal(JSON.parse(run('x=a+b', { plusAsSpace: false }).output).x, 'a+b')
  assert.match(run('https://example.com/').error, /no query string/)
  assert.ok(run('Hello world 123').output, 'a bare word is a parameter without a value')
})

test('query string builder encodes lines and JSON', () => {
  assert.equal(encodeComponent('a b&c=d/é'), 'a%20b%26c%3Dd%2F%C3%A9')
  assert.equal(encodeComponent('a b', '+'), 'a+b')
  assert.deepEqual(readPairLines('a=1\n\n# note\nb: two words\nc\td\nflag\nurl=https://x.com/?a=b'), [
    { key: 'a', value: '1' }, { key: 'b', value: 'two words' }, { key: 'c', value: 'd' }, { key: 'flag', value: '' }, { key: 'url', value: 'https://x.com/?a=b' },
  ])
  const json = { q: 'x', tags: ['a', 'b'], f: { min: 1, max: null }, deep: [{ id: 1 }] }
  assert.deepEqual(jsonToPairs(json).map(p => `${p.key}=${p.value}`), ['q=x', 'tags=a', 'tags=b', 'f[min]=1', 'f[max]=', 'deep[0][id]=1'])
  assert.deepEqual(jsonToPairs(json, { arrays: 'brackets' }).map(p => p.key).slice(1, 3), ['tags[]', 'tags[]'])
  assert.deepEqual(jsonToPairs(json, { arrays: 'indexed' }).map(p => p.key).slice(1, 3), ['tags[0]', 'tags[1]'])
  assert.equal(jsonToPairs(json, { arrays: 'comma' })[1].value, 'a,b')
  assert.throws(() => jsonToPairs([1, 2]), /must be an object/)
  assert.equal(buildQuery([{ key: 'b', value: '' }, { key: 'a', value: 'x y' }], { sort: true }), 'a=x%20y&b=')
  assert.equal(buildQuery([{ key: 'b', value: '' }, { key: 'a', value: 'x y' }], { skipEmpty: true, spaces: '+' }), 'a=x+y')
  assert.equal(appendQuery('https://x.com/p', 'a=1'), 'https://x.com/p?a=1')
  assert.equal(appendQuery('https://x.com/p?z=0#top', 'a=1'), 'https://x.com/p?z=0&a=1#top')
  assert.equal(appendQuery('https://x.com/p?', 'a=1'), 'https://x.com/p?a=1')

  const run = (input, o = {}) => queryStringBuilder.run(input, specValues(queryStringBuilder, o))
  assert.equal(run(queryStringBuilder.input.sample).output, 'q=caf%C3%A9%20au%20lait&page=2&sort=price%3Aasc&filters=in%20stock%20%26%20on%20sale')
  assert.equal(run('a=1', { base: 'https://x.com/s' }).output, 'https://x.com/s?a=1')
  assert.equal(run('{"q":"a b","n":[1,2]}', { spaces: '+' }).output, 'q=a+b&n=1&n=2')
  assert.match(run('{"q": oops}').error, /cannot be read/)
  assert.match(run('=1').error, /needs a name/)
  // What we build, the parser reads back.
  const built = run('name=Ada Lovelace\nlang=en&fr\nemoji=😀')
  assert.deepEqual(splitQuery(built.output).map(p => [p.key, p.value]), [['name', 'Ada Lovelace'], ['lang', 'en&fr'], ['emoji', '😀']])
})

test('UTM builder', () => {
  assert.equal(utmValue(' Spring Sale ', { spaces: '%20' }), 'Spring%20Sale')
  assert.equal(utmValue('Spring Sale', { spaces: '_', lowercase: true }), 'spring_sale')
  assert.equal(utmValue('a b', { spaces: '+' }), 'a+b')
  const r = buildUtmUrl({ url: 'https://example.com/p?ref=1&utm_source=old#buy', source: 'Newsletter', medium: 'email', campaign: 'spring sale', term: '', content: '', id: '' })
  assert.equal(r.url, 'https://example.com/p?ref=1&utm_source=Newsletter&utm_medium=email&utm_campaign=spring%20sale#buy')
  assert.match(buildUtmUrl({ url: 'ftp://example.com', source: 'x' }).error, /http/)
  assert.match(buildUtmUrl({ url: 'https://example.com', source: ' ' }).error, /utm_source/)
  assert.match(buildUtmUrl({ url: '', source: 'x' }).error, /land on/)
  const run = o => utmBuilder.run('', specValues(utmBuilder, o))
  assert.equal(run({}).output, 'https://example.com/spring-sale?utm_source=newsletter&utm_medium=email&utm_campaign=spring_sale')
  assert.match(run({ medium: '', campaign: '' }).note, /utm_medium and utm_campaign/)
  assert.match(run({ url: 'example.com' }).note, /https:\/\/ was added/)
  assert.equal(new URL(run({ campaign: 'black friday', lowercase: true, spaces: '-' }).output).searchParams.get('utm_campaign'), 'black-friday')
})
