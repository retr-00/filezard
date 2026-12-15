import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  rational, add, mul, div, sum, roundUnits, readNumber, readHours, currencyDigits, isCurrencyCode, isCurrencyFormat,
  currencyCodeError, formatMoney, formatQuantity, unitsToDecimal, percentOf, ZERO, decimalSeparator, CURRENCIES, isPartialNumber,
} from './money.js'

const r = text => readNumber(text).value
const units = (text, digits = 2) => roundUnits(r(text), digits)

test('a lone separator before three digits follows the document’s number format', () => {
  assert.equal(decimalSeparator('en-US'), '.')
  assert.equal(decimalSeparator('de-DE'), ',')
  assert.equal(decimalSeparator('fr-FR'), ',')
  assert.equal(decimalSeparator('de-CH'), '.')
  assert.equal(decimalSeparator('xx-not-a-locale-'), '.')
  const comma = { decimal: ',' }
  const dot = { decimal: '.' }
  assert.deepEqual(readNumber('1.500', comma).value, r('1500'), 'German 1.500 is fifteen hundred')
  assert.deepEqual(readNumber('1.500', dot).value, r('1.5'))
  assert.deepEqual(readNumber('1,250', comma).value, r('1.25'), 'German 1,250 is one and a quarter')
  assert.deepEqual(readNumber('1,250', dot).value, r('1250'))
  // Unambiguous forms read the same everywhere.
  for (const options of [comma, dot]) {
    assert.deepEqual(readNumber('12,5', options).value, r('12.5'))
    assert.deepEqual(readNumber('1.5', options).value, r('1.5'))
    assert.deepEqual(readNumber('0,250', options).value, r('0.25'))
    assert.deepEqual(readNumber('1.234,50', options).value, r('1234.5'))
    assert.deepEqual(readNumber('1,234.50', options).value, r('1234.5'))
    assert.deepEqual(readNumber('1.234.567', options).value, r('1234567'))
    assert.deepEqual(readNumber(1.234, options).value, r('1.234'), 'JavaScript numbers always use "."')
  }
  assert.deepEqual(readHours('1,500', comma).value, r('1.5'))
  assert.deepEqual(readHours('1:30', comma).value, r('1.5'))
})

test('rationals stay exact', () => {
  assert.deepEqual(rational(2, 4), { p: 1n, q: 2n })
  assert.deepEqual(rational(1, -2), { p: -1n, q: 2n })
  assert.throws(() => rational(1, 0), RangeError)
  assert.deepEqual(add(r('0.1'), r('0.2')), r('0.3'))
  assert.deepEqual(sum([]), ZERO)
  assert.deepEqual(div(rational(1), rational(3)), { p: 1n, q: 3n })
  assert.deepEqual(percentOf(r('200'), r('7.5')), r('15'))
})

test('rounding to the minor unit, half away from zero', () => {
  assert.equal(units('1.005'), 101n, '1.005 is 1.01, not 1.00')
  assert.equal(units('2.675'), 268n)
  assert.equal(units('-1.005'), -101n)
  assert.equal(roundUnits(rational(-5, 2), 0), -3n)
  assert.equal(roundUnits(rational(5, 2), 0), 3n)
  assert.equal(roundUnits(mul(r('3'), r('19.99')), 2), 5997n)
  assert.equal(roundUnits(mul(r('1.5'), r('33.33')), 2), 5000n, '49.995 rounds up')
  assert.equal(roundUnits(r('1234.5'), 0), 1235n, 'JPY has no minor unit')
  assert.equal(roundUnits(r('1.0005'), 3), 1001n, 'KWD has three')
})

