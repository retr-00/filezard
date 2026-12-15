import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  countX, countThreads, countMastodon, countGraphemes, findLinks, isEmoji, clusterWeight, countFor, postWarnings,
  socialCharacterCounter,
} from './count.js'
import { specValues } from '../util.js'
import { TEXT_LIMITS } from './platform-data.js'

const cp = (...codes) => String.fromCodePoint(...codes)
const ZWJ = cp(0x200d)
const VS16 = cp(0xfe0f)
const FAMILY = cp(0x1f468) + ZWJ + cp(0x1f469) + ZWJ + cp(0x1f467) // man, woman, girl
const WAVE = cp(0x1f44b)

test('X weighted length matches the examples in X’s counting docs', () => {
  assert.equal(countX(`Hello, world! ${WAVE}`).length, 16) // docs: parseTweet('Hello, world! 👋') → 16
  assert.equal(countX('https://example.com').length, 23) // every link counts 23
  assert.equal(countX(`cafe${cp(0x301)}`).length, 4) // NFD café is normalised to NFC first
  assert.equal(countX('café').length, 4)
  assert.equal(countX(cp(0x1f64b, 0x1f3fd)).length, 2) // emoji with a skin tone
  assert.equal(countX(cp(0x1f468) + ZWJ + cp(0x1f3a4)).length, 2) // ZWJ sequence
  assert.equal(countX(FAMILY).length, 2)
})

test('X weights by Unicode range (twitter-text v3 config)', () => {
  assert.equal(countX('日本語').length, 6) // CJK weighs 2
  assert.equal(countX('Привет').length, 6) // Cyrillic is in U+0000–U+10FF
  assert.equal(countX('“quotes”').length, 8) // U+201C and U+201D are in U+2010–U+201F
  assert.equal(countX('Wait…').length, 6) // U+2026 is outside every light range
  assert.equal(countX(cp(0x1f1ef, 0x1f1f5)).length, 2) // a flag
  assert.equal(countX(`1${VS16}${cp(0x20e3)}`).length, 2) // keycap
  assert.equal(countX('a\nb').length, 3)
  assert.equal(countX('').length, 0)
})

test('X counts links, including bare domains, as 23', () => {
  assert.equal(countX('Visit https://example.com/a/very/long/path?x=1 now').length, 6 + 23 + 4)
  assert.equal(countX('see example.com').length, 4 + 23)
  assert.equal(countX('bit.ly/abc').length, 23) // country code with a path
  assert.equal(countX('readme.md').length, 9) // country code without a path is not a link
  assert.equal(countX('user@example.com').length, 16) // an email address is not a link
  assert.equal(countX('https://example.com.').length, 24) // the full stop is not part of the link
  const x = countX('www.example.jp and example.co.uk and t.co')
  assert.equal(x.links, 3)
  assert.equal(x.length, 23 * 3 + 10)
})

test('link edges follow twitter-text: other scripts may touch a link, CJK ends one', () => {
  // A link may follow letters of other scripts, but not ASCII letters or digits.
  assert.equal(countX('詳細はhttps://example.com').length, 6 + 23)
  assert.equal(countX('abchttps://example.com').length, 22)
  assert.equal(countX('Visit_example.com').length, 17) // a bare domain may not follow _ - . or /
  // CJK, emoji and spaces end a link; Latin accents and Cyrillic continue it.
  assert.equal(countX(`https://example.com/a${'日'.repeat(200)}`).length, 23 + 400)
  assert.equal(countX('https://example.com/a👍').length, 23 + 2)
  assert.equal(countX('https://example.com/café?x=1').length, 23)
  assert.equal(countX('https://example.com/путь').length, 23)
  assert.equal(countX('https://example.com日本').length, 23 + 4)
  assert.deepEqual(findLinks('見てhttps://example.com/a日本').map(l => l.url), ['https://example.com/a'])
  assert.deepEqual(findLinks('see example.com/a日本').map(l => l.url), ['example.com/a'])
})

test('findLinks returns positions and trims punctuation and unmatched brackets', () => {
  const text = '(see https://en.wikipedia.org/wiki/Foo_(bar)) and www.bbc.co.uk/news, Node.js, e.g. 3.14'
  const links = findLinks(text)
  assert.deepEqual(links.map(l => l.url), ['https://en.wikipedia.org/wiki/Foo_(bar)', 'www.bbc.co.uk/news'])
  for (const link of links) assert.equal(text.slice(link.start, link.end), link.url)
  assert.deepEqual(findLinks('ftp://example.com and http://localhost'), [])
  assert.deepEqual(findLinks('example.com', { bare: false }), [])
  assert.deepEqual(findLinks(''), [])
})

