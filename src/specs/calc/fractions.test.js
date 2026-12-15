import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fraction, add, subtract, multiply, divide, parseFraction, formatFraction, formatMixed, toDecimal, fractionCalculator } from './fractions.js'
import { specValues, visibleOptions } from '../util.js'

const f = (n, d = 1) => fraction(BigInt(n), BigInt(d))
const parsed = text => formatFraction(parseFraction(text).value)
const run = (overrides = {}) => fractionCalculator.compute(specValues(fractionCalculator, overrides))
const result = (out, label) => out.results.find(r => r.label === label)?.value

test('arithmetic stays exact and reduced', () => {
  assert.deepEqual(add(f(3, 4), f(1, 6)), f(11, 12))
  assert.deepEqual(subtract(f(1, 3), f(1, 2)), f(-1, 6))
  assert.deepEqual(multiply(f(3, 2), f(2, 3)), f(1))
  assert.deepEqual(divide(f(3, 4), f(1, 6)), f(9, 2))
  assert.deepEqual(f(6, -8), { n: -3n, d: 4n }, 'the sign moves to the top')
  assert.throws(() => f(1, 0))
  // 1/3 + 1/3 + 1/3 is exactly 1 (no floating-point drift)
  assert.deepEqual(add(add(f(1, 3), f(1, 3)), f(1, 3)), f(1))
})

test('reading fractions, mixed numbers and decimals', () => {
  assert.equal(parsed('3/4'), '3/4')
  assert.equal(parsed(' 18 / 24 '), '3/4')
  assert.equal(parsed('-1 1/2'), '-3/2')
  assert.equal(parsed('1.25'), '5/4')
  assert.equal(parsed('-0.125'), '-1/8')
  assert.equal(parsed('0.(3)'), '1/3')
  assert.equal(parsed('0.1(6)'), '1/6')
  assert.equal(parsed('1.2(34)'), '611/495') // 1.2343434…
  assert.equal(parsed('3/-6'), '-1/2')
  assert.equal(parsed('7'), '7')
  assert.equal(parseFraction('1/0').error, 'A denominator cannot be 0.')
  assert.match(parseFraction('Hello world 123').error, /not a fraction/)
  assert.match(parseFraction('1'.repeat(61)).error, /at most 60 digits/)
})

test('mixed numbers and exact decimals', () => {
  assert.equal(formatMixed(f(5, 4)), '1 1/4')
  assert.equal(formatMixed(f(-11, 4)), '-2 3/4')
  assert.equal(formatMixed(f(3, 4)), '3/4')
  assert.equal(formatMixed(f(8, 4)), '2')
  assert.equal(toDecimal(f(1, 6)).text, '0.1(6)')
  assert.equal(toDecimal(f(1, 7)).text, '0.(142857)')
  assert.equal(toDecimal(f(22, 7)).text, '3.(142857)')
  assert.equal(toDecimal(f(-1, 6)).text, '-0.1(6)')
  assert.equal(toDecimal(f(3, 8)).text, '0.375')
  assert.equal(toDecimal(f(1, 97)).exact, false, 'a 96-digit period is cut off')
  assert.match(toDecimal(f(1, 97)).text, /^0\.0103.*…$/)
})

test('calculator with working', () => {
  const out = run()
  assert.equal(out.results[0].label, '3/4 + 1/6')
  assert.equal(out.results[0].value, '11/12')
  assert.equal(result(out, 'Working'), '3/4 + 1/6 = 9/12 + 2/12 = 11/12')
  assert.equal(result(out, 'Decimal (bracketed digits repeat)'), '0.91(6)')
  assert.equal(result(out, 'Percent'), '91.(6)%')
  assert.equal(result(out, 'Approximately'), '0.916666666667')
  assert.equal(result(run({ a: '1 1/2', op: 'multiply', b: '2/3' }), 'Working'), '3/2 × 2/3 = 6/6 = 1')
  const div = run({ op: 'divide' })
  assert.equal(div.results[0].value, '9/2')
  assert.equal(result(div, 'Working'), '3/4 ÷ 1/6 = 3/4 × 6/1 = 18/4 = 9/2')
  assert.equal(result(div, 'Mixed number'), '4 1/2')
  assert.equal(result(run({ op: 'divide', b: '-1/2' }), 'Working'), '3/4 ÷ -1/2 = 3/4 × -2/1 = -6/4 = -3/2')
  assert.equal(result(run({ a: '1/3', op: 'subtract', b: '1/2' }), 'Working'), '1/3 − 1/2 = 2/6 − 3/6 = -1/6')
  assert.equal(run({ op: 'divide', b: '0' }).error, 'Cannot divide by zero.')
  assert.equal(run({ b: 'x' }).error, '"x" is not a fraction. Write 3/4, 1 1/2, 0.75 or 0.(3).')
})

test('simplify and convert', () => {
  const out = run({ mode: 'simplify' })
  assert.equal(out.results[0].value, '3/4')
  assert.equal(result(out, 'Divided top and bottom by'), '6')
  assert.equal(result(out, 'Decimal'), '0.75')
  assert.equal(result(out, 'Percent'), '75%')
  assert.equal(run({ mode: 'simplify', value: '0.1(6)' }).results[0].value, '1/6')
  assert.equal(result(run({ mode: 'simplify', value: '1.25' }), 'Mixed number'), '1 1/4')
  assert.deepEqual(visibleOptions(fractionCalculator, specValues(fractionCalculator, { mode: 'simplify' })).map(o => o.key), ['mode', 'value'])
})
