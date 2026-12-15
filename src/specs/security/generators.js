// Random strings, hex, secret keys, PINs and passwords (TextTool generator specs).
// All randomness comes from ./random.js (crypto.getRandomValues with rejection
// sampling). Nothing here is logged or stored: the shell shows the output and
// forgets it when the page closes.
import { preset, numberOption, formatNumber } from '../util.js'
import { graphemes } from '../text/spec-utils.js'
import { randomBytes, randomIndices, randomFrom, log2BigInt, strengthLabel, formatBits } from './random.js'
import { toHex, toBase64, toBase32 } from './encoding.js'

export const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const LOWER = 'abcdefghijklmnopqrstuvwxyz'
export const DIGITS = '0123456789'
// Every printable ASCII symbol.
export const ALL_SYMBOLS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'
// The default for passwords: quotes, backslash and backtick are left out because
// they often break config files, command lines and some login forms.
export const SAFE_SYMBOLS = '!#$%&()*+,-./:;<=>?@[]^_{|}~'
// Characters that are easy to misread in many fonts.
export const LOOK_ALIKES = '0Oo1lI|'

const whole = (value, fallback, min, max) => Math.round(numberOption(value, fallback, min, max))

/** Unique characters of `text` in order (user-perceived characters, so emoji stay whole), without whitespace. */
export function uniqueCharacters(text) {
  return [...new Set(graphemes(String(text || '')).filter(ch => !/^\s+$/u.test(ch)))]
}

const withoutLookAlikes = (chars, skip) => (skip ? chars.filter(ch => !LOOK_ALIKES.includes(ch)) : chars)

function entropyStats(poolSize, length, extra = []) {
  const bits = length * Math.log2(poolSize)
  return [
    ...extra,
    { label: 'Entropy', value: formatBits(bits) },
    { label: 'Strength', value: strengthLabel(bits) },
  ]
}

// ── Random string ───────────────────────────────────────────────────────────

const CHARSETS = {
  alnum: UPPER + LOWER + DIGITS,
  letters: UPPER + LOWER,
  lowerAlnum: LOWER + DIGITS,
  upperAlnum: UPPER + DIGITS,
  lower: LOWER,
  upper: UPPER,
  digits: DIGITS,
  urlSafe: `${UPPER}${LOWER}${DIGITS}-_`,
  printable: UPPER + LOWER + DIGITS + ALL_SYMBOLS,
}

/** The characters a random string is drawn from, for a set of options. */
export function stringAlphabet({ charset = 'alnum', custom = '', noLookAlikes = false } = {}) {
  const base = charset === 'custom' ? uniqueCharacters(custom) : [...(CHARSETS[charset] || CHARSETS.alnum)]
  return withoutLookAlikes(base, noLookAlikes)
}

export const randomString = {
  input: false,
  regenerate: 'New strings',
  monospace: true,
  options: [
    { key: 'length', label: 'Length', type: 'number', min: 1, max: 1024, step: 1, default: 16, unit: 'characters' },
    { key: 'count', label: 'How many', type: 'number', min: 1, max: 100, step: 1, default: 5 },
    {
      key: 'charset', label: 'Characters', type: 'select', default: 'alnum', wide: true,
      choices: [
        { value: 'alnum', label: 'Letters and digits (A–Z, a–z, 0–9)' },
        { value: 'letters', label: 'Letters (A–Z, a–z)' },
        { value: 'lowerAlnum', label: 'Lowercase letters and digits (a–z, 0–9)' },
        { value: 'upperAlnum', label: 'Uppercase letters and digits (A–Z, 0–9)' },
        { value: 'lower', label: 'Lowercase letters (a–z)' },
        { value: 'upper', label: 'Uppercase letters (A–Z)' },
        { value: 'digits', label: 'Digits only (0–9)' },
        { value: 'urlSafe', label: 'URL-safe (letters, digits, - and _)' },
        { value: 'printable', label: 'Letters, digits and every symbol' },
        { value: 'custom', label: 'My own characters' },
      ],
    },
    {
      key: 'custom', label: 'Characters to use', type: 'text', default: 'ABCDEF0123456789', wide: true,
      help: 'Each character counts once however often you type it. Spaces are ignored.',
      show: v => v.charset === 'custom',
    },
    { key: 'noLookAlikes', label: 'Leave out look-alikes (0 O o 1 l I |)', type: 'toggle', default: false },
  ],
  output: { label: 'Random strings', rows: 5, filename: 'random-strings.txt' },
  run(_input, o) {
    const alphabet = stringAlphabet(o)
    if (alphabet.length < 2) {
      return { error: o.charset === 'custom' ? 'Enter at least two different characters to choose from.' : 'Too few characters are left to choose from.' }
    }
    const length = whole(o.length, 16, 1, 1024)
    const count = whole(o.count, 5, 1, 100)
    const lines = Array.from({ length: count }, () => randomFrom(alphabet, length))
    return {
      output: lines.join('\n'),
      stats: entropyStats(alphabet.length, length, [{ label: 'Characters to choose from', value: formatNumber(alphabet.length) }]),
    }
  },
}

