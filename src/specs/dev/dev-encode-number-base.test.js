import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseInBase, formatInBase, twosComplement, numberBaseConverter } from './dev-encode-number-base.js'
import { specValues, visibleOptions } from '../util.js'

const convert = (text, from, to, options) => formatInBase(parseInBase(text, from), to, options).text

test('whole numbers between bases', () => {
  assert.equal(convert('255', 10, 16), 'FF')
  assert.equal(convert('255', 10, 2), '11111111')
  assert.equal(convert('255', 10, 8), '377')
  assert.equal(convert('255', 10, 36), '73')
  assert.equal(convert('ff', 16, 10), '255')
  assert.equal(convert('0x1F', 16, 10), '31')
  assert.equal(convert('0b1010', 2, 10), '10')
  assert.equal(convert('0o17', 8, 10), '15')
  assert.equal(convert('Z', 36, 10), '35')
  assert.equal(convert('120', 3, 10), '15')
  assert.equal(convert('0', 10, 2), '0')
  assert.equal(convert('-0', 10, 2), '0')
  assert.equal(convert('-255', 10, 16), '-FF')
  assert.equal(convert('+7', 10, 2), '111')
  assert.equal(convert('1 000 000', 10, 16), 'F4240')
  assert.equal(convert('dead_beef', 16, 10), '3735928559')
})

test('numbers far beyond 64 bits stay exact', () => {
  const twoTo100 = '1267650600228229401496703205376'
  assert.equal(convert(twoTo100, 10, 16), `1${'0'.repeat(25)}`)
  assert.equal(convert(`1${'0'.repeat(100)}`, 2, 10), twoTo100)
  const big = '123456789012345678901234567890123456789'
  assert.equal(convert(convert(big, 10, 7), 7, 10), big)
})

test('fractions are exact or cut with an ellipsis', () => {
  assert.equal(convert('1010.1', 2, 10), '10.5')
  assert.equal(convert('10.5', 10, 16), 'A.8')
  assert.equal(convert('0.75', 10, 2), '0.11')
  assert.equal(convert('.5', 10, 2), '0.1')
  assert.equal(convert('1.', 10, 2), '1')
  const tenth = formatInBase(parseInBase('0.1', 10), 2)
  assert.equal(tenth.truncated, true)
  assert.equal(tenth.text, `0.${'00011001100110011001100110011001'}…`)
  assert.equal(convert('0.1', 3, 10, { maxFraction: 5 }), '0.33333…')
  assert.equal(convert('-0.5', 10, 2), '-0.1')
})

test('grouping digits', () => {
  assert.equal(convert('255', 10, 2, { group: true }), '1111 1111')
  assert.equal(convert('1000000', 10, 10, { group: true }), '1,000,000')
  assert.equal(convert('3735928559', 10, 16, { group: true }), 'DEAD BEEF')
  assert.equal(convert('511', 10, 8, { group: true }), '777')
  assert.equal(convert('4095', 10, 8, { group: true }), '7 777')
  assert.equal(convert('12', 10, 2, { group: true }), '1100')
})

test('bad input is explained', () => {
  assert.throws(() => parseInBase('102', 2), /“2” is not a digit in binary \(binary uses 0–1\)/)
  assert.throws(() => parseInBase('1g', 16), /“g” is not a digit in hexadecimal \(hexadecimal uses 0–9 and A–F\)/)
  assert.throws(() => parseInBase('12a', 10), /“a” is not a decimal digit/)
  assert.throws(() => parseInBase('1.2.3', 10), /only one point/)
  assert.throws(() => parseInBase('', 10), /Type a number/)
  assert.throws(() => parseInBase('-', 10), /Type a number/)
  assert.throws(() => parseInBase('1€', 10), /“€” is not a decimal digit/)
})

test('two’s complement for negative numbers', () => {
  assert.deepEqual(twosComplement(-1n), { bits: 8, value: 255n })
  assert.deepEqual(twosComplement(-128n), { bits: 8, value: 128n })
  assert.deepEqual(twosComplement(-129n), { bits: 16, value: 65407n })
  assert.equal(twosComplement(5n), null)
  assert.equal(twosComplement(-(1n << 200n)), null)
})

test('the calculator', () => {
  const run = overrides => numberBaseConverter.compute(specValues(numberBaseConverter, overrides))
  const out = run({})
  assert.deepEqual(out.results.slice(0, 5).map(r => r.value), ['255', 'FF', '11111111', '377', '73'])
  assert.equal(out.results.find(r => r.label === 'Bits needed').value, '8')
  const negative = run({ value: '-255' })
  assert.equal(negative.results.find(r => r.label.includes('(hex)')).value, 'FF01')
  assert.equal(negative.results.find(r => r.label.includes('(binary)')).value, '1111111100000001')
  assert.equal(run({ value: 'FF', from: 16 }).results[0].value, '255')
  assert.equal(run({ value: '21', from: 0, fromCustom: 3 }).results[0].value, '7')
  assert.equal(run({ value: '7', to: 7 }).results[4].value, '10')
  assert.match(run({ value: '0.1' }).note, /cut after 32 digits/)
  assert.equal(run({ value: '0.5' }).note, undefined)
  assert.match(run({ value: '12', from: 2 }).error, /not a digit in binary/)
  assert.equal(run({ value: ' ' }).note, 'Type a number to convert.')
  assert.match(run({ to: 40 }).error, /extra base must be a whole number from 2 to 36/)
  assert.match(run({ from: 0, fromCustom: 1 }).error, /base it is written in/)
  assert.deepEqual(visibleOptions(numberBaseConverter).map(o => o.key), ['value', 'from', 'to', 'group'])
})

test('copy buttons on every converted value, not on the bit count', () => {
  const run = overrides => numberBaseConverter.compute(specValues(numberBaseConverter, overrides))
  // CalcTool shows a copy button on primary results and on rows with copy: true.
  const copyable = out => out.results.filter(r => r.primary || r.copy).map(r => r.label)
  assert.deepEqual(copyable(run({})), ['Decimal', 'Hexadecimal', 'Binary', 'Octal', 'Base 36'])
  const negative = run({ value: '-255' })
  assert.deepEqual(copyable(negative), ['Decimal', 'Hexadecimal', 'Binary', 'Octal', 'Base 36', 'Two’s complement, 16-bit (hex)', 'Two’s complement, 16-bit (binary)'])
  assert.ok(negative.results.some(r => r.label === 'Bits needed' && !r.copy))
})
