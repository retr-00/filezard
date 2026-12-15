import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roundTo, formatSig, money, pct, groupDigits, groupIndian, clock, durationWords, durationShort, parseDecimal } from './format.js'

test('roundTo rounds half away from zero on the visible digits', () => {
  assert.equal(roundTo(1.005, 2), 1.01)
  assert.equal(roundTo(-1.005, 2), -1.01)
  assert.equal(roundTo(2.345, 2), 2.35)
  assert.equal(roundTo(-0.001, 2), 0)
  assert.equal(roundTo(1234.5, 0), 1235)
})

test('formatSig keeps significant digits and hides float noise', () => {
  assert.equal(formatSig(3 * 0.3048), '0.9144')
  assert.equal(formatSig(1609.344), '1,609.344')
  assert.equal(formatSig(1 / 1609.344), '0.0006213711922')
  assert.equal(formatSig(0.1 + 0.2), '0.3')
  assert.equal(formatSig(1e-15), '1e-15', 'tiny values are not rounded to 0')
  assert.equal(formatSig(1.0570008340246154e-13), '1.057000834e-13')
  assert.equal(formatSig(2.5e21), '2.5e+21')
  assert.equal(formatSig(0), '0')
  assert.equal(formatSig(-0), '0')
  assert.equal(formatSig(-1234567.891, 6), '-1,234,570')
  assert.equal(formatSig(Infinity), '∞')
  assert.equal(formatSig(NaN), '—')
})

test('money always shows two decimals', () => {
  assert.equal(money(1234.5), '1,234.50')
  assert.equal(money(1234), '1,234.00')
  assert.equal(money(0.005), '0.01')
  assert.equal(money(-12.345), '-12.35')
  assert.equal(money(0), '0.00')
  assert.equal(money(NaN), '—')
})

test('money and roundTo at the extremes (e-notation inputs)', () => {
  assert.equal(money(1e-9), '0.00', 'float residue such as interest at 0%')
  assert.equal(money(-2e-13), '0.00')
  assert.equal(money(6e25), '6e+25', 'huge values keep e-notation')
  assert.equal(money(5e17), '500,000,000,000,000,000.00')
  assert.equal(money(123456789012.345), '123,456,789,012.35')
  assert.equal(roundTo(1e-9, 2), 0)
  assert.equal(roundTo(4.6e-7, 6), 0)
  assert.equal(roundTo(5e-7, 6), 0.000001)
  assert.equal(roundTo(6e25, 2), 6e25)
  assert.equal(roundTo(2e15 + 2, 2), 2e15 + 2, 'from 1e15 the value is returned as it is')
})

test('pct and digit grouping', () => {
  assert.equal(pct(12.3456), '12.35%')
  assert.equal(pct(5, 0), '5%')
  assert.equal(groupDigits('1234567'), '1,234,567')
  assert.equal(groupDigits('-1234567.891'), '-1,234,567.891')
  assert.equal(groupDigits('999'), '999')
  assert.equal(groupIndian('1234567'), '12,34,567')
  assert.equal(groupIndian('123456789'), '12,34,56,789')
  assert.equal(groupIndian('1000'), '1,000')
  assert.equal(groupIndian('-100000.5'), '-1,00,000.5')
  assert.equal(groupIndian('100'), '100')
})

test('clock and duration words', () => {
  assert.equal(clock(14115), '3:55:15')
  assert.equal(clock(-75), '−0:01:15')
  assert.equal(clock(90061), '25:01:01')
  assert.equal(clock(5430, { showSeconds: false }), '1:31')
  assert.equal(durationWords(90061), '1 day 1 hour 1 minute 1 second')
  assert.equal(durationWords(7200), '2 hours')
  assert.equal(durationWords(0), '0 seconds')
  assert.equal(durationWords(90061, { days: false }), '25 hours 1 minute 1 second')
  assert.equal(durationShort(30600), '8 h 30 min')
})

test('parseDecimal reads typed numbers and rejects text', () => {
  assert.equal(parseDecimal('1,234.5'), 1234.5)
  assert.equal(parseDecimal(' -0.25 '), -0.25)
  assert.equal(parseDecimal('−3'), -3)
  assert.equal(parseDecimal('1e3'), 1000)
  assert.equal(parseDecimal('.5'), 0.5)
  assert.ok(Number.isNaN(parseDecimal('')))
  assert.ok(Number.isNaN(parseDecimal('12abc')))
  assert.ok(Number.isNaN(parseDecimal('Hello world 123')))
})
