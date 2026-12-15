// Dice roller and coin flip (TextTool spec, no input).
// Every die and coin uses crypto.getRandomValues with rejection sampling (random.js).
import { formatNumber } from '../util.js'
import { randomBelow, defaultSource } from './random.js'

// U+2680–U+2685: die faces one to six.
export const DIE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅']

export const DIE_SIDES = [4, 6, 8, 10, 12, 20, 100]

/** `count` rolls of a die with `sides` sides (1 to sides each). */
export function rollDice(count, sides, next = defaultSource) {
  if (!Number.isInteger(count) || count < 1) throw new RangeError('Roll at least one die.')
  if (!Number.isInteger(sides) || sides < 2) throw new RangeError('A die needs at least 2 sides.')
  return Array.from({ length: count }, () => 1 + randomBelow(sides, next))
}

/** `count` coin flips: 'Heads' or 'Tails'. */
export function flipCoins(count, next = defaultSource) {
  if (!Number.isInteger(count) || count < 1) throw new RangeError('Flip at least one coin.')
  return Array.from({ length: count }, () => (randomBelow(2, next) === 0 ? 'Heads' : 'Tails'))
}

/** "2d6 + 3" style name of a roll. */
export function diceLabel(count, sides, modifier = 0) {
  const base = `${count}d${sides}`
  if (!modifier) return base
  return `${base} ${modifier > 0 ? '+' : '-'} ${Math.abs(modifier)}`
}

/** Text for a roll: faces for d6, then the sum written out. */
export function describeRoll(rolls, sides, modifier = 0) {
  const total = rolls.reduce((a, b) => a + b, 0) + modifier
  const parts = rolls.map(String)
  if (modifier) parts.push(modifier > 0 ? String(modifier) : `(${modifier})`)
  const sum = rolls.length === 1 && !modifier ? `${total}` : `${parts.join(' + ')} = ${total}`
  const faces = sides === 6 && rolls.length <= 30 ? `${rolls.map(r => DIE_FACES[r - 1]).join(' ')}\n` : ''
  return { total, text: `${faces}${diceLabel(rolls.length, sides, modifier)}: ${sum}` }
}

const sidesOf = o => (o.sides === 'custom' ? Math.round(Number(o.customSides) || 0) : Number(o.sides))
const isDice = v => v.mode !== 'coin'

export const diceRoller = {
  input: false,
  options: [
    {
      key: 'mode', label: 'What to do', type: 'select', default: 'dice', wide: true,
      choices: [{ value: 'dice', label: 'Roll dice' }, { value: 'coin', label: 'Flip coins' }],
    },
    { key: 'dice', label: 'Number of dice', type: 'number', min: 1, max: 100, step: 1, default: 2, show: isDice },
    {
      key: 'sides', label: 'Sides on each die', type: 'select', default: 6, show: isDice,
      choices: [...DIE_SIDES.map(n => ({ value: n, label: `d${n} (${n} sides)` })), { value: 'custom', label: 'Other number of sides' }],
    },
    { key: 'customSides', label: 'Number of sides', type: 'number', min: 2, max: 1000, step: 1, default: 30, show: v => isDice(v) && v.sides === 'custom' },
    { key: 'modifier', label: 'Add to the total', type: 'number', min: -1000, max: 1000, step: 1, default: 0, help: 'For rolls such as 2d6 + 3. Use a negative number to subtract.', show: isDice },
    { key: 'coins', label: 'Number of coins', type: 'number', min: 1, max: 1000, step: 1, default: 1, show: v => v.mode === 'coin' },
  ],
  regenerate: 'Roll or flip again',
  output: { label: 'Result', rows: 3, filename: 'dice-roll.txt' },
  run(_input, o) {
    if (o.mode === 'coin') {
      const count = Math.max(1, Math.min(1000, Math.round(Number(o.coins) || 1)))
      const flips = flipCoins(count)
      if (count === 1) return { output: flips[0], stats: [{ label: 'The coin landed on', value: flips[0] }] }
      const heads = flips.filter(f => f === 'Heads').length
      const pct = n => `${formatNumber((n / count) * 100, 1)}%`
      return {
        output: flips.join(', '),
        stats: [
          { label: 'Heads', value: `${formatNumber(heads)} (${pct(heads)})` },
          { label: 'Tails', value: `${formatNumber(count - heads)} (${pct(count - heads)})` },
        ],
      }
    }
    const count = Math.max(1, Math.min(100, Math.round(Number(o.dice) || 1)))
    const sides = sidesOf(o)
    if (!Number.isInteger(sides) || sides < 2 || sides > 1000) return { output: '', error: 'Choose a die with 2 to 1,000 sides.' }
    const modifier = Math.round(Number(o.modifier) || 0)
    const rolls = rollDice(count, sides)
    const { total, text } = describeRoll(rolls, sides, modifier)
    const stats = [{ label: 'Total', value: formatNumber(total) }]
    if (count > 1) stats.push({ label: 'Highest die', value: String(Math.max(...rolls)) }, { label: 'Lowest die', value: String(Math.min(...rolls)) })
    return { output: text, stats }
  },
}
