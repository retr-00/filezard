// Unicode tools: escape sequences (\u00E9, \u{1F600}, \U0001F600, &#xE9;, CSS),
// code point lists (U+00E9), and an inspector that lists every code point with
// its category, script, encodings and a warning for invisible or look-alike
// characters. Character names are not included (they need the Unicode name
// database, which is not bundled); the inspector names the invisible and
// special characters people most often hunt for.
import { formatCount, plural, graphemes } from '../text/spec-utils.js'
import { uPlus, bytesToHex } from './dev-encode-bytes.js'

const hexOf = (n, upper, width = 0) => {
  const h = n.toString(16).padStart(width, '0')
  return upper ? h.toUpperCase() : h
}

// ── Escape sequences ──────────────────────────────────────────────────────

export const ESCAPE_FORMATS = [
  { value: 'js', label: '\\u00E9 (JavaScript, JSON, Java, C#)' },
  { value: 'es6', label: '\\u{E9} (modern JavaScript, Rust, Swift, PHP)' },
  { value: 'python', label: '\\u00E9 and \\U0001F600 (Python, C, C++)' },
  { value: 'perl', label: '\\x{E9} (Perl, PCRE)' },
  { value: 'css', label: '\\0000E9 (CSS)' },
  { value: 'html-hex', label: '&#xE9; (HTML, hexadecimal)' },
  { value: 'html-dec', label: '&#233; (HTML, decimal)' },
]

/** One code point as an escape sequence in a format from ESCAPE_FORMATS. */
export function escapeCodePoint(cp, format = 'js', uppercase = true) {
  switch (format) {
    case 'js':
      if (cp > 0xffff) {
        const v = cp - 0x10000
        return `\\u${hexOf(0xd800 + (v >> 10), uppercase, 4)}\\u${hexOf(0xdc00 + (v & 0x3ff), uppercase, 4)}`
      }
      return `\\u${hexOf(cp, uppercase, 4)}`
    case 'es6': return `\\u{${hexOf(cp, uppercase)}}`
    case 'python': return cp > 0xffff ? `\\U${hexOf(cp, uppercase, 8)}` : `\\u${hexOf(cp, uppercase, 4)}`
    case 'perl': return `\\x{${hexOf(cp, uppercase)}}`
    case 'css': return `\\${hexOf(cp, uppercase, 6)}`
    case 'html-hex': return `&#x${hexOf(cp, uppercase)};`
    case 'html-dec': return `&#${cp};`
    default: throw new Error(`Unknown escape format “${format}”.`)
  }
}

const CODE_FORMATS = new Set(['js', 'es6', 'python', 'perl', 'css'])

/**
 * Escapes text.
 *   scope 'nonascii' (characters outside printable ASCII) or 'all'
 *   keepBreaks  leave line breaks as they are
 *   backslashes also escape \ (and & for HTML formats), so decoding gives back the exact text
 */
export function escapeText(text, { format = 'js', scope = 'nonascii', uppercase = true, keepBreaks = true, backslashes = false } = {}) {
  let out = ''
  let count = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    const isBreak = cp === 0x0a || cp === 0x0d
    let escape = scope === 'all' ? !(keepBreaks && isBreak) : (cp < 0x20 && !isBreak && cp !== 0x09) || cp > 0x7e
    if (!escape && backslashes) {
      if (cp === 0x5c && CODE_FORMATS.has(format)) { out += '\\\\'; continue }
      if ((cp === 0x26 || cp === 0x5c) && !CODE_FORMATS.has(format)) escape = true
    }
    if (!escape) { out += ch; continue }
    count++
    out += escapeCodePoint(cp, format, uppercase)
  }
  return { text: out, count }
}

