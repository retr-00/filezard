// Exact money arithmetic for the business document builders (DOM-free).
//
// Numbers typed into a form are read as exact fractions (BigInt numerator and
// denominator), so 1.005, 3 × 19.99 or 1:20 hours never pick up floating-point
// error. Each figure is rounded once, half away from zero, to the currency's minor
// unit: cents for USD, none for JPY, three places for KWD.

/** @typedef {{ p: bigint, q: bigint }} Rational  p / q with q > 0, in lowest terms */

export const ZERO = Object.freeze({ p: 0n, q: 1n })
export const HUNDRED = Object.freeze({ p: 100n, q: 1n })

const abs = n => (n < 0n ? -n : n)

function gcd(a, b) {
  a = abs(a)
  b = abs(b)
  while (b) [a, b] = [b, a % b]
  return a
}

/** A rational number p / q in lowest terms. Throws on q = 0. */
export function rational(p, q = 1n) {
  p = BigInt(p)
  q = BigInt(q)
  if (q === 0n) throw new RangeError('Division by zero')
  if (q < 0n) { p = -p; q = -q }
  const g = gcd(p, q)
  return g > 1n ? { p: p / g, q: q / g } : { p, q }
}

export const add = (a, b) => rational(a.p * b.q + b.p * a.q, a.q * b.q)
export const sub = (a, b) => rational(a.p * b.q - b.p * a.q, a.q * b.q)
export const mul = (a, b) => rational(a.p * b.p, a.q * b.q)
export const div = (a, b) => rational(a.p * b.q, a.q * b.p)
export const neg = a => ({ p: -a.p, q: a.q })
export const sign = a => (a.p > 0n ? 1 : a.p < 0n ? -1 : 0)
export const isZero = a => a.p === 0n
export const compare = (a, b) => sign(sub(a, b))
export const sum = list => list.reduce(add, ZERO)
/** A percentage as a fraction: 20 → 1/5. */
export const percentOf = (value, percent) => div(mul(value, percent), HUNDRED)
/** Whole minor units as a rational. */
export const fromUnits = units => rational(BigInt(units))
/** For display only (may lose precision on huge values). */
export const toNumber = a => Number(a.p) / Number(a.q)

/**
 * Rounds to whole units at `digits` decimal places, half away from zero:
 * roundUnits(1.005, 2) = 101n (1.01), roundUnits(-2.5, 0) = -3n.
 * @returns {bigint}
 */
export function roundUnits(a, digits = 0) {
  const num = a.p * 10n ** BigInt(digits)
  const n = abs(num)
  let q = n / a.q
  if ((n % a.q) * 2n >= a.q) q += 1n
  return num < 0n ? -q : q
}

// ── Reading numbers typed by people ─────────────────────────────────────────────

const MAX_DIGITS = 18

function fromDecimalParts(negative, whole, fraction) {
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '')
  if (digits.length > MAX_DIGITS) return null
  const value = rational(BigInt(digits || '0'), 10n ** BigInt(fraction.length))
  return negative ? neg(value) : value
}

/** "1.234.567" or "12,34,567": groups after the first have 2 or 3 digits, the last has 3. */
const validGroups = groups => groups.length > 1 && /^\d{1,3}$/.test(groups[0]) && groups.slice(1, -1).every(g => /^\d{2,3}$/.test(g)) && /^\d{3}$/.test(groups[groups.length - 1])

/**
 * Splits the digits of a number into whole and fraction parts, working out which of
 * "." and "," is the decimal separator:
 *   both present      the last one is decimal: "1,234.50" and "1.234,50" are both 1234.5
 *   one, repeated     grouping: "1,234,567" and "1.234.567"
 *   one, not before exactly 3 digits   decimal: "12,5", "1.5", "0,250", "1234.567"
 *   one, before exactly 3 digits ("1.500", "1,250"): the only ambiguous case, read with
 *                     the document's decimal separator, so "1.500" is 1500 in German
 *                     and 1.5 in English, and "1,250" is 1.25 in German and 1250 in English
 */
