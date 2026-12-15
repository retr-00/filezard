// HTML entity encoder and decoder. Decoding knows every named reference in the
// HTML standard (see dev-encode-html-entity-data.js) and follows the browser's
// rules for numeric references; encoding uses only the classic HTML 4 names,
// which every browser, email client and XML-ish tool understands.
import { preset } from '../util.js'
import { formatCount, plural } from '../text/spec-utils.js'
import { NAMED_REFERENCES, LEGACY_NAMES } from './dev-encode-html-entity-data.js'

// The 252 names defined by HTML 4.01: Latin-1, symbols and Greek, and "special" characters.
export const HTML4_NAMES = [
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute',
  'micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig',
  'Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash',
  'Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc',
  'euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml',
  'yacute thorn yuml',
  'fnof Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho Sigma Tau Upsilon Phi',
  'Chi Psi Omega alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma',
  'tau upsilon phi chi psi omega thetasym upsih piv bull hellip prime Prime oline frasl weierp image real trade alefsym',
  'larr uarr rarr darr harr crarr lArr uArr rArr dArr hArr forall part exist empty nabla isin notin ni prod sum minus',
  'lowast radic prop infin ang and or cap cup int there4 sim cong asymp ne equiv le ge sub sup nsub sube supe oplus',
  'otimes perp sdot lceil rceil lfloor rfloor lang rang loz spades clubs hearts diams',
  'quot amp lt gt OElig oelig Scaron scaron Yuml circ tilde ensp emsp thinsp zwnj zwj lrm rlm ndash mdash lsquo rsquo',
  'sbquo ldquo rdquo bdquo dagger Dagger permil lsaquo rsaquo euro',
].join(' ').split(' ')

// Numeric references to 0x80–0x9F mean Windows-1252 characters (HTML standard).
const WINDOWS_1252 = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6,
  0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c,
  0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
  0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
}

let tables = null
/** Built on first use: name → text, the legacy (semicolon-less) names, and code point → HTML 4 name. */
function getTables() {
  if (tables) return tables
  const byName = new Map()
  for (const pair of NAMED_REFERENCES.split(' ')) {
    const [name, hex] = pair.split(':')
    byName.set(name, String.fromCodePoint(...hex.split('+').map(h => parseInt(h, 16))))
  }
  const html4 = new Map()
  for (const name of HTML4_NAMES) html4.set(byName.get(name).codePointAt(0), name)
  tables = { byName, legacy: new Set(LEGACY_NAMES.split(' ')), html4 }
  return tables
}

/** The text a named reference stands for ("amp" → "&"), or undefined. */
export function namedReference(name) {
  return getTables().byName.get(name)
}

/** Number of named references known (2,125 in the current standard). */
export function namedReferenceCount() {
  return getTables().byName.size
}

