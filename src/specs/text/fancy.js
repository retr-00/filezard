// Fancy text: Unicode letter styles (bold, italic, script, bubbles, small caps…),
// combining-mark styles (strikethrough, underline), upside-down text, and the
// reverse: turning any of these back into plain letters.
//
// These are real Unicode characters, not a font, so they paste anywhere. Screen
// readers may read them letter by letter or skip them.
import { graphemes } from './spec-utils.js'

const A = 65
const a = 97
const ZERO = 48
const cp = n => String.fromCodePoint(n)

// Mathematical Alphanumeric Symbols. Some letters were encoded earlier in the
// Letterlike Symbols block, so the block has reserved gaps ("holes") there.
const MATH = {
  bold: { upper: 0x1d400, lower: 0x1d41a, digit: 0x1d7ce },
  italic: { upper: 0x1d434, lower: 0x1d44e, holes: { h: 0x210e } },
  boldItalic: { upper: 0x1d468, lower: 0x1d482 },
  script: { upper: 0x1d49c, lower: 0x1d4b6, holes: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 } },
  boldScript: { upper: 0x1d4d0, lower: 0x1d4ea },
  fraktur: { upper: 0x1d504, lower: 0x1d51e, holes: { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 } },
  doubleStruck: { upper: 0x1d538, lower: 0x1d552, digit: 0x1d7d8, holes: { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 } },
  boldFraktur: { upper: 0x1d56c, lower: 0x1d586 },
  sans: { upper: 0x1d5a0, lower: 0x1d5ba, digit: 0x1d7e2 },
  sansBold: { upper: 0x1d5d4, lower: 0x1d5ee, digit: 0x1d7ec },
  sansItalic: { upper: 0x1d608, lower: 0x1d622 },
  sansBoldItalic: { upper: 0x1d63c, lower: 0x1d656 },
  monospace: { upper: 0x1d670, lower: 0x1d68a, digit: 0x1d7f6 },
}

/** Builds a Map of ASCII letter/digit → styled character for a math alphabet. */
function mathMap({ upper, lower, digit, holes = {} }) {
  const map = new Map()
  for (let i = 0; i < 26; i++) {
    const U = cp(A + i)
    const l = cp(a + i)
    map.set(U, cp(holes[U] ?? upper + i))
    map.set(l, cp(holes[l] ?? lower + i))
  }
  if (digit) for (let i = 0; i < 10; i++) map.set(cp(ZERO + i), cp(digit + i))
  return map
}

function rangeMap({ upper, lower, digits }) {
  const map = new Map()
  for (let i = 0; i < 26; i++) {
    if (upper !== undefined) map.set(cp(A + i), cp(upper + i))
    if (lower !== undefined) map.set(cp(a + i), cp(lower + i))
  }
  if (digits) digits.forEach((code, i) => { if (code) map.set(cp(ZERO + i), cp(code)) })
  return map
}

const FULLWIDTH = new Map([[' ', cp(0x3000)]])
for (let c = 0x21; c <= 0x7e; c++) FULLWIDTH.set(cp(c), cp(0xff01 + c - 0x21))

const CIRCLED = rangeMap({ upper: 0x24b6, lower: 0x24d0, digits: [0x24ea, 0x2460, 0x2461, 0x2462, 0x2463, 0x2464, 0x2465, 0x2466, 0x2467, 0x2468] })
const CIRCLED_NEGATIVE = rangeMap({ upper: 0x1f150, lower: 0x1f150, digits: [0x24ff, 0x2776, 0x2777, 0x2778, 0x2779, 0x277a, 0x277b, 0x277c, 0x277d, 0x277e] })
const SQUARED = rangeMap({ upper: 0x1f130, lower: 0x1f130 })
const SQUARED_NEGATIVE = rangeMap({ upper: 0x1f170, lower: 0x1f170 })
const PARENTHESIZED = rangeMap({ upper: 0x1f110, lower: 0x249c, digits: [0, 0x2474, 0x2475, 0x2476, 0x2477, 0x2478, 0x2479, 0x247a, 0x247b, 0x247c] })

// Small capitals a–z (there is no small capital x).
const SMALL_CAP_CODES = [0x1d00, 0x0299, 0x1d04, 0x1d05, 0x1d07, 0xa730, 0x0262, 0x029c, 0x026a, 0x1d0a, 0x1d0b, 0x029f, 0x1d0d, 0x0274, 0x1d0f, 0x1d18, 0xa7af, 0x0280, 0xa731, 0x1d1b, 0x1d1c, 0x1d20, 0x1d21, 0x78, 0x028f, 0x1d22]
const SMALL_CAPS = new Map(SMALL_CAP_CODES.map((code, i) => [cp(a + i), cp(code)]))

