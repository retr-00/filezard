import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  findUrls, hostOf, findEmails, findHashtags, findMentions, findNumbers, findPhones, digitsOnly, extract,
  extractUrls, extractEmails, extractHashtags, extractMentions, extractNumbers, extractPhoneNumbers,
  emailMatches, phoneMatches, urlMatches, numberMatches,
} from './extract.js'
import { specValues } from './spec-utils.js'

const run = (spec, input, overrides = {}) => spec.run(input, specValues(spec, overrides))

test('findUrls trims sentence punctuation and unmatched brackets', () => {
  assert.deepEqual(
    findUrls('See (https://en.wikipedia.org/wiki/Foo_(bar)). Also [link](https://x.com/a) and <https://y.org>, plus https:// alone.'),
    ['https://en.wikipedia.org/wiki/Foo_(bar)', 'https://x.com/a', 'https://y.org'],
  )
  assert.deepEqual(findUrls('Go to www.example.org/page, or http://localhost:3000/x!'), ['www.example.org/page', 'http://localhost:3000/x'])
  assert.deepEqual(findUrls('www.example.org and ftp://files.example.com/a.zip', { www: false }), ['ftp://files.example.com/a.zip'])
  assert.deepEqual(findUrls('href="https://a.com/?q=1&b=2"'), ['https://a.com/?q=1&b=2'])
  assert.deepEqual(findUrls('no links here, www. alone'), [])
  assert.equal(hostOf('https://www.Example.com/x'), 'example.com')
  assert.equal(hostOf('www.example.org/a'), 'example.org')
})

test('findEmails', () => {
  assert.deepEqual(
    findEmails('a.b@c.io, .x@y.com, bad..dots@x.com, mailto:Me@Example.COM. end@x.co.uk; user@localhost, josé@correo.es'),
    ['a.b@c.io', 'x@y.com', 'Me@Example.COM', 'end@x.co.uk', 'josé@correo.es'],
  )
  assert.deepEqual(findEmails(''), [])
})

test('findHashtags needs a letter and a word start', () => {
  assert.deepEqual(findHashtags('#ok #1 #2024 a#b &#123; #über #snake_case #100DaysOfCode'), ['#ok', '#über', '#snake_case', '#100DaysOfCode'])
})

test('findMentions skips emails and trailing dots', () => {
  assert.deepEqual(findMentions('@ok me@mail.com @trailing. @a.b.c @x@y.social (@paren) café@x.com'), ['@ok', '@trailing', '@a.b.c', '@x@y.social', '@paren'])
})

test('findNumbers', () => {
  const texts = text => findNumbers(text).map(n => n.text)
  assert.deepEqual(texts('1,234,567.89 and -5 and pre-2020 and 6.02e23'), ['1,234,567.89', '-5', '2020', '6.02e23'])
  assert.deepEqual(texts('list 1,2,3 and version 1.2.3'), ['1', '2', '3', '1', '2', '3'])
  assert.deepEqual(texts('date 2024-01-15, COVID19'), ['2024', '01', '15', '19'])
  assert.deepEqual(texts('(−3) degrees'), ['−3'])
  assert.deepEqual(findNumbers('1.234,56 and 1,5', { decimal: ',' }).map(n => [n.text, n.value, n.plain]), [['1.234,56', 1234.56, '1234.56'], ['1,5', 1.5, '1.5']])
  assert.deepEqual(findNumbers('-5', { negatives: false }).map(n => n.value), [5])
  assert.deepEqual(findNumbers('the end.'), [])
})

test('findPhones', () => {
  assert.deepEqual(
    findPhones('Call 555-1234 or +44 20 7946 0958 or (020) 7946 0958 or 555.123.4567 or 5551234567.'),
    ['555-1234', '+44 20 7946 0958', '(020) 7946 0958', '555.123.4567', '5551234567'],
  )
  // Dates, ranges, decimals, short bare runs and SSN-shaped numbers are not phones.
  assert.deepEqual(findPhones('2024-01-15, 15.01.2024, 2019-2023, 1234567.89, 12345678, 123-45-6789, 12 34'), [])
  // More than 15 digits is not a phone number.
  assert.deepEqual(findPhones('1234 5678 9012 3456'), [])
  assert.equal(digitsOnly('+1 (555) 123-4567'), '+15551234567')
  assert.equal(digitsOnly('020 7946 0958'), '02079460958')
})

