// Numbers written out: Roman numerals, numbers in English words (international
// or Indian lakh/crore system), and money amounts in words for cheques.
import { groupDigits, groupIndian, formatNumber } from './format.js'
import { parseExactDecimal } from './integers.js'

// ── Roman numerals ───────────────────────────────────────────────────────────

const ROMAN = [['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90], ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]]
const ROMAN_VALUES = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
const STANDARD_ROMAN = /^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/

/** 1–3999 in standard Roman numerals. */
export function toRoman(n) {
  if (!Number.isInteger(n) || n < 1 || n > 3999) throw new RangeError('Roman numerals go from 1 to 3999')
  let rest = n
  let out = ''
  for (const [symbol, value] of ROMAN) {
    while (rest >= value) { out += symbol; rest -= value }
  }
  return out
}

/** Reads a numeral; non-standard forms (IIII, IC) are read with the usual subtraction rule and flagged. */
export function fromRoman(text) {
  const s = String(text ?? '').trim().toUpperCase()
  if (!/^[IVXLCDM]+$/.test(s)) return null
  let total = 0
  for (let i = 0; i < s.length; i++) {
    const value = ROMAN_VALUES[s[i]]
    const next = ROMAN_VALUES[s[i + 1]] || 0
    total += value < next ? -value : value
  }
  return { value: total, standard: STANDARD_ROMAN.test(s) }
}

/** The numeral split by place value: 1994 → [['M', 1000], ['CM', 900], ['XC', 90], ['IV', 4]]. */
export function romanPieces(n) {
  const pieces = []
  for (const place of [1000, 100, 10, 1]) {
    const part = Math.floor(n / place) % 10 * place
    if (part) pieces.push([toRoman(part), part])
  }
  return pieces
}

export const romanNumeralConverter = {
  inputs: [
    { key: 'value', label: 'Number or Roman numeral', type: 'text', default: '2026', wide: true, placeholder: '1994 or MCMXCIV' },
    { key: 'lowercase', label: 'Write numerals in lowercase (i, ii, iii)', type: 'toggle', default: false, wide: true },
  ],
  required: ['value'],
  compute(v) {
    const text = String(v.value ?? '').trim()
    const lower = s => (v.lowercase ? s.toLowerCase() : s)
    if (/^[+-]?[\d,\s]+$/.test(text)) {
      const digits = text.replace(/[,\s]/g, '')
      const n = Number(digits)
      if (n < 1 || /^-/.test(digits)) return { error: 'Roman numerals have no zero or negative numbers. Enter 1 to 3,999.' }
      if (n > 3999 || digits.replace(/^\+/, '').length > 4) return { error: 'Standard Roman numerals go up to 3,999 (MMMCMXCIX).' }
      const pieces = romanPieces(n)
      return {
        results: [
          { label: `${formatNumber(n)} in Roman numerals`, value: lower(toRoman(n)), primary: true },
          { label: 'Built from', value: `${pieces.map(p => lower(p[0])).join(' + ')} = ${pieces.map(p => formatNumber(p[1])).join(' + ')}` },
        ],
        table: { columns: ['Symbol', 'Value'], rows: [['I', '1'], ['V', '5'], ['X', '10'], ['L', '50'], ['C', '100'], ['D', '500'], ['M', '1,000']] },
      }
    }
    const read = fromRoman(text)
    if (!read) return { error: 'Enter a number such as 1994, or a Roman numeral using I, V, X, L, C, D and M.' }
    if (read.standard) {
      return {
        results: [
          { label: `${text.toUpperCase()} as a number`, value: formatNumber(read.value), primary: true },
          { label: 'Built from', value: `${romanPieces(read.value).map(p => p[0]).join(' + ')} = ${romanPieces(read.value).map(p => formatNumber(p[1])).join(' + ')}` },
        ],
      }
    }
    if (read.value < 1 || read.value > 3999) return { error: `${text.toUpperCase()} is not a standard Roman numeral.` }
    return {
      results: [
        { label: `${text.toUpperCase()} read as`, value: formatNumber(read.value), primary: true, hint: 'Not the standard form' },
        { label: 'Standard form', value: lower(toRoman(read.value)), copy: true },
      ],
      note: `${text.toUpperCase()} breaks the usual rules (no symbol more than three times in a row; only I, X and C go before a larger symbol, and only before the next two). It reads as ${formatNumber(read.value)}, which is normally written ${toRoman(read.value)}.`,
    }
  },
  notes: 'Standard Roman numerals cover 1 to 3,999. A smaller symbol before a larger one is subtracted (IV = 4, CM = 900). There is no zero.',
}

// ── Numbers in words ─────────────────────────────────────────────────────────

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion', 'decillion', 'undecillion', 'duodecillion', 'tredecillion', 'quattuordecillion', 'quindecillion', 'sexdecillion', 'septendecillion', 'octodecillion', 'novemdecillion', 'vigintillion']
export const MAX_WORD_DIGITS = SCALES.length * 3 // up to 10^66 − 1

function underHundred(n) {
  if (n < 20) return ONES[n]
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '')
}

function underThousand(n, and) {
  const hundreds = Math.floor(n / 100)
  const rest = n % 100
  const parts = []
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`)
  if (rest) parts.push(`${hundreds && and ? 'and ' : ''}${underHundred(rest)}`)
  return parts.join(' ')
}

function indianWords(n, and) {
  const parts = []
  const crore = n / 10000000n
  let rest = Number(n % 10000000n)
  if (crore) parts.push(`${indianWords(crore, and)} crore`)
  const lakh = Math.floor(rest / 100000)
  rest %= 100000
  const thousand = Math.floor(rest / 1000)
  rest %= 1000
  if (lakh) parts.push(`${underHundred(lakh)} lakh`)
  if (thousand) parts.push(`${underHundred(thousand)} thousand`)
  if (rest) parts.push(`${and && parts.length && rest < 100 ? 'and ' : ''}${underThousand(rest, and)}`)
  return parts.join(' ')
}

/**
 * A whole number (BigInt, 0 or more) in English words.
 *   system 'international': thousand, million, billion … (short scale)
 *   system 'indian':        thousand, lakh (10⁵), crore (10⁷)
 *   and: British style, "one hundred and five"
 */
export function integerWords(n, { system = 'international', and = false } = {}) {
  if (n === 0n) return 'zero'
  if (system === 'indian') return indianWords(n, and)
  const groups = []
  for (let rest = n; rest > 0n; rest /= 1000n) groups.push(Number(rest % 1000n))
  if (groups.length > SCALES.length) throw new RangeError('too large')
  const words = []
  for (let i = groups.length - 1; i >= 0; i--) {
    if (!groups[i]) continue
    const last = i === 0
    const prefix = and && last && groups.length > 1 && groups[0] < 100 ? 'and ' : ''
    words.push(`${prefix}${underThousand(groups[i], and)}${SCALES[i] ? ` ${SCALES[i]}` : ''}`)
  }
  return words.join(' ')
}

const ORDINAL_WORDS = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }

/** "twenty-one" → "twenty-first", "one hundred" → "one hundredth". */
export function ordinalWords(words) {
  return words.replace(/([a-z]+)$/, word => ORDINAL_WORDS[word] || (word.endsWith('y') ? `${word.slice(0, -1)}ieth` : `${word}th`))
}

export function applyCase(text, letterCase) {
  switch (letterCase) {
    case 'upper': return text.toUpperCase()
    case 'title': return text.replace(/[a-z]+/g, (w, offset) => (w === 'and' && offset > 0 ? w : w[0].toUpperCase() + w.slice(1)))
    case 'sentence': return text.charAt(0).toUpperCase() + text.slice(1)
    default: return text
  }
}

/** Reads "1,234,567.89", "-42", "0.5": { negative, whole: BigInt, fraction: 'digits' } or { error }. */
export function parseNumberText(text) {
  const t = String(text ?? '').trim().replace(/^−/, '-').replace(/[\s_]/g, '')
  const match = /^([+-]?)(\d[\d,]*)?(?:\.(\d+))?$/.exec(t)
  if (!t || !match || (!match[2] && !match[3])) return { error: 'Enter a number such as 1234 or 1,234.56.' }
  const whole = (match[2] || '0').replace(/,/g, '')
  if (whole.replace(/^0+/, '').length > MAX_WORD_DIGITS) return { error: `Numbers in words go up to ${MAX_WORD_DIGITS} digits (vigintillions).` }
  if ((match[3] || '').length > 30) return { error: 'Use at most 30 digits after the decimal point.' }
  return { negative: match[1] === '-', whole: BigInt(whole), fraction: match[3] || '' }
}

const CASE_CHOICES = [
  { value: 'lower', label: 'lowercase' },
  { value: 'sentence', label: 'Sentence case' },
  { value: 'title', label: 'Title Case' },
  { value: 'upper', label: 'UPPERCASE' },
]

export const numberToWords = {
  inputs: [
    { key: 'number', label: 'Number', type: 'text', default: '1234567.89', wide: true, placeholder: '1234567 or 3.14' },
    { key: 'system', label: 'Number system', type: 'select', default: 'international', choices: [{ value: 'international', label: 'International (million, billion)' }, { value: 'indian', label: 'Indian (lakh, crore)' }] },
    { key: 'and', label: 'Style', type: 'select', default: 'us', choices: [{ value: 'us', label: 'US (one hundred five)' }, { value: 'uk', label: 'UK (one hundred and five)' }] },
    { key: 'form', label: 'Form', type: 'select', default: 'cardinal', choices: [{ value: 'cardinal', label: 'Cardinal (twenty-one)' }, { value: 'ordinal', label: 'Ordinal (twenty-first)' }] },
    { key: 'letterCase', label: 'Letter case', type: 'select', default: 'lower', choices: CASE_CHOICES },
  ],
  required: ['number'],
  compute(v) {
    const parsed = parseNumberText(v.number)
    if (parsed.error) return { error: parsed.error }
    const system = v.system === 'indian' ? 'indian' : 'international'
    const and = v.and === 'uk'
    let words = integerWords(parsed.whole, { system, and })
    if (v.form === 'ordinal') {
      if (parsed.fraction && /[1-9]/.test(parsed.fraction)) return { error: 'Ordinals (first, second, …) are for whole numbers.' }
      words = ordinalWords(words)
    } else if (parsed.fraction) {
      words += ` point ${[...parsed.fraction].map(d => ONES[d]).join(' ')}`
    }
    if (parsed.negative && (parsed.whole !== 0n || /[1-9]/.test(parsed.fraction))) words = `minus ${words}`
    const grouped = (system === 'indian' ? groupIndian : groupDigits)(parsed.whole.toString())
    const digits = `${parsed.negative ? '-' : ''}${grouped}${parsed.fraction && v.form !== 'ordinal' ? `.${parsed.fraction}` : ''}`
    return {
      results: [
        { label: digits, value: applyCase(words, v.letterCase), primary: true },
        { label: 'Words', value: formatNumber(words.split(/[\s-]+/).length) },
      ],
    }
  },
  notes: 'Uses the short scale (a billion is a thousand million), as in modern English. In the Indian system a lakh is 1,00,000 and a crore is 1,00,00,000. Decimals are read digit by digit after "point".',
}

// ── Amounts in words ─────────────────────────────────────────────────────────

const c = (label, major, minor, extra = {}) => ({ label, major, minor, decimals: minor ? 2 : 0, ...extra })
export const CURRENCIES = {
  USD: c('US dollar', ['dollar', 'dollars'], ['cent', 'cents']),
  EUR: c('Euro', ['euro', 'euros'], ['cent', 'cents']),
  GBP: c('British pound', ['pound', 'pounds'], ['penny', 'pence']),
  INR: c('Indian rupee', ['rupee', 'rupees'], ['paisa', 'paise'], { indian: true, prefix: true }),
  CAD: c('Canadian dollar', ['dollar', 'dollars'], ['cent', 'cents']),
  AUD: c('Australian dollar', ['dollar', 'dollars'], ['cent', 'cents']),
  NZD: c('New Zealand dollar', ['dollar', 'dollars'], ['cent', 'cents']),
  SGD: c('Singapore dollar', ['dollar', 'dollars'], ['cent', 'cents']),
  JPY: c('Japanese yen', ['yen', 'yen'], null),
  CNY: c('Chinese yuan', ['yuan', 'yuan'], ['fen', 'fen']),
  CHF: c('Swiss franc', ['franc', 'francs'], ['centime', 'centimes']),
  ZAR: c('South African rand', ['rand', 'rand'], ['cent', 'cents']),
  AED: c('UAE dirham', ['dirham', 'dirhams'], ['fils', 'fils']),
  PKR: c('Pakistani rupee', ['rupee', 'rupees'], ['paisa', 'paise'], { indian: true, prefix: true }),
  BDT: c('Bangladeshi taka', ['taka', 'taka'], ['poisha', 'poisha'], { indian: true }),
  NGN: c('Nigerian naira', ['naira', 'naira'], ['kobo', 'kobo']),
  KES: c('Kenyan shilling', ['shilling', 'shillings'], ['cent', 'cents']),
  MXN: c('Mexican peso', ['peso', 'pesos'], ['centavo', 'centavos']),
  PHP: c('Philippine peso', ['peso', 'pesos'], ['centavo', 'centavos']),
  BRL: c('Brazilian real', ['real', 'reais'], ['centavo', 'centavos']),
}

/** Amount in minor units (cents), rounded half away from zero. Returns { units: BigInt, rounded } or { error }. */
export function toMinorUnits(text, decimals) {
  const value = parseExactDecimal(String(text ?? '').replace(/^[$€£¥₹]/, ''))
  if (!value) return { error: 'Enter an amount such as 1234.56.' }
  if (value.int < 0n) return { error: 'The amount cannot be negative.' }
  const shift = decimals - value.scale
  if (shift >= 0) return { units: value.int * 10n ** BigInt(shift), rounded: false }
  const divisor = 10n ** BigInt(-shift)
  const units = (value.int * 2n + divisor) / (2n * divisor) // half rounds up
  return { units, rounded: units * divisor !== value.int }
}

export function amountWords(units, currency, { style = 'words', system, only = false } = {}) {
  const cur = CURRENCIES[currency] || CURRENCIES.USD
  const scale = 10n ** BigInt(cur.decimals)
  const major = units / scale
  const minor = units % scale
  const sys = system && system !== 'auto' ? system : cur.indian ? 'indian' : 'international'
  const say = n => integerWords(n, { system: sys })
  const name = (n, [one, many]) => (n === 1n ? one : many)
  let text
  if (style === 'cheque' && cur.minor) {
    text = `${say(major)} and ${String(minor).padStart(cur.decimals, '0')}/${scale} ${cur.major[1]}`
  } else if (cur.prefix) {
    const rupees = `${name(major, cur.major)} ${say(major)}`
    text = minor ? (major ? `${rupees} and ${say(minor)} ${name(minor, cur.minor)}` : `${say(minor)} ${name(minor, cur.minor)}`) : rupees
  } else {
    const main = `${say(major)} ${name(major, cur.major)}`
    text = minor ? (major ? `${main} and ${say(minor)} ${name(minor, cur.minor)}` : `${say(minor)} ${name(minor, cur.minor)}`) : main
  }
  return only ? `${text} only` : text
}

export const amountInWords = {
  inputs: [
    { key: 'amount', label: 'Amount', type: 'text', default: '1234.56', placeholder: '1234.56' },
    { key: 'currency', label: 'Currency', type: 'select', default: 'USD', choices: Object.entries(CURRENCIES).map(([value, cur]) => ({ value, label: `${cur.label} (${value})` })) },
    { key: 'style', label: 'Style', type: 'select', default: 'words', choices: [{ value: 'words', label: 'All in words (and fifty-six cents)' }, { value: 'cheque', label: 'Cheque style (and 56/100)' }] },
    { key: 'system', label: 'Number system', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Usual for the currency' }, { value: 'international', label: 'International (million)' }, { value: 'indian', label: 'Indian (lakh, crore)' }] },
    { key: 'letterCase', label: 'Letter case', type: 'select', default: 'sentence', choices: CASE_CHOICES },
    { key: 'only', label: 'End with "only"', type: 'toggle', default: false, help: 'Usual on cheques in India and some other countries' },
  ],
  required: ['amount'],
  compute(v) {
    const cur = CURRENCIES[v.currency] || CURRENCIES.USD
    const money = toMinorUnits(v.amount, cur.decimals)
    if (money.error) return { error: money.error }
    const digits = money.units.toString().length
    if (digits > 30) return { error: 'Amounts are limited to 28 digits before the decimal point.' }
    const words = amountWords(money.units, v.currency, { style: v.style, system: v.system, only: v.only })
    const scale = 10n ** BigInt(cur.decimals)
    const sys = v.system && v.system !== 'auto' ? v.system : cur.indian ? 'indian' : 'international'
    const major = (sys === 'indian' ? groupIndian : groupDigits)((money.units / scale).toString())
    const figure = cur.decimals ? `${major}.${String(money.units % scale).padStart(cur.decimals, '0')}` : major
    return {
      results: [
        { label: `${figure} ${v.currency in CURRENCIES ? v.currency : 'USD'}`, value: applyCase(words, v.letterCase), primary: true },
      ],
      note: money.rounded ? `Rounded to ${figure}, the smallest unit of the currency.` : undefined,
    }
  },
  notes: 'Check the words against the figures before you sign a cheque. Cheque style writes the cents as a fraction of 100, as is usual in the US and Canada; rupee amounts start with "Rupees", as is usual in India.',
}
