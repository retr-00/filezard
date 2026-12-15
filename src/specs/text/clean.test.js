import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanText, removeInvisible, removeEmoji, straightenQuotes, smartenQuotes, smartenDashes, plainDashes, unwrapLines,
  trimText, removeExtraSpaces, textCleaner, trimWhitespace, removeExtraSpacesSpec, stripHtmlTags, smartQuotes,
  fixPunctuationSpaces,
} from './clean.js'
import { optionDefaults } from './spec-utils.js'

const run = (spec, input, overrides = {}) => {
  const result = spec.run(input, { ...optionDefaults(spec.options), ...overrides })
  return typeof result === 'string' ? result : result.output
}

test('invisible characters are removed but emoji joiners stay', () => {
  assert.equal(removeInvisible('zero\u200Bwidth\u00ADsoft\u202Eflip\uFEFF\u0007'), 'zerowidthsoftflip')
  const family = '👨\u200D👩\u200D👧'
  assert.equal(removeInvisible(family), family)
})

test('emoji removal keeps symbols like © and text hearts', () => {
  assert.equal(removeEmoji('Hi 👋🏽 there 👨\u200D👩\u200D👧 🇬🇧 ❤\uFE0F 1\uFE0F\u20E3!'), 'Hi  there    !')
  assert.equal(removeEmoji('© ® ™ ♥ plain'), '© ® ™ ♥ plain')
})

test('quotes and dashes', () => {
  assert.equal(straightenQuotes('“Hi,” she said. ‘It’s fine.’'), '"Hi," she said. \'It\'s fine.\'')
  assert.equal(smartenQuotes('"Don\'t," she said.'), '“Don’t,” she said.')
  assert.equal(smartenQuotes('"\'Hello,\' he said"'), '“‘Hello,’ he said”')
  assert.equal(smartenQuotes('back in the \'90s'), 'back in the ’90s')
  assert.equal(smartenQuotes('the dogs\' toys'), 'the dogs’ toys')
  assert.equal(smartenQuotes('(\'quoted\')'), '(‘quoted’)')
  assert.equal(smartenQuotes('line one\n"line two"'), 'line one\n“line two”')
  assert.equal(smartenDashes('a -- b --- c ---- d'), 'a – b — c ---- d')
  assert.equal(plainDashes('a – b — c'), 'a - b -- c')
})

test('unwrapLines joins lines within paragraphs only', () => {
  assert.equal(unwrapLines('one\ntwo\n\nthree\nfour'), 'one two\n\nthree four')
  assert.equal(unwrapLines('well-\nknown'), 'well-known')
})

test('cleanText pipeline', () => {
  const all = optionDefaults(textCleaner.options)
  assert.equal(cleanText('  a   b\u00A0c\u200B  \n\n\n\n  d  \n', all).text, 'a b c\n\nd')
  assert.equal(cleanText('a\r\n\r\n\r\nb\r\n', all).text, 'a\r\n\r\nb', 'keeps CRLF')
  assert.equal(cleanText('a\r\nb', { ...all, lineEndings: 'lf' }).text, 'a\nb')
  assert.equal(cleanText('a\nb', { ...all, lineEndings: 'crlf' }).text, 'a\r\nb')
  assert.equal(cleanText('a\n\nb', { ...all, emptyLines: 'remove' }).text, 'a\nb')
  assert.equal(cleanText('a\n\n\nb', { ...all, emptyLines: 'keep' }).text, 'a\n\n\nb')
  assert.equal(cleanText('<p>Hi &amp; bye</p>', { ...all, html: true }).text, 'Hi & bye')
  assert.equal(cleanText('Crème “brûlée” — 😀 𝐁ig', { ...all, accents: true, quotes: true, dashes: true, emoji: true, lookalikes: true }).text, 'Creme "brulee" -- Big')
  assert.equal(cleanText('a\u2028b', all).text, 'a\nb')
  assert.equal(cleanText('', all).text, '')
  assert.equal(cleanText('x', all).removed.invisible, 0)
})

test('spaces before punctuation are optional', () => {
  assert.equal(fixPunctuationSpaces('word , next ( x ) end .'), 'word, next (x) end.')
  const all = optionDefaults(textCleaner.options)
  assert.equal(cleanText('a , b', all).text, 'a , b', 'off by default')
  assert.equal(cleanText('a , b', { ...all, punctuation: true }).text, 'a, b')
})

test('text cleaner spec reports what it removed', () => {
  const result = textCleaner.run('a\u200B\u200Bb', optionDefaults(textCleaner.options))
  assert.equal(result.output, 'ab')
  assert.equal(result.stats.find(s => s.label === 'Invisible characters removed').value, '2')
})

test('trim whitespace', () => {
  assert.equal(trimText('  a  \n\tb\t\n'), 'a\nb\n')
  assert.equal(trimText('  a  \n  b  ', { side: 'start' }), 'a  \nb  ')
  assert.equal(trimText('  a  \n  b  ', { side: 'end' }), '  a\n  b')
  assert.equal(trimText('  a  \n  b  ', { scope: 'text' }), 'a  \n  b')
  assert.equal(run(trimWhitespace, ' a \r\n b \r\n'), 'a\r\nb\r\n')
  assert.equal(trimWhitespace.run(' a \nb', optionDefaults(trimWhitespace.options)).stats[1].value, '1')
})

test('remove extra spaces', () => {
  assert.equal(removeExtraSpaces('a   b    c'), 'a b c')
  assert.equal(removeExtraSpaces('  a  b  '), 'a b')
  assert.equal(removeExtraSpaces('a\t\tb'), 'a b')
  assert.equal(removeExtraSpaces('a\t\tb', { tabs: false }), 'a\t\tb')
  assert.equal(removeExtraSpaces('a\u00A0\u00A0b'), 'a b')
  assert.equal(removeExtraSpaces('a\u00A0\u00A0b', { special: false }), 'a\u00A0\u00A0b')
  assert.equal(removeExtraSpaces('word , ok . ( x )', { punctuation: true }), 'word, ok. (x)')
  assert.equal(removeExtraSpaces('a  b\r\n  c', { trim: false }), 'a b\r\n c')
  assert.equal(run(removeExtraSpacesSpec, ''), '')
})

test('strip HTML tags spec', () => {
  assert.equal(run(stripHtmlTags, '<h1>Title</h1><p>Body &amp; soul</p>'), 'Title\n\nBody & soul')
  assert.equal(stripHtmlTags.run('<script>x</script>', optionDefaults(stripHtmlTags.options)).note, 'No visible text was found in this HTML.')
})

test('smart quotes spec both ways', () => {
  assert.equal(run(smartQuotes, '"Wait -- what..." she said'), '“Wait – what…” she said')
  assert.equal(run(smartQuotes, '“Wait – what…” she said', { direction: 'straight' }), '"Wait - what..." she said')
  assert.equal(run(smartQuotes, '"a -- b"', { dashes: false }), '“a -- b”')
  assert.match(smartQuotes.run('5\'10"', optionDefaults(smartQuotes.options)).note, /Feet and inches/)
})