test('the match functions say where each item is', () => {
  const at = list => list.map(m => [m.text, m.start, m.end])
  // Leading dots are not part of the address.
  assert.deepEqual(at(emailMatches('Mail ..jane@example.com, or bob@x.io.')), [['jane@example.com', 7, 23], ['bob@x.io', 28, 36]])
  // The closing bracket belongs to the sentence.
  assert.deepEqual(at(phoneMatches('Call (+44 20 7946 0958) now')), [['+44 20 7946 0958', 6, 22]])
  // Sentence punctuation and an unopened bracket are trimmed from the end.
  assert.deepEqual(at(urlMatches('See (https://x.com/a). Or www.example.org/page, ok')), [['https://x.com/a', 5, 20], ['www.example.org/page', 26, 46]])
  // A version number splits into its parts; a minus after a letter is a hyphen.
  assert.deepEqual(at(numberMatches('v1.2.3, -5 and 1,299.99 or a-7')), [['1', 1, 2], ['2', 3, 4], ['3', 5, 6], ['-5', 8, 10], ['1,299.99', 15, 23], ['7', 29, 30]])
  assert.deepEqual(at(numberMatches('a -5', { negatives: false })), [['5', 3, 4]])
  // Too large for a JavaScript number: left out unless finite is false.
  assert.deepEqual(numberMatches('1e999 and 2'), [{ text: '2', value: 2, plain: '2', start: 10, end: 11 }])
  assert.deepEqual(at(numberMatches('1e999 and 2', { finite: false })), [['1e999', 0, 5], ['2', 10, 11]])
  // The find functions give the same items, without positions.
  const mixed = 'Write to ..jane@example.com (or call +44 20 7946 0958) at www.example.org/page, v1.2.3, -15.5'
  assert.deepEqual(emailMatches(mixed).map(m => m.text), findEmails(mixed))
  assert.deepEqual(phoneMatches(mixed).map(m => m.text), findPhones(mixed))
  assert.deepEqual(urlMatches(mixed).map(m => m.text), findUrls(mixed))
  assert.deepEqual(numberMatches(mixed).map(n => ({ text: n.text, value: n.value, plain: n.plain })), findNumbers(mixed))
  for (const m of [...emailMatches(mixed), ...phoneMatches(mixed), ...urlMatches(mixed), ...numberMatches(mixed)]) assert.equal(mixed.slice(m.start, m.end), m.text)
})

test('extract: dedupe, sort, formats', () => {
  assert.deepEqual(extract('#B #a #b', { what: 'hashtags', unique: true, sort: true }).items, ['#a', '#B'])
  assert.deepEqual(extract('#B #a #b', { what: 'hashtags', unique: false, symbol: false }).items, ['B', 'a', 'b'])
  assert.deepEqual(extract('https://A.com/x https://a.com/X https://a.com/x', { what: 'urls', unique: true }).items, ['https://A.com/x', 'https://a.com/X'])
  assert.deepEqual(extract('https://a.com/x http://www.a.com/y', { what: 'urls', unique: true, urlFormat: 'domain' }).items, ['a.com'])
  const numbers = extract('10, 2, 10, -3.5', { what: 'numbers', unique: true, sort: true })
  assert.deepEqual(numbers.items, ['-3.5', '2', '10'])
  assert.deepEqual(numbers.values, [-3.5, 2, 10])
  assert.throws(() => extract('x', { what: 'nope' }))
})

test('extractor presets', () => {
  const sample = extractUrls.input.sample
  assert.equal(run(extractUrls, sample).output, 'https://example.com/docs?page=2\nwww.example.org')
  assert.equal(run(extractEmails, sample).output, 'Jane.Doe@example.com\nsupport@example.co.uk\njane@mastodon.social')
  assert.equal(run(extractHashtags, sample).output, '#privacy\n#OpenSource\n#100DaysOfCode')
  assert.equal(run(extractMentions, sample).output, '@filezard\n@jane.doe\n@jane@mastodon.social')
  assert.equal(run(extractPhoneNumbers, sample).output, '+1 (555) 123-4567\n020 7946 0958')
  assert.equal(run(extractHashtags, '#a #b', { separator: 'comma' }).output, '#a, #b')
  const numbers = run(extractNumbers, '1,000.5 and 2 and 2', { unique: false })
  assert.equal(numbers.output, '1,000.5\n2\n2')
  assert.deepEqual(numbers.stats.map(s => [s.label, s.value]), [['Found', '3'], ['Sum', '1,004.5'], ['Average', '334.8333'], ['Smallest', '2'], ['Largest', '1,000.5']])
  // Removing repeats from the list (the default) must not change the totals: 3.50 + 3.50 + 4 is 11.
  const bill = run(extractNumbers, 'Coffee 3.50, tea 3.50, cake 4')
  assert.equal(bill.output, '3.50\n4')
  assert.deepEqual(bill.stats.map(s => [s.label, s.value]), [['Found', '3'], ['Unique', '2'], ['Sum', '11'], ['Average', '3.6667'], ['Smallest', '3.5'], ['Largest', '4']])
  assert.equal(bill.stats.find(s => s.label === 'Sum').hint, 'all 3 found, repeats included')
  // More numbers than a function call can take as arguments (Math.min(...list) overflows the stack).
  const many = run(extractNumbers, Array.from({ length: 150000 }, (_, i) => i).join(' '))
  assert.deepEqual(many.stats.slice(2).map(s => s.value), ['11,249,925,000', '74,999.5', '0', '149,999'])
  assert.equal(run(extractEmails, 'nothing to see').note, 'No email addresses found.')
  // Each preset shows only the options for its kind, with unique keys.
  for (const spec of [extractUrls, extractEmails, extractHashtags, extractMentions, extractNumbers, extractPhoneNumbers]) {
    const keys = spec.options.map(o => o.key)
    assert.ok(!keys.includes('what'))
    assert.equal(new Set(keys).size, keys.length)
  }
})
