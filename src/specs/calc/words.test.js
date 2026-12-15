import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toRoman, fromRoman, romanPieces, romanNumeralConverter, integerWords, ordinalWords, applyCase, parseNumberText, numberToWords,
  toMinorUnits, amountWords, amountInWords,
} from './words.js'
import { specValues } from '../util.js'

const run = (spec, overrides = {}) => spec.compute(specValues(spec, overrides))
const words = (n, options) => integerWords(BigInt(n), options)

test('Roman numerals round-trip from 1 to 3999', () => {
  for (let n = 1; n <= 3999; n++) {
    const numeral = toRoman(n)
    assert.deepEqual(fromRoman(numeral), { value: n, standard: true }, numeral)
  }
  assert.equal(toRoman(1994), 'MCMXCIV')
  assert.equal(toRoman(2026), 'MMXXVI')
  assert.equal(toRoman(3999), 'MMMCMXCIX')
  assert.equal(toRoman(4), 'IV')
  assert.throws(() => toRoman(0))
  assert.throws(() => toRoman(4000))
  assert.deepEqual(romanPieces(1994), [['M', 1000], ['CM', 900], ['XC', 90], ['IV', 4]])
  assert.deepEqual(fromRoman('IIII'), { value: 4, standard: false })
  assert.deepEqual(fromRoman('ic'), { value: 99, standard: false })
  assert.equal(fromRoman('ABC'), null)
})

test('Roman numeral converter', () => {
  const out = run(romanNumeralConverter)
  assert.equal(out.results[0].value, 'MMXXVI')
  assert.equal(out.results[1].value, 'MM + XX + VI = 2,000 + 20 + 6')
  assert.equal(run(romanNumeralConverter, { value: 'mcmxciv' }).results[0].value, '1,994')
  assert.equal(run(romanNumeralConverter, { value: '14', lowercase: true }).results[0].value, 'xiv')
  const odd = run(romanNumeralConverter, { value: 'IC' })
  assert.equal(odd.results[0].value, '99')
  assert.equal(odd.results[1].value, 'XCIX')
  assert.match(odd.note, /normally written XCIX/)
  assert.match(run(romanNumeralConverter, { value: '0' }).error, /no zero/)
  assert.match(run(romanNumeralConverter, { value: '4000' }).error, /3,999/)
  assert.match(run(romanNumeralConverter, { value: 'Hello world 123' }).error, /Roman numeral/)
})

test('Roman numeral converter: the standard form of an unusual numeral has a copy button', () => {
  // CalcTool shows a copy button on primary results and on rows with copy: true.
  const copyable = out => out.results.filter(r => r.primary || r.copy).map(r => [r.label, r.value])
  assert.deepEqual(copyable(run(romanNumeralConverter, { value: 'IIII' })), [['IIII read as', '4'], ['Standard form', 'IV']])
  assert.deepEqual(copyable(run(romanNumeralConverter, { value: '2026' })), [['2,026 in Roman numerals', 'MMXXVI']], 'no button on the explanation')
})

test('numbers in words: international system', () => {
  assert.equal(words(0), 'zero')
  assert.equal(words(13), 'thirteen')
  assert.equal(words(21), 'twenty-one')
  assert.equal(words(105), 'one hundred five')
  assert.equal(words(105, { and: true }), 'one hundred and five')
  assert.equal(words(1005, { and: true }), 'one thousand and five')
  assert.equal(words(1100, { and: true }), 'one thousand one hundred')
  assert.equal(words(1000050, { and: true }), 'one million and fifty')
  assert.equal(words(1234567), 'one million two hundred thirty-four thousand five hundred sixty-seven')
  assert.equal(words(1000000000), 'one billion')
  assert.equal(integerWords(10n ** 21n), 'one sextillion')
  assert.equal(integerWords(10n ** 63n), 'one vigintillion')
  assert.throws(() => integerWords(10n ** 66n))
})

test('numbers in words: Indian system', () => {
  assert.equal(words(1234567, { system: 'indian' }), 'twelve lakh thirty-four thousand five hundred sixty-seven')
  assert.equal(words(100000, { system: 'indian' }), 'one lakh')
  assert.equal(words(123456789, { system: 'indian' }), 'twelve crore thirty-four lakh fifty-six thousand seven hundred eighty-nine')
  assert.equal(words(1000000000, { system: 'indian' }), 'one hundred crore')
  assert.equal(integerWords(10n ** 12n, { system: 'indian' }), 'one lakh crore')
  assert.equal(words(100005, { system: 'indian', and: true }), 'one lakh and five')
})

