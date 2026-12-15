import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEntries, pickWinners, makeTeams, randomPicker } from './random-picker.js'
import { scriptedSource } from './random.js'
import { specValues, visibleOptions } from '../util.js'

const run = (input, overrides = {}) => randomPicker.run(input, specValues(randomPicker, overrides))

test('entries are trimmed, blank ones dropped, commas optional', () => {
  assert.deepEqual(parseEntries('a\n\n b \r\nc\n'), ['a', 'b', 'c'])
  assert.deepEqual(parseEntries('a, b,c\nd'), ['a, b,c', 'd'])
  assert.deepEqual(parseEntries('a, b,c\nd', { split: 'commas' }), ['a', 'b', 'c', 'd'])
  assert.deepEqual(parseEntries('Ann\nann\nBen\nAnn', { dedupe: true }), ['Ann', 'Ben'])
  assert.deepEqual(parseEntries('Ann\nann'), ['Ann', 'ann'], 'duplicates are kept unless asked')
  assert.deepEqual(parseEntries(''), [])
})

test('winners follow the random source', () => {
  assert.deepEqual(pickWinners(['a', 'b', 'c', 'd'], 2, {}, scriptedSource([3, 2])), ['d', 'a'])
  assert.deepEqual(pickWinners(['a', 'b'], 3, { repeats: true }, scriptedSource([1, 1, 0])), ['b', 'b', 'a'])
  assert.throws(() => pickWinners(['a'], 2, {}), RangeError)
})

test('teams are dealt evenly after a shuffle', () => {
  assert.deepEqual(makeTeams(['a', 'b', 'c', 'd', 'e'], 2, () => 0), [['b', 'd', 'a'], ['c', 'e']])
  const teams = makeTeams(Array.from({ length: 23 }, (_, i) => `p${i}`), 4)
  assert.deepEqual(teams.map(t => t.length).sort(), [5, 6, 6, 6])
  assert.equal(new Set(teams.flat()).size, 23)
})

test('every entry has the same chance', () => {
  const counts = { a: 0, b: 0, c: 0, d: 0 }
  for (let i = 0; i < 20000; i++) counts[pickWinners(['a', 'b', 'c', 'd'], 1)[0]]++
  // Expected 5,000 each; ±450 is more than 7 standard deviations.
  for (const c of Object.values(counts)) assert.ok(Math.abs(c - 5000) < 450, `count ${c}`)
})

test('the spec picks, shuffles and splits', () => {
  const names = ['Amara', 'Ben', 'Chloé', 'Dev', 'Emma']
  const one = run(names.join('\n'))
  assert.ok(names.includes(one.output))
  assert.deepEqual(one.stats, [{ label: 'Entries', value: '5' }, { label: 'Winner', value: one.output }])

  const three = run(names.join('\n'), { count: 3 })
  const lines = three.output.split('\n')
  assert.equal(lines.length, 3)
  assert.match(lines[0], /^1\. /)
  assert.equal(new Set(lines.map(l => l.slice(3))).size, 3, 'no repeats by default')

  const shuffled = run(names.join('\n'), { mode: 'shuffle' })
  assert.deepEqual(shuffled.output.split('\n').map(l => l.replace(/^\d+\. /, '')).sort(), [...names].sort())

  const teams = run(names.join('\n'), { mode: 'teams', teams: 2 })
  assert.match(teams.output, /^Team 1: .+\nTeam 2: .+$/)
  assert.deepEqual(teams.stats.at(-1), { label: 'People per team', value: '2–3' })
})

test('impossible requests are explained', () => {
  assert.equal(run('   \n ').note, 'Add some entries first, one per line.')
  assert.match(run('a\nb', { count: 3 }).error, /3 winners but there are only 2 entries/)
  assert.match(run('a', { count: 2 }).error, /there is only 1 entry/)
  assert.equal(run('a\nb', { count: 3, repeats: true }).output.split('\n').length, 3)
  assert.match(run('a\nb', { mode: 'teams', teams: 3 }).error, /not enough for 3 teams/)
})

test('options shown per mode', () => {
  assert.deepEqual(visibleOptions(randomPicker).map(o => o.key), ['mode', 'count', 'repeats', 'dedupe', 'split'])
  assert.deepEqual(visibleOptions(randomPicker, specValues(randomPicker, { mode: 'teams' })).map(o => o.key), ['mode', 'teams', 'dedupe', 'split'])
  assert.equal(randomPicker.live, false)
})
