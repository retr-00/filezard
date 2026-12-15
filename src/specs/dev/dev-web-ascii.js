// ASCII table (0–127) and the Latin-1 range (128–255), generated from the code points.
// Names of control characters, punctuation and Latin-1 symbols are listed here;
// accented letters are named from their Unicode decomposition.

const CONTROL = [
  ['NUL', 'Null'], ['SOH', 'Start of heading'], ['STX', 'Start of text'], ['ETX', 'End of text'], ['EOT', 'End of transmission'],
  ['ENQ', 'Enquiry'], ['ACK', 'Acknowledge'], ['BEL', 'Bell'], ['BS', 'Backspace'], ['HT', 'Horizontal tab'], ['LF', 'Line feed (new line)'],
  ['VT', 'Vertical tab'], ['FF', 'Form feed'], ['CR', 'Carriage return'], ['SO', 'Shift out'], ['SI', 'Shift in'], ['DLE', 'Data link escape'],
  ['DC1', 'Device control 1 (XON)'], ['DC2', 'Device control 2'], ['DC3', 'Device control 3 (XOFF)'], ['DC4', 'Device control 4'],
  ['NAK', 'Negative acknowledge'], ['SYN', 'Synchronous idle'], ['ETB', 'End of transmission block'], ['CAN', 'Cancel'], ['EM', 'End of medium'],
  ['SUB', 'Substitute'], ['ESC', 'Escape'], ['FS', 'File separator'], ['GS', 'Group separator'], ['RS', 'Record separator'], ['US', 'Unit separator'],
]

const ESCAPES = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 27: '\\e' }

const PUNCTUATION = {
  32: 'Space', 33: 'Exclamation mark', 34: 'Quotation mark', 35: 'Number sign (hash)', 36: 'Dollar sign', 37: 'Percent sign', 38: 'Ampersand',
  39: 'Apostrophe', 40: 'Left parenthesis', 41: 'Right parenthesis', 42: 'Asterisk', 43: 'Plus sign', 44: 'Comma', 45: 'Hyphen-minus',
  46: 'Full stop (period)', 47: 'Slash', 58: 'Colon', 59: 'Semicolon', 60: 'Less-than sign', 61: 'Equals sign', 62: 'Greater-than sign',
  63: 'Question mark', 64: 'At sign', 91: 'Left square bracket', 92: 'Backslash', 93: 'Right square bracket', 94: 'Caret (circumflex)',
  95: 'Underscore (low line)', 96: 'Grave accent (backtick)', 123: 'Left curly bracket', 124: 'Vertical bar (pipe)', 125: 'Right curly bracket',
  126: 'Tilde', 127: 'Delete',
}

// Latin-1 symbols 160–191 and the letters that do not decompose.
const LATIN1 = {
  160: 'No-break space', 161: 'Inverted exclamation mark', 162: 'Cent sign', 163: 'Pound sign', 164: 'Currency sign', 165: 'Yen sign',
  166: 'Broken bar', 167: 'Section sign', 168: 'Diaeresis', 169: 'Copyright sign', 170: 'Feminine ordinal indicator',
  171: 'Left-pointing double angle quotation mark', 172: 'Not sign', 173: 'Soft hyphen', 174: 'Registered sign', 175: 'Macron',
  176: 'Degree sign', 177: 'Plus-minus sign', 178: 'Superscript two', 179: 'Superscript three', 180: 'Acute accent', 181: 'Micro sign',
  182: 'Pilcrow (paragraph) sign', 183: 'Middle dot', 184: 'Cedilla', 185: 'Superscript one', 186: 'Masculine ordinal indicator',
  187: 'Right-pointing double angle quotation mark', 188: 'One quarter', 189: 'One half', 190: 'Three quarters', 191: 'Inverted question mark',
  198: 'Latin capital letter AE', 208: 'Latin capital letter Eth', 215: 'Multiplication sign', 216: 'Latin capital letter O with stroke',
  222: 'Latin capital letter Thorn', 223: 'Latin small letter sharp s', 230: 'Latin small letter ae', 240: 'Latin small letter eth',
  247: 'Division sign', 248: 'Latin small letter o with stroke', 254: 'Latin small letter thorn',
}

const MARKS = { '\u0300': 'grave', '\u0301': 'acute', '\u0302': 'circumflex', '\u0303': 'tilde', '\u0308': 'diaeresis', '\u030A': 'ring above', '\u0327': 'cedilla' }

// HTML 4 named entities for 160–255, in order.
const LATIN1_ENTITIES = ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot ' +
  'cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ' +
  'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil ' +
  'egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml').split(' ')
const ASCII_ENTITIES = { 34: 'quot', 38: 'amp', 39: 'apos', 60: 'lt', 62: 'gt' }

function letterName(code) {
  const ch = String.fromCharCode(code)
  const [base, mark] = ch.normalize('NFD')
  const upper = base === base.toUpperCase()
  if (mark && MARKS[mark]) return `Latin ${upper ? 'capital' : 'small'} letter ${base.toUpperCase()} with ${MARKS[mark]}`
  return `Latin ${upper ? 'capital' : 'small'} letter ${base.toUpperCase()}`
}

