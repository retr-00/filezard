import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DIE_FACES, rollDice, flipCoins, diceLabel, describeRoll, diceRoller } from './dice.js'
import { scriptedSource } from './random.js'
import { specValues, visibleOptions } from '../util.js'

const run = overrides => diceRoller.run('', specValues(diceRoller, overrides))

test('dice and coins follow the random source', () => {
  assert.deepEqual(rollDice(3, 6, scriptedSource([0, 5, 2])), [1, 6, 3])
  assert.deepEqual(rollDice(1, 20, scriptedSource([19])), [20])
  assert.deepEqual(flipCoins(3, scriptedSource([0, 1, 0])), ['Heads', 'Tails', 'Heads'])
  assert.throws(() => rollDice(0, 6), RangeError)
  assert.throws(() => rollDice(1, 1), RangeError)
  assert.throws(() => flipCoins(0), RangeError)
})

test('a die lands on every face equally often', () => {
  const counts = new Array(7).fill(0)
  for (const r of rollDice(60000, 6)) counts[r]++
  assert.equal(counts[0], 0)
  // Expected 10,000 each; ±700 is more than 7 standard deviations.
  for (let face = 1; face <= 6; face++) assert.ok(Math.abs(counts[face] - 10000) < 700, `face ${face}: ${counts[face]}`)
  const heads = flipCoins(20000).filter(f => f === 'Heads').length
  assert.ok(Math.abs(heads - 10000) < 530, `heads ${heads}`)
})

test('roll labels and sums', () => {
  assert.equal(diceLabel(3, 8), '3d8')
  assert.equal(diceLabel(2, 6, 3), '2d6 + 3')
  assert.equal(diceLabel(1, 20, -2), '1d20 - 2')
  assert.deepEqual(describeRoll([3, 5], 6, 2), { total: 10, text: `${DIE_FACES[2]} ${DIE_FACES[4]}\n2d6 + 2: 3 + 5 + 2 = 10` })
  assert.deepEqual(describeRoll([17], 20), { total: 17, text: '1d20: 17' })
  assert.deepEqual(describeRoll([4, 1], 8, -1), { total: 4, text: '2d8 - 1: 4 + 1 + (-1) = 4' })
  assert.equal(DIE_FACES.length, 6)
  assert.equal(DIE_FACES[0].codePointAt(0), 0x2680)
})

test('the spec rolls dice by default', () => {
  const out = run({})
  assert.match(out.output, /^[⚀-⚅] [⚀-⚅]\n2d6: [1-6] \+ [1-6] = \d+$/u)
  const [a, b] = out.output.split('\n')[1].match(/: (\d) \+ (\d)/).slice(1).map(Number)
  assert.equal(out.stats[0].value, String(a + b))
  assert.equal(out.stats.length, 3)
  const custom = run({ dice: 5, sides: 'custom', customSides: 30, modifier: 10 })
  const rolls = custom.output.match(/^5d30 \+ 10: (.*) = (\d+)$/)
  assert.ok(rolls, custom.output)
  const values = rolls[1].split(' + ').map(Number)
  assert.equal(values.length, 6, 'five dice and the modifier')
  for (const v of values.slice(0, 5)) assert.ok(v >= 1 && v <= 30)
  assert.equal(Number(rolls[2]), values.reduce((s, v) => s + v, 0))
})

test('the spec flips coins', () => {
  const one = run({ mode: 'coin' })
  assert.ok(['Heads', 'Tails'].includes(one.output))
  assert.deepEqual(one.stats, [{ label: 'The coin landed on', value: one.output }])
  const ten = run({ mode: 'coin', coins: 10 })
  const flips = ten.output.split(', ')
  assert.equal(flips.length, 10)
  const heads = flips.filter(f => f === 'Heads').length
  assert.equal(ten.stats[0].value.split(' ')[0], String(heads))
  assert.equal(ten.stats[1].value.split(' ')[0], String(10 - heads))
})

test('options shown per mode', () => {
  assert.deepEqual(visibleOptions(diceRoller).map(o => o.key), ['mode', 'dice', 'sides', 'modifier'])
  assert.deepEqual(visibleOptions(diceRoller, specValues(diceRoller, { sides: 'custom' })).map(o => o.key), ['mode', 'dice', 'sides', 'customSides', 'modifier'])
  assert.deepEqual(visibleOptions(diceRoller, specValues(diceRoller, { mode: 'coin' })).map(o => o.key), ['mode', 'coins'])
})