// Superscript letters a–z (there is no superscript q), digits and signs.
const SUPER_CODES = [0x1d43, 0x1d47, 0x1d9c, 0x1d48, 0x1d49, 0x1da0, 0x1d4d, 0x02b0, 0x2071, 0x02b2, 0x1d4f, 0x02e1, 0x1d50, 0x207f, 0x1d52, 0x1d56, 0x71, 0x02b3, 0x02e2, 0x1d57, 0x1d58, 0x1d5b, 0x02b7, 0x02e3, 0x02b8, 0x1dbb]
const SUPERSCRIPT = new Map(SUPER_CODES.map((code, i) => [cp(a + i), cp(code)]))
;[0x2070, 0x00b9, 0x00b2, 0x00b3, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079].forEach((code, i) => SUPERSCRIPT.set(cp(ZERO + i), cp(code)))
;[['+', 0x207a], ['-', 0x207b], ['=', 0x207c], ['(', 0x207d], [')', 0x207e]].forEach(([ch, code]) => SUPERSCRIPT.set(ch, cp(code)))

// Characters that look like the original turned 180 degrees.
const FLIP_PAIRS = [
  ['a', 0x0250], ['b', 0x71], ['c', 0x0254], ['d', 0x70], ['e', 0x01dd], ['f', 0x025f], ['g', 0x0183], ['h', 0x0265], ['i', 0x1d09],
  ['j', 0x027e], ['k', 0x029e], ['m', 0x026f], ['n', 0x75], ['p', 0x64], ['q', 0x62], ['r', 0x0279], ['t', 0x0287], ['u', 0x6e],
  ['v', 0x028c], ['w', 0x028d], ['y', 0x028e],
  ['A', 0x2200], ['B', 0xa4ed], ['C', 0x0186], ['D', 0xa4f7], ['E', 0x018e], ['F', 0x2132], ['G', 0x2141], ['J', 0x017f], ['K', 0xa4d8],
  ['L', 0x02e5], ['M', 0x57], ['P', 0x0500], ['Q', 0x038c], ['R', 0xa4e4], ['T', 0xa4d5], ['U', 0x2229], ['V', 0x039b], ['W', 0x4d], ['Y', 0x2144],
  ['1', 0x0196], ['2', 0x1105], ['3', 0x0190], ['4', 0x3123], ['5', 0x03db], ['6', 0x39], ['7', 0x3125], ['9', 0x36],
  ['.', 0x02d9], [',', 0x27], ["'", 0x2c], ['"', 0x201e], ['!', 0xa1], ['?', 0xbf], ['(', 0x29], [')', 0x28], ['[', 0x5d], [']', 0x5b],
  ['{', 0x7d], ['}', 0x7b], ['<', 0x3e], ['>', 0x3c], ['_', 0x203e], ['&', 0x214b], [';', 0x061b],
]
const FLIP = new Map(FLIP_PAIRS.map(([from, to]) => [from, cp(to)]))

const mapChars = map => text => {
  let out = ''
  for (const ch of text) out += map.get(ch) ?? ch
  return out
}

/** Adds a combining mark after every character except line breaks, so the line looks continuous. */
const combining = mark => text => graphemes(text).map(g => (/^[\r\n]+$/.test(g) ? g : g + cp(mark))).join('')

export function upsideDown(text) {
  return graphemes(text).reverse().map(g => FLIP.get(g) ?? g).join('')
}

export function reversed(text) {
  return graphemes(text).reverse().join('')
}

function smallCaps(text, { keepCapitals = true } = {}) {
  let out = ''
  for (const ch of text) {
    if (keepCapitals && ch !== ch.toLowerCase()) out += ch
    else out += SMALL_CAPS.get(ch.toLowerCase()) ?? ch
  }
  return out
}

const superscript = text => mapChars(SUPERSCRIPT)(text.toLowerCase())

/**
 * Every style: id, display name, the preset groups it belongs to, and a convert function.
 * Letter styles leave characters they have no version of (accents, other scripts) unchanged.
 */