const COMMON = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\\': '\\', '"': '"', "'": "'", '/': '/' }
const CODE_ESCAPES = /\\u\{([0-9a-fA-F]{1,8})\}|\\u([0-9a-fA-F]{4})|\\U([0-9a-fA-F]{8})|\\x\{([0-9a-fA-F]{1,8})\}|\\x([0-9a-fA-F]{2})|&#[xX]([0-9a-fA-F]{1,8});?|&#([0-9]{1,9});?|\b[uU]\+([0-9a-fA-F]{4,6})(?![0-9a-fA-F])|\\([nrtbfv\\"'/]|0(?![0-9]))/g
const CSS_ESCAPES = /\\([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|\\([^\n\r\f0-9a-fA-F])/g

/**
 * Turns escape sequences back into characters.
 *   syntax 'code'  \uXXXX (surrogate pairs too), \u{…}, \UXXXXXXXX, \x{…}, \xXX, &#x…;, &#…;, U+XXXX,
 *                  and with `common` also \n \t \r \\ \" \' \/ \0
 *          'css'   CSS escapes: \E9 or \0000E9, an optional space after them, and \ before any other character
 * Returns { text, count, invalid } (invalid: sequences beyond U+10FFFF, left as written).
 */
export function unescapeText(text, { syntax = 'code', common = true } = {}) {
  let count = 0
  let invalid = 0
  const fromNumber = (match, hex, dec) => {
    const value = hex !== undefined ? parseInt(hex, 16) : Number(dec)
    if (!(value <= 0x10ffff)) { invalid++; return match }
    count++
    return value <= 0xffff ? String.fromCharCode(value) : String.fromCodePoint(value)
  }
  if (syntax === 'css') {
    const out = text.replace(CSS_ESCAPES, (match, hex, other) => {
      if (other !== undefined) { count++; return other }
      const value = parseInt(hex, 16)
      // CSS turns 0, surrogates and values past U+10FFFF into U+FFFD.
      if (value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) { count++; return '\uFFFD' }
      return fromNumber(match, hex)
    })
    return { text: out, count, invalid }
  }
  const out = text.replace(CODE_ESCAPES, (match, braces, u4, u8, xBraces, x2, htmlHex, htmlDec, uPlusHex, simple) => {
    if (simple !== undefined) {
      if (!common) return match
      count++
      return COMMON[simple]
    }
    const hex = braces ?? u4 ?? u8 ?? xBraces ?? x2 ?? htmlHex ?? uPlusHex
    return fromNumber(match, hex, htmlDec)
  })
  return { text: out, count, invalid }
}

export const unicodeConverter = {
  input: {
    label: 'Text or escape sequences',
    placeholder: 'Type text to escape, or paste text with \\u00E9-style escapes to decode…',
    sample: 'Café “crème” — 5 € 👋',
  },
  options: [
    {
      key: 'mode', label: 'Direction', type: 'select', default: 'encode',
      choices: [{ value: 'encode', label: 'Text to escape sequences' }, { value: 'decode', label: 'Escape sequences to text' }],
    },
    { key: 'format', label: 'Escape style', type: 'select', default: 'js', choices: ESCAPE_FORMATS, wide: true, show: v => v.mode === 'encode' },
    {
      key: 'scope', label: 'Characters to escape', type: 'select', default: 'nonascii', show: v => v.mode === 'encode',
      choices: [{ value: 'nonascii', label: 'Only non-ASCII and invisible ones' }, { value: 'all', label: 'Every character' }],
    },
    { key: 'uppercase', label: 'Capital hex letters (\\u00E9, not \\u00e9)', type: 'toggle', default: true, show: v => v.mode === 'encode' && v.format !== 'html-dec' },
    { key: 'backslashes', label: 'Also escape \\ (and & in HTML)', type: 'toggle', default: false, help: 'Turn on when the text already contains backslashes or & and you will decode it again.', show: v => v.mode === 'encode' },
    { key: 'keepBreaks', label: 'Keep line breaks', type: 'toggle', default: true, show: v => v.mode === 'encode' && v.scope === 'all' },
    {
      key: 'syntax', label: 'Read', type: 'select', default: 'code', show: v => v.mode === 'decode', wide: true,
      choices: [
        { value: 'code', label: 'Code and HTML escapes (\\u00E9, \\u{1F600}, \\x{E9}, &#xE9;, U+00E9)' },
        { value: 'css', label: 'CSS escapes (\\E9 or \\0000E9)' },
      ],
    },
    { key: 'common', label: 'Also decode \\n, \\t, \\\\ and \\"', type: 'toggle', default: true, show: v => v.mode === 'decode' && v.syntax === 'code' },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'unicode.txt' },
  run(input, o) {
    if (o.mode === 'decode') {
      const { text, count, invalid } = unescapeText(input, o)
      return {
        output: text,
        stats: [{ label: 'Escapes decoded', value: formatCount(count) }],
        note: invalid ? `${plural(invalid, 'escape')} beyond the last code point (U+10FFFF) ${invalid === 1 ? 'was' : 'were'} left as written.` : '',
      }
    }
    const { text, count } = escapeText(input, o)
    return { output: text, stats: [{ label: 'Characters escaped', value: formatCount(count) }] }
  },
}

// ── Code points ───────────────────────────────────────────────────────────

/** Code points of a text: notation 'uplus' (U+00E9), 'hex0x' (0xE9), 'hex' (E9) or 'dec' (233). */
export function textToCodePoints(text, { notation = 'uplus', separator = 'space', uppercase = true } = {}) {
  const sep = { space: ' ', comma: ', ', newline: '\n' }[separator] ?? ' '
  return Array.from(text, ch => {
    const cp = ch.codePointAt(0)
    if (notation === 'dec') return String(cp)
    if (notation === 'hex0x') return `0x${hexOf(cp, uppercase)}`
    if (notation === 'hex') return hexOf(cp, uppercase)
    return `U+${hexOf(cp, true, 4)}`
  }).join(sep)
}

/**
 * Text from code points written as U+00E9, 0xE9, \u{E9}, or bare numbers (read as
 * `bare`: 'dec' or 'hex'). Separators: spaces, commas, semicolons. Throws plain-words errors.
 * Returns { text, count, replaced } where replaced counts surrogate halves shown as U+FFFD.
 */
export function codePointsToText(input, { bare = 'dec' } = {}) {
  const tokens = input.replace(/(?=[uU]\+)/g, ' ').split(/[\s,;]+/).filter(Boolean)
  let replaced = 0
  const chars = tokens.map(token => {
    let m
    let value
    if ((m = /^(?:[uU]\+|0[xX]|\\u\{?|\\x\{?|&#[xX])([0-9a-fA-F]{1,8})\}?;?$/.exec(token))) value = parseInt(m[1], 16)
    else if ((m = /^&#([0-9]{1,9});?$/.exec(token))) value = Number(m[1])
    else if (bare === 'hex' && /^[0-9a-fA-F]{1,8}$/.test(token)) value = parseInt(token, 16)
    else if (bare === 'dec' && /^[0-9]{1,9}$/.test(token)) value = Number(token)
    else if (bare === 'dec' && /^[0-9a-fA-F]+$/.test(token)) {
      throw new Error(`“${token}” is not a decimal number. Write it as U+${token.toUpperCase()}, or read plain numbers as hexadecimal.`)
    } else {
      throw new Error(`“${token.length > 20 ? `${token.slice(0, 20)}…` : token}” is not a code point. Use forms like U+00E9, 0xE9 or 233.`)
    }
    if (value > 0x10ffff) throw new Error(`${token} is beyond the last Unicode code point, U+10FFFF.`)
    if (value >= 0xd800 && value <= 0xdfff) { replaced++; return '\uFFFD' }
    return String.fromCodePoint(value)
  })
  return { text: chars.join(''), count: tokens.length, replaced }
}

export const codePointConverter = {
  input: {
    label: 'Text or code points',
    placeholder: 'Type text to list its code points, or paste code points such as U+0048 U+0069…',
    sample: 'Hi! é € 😀',
  },
  options: [
    {
      key: 'mode', label: 'Direction', type: 'select', default: 'encode',
      choices: [{ value: 'encode', label: 'Text to code points' }, { value: 'decode', label: 'Code points to text' }],
    },
    {
      key: 'notation', label: 'Write code points as', type: 'select', default: 'uplus', show: v => v.mode === 'encode',
      choices: [
        { value: 'uplus', label: 'U+00E9 (Unicode notation)' },
        { value: 'hex0x', label: '0xE9 (hexadecimal with 0x)' },
        { value: 'hex', label: 'E9 (plain hexadecimal)' },
        { value: 'dec', label: '233 (decimal)' },
      ],
    },
    {
      key: 'separator', label: 'Between code points', type: 'select', default: 'space', show: v => v.mode === 'encode',
      choices: [{ value: 'space', label: 'Space' }, { value: 'comma', label: 'Comma' }, { value: 'newline', label: 'New line' }],
    },
    {
      key: 'bare', label: 'Read numbers without U+ or 0x as', type: 'select', default: 'dec', show: v => v.mode === 'decode',
      choices: [{ value: 'dec', label: 'Decimal (233)' }, { value: 'hex', label: 'Hexadecimal (E9)' }],
    },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'code-points.txt' },
  run(input, o) {
    if (o.mode === 'decode') {
      try {
        const { text, count, replaced } = codePointsToText(input, o)
        return {
          output: text,
          stats: [{ label: 'Code points read', value: formatCount(count) }],
          note: replaced ? `${plural(replaced, 'surrogate half', 'surrogate halves')} cannot stand alone and ${replaced === 1 ? 'is' : 'are'} shown as \uFFFD.` : '',
        }
      } catch (e) {
        return { output: '', error: e.message }
      }
    }
    return { output: textToCodePoints(input, o), stats: [{ label: 'Code points', value: formatCount([...input].length) }] }
  },
}

// ── Inspector ─────────────────────────────────────────────────────────────

const CATEGORIES = {
  Lu: 'Uppercase letter', Ll: 'Lowercase letter', Lt: 'Titlecase letter', Lm: 'Modifier letter', Lo: 'Letter',
  Mn: 'Combining mark', Mc: 'Spacing mark', Me: 'Enclosing mark',
  Nd: 'Digit', Nl: 'Letter number', No: 'Number',
  Pc: 'Connector punctuation', Pd: 'Dash', Ps: 'Opening bracket', Pe: 'Closing bracket', Pi: 'Opening quote', Pf: 'Closing quote', Po: 'Punctuation',
  Sm: 'Math symbol', Sc: 'Currency symbol', Sk: 'Modifier symbol', So: 'Symbol',
  Zs: 'Space', Zl: 'Line separator', Zp: 'Paragraph separator',
  Cc: 'Control character', Cf: 'Format character', Cs: 'Surrogate half', Co: 'Private use', Cn: 'Unassigned',
}
const CATEGORY_TESTS = Object.keys(CATEGORIES).map(code => [code, new RegExp(`^\\p{gc=${code}}$`, 'u')])

// Script names, most common first; names the JavaScript engine does not know are skipped.
const SCRIPT_NAMES = (
  'Latin Common Inherited Cyrillic Greek Han Arabic Hebrew Devanagari Hiragana Katakana Hangul Thai Bengali Tamil ' +
  'Telugu Kannada Malayalam Gujarati Gurmukhi Oriya Sinhala Armenian Georgian Ethiopic Khmer Lao Myanmar Tibetan ' +
  'Mongolian Thaana Syriac Bopomofo Yi Cherokee Canadian_Aboriginal Tifinagh Nko Javanese Balinese Sundanese Vai ' +
  'Braille Runic Ogham Coptic Glagolitic Gothic Old_Italic Linear_B Cuneiform Egyptian_Hieroglyphs Adlam Osage ' +
  'Tagalog Buginese Batak Cham Tai_Le Tai_Tham Tai_Viet New_Tai_Lue Lepcha Limbu Ol_Chiki Saurashtra Kayah_Li ' +
  'Rejang Samaritan Mandaic Bamum Lisu Meetei_Mayek Chakma Sharada Takri Brahmi Kaithi Shavian Deseret Phoenician'
).split(' ')
let scriptTests = null
function getScriptTests() {
  if (!scriptTests) {
    scriptTests = []
    for (const name of SCRIPT_NAMES) {
      try {
        scriptTests.push([name.replace(/_/g, ' '), new RegExp(`^\\p{Script=${name}}$`, 'u')])
      } catch {
        // Older engines lack some scripts.
      }
    }
  }
  return scriptTests
}

const categoryCache = new Map()
/** General category code (Lu, Ll, Nd, Zs, Cf…) of a code point. */
export function categoryOf(cp) {
  if (!categoryCache.has(cp)) {
    const ch = String.fromCodePoint(cp)
    categoryCache.set(cp, CATEGORY_TESTS.find(([, re]) => re.test(ch))?.[0] ?? 'Cn')
  }
  return categoryCache.get(cp)
}

const scriptCache = new Map()
/** Script of a code point ("Latin", "Cyrillic", "Common"…), or "Unknown". */
export function scriptOf(cp) {
  if (!scriptCache.has(cp)) {
    const ch = String.fromCodePoint(cp)
    scriptCache.set(cp, getScriptTests().find(([, re]) => re.test(ch))?.[0] ?? 'Unknown')
  }
  return scriptCache.get(cp)
}

// Names for the invisible and special characters people most often look for.
const SPECIAL = new Map([
  [0x00, 'Null'], [0x07, 'Bell'], [0x08, 'Backspace'], [0x09, 'Tab'], [0x0a, 'Line feed (new line)'], [0x0b, 'Vertical tab'],
  [0x0c, 'Form feed'], [0x0d, 'Carriage return'], [0x1b, 'Escape'], [0x20, 'Space'], [0x7f, 'Delete'],
  [0xa0, 'No-break space'], [0xad, 'Soft hyphen (invisible unless a line breaks there)'], [0x34f, 'Combining grapheme joiner (invisible)'],
  [0x61c, 'Arabic letter mark (invisible direction mark)'], [0x115f, 'Hangul choseong filler (blank)'], [0x1160, 'Hangul jungseong filler (blank)'],
  [0x17b4, 'Khmer inherent vowel (invisible)'], [0x17b5, 'Khmer inherent vowel (invisible)'], [0x180e, 'Mongolian vowel separator (invisible)'],
  [0x2000, 'En quad space'], [0x2001, 'Em quad space'], [0x2002, 'En space'], [0x2003, 'Em space'], [0x2004, 'Three-per-em space'],
  [0x2005, 'Four-per-em space'], [0x2006, 'Six-per-em space'], [0x2007, 'Figure space'], [0x2008, 'Punctuation space'],
  [0x2009, 'Thin space'], [0x200a, 'Hair space'], [0x200b, 'Zero-width space (invisible)'], [0x200c, 'Zero-width non-joiner (invisible)'],
  [0x200d, 'Zero-width joiner (invisible; joins emoji)'], [0x200e, 'Left-to-right mark (invisible)'], [0x200f, 'Right-to-left mark (invisible)'],
  [0x2028, 'Line separator (breaks lines in some programs)'], [0x2029, 'Paragraph separator'],
  [0x202a, 'Left-to-right embedding (direction control)'], [0x202b, 'Right-to-left embedding (direction control)'],
  [0x202c, 'Pop directional formatting (direction control)'], [0x202d, 'Left-to-right override (direction control)'],
  [0x202e, 'Right-to-left override (direction control; can disguise text)'], [0x202f, 'Narrow no-break space'],
  [0x205f, 'Medium mathematical space'], [0x2060, 'Word joiner (invisible)'], [0x2061, 'Function application (invisible)'],
  [0x2062, 'Invisible times'], [0x2063, 'Invisible separator'], [0x2064, 'Invisible plus'],
  [0x2066, 'Left-to-right isolate (direction control)'], [0x2067, 'Right-to-left isolate (direction control)'],
  [0x2068, 'First strong isolate (direction control)'], [0x2069, 'Pop directional isolate (direction control)'],
  [0x2800, 'Braille blank (looks like a space)'], [0x3000, 'Ideographic (full-width) space'], [0x3164, 'Hangul filler (blank)'],
  [0xfe0e, 'Variation selector-15 (text style)'], [0xfe0f, 'Variation selector-16 (emoji style)'],
  [0xfeff, 'Byte order mark (invisible)'], [0xffa0, 'Half-width Hangul filler (blank)'], [0xfffc, 'Object replacement character'],
  [0xfffd, 'Replacement character (marks broken text)'],
])
const BLANK_LOOKING = new Set([0x115f, 0x1160, 0x17b4, 0x17b5, 0x180e, 0x2800, 0x3164, 0xffa0])

// Cyrillic and Greek letters that look like Latin ones (a common trick in fake links and names).
const LOOKALIKES = {
  0x430: 'a', 0x435: 'e', 0x43e: 'o', 0x440: 'p', 0x441: 'c', 0x443: 'y', 0x445: 'x', 0x456: 'i', 0x458: 'j', 0x455: 's',
  0x4bb: 'h', 0x501: 'd', 0x51b: 'q', 0x51d: 'w', 0x410: 'A', 0x412: 'B', 0x415: 'E', 0x41a: 'K', 0x41c: 'M', 0x41d: 'H',
  0x41e: 'O', 0x420: 'P', 0x421: 'C', 0x422: 'T', 0x425: 'X', 0x406: 'I', 0x408: 'J', 0x405: 'S', 0x4c0: 'I',
  0x391: 'A', 0x392: 'B', 0x395: 'E', 0x396: 'Z', 0x397: 'H', 0x399: 'I', 0x39a: 'K', 0x39c: 'M', 0x39d: 'N', 0x39f: 'O',
  0x3a1: 'P', 0x3a4: 'T', 0x3a5: 'Y', 0x3a7: 'X', 0x3bf: 'o', 0x3bd: 'v', 0x3b9: 'i', 0x3c1: 'p',
}

/** True for characters that do not show on screen (format and control characters, blank fillers, selectors and tags). */
export function isHidden(cp) {
  const cat = categoryOf(cp)
  if (cat === 'Cf' || cat === 'Zl' || cat === 'Zp') return true
  if (cat === 'Cc') return cp !== 0x09 && cp !== 0x0a && cp !== 0x0d
  return BLANK_LOOKING.has(cp) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef) || cp === 0x34f
}

/** A short note about a code point: its name when it is special, invisible or a look-alike, else ''. */
export function noteFor(cp) {
  if (SPECIAL.has(cp)) return SPECIAL.get(cp)
  if (cp >= 0xfe00 && cp <= 0xfe0f) return `Variation selector-${cp - 0xfe00 + 1} (invisible)`
  if (cp >= 0xe0100 && cp <= 0xe01ef) return `Variation selector-${cp - 0xe0100 + 17} (invisible)`
  if (cp >= 0xe0000 && cp <= 0xe007f) return 'Tag character (invisible)'
  if (cp >= 0x1f3fb && cp <= 0x1f3ff) return 'Skin tone modifier'
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return `Regional indicator “${String.fromCharCode(cp - 0x1f1e6 + 65)}” (pairs make flags)`
  if (LOOKALIKES[cp]) return `Looks like Latin “${LOOKALIKES[cp]}”`
  const cat = categoryOf(cp)
  if (cat === 'Cc') return cp >= 0x80 ? 'Control character (C1)' : 'Control character'
  if (cat === 'Cs') return 'Broken surrogate half'
  if (cat === 'Co') return 'Private use (meaning depends on the font)'
  if (cat === 'Cn') return (cp & 0xfffe) === 0xfffe || (cp >= 0xfdd0 && cp <= 0xfdef) ? 'Noncharacter' : 'Unassigned in this browser’s Unicode version'
  const ch = String.fromCodePoint(cp)
  const compat = ch.normalize('NFKC')
  if (compat !== ch && /^[\x21-\x7e]+$/.test(compat)) return `Styled form of “${compat}”`
  if (cp > 0x7f && /\p{Extended_Pictographic}/u.test(ch)) return 'Emoji'
  return ''
}

/** What to show in the "Char" column: control pictures for controls, a dotted circle under marks. */
function displayChar(cp) {
  const ch = String.fromCodePoint(cp)
  const cat = categoryOf(cp)
  if (cp < 0x20) return String.fromCharCode(0x2400 + cp)
  if (cp === 0x20) return '\u2420'
  if (cp === 0x7f) return '\u2421'
  if (cat === 'Mn' || cat === 'Me' || cat === 'Mc') return isHidden(cp) ? '(invisible)' : `\u25CC${ch}`
  if (isHidden(cp) || cat === 'Cs') return '(invisible)'
  if (cat === 'Zs') return '(space)'
  return ch
}

const utf8Encoder = new TextEncoder()

/**
 * Inspects text: stats for the whole text and one row per code point (up to `limit`).
 * Returns { stats, table, rows, truncated, mixedScripts }.
 */
export function inspectText(text, { limit = 1000 } = {}) {
  const clusters = graphemes(text)
  const rows = []
  let codePoints = 0
  let nonAscii = 0
  let hidden = 0
  let oddSpaces = 0
  clusters.forEach((cluster, g) => {
    for (const ch of cluster) {
      const cp = ch.codePointAt(0)
      codePoints++
      if (cp > 0x7f) nonAscii++
      if (isHidden(cp)) hidden++
      if (categoryOf(cp) === 'Zs' && cp !== 0x20) oddSpaces++
      if (rows.length < limit) {
        const units = cp > 0xffff ? [ch.charCodeAt(0), ch.charCodeAt(1)] : [ch.charCodeAt(0)]
        rows.push([
          formatCount(g + 1),
          displayChar(cp),
          uPlus(cp),
          String(cp),
          CATEGORIES[categoryOf(cp)],
          scriptOf(cp),
          bytesToHex(utf8Encoder.encode(ch)),
          units.map(u => u.toString(16).toUpperCase().padStart(4, '0')).join(' '),
          noteFor(cp),
        ])
      }
    }
  })
  // Words that mix letters from different scripts (e.g. Latin with Cyrillic look-alikes).
  const mixedScripts = []
  for (const word of text.match(/[\p{L}\p{M}\p{N}]+/gu) || []) {
    const scripts = new Set([...word].map(ch => scriptOf(ch.codePointAt(0))).filter(s => s !== 'Common' && s !== 'Inherited'))
    if (scripts.size > 1 && mixedScripts.length < 5) mixedScripts.push(`${word} (${[...scripts].join(' + ')})`)
  }
  const nfc = text === text.normalize('NFC')
  const nfd = text === text.normalize('NFD')
  return {
    stats: [
      { label: 'Characters you see', value: formatCount(clusters.length) },
      { label: 'Code points', value: formatCount(codePoints) },
      { label: 'UTF-16 units (JavaScript length)', value: formatCount(text.length) },
      { label: 'UTF-8 bytes', value: formatCount(utf8Encoder.encode(text).length) },
      { label: 'Non-ASCII code points', value: formatCount(nonAscii) },
      { label: 'Hidden characters', value: formatCount(hidden) },
      { label: 'Unusual spaces', value: formatCount(oddSpaces) },
      { label: 'Normalization', value: nfc && nfd ? 'NFC and NFD' : nfc ? 'NFC' : nfd ? 'NFD' : 'Mixed' },
    ],
    table: { columns: ['#', 'Char', 'Code point', 'Decimal', 'Category', 'Script', 'UTF-8', 'UTF-16', 'Notes'], rows },
    rows,
    truncated: codePoints > rows.length,
    mixedScripts,
  }
}

export const unicodeInspector = {
  input: {
    label: 'Text to inspect',
    placeholder: 'Paste text to see every character, including invisible ones…',
    // A zero-width space and a Cyrillic "\u0430" (U+0430) posing as a Latin "a".
    sample: 'Café 👍🏽 fine\u200B print — p\u0430ypal.com',
    rows: 5,
  },
  options: [
    { key: 'limit', label: 'Rows to list', type: 'number', default: 500, min: 10, max: 5000, step: 10, help: 'The counts above always cover the whole text.' },
  ],
  output: false,
  run(input, o) {
    const result = inspectText(input, { limit: o.limit })
    const notes = []
    if (result.mixedScripts.length) notes.push(`Some words mix alphabets, which can disguise a name or link: ${result.mixedScripts.join(', ')}.`)
    if (result.truncated) notes.push(`The table lists the first ${formatCount(result.rows.length)} code points.`)
    return { stats: result.stats, table: result.table, note: notes.join(' ') }
  },
}