// ── Random hex ──────────────────────────────────────────────────────────────

/** `digits` random hex digits (each one is 4 random bits, so there is no bias). */
export function randomHexString(digits, { uppercase = false, prefix = false } = {}, source) {
  const hex = toHex(randomBytes(Math.ceil(digits / 2), source), { upper: uppercase }).slice(0, digits)
  return (prefix ? '0x' : '') + hex
}

export const randomHex = {
  input: false,
  regenerate: 'New values',
  monospace: true,
  options: [
    { key: 'digits', label: 'Length', type: 'number', min: 1, max: 1024, step: 1, default: 32, unit: 'hex digits', help: 'Two hex digits make one byte, so 32 digits are 16 bytes (128 bits).' },
    { key: 'count', label: 'How many', type: 'number', min: 1, max: 100, step: 1, default: 5 },
    { key: 'uppercase', label: 'Uppercase (A–F)', type: 'toggle', default: false },
    { key: 'prefix', label: 'Start each value with 0x', type: 'toggle', default: false },
  ],
  output: { label: 'Random hex values', rows: 5, filename: 'random-hex.txt' },
  run(_input, o) {
    const digits = whole(o.digits, 32, 1, 1024)
    const count = whole(o.count, 5, 1, 100)
    const lines = Array.from({ length: count }, () => randomHexString(digits, o))
    return { output: lines.join('\n'), stats: entropyStats(16, digits) }
  },
}

// ── Secret keys ─────────────────────────────────────────────────────────────

/** Bytes as text in one of the key formats. */
export function encodeKey(bytes, { encoding = 'base64', urlSafe = false, uppercase = false } = {}) {
  if (encoding === 'hex') return toHex(bytes, { upper: uppercase })
  if (encoding === 'base32') return toBase32(bytes)
  return toBase64(bytes, { url: urlSafe })
}

export const secretKey = {
  input: false,
  regenerate: 'New key',
  monospace: true,
  options: [
    {
      key: 'bytes', label: 'Key length', type: 'number', min: 8, max: 1024, step: 1, default: 32, unit: 'bytes',
      help: '32 bytes are 256 bits: right for HS256 (JWT) signing keys, AES-256 keys and session secrets.',
    },
    {
      key: 'encoding', label: 'Format', type: 'select', default: 'base64',
      choices: [
        { value: 'base64', label: 'Base64' },
        { value: 'hex', label: 'Hex' },
        { value: 'base32', label: 'Base32 (2FA secrets)' },
      ],
    },
    { key: 'urlSafe', label: 'URL-safe Base64 (- and _ instead of + and /, no = padding)', type: 'toggle', default: false, show: v => v.encoding === 'base64' },
    { key: 'uppercase', label: 'Uppercase (A–F)', type: 'toggle', default: false, show: v => v.encoding === 'hex' },
    { key: 'count', label: 'How many', type: 'number', min: 1, max: 50, step: 1, default: 1 },
  ],
  output: { label: 'Secret keys', rows: 3, filename: 'secret-keys.txt' },
  run(_input, o) {
    const size = whole(o.bytes, 32, 8, 1024)
    const count = whole(o.count, 1, 1, 50)
    const lines = Array.from({ length: count }, () => encodeKey(randomBytes(size), o))
    return {
      output: lines.join('\n'),
      stats: [
        { label: 'Key size', value: `${formatNumber(size * 8)} bits` },
        { label: 'Characters per key', value: formatNumber(lines[0].length) },
        { label: 'Strength', value: strengthLabel(size * 8) },
      ],
      note: o.encoding === 'base32' ? 'Base32 is written without = padding, as authenticator apps expect.' : undefined,
    }
  },
}