export const STYLES = [
  { id: 'bold', name: 'Bold (serif)', groups: ['bold'], convert: mapChars(mathMap(MATH.bold)) },
  { id: 'sansBold', name: 'Bold (sans-serif)', groups: ['bold'], convert: mapChars(mathMap(MATH.sansBold)) },
  { id: 'italic', name: 'Italic (serif)', groups: ['italic'], convert: mapChars(mathMap(MATH.italic)) },
  { id: 'sansItalic', name: 'Italic (sans-serif)', groups: ['italic'], convert: mapChars(mathMap(MATH.sansItalic)) },
  { id: 'boldItalic', name: 'Bold italic (serif)', groups: ['bold', 'italic'], convert: mapChars(mathMap(MATH.boldItalic)) },
  { id: 'sansBoldItalic', name: 'Bold italic (sans-serif)', groups: ['bold', 'italic'], convert: mapChars(mathMap(MATH.sansBoldItalic)) },
  { id: 'script', name: 'Script (cursive)', groups: ['cursive'], convert: mapChars(mathMap(MATH.script)) },
  { id: 'boldScript', name: 'Bold script (cursive)', groups: ['cursive', 'bold'], convert: mapChars(mathMap(MATH.boldScript)) },
  { id: 'fraktur', name: 'Gothic (Fraktur)', groups: [], convert: mapChars(mathMap(MATH.fraktur)) },
  { id: 'boldFraktur', name: 'Bold Gothic (Fraktur)', groups: ['bold'], convert: mapChars(mathMap(MATH.boldFraktur)) },
  { id: 'doubleStruck', name: 'Double-struck (outline)', groups: [], convert: mapChars(mathMap(MATH.doubleStruck)) },
  { id: 'sans', name: 'Sans-serif', groups: [], convert: mapChars(mathMap(MATH.sans)) },
  { id: 'monospace', name: 'Monospace (typewriter)', groups: [], convert: mapChars(mathMap(MATH.monospace)) },
  { id: 'fullwidth', name: 'Wide (full-width)', groups: [], convert: mapChars(FULLWIDTH) },
  { id: 'circled', name: 'Bubbles', groups: ['bubble'], convert: mapChars(CIRCLED) },
  { id: 'circledNegative', name: 'Black bubbles', groups: ['bubble'], convert: mapChars(CIRCLED_NEGATIVE) },
  { id: 'squared', name: 'Squares', groups: ['bubble'], convert: mapChars(SQUARED) },
  { id: 'squaredNegative', name: 'Black squares', groups: ['bubble'], convert: mapChars(SQUARED_NEGATIVE) },
  { id: 'parenthesized', name: 'Parentheses', groups: ['bubble'], convert: mapChars(PARENTHESIZED) },
  { id: 'smallCaps', name: 'Small caps', groups: ['smallCaps'], convert: text => smallCaps(text) },
  { id: 'allSmallCaps', name: 'All small caps', groups: ['smallCaps'], convert: text => smallCaps(text, { keepCapitals: false }) },
  { id: 'superscript', name: 'Tiny (superscript)', groups: ['smallCaps'], convert: superscript },
  { id: 'strike', name: 'Strikethrough', groups: ['strike'], convert: combining(0x0336) },
  { id: 'strikeShort', name: 'Strikethrough (short)', groups: ['strike'], convert: combining(0x0335) },
  { id: 'slash', name: 'Slashed', groups: ['strike'], convert: combining(0x0338) },
  { id: 'underline', name: 'Underline', groups: ['strike'], convert: combining(0x0332) },
  { id: 'doubleUnderline', name: 'Double underline', groups: ['strike'], convert: combining(0x0333) },
  { id: 'overline', name: 'Overline', groups: ['strike'], convert: combining(0x0305) },
  { id: 'upsideDown', name: 'Upside down', groups: ['upsideDown'], convert: upsideDown },
  { id: 'reversed', name: 'Backwards (mirror order)', groups: ['upsideDown'], convert: reversed },
]

export const STYLE_GROUPS = ['bold', 'italic', 'cursive', 'strike', 'upsideDown', 'smallCaps', 'bubble']

/** Styles for a preset page; no group means all of them. */
export function stylesFor(group) {
  return group ? STYLES.filter(style => style.groups.includes(group)) : STYLES
}

export function styleText(text, id) {
  const style = STYLES.find(s => s.id === id)
  if (!style) throw new Error(`Unknown style "${id}"`)
  return style.convert(text)
}

// ── Back to plain text ────────────────────────────────────────────────────

const LINE_MARKS = new RegExp(`[${[0x0305, 0x0332, 0x0333, 0x0334, 0x0335, 0x0336, 0x0337, 0x0338, 0x20d2, 0x20e5].map(c => `\\u${c.toString(16).padStart(4, '0')}`).join('')}]`, 'gu')

