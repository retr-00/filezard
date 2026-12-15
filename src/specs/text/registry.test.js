// Checks the text group's registry entries: required fields, unique ids, icons,
// that every bound spec export exists, and that every spec survives awkward
// input with its default options (what the page does when it first opens).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import entries from '../../registry/parts/text.js'
import { specValues } from './spec-utils.js'
import { TOOL_KINDS } from '../../registry/schema.js'

const here = dirname(fileURLToPath(import.meta.url))
const registryDir = join(here, '../../registry')
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const KINDS = new Set(TOOL_KINDS)
const OPTION_TYPES = new Set(['select', 'toggle', 'number', 'range', 'text', 'textarea', 'color', 'date', 'time', 'datetime'])

async function specOf(entry) {
  const { module, name } = entry.load.spec
  const mod = await module()
  return mod[name]
}

test('every entry has the required fields', () => {
  assert.ok(entries.length > 0)
  for (const entry of entries) {
    for (const field of ['id', 'name', 'desc', 'icon', 'load', 'kind']) assert.ok(entry[field], `${entry.id} has ${field}`)
    assert.match(entry.id, ID)
    assert.ok(KINDS.has(entry.kind), `${entry.id} kind`)
    assert.equal(typeof entry.load, 'function')
    assert.ok(typeof entry.icon === 'object' || typeof entry.icon === 'function', `${entry.id} icon is a component`)
    assert.ok(entry.desc.length <= 120, `${entry.id} desc is one short line`)
    if (entry.guide) {
      assert.ok(Array.isArray(entry.guide.steps) && entry.guide.steps.length > 0)
      assert.ok(Array.isArray(entry.guide.features) && entry.guide.features.length > 0)
    }
  }
})

test('ids and names are unique within the group', () => {
  const ours = entries.map(e => e.id)
  assert.equal(new Set(ours).size, ours.length, 'no duplicates in parts/text.js')
  const names = entries.map(e => e.name)
  assert.equal(new Set(names).size, names.length, 'no duplicate names in parts/text.js')
  // Clashes with other groups are checked by src/registry/registry.test.js.
})

test('bespoke entries point at existing components with valid props', async () => {
  const { STYLE_GROUPS, STYLES } = await import('./fancy.js')
  for (const entry of entries) {
    if (entry.load.spec) continue
    const path = String(entry.load).match(/import\(['"]([^'"]+)['"]\)/)?.[1]
    assert.ok(path, `${entry.id}: loader imports a file`)
    assert.ok(existsSync(join(registryDir, 'parts', path)), `${entry.id}: ${path} exists`)
    const props = entry.props || {}
    if (path.endsWith('FancyTextTool.jsx')) {
      if (props.group !== undefined) assert.ok(STYLE_GROUPS.includes(props.group), `${entry.id}: group ${props.group}`)
      else assert.match(entry.desc, new RegExp(`\\b${STYLES.length} Unicode styles`), `${entry.id}: the style count in the description is right`)
    } else if (path.endsWith('MarkdownTool.jsx')) {
      assert.ok([undefined, 'editor', 'preview', 'html'].includes(props.mode), `${entry.id}: mode`)
    } else if (path.endsWith('TextDiffTool.jsx')) {
      assert.ok([undefined, true, false].includes(props.markdown), `${entry.id}: markdown flag`)
    } else assert.fail(`${entry.id}: unknown component ${path}`)
  }
})

test('every bound spec exists and has a valid option schema', async () => {
  for (const entry of entries) {
    if (!entry.load.spec) continue
    const spec = await specOf(entry)
    assert.ok(spec, `${entry.id}: export "${entry.load.spec.name}" exists`)
    assert.equal(typeof spec.run, 'function', `${entry.id}: run()`)
    const keys = new Set()
    for (const option of spec.options || []) {
      assert.ok(option.key && !keys.has(option.key), `${entry.id}: option key ${option.key} is unique`)
      keys.add(option.key)
      assert.ok(OPTION_TYPES.has(option.type), `${entry.id}: option ${option.key} type`)
      assert.ok(option.label, `${entry.id}: option ${option.key} has a label`)
      if (option.type === 'select') {
        assert.ok(option.choices?.length, `${entry.id}: ${option.key} has choices`)
        const values = option.choices.map(c => c.value)
        assert.equal(new Set(values.map(String)).size, values.length, `${entry.id}: ${option.key} choice values are unique`)
        if (option.default !== undefined) assert.ok(values.includes(option.default), `${entry.id}: ${option.key} default is a choice`)
      }
    }
  }
})

const AWKWARD = [
  '',
  ' ',
  '\n\n',
  'Emoji 👍🏽 and 👨\u200D👩\u200D👧 family, cafe\u0301 and 漢字テキスト.',
  '\uFEFFFirst line\r\nSecond line\r\n\r\nThird line\r\n',
  'Old Mac\rline endings\r',
  '<p>Some <b>HTML</b> &amp; entities</p>',
  '# Heading\n\n- item [link](https://example.com)\n\n```\ncode\n```\n',
]
const LONG = 'The quick brown fox jumps over the lazy dog. Contact a@b.co or +1 555 123 4567, see https://example.com/x #tag @name 3.14\n'.repeat(1500)

test('every spec runs on awkward input with its default options', async () => {
  for (const entry of entries) {
    if (!entry.load.spec) continue
    const spec = await specOf(entry)
    const values = specValues(spec)
    for (const input of [...AWKWARD, LONG]) {
      const started = Date.now()
      let result
      await assert.doesNotReject(async () => { result = await spec.run(input, values) }, `${entry.id} on ${JSON.stringify(input.slice(0, 30))}`)
      const elapsed = Date.now() - started
      assert.ok(elapsed < 3000, `${entry.id} took ${elapsed} ms on ${input.length} characters`)
      const normal = typeof result === 'string' ? { output: result } : (result || {})
      assert.ok(normal.output === undefined || typeof normal.output === 'string', `${entry.id}: output is text`)
      if (normal.error) assert.equal(typeof normal.error, 'string')
      for (const stat of normal.stats || []) assert.ok(stat.label && stat.value !== undefined, `${entry.id}: stat shape`)
      if (normal.stats) assert.equal(new Set(normal.stats.map(s => s.label)).size, normal.stats.length, `${entry.id}: stat labels are unique (React keys)`)
      if (normal.table) {
        assert.ok(Array.isArray(normal.table.columns) && Array.isArray(normal.table.rows), `${entry.id}: table shape`)
        assert.equal(new Set(normal.table.columns).size, normal.table.columns.length, `${entry.id}: column names are unique (React keys)`)
      }
    }
  }
})