function splitDigits(text, decimal = '.') {
  const dots = (text.match(/\./g) || []).length
  const commas = (text.match(/,/g) || []).length
  if (!dots && !commas) return [text, '']
  if (dots && commas) {
    const last = text.lastIndexOf('.') > text.lastIndexOf(',') ? '.' : ','
    const group = last === '.' ? ',' : '.'
    const [whole, fraction, extra] = text.split(last)
    if (extra !== undefined || fraction.includes(group)) return null
    if (!validGroups(whole.split(group))) return null
    return [whole.split(group).join(''), fraction]
  }
  const sep = dots ? '.' : ','
  const parts = text.split(sep)
  if (parts.length > 2) return validGroups(parts) ? [parts.join(''), ''] : null
  const [whole, fraction] = parts
  if (sep !== decimal && /^[1-9]\d{0,2}$/.test(whole) && /^\d{3}$/.test(fraction)) return [whole + fraction, '']
  return [whole, fraction]
}

const decimalCache = new Map()

/** The decimal separator of a number format: "." for en-US, "," for de-DE. */
export function decimalSeparator(locale = 'en-US') {
  if (!decimalCache.has(locale)) {
    let sep = '.'
    try {
      sep = new Intl.NumberFormat(locale).formatToParts(1.5).find(p => p.type === 'decimal')?.value || '.'
    } catch { /* unknown locale: "." */ }
    decimalCache.set(locale, sep === ',' ? ',' : '.')
  }
  return decimalCache.get(locale)
}

/**
 * Reads a number typed into a form: "1,234.50", "1.234,50", "12,5", "-3", "$12", "12 €".
 * `decimal` ("." or ",") settles the one ambiguous form, a single separator before
 * exactly three digits (see splitDigits). Returns { value, invalid }: value is a
 * Rational, or null when the text is blank or not a number (then invalid is true).
 */