// Characters with no Unicode compatibility decomposition, mapped by hand.
const INVERSE = new Map()
for (const map of [CIRCLED_NEGATIVE, SQUARED_NEGATIVE, PARENTHESIZED]) {
  for (const [plain, fancy] of map) if (plain !== fancy && !INVERSE.has(fancy)) INVERSE.set(fancy, plain === plain.toLowerCase() && map !== PARENTHESIZED ? plain.toUpperCase() : plain)
}
for (const [plain, fancy] of SMALL_CAPS) if (plain !== fancy) INVERSE.set(fancy, plain)

const FLIP_BACK = new Map()
for (const [plain, flipped] of FLIP) if (!FLIP_BACK.has(flipped)) FLIP_BACK.set(flipped, plain)

// Blocks whose characters decompose to plain letters and digits under NFKC.
const NFKC_RANGES = [
  [0x1d400, 0x1d7ff], // mathematical letters and digits
  [0xff01, 0xff5e], [0x3000, 0x3000], // full-width
  [0x2460, 0x24ff], // circled and parenthesized numbers, circled letters
  [0x1f100, 0x1f1ff], // squared and parenthesized capitals
  [0x2070, 0x209f], [0x00b2, 0x00b3], [0x00b9, 0x00b9], // superscripts and subscripts
  [0x02b0, 0x02ff], [0x1d2c, 0x1d6a], [0x1d9b, 0x1dbf], // modifier (superscript) letters
]
const HOLE_LETTERS = new Set(Object.values(MATH).flatMap(style => Object.values(style.holes || {})).map(cp))
const needsNfkc = ch => {
  const code = ch.codePointAt(0)
  return HOLE_LETTERS.has(ch) || NFKC_RANGES.some(([lo, hi]) => code >= lo && code <= hi)
}

/**
 * Turns fancy Unicode text back into plain letters: math letter styles, full-width,
 * bubbles, squares, small caps, superscripts, and strike/underline marks.
 * flip: also turn upside-down text back over (only for text that really is upside down).
 */
export function fancyToPlain(text, { flip = false } = {}) {
  let out = ''
  for (const ch of text.replace(LINE_MARKS, '')) {
    if (INVERSE.has(ch)) out += INVERSE.get(ch)
    else if (needsNfkc(ch)) {
      const plain = ch.normalize('NFKC')
      // Parenthesized letters and numbers decompose to "(a)"; keep just the letter.
      out += /^\(.+\)$/.test(plain) && plain.length > 2 ? plain.slice(1, -1) : plain
    } else out += ch
  }
  if (flip) out = graphemes(out).reverse().map(g => FLIP_BACK.get(g) ?? g).join('')
  return out
}

export const fancyToPlainSpec = {
  input: { label: 'Fancy text', placeholder: 'Paste 𝐛𝐨𝐥𝐝, 𝓈𝒸𝓇𝒾𝓅𝓉, ⓑⓤⓑⓑⓛⓔ or s\u0336t\u0336r\u0336u\u0336c\u0336k\u0336 text…', sample: '𝐁𝐨𝐥𝐝 𝘪𝘵𝘢𝘭𝘪𝘤 𝓈𝒸𝓇𝒾𝓅𝓉 ⓑⓤⓑⓑⓛⓔⓢ 🅱🅻🅰🅲🅺 ꜱᴍᴀʟʟ ᴄᴀᴘꜱ ᵗⁱⁿʸ Ｗｉｄｅ s\u0336t\u0336r\u0336u\u0336c\u0336k\u0336 𝟏𝟐𝟑' },
  options: [
    { key: 'flip', label: 'Turn upside-down text back over', type: 'toggle', default: false, help: 'Only for text that is upside down: it also reverses the order of the characters.' },
  ],
  output: { label: 'Plain text', filename: 'plain.txt' },
  run(input, options) {
    const output = fancyToPlain(input, options)
    return {
      output,
      stats: [{ label: 'Fancy characters found', value: String(countFancy(input, options)) }],
      note: input.trim() && output === input ? 'Nothing here needed converting.' : undefined,
    }
  },
}

/**
 * How many characters fancyToPlain would change (style marks included, and with flip the
 * turned characters such as ǝ and ɹ; plain letters that turn into each other, like p and d, are not counted).
 */
export function countFancy(text, { flip = false } = {}) {
  let n = (text.match(LINE_MARKS) || []).length
  for (const ch of text) {
    if (INVERSE.has(ch) || (needsNfkc(ch) && ch.normalize('NFKC') !== ch)) n++
    else if (flip && FLIP_BACK.has(ch) && ch.codePointAt(0) > 0x7f) n++
  }
  return n
}
