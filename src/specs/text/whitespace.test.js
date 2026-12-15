import { test } from 'node:test'
import assert from 'node:assert/strict'
import { visualizeWhitespace, whitespaceReport, describeSpecial, whitespaceVisualizer } from './whitespace.js'
import { optionDefaults } from './spec-utils.js'

test('visualizeWhitespace marks each kind of whitespace', () => {
  assert.equal(visualizeWhitespace('a b\tc\nd'), 'a·b→\tc¶\nd')
  assert.equal(visualizeWhitespace('a\r\nb\rc'), 'a␍¶\nb␍\nc')
  assert.equal(visualizeWhitespace('no\u00A0break zero\u200Bwidth'), 'no⟨NBSP⟩break·zero⟨ZWSP⟩width')
  assert.equal(visualizeWhitespace('bell\u0007'), 'bell⟨U+0007⟩')
  assert.equal(visualizeWhitespace('a b', { spaces: false }), 'a b')
  assert.equal(visualizeWhitespace('a\nb', { lineBreaks: false }), 'a\nb')
  assert.equal(visualizeWhitespace('x\u200By', { special: false }), 'x\u200By')
  assert.equal(visualizeWhitespace(''), '')
  assert.equal(visualizeWhitespace('emoji 👍🏽'), 'emoji·👍🏽')
})

test('describeSpecial', () => {
  assert.deepEqual(describeSpecial('\u202E'), { name: 'Right-to-left override', label: 'RLO', kind: 'bidi', code: 'U+202E' })
  assert.equal(describeSpecial('\u0085').label, 'NEL')
  assert.equal(describeSpecial('\u009F').kind, 'control')
  assert.equal(describeSpecial('a'), null)
  assert.equal(describeSpecial('\t'), null)
})

test('whitespaceReport counts and locates', () => {
  const r = whitespaceReport('a b \n\tc\u00A0\r\nd\u00A0\u200B')
  assert.equal(r.spaces, 2)
  assert.equal(r.tabs, 1)
  assert.equal(r.lf, 1)
  assert.equal(r.crlf, 1)
  assert.equal(r.special.get('U+00A0').count, 2)
  assert.equal(r.special.get('U+00A0').line, 2)
  assert.equal(r.special.get('U+200B').line, 3)
  assert.deepEqual(r.trailingLines, [1, 2])
})

test('whitespace visualizer spec', () => {
  const result = whitespaceVisualizer.run('a\u202Eb\r\nc\n', optionDefaults(whitespaceVisualizer.options))
  assert.equal(result.output, 'a⟨RLO⟩b␍¶\nc¶\n')
  assert.match(result.note, /mixes Windows/)
  assert.match(result.note, /Direction-control/)
  assert.deepEqual(result.table.rows[0], ['Right-to-left override', 'U+202E', '⟨RLO⟩', 1, 1])
})