export function readNumber(input, { decimal = '.' } = {}) {
  if (input === null || input === undefined) return { value: null, invalid: false }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return { value: null, invalid: true }
    return readNumber(numberToPlain(input), { decimal: '.' })
  }
  const text = String(input).trim()
  if (!text) return { value: null, invalid: false }
  const compact = text.replace(/−/g, '-').replace(/[\s\u00A0\u2007\u2009\u202F'’_]/g, '')
  const m = compact.match(/^([+-]?)\p{Sc}?([+-]?)(\d[\d.,]*|[.,]\d+)\p{Sc}?$/u)
  if (!m || (m[1] && m[2])) return { value: null, invalid: true }
  const parts = splitDigits(m[3].replace(/[.,]$/, ''), decimal)
  if (!parts || !/^\d*$/.test(parts[0]) || !/^\d*$/.test(parts[1])) return { value: null, invalid: true }
  const value = fromDecimalParts((m[1] || m[2]) === '-', parts[0], parts[1])
  return value ? { value, invalid: false } : { value: null, invalid: true }
}

/** Plain decimal text for a JavaScript number, without exponent notation. */
function numberToPlain(n) {
  const text = String(n)
  if (!/e/i.test(text)) return text
  const [mantissa, exp] = text.toLowerCase().split('e')
  const negative = mantissa.startsWith('-')
  const [whole, fraction = ''] = mantissa.replace('-', '').split('.')
  const digits = whole + fraction
  let point = whole.length + Number(exp)
  let out
  if (point <= 0) out = `0.${'0'.repeat(-point)}${digits}`
  else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length)
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`
  return (negative ? '-' : '') + out
}

/**
 * Reads hours: decimal ("1.5", "1,5") or hours and minutes ("1:30", "0:45").
 * 1:20 is exactly 4/3 hours. Returns { value, invalid } like readNumber.
 */
export function readHours(input, options) {
  const text = String(input ?? '').trim()
  const m = text.match(/^(\d{1,5}):([0-5]?\d)$/)
  if (m) return { value: add(rational(BigInt(m[1])), rational(BigInt(m[2]), 60n)), invalid: false }
  return readNumber(text, options)
}

/**
 * True for text that is only the start of a number, as passed through while typing one:
 * a sign, a currency symbol or a decimal separator on its own ("-" before "-5", "$" before
 * "$12", "." before ".5"), or, with `hours`, whole hours and a colon ("1:" before "1:30").
 * Such text is not a number yet (readNumber marks it invalid), but it is not a mistake either.
 */
export function isPartialNumber(input, { hours = false } = {}) {
  const text = String(input ?? '').replace(/−/g, '-').replace(/[\s\u00A0\u2007\u2009\u202F'’_]/g, '')
  if (!text) return false
  if (hours && /^\d{1,5}:$/.test(text)) return true
  // One sign at most, before or after the symbol, as readNumber allows.
  return /^(?:[+-]\p{Sc}?|\p{Sc}[+-]?)?[.,]?$/u.test(text)
}

// ── Currencies and formatting ───────────────────────────────────────────────────

/** Common currencies first; any other ISO 4217 code the browser knows can be typed in. */
export const CURRENCIES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'INR', 'JPY', 'CNY', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK',
  'HUF', 'RON', 'ZAR', 'NGN', 'KES', 'BRL', 'MXN', 'ARS', 'CLP', 'COP', 'SGD', 'HKD', 'KRW', 'PHP', 'IDR',
  'MYR', 'THB', 'VND', 'AED', 'SAR', 'ILS', 'TRY', 'KWD', 'BHD', 'EGP', 'PKR', 'BDT',
]

/**
 * Number and date formats offered for documents (all write digits 0–9), with the
 * currency and paper size a new document starts with in that region.
 */
export const LOCALES = [
  { value: 'en-US', label: 'English (United States)', currency: 'USD', paper: 'Letter' },
  { value: 'en-GB', label: 'English (United Kingdom)', currency: 'GBP', paper: 'A4' },
  { value: 'en-IE', label: 'English (Ireland)', currency: 'EUR', paper: 'A4' },
  { value: 'en-CA', label: 'English (Canada)', currency: 'CAD', paper: 'Letter' },
  { value: 'en-AU', label: 'English (Australia)', currency: 'AUD', paper: 'A4' },
  { value: 'en-NZ', label: 'English (New Zealand)', currency: 'NZD', paper: 'A4' },
  { value: 'en-IN', label: 'English (India)', currency: 'INR', paper: 'A4' },
  { value: 'en-ZA', label: 'English (South Africa)', currency: 'ZAR', paper: 'A4' },
  { value: 'en-SG', label: 'English (Singapore)', currency: 'SGD', paper: 'A4' },
  { value: 'de-DE', label: 'Deutsch (Deutschland)', currency: 'EUR', paper: 'A4' },
  { value: 'de-CH', label: 'Deutsch (Schweiz)', currency: 'CHF', paper: 'A4' },
  { value: 'fr-FR', label: 'Français (France)', currency: 'EUR', paper: 'A4' },
  { value: 'fr-CA', label: 'Français (Canada)', currency: 'CAD', paper: 'Letter' },
  { value: 'es-ES', label: 'Español (España)', currency: 'EUR', paper: 'A4' },
  { value: 'es-MX', label: 'Español (México)', currency: 'MXN', paper: 'Letter' },
  { value: 'it-IT', label: 'Italiano', currency: 'EUR', paper: 'A4' },
  { value: 'nl-NL', label: 'Nederlands', currency: 'EUR', paper: 'A4' },
  { value: 'pt-BR', label: 'Português (Brasil)', currency: 'BRL', paper: 'A4' },
  { value: 'pt-PT', label: 'Português (Portugal)', currency: 'EUR', paper: 'A4' },
  { value: 'sv-SE', label: 'Svenska', currency: 'SEK', paper: 'A4' },
  { value: 'da-DK', label: 'Dansk', currency: 'DKK', paper: 'A4' },
  { value: 'nb-NO', label: 'Norsk', currency: 'NOK', paper: 'A4' },
  { value: 'fi-FI', label: 'Suomi', currency: 'EUR', paper: 'A4' },
  { value: 'pl-PL', label: 'Polski', currency: 'PLN', paper: 'A4' },
  { value: 'tr-TR', label: 'Türkçe', currency: 'TRY', paper: 'A4' },
  { value: 'ja-JP', label: '日本語', currency: 'JPY', paper: 'A4' },
]

/** The closest offered locale for a browser language ("en-GB" → en-GB, "de" → de-DE), or en-US. */
export function matchLocale(language) {
  const lang = String(language || '')
  const exact = LOCALES.find(l => l.value.toLowerCase() === lang.toLowerCase())
  if (exact) return exact.value
  const base = lang.split('-')[0].toLowerCase()
  return LOCALES.find(l => l.value.split('-')[0] === base)?.value || 'en-US'
}

export const localeInfo = locale => LOCALES.find(l => l.value === locale) || LOCALES[0]

const LOCALE_VALUES = new Set(LOCALES.map(l => l.value))
export const isKnownLocale = locale => LOCALE_VALUES.has(locale)

/** True for a well-formed ISO 4217 code: three capital letters, such as "CHF". It may still be unknown. */
export const isCurrencyFormat = code => typeof code === 'string' && /^[A-Z]{3}$/.test(code)

let knownCurrencies // undefined until first used; null where Intl cannot list its currencies

/** The currencies this browser lists (Intl.supportedValuesOf), with CURRENCIES; null when it cannot list them. */
function supportedCurrencies() {
  if (knownCurrencies === undefined) {
    knownCurrencies = null
    try {
      const list = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : []
      if (list.length) knownCurrencies = new Set([...list, ...CURRENCIES])
    } catch { /* no list: fall back to the format check */ }
  }
  return knownCurrencies
}

/**
 * True for a currency code this browser knows: one Intl.supportedValuesOf('currency')
 * lists, or one of CURRENCIES. Where the browser cannot list currencies, any well-formed
 * code Intl accepts. `known` (a Set of codes, or null for no list) is for tests.
 */
export function isCurrencyCode(code, { known = supportedCurrencies() } = {}) {
  if (!isCurrencyFormat(code)) return false
  if (known) return known.has(code)
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code })
    return true
  } catch {
    return false
  }
}

/** A few words on why a typed currency code cannot be used, or '' when it can. */
export function currencyCodeError(code, options) {
  if (!isCurrencyFormat(code)) return 'Use a three-letter code such as USD'
  return isCurrencyCode(code, options) ? '' : 'Not a currency code this browser knows'
}

const digitCache = new Map()

/** Decimal places of a currency's minor unit (USD 2, JPY 0, KWD 3). */
export function currencyDigits(code) {
  if (!digitCache.has(code)) {
    let digits = 2
    try {
      digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits
    } catch { /* unknown code: assume cents */ }
    digitCache.set(code, digits)
  }
  return digitCache.get(code)
}

/** "US Dollar" for "USD" where the browser knows the name. */
export function currencyName(code) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) || code
  } catch {
    return code
  }
}

/** Exact decimal text for whole minor units: unitsToDecimal(-5, 2) = "-0.05". */
export function unitsToDecimal(units, digits) {
  const n = BigInt(units)
  const text = abs(n).toString().padStart(digits + 1, '0')
  const whole = digits ? text.slice(0, -digits) : text
  const fraction = digits ? text.slice(-digits) : ''
  return `${n < 0n ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`
}

const formatCache = new Map()

function formatter(locale, options) {
  const key = `${locale}|${JSON.stringify(options)}`
  if (!formatCache.has(key)) {
    let fmt
    try {
      fmt = new Intl.NumberFormat(locale, { ...options, numberingSystem: 'latn' })
    } catch {
      fmt = new Intl.NumberFormat('en-US', { ...options, numberingSystem: 'latn' })
    }
    formatCache.set(key, fmt)
  }
  return formatCache.get(key)
}

/**
 * Formats whole minor units as money: formatMoney(123450, { currency: 'USD' }) = "$1,234.50".
 * display: 'symbol' (default), 'code' ("USD 1,234.50") or 'name'.
 */
export function formatMoney(units, { currency = 'USD', locale = 'en-US', display = 'symbol' } = {}) {
  const code = isCurrencyCode(currency) ? currency : 'USD'
  const digits = currencyDigits(code)
  const fmt = formatter(locale, { style: 'currency', currency: code, currencyDisplay: display, minimumFractionDigits: digits, maximumFractionDigits: digits })
  // A decimal string keeps every digit exact where Intl supports it (and is read as a number elsewhere).
  return fmt.format(unitsToDecimal(units, digits))
}

/**
 * A unit price (a Rational) as money with as many decimals as it has, from the currency's
 * minor unit up to `maxDecimals`: 1.005 → "$1.005", 12.5 → "$12.50". Empty for null.
 */
export function formatPrice(value, { currency = 'USD', locale = 'en-US', display = 'symbol', maxDecimals = 4 } = {}) {
  if (!value) return ''
  const code = isCurrencyCode(currency) ? currency : 'USD'
  const digits = currencyDigits(code)
  const max = Math.max(digits, maxDecimals)
  const fmt = formatter(locale, { style: 'currency', currency: code, currencyDisplay: display, minimumFractionDigits: digits, maximumFractionDigits: max })
  return fmt.format(unitsToDecimal(roundUnits(value, max), max))
}

/** A quantity, hours or a rate for display: up to `maxDecimals` decimals, locale grouping. */
export function formatQuantity(value, locale = 'en-US', maxDecimals = 4) {
  if (!value) return ''
  const units = roundUnits(value, maxDecimals)
  return formatter(locale, { maximumFractionDigits: maxDecimals }).format(unitsToDecimal(units, maxDecimals))
}
