import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  countWords, wordList, characterStats, splitSentences, countSentences, splitParagraphs, lineStats,
  formatDuration, countSyllables, readability, easeLabel, wordFrequencies,
  wordCounter, characterCounter, readingTime, sentenceCounter, paragraphCounter, lineCounter, textAnalyzer,
} from './stats.js'
import { optionDefaults } from './spec-utils.js'

const statsOf = (spec, input, overrides = {}) => {
  const result = spec.run(input, { ...optionDefaults(spec.options), ...overrides })
  return Object.fromEntries(result.stats.map(s => [s.label, s.value]))
}

test('countWords', () => {
  assert.equal(countWords(''), 0)
  assert.equal(countWords('   \n\t '), 0)
  assert.equal(countWords('Hello world'), 2)
  assert.equal(countWords('  Hello,   world!  '), 2)
  assert.equal(countWords('e-mail is well-known'), 3)
  assert.equal(countWords("don't stop"), 2)
  assert.equal(countWords('— & — 123 456'), 2)
  assert.equal(countWords('我爱你'), 3)
  assert.equal(countWords('Hello, 世界!'), 3)
  assert.equal(countWords('café naïve résumé'), 3)
  assert.equal(countWords('line one\r\nline two'), 4)
  assert.equal(countWords('👍🏽 emoji alone'), 2)
})

test('wordList keeps inner apostrophes and hyphens', () => {
  assert.deepEqual(wordList("It's a well-known fact, isn't it?"), ["It's", 'a', 'well-known', 'fact', "isn't", 'it'])
  assert.deepEqual(wordList('漢字 abc'), ['漢', '字', 'abc'])
  assert.deepEqual(wordList(''), [])
})

test('characterStats counts user-perceived characters', () => {
  const s = characterStats('Hi 👍🏽!\n9')
  assert.equal(s.characters, 7) // H i space 👍🏽 ! \n 9
  assert.equal(s.letters, 2)
  assert.equal(s.digits, 1)
  assert.equal(s.spaces, 1)
  assert.equal(s.lineBreaks, 1)
  assert.equal(s.emoji, 1)
  assert.equal(s.punctuation, 1)
  assert.equal(s.withoutSpaces, 5)
  assert.equal(s.codeUnits, 10)
  assert.equal(s.bytes, 2 + 1 + 8 + 1 + 1 + 1) // 👍🏽 is two 4-byte code points
  assert.equal(characterStats('e\u0301').characters, 1)
  assert.equal(characterStats('\r\n').lineBreaks, 1)
  assert.equal(characterStats('🇬🇧').emoji, 1)
  assert.equal(characterStats('').characters, 0)
})

test('splitSentences', () => {
  assert.equal(countSentences(''), 0)
  assert.equal(countSentences('   '), 0)
  assert.equal(countSentences('no punctuation here'), 1)
  assert.equal(countSentences('Hello world. How are you? I am fine!'), 3)
  assert.equal(countSentences('Mr. Smith went to Washington. He liked it.'), 2)
  assert.equal(countSentences('I work at Acme Inc. in the city.'), 1)
  assert.equal(countSentences('J. R. R. Tolkien wrote books.'), 1)
  assert.equal(countSentences('The value is 3.14. Next sentence.'), 2)
  assert.equal(countSentences('Wait... what? Really.'), 2)
  assert.equal(countSentences('Title\n\nFirst sentence. Second sentence.'), 3)
  assert.equal(countSentences('我很好。你呢？'), 2)
  assert.equal(countSentences('See e.g. the docs. Then go.'), 2)
  assert.equal(countSentences('Chapter No. 5 is long. Read it.'), 2)
  assert.equal(countSentences('I said no. Then I left.'), 2)
  assert.equal(countSentences('"Hello," she said. "Bye."'), 2)
  assert.deepEqual(splitSentences('One. Two!'), ['One.', 'Two!'])
  assert.equal(countSentences('... !!! ???'), 0)
})

test('splitParagraphs and lineStats', () => {
  assert.equal(splitParagraphs('').length, 0)
  assert.equal(splitParagraphs('one\ntwo\n\nthree').length, 2)
  assert.equal(splitParagraphs('one\r\n\r\ntwo\r\n  \r\nthree').length, 3)
  assert.equal(splitParagraphs('one\ntwo\n\nthree', { eachLine: true }).length, 3)
  assert.deepEqual(lineStats(''), { lines: 0, empty: 0, nonEmpty: 0, longest: 0, average: 0 })
  assert.deepEqual(lineStats('ab\n\n  \nabcd\n'), { lines: 4, empty: 2, nonEmpty: 2, longest: 4, average: 2 })
  assert.equal(lineStats('ab\n\n  \nabcd\n', { blankIsEmpty: false }).empty, 1)
  assert.equal(lineStats('\n').lines, 1)
  assert.equal(lineStats('a\r\nb').lines, 2)
})

test('formatDuration', () => {
  assert.equal(formatDuration(0), '0 sec')
  assert.equal(formatDuration(0.5), '30 sec')
  assert.equal(formatDuration(1), '1 min')
  assert.equal(formatDuration(3 + 20 / 60), '3 min 20 sec')
  assert.equal(formatDuration(65), '1 hr 5 min')
  assert.equal(formatDuration(120), '2 hr')
})

