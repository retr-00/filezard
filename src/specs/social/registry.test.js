// Checks the social group's registry entries in Node: required fields, no platform
// logos as icons, every bound spec exists, and every text spec survives awkward input
// with its default options (what a page does when it first opens).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as lucide from 'lucide-react'
import entries from '../../registry/parts/social.js'
import { TOOL_KINDS } from '../../registry/schema.js'
import { specValues } from '../util.js'

const specOf = async entry => (await entry.load.spec.module())[entry.load.spec.name]

test('entries have the required fields and short descriptions', () => {
  assert.equal(entries.length, 19)
  const ids = new Set()
  for (const entry of entries) {
    for (const field of ['id', 'name', 'desc', 'icon', 'load', 'kind']) assert.ok(entry[field], `${entry.id} has ${field}`)
    assert.match(entry.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.ok(!ids.has(entry.id), `${entry.id} is unique`)
    ids.add(entry.id)
    assert.ok(TOOL_KINDS.includes(entry.kind))
    assert.ok(entry.desc.length <= 120, `${entry.id}: desc is one short line`)
    assert.ok(entry.load.spec, `${entry.id} is bound to a shell`)
  }
})

test('no platform logos are used as icons', () => {
  const logos = ['Instagram', 'Youtube', 'Linkedin', 'Twitter', 'Facebook', 'Twitch', 'Github', 'Gitlab', 'Dribbble', 'Figma']
    .map(name => lucide[name]).filter(Boolean)
  for (const entry of entries) assert.ok(!logos.includes(entry.icon), `${entry.id} uses a logo`)
})

test('every bound spec exists and image specs make a frame for each fit', async () => {
  for (const entry of entries) {
    const spec = await specOf(entry)
    assert.ok(spec, `${entry.id}: export ${entry.load.spec.name}`)
    if (entry.load.spec.shell !== 'image') continue
    for (const fit of ['cover', 'contain', 'blur']) {
      for (const source of [{ width: 64, height: 48 }, { width: 1, height: 4000 }, { width: 5000, height: 1 }]) {
        const plan = spec.transform(source, specValues(spec, { fit }), { scale: 1 })
        assert.ok(plan.width > 0 && plan.height > 0 && plan.width <= 4096 && plan.height <= 4096, entry.id)
        assert.equal(typeof plan.draw, 'function')
      }
    }
  }
})

const AWKWARD = [
  '',
  ' ',
  '\n\n',
  `Emoji 👍🏽 and 👨${String.fromCodePoint(0x200d)}👩${String.fromCodePoint(0x200d)}👧 family, cafe${String.fromCodePoint(0x301)} and 漢字テキスト.`,
  `${String.fromCodePoint(0xfeff)}First line\r\nSecond line\r\n\r\nThird line\r\n`,
  'Old Mac\rline endings\r',
  '<p>Some <b>HTML</b> &amp; entities</p> #tag @name https://example.com',
  '#a#b ## # #1 #_ ＃wide @@x',
  'x'.repeat(5000),
]
const LONG = 'The quick brown fox jumps over the lazy dog. Contact a@b.co or see https://example.com/x #tag @name 3.14\n'.repeat(1500)

test('every text spec runs on awkward input with its default options', async () => {
  for (const entry of entries) {
    if (entry.load.spec.shell !== 'text') continue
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
      if (normal.stats) assert.equal(new Set(normal.stats.map(s => s.label)).size, normal.stats.length, `${entry.id}: stat labels are unique`)
      if (normal.table) {
        assert.equal(new Set(normal.table.columns).size, normal.table.columns.length, `${entry.id}: column names are unique`)
        for (const row of normal.table.rows) assert.equal(row.length, normal.table.columns.length, `${entry.id}: row width`)
      }
    }
  }
})
