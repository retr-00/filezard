// Case conversion: sentence/title/upper/lower for prose, and camelCase,
// snake_case and friends for identifiers. One spec with a mode option; the
// single-style pages are presets with the mode fixed.
import { preset, mapLines } from './spec-utils.js'

// Short words that stay lowercase inside a title (articles, conjunctions,
// and prepositions of up to three letters plus a few common longer ones).
const SMALL_WORDS = new Set([
  'a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet',
  'as', 'at', 'by', 'in', 'of', 'off', 'on', 'per', 'to', 'up', 'via', 'vs', 'from', 'into', 'with', 'than',
])

const WORD = /[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu
const LOWER = /\p{Ll}/u
const UPPER = /\p{Lu}/u

const LETTER_MAP = { ß: 'ss', ẞ: 'SS', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', þ: 'th', Þ: 'Th', ð: 'd', Ð: 'D', ı: 'i' }

/** "Crème brûlée" → "Creme brulee". Letters that do not decompose (ß, æ, ø, ł…) are spelled out. */
export function removeAccents(text) {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[ßẞæÆœŒøØđĐłŁþÞðÐı]/g, ch => LETTER_MAP[ch])
    .normalize('NFC')
}

/**
 * Splits a phrase or identifier into words: spaces, punctuation, underscores
 * and hyphens separate words, and so do case changes (fooBar, XMLHttp).
 * Apostrophes inside a word are dropped (don't → dont). Digits stay attached.
 */
export function splitWords(text) {
  return text
    .normalize('NFC')
    .replace(/(?<=[\p{L}\p{N}])['’](?=\p{L})/gu, '')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean)
}

const lower = word => word.toLowerCase()
const upper = word => word.toUpperCase()
const capitalize = word => {
  const lowered = word.toLowerCase()
  const first = String.fromCodePoint(lowered.codePointAt(0))
  return first.toUpperCase() + lowered.slice(first.length)
}

const IDENTIFIER = {
  camel: words => words.map((w, i) => (i === 0 ? lower(w) : capitalize(w))).join(''),
  pascal: words => words.map(capitalize).join(''),
  snake: words => words.map(lower).join('_'),
  kebab: words => words.map(lower).join('-'),
  constant: words => words.map(upper).join('_'),
  dot: words => words.map(lower).join('.'),
  path: words => words.map(lower).join('/'),
  train: words => words.map(capitalize).join('-'),
}

/** Converts each line to an identifier style (camel, pascal, snake, kebab, constant, dot, path, train). */
export function toIdentifierCase(text, style, { accents = true } = {}) {
  const join = IDENTIFIER[style]
  if (!join) throw new Error(`Unknown case style "${style}"`)
  return mapLines(text, line => join(splitWords(accents ? line : removeAccents(line))))
}

// A word is kept as typed when it has a capital after its first letter
// (NASA, iPhone, McDonald), unless the sentence or clause it is in is written
// entirely in capitals (caps lock), where every word looks like an acronym.
function keepsCaps(word, clauseIsCaps) {
  if (clauseIsCaps) return false
  const rest = word.slice(String.fromCodePoint(word.codePointAt(0)).length)
  return UPPER.test(rest)
}

const isAllCaps = text => UPPER.test(text) && !LOWER.test(text)

/**
 * For each character offset in a line, whether its clause is all capitals.
 * Clauses end at . ! ? … : ; followed by a space.
 */
function capsByClause(line) {
  const ends = []
  let start = 0
  for (const m of line.matchAll(/[.!?…:;]["'”’)\]]*(?=\s)/gu)) {
    const end = m.index + m[0].length
    ends.push([end, isAllCaps(line.slice(start, end))])
    start = end
  }
  ends.push([Infinity, isAllCaps(line.slice(start))])
  return offset => ends.find(([end]) => offset < end)[1]
}

/** Title Case with optional lowercase short words and kept acronyms. */
export function toTitleCase(text, { smallWords = true, keepCaps = true } = {}) {
  return mapLines(text, line => {
    const capsAt = capsByClause(line)
    const matches = [...line.matchAll(WORD)]
    let out = ''
    let last = 0
    matches.forEach((match, i) => {
      const word = match[0]
      const before = line.slice(last, match.index)
      const startsClause = i === 0 || /[:.!?;—–]\s*["'“‘(]*\s*$/.test(line.slice(0, match.index))
      const isLast = i === matches.length - 1
      let next
      if (keepCaps && keepsCaps(word, capsAt(match.index))) next = word
      else if (smallWords && !startsClause && !isLast && SMALL_WORDS.has(word.toLowerCase())) next = word.toLowerCase()
      else next = capitalize(word)
      out += before + next
      last = match.index + word.length
    })
    return out + line.slice(last)
  })
}

/** Capitalizes every word, with no small-word rules. */
export function toCapitalizedCase(text, { keepCaps = true } = {}) {
  return mapLines(text, line => {
    const capsAt = capsByClause(line)
    return line.replace(WORD, (word, offset) => (keepCaps && keepsCaps(word, capsAt(offset)) ? word : capitalize(word)))
  })
}

/**
 * Sentence case: lowercase, then capitalize the first letter of each sentence
 * (and, optionally, each line) and the pronoun "I".
 */
export function toSentenceCase(text, { keepCaps = true, eachLine = true, pronoun = true } = {}) {
  let out = mapLines(text, line => {
    const capsAt = capsByClause(line)
    return line.replace(WORD, (word, offset) => (keepCaps && keepsCaps(word, capsAt(offset)) ? word : word.toLowerCase()))
  })
  if (pronoun) out = out.replace(/(?<![\p{L}\p{N}\p{M}])i(?![\p{L}\p{N}\p{M}]|\.e\.)/gu, 'I')
  const start = eachLine ? /(^|[.!?…]["'”’)\]]*\s+|\r\n|\r|\n)([\s"'“‘(\[¿¡]*)(\p{Ll})/gu : /(^|[.!?…]["'”’)\]]*\s+)([\s"'“‘(\[¿¡]*)(\p{Ll})/gu
  out = out.replace(start, (match, lead, open, letter, offset, whole) => {
    // "e.g. this" and "i.e. that" do not end a sentence.
    if (/\b(?:e\.g|i\.e)\.\s+$/i.test(whole.slice(0, offset + lead.length))) return match
    return lead + open + letter.toUpperCase()
  })
  return out
}

/** sWAP cASE: every letter changes case. */
export function toSwapCase(text) {
  let out = ''
  for (const ch of text) {
    const up = ch.toUpperCase()
    out += ch === up ? ch.toLowerCase() : up
  }
  return out
}

/** aLtErNaTiNg cAsE, counting letters only so spaces do not break the pattern. */
export function toAlternatingCase(text) {
  let i = 0
  let out = ''
  for (const ch of text) {
    if (/\p{L}/u.test(ch)) {
      out += i % 2 === 0 ? ch.toLowerCase() : ch.toUpperCase()
      i++
    } else out += ch
  }
  return out
}

/** Converts text to any of the supported modes. */
export function convertCase(text, mode, options = {}) {
  switch (mode) {
    case 'upper': return text.toUpperCase()
    case 'lower': return text.toLowerCase()
    case 'title': return toTitleCase(text, options)
    case 'sentence': return toSentenceCase(text, options)
    case 'capitalized': return toCapitalizedCase(text, options)
    case 'swap': return toSwapCase(text)
    case 'alternating': return toAlternatingCase(text)
    default: return toIdentifierCase(text, mode, options)
  }
}

export const CASE_MODES = [
  { value: 'sentence', label: 'Sentence case' },
  { value: 'lower', label: 'lower case' },
  { value: 'upper', label: 'UPPER CASE' },
  { value: 'title', label: 'Title Case' },
  { value: 'capitalized', label: 'Capitalized Case' },
  { value: 'swap', label: 'sWAP cASE' },
  { value: 'alternating', label: 'aLtErNaTiNg cAsE' },
  { value: 'camel', label: 'camelCase' },
  { value: 'pascal', label: 'PascalCase' },
  { value: 'snake', label: 'snake_case' },
  { value: 'kebab', label: 'kebab-case' },
  { value: 'constant', label: 'CONSTANT_CASE' },
  { value: 'dot', label: 'dot.case' },
  { value: 'path', label: 'path/case' },
  { value: 'train', label: 'Train-Case' },
]

const PROSE = ['title', 'sentence', 'capitalized']
const isIdentifier = mode => Object.hasOwn(IDENTIFIER, mode)

const PROSE_SAMPLE = 'the quick brown fox jumps over the lazy dog. it was seen by NASA on an iPhone.\nwhat a day it has been!'
const IDENTIFIER_SAMPLE = 'user account id\nHTTP request handler\nfirst-name\nmaxRetryCount\nCrème brûlée recipe'

export const caseConverter = {
  input: { label: 'Text', placeholder: 'Type or paste text to convert…', sample: PROSE_SAMPLE },
  options: [
    { key: 'mode', label: 'Convert to', type: 'select', default: 'sentence', choices: CASE_MODES },
    { key: 'smallWords', label: 'Keep short words lowercase (a, of, the…)', type: 'toggle', default: true, show: v => v.mode === 'title' },
    { key: 'keepCaps', label: 'Keep acronyms and brand names (NASA, iPhone)', type: 'toggle', default: true, help: 'Not applied to sentences typed entirely in capitals.', show: v => PROSE.includes(v.mode) },
    { key: 'eachLine', label: 'Start every line with a capital', type: 'toggle', default: true, show: v => v.mode === 'sentence' },
    { key: 'pronoun', label: 'Capitalize the word “I”', type: 'toggle', default: true, show: v => v.mode === 'sentence' },
    { key: 'accents', label: 'Keep accents (é, ü)', type: 'toggle', default: true, help: 'Turn off for plain ASCII names.', show: v => isIdentifier(v.mode) },
  ],
  output: { label: 'Converted text', filename: 'converted.txt' },
  run(input, options) {
    return convertCase(input, options.mode, options)
  },
}

const fixedCase = (mode, sample = IDENTIFIER_SAMPLE) => preset(caseConverter, {
  fixed: { mode },
  input: { ...caseConverter.input, sample },
})

export const lowercase = fixedCase('lower', PROSE_SAMPLE)
export const uppercase = fixedCase('upper', PROSE_SAMPLE)
export const titleCase = fixedCase('title', 'the lord of the rings: the return of the king\na tale of two cities\nhow to use an iPhone with macOS')
export const sentenceCase = fixedCase('sentence', 'THIS SENTENCE WAS TYPED WITH CAPS LOCK ON. i think it reads better now!\nso does this second line.')
export const camelCase = fixedCase('camel')
export const pascalCase = fixedCase('pascal')
export const snakeCase = fixedCase('snake')
export const kebabCase = fixedCase('kebab')
export const constantCase = fixedCase('constant')
export const dotCase = fixedCase('dot')
export const pathCase = fixedCase('path')