test('readNumber understands common ways of writing numbers', () => {
  const cases = {
    '1234.5': '1234.5', '1,234.50': '1234.5', '1.234,50': '1234.5', '12,5': '12.5', '1,234': '1234',
    '0,250': '0.25', '1.234': '1.234', '1,234,567': '1234567', '1.234.567': '1234567', '12,34,567': '1234567',
    '-$12.50': '-12.5', '$-12.50': '-12.5', '12 €': '12', '− 5': '-5', '1\u202F234,5': '1234.5',
    "1'234.50": '1234.5', '.5': '0.5', '12.': '12', '+7': '7', '007': '7',
  }
  for (const [input, expected] of Object.entries(cases)) {
    assert.deepEqual(r(input), r(expected), input)
    assert.equal(readNumber(input).invalid, false, input)
  }
  assert.deepEqual(readNumber(''), { value: null, invalid: false })
  assert.deepEqual(readNumber('   '), { value: null, invalid: false })
  assert.deepEqual(readNumber(undefined), { value: null, invalid: false })
  for (const bad of ['abc', '1e5', '+-3', '1,2,3', '1.2.3', '1,5.3', '12abc', '--1', '1 2 3 4,5,6', '9'.repeat(19)]) {
    assert.equal(readNumber(bad).invalid, true, bad)
    assert.equal(readNumber(bad).value, null, bad)
  }
})

test('readNumber accepts JavaScript numbers, without exponent surprises', () => {
  assert.deepEqual(readNumber(1234.5).value, r('1234.5'))
  assert.deepEqual(readNumber(-3).value, r('-3'))
  assert.deepEqual(readNumber(1.5e-7).value, r('0.00000015'))
  assert.equal(readNumber(Infinity).invalid, true)
  assert.equal(readNumber(1e21).invalid, true, 'too many digits')
})

test('readHours takes decimals or hours:minutes', () => {
  assert.deepEqual(readHours('1:30').value, rational(3, 2))
  assert.deepEqual(readHours('1:20').value, rational(4, 3))
  assert.deepEqual(readHours('0:45').value, rational(3, 4))
  assert.deepEqual(readHours('1.5').value, rational(3, 2))
  assert.deepEqual(readHours('1,5').value, rational(3, 2))
  assert.equal(readHours('1:75').invalid, true)
  assert.equal(readHours('').value, null)
  // 1:20 at 90 an hour is exactly 120.00.
  assert.equal(roundUnits(mul(readHours('1:20').value, r('90')), 2), 12000n)
})

test('isPartialNumber spots the start of a number, which readNumber still calls invalid', () => {
  // Passed through while typing "-5", "+5", "$12", "-$12", ".5", ",5", "-.5", "€-5" and "−5".
  for (const text of ['-', '+', '$', '-$', '.', ',', '-.', '€-', '−5', '−', ' - ']) {
    if (text === '−5') continue // a whole number, checked below
    assert.equal(isPartialNumber(text), true, JSON.stringify(text))
    assert.equal(readNumber(text).invalid, true, JSON.stringify(text))
    // One more digit makes it a number: it really was the start of one.
    assert.equal(readNumber(`${text.trim()}5`).invalid, false, JSON.stringify(text))
  }
  // Hours: "1:" before "1:30" (only for hours boxes).
  assert.equal(isPartialNumber('1:', { hours: true }), true)
  assert.equal(isPartialNumber('12345:', { hours: true }), true)
  assert.equal(readHours('1:').invalid, true)
  assert.equal(isPartialNumber('1:'), false)
  // Real mistakes, complete numbers and empty boxes are not partial.
  for (const text of ['abc', '1-', '--', '5', '-5', '−5', '1.5', '$12', '1:30', '1:', '..', '-$-', '1:2:', '', null, undefined]) {
    assert.equal(isPartialNumber(text), false, JSON.stringify(text))
  }
  assert.equal(isPartialNumber('1:30', { hours: true }), false)
  assert.equal(isPartialNumber('abc:', { hours: true }), false)
})

test('currency digits and codes', () => {
  assert.equal(currencyDigits('USD'), 2)
  assert.equal(currencyDigits('JPY'), 0)
  assert.equal(currencyDigits('KWD'), 3)
  assert.equal(isCurrencyCode('EUR'), true)
  assert.equal(isCurrencyCode('eur'), false)
  assert.equal(isCurrencyCode('US'), false)
  assert.equal(isCurrencyCode('US$'), false)
  assert.equal(isCurrencyCode(42), false)
})