test('countSyllables on clear-cut words', () => {
  const expected = { cat: 1, the: 1, table: 2, make: 1, makes: 1, beautiful: 3, jumped: 1, wanted: 2, simple: 2, boxes: 2, horses: 2, people: 2, queue: 1 }
  for (const [word, n] of Object.entries(expected)) assert.equal(countSyllables(word), n, word)
  assert.equal(countSyllables('123'), 0)
})

test('readability scores match the Flesch formulas', () => {
  // 6 one-syllable words in one sentence.
  const r = readability(['The', 'cat', 'sat', 'on', 'the', 'mat'], 1)
  assert.equal(r.syllables, 6)
  assert.ok(Math.abs(r.ease - 116.145) < 1e-9)
  assert.ok(Math.abs(r.grade - -1.45) < 1e-9)
  assert.equal(readability([], 0), null)
  assert.equal(easeLabel(116), 'Very easy')
  assert.equal(easeLabel(65), 'Plain English')
  assert.equal(easeLabel(10), 'Very hard')
})

test('wordFrequencies', () => {
  const words = wordList('The cat and the hat. The end, and THE cat.')
  assert.deepEqual(wordFrequencies(words).slice(0, 3), [{ word: 'the', count: 4 }, { word: 'cat', count: 2 }, { word: 'and', count: 2 }])
  assert.deepEqual(wordFrequencies(words, { skipStopWords: true }).map(w => w.word), ['cat', 'hat', 'end'])
})

test('word counter spec', () => {
  const s = statsOf(wordCounter, 'One two three. Four five!\n\nSix.')
  assert.equal(s.Words, '6')
  assert.equal(s.Sentences, '3')
  assert.equal(s.Paragraphs, '2')
  assert.equal(s['Reading time'], '2 sec')
  assert.equal(statsOf(wordCounter, '').Words, '0')
})

test('character counter spec with a limit and a table', () => {
  const s = statsOf(characterCounter, 'abc', { limit: 5 })
  assert.equal(s['Characters left'], '2')
  assert.equal(statsOf(characterCounter, 'abcdef', { limit: 5 })['Over the limit by'], '1')
  assert.equal(statsOf(characterCounter, 'abc', { limit: '' })['Characters left'], undefined)
  const result = characterCounter.run('aab ', { limit: '', table: true })
  assert.deepEqual(result.table.rows[0], ['a', 'U+0061', '2'])
  assert.deepEqual(result.table.rows.at(-1), ['(space)', 'U+0020', '1'])
})

test('reading time spec uses the chosen speeds and survives empty numbers', () => {
  const text = Array(476).fill('word').join(' ')
  assert.equal(statsOf(readingTime, text)['Reading time'], '2 min')
  assert.equal(statsOf(readingTime, text, { readWpm: 238 * 2 })['Reading time'], '1 min')
  assert.equal(statsOf(readingTime, text, { readWpm: '', speakWpm: '' })['Speaking time'], '3 min 24 sec')
})

test('sentence, paragraph and line counter specs', () => {
  const s = statsOf(sentenceCounter, 'Short one. This one is a bit longer!')
  assert.equal(s.Sentences, '2')
  assert.equal(s['Longest sentence'], '6 words')
  assert.equal(s['Shortest sentence'], '2 words')
  assert.equal(statsOf(sentenceCounter, '')['Average sentence'], '—')
  // More sentences than a function call takes as arguments (Math.max(...lengths) overflowed the stack).
  const book = Array.from({ length: 130000 }, (_, i) => (i === 7 ? 'One two three four five.' : i === 9 ? 'Go.' : 'Go home.')).join(' ')
  const big = statsOf(sentenceCounter, book, { list: false })
  assert.equal(big.Sentences, '130,000')
  assert.equal(big['Longest sentence'], '5 words')
  assert.equal(big['Shortest sentence'], '1 word')
  assert.equal(statsOf(paragraphCounter, 'A.\n\nB.\nC.').Paragraphs, '2')
  assert.equal(statsOf(paragraphCounter, 'A.\n\nB.\nC.', { eachLine: true }).Paragraphs, '3')
  const l = statsOf(lineCounter, 'a\n\nbb\n')
  assert.equal(l.Lines, '3')
  assert.equal(l['Empty lines'], '1')
  assert.equal(l['Longest line'], '2 characters')
})

test('text analyzer spec', () => {
  const result = textAnalyzer.run('The cat sat on the mat. The cat ran!', { top: 2, skipStopWords: true })
  const s = Object.fromEntries(result.stats.map(x => [x.label, x.value]))
  assert.equal(s.Words, '9')
  assert.equal(s['Unique words'], '6')
  assert.equal(s.Sentences, '2')
  assert.equal(s['Longest word'], 'The')
  assert.deepEqual(result.table.rows, [['cat', 2, '22.2%'], ['sat', 1, '11.1%']])
  assert.equal(textAnalyzer.run('', { top: 20, skipStopWords: true }).table, undefined)
})
