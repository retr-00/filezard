import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wrapSelection, prefixLines, insertBlock, codeBlock, insertLink, TABLE_TEMPLATE } from './markdown-edit.js'
import { renderMarkdown } from './markdown.js'

const selected = r => r.text.slice(r.start, r.end)

test('wrapSelection wraps, inserts a placeholder and toggles off', () => {
  const r = wrapSelection('make this bold', 5, 9, '**')
  assert.equal(r.text, 'make **this** bold')
  assert.equal(selected(r), 'this')
  const off = wrapSelection(r.text, r.start, r.end, '**')
  assert.equal(off.text, 'make this bold')
  assert.equal(selected(off), 'this')
  const empty = wrapSelection('ab', 1, 1, '_', '_', 'italic text')
  assert.equal(empty.text, 'a_italic text_b')
  assert.equal(selected(empty), 'italic text')
})

test('prefixLines touches every selected line', () => {
  const r = prefixLines('one\ntwo\nthree', 2, 6, () => '- ')
  assert.equal(r.text, '- one\n- two\nthree')
  assert.equal(selected(r), '- one\n- two')
  const numbered = prefixLines('a\nb\nc', 0, 5, i => `${i + 1}. `)
  assert.equal(numbered.text, '1. a\n2. b\n3. c')
  assert.equal(prefixLines('', 0, 0, () => '> ').text, '> ')
  // A selection ending right after a line break does not pull in the next line.
  assert.equal(prefixLines('a\nb\n', 0, 2, () => '# ').text, '# a\nb\n')
})

test('insertBlock adds blank lines only where needed', () => {
  assert.equal(insertBlock('', 0, 0, '---').text, '---\n')
  assert.equal(insertBlock('para', 4, 4, '---').text, 'para\n\n---\n')
  assert.equal(insertBlock('para\n\n', 6, 6, '---').text, 'para\n\n---\n')
  assert.equal(insertBlock('a\nb', 1, 1, '---').text, 'a\n\n---\n\nb')
  assert.equal(selected(insertBlock('x', 1, 1, TABLE_TEMPLATE)), TABLE_TEMPLATE)
})

test('codeBlock fences the selection', () => {
  const r = codeBlock('before\nlet a = 1\nafter', 7, 16)
  assert.equal(r.text, 'before\n\n```\nlet a = 1\n```\n\nafter')
  assert.equal(selected(r), 'let a = 1')
  assert.equal(selected(codeBlock('', 0, 0)), 'code')
  assert.match(codeBlock('has ``` inside', 0, 14).text, /^~~~\nhas ``` inside\n~~~/)
})

test('insertLink selects the address', () => {
  const r = insertLink('see docs here', 4, 8)
  assert.equal(r.text, 'see [docs](https://) here')
  assert.equal(selected(r), 'https://')
})

test('the table template renders as a table', () => {
  assert.match(renderMarkdown(TABLE_TEMPLATE), /<table>[\s\S]*<th>Column 1<\/th>/)
})