test('currency codes are checked against the currencies the browser knows', () => {
  for (const code of CURRENCIES) assert.equal(isCurrencyCode(code), true, code)
  if (typeof Intl.supportedValuesOf === 'function') {
    // Intl.NumberFormat accepts any three letters; the list of real currencies does not have these.
    assert.equal(isCurrencyCode('QQQ'), false)
    assert.equal(currencyCodeError('QQQ'), 'Not a currency code this browser knows')
    assert.equal(formatMoney(100, { currency: 'QQQ', locale: 'en-US' }), '$1.00', 'unknown codes fall back to USD')
  }
  assert.equal(currencyCodeError('CHF'), '')
  assert.equal(currencyCodeError('CH'), 'Use a three-letter code such as USD')
  assert.equal(currencyCodeError(''), 'Use a three-letter code such as USD')
  assert.equal(currencyCodeError('chf'), 'Use a three-letter code such as USD')
  // A browser that cannot list its currencies: any well-formed code is accepted.
  assert.equal(isCurrencyCode('QQQ', { known: null }), true)
  assert.equal(isCurrencyCode('QQ', { known: null }), false)
  assert.equal(isCurrencyCode('qqq', { known: null }), false)
  assert.equal(currencyCodeError('QQQ', { known: null }), '')
  // A given list is used as it is.
  assert.equal(isCurrencyCode('ABC', { known: new Set(['ABC']) }), true)
  assert.equal(isCurrencyCode('USD', { known: new Set(['ABC']) }), false)
  assert.deepEqual(['USD', 'US', 'usd', 'U$D', 'USDT', null].map(isCurrencyFormat), [true, false, false, false, false, false])
  // Used as a filter callback, the index is not taken for the list.
  assert.deepEqual(['EUR', 'GBP'].filter(isCurrencyCode), ['EUR', 'GBP'])
})

test('formatMoney', () => {
  assert.equal(unitsToDecimal(4999, 2), '49.99')
  assert.equal(unitsToDecimal(-5, 2), '-0.05')
  assert.equal(unitsToDecimal(7, 3), '0.007')
  assert.equal(unitsToDecimal(12, 0), '12')
  assert.equal(formatMoney(123450, { currency: 'USD', locale: 'en-US' }), '$1,234.50')
  assert.equal(formatMoney(-5, { currency: 'USD', locale: 'en-US' }), '-$0.05')
  assert.equal(formatMoney(1234, { currency: 'JPY', locale: 'en-US' }), '¥1,234')
  assert.match(formatMoney(1234567, { currency: 'KWD', locale: 'en-US' }), /1,234\.567/)
  assert.match(formatMoney(123450, { currency: 'USD', locale: 'en-US', display: 'code' }), /^USD\s1,234\.50$/)
  assert.equal(formatMoney(100, { currency: 'nope', locale: 'en-US' }), '$1.00', 'unknown codes fall back to USD')
  assert.equal(formatMoney(100, { currency: 'USD', locale: 'xx-invalid-' }), '$1.00', 'bad locales fall back to en-US')
  assert.equal(formatMoney(123456789012345678n, { currency: 'USD', locale: 'en-US' }), '$1,234,567,890,123,456.78', 'exact past 2^53')
  // Other locales: check the digits, not the exact spacing Intl chooses.
  assert.match(formatMoney(123450, { currency: 'EUR', locale: 'de-DE' }), /1\.234,50/)
  assert.match(formatMoney(12345678, { currency: 'INR', locale: 'en-IN' }), /1,23,456\.78/)
})

test('formatQuantity', () => {
  assert.equal(formatQuantity(rational(3, 2)), '1.5')
  assert.equal(formatQuantity(rational(4, 3), 'en-US', 2), '1.33')
  assert.equal(formatQuantity(r('1234.5')), '1,234.5')
  assert.equal(formatQuantity(null), '')
})
