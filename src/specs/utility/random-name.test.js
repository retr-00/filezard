import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FEMALE_NAMES, MALE_NAMES, SURNAMES, makeName, possibleNames, generateNames, randomNameGenerator } from './random-name.js'
import { scriptedSource } from './random.js'
import { specValues, visibleOptions } from '../util.js'

test('name lists are clean and have no duplicates', () => {
  for (const [label, list] of [['female', FEMALE_NAMES], ['male', MALE_NAMES], ['surnames', SURNAMES]]) {
    assert.ok(list.length >= 100, label)
    assert.equal(new Set(list).size, list.length, `${label} has duplicates`)
    for (const name of list) assert.match(name, /^\p{Lu}[\p{L}' -]*\p{Ll}$/u, `${label}: "${name}"`)
  }
  const overlap = FEMALE_NAMES.filter(n => MALE_NAMES.includes(n))
  assert.deepEqual(overlap, [], 'a name is in both first-name lists')
})

test('names follow the random source in each format', () => {
  assert.equal(makeName('full', ['Ann', 'Bob'], scriptedSource([0, 2])), `Ann ${SURNAMES[2]}`)
  assert.equal(makeName('reverse', ['Ann', 'Bob'], scriptedSource([1, 0])), `${SURNAMES[0]}, Bob`)
  assert.equal(makeName('middle', ['Ann', 'Bob'], scriptedSource([0, 1, 3])), `Ann B. ${SURNAMES[3]}`)
  assert.equal(makeName('first', ['Ann', 'Bob'], scriptedSource([1])), 'Bob')
  assert.equal(makeName('last', ['Ann'], scriptedSource([4])), SURNAMES[4])
})

test('unique names up to what the lists can make', () => {
  const full = generateNames({ count: 500 })
  assert.equal(new Set(full.names).size, 500)
  assert.equal(possibleNames('first', FEMALE_NAMES), FEMALE_NAMES.length)
  assert.equal(possibleNames('full', MALE_NAMES), MALE_NAMES.length * SURNAMES.length)
  const allFemale = generateNames({ count: FEMALE_NAMES.length, gender: 'female', format: 'first' })
  assert.deepEqual([...allFemale.names].sort(), [...FEMALE_NAMES].sort())
  assert.match(generateNames({ count: FEMALE_NAMES.length + 1, gender: 'female', format: 'first' }).error, /Only 110 different names/)
  assert.match(generateNames({ count: SURNAMES.length + 1, format: 'last' }).error, /different names are available/)
  assert.equal(generateNames({ count: 300, format: 'last', unique: false }).names.length, 300)
})

test('gender choice limits the first names', () => {
  for (const name of generateNames({ count: 50, gender: 'male', format: 'first' }).names) assert.ok(MALE_NAMES.includes(name), name)
  for (const name of generateNames({ count: 50, gender: 'female', format: 'full' }).names) assert.ok(FEMALE_NAMES.includes(name.split(' ')[0]), name)
})

test('the spec lists one name per line', () => {
  const out = randomNameGenerator.run('', specValues(randomNameGenerator))
  const lines = out.output.split('\n')
  assert.equal(lines.length, 10)
  for (const line of lines) assert.match(line, /^\S+ \S+$/)
  assert.deepEqual(out.stats, [{ label: 'Names', value: '10' }])
  const reverse = randomNameGenerator.run('', specValues(randomNameGenerator, { count: 3, format: 'reverse' }))
  for (const line of reverse.output.split('\n')) assert.match(line, /^[^,]+, \S+$/)
  assert.equal(visibleOptions(randomNameGenerator, specValues(randomNameGenerator, { format: 'last' })).some(o => o.key === 'gender'), false)
})
