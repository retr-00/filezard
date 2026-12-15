// Guards against patterns that slow down badly on long or unusual input
// (catastrophic backtracking). Each case finishes in well under 100 ms today;
// the limits are loose so a busy machine does not fail them, while a real
// regression (seconds to hours) still does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findPhones, findEmails, findMentions, findHashtags, findNumbers, findUrls } from './extract.js'
import { htmlToText, countTags } from './html.js'
import { countSentences } from './stats.js'
import { redact } from './find.js'
import { findDoubledWords, findRepeatedPhrases } from './repeats.js'
import { removeLineNumbers } from './lines.js'
import { formatMarkdown } from './markdown.js'

function fast(label, fn, limit = 2500) {
  const started = Date.now()
  fn()
  const elapsed = Date.now() - started
  assert.ok(elapsed < limit, `${label} took ${elapsed} ms`)
}

test('phone matching is linear on long digit runs', () => {
  fast('digits then a letter', () => findPhones(`${'1'.repeat(5000)}x`))
  fast('spaced digits then a letter', () => findPhones(`${'1 '.repeat(5000)}x`))
  fast('redactor with phones', () => redact(`${'9'.repeat(3000)}a ${'12-'.repeat(2000)}`, { phones: true, cards: true }))
  assert.deepEqual(findPhones('(call +1 555 0123)'), ['+1 555 0123'])
  assert.deepEqual(findPhones('+1 (555) 123-4567 and 555 - 1234'), ['+1 (555) 123-4567', '555 - 1234'])
})

test('HTML handling stays fast on text full of "<"', () => {
  fast('many unclosed tags', () => htmlToText('a<b '.repeat(20000)))
  fast('one long unclosed tag', () => htmlToText(`<a${' b'.repeat(50000)}`))
  fast('unclosed doctype-like', () => htmlToText('<!x '.repeat(20000)))
  fast('unclosed quote, then a far ">"', () => htmlToText(`${'<a "x '.repeat(5001)}>`))
  fast('countTags', () => countTags('x<y '.repeat(20000)))
  assert.equal(htmlToText('a<b c'), 'a<b c', 'no closing ">" means no tag')
  assert.equal(htmlToText('1 < 2 and <b>bold</b> 3 < 4'), '1 < 2 and bold 3 < 4')
})

test('other patterns on hostile input', () => {
  fast('sentence ends', () => countSentences(`${'!'.repeat(50000)}a`))
  fast('emails', () => findEmails(`${'a'.repeat(50000)}@`))
  fast('email domains', () => findEmails(`a@${'b.'.repeat(20000)}1`))
  fast('mentions', () => findMentions(`@${'a'.repeat(50000)}@`))
  fast('hashtags', () => findHashtags(`#${'1'.repeat(50000)}`))
  fast('numbers', () => findNumbers(`${'1,'.repeat(30000)}x`))
  fast('urls', () => findUrls(`https://${')'.repeat(20000)}`))
  fast('doubled words', () => findDoubledWords(`${'ab '.repeat(30000)}`))
  fast('line numbers', () => removeLineNumbers([`${' '.repeat(50000)}1`]))
  fast('repeated phrases', () => findRepeatedPhrases('the cat sat on the mat and '.repeat(3000), { minWords: 2, maxWords: 8 }), 5000)
  fast('markdown formatter', () => formatMarkdown(`${'* item\n'.repeat(5000)}\n${'| a | b |\n|---|---|\n'}${'| 1 | 2 |\n'.repeat(5000)}`), 5000)
})