export const randomBase64Key = preset(secretKey, {
  fixed: { encoding: 'base64' },
  output: { label: 'Base64 keys', rows: 3, filename: 'base64-keys.txt' },
})

// ── PINs ────────────────────────────────────────────────────────────────────

const weakCache = new Map()

/**
 * Easy-to-guess PINs of a given length: a block of 1, 2 or 3 digits repeated
 * (1111, 1212, 123123), runs up or down that may wrap past 9 (1234, 7890, 9876),
 * and for 4 digits the years 1900-2099.
 */
export function weakPins(length) {
  if (weakCache.has(length)) return weakCache.get(length)
  const weak = new Set()
  for (const period of [1, 2, 3]) {
    if (length < period * 2) continue
    for (let block = 0; block < 10 ** period; block++) {
      const digits = String(block).padStart(period, '0')
      weak.add(digits.repeat(Math.ceil(length / period)).slice(0, length))
    }
  }
  for (let start = 0; start < 10; start++) {
    for (const step of [1, 9]) {
      let pin = ''
      for (let i = 0; i < length; i++) pin += (start + i * step) % 10
      weak.add(pin)
    }
  }
  if (length === 4) for (let year = 1900; year <= 2099; year++) weak.add(String(year))
  weakCache.set(length, weak)
  return weak
}

export const isWeakPin = pin => weakPins(pin.length).has(pin)

/** How many PINs of this length can come out. */
export function pinCount(length, avoidWeak) {
  return 10 ** length - (avoidWeak ? weakPins(length).size : 0)
}

export function generatePin(length, avoidWeak, source) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const pin = randomIndices(length, 10, source).join('')
    if (!avoidWeak || !isWeakPin(pin)) return pin
  }
  throw new Error('Could not find a PIN that is hard to guess. Try a longer PIN.')
}

export const pinGenerator = {
  input: false,
  regenerate: 'New PIN',
  monospace: true,
  options: [
    { key: 'length', label: 'Digits', type: 'number', min: 3, max: 12, step: 1, default: 4 },
    { key: 'count', label: 'How many', type: 'number', min: 1, max: 100, step: 1, default: 1 },
    {
      key: 'avoidWeak', label: 'Avoid easy-to-guess PINs', type: 'toggle', default: true, wide: true,
      help: 'Skips repeated digits and blocks (1111, 1212), runs (1234, 7890, 9876) and, for 4 digits, years 1900–2099.',
    },
  ],
  output: { label: 'PINs', rows: 3, filename: 'pins.txt' },
  run(_input, o) {
    const length = whole(o.length, 4, 3, 12)
    const count = whole(o.count, 1, 1, 100)
    const pins = Array.from({ length: count }, () => generatePin(length, o.avoidWeak))
    const possible = pinCount(length, o.avoidWeak)
    const bits = Math.log2(possible)
    return {
      output: pins.join('\n'),
      stats: [
        { label: 'Possible PINs', value: formatNumber(possible) },
        { label: 'Entropy', value: formatBits(bits) },
      ],
      note: length <= 6 ? `There are only ${formatNumber(possible)} possible PINs of this length, so use one only where wrong guesses are limited, as on bank cards and phones.` : undefined,
    }
  },
}

// ── Passwords ───────────────────────────────────────────────────────────────

/**
 * The character groups of a password: [{ name, chars }], each without duplicates
 * and without characters an earlier group already has.
 */
export function passwordGroups({ upper = true, lower = true, digits = true, symbols = true, symbolSet = SAFE_SYMBOLS, noLookAlikes = false } = {}) {
  const wanted = [
    upper && { name: 'uppercase letters', chars: [...UPPER] },
    lower && { name: 'lowercase letters', chars: [...LOWER] },
    digits && { name: 'digits', chars: [...DIGITS] },
    symbols && { name: 'symbols', chars: uniqueCharacters(symbolSet) },
  ].filter(Boolean)
  const seen = new Set()
  return wanted.map(group => {
    const chars = withoutLookAlikes(group.chars, noLookAlikes).filter(ch => !seen.has(ch))
    chars.forEach(ch => seen.add(ch))
    return { ...group, chars }
  })
}

