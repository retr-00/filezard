import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, cutWord, splitThread, threadMaker, THREAD_PLATFORMS } from './thread.js'
import { countX, countFor } from './count.js'
import { specValues } from '../util.js'

const WAVE = String.fromCodePoint(0x1f44b)
const words = text => text.replace(/\s+\d+\/\d+$|^\d+\/\d+\s+|\s+\(\d+\/\d+\)$/g, '').split(/\s+/).filter(Boolean)

// Twelve sentences of about 60 characters each.
const ESSAY = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} explains one small idea in plain words.`).join(' ')

test('short text stays one post, without a number', () => {
  const { posts } = splitThread('Just one short post.', { platform: 'x' })
  assert.deepEqual(posts, [{ text: 'Just one short post.', weight: 20 }])
  assert.deepEqual(splitThread('   \n\n', {}).posts, [])
})

test('posts fit the X limit, numbers included, and keep every word in order', () => {
  const { posts, limit } = splitThread(ESSAY, { platform: 'x' })
  assert.equal(limit, 280)
  assert.ok(posts.length >= 3)
  posts.forEach((post, i) => {
    assert.ok(countX(post.text).length <= 280, `post ${i + 1} is ${post.weight}`)
    assert.equal(post.weight, countX(post.text).length)
    assert.ok(post.text.endsWith(` ${i + 1}/${posts.length}`))
  })
  assert.deepEqual(posts.flatMap(post => words(post.text)), words(ESSAY))
})

test('posts end at sentence ends when sentences fit', () => {
  const { posts } = splitThread(ESSAY, { platform: 'x', numbering: 'none' })
  for (const post of posts) assert.match(post.text, /\.$/)
})

test('numbering styles', () => {
  const start = splitThread(ESSAY, { platform: 'x', numbering: 'start' }).posts
  assert.ok(start[0].text.startsWith('1/'))
  const paren = splitThread(ESSAY, { platform: 'x', numbering: 'paren' }).posts
  assert.match(paren[0].text, / \(1\/\d+\)$/)
  const none = splitThread(ESSAY, { platform: 'x', numbering: 'none' }).posts
  assert.ok(none.every(post => !/\d+\/\d+/.test(post.text.slice(-6))))
})

test('room for numbers grows when the thread reaches ten posts', () => {
  const text = 'word '.repeat(700) // about 3,500 characters
  const { posts } = splitThread(text, { platform: 'x' })
  assert.ok(posts.length >= 10)
  for (const post of posts) assert.ok(post.weight <= 280, post.text)
  assert.ok(posts[posts.length - 1].text.endsWith(`${posts.length}/${posts.length}`))
})

test('a word longer than a post is cut between characters', () => {
  const { posts } = splitThread('a'.repeat(700), { platform: 'x' })
  assert.deepEqual(posts.map(post => post.weight), [280, 280, 152])
  const emoji = splitThread(WAVE.repeat(200), { platform: 'x', numbering: 'none' }).posts
  for (const post of emoji) assert.ok(post.weight <= 280 && post.text.length % 2 === 0) // never half an emoji
})

test('links are never cut', () => {
  const link = `https://example.com/${'x'.repeat(400)}`
  // On X a link counts 23, so it fits in a post.
  const x = splitThread(`see ${link} ok`, { platform: 'x' })
  assert.equal(x.posts.length, 1)
  // On Bluesky it is longer than a post: it gets a post of its own and is flagged as over.
  const bluesky = splitThread(`see ${link} ok`, { platform: 'bluesky' })
  assert.ok(bluesky.posts.some(post => post.text.includes(link) && post.weight > 300))
  const out = threadMaker.run(`see ${link} ok`, specValues(threadMaker, { platform: 'bluesky' }))
  assert.match(out.note, /over the limit because a link/)
  // A long word holding a link is cut around the link, which stays whole.
  const link2 = `https://example.com/${'z'.repeat(30)}`
  const pieces = cutWord(`${'y'.repeat(30)}:${link2}`, 20, 'graphemes')
  assert.deepEqual(pieces.map(piece => piece.text), ['y'.repeat(20), `${'y'.repeat(10)}:`, link2])
})

test('cutWord keeps every character', () => {
  const word = `abc${WAVE}def`.repeat(20)
  const pieces = cutWord(word, 7, 'x')
  assert.equal(pieces.map(p => p.text).join(''), word)
  for (const piece of pieces) assert.ok(piece.weight <= 7)
})

test('--- lines and paragraph options start new posts', () => {
  const manual = splitThread('First part.\n---\nSecond part.', { platform: 'x' }).posts
  assert.deepEqual(manual.map(p => p.text), ['First part. 1/2', 'Second part. 2/2'])
  const joined = splitThread('Para one.\n\nPara two.', { platform: 'x' }).posts
  assert.deepEqual(joined.map(p => p.text), ['Para one.\n\nPara two.'])
  const split = splitThread('Para one.\n\nPara two.', { platform: 'x', paragraphs: true }).posts
  assert.deepEqual(split.map(p => p.text), ['Para one. 1/2', 'Para two. 2/2'])
})

test('tokens keep line breaks and paragraphs', () => {
  const tokens = tokenize('One two.\nThree\n\nFour')
  assert.deepEqual(tokens.map(t => [t.text, t.sep]), [['One', ''], ['two.', ' '], ['Three', '\n'], ['Four', '\n\n']])
  // Japanese has no spaces: sentences split after 。
  assert.deepEqual(tokenize('今日は晴れ。明日は雨。').map(t => t.text), ['今日は晴れ。', '明日は雨。'])
})

test('platform limits and counting rules', () => {
  assert.equal(splitThread('x', { platform: 'threads' }).limit, 500)
  assert.equal(splitThread('x', { platform: 'bluesky' }).limit, 300)
  assert.equal(splitThread('x', { platform: 'mastodon', limit: 1000 }).limit, 1000)
  assert.equal(splitThread('x', { platform: 'custom', limit: 5 }).limit, 20) // at least 20
  const threads = splitThread(`${WAVE} `.repeat(200), { platform: 'threads' }).posts
  for (const post of threads) assert.ok(countFor('threads', post.text) <= 500)
  assert.deepEqual(Object.keys(THREAD_PLATFORMS), ['x', 'threads', 'bluesky', 'mastodon', 'custom'])
})

test('the spec output, dividers and table', () => {
  const out = threadMaker.run(ESSAY, specValues(threadMaker))
  const posts = out.output.split('\n\n---\n\n')
  assert.equal(String(posts.length), out.stats.find(s => s.label === 'Posts').value)
  assert.equal(out.table.rows.length, posts.length)
  assert.deepEqual(out.table.columns, ['#', 'Post', 'Length'])
  const blank = threadMaker.run(ESSAY, specValues(threadMaker, { divider: 'blank' }))
  assert.ok(!blank.output.includes('---'))
  // Pasting the result back in splits at the same places.
  const again = threadMaker.run(out.output.replace(/ \d+\/\d+(?=\n|$)/g, ''), specValues(threadMaker))
  assert.equal(again.table.rows.length, posts.length)
})

test('splitting stays fast on long text', () => {
  const text = `${ESSAY} https://example.com/page ${WAVE}\n\n`.repeat(200) // about 150,000 characters
  for (const platform of ['x', 'threads', 'bluesky', 'mastodon']) {
    const started = Date.now()
    const { posts, limit } = splitThread(text, { platform })
    assert.ok(Date.now() - started < 3000, `${platform} took too long`)
    for (const post of posts) assert.ok(post.weight <= limit)
  }
})