/** Name of a code point from 0 to 255. */
export function charName(code) {
  if (code < 32) return CONTROL[code][1]
  if (PUNCTUATION[code]) return PUNCTUATION[code]
  if (code >= 48 && code <= 57) return `Digit ${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][code - 48]}`
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return letterName(code)
  if (code >= 128 && code < 160) return 'C1 control character'
  if (LATIN1[code]) return LATIN1[code]
  return letterName(code)
}

const pad = (text, length) => text.padStart(length, '0')
const windows1252 = (() => {
  try { return new TextDecoder('windows-1252') } catch { return null }
})()

/** One row of the table. */
export function asciiRow(code) {
  const visible = code > 32 && code !== 127 && !(code >= 128 && code < 160) && code !== 173 && code !== 160
  const cp1252 = code >= 128 && code < 160 && windows1252 ? windows1252.decode(Uint8Array.of(code)) : ''
  return {
    code,
    dec: String(code),
    hex: pad(code.toString(16).toUpperCase(), 2),
    oct: pad(code.toString(8), 3),
    bin: pad(code.toString(2), 8),
    char: code === 32 ? '(space)' : visible ? String.fromCharCode(code) : code < 32 ? CONTROL[code][0] : ({ 127: 'DEL', 160: 'NBSP', 173: 'SHY' })[code] || '',
    name: charName(code),
    html: ASCII_ENTITIES[code] ? `&${ASCII_ENTITIES[code]};` : code >= 160 ? `&${LATIN1_ENTITIES[code - 160]};` : `&#${code};`,
    escape: ESCAPES[code] || (code < 32 || code === 127 ? `^${String.fromCharCode(code === 127 ? 63 : code + 64)}` : ''),
    url: code < 128 && /[A-Za-z0-9\-._~]/.test(String.fromCharCode(code)) ? String.fromCharCode(code) : `%${pad(code.toString(16).toUpperCase(), 2)}`,
    windows1252: cp1252 && cp1252.charCodeAt(0) >= 0xa0 ? cp1252 : '',
    group: code < 32 || code === 127 ? 'control' : code < 128 ? 'printable' : 'extended',
  }
}

export const ASCII_ROWS = Array.from({ length: 256 }, (_, code) => asciiRow(code))

/** Code points a query names exactly: "65", "0x41", "41h", "x41", "%41", "\\n", "^J", "A", "LF", "€" (Windows-1252). */
export function exactCodes(query) {
  const q = query.trim()
  const out = []
  if (/^\d{1,3}$/.test(q) && Number(q) < 256) out.push(q)
  const hex = /^(?:0x|x|\\x|u\+|%)?([0-9a-f]{1,2})h?$/i.exec(q)
  if (hex && /[xh+%]/i.test(q)) out.push(String(parseInt(hex[1], 16)))
  if (/^0[0-7]{2,3}$/.test(q)) out.push(String(parseInt(q, 8)))
  if (/^[01]{8}$/.test(q)) out.push(String(parseInt(q, 2)))
  for (const row of ASCII_ROWS) {
    if (q.length === 1 && (row.char === q || row.windows1252 === q)) out.push(row.dec)
    if (row.escape && row.escape.toLowerCase() === q.toLowerCase()) out.push(row.dec)
    if (row.code < 32 && CONTROL[row.code][0].toLowerCase() === q.toLowerCase()) out.push(row.dec)
    if (row.html.toLowerCase() === q.toLowerCase()) out.push(row.dec)
  }
  return out
}

export const reference = {
  title: 'ASCII table',
  searchLabel: 'Search by character, number or name',
  placeholder: 'A, 65, 0x41, \\n, tab, &amp;…',
  key: 'dec',
  layout: 'table',
  columns: [
    { key: 'dec', label: 'Dec' }, { key: 'hex', label: 'Hex' }, { key: 'oct', label: 'Oct' }, { key: 'bin', label: 'Binary' },
    { key: 'char', label: 'Char', copy: true }, { key: 'name', label: 'Name' }, { key: 'html', label: 'HTML' }, { key: 'escape', label: 'Escape' },
    { key: 'url', label: 'URL' }, { key: 'windows1252', label: 'Windows-1252' },
  ],
  primary: 'char',
  secondary: 'name',
  fields: ['dec', 'hex', 'char', 'name', 'html', 'escape'],
  exact: exactCodes,
  groups: [{ value: 'control', label: 'Control characters' }, { value: 'printable', label: 'Printable (32–126)' }, { value: 'extended', label: 'Latin-1 (128–255)' }],
  items: ASCII_ROWS,
  note: 'ASCII covers 0–127. Codes 128–255 are shown as ISO-8859-1 (Latin-1), which matches the first 256 Unicode characters; Windows-1252 uses 128–159 for printable characters instead, shown in the last column.',
}
