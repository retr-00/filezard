import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encode, query, readWebAddress, readServer, readTags, buildShareLinks, shareLinkGenerator, SHARE_TARGETS } from './share-links.js'
import { specValues } from '../util.js'

const PAGE = 'https%3A%2F%2Fexample.com%2Fpost'

const full = {
  url: 'example.com/post',
  title: 'It’s (new)',
  text: 'Hello & welcome',
  hashtags: 'news, #recipes',
  via: '@me',
  image: '',
  server: 'https://fosstodon.org/',
}

const linkFor = (result, id) => result.links.find(l => l.target.id === id)?.link

test('encoding is strict and never turns spaces into +', () => {
  assert.equal(encode("it's (a) test!*"), 'it%27s%20%28a%29%20test%21%2A')
  assert.equal(encode('a+b c'), 'a%2Bb%20c')
  assert.equal(query([['a', ''], ['b', 'x y'], ['c', 'é']]), 'b=x%20y&c=%C3%A9')
})

test('web addresses get https:// and anything else is refused', () => {
  assert.deepEqual(readWebAddress('example.com/post'), { url: 'https://example.com/post' })
  assert.deepEqual(readWebAddress('  https://Example.com  '), { url: 'https://example.com/' })
  assert.deepEqual(readWebAddress('example.com:8080/x'), { url: 'https://example.com:8080/x' })
  assert.deepEqual(readWebAddress(''), { url: '' })
  assert.match(readWebAddress('javascript:alert(1)').error, /must start with http/)
  assert.match(readWebAddress('mailto:me@example.com').error, /must start with http/)
  assert.match(readWebAddress('not a web address').error, /does not look like a web address/)
  assert.match(readWebAddress('localhost').error, /needs a full address/)
})

test('Mastodon servers and hashtags are read leniently', () => {
  assert.deepEqual(readServer('https://fosstodon.org/'), { server: 'fosstodon.org' })
  assert.deepEqual(readServer('@me@Mastodon.Social'), { server: 'mastodon.social' })
  assert.deepEqual(readServer(''), { server: 'mastodon.social' })
  assert.ok(readServer('bad server!').error)
  assert.deepEqual(readTags('news, #recipes  cooking;#2024'), ['news', 'recipes', 'cooking'])
})

test('every platform gets its documented or long-standing link format', () => {
  const result = buildShareLinks(full)
  assert.equal(result.error, undefined)
  assert.equal(linkFor(result, 'x'), `https://x.com/intent/tweet?text=Hello%20%26%20welcome&url=${PAGE}&hashtags=news%2Crecipes&via=me`)
  assert.equal(linkFor(result, 'facebook'), `https://www.facebook.com/sharer/sharer.php?u=${PAGE}`)
  assert.equal(linkFor(result, 'linkedin'), `https://www.linkedin.com/sharing/share-offsite/?url=${PAGE}`)
  assert.equal(linkFor(result, 'threads'), `https://www.threads.com/intent/post?text=Hello%20%26%20welcome&url=${PAGE}&tag=news`)
  const both = `Hello%20%26%20welcome%20%23news%20%23recipes%20${PAGE}`
  assert.equal(linkFor(result, 'bluesky'), `https://bsky.app/intent/compose?text=${both}`)
  assert.equal(linkFor(result, 'mastodon'), `https://fosstodon.org/share?text=${both}`)
  assert.equal(linkFor(result, 'reddit'), `https://www.reddit.com/submit?url=${PAGE}&title=It%E2%80%99s%20%28new%29`)
  assert.equal(linkFor(result, 'hacker-news'), `https://news.ycombinator.com/submitlink?u=${PAGE}&t=It%E2%80%99s%20%28new%29`)
  assert.equal(linkFor(result, 'whatsapp'), `https://wa.me/?text=Hello%20%26%20welcome%20${PAGE}`)
  assert.equal(linkFor(result, 'telegram'), `https://t.me/share/url?url=${PAGE}&text=Hello%20%26%20welcome`)
  assert.equal(linkFor(result, 'pinterest'), `https://www.pinterest.com/pin/create/button/?url=${PAGE}&description=Hello%20%26%20welcome`)
  // RFC 6068: spaces are %20 and line breaks %0D%0A in a mailto: body.
  assert.equal(linkFor(result, 'email'), `mailto:?subject=It%E2%80%99s%20%28new%29&body=Hello%20%26%20welcome%0D%0A%0D%0A${PAGE}`)
  assert.equal(linkFor(result, 'sms'), `sms:?&body=Hello%20%26%20welcome%20${PAGE}`)
  assert.equal(result.links.length, SHARE_TARGETS.length)
})