/** The character for a numeric reference, as the HTML standard decodes it. */
export function numericReference(value) {
  if (!Number.isFinite(value) || value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return '\uFFFD'
  return String.fromCodePoint(WINDOWS_1252[value] ?? value)
}

const REFERENCE = /&(?:#([0-9]+)(;?)|#[xX]([0-9a-fA-F]+)(;?)|([A-Za-z][A-Za-z0-9]*)(;?))/g

/**
 * Decodes &amp; &eacute; &#233; &#xE9; and every other reference in the HTML standard.
 * Names without a semicolon (&amp, &copy) are decoded only when `legacy` is on and
 * no letter, digit or "=" follows (the rule browsers use inside attribute values).
 * Returns { text, decoded, unknown } where unknown lists names with ";" that are not references.
 */
export function decodeEntities(text, { legacy = true } = {}) {
  const { byName, legacy: legacyNames } = getTables()
  let decoded = 0
  const unknown = new Set()
  const out = text.replace(REFERENCE, (match, dec, decSemi, hex, hexSemi, name, nameSemi, offset, whole) => {
    if (dec !== undefined || hex !== undefined) {
      const digits = (dec ?? hex).replace(/^0+(?=.)/, '')
      const value = digits.length > 8 ? Infinity : parseInt(digits, dec !== undefined ? 10 : 16)
      decoded++
      return numericReference(value)
    }
    if (nameSemi && byName.has(name)) {
      decoded++
      return byName.get(name)
    }
    if (!nameSemi && legacy && legacyNames.has(name) && whole[offset + match.length] !== '=') {
      decoded++
      return byName.get(name)
    }
    if (nameSemi) unknown.add(`&${name};`)
    return match
  })
  return { text: out, decoded, unknown: [...unknown] }
}

/**
 * Encodes text for HTML.
 *   scope   'special'  only & < > and quotes
 *           'nonascii' those plus every character outside printable ASCII
 *           'all'      every character
 *   named   use HTML 4 names (&copy;) where one exists, else numbers
 *   numeric 'dec' (&#233;) or 'hex' (&#xE9;)
 *   quotes  encode " and ' as well
 *   keepBreaks  leave line breaks and tabs as they are (scope 'all')
 */
export function encodeEntities(text, { scope = 'special', named = true, numeric = 'dec', quotes = true, keepBreaks = true } = {}) {
  const { html4 } = getTables()
  const number = cp => (numeric === 'hex' ? `&#x${cp.toString(16).toUpperCase()};` : `&#${cp};`)
  let count = 0
  let out = ''
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    const special = cp === 0x26 || cp === 0x3c || cp === 0x3e || (quotes && (cp === 0x22 || cp === 0x27))
    const isBreak = cp === 0x0a || cp === 0x0d || cp === 0x09
    let encode = special
    if (!encode && scope === 'nonascii') encode = (cp < 0x20 && !isBreak) || cp > 0x7e
    if (!encode && scope === 'all') encode = !(keepBreaks && isBreak)
    if (!encode) { out += ch; continue }
    count++
    // &apos; is not an HTML 4 name, so the apostrophe is always a number.
    out += named && html4.has(cp) ? `&${html4.get(cp)};` : number(cp)
  }
  return { text: out, count }
}

const isEncode = v => v.mode === 'encode'

export const htmlEntityCodec = {
  input: {
    label: 'Text or HTML',
    placeholder: 'Type text to encode, or paste HTML with entities to decode…',
    sample: '<p class="note">Café & crème brûlée — “5 > 3” © 2025 👋</p>',
  },
  options: [
    {
      key: 'mode', label: 'Direction', type: 'select', default: 'encode',
      choices: [{ value: 'encode', label: 'Encode: text to entities' }, { value: 'decode', label: 'Decode: entities to text' }],
    },
    {
      key: 'scope', label: 'Characters to encode', type: 'select', default: 'special', show: isEncode,
      choices: [
        { value: 'special', label: 'Only & < > and quotes' },
        { value: 'nonascii', label: 'Those plus every non-ASCII character' },
        { value: 'all', label: 'Every character' },
      ],
      help: '“Only & < > and quotes” is enough to show text safely inside HTML.',
    },
    { key: 'named', label: 'Use names such as &copy; where they exist', type: 'toggle', default: true, help: 'Only the HTML 4 names, which every browser and email client knows.', show: isEncode },
    {
      key: 'numeric', label: 'Numbers as', type: 'select', default: 'dec', show: isEncode,
      choices: [{ value: 'dec', label: 'Decimal (&#233;)' }, { value: 'hex', label: 'Hexadecimal (&#xE9;)' }],
    },
    { key: 'quotes', label: 'Encode quotes (" and \')', type: 'toggle', default: true, help: 'Needed inside attribute values.', show: isEncode },
    { key: 'keepBreaks', label: 'Keep line breaks and tabs', type: 'toggle', default: true, show: v => isEncode(v) && v.scope === 'all' },
    {
      key: 'legacy', label: 'Decode names without a semicolon (&amp, &copy)', type: 'toggle', default: true,
      help: 'Browsers accept 106 old names without “;”. They are skipped when a letter, digit or “=” follows, as in “?a=1&copy=2”.',
      show: v => v.mode === 'decode',
    },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'result.txt' },
  run(input, o) {
    if (o.mode === 'decode') {
      const { text, decoded, unknown } = decodeEntities(input, o)
      const one = unknown.length === 1
      return {
        output: text,
        stats: [{ label: 'References decoded', value: formatCount(decoded) }],
        note: unknown.length
          ? `${plural(unknown.length, 'name')} ${one ? 'is not an HTML reference and was' : 'are not HTML references and were'} left as written: ${unknown.slice(0, 8).join(' ')}${unknown.length > 8 ? ' …' : ''}`
          : '',
      }
    }
    const { text, count } = encodeEntities(input, o)
    return { output: text, stats: [{ label: 'Characters encoded', value: formatCount(count) }] }
  },
}

export const htmlEntityDecoder = preset(htmlEntityCodec, {
  fixed: { mode: 'decode' },
  input: {
    label: 'HTML with entities',
    placeholder: 'Paste text such as &lt;p&gt;Caf&eacute; &amp; cr&#232;me&lt;/p&gt;…',
    sample: '&lt;p&gt;Caf&eacute; &amp; cr&#232;me br&#xFB;l&eacute;e &mdash; &ldquo;5 &gt; 3&rdquo; &copy; 2025 &#128075;&lt;/p&gt;',
  },
  output: { label: 'Decoded text', filename: 'decoded.txt' },
})
