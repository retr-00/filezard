// Text ↔ bytes, and the byte encodings behind the encoder tools: Base64, Base32,
// and text written as numbers in base 2, 8, 10 or 16 (hex, binary, octal and
// ASCII codes). DOM-free: TextEncoder/TextDecoder exist in browsers and in Node.
import { preset } from '../util.js'
import { formatCount, plural } from '../text/spec-utils.js'

// ── Text encodings ────────────────────────────────────────────────────────

export const CHARSETS = [
  { value: 'utf-8', label: 'UTF-8 (standard)' },
  { value: 'utf-16le', label: 'UTF-16 little-endian' },
  { value: 'utf-16be', label: 'UTF-16 big-endian' },
  { value: 'latin1', label: 'Latin-1 (ISO-8859-1)' },
]

const utf8Encoder = new TextEncoder()
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

/** "U+00E9" for a code point. */
export function uPlus(codePoint) {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`
}

/** Bytes of a text in one of CHARSETS. Throws a plain-words error for characters Latin-1 cannot hold. */
export function textToBytes(text, charset = 'utf-8') {
  if (charset === 'utf-8') return utf8Encoder.encode(text)
  if (charset === 'latin1') {
    const out = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      if (code > 0xff) {
        const cp = text.codePointAt(i)
        throw new Error(`Latin-1 has no byte for “${String.fromCodePoint(cp)}” (${uPlus(cp)}). Choose UTF-8 instead.`)
      }
      out[i] = code
    }
    return out
  }
  if (charset === 'utf-16le' || charset === 'utf-16be') {
    const le = charset === 'utf-16le'
    const out = new Uint8Array(text.length * 2)
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      out[2 * i + (le ? 0 : 1)] = code & 0xff
      out[2 * i + (le ? 1 : 0)] = code >> 8
    }
    return out
  }
  throw new Error(`Unknown text encoding “${charset}”.`)
}

function fromCharCodes(codes) {
  let text = ''
  for (let i = 0; i < codes.length; i += 8192) text += String.fromCharCode(...codes.slice(i, i + 8192))
  return text
}

/**
 * Text from bytes. Returns { text, valid }: valid is false when the bytes are not
 * well-formed in that encoding (bad UTF-8 becomes U+FFFD). A byte order mark is kept.
 */
export function bytesToText(bytes, charset = 'utf-8') {
  if (charset === 'utf-8') {
    try {
      return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), valid: true }
    } catch {
      return { text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), valid: false }
    }
  }
  if (charset === 'latin1') return { text: fromCharCodes(bytes), valid: true }
  if (charset === 'utf-16le' || charset === 'utf-16be') {
    const le = charset === 'utf-16le'
    const units = new Uint16Array(bytes.length >> 1)
    for (let i = 0; i < units.length; i++) {
      units[i] = le ? bytes[2 * i] | (bytes[2 * i + 1] << 8) : (bytes[2 * i] << 8) | bytes[2 * i + 1]
    }
    let text = fromCharCodes(units)
    const odd = bytes.length % 2 === 1
    if (odd) text += '\uFFFD'
    return { text, valid: !odd && !LONE_SURROGATE.test(text) }
  }
  throw new Error(`Unknown text encoding “${charset}”.`)
}

/** Bytes as "48 65 6C" (for showing binary data). */
export function bytesToHex(bytes, separator = ' ') {
  return Array.from(bytes, b => b.toString(16).toUpperCase().padStart(2, '0')).join(separator)
}

// A few common file signatures, so decoded binary data can be named.
const SIGNATURES = [
  [[0x89, 0x50, 0x4e, 0x47], 'a PNG image'],
  [[0xff, 0xd8, 0xff], 'a JPEG image'],
  [[0x47, 0x49, 0x46, 0x38], 'a GIF image'],
  [[0x25, 0x50, 0x44, 0x46], 'a PDF document'],
  [[0x50, 0x4b, 0x03, 0x04], 'a ZIP archive (or a Word, Excel or PowerPoint file)'],
  [[0x1f, 0x8b], 'gzip-compressed data'],
  [[0x00, 0x61, 0x73, 0x6d], 'a WebAssembly module'],
  [[0x49, 0x44, 0x33], 'an MP3 audio file'],
]

/** "a PNG image" when the bytes start with a known signature, else ''. */
export function sniffFileType(bytes) {
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    const kind = String.fromCharCode(...bytes.slice(8, 12))
    if (kind === 'WEBP') return 'a WebP image'
    if (kind === 'WAVE') return 'a WAV audio file'
  }
  for (const [sig, name] of SIGNATURES) if (sig.every((b, i) => bytes[i] === b)) return name
  return ''
}

// ── Base64 ────────────────────────────────────────────────────────────────

const B64_STANDARD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const B64_VALUES = new Int8Array(128).fill(-1)
for (let i = 0; i < 64; i++) {
  B64_VALUES[B64_STANDARD.charCodeAt(i)] = i
  B64_VALUES[B64_URL.charCodeAt(i)] = i
}

/** Base64 (RFC 4648) of bytes; urlSafe uses - and _ instead of + and /. */
export function bytesToBase64(bytes, { urlSafe = false, padding = true } = {}) {
  const abc = urlSafe ? B64_URL : B64_STANDARD
  const parts = []
  let chunk = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    chunk += abc[(n >> 18) & 63] + abc[(n >> 12) & 63]
    chunk += i + 1 < bytes.length ? abc[(n >> 6) & 63] : padding ? '=' : ''
    chunk += i + 2 < bytes.length ? abc[n & 63] : padding ? '=' : ''
    if (chunk.length >= 16384) { parts.push(chunk); chunk = '' }
  }
  parts.push(chunk)
  return parts.join('')
}

/** Describes a character for error messages, including invisible ones. */
function describeChar(ch) {
  const cp = ch.codePointAt(0)
  return cp < 0x21 || (cp >= 0x7f && cp <= 0xa0) ? uPlus(cp) : `“${ch}” (${uPlus(cp)})`
}

/**
 * Bytes from Base64. Accepts both alphabets, spaces and line breaks, missing
 * padding and a data: URI prefix. Throws a plain-words error for anything else.
 */
export function base64ToBytes(input) {
  let text = input.trim().replace(/^data:[^,]*?;base64,/i, '')
  text = text.replace(/[\s]+/g, '')
  let end = text.length
  while (end > 0 && text[end - 1] === '=') end--
  if (text.length - end > 2) throw new Error('There is too much “=” padding at the end.')
  const body = text.slice(0, end)
  const bad = /[^A-Za-z0-9+/_-]/.exec(body)
  if (bad) {
    const ch = String.fromCodePoint(body.codePointAt(bad.index))
    if (ch === '=') throw new Error('“=” padding can only come at the very end.')
    throw new Error(`Base64 cannot contain ${describeChar(ch)} (character ${formatCount(bad.index + 1)}, not counting spaces).`)
  }
  if (body.length % 4 === 1) throw new Error('This is not complete Base64: it has one character too many or too few.')
  const out = new Uint8Array(Math.floor((body.length * 3) / 4))
  let buffer = 0
  let bits = 0
  let o = 0
  for (let i = 0; i < body.length; i++) {
    const value = B64_VALUES[body.charCodeAt(i)]
    buffer = (buffer << 6) | value
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (buffer >> bits) & 0xff
    }
    buffer &= (1 << bits) - 1
  }
  return out
}

// ── Base32 ────────────────────────────────────────────────────────────────

export const BASE32_ALPHABETS = {
  rfc4648: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',
  hex: '0123456789ABCDEFGHIJKLMNOPQRSTUV',
  crockford: '0123456789ABCDEFGHJKMNPQRSTVWXYZ',
}

/** Base32 of bytes: RFC 4648 (rfc4648), its "extended hex" alphabet (hex) or Crockford's. */
export function bytesToBase32(bytes, { variant = 'rfc4648', padding = true } = {}) {
  const abc = BASE32_ALPHABETS[variant]
  if (!abc) throw new Error(`Unknown Base32 alphabet “${variant}”.`)
  let out = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += abc[(buffer >> bits) & 31]
    }
    buffer &= (1 << bits) - 1
  }
  if (bits > 0) out += abc[(buffer << (5 - bits)) & 31]
  if (padding && variant !== 'crockford') while (out.length % 8) out += '='
  return out
}

/**
 * Bytes from Base32. Case, spaces and missing padding are ignored; Crockford's
 * alphabet also reads O as 0, I and L as 1, and ignores hyphens.
 */
export function base32ToBytes(input, { variant = 'rfc4648' } = {}) {
  const abc = BASE32_ALPHABETS[variant]
  if (!abc) throw new Error(`Unknown Base32 alphabet “${variant}”.`)
  let text = input.replace(/\s+/g, '').toUpperCase()
  if (variant === 'crockford') text = text.replace(/-/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  text = text.replace(/=+$/, '')
  for (let i = 0; i < text.length; i++) {
    if (abc.includes(text[i])) continue
    const ch = String.fromCodePoint(text.codePointAt(i))
    if (ch === '=') throw new Error('“=” padding can only come at the very end.')
    throw new Error(`This Base32 alphabet has no ${describeChar(ch)} (character ${formatCount(i + 1)}, not counting spaces).`)
  }
  if ([1, 3, 6].includes(text.length % 8)) throw new Error('This is not complete Base32: its length does not fit whole bytes.')
  const out = new Uint8Array(Math.floor((text.length * 5) / 8))
  let buffer = 0
  let bits = 0
  let o = 0
  for (let i = 0; i < text.length; i++) {
    const value = abc.indexOf(text[i])
    buffer = (buffer << 5) | value
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out[o++] = (buffer >> bits) & 0xff
    }
    buffer &= (1 << bits) - 1
  }
  return out
}

// ── Shared pieces of the Base64 and Base32 tools ──────────────────────────

const DIRECTION = (encodeLabel, decodeLabel) => ({
  key: 'mode', label: 'Direction', type: 'select', default: 'encode',
  choices: [{ value: 'encode', label: encodeLabel }, { value: 'decode', label: decodeLabel }],
})
const isEncode = v => v.mode === 'encode'
const isDecode = v => v.mode === 'decode'

/** Inserts a line break every `width` characters. */
export function wrapLines(text, width) {
  if (!width || text.length <= width) return text
  const lines = []
  for (let i = 0; i < text.length; i += width) lines.push(text.slice(i, i + width))
  return lines.join('\n')
}

/** Runs fn on the whole input, or on each non-empty line; collects the first error with its line number. */
function perLine(input, eachLine, fn) {
  if (!eachLine) return { output: fn(input), count: 1 }
  const lines = input.split(/\r\n|\r|\n/)
  let count = 0
  const out = lines.map((line, i) => {
    if (!line.trim()) return line
    count++
    try {
      return fn(line)
    } catch (e) {
      throw new Error(`Line ${formatCount(i + 1)}: ${e.message}`)
    }
  })
  return { output: out.join('\n'), count }
}

/** Turns decoded bytes into output text, falling back to hex for binary data. */
function decodedOutput(bytes, charset, showAs) {
  if (showAs === 'hex') return { text: bytesToHex(bytes), note: '' }
  const { text, valid } = bytesToText(bytes, charset)
  if (valid) return { text, note: '' }
  const kind = sniffFileType(bytes)
  if (charset === 'utf-8' && kind) {
    return { text: bytesToHex(bytes), note: `The decoded bytes look like ${kind}, not text, so they are shown as hex.` }
  }
  return { text, note: 'Some decoded bytes are not valid text in this encoding; they are shown as \uFFFD. Try another text encoding, or show the bytes as hex.' }
}

const BYTE_STATS = (bytes, chars) => [
  { label: 'Bytes', value: formatCount(bytes) },
  { label: 'Characters', value: formatCount(chars) },
]

// ── Base64 tool ───────────────────────────────────────────────────────────

const BASE64_SAMPLE_TEXT = 'Hello, World! Grüße aus Köln 👋'

export const base64Codec = {
  input: { label: 'Text or Base64', placeholder: 'Type text to encode, or paste Base64 to decode…', sample: BASE64_SAMPLE_TEXT },
  options: [
    DIRECTION('Encode text to Base64', 'Decode Base64 to text'),
    {
      key: 'charset', label: 'Text encoding', type: 'select', default: 'utf-8', choices: CHARSETS,
      help: 'UTF-8 fits almost everything. PowerShell -EncodedCommand uses UTF-16 little-endian.',
    },
    { key: 'urlSafe', label: 'URL-safe alphabet (- and _ instead of + and /)', type: 'toggle', default: false, show: isEncode },
    { key: 'padding', label: 'End with = padding', type: 'toggle', default: true, show: isEncode },
    {
      key: 'wrap', label: 'Line length', type: 'select', default: 0, show: isEncode,
      choices: [{ value: 0, label: 'One long line' }, { value: 64, label: '64 characters (PEM)' }, { value: 76, label: '76 characters (MIME email)' }],
    },
    {
      key: 'showAs', label: 'Show the decoded bytes as', type: 'select', default: 'text', show: isDecode,
      choices: [{ value: 'text', label: 'Text' }, { value: 'hex', label: 'Hex bytes' }],
    },
    { key: 'eachLine', label: 'Treat each line separately', type: 'toggle', default: false, help: 'For lists: one value per line.' },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'base64.txt' },
  run(input, o) {
    try {
      if (o.mode === 'decode') {
        let note = ''
        let bytes = 0
        const { output } = perLine(input, o.eachLine, chunk => {
          const decoded = base64ToBytes(chunk)
          bytes += decoded.length
          const result = decodedOutput(decoded, o.charset, o.showAs)
          note ||= result.note
          return result.text
        })
        return { output, note, stats: [{ label: 'Decoded bytes', value: formatCount(bytes) }] }
      }
      let bytes = 0
      const { output } = perLine(input, o.eachLine, chunk => {
        const data = textToBytes(chunk, o.charset)
        bytes += data.length
        return wrapLines(bytesToBase64(data, { urlSafe: o.urlSafe, padding: o.padding }), Number(o.wrap) || 0)
      })
      return { output, stats: [...BYTE_STATS(bytes, [...input].length), { label: 'Base64 length', value: formatCount(output.length) }] }
    } catch (e) {
      return { output: '', error: e.message }
    }
  },
}

export const base64Decoder = preset(base64Codec, {
  fixed: { mode: 'decode' },
  input: { label: 'Base64', placeholder: 'Paste Base64 or a data: URI…', sample: 'SGVsbG8sIFdvcmxkISBHcsO8w59lIGF1cyBLw7ZsbiDwn5GL' },
  output: { label: 'Decoded text', filename: 'decoded.txt' },
})

// ── Base32 tool ───────────────────────────────────────────────────────────

export const base32Codec = {
  input: { label: 'Text or Base32', placeholder: 'Type text to encode, or paste Base32 to decode…', sample: 'Hello, World!' },
  options: [
    DIRECTION('Encode text to Base32', 'Decode Base32 to text'),
    {
      key: 'variant', label: 'Alphabet', type: 'select', default: 'rfc4648',
      choices: [
        { value: 'rfc4648', label: 'Standard (RFC 4648: A–Z, 2–7)' },
        { value: 'hex', label: 'Extended hex (RFC 4648: 0–9, A–V)' },
        { value: 'crockford', label: 'Crockford (no I, L, O or U)' },
      ],
    },
    { key: 'charset', label: 'Text encoding', type: 'select', default: 'utf-8', choices: CHARSETS },
    { key: 'padding', label: 'End with = padding', type: 'toggle', default: true, show: v => isEncode(v) && v.variant !== 'crockford' },
    {
      key: 'showAs', label: 'Show the decoded bytes as', type: 'select', default: 'text', show: isDecode,
      choices: [{ value: 'text', label: 'Text' }, { value: 'hex', label: 'Hex bytes' }],
    },
    { key: 'eachLine', label: 'Treat each line separately', type: 'toggle', default: false },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'base32.txt' },
  run(input, o) {
    try {
      if (o.mode === 'decode') {
        let note = ''
        const { output } = perLine(input, o.eachLine, chunk => {
          const result = decodedOutput(base32ToBytes(chunk, { variant: o.variant }), o.charset, o.showAs)
          note ||= result.note
          return result.text
        })
        return { output, note }
      }
      let bytes = 0
      const { output } = perLine(input, o.eachLine, chunk => {
        const data = textToBytes(chunk, o.charset)
        bytes += data.length
        return bytesToBase32(data, { variant: o.variant, padding: o.padding })
      })
      return { output, stats: BYTE_STATS(bytes, [...input].length) }
    } catch (e) {
      return { output: '', error: e.message }
    }
  },
}

// ── Text as numbers: hex, binary, octal and decimal (ASCII) codes ─────────

export const NUMBER_UNITS = [
  { value: 'utf8', label: 'UTF-8 bytes' },
  { value: 'codepoint', label: 'Unicode code points' },
  { value: 'utf16', label: 'UTF-16 code units' },
  { value: 'latin1', label: 'Latin-1 bytes' },
]
const UNIT_NAMES = { utf8: 'UTF-8 byte', latin1: 'Latin-1 byte', utf16: 'UTF-16 code unit', codepoint: 'code point' }
const UNIT_MAX = { utf8: 0xff, latin1: 0xff, utf16: 0xffff, codepoint: 0x10ffff }
const BASE_NAMES = { 2: 'binary', 8: 'octal', 10: 'decimal', 16: 'hexadecimal' }
const BASE_DIGITS = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^[0-9]+$/, 16: /^[0-9a-f]+$/i }

/** The numbers that make up a text: UTF-8 or Latin-1 bytes, UTF-16 code units or code points. */
export function textToUnits(text, unit = 'utf8') {
  if (unit === 'codepoint') return Array.from(text, ch => ch.codePointAt(0))
  if (unit === 'utf16') {
    const out = new Array(text.length)
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)
    return out
  }
  return Array.from(textToBytes(text, unit === 'latin1' ? 'latin1' : 'utf-8'))
}

/** Text from numbers of one unit. Returns { text, valid }. */
export function unitsToText(values, unit = 'utf8') {
  const max = UNIT_MAX[unit]
  for (const v of values) {
    if (v > max) throw new Error(`${formatCount(v)} is too large for a ${UNIT_NAMES[unit]} (the largest is ${formatCount(max)}).`)
  }
  if (unit === 'codepoint') {
    let valid = true
    const text = values.map(v => {
      if (v >= 0xd800 && v <= 0xdfff) { valid = false; return '\uFFFD' }
      return String.fromCodePoint(v)
    }).join('')
    return { text, valid }
  }
  if (unit === 'utf16') {
    const text = fromCharCodes(values)
    return { text, valid: !LONE_SURROGATE.test(text) }
  }
  return bytesToText(Uint8Array.from(values), unit === 'latin1' ? 'latin1' : 'utf-8')
}

/** Digits for the largest value of a unit (a UTF-8 byte is 8 binary, 3 octal or 2 hex digits); null for code points. */
export function unitWidth(base, unit) {
  return unit === 'codepoint' ? null : UNIT_MAX[unit].toString(base).length
}

const SEPARATORS = { space: ' ', none: '', comma: ', ', newline: '\n' }

/** Writes numbers in a base, optionally zero-padded, prefixed and grouped per line. */
export function formatUnits(values, { base = 16, unit = 'utf8', separator = 'space', prefix = '', uppercase = true, pad = true, perLine = 0 } = {}) {
  const width = unitWidth(base, unit)
  const tokens = values.map(v => {
    let s = v.toString(base)
    if (uppercase) s = s.toUpperCase()
    if (pad && base !== 10) {
      if (width) s = s.padStart(width, '0')
      else if (base === 2) s = s.padStart(Math.ceil(s.length / 8) * 8, '0')
      else if (base === 16) s = s.padStart(s.length + (s.length % 2), '0')
      else s = s.padStart(3, '0')
    }
    return prefix + s
  })
  const sep = SEPARATORS[separator] ?? separator
  const count = Math.max(0, Math.trunc(perLine) || 0)
  if (!count || sep === '\n') return tokens.join(sep)
  const lines = []
  for (let i = 0; i < tokens.length; i += count) lines.push(tokens.slice(i, i + count).join(sep))
  return lines.join('\n')
}

// Prefixes people paste along with the numbers (\u and U+ are left out on
// purpose: they are code points, which the Unicode tools read).
const PREFIXES = {
  2: /0b/gi,
  8: /0o|\\(?=[0-7])/gi,
  10: /&#|;/g,
  16: /0x|\\x|%/gi,
}

/**
 * Reads numbers written in a base. Separators: spaces, commas, semicolons,
 * colons, | and hyphens. A run of digits longer than one unit is split into
 * units (4865 → 48 65 for UTF-8 hex). Throws plain-words errors.
 */
export function parseUnits(text, { base = 16, unit = 'utf8' } = {}) {
  const cleaned = text.replace(PREFIXES[base], ' ')
  const tokens = cleaned.split(/[\s,;:|-]+/).filter(Boolean)
  const width = unitWidth(base, unit)
  const max = UNIT_MAX[unit]
  const values = []
  for (const token of tokens) {
    if (!BASE_DIGITS[base].test(token)) {
      const bad = [...token].find(ch => !BASE_DIGITS[base].test(ch))
      throw new Error(`“${token}” is not a ${BASE_NAMES[base]} number (it contains “${bad}”).`)
    }
    let pieces = [token]
    if (width && token.length > width) {
      if (token.length % width !== 0) {
        throw new Error(`“${token.length > 24 ? `${token.slice(0, 24)}…` : token}” has ${formatCount(token.length)} digits, which do not split into ${UNIT_NAMES[unit]}s of ${width} digits. Separate the numbers with spaces.`)
      }
      pieces = []
      for (let i = 0; i < token.length; i += width) pieces.push(token.slice(i, i + width))
    }
    for (const piece of pieces) {
      const digits = piece.replace(/^0+(?=.)/, '')
      const value = digits.length > 24 ? Infinity : parseInt(digits, base)
      if (!(value <= max)) {
        throw new Error(`${piece.length > 24 ? `${piece.slice(0, 24)}…` : piece} is too large for a ${UNIT_NAMES[unit]} (the largest is ${max.toString(base).toUpperCase()} in ${BASE_NAMES[base]}).`)
      }
      values.push(value)
    }
  }
  return values
}

const PREFIX_VALUES = { none: '', '0x': '0x', '\\x': '\\x', '%': '%', '0b': '0b', '0o': '0o', '\\': '\\' }

export const textNumbers = {
  input: { label: 'Text or numbers', placeholder: 'Type text to convert, or paste numbers to turn back into text…', sample: 'Hello, World! 👋' },
  options: [
    DIRECTION('Text to numbers', 'Numbers to text'),
    {
      key: 'base', label: 'Number system', type: 'select', default: 16,
      choices: [{ value: 2, label: 'Binary (base 2)' }, { value: 8, label: 'Octal (base 8)' }, { value: 10, label: 'Decimal (base 10)' }, { value: 16, label: 'Hexadecimal (base 16)' }],
    },
    {
      key: 'unit', label: 'Each number is one', type: 'select', default: 'utf8', choices: NUMBER_UNITS,
      help: 'UTF-8 bytes are what files and web pages store. Code points give one number per character.',
    },
    {
      key: 'separator', label: 'Between numbers', type: 'select', default: 'space', show: isEncode,
      choices: [{ value: 'space', label: 'Space' }, { value: 'none', label: 'Nothing' }, { value: 'comma', label: 'Comma' }, { value: 'newline', label: 'New line' }],
    },
    {
      key: 'hexPrefix', label: 'Prefix', type: 'select', default: 'none', show: v => isEncode(v) && v.base === 16,
      choices: [{ value: 'none', label: 'None' }, { value: '0x', label: '0x (0x48)' }, { value: '\\x', label: '\\x (\\x48)' }, { value: '%', label: '% (%48, as in URLs)' }],
    },
    {
      key: 'binPrefix', label: 'Prefix', type: 'select', default: 'none', show: v => isEncode(v) && v.base === 2,
      choices: [{ value: 'none', label: 'None' }, { value: '0b', label: '0b (0b01001000)' }],
    },
    {
      key: 'octPrefix', label: 'Prefix', type: 'select', default: 'none', show: v => isEncode(v) && v.base === 8,
      choices: [{ value: 'none', label: 'None' }, { value: '0o', label: '0o (0o110)' }, { value: '\\', label: '\\ (\\110, as in C strings)' }],
    },
    { key: 'uppercase', label: 'Capital letters (A–F)', type: 'toggle', default: true, show: v => isEncode(v) && v.base === 16 },
    { key: 'pad', label: 'Pad with zeros to a fixed width', type: 'toggle', default: true, show: v => isEncode(v) && v.base !== 10 },
    { key: 'perLine', label: 'Numbers per line', type: 'number', default: 0, min: 0, max: 4096, step: 1, help: '0 keeps everything on one line.', show: isEncode },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'converted.txt' },
  run(input, o) {
    const base = Number(o.base)
    try {
      if (o.mode === 'decode') {
        const values = parseUnits(input, { base, unit: o.unit })
        if (!values.length) return { output: '', note: `Paste ${BASE_NAMES[base]} numbers separated by spaces or commas.` }
        const { text, valid } = unitsToText(values, o.unit)
        return {
          output: text,
          note: valid ? '' : o.unit === 'utf8'
            ? 'Some bytes are not valid UTF-8 and are shown as \uFFFD. If the numbers are character codes, choose “Unicode code points”.'
            : 'Some numbers are broken surrogate halves and are shown as \uFFFD.',
          stats: [{ label: 'Numbers read', value: formatCount(values.length) }, { label: 'Characters', value: formatCount([...text].length) }],
        }
      }
      const values = textToUnits(input, o.unit)
      const prefix = PREFIX_VALUES[base === 16 ? o.hexPrefix : base === 2 ? o.binPrefix : base === 8 ? o.octPrefix : 'none'] || ''
      const output = formatUnits(values, { base, unit: o.unit, separator: o.separator, prefix, uppercase: o.uppercase, pad: o.pad, perLine: o.perLine })
      const nonAscii = [...input].filter(ch => ch.codePointAt(0) > 127).length
      let note = ''
      if (o.ascii && nonAscii) {
        const how = o.unit === 'codepoint'
          ? (nonAscii === 1 ? 'its Unicode code point' : 'their Unicode code points')
          : NUMBER_UNITS.find(u => u.value === o.unit).label
        note = `${plural(nonAscii, 'character')} outside ASCII (codes above 127) ${nonAscii === 1 ? 'is' : 'are'} shown as ${how}.`
      }
      return {
        output,
        note,
        stats: [{ label: 'Characters', value: formatCount([...input].length) }, { label: 'Numbers', value: formatCount(values.length) }],
      }
    } catch (e) {
      return { output: '', error: e.message }
    }
  },
}

const TEXT_SAMPLE = 'Hello, World! 👋'

export const hexEncoder = preset(textNumbers, {
  fixed: { mode: 'encode', base: 16 },
  input: { label: 'Text', placeholder: 'Type or paste text to turn into hex…', sample: TEXT_SAMPLE },
  output: { label: 'Hex', filename: 'hex.txt' },
})

export const hexDecoder = preset(textNumbers, {
  fixed: { mode: 'decode', base: 16 },
  input: { label: 'Hex', placeholder: 'Paste hex such as 48 65 6C 6C 6F, 0x48 0x65 or 48656C6C6F…', sample: '48 65 6C 6C 6F 2C 20 57 6F 72 6C 64 21 20 F0 9F 91 8B' },
  output: { label: 'Text', filename: 'decoded.txt' },
})

export const binaryConverter = preset(textNumbers, {
  fixed: { base: 2 },
  input: { label: 'Text or binary', placeholder: 'Type text to turn into binary, or paste binary such as 01001000 01101001…', sample: 'Hi there!', sampleOptions: { mode: 'encode' } },
})

export const octalConverter = preset(textNumbers, {
  fixed: { base: 8 },
  input: { label: 'Text or octal', placeholder: 'Type text to turn into octal, or paste octal such as 110 151…', sample: 'Hi there!', sampleOptions: { mode: 'encode' } },
})

export const asciiConverter = preset(textNumbers, {
  fixed: { base: 10, ascii: true },
  defaults: { unit: 'codepoint' },
  input: { label: 'Text or codes', placeholder: 'Type text to see its ASCII codes, or paste codes such as 72 105…', sample: 'Hello, World!', sampleOptions: { mode: 'encode' } },
})