test('decoding a link gives back exactly what was typed', () => {
  const result = buildShareLinks({ ...full, text: 'Line one\nLine two: 100% + more?' })
  const x = new URL(linkFor(result, 'x'))
  assert.equal(x.searchParams.get('text'), 'Line one\nLine two: 100% + more?')
  assert.equal(x.searchParams.get('url'), 'https://example.com/post')
  const mail = linkFor(result, 'email')
  assert.equal(decodeURIComponent(mail.match(/body=([^&]*)/)[1]), 'Line one\r\nLine two: 100% + more?\r\n\r\nhttps://example.com/post')
})

test('platforms that need a page link are skipped without one', () => {
  const result = buildShareLinks({ text: 'Just words' })
  assert.deepEqual(result.skipped.map(t => t.id), ['facebook', 'linkedin', 'reddit', 'hacker-news', 'telegram', 'pinterest'])
  assert.ok(linkFor(result, 'x').endsWith('?text=Just%20words'))
  assert.equal(linkFor(result, 'mastodon'), 'https://mastodon.social/share?text=Just%20words')
  assert.deepEqual(buildShareLinks({}), { links: [], skipped: [] })
})

test('a title alone fills in the post text, so no link is left empty', () => {
  const result = buildShareLinks({ title: 'Big news' })
  assert.equal(linkFor(result, 'x'), 'https://x.com/intent/tweet?text=Big%20news')
  assert.equal(linkFor(result, 'whatsapp'), 'https://wa.me/?text=Big%20news')
  assert.equal(linkFor(result, 'email'), 'mailto:?subject=Big%20news')
  for (const { link } of result.links) assert.ok(!/[?&]$/.test(link), link)
  // With post text as well, the email body is the text, not the title again.
  assert.equal(linkFor(buildShareLinks({ title: 'T', text: 'Body' }), 'email'), 'mailto:?subject=T&body=Body')
})

test('bad input gives a plain error', () => {
  assert.match(buildShareLinks({ ...full, url: 'javascript:alert(1)' }).error, /page link must start with http/)
  assert.match(buildShareLinks({ ...full, image: 'ftp://example.com/a.jpg' }).error, /image link must start with http/)
  assert.match(buildShareLinks({ ...full, via: 'this_name_is_far_too_long' }).error, /up to 15 letters/)
  assert.match(buildShareLinks({ ...full, server: 'not a server' }).error, /mastodon\.social/)
})

test('output formats', () => {
  const run = format => shareLinkGenerator.run('', specValues(shareLinkGenerator, { url: 'example.com', text: 'Hi', format }))
  const list = run('list')
  assert.ok(list.output.startsWith('X: https://x.com/intent/tweet?text=Hi&url=https%3A%2F%2Fexample.com%2F'))
  assert.ok(run('links').output.split('\n').every(line => /^(https:|mailto:|sms:)/.test(line)))
  const html = run('html').output.split('\n')[0]
  assert.equal(html, '<a href="https://x.com/intent/tweet?text=Hi&amp;url=https%3A%2F%2Fexample.com%2F" target="_blank" rel="noopener noreferrer">Share on X</a>')
  assert.equal(run('markdown').output.split('\n')[0], '[Share on X](https://x.com/intent/tweet?text=Hi&url=https%3A%2F%2Fexample.com%2F)')
  assert.equal(list.table.rows.length, list.output.split('\n').length)
  assert.match(list.note, /Nothing is sent anywhere/)
})

test('the generator explains what to type when everything is empty', () => {
  const out = shareLinkGenerator.run('', specValues(shareLinkGenerator))
  assert.equal(out.output, '')
  assert.match(out.note, /Enter a page link/)
  assert.match(shareLinkGenerator.run('', specValues(shareLinkGenerator, { url: 'nope nope' })).error, /web address/)
})

test('HTML and Markdown links download as .html and .md files', () => {
  const expected = {
    list: ['share-links.txt', 'text/plain'],
    links: ['share-links.txt', 'text/plain'],
    html: ['share-links.html', 'text/html'],
    markdown: ['share-links.md', 'text/markdown'],
  }
  assert.deepEqual(Object.keys(expected), shareLinkGenerator.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(expected)) {
    const out = shareLinkGenerator.run('', specValues(shareLinkGenerator, { url: 'example.com/post', format }))
    assert.deepEqual([out.filename, out.type], file, format)
  }
  assert.match(shareLinkGenerator.run('', specValues(shareLinkGenerator, { url: 'example.com/post', format: 'html' })).output, /^<a href="https:\/\//)
  assert.equal(shareLinkGenerator.run('', specValues(shareLinkGenerator, { format: 'html' })).filename, undefined, 'nothing to download yet')
})