/**
 * Exact number of passwords of `length` over the union of the groups, counting
 * only those with at least one character of every group when `requireEach` is
 * set (inclusion-exclusion over the groups that are missing). Returns a BigInt.
 */
export function countPasswords(sizes, length, requireEach = true) {
  const total = sizes.reduce((a, b) => a + b, 0)
  if (!requireEach) return BigInt(total) ** BigInt(length)
  let count = 0n
  for (let mask = 0; mask < 1 << sizes.length; mask++) {
    let removed = 0
    let missing = 0
    sizes.forEach((size, i) => { if (mask & (1 << i)) { removed += size; missing++ } })
    const term = BigInt(total - removed) ** BigInt(length)
    count += missing % 2 ? -term : term
  }
  return count
}

/**
 * A password drawn uniformly from every possible one: characters are picked
 * from the whole pool and, when every group is required, a password missing a
 * group is thrown away and drawn again (so no position is predictable).
 */
export function generatePassword(groups, length, requireEach = true, source) {
  const pool = []
  const groupOf = []
  groups.forEach((group, g) => group.chars.forEach(ch => { pool.push(ch); groupOf.push(g) }))
  const full = (1 << groups.length) - 1
  for (let attempt = 0; attempt < 10000; attempt++) {
    const picks = randomIndices(length, pool.length, source)
    let seen = 0
    for (const i of picks) seen |= 1 << groupOf[i]
    if (!requireEach || seen === full) return picks.map(i => pool[i]).join('')
  }
  throw new Error('Could not make a password with every type of character. Try a longer length.')
}

export const passwordGenerator = {
  input: false,
  regenerate: 'New password',
  monospace: true,
  options: [
    { key: 'length', label: 'Length', type: 'range', min: 4, max: 128, step: 1, default: 20, unit: ' characters', wide: true },
    { key: 'upper', label: 'Uppercase letters (A–Z)', type: 'toggle', default: true },
    { key: 'lower', label: 'Lowercase letters (a–z)', type: 'toggle', default: true },
    { key: 'digits', label: 'Digits (0–9)', type: 'toggle', default: true },
    { key: 'symbols', label: 'Symbols', type: 'toggle', default: true },
    {
      key: 'symbolSet', label: 'Symbols to use', type: 'text', default: SAFE_SYMBOLS, wide: true,
      help: 'Quotes, backslash and backtick are left out by default because they break many config files and command lines.',
      show: v => v.symbols,
    },
    { key: 'noLookAlikes', label: 'Leave out look-alikes (0 O o 1 l I |)', type: 'toggle', default: false },
    { key: 'requireEach', label: 'Use every selected type at least once', type: 'toggle', default: true },
    { key: 'count', label: 'How many', type: 'number', min: 1, max: 50, step: 1, default: 1 },
  ],
  output: { label: 'Passwords', rows: 3, filename: 'passwords.txt' },
  run(_input, o) {
    const groups = passwordGroups(o)
    if (!groups.length) return { error: 'Turn on at least one type of character.' }
    const empty = groups.find(g => !g.chars.length)
    if (empty) return { error: empty.name === 'symbols' ? 'Enter some symbols to use, or turn symbols off.' : `No ${empty.name} are left to choose from.` }
    const length = whole(o.length, 20, 4, 128)
    const requireEach = o.requireEach !== false
    if (requireEach && length < groups.length) return { error: `A password that uses all ${groups.length} types needs at least ${groups.length} characters.` }
    const count = whole(o.count, 1, 1, 50)
    const passwords = Array.from({ length: count }, () => generatePassword(groups, length, requireEach))
    const sizes = groups.map(g => g.chars.length)
    const bits = log2BigInt(countPasswords(sizes, length, requireEach))
    return {
      output: passwords.join('\n'),
      stats: [
        { label: 'Entropy', value: formatBits(bits) },
        { label: 'Strength', value: strengthLabel(bits) },
        { label: 'Characters to choose from', value: formatNumber(sizes.reduce((a, b) => a + b, 0)) },
      ],
    }
  },
}
