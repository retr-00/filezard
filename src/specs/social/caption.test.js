import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatCaption, splitTrailingTags, captionFormatter, captionLineBreaks, BRAILLE_BLANK } from './caption.js'
import { specValues, visibleOptions } from '../util.js'

const B = BRAILLE_BLANK

test('the invisible character is U+2800', () => {
  assert.equal(B, String.fromCodePoint(0x2800))
})

test('empty lines get a filler so apps keep them', () => {
  assert.equal(formatCaption('Line one\n\nLine two'), `Line one\n${B}\nLine two`)
  assert.equal(formatCaption('Line one\n\nLine two', { blankLines: 'dot' }), 'Line one\n.\nLine two')
  assert.equal(formatCaption('Line one\n\nLine two', { blankLines: 'none' }), 'Line one\n\nLine two')
})

test('runs of empty lines become one, unless asked to keep them', () => {
  assert.equal(formatCaption('a\n\n\n\nb'), `a\n${B}\nb`)
  assert.equal(formatCaption('a\n\n\nb', { squeeze: false }), `a\n${B}\n${B}\nb`)
  assert.equal(formatCaption('\n\n a\n\n'), ' a') // empty lines at the start and end go
})

test('spaces at line ends are removed, and Windows line endings become \\n', () => {
  assert.equal(formatCaption('Hi   \r\nthere\t\r\n'), 'Hi\nthere')
  assert.equal(formatCaption('Hi   \nthere', { trimEnds: false }), 'Hi   \nthere')
})

test('formatting twice changes nothing', () => {
  const input = 'Golden hour 🌅  \n\n\nWorth the wait. #sunset #goldenhour\n\n#travel'
  for (const blankLines of ['invisible', 'dot', 'none']) {
    for (const hashtags of ['keep', 'end', 'remove']) {
      const once = formatCaption(input, { blankLines, hashtags })
      assert.equal(formatCaption(once, { blankLines, hashtags }), once, `${blankLines}/${hashtags}`)
    }
  }
})

test('trailing hashtags are found, inline ones are left', () => {
  assert.deepEqual(splitTrailingTags('Great day #sun #sea'), { text: 'Great day', tags: ['#sun', '#sea'] })
  assert.deepEqual(splitTrailingTags('I love #coffee in the morning #mood.'), { text: 'I love #coffee in the morning', tags: ['#mood'] })
  assert.deepEqual(splitTrailingTags('#only #tags'), { text: '', tags: ['#only', '#tags'] })
  assert.deepEqual(splitTrailingTags('No tags here'), { text: 'No tags here', tags: [] })
  assert.deepEqual(splitTrailingTags('Price #1'), { text: 'Price #1', tags: [] }) // #1 is not a hashtag
})

test('hashtags move to the end, without repeats', () => {
  const input = 'Great day at the beach #sun #sea\nSee you soon #travel #Sun'
  assert.equal(formatCaption(input, { hashtags: 'end' }), `Great day at the beach\nSee you soon\n${B}\n#sun #sea #travel`)
  assert.equal(formatCaption(input, { hashtags: 'end', spacer: 0 }), 'Great day at the beach\nSee you soon\n#sun #sea #travel')
  assert.equal(formatCaption(input, { hashtags: 'end', spacer: 2, dedupeTags: false }), `Great day at the beach\nSee you soon\n${B}\n${B}\n#sun #sea #travel #Sun`)
  assert.equal(formatCaption('#a #b', { hashtags: 'end' }), '#a #b')
  // A line of only hashtags disappears from the middle instead of leaving a gap.
  assert.equal(formatCaption('One\n#x #y\nTwo', { hashtags: 'end', spacer: 0 }), 'One\nTwo\n#x #y')
})

test('removing hashtags keeps the words of inline ones', () => {
  assert.equal(formatCaption('I love #coffee in the morning #mood', { hashtags: 'remove' }), 'I love coffee in the morning')
  assert.equal(formatCaption('Hello\n#a #b\n\nBye', { hashtags: 'remove' }), `Hello\n${B}\nBye`)
})

test('the caption spec reports counts and Instagram limits', () => {
  const out = captionFormatter.run(captionFormatter.input.sample, specValues(captionFormatter))
  assert.ok(out.output.endsWith('#sunset #goldenhour #travel #beachlife'))
  assert.ok(out.output.includes('#photography walks')) // inline hashtag stays
  assert.equal(out.stats.find(s => s.label === 'Hashtags').value, '5')
  assert.match(out.note, /invisible character/)
  const long = captionFormatter.run('x'.repeat(2300), specValues(captionFormatter))
  assert.equal(long.stats.find(s => s.label === 'Instagram limit').value, '100 over')
  assert.match(long.note, /2,200 characters; this is 100 characters over/)
  const tags = captionFormatter.run('Hi #a #b #c #d #e #f', specValues(captionFormatter))
  assert.match(tags.note, /Instagram and TikTok allow 5 hashtags per post; this caption has 6/)
})

test('the line-break page leaves hashtags alone and keeps every empty line', () => {
  assert.deepEqual(visibleOptions(captionLineBreaks).map(o => o.key), ['blankLines', 'squeeze', 'trimEnds'])
  const values = specValues(captionLineBreaks)
  assert.equal(values.hashtags, 'keep')
  assert.equal(values.squeeze, false)
  const out = captionLineBreaks.run('Plans:\n\n\nBeach #sun #sea', values)
  assert.equal(out.output, `Plans:\n${B}\n${B}\nBeach #sun #sea`)
})

test('the caption spec handles empty and very long input', () => {
  assert.equal(captionFormatter.run('', specValues(captionFormatter)).output, '')
  const big = 'A sentence with #tag and trailing spaces   \n\n\n'.repeat(5000)
  const started = Date.now()
  captionFormatter.run(big, specValues(captionFormatter))
  assert.ok(Date.now() - started < 3000)
})