test('Threads counts each emoji as its UTF-8 bytes', () => {
  assert.equal(countThreads(`Hi ${WAVE}`), 3 + 4)
  assert.equal(countThreads(FAMILY), 3 * 4 + 2 * 3)
  assert.equal(countThreads('日本語'), 3)
  assert.equal(countThreads('café'), 4)
})

test('Mastodon counts links as 23 and remote mentions without the server', () => {
  assert.equal(countMastodon('Hi @alice@example.social https://example.com/long/path'), 'Hi @alice '.length + 23)
  assert.equal(countMastodon('see example.com'), 15) // only links with http(s):// are shortened
  assert.equal(countMastodon(FAMILY), 1)
  assert.equal(countMastodon('mail me@example.com'), 19)
})

test('graphemes, emoji detection and per-character weights', () => {
  assert.equal(countGraphemes(`${FAMILY} ok`), 4)
  assert.ok(isEmoji(WAVE))
  assert.ok(isEmoji(FAMILY))
  assert.ok(isEmoji(`#${VS16}${cp(0x20e3)}`))
  assert.ok(isEmoji(cp(0x263a) + VS16)) // ☺ made an emoji with U+FE0F
  assert.ok(!isEmoji('©'))
  assert.ok(!isEmoji('a'))
  assert.equal(clusterWeight('x', 'a'), 1)
  assert.equal(clusterWeight('x', '日'), 2)
  assert.equal(clusterWeight('x', WAVE), 2)
  assert.equal(clusterWeight('threads', WAVE), 4)
  assert.equal(clusterWeight('graphemes', WAVE), 1)
  assert.equal(clusterWeight('utf16', WAVE), 2)
  assert.equal(countFor('utf16', `a${WAVE}`), 3)
  assert.throws(() => countFor('nope', 'a'))
})

test('warnings for hashtags, mentions, links and angle brackets', () => {
  const tags = Array.from({ length: 6 }, (_, i) => `#tag${String.fromCharCode(97 + i)}`).join(' ')
  const warnings = postWarnings(`${tags} <b>`)
  assert.ok(warnings.some(w => w.startsWith('Instagram and TikTok allow 5 hashtags')))
  assert.ok(warnings.some(w => w.startsWith('Threads uses only the first hashtag')))
  assert.ok(warnings.some(w => w.includes('cannot contain < or >')))
  const links = Array.from({ length: 6 }, (_, i) => `https://example.com/${i}`).join(' ')
  assert.ok(postWarnings(links).some(w => w.startsWith('Threads refuses posts with more than 5 links')))
  assert.deepEqual(postWarnings('Plain text #one'), [])
})

test('the counter lists each platform with its own count', () => {
  const input = `Big news ${WAVE} https://example.com/a/long/path`
  const out = socialCharacterCounter.run(input, specValues(socialCharacterCounter))
  const row = name => out.table.rows.find(r => r[0] === name)
  assert.deepEqual(row('X post'), ['X post', '280', String(9 + 2 + 1 + 23), String(280 - 35), 'Links 23, emoji and CJK 2'])
  assert.equal(row('Threads post')[2], String(9 + 4 + 1 + 'https://example.com/a/long/path'.length))
  assert.equal(row('Instagram caption')[2], String(input.length))
  assert.equal(row('Mastodon post')[1], '500')
  assert.equal(out.table.rows.length, TEXT_LIMITS.filter(l => l.group === 'posts').length)
  assert.ok(out.note.includes('Checked'))
  assert.equal(new Set(out.stats.map(s => s.label)).size, out.stats.length)
})

test('the counter shows how far over the limit a post is, and other groups and limits', () => {
  const long = 'a'.repeat(300)
  const posts = socialCharacterCounter.run(long, specValues(socialCharacterCounter, { mastodonLimit: 1000 }))
  assert.equal(posts.table.rows.find(r => r[0] === 'X post')[3], '20 over')
  assert.equal(posts.table.rows.find(r => r[0] === 'Mastodon post')[3], '700')
  const bios = socialCharacterCounter.run('Hello', specValues(socialCharacterCounter, { show: 'profiles' }))
  assert.ok(bios.table.rows.some(r => r[0] === 'Instagram bio'))
  assert.ok(!bios.table.rows.some(r => r[0] === 'X post'))
  const all = socialCharacterCounter.run('Hello', specValues(socialCharacterCounter, { show: 'all' }))
  assert.equal(all.table.rows.length, TEXT_LIMITS.length)
})

test('counting stays fast on long text', () => {
  const text = `Words and a link https://example.com/x ${WAVE} #tag @name. `.repeat(3000)
  const started = Date.now()
  socialCharacterCounter.run(text, specValues(socialCharacterCounter, { show: 'all' }))
  assert.ok(Date.now() - started < 3000)
})
