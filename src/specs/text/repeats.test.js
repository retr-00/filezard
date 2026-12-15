import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findDoubledWords, removeDoubledWords, findRepeatedPhrases, duplicateWordFinder, repeatedPhraseFinder } from './repeats.js'
import { optionDefaults } from './spec-utils.js'

test('findDoubledWords', () => {
  const found = findDoubledWords('It was the the best.\nReally really\nreally good. Then then. theme them')
  assert.deepEqual(found.map(f => [f.word, f.copies, f.line]), [['the', 2, 1], ['Really', 3, 2], ['Then', 2, 3]])
  assert.match(found[0].context, /was the the best/)
  assert.deepEqual(findDoubledWords('no doubles, theme them, 1 1'), [])
  assert.deepEqual(findDoubledWords('über über'), [{ word: 'über', copies: 2, index: 0, line: 1, context: 'über über' }])
})

test('removeDoubledWords keeps the first copy', () => {
  assert.equal(removeDoubledWords('It was the the best, really really really.'), 'It was the best, really.')
  assert.equal(removeDoubledWords('The the cat'), 'The cat')
})

test('duplicate word finder spec: overused words', () => {
  const result = duplicateWordFinder.run('Plan the plan. PLAN ahead;\nahead and the end, again and again.', optionDefaults(duplicateWordFinder.options))
  // "again" is a common word, so it is left out by default.
  assert.equal(result.output, 'plan (3)\nahead (2)')
  assert.deepEqual(result.table.rows, [['plan', 3, 1], ['ahead', 2, 1]])
  const withShort = duplicateWordFinder.run('a a a b', { ...optionDefaults(duplicateWordFinder.options), minLength: 1, skipStopWords: false, minCount: 3 })
  assert.equal(withShort.output, 'a (3)')
  assert.equal(duplicateWordFinder.run('unique words only', optionDefaults(duplicateWordFinder.options)).note, 'No word is used that often.')
})

test('duplicate word finder spec: doubled words', () => {
  const result = duplicateWordFinder.run('a test test here', { ...optionDefaults(duplicateWordFinder.options), mode: 'doubled' })
  assert.equal(result.output, 'a test here')
  assert.equal(result.stats[0].value, '1')
})

test('findRepeatedPhrases', () => {
  const text = 'At the end of the day we ship. At the end of the day we rest. The end.'
  // "the end" is inside the long phrase twice but appears three times, so it is still listed;
  // "end of the day" only ever appears inside the long phrase, so it is hidden.
  const found = findRepeatedPhrases(text, { minWords: 2, maxWords: 8 })
  assert.deepEqual(found, [{ phrase: 'the end', words: 2, count: 3 }, { phrase: 'at the end of the day we', words: 7, count: 2 }])
  const all = findRepeatedPhrases(text, { minWords: 2, maxWords: 3, skipShorter: false, skipCommon: false })
  assert.ok(all.some(f => f.phrase === 'end of the' && f.count === 2))
  assert.ok(all.some(f => f.phrase === 'of the' && f.count === 2))
  // Phrases do not cross sentence ends unless allowed.
  assert.deepEqual(findRepeatedPhrases('red apple. Green pear. red apple. Green pear.', { minWords: 2, maxWords: 4 }).map(f => f.phrase), ['green pear', 'red apple'])
  assert.deepEqual(findRepeatedPhrases('red apple. Green pear. red apple. Green pear.', { minWords: 2, maxWords: 4, withinSentences: false }).map(f => f.phrase), ['red apple green pear'])
  assert.deepEqual(findRepeatedPhrases('of the of the', { minWords: 2, maxWords: 2 }), [])
  assert.deepEqual(findRepeatedPhrases('', { minWords: 2, maxWords: 4 }), [])
})

test('repeated phrase finder spec handles empty number fields', () => {
  const result = repeatedPhraseFinder.run('big red dog. big red dog.', { ...optionDefaults(repeatedPhraseFinder.options), minWords: '', maxWords: '', minCount: '' })
  assert.equal(result.output, 'big red dog (2)')
  assert.equal(result.stats[1].value, '2×')
})