test('ordinals and letter case', () => {
  assert.equal(ordinalWords('twenty-one'), 'twenty-first')
  assert.equal(ordinalWords('twelve'), 'twelfth')
  assert.equal(ordinalWords('twenty'), 'twentieth')
  assert.equal(ordinalWords('one hundred'), 'one hundredth')
  assert.equal(ordinalWords('one hundred three'), 'one hundred third')
  assert.equal(ordinalWords('one million'), 'one millionth')
  assert.equal(applyCase('one hundred and thirty-four', 'title'), 'One Hundred and Thirty-Four')
  assert.equal(applyCase('one hundred', 'sentence'), 'One hundred')
  assert.equal(applyCase('one hundred', 'upper'), 'ONE HUNDRED')
})

test('number to words tool', () => {
  const out = run(numberToWords)
  assert.equal(out.results[0].label, '1,234,567.89')
  assert.equal(out.results[0].value, 'one million two hundred thirty-four thousand five hundred sixty-seven point eight nine')
  assert.equal(run(numberToWords, { number: '1234567', system: 'indian' }).results[0].label, '12,34,567')
  assert.equal(run(numberToWords, { number: '-42' }).results[0].value, 'minus forty-two')
  assert.equal(run(numberToWords, { number: '3.14', letterCase: 'sentence' }).results[0].value, 'Three point one four')
  assert.equal(run(numberToWords, { number: '21', form: 'ordinal' }).results[0].value, 'twenty-first')
  assert.match(run(numberToWords, { number: '2.5', form: 'ordinal' }).error, /whole numbers/)
  assert.equal(parseNumberText('1,000').whole, 1000n)
  assert.match(run(numberToWords, { number: 'Hello world 123' }).error, /Enter a number/)
  assert.match(run(numberToWords, { number: '1'.repeat(67) }).error, /66 digits/)
})

test('amounts in words', () => {
  const say = (amount, currency = 'USD', options) => amountWords(toMinorUnits(amount, currency === 'JPY' ? 0 : 2).units, currency, options)
  assert.equal(say('1234.56'), 'one thousand two hundred thirty-four dollars and fifty-six cents')
  assert.equal(say('1234.56', 'USD', { style: 'cheque' }), 'one thousand two hundred thirty-four and 56/100 dollars')
  assert.equal(say('1'), 'one dollar')
  assert.equal(say('0.01'), 'one cent')
  assert.equal(say('1.5'), 'one dollar and fifty cents')
  assert.equal(say('0'), 'zero dollars')
  assert.equal(say('2.01', 'GBP'), 'two pounds and one penny')
  assert.equal(say('1000000', 'EUR'), 'one million euros')
  assert.equal(say('120000.50', 'INR'), 'rupees one lakh twenty thousand and fifty paise')
  assert.equal(say('120000.50', 'INR', { system: 'international' }), 'rupees one hundred twenty thousand and fifty paise')
  assert.equal(say('1', 'INR', { only: true }), 'rupee one only')
  assert.equal(say('1500', 'JPY'), 'one thousand five hundred yen')
  assert.deepEqual(toMinorUnits('1500.5', 0), { units: 1501n, rounded: true })
  assert.deepEqual(toMinorUnits('1.005', 2), { units: 101n, rounded: true })
  assert.deepEqual(toMinorUnits('$12.30', 2), { units: 1230n, rounded: false })
})

test('amount in words tool', () => {
  const out = run(amountInWords)
  assert.equal(out.results[0].label, '1,234.56 USD')
  assert.equal(out.results[0].value, 'One thousand two hundred thirty-four dollars and fifty-six cents')
  const rupees = run(amountInWords, { amount: '120000.50', currency: 'INR', letterCase: 'title', only: true })
  assert.equal(rupees.results[0].label, '1,20,000.50 INR')
  assert.equal(rupees.results[0].value, 'Rupees One Lakh Twenty Thousand and Fifty Paise Only')
  const yen = run(amountInWords, { amount: '1500.5', currency: 'JPY' })
  assert.equal(yen.results[0].value, 'One thousand five hundred one yen')
  assert.match(yen.note, /Rounded to 1,501/)
  assert.equal(run(amountInWords, { amount: '-5' }).error, 'The amount cannot be negative.')
  assert.equal(run(amountInWords, { amount: 'Hello world 123' }).error, 'Enter an amount such as 1234.56.')
})
