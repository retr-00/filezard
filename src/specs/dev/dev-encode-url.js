// URL tools: percent-encoding (encodeURIComponent, encodeURI and form encoding),
// a forgiving decoder that lists query parameters, and a slug generator.
import { preset } from '../util.js'
import { formatCount, plural, mapLines, splitLines } from '../text/spec-utils.js'
import { removeAccents } from '../text/case.js'
import { bytesToText } from './dev-encode-bytes.js'

const utf8Encoder = new TextEncoder()
const hexEscape = ch => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`

/** Replaces broken surrogate halves with U+FFFD, so encoding cannot throw. */
export function toWellFormed(text) {
  return text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')
}

/**
 * Percent-encodes text.
 *   scope 'component'  for one query value or path segment (encodeURIComponent)
 *         'uri'        for a whole address: keeps : / ? # & = and the other URL characters (encodeURI)
 *         'form'       form and query-string data: spaces become +, as browsers send forms
 *   strict  (component) also encode ! ' ( ) *, which RFC 3986 reserves
 */
export function percentEncode(text, { scope = 'component', strict = false } = {}) {
  const safe = toWellFormed(text)
  if (scope === 'uri') return encodeURI(safe)
  if (scope === 'form') {
    let out = ''
    for (const byte of utf8Encoder.encode(safe)) {
      const keep = (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a) ||
        byte === 0x2a || byte === 0x2d || byte === 0x2e || byte === 0x5f
      out += byte === 0x20 ? '+' : keep ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
    }
    return out
  }
  const out = encodeURIComponent(safe)
  return strict ? out.replace(/[!'()*]/g, hexEscape) : out
}

/**
 * Decodes %XX sequences (as UTF-8) without ever throwing.
 * Returns { text, stray, badBytes }: stray counts "%" signs not followed by two hex
 * digits (left as written); badBytes counts encoded byte runs that were not valid UTF-8.
 */
export function percentDecode(text, { plusAsSpace = false } = {}) {
  const source = plusAsSpace ? text.replace(/\+/g, ' ') : text
  let badBytes = 0
  const out = source.replace(/(?:%[0-9A-Fa-f]{2})+/g, run => {
    const bytes = new Uint8Array(run.length / 3)
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(run.slice(i * 3 + 1, i * 3 + 3), 16)
    const decoded = bytesToText(bytes)
    if (!decoded.valid) badBytes++
    return decoded.text
  })
  const stray = (source.match(/%(?![0-9A-Fa-f]{2})/g) || []).length
  return { text: out, stray, badBytes }
}

/** Query parameters of a URL, a "?a=1&b=2" string or a bare "a=1&b=2" string, decoded. [] when there are none. */
export function queryParameters(input) {
  const text = input.trim()
  if (!text || /\s/.test(text)) return []
  let query = ''
  try {
    query = new URL(text).search
  } catch {
    if (text.includes('?')) query = text.slice(text.indexOf('?'))
    else if (/^[^=&]+=[^&]*(?:&[^=&]+=[^&]*)*$/.test(text)) query = text
  }
  query = query.replace(/#.*$/, '')
  if (!query || query === '?') return []
  return [...new URLSearchParams(query)]
}

const isEncode = v => v.mode === 'encode'

export const urlCodec = {
  input: {
    label: 'Text or URL',
    placeholder: 'Type text to encode, or paste an encoded URL to decode…',
    sample: 'Crème brûlée & coffee? 50% off / today only',
  },
  options: [
    {
      key: 'mode', label: 'Direction', type: 'select', default: 'encode',
      choices: [{ value: 'encode', label: 'Encode' }, { value: 'decode', label: 'Decode' }],
    },
    {
      key: 'scope', label: 'Encode for', type: 'select', default: 'component', show: isEncode,
      choices: [
        { value: 'component', label: 'A query value or path part (encodeURIComponent)' },
        { value: 'uri', label: 'A whole URL, keeping : / ? & = (encodeURI)' },
        { value: 'form', label: 'Form data, spaces as + (x-www-form-urlencoded)' },
      ],
    },
    { key: 'strict', label: 'Also encode ! \' ( ) * (strict RFC 3986)', type: 'toggle', default: false, show: v => isEncode(v) && v.scope === 'component' },
    {
      key: 'plusAsSpace', label: 'Read + as a space', type: 'toggle', default: true, show: v => v.mode === 'decode',
      help: 'Right for query strings and form data. Turn off for paths, where + is a plus sign.',
    },
    { key: 'eachLine', label: 'Keep line breaks (treat each line separately)', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'url.txt' },
  run(input, o) {
    const apply = fn => (o.eachLine ? mapLines(input, fn) : fn(input))
    if (o.mode === 'decode') {
      let stray = 0
      let badBytes = 0
      const output = apply(line => {
        const result = percentDecode(line, o)
        stray += result.stray
        badBytes += result.badBytes
        return result.text
      })
      const notes = []
      if (stray) notes.push(`${plural(stray, '“%” sign')} not followed by two hex digits ${stray === 1 ? 'was' : 'were'} left as written.`)
      if (badBytes) notes.push('Some encoded bytes are not valid UTF-8 and are shown as \uFFFD.')
      const params = queryParameters(input)
      return {
        output,
        note: notes.join(' '),
        stats: params.length ? [{ label: 'Query parameters', value: formatCount(params.length) }] : [],
        table: params.length ? { columns: ['Parameter', 'Value'], rows: params.map(([k, v]) => [k, v]) } : undefined,
      }
    }
    const output = apply(line => percentEncode(line, o))
    return { output, stats: [{ label: 'Length before', value: formatCount(input.length) }, { label: 'Length after', value: formatCount(output.length) }] }
  },
}

export const urlDecoder = preset(urlCodec, {
  fixed: { mode: 'decode' },
  input: {
    label: 'Encoded URL or text',
    placeholder: 'Paste text with %20-style codes, or a whole URL…',
    sample: 'https://example.com/search?q=cr%C3%A8me+br%C3%BBl%C3%A9e&tags=dessert%2Cfrench&page=2',
  },
  output: { label: 'Decoded text', filename: 'decoded.txt' },
})

// ── Slugs ─────────────────────────────────────────────────────────────────

// Simple, widely used romanisations, written out letter by letter.
const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g', ў: 'u', ђ: 'dj', ј: 'j',
  љ: 'lj', њ: 'nj', ћ: 'c', џ: 'dz', ѓ: 'gj', ќ: 'kj', ѕ: 'dz',
}
const GREEK = {
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x',
  ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o',
}

function mapLetters(text, table) {
  let out = ''
  for (const ch of text) {
    const lower = ch.toLowerCase()
    const mapped = table[lower]
    if (mapped === undefined) out += ch
    else out += ch !== lower && mapped ? mapped[0].toUpperCase() + mapped.slice(1) : mapped
  }
  return out
}

/** Latin, Cyrillic and Greek letters to plain ASCII: "Crème" → "Creme", "Привет" → "Privet", "Αθήνα" → "Athina". */
export function transliterate(text) {
  return mapLetters(removeAccents(mapLetters(text, CYRILLIC)), GREEK)
}

const STOP_WORDS = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'is', 'are'])

/**
 * A URL slug from a title.
 *   separator  '-' or '_'
 *   ascii      transliterate and drop anything that is still not a-z or 0-9
 *   lowercase, stopWords (drop a, the, of…), ampersand (& → and)
 *   maxLength  cut at a word boundary when possible ('' or 0 for no limit)
 */
export function slugify(text, { separator = '-', ascii = true, lowercase = true, stopWords = false, ampersand = true, maxLength = '' } = {}) {
  let s = ampersand ? text.replace(/&/g, ' and ') : text
  s = s.replace(/(?<=[\p{L}\p{N}])['’](?=[\p{L}\p{N}])/gu, '')
  if (ascii) s = transliterate(s)
  if (lowercase) s = s.toLowerCase()
  let words = s.split(ascii ? /[^A-Za-z0-9]+/ : /[^\p{L}\p{N}\p{M}]+/u).filter(Boolean)
  if (stopWords) {
    const kept = words.filter(w => !STOP_WORDS.has(w.toLowerCase()))
    if (kept.length) words = kept
  }
  let slug = words.join(separator)
  const max = Number(maxLength)
  if (max > 0 && [...slug].length > max) {
    const chars = [...slug]
    let cut = chars.slice(0, max).join('')
    const next = chars[max]
    if (next !== separator) {
      const at = cut.lastIndexOf(separator)
      if (at > 0) cut = cut.slice(0, at)
    }
    while (cut.endsWith(separator)) cut = cut.slice(0, -separator.length)
    slug = cut
  }
  return slug
}

export const slugGenerator = {
  input: {
    label: 'Titles',
    placeholder: 'Type a title, or paste one title per line…',
    sample: 'How to Make Crème Brûlée at Home\n10 Tips & Tricks for Faster Pages!\nПривет, мир\nThe Lord of the Rings: Don’t Panic',
  },
  options: [
    {
      key: 'separator', label: 'Word separator', type: 'select', default: '-',
      choices: [{ value: '-', label: 'Hyphen (my-page-title)' }, { value: '_', label: 'Underscore (my_page_title)' }],
    },
    {
      key: 'letters', label: 'Letters', type: 'select', default: 'ascii',
      choices: [
        { value: 'ascii', label: 'Plain a–z and 0–9 (é → e, ж → zh)' },
        { value: 'unicode', label: 'Keep accents and other alphabets' },
      ],
    },
    { key: 'maxLength', label: 'Maximum length', type: 'number', default: '', min: 1, max: 500, step: 1, help: 'Leave blank for no limit. Words are not cut in half.' },
    { key: 'lowercase', label: 'Lowercase', type: 'toggle', default: true },
    { key: 'ampersand', label: 'Write & as “and”', type: 'toggle', default: true },
    { key: 'stopWords', label: 'Leave out short words (a, the, of, and…)', type: 'toggle', default: false },
    { key: 'eachLine', label: 'One slug per line', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'Slugs', filename: 'slugs.txt' },
  run(input, o) {
    const options = { ...o, ascii: o.letters === 'ascii' }
    const { lines, eol, trailing } = o.eachLine ? splitLines(input) : { lines: [input], eol: '\n', trailing: false }
    const slugs = lines.map(line => (line.trim() ? slugify(line, options) : ''))
    const empty = lines.filter((line, i) => line.trim() && !slugs[i]).length
    return {
      output: slugs.join(eol) + (trailing ? eol : ''),
      note: empty
        ? `${plural(empty, 'line')} had no letters or digits left${options.ascii ? '; choose “Keep accents and other alphabets” for scripts such as Chinese or Arabic' : ''}.`
        : '',
      stats: [{ label: 'Slugs', value: formatCount(slugs.filter(Boolean).length) }],
    }
  },
}
