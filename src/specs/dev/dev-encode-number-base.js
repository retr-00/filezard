// Number base converter (CalcTool spec). Whole numbers of any size (BigInt);
// fractions are converted exactly and cut after a fixed number of digits.
const BASE_NAMES = { 2: 'binary', 8: 'octal', 10: 'decimal', 16: 'hexadecimal' }
const PREFIX = { 2: /^0b/, 8: /^0o/, 16: /^0x/ }
export const MAX_FRACTION_DIGITS = 32

const baseName = base => BASE_NAMES[base] || `base ${base}`

/**
 * Reads a number written in `base` (2–36): an optional sign, digits, an optional
 * fraction after ".", spaces or underscores between digits, and a 0x/0b/0o
 * prefix that matches the base. Returns { negative, int, num, den } where the
 * fraction is num/den (BigInts). Throws plain-words errors.
 */
export function parseInBase(text, base) {
  let s = String(text).trim().toLowerCase().replace(/[\s_]/g, '')
  let negative = false
  if (s[0] === '-' || s[0] === '+') {
    negative = s[0] === '-'
    s = s.slice(1)
  }
  if (PREFIX[base]) s = s.replace(PREFIX[base], '')
  if (!s || s === '.') throw new Error('Type a number to convert.')
  const parts = s.split('.')
  if (parts.length > 2) throw new Error('A number can have only one point.')
  const [whole, fraction = ''] = parts
  const big = BigInt(base)
  const digitValue = ch => {
    const d = parseInt(ch, 36)
    if (!(d < base)) throw new Error(`“${ch}” is not a ${base === 10 ? 'decimal digit' : `digit in ${baseName(base)}`}${base < 36 && d < 36 ? ` (${baseName(base)} uses ${base <= 10 ? `0–${base - 1}` : `0–9 and A–${'abcdefghijklmnopqrstuvwxyz'[base - 11].toUpperCase()}`})` : ''}.`)
    return BigInt(d)
  }
  let int = 0n
  for (const ch of whole) int = int * big + digitValue(ch)
  let num = 0n
  let den = 1n
  for (const ch of fraction) {
    num = num * big + digitValue(ch)
    den *= big
  }
  if (int === 0n && num === 0n) negative = false
  return { negative, int, num, den }
}

/** Writes a parsed number in `base`. Returns { text, truncated } (truncated when the fraction goes on past maxFraction digits). */
export function formatInBase({ negative, int, num, den }, base, { maxFraction = MAX_FRACTION_DIGITS, uppercase = true, group = false } = {}) {
  let whole = int.toString(base)
  if (group) {
    const size = base === 10 || base === 8 ? 3 : 4
    const sep = base === 10 ? ',' : ' '
    whole = whole.replace(new RegExp(`\\B(?=(?:[0-9a-z]{${size}})+$)`, 'g'), sep)
  }
  let fraction = ''
  let rest = num
  const big = BigInt(base)
  while (rest !== 0n && fraction.length < maxFraction) {
    rest *= big
    fraction += (rest / den).toString(base)
    rest %= den
  }
  const truncated = rest !== 0n
  let text = (negative ? '-' : '') + whole + (fraction ? `.${fraction}` : '') + (truncated ? '…' : '')
  if (uppercase) text = text.toUpperCase()
  return { text, truncated }
}

/** Two's complement of a negative whole number in the smallest of 8, 16, 32, 64 or 128 bits that holds it, or null. */
export function twosComplement(value) {
  if (value >= 0n) return null
  for (const bits of [8, 16, 32, 64, 128]) {
    if (value >= -(1n << BigInt(bits - 1))) return { bits, value: (1n << BigInt(bits)) + value }
  }
  return null
}

const BASES = [
  { value: 10, label: 'Decimal (base 10)' },
  { value: 16, label: 'Hexadecimal (base 16)' },
  { value: 2, label: 'Binary (base 2)' },
  { value: 8, label: 'Octal (base 8)' },
  { value: 36, label: 'Base 36 (0–9, A–Z)' },
  { value: 0, label: 'Another base (2–36)' },
]

export const numberBaseConverter = {
  inputs: [
    { key: 'value', label: 'Number', type: 'text', default: '255', placeholder: 'For example 255, FF, 1010.1 or -42' },
    { key: 'from', label: 'Written in', type: 'select', default: 10, choices: BASES },
    { key: 'fromCustom', label: 'Its base', type: 'number', default: 3, min: 2, max: 36, step: 1, show: v => v.from === 0 },
    { key: 'to', label: 'Also show in base', type: 'number', default: 36, min: 2, max: 36, step: 1 },
    { key: 'group', label: 'Group digits (1111 0000, 1,000)', type: 'toggle', default: false },
  ],
  compute(v) {
    if (!String(v.value ?? '').trim()) return { note: 'Type a number to convert.' }
    const from = v.from === 0 ? v.fromCustom : v.from
    for (const [base, what] of [[from, 'The base it is written in'], [v.to, 'The extra base']]) {
      if (!Number.isInteger(base) || base < 2 || base > 36) return { error: `${what} must be a whole number from 2 to 36.` }
    }
    let number
    try {
      number = parseInBase(v.value, from)
    } catch (e) {
      return { error: e.message }
    }
    const show = base => formatInBase(number, base, { group: v.group }).text
    const results = [
      { label: 'Decimal', value: show(10), primary: true },
      { label: 'Hexadecimal', value: show(16), primary: true },
      { label: 'Binary', value: show(2), primary: true },
      { label: 'Octal', value: show(8), primary: true },
      { label: `Base ${v.to}`, value: show(v.to), copy: true },
    ]
    const signed = number.negative ? -number.int : number.int
    if (number.num === 0n) {
      results.push({ label: 'Bits needed', value: String(number.int === 0n ? 1 : number.int.toString(2).length) })
      const complement = twosComplement(signed)
      if (complement) {
        results.push({ label: `Two’s complement, ${complement.bits}-bit (hex)`, value: complement.value.toString(16).toUpperCase().padStart(complement.bits / 4, '0'), copy: true })
        results.push({ label: `Two’s complement, ${complement.bits}-bit (binary)`, value: complement.value.toString(2).padStart(complement.bits, '0'), copy: true })
      }
    }
    const truncated = [10, 16, 2, 8, v.to].some(base => formatInBase(number, base).truncated)
    return {
      results,
      note: truncated ? `Some fractions go on forever in another base; they are cut after ${MAX_FRACTION_DIGITS} digits and end with “…”.` : undefined,
    }
  },
  notes: 'Whole numbers can be as long as you like. Letters stand for digits above 9 (A = 10 … Z = 35); case does not matter.',
}
