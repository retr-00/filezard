import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues } from '../util.js'
import { WORDS } from './wordlist.js'
import { passphraseGenerator, makePassphrase, passphraseEntropy } from './passphrase.js'

const run = (overrides = {}) => passphraseGenerator.run('', specValues(passphraseGenerator, overrides))
const stat = (result, label) => result.stats.find(s => s.label === label)?.value

// Hands out the given bytes, then zeros.
function fixedSource(values) {
  let i = 0
  return bytes => {
    for (let k = 0; k < bytes.length; k++) bytes[k] = i < values.length ? values[i++] : 0
    return bytes
  }
}

test('the word list is the size the strength figures assume, unique and plain', () => {
  assert.equal(WORDS.length, 3423)
  assert.equal(new Set(WORDS).size, WORDS.length)
  for (const w of WORDS) assert.match(w, /^[a-z]{3,8}$/, w)
  assert.ok(Object.isFrozen(WORDS))
  for (const w of ['password', 'login', 'color', 'colour', 'gray', 'grey']) assert.ok(!WORDS.includes(w), w)
})

test('words come from the list in the order drawn', () => {
  const list = ['alpha', 'bravo', 'charlie', 'delta']
  // n = 4 uses one byte per word: 1 % 4 = 1, 6 % 4 = 2, 255 % 4 = 3.
  assert.equal(makePassphrase({ words: 3 }, fixedSource([1, 6, 255]), list), 'bravo-charlie-delta')
  assert.equal(makePassphrase({ words: 3, separator: 'space', capitalize: 'title' }, fixedSource([0, 1, 2]), list), 'Alpha Bravo Charlie')
  assert.equal(makePassphrase({ words: 2, separator: 'none' }, fixedSource([3, 3]), list), 'deltadelta')
  // Separator digits: two more draws (n = 10).
  const withDigits = makePassphrase({ words: 3, separator: 'digit' }, fixedSource([0, 1, 2, ...new Array(11).fill(0), 7, 9]), list)
  assert.match(withDigits, /^alpha\dbravo\dcharlie$/)
})

test('the extra digit lands on one word', () => {
  for (let i = 0; i < 200; i++) {
    const p = makePassphrase({ words: 4, number: true })
    const parts = p.split('-')
    assert.equal(parts.length, 4)
    assert.equal(parts.filter(w => /^[a-z]+\d$/.test(w)).length, 1, p)
    assert.equal(parts.filter(w => /^[a-z]+$/.test(w)).length, 3, p)
  }
})

test('entropy follows the list size, digits and the extra number', () => {
  const perWord = Math.log2(3423)
  assert.ok(Math.abs(passphraseEntropy({ words: 6 }) - 6 * perWord) < 1e-9)
  assert.ok(Math.abs(passphraseEntropy({ words: 6, separator: 'digit' }) - (6 * perWord + 5 * Math.log2(10))) < 1e-9)
  assert.ok(Math.abs(passphraseEntropy({ words: 6, number: true }) - (6 * perWord + Math.log2(10) + Math.log2(6))) < 1e-9)
  assert.equal(passphraseEntropy({ words: 2 }, 1024), 20)
})

test('generator output, stats and the run-together note', () => {
  const out = run()
  const words = out.output.split('-')
  assert.equal(words.length, 6)
  for (const w of words) assert.ok(WORDS.includes(w), w)
  assert.equal(stat(out, 'Entropy'), '70.4 bits')
  assert.equal(stat(out, 'Strength'), 'Strong')
  assert.equal(stat(out, 'Word list'), '3,423 words')
  assert.equal(out.note, undefined)
  assert.match(run({ separator: 'none' }).note, /can read the same/)
  assert.equal(run({ separator: 'none', capitalize: 'title' }).note, undefined)
  const many = run({ words: 12, count: 20, separator: 'space', capitalize: 'title' }).output.split('\n')
  assert.equal(many.length, 20)
  for (const line of many) assert.match(line, /^(?:[A-Z][a-z]+ ){11}[A-Z][a-z]+$/)
  assert.equal(stat(run({ words: 12 }), 'Strength'), 'Very strong')
})
