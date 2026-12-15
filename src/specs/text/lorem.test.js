import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WORDS, sentence, generateLorem, loremIpsum } from './lorem.js'
import { countWords, splitSentences } from './stats.js'
import { optionDefaults } from './spec-utils.js'

// A small deterministic generator so the tests do not depend on Math.random.
function seeded(seed = 42) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

test('sentences use only the word list and end with a full stop', () => {
  const random = seeded()
  for (let i = 0; i < 50; i++) {
    const s = sentence(random)
    assert.match(s, /^[A-Z][a-z]+(?:,? [a-z]+)*,?\.$/)
    const words = s.toLowerCase().replace(/[.,]/g, '').split(' ')
    assert.ok(words.length >= 6 && words.length <= 14)
    for (const w of words) assert.ok(WORDS.includes(w), w)
  }
})

test('generateLorem gives the requested amount', () => {
  const words = generateLorem({ unit: 'words', count: 25 }, seeded())
  assert.equal(countWords(words), 25)
  assert.match(words, /^Lorem ipsum dolor sit amet consectetur/)
  assert.equal(generateLorem({ unit: 'words', count: 3, lorem: true }, seeded()), 'Lorem ipsum dolor.')
  assert.equal(countWords(generateLorem({ unit: 'words', count: 7, lorem: false }, seeded())), 7)

  const sentences = generateLorem({ unit: 'sentences', count: 5 }, seeded())
  assert.equal(splitSentences(sentences).length, 5)
  assert.ok(sentences.startsWith('Lorem ipsum dolor sit amet, consectetur adipiscing elit. '))

  const paragraphs = generateLorem({ unit: 'paragraphs', count: 4, lorem: false }, seeded())
  assert.equal(paragraphs.split('\n\n').length, 4)
  assert.ok(!paragraphs.startsWith('Lorem ipsum dolor sit amet, consectetur'))
})

test('HTML output wraps each paragraph', () => {
  const html = generateLorem({ unit: 'paragraphs', count: 2, format: 'html' }, seeded())
  const parts = html.split('\n')
  assert.equal(parts.length, 2)
  for (const p of parts) assert.match(p, /^<p>[^<>]+<\/p>$/)
})

test('the same seed gives the same text', () => {
  assert.equal(generateLorem({ count: 2 }, seeded(7)), generateLorem({ count: 2 }, seeded(7)))
  assert.notEqual(generateLorem({ count: 2, lorem: false }, seeded(7)), generateLorem({ count: 2, lorem: false }, seeded(8)))
})

test('lorem spec caps very large requests and survives an empty count', () => {
  const huge = loremIpsum.run('', { ...optionDefaults(loremIpsum.options), unit: 'paragraphs', count: 5000 })
  assert.equal(huge.output.split('\n\n').length, 100)
  assert.match(huge.note, /Limited to 100 paragraphs/)
  const empty = loremIpsum.run('', { ...optionDefaults(loremIpsum.options), count: '' })
  assert.equal(empty.output.split('\n\n').length, 3)
  assert.equal(loremIpsum.input, false)
  assert.equal(loremIpsum.regenerate, 'New text')
})

test('HTML paragraphs download as an .html file', () => {
  const expected = { text: ['lorem-ipsum.txt', 'text/plain'], html: ['lorem-ipsum.html', 'text/html'] }
  assert.deepEqual(Object.keys(expected), loremIpsum.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(expected)) {
    const out = loremIpsum.run('', { ...optionDefaults(loremIpsum.options), format })
    assert.deepEqual([out.filename, out.type], file, format)
  }
  assert.match(loremIpsum.run('', { ...optionDefaults(loremIpsum.options), format: 'html' }).output, /^<p>Lorem ipsum/)
})
