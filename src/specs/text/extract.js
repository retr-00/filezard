// Extractors: pull URLs, email addresses, hashtags, mentions, numbers or phone
// numbers out of text. One spec; each page is a preset with `what` fixed.
import { preset, formatCount } from './spec-utils.js'

// ── URLs ──────────────────────────────────────────────────────────────────

const URL_CANDIDATE = /\b(?:(?:https?|ftp):\/\/|www\.)[^\s<>"`]+/giu

const OPENER = { ')': '(', ']': '[', '}': '{' }

/** Drops punctuation that ends a sentence, and closing brackets that were not opened inside the URL. One pass from the end. */
function trimUrl(url) {
  const count = { '(': 0, ')': 0, '[': 0, ']': 0, '{': 0, '}': 0 }
  for (const ch of url) if (ch in count) count[ch]++
  let end = url.length
  while (end > 0) {
    const ch = url[end - 1]
    if (".,;:!?'*…".includes(ch)) end--
    else if (OPENER[ch] && count[ch] > count[OPENER[ch]]) {
      count[ch]--
      end--
    } else break
  }
  return url.slice(0, end)
}

/** Links with where they are: [{ text, start, end }]. trimUrl only shortens the end. */
export function urlMatches(text, { www = true } = {}) {
  const out = []
  for (const match of text.matchAll(URL_CANDIDATE)) {
    const url = trimUrl(match[0])
    if (!www && /^www\./i.test(url)) continue
    try {
      const bare = /^www\./i.test(url)
      const parsed = new URL(bare ? `http://${url}` : url)
      if (!parsed.hostname || (bare && !/\.[^.]+$/.test(parsed.hostname.slice(4)))) continue
      out.push({ text: url, start: match.index, end: match.index + url.length })
    } catch {
      // Not a usable address (for example "https://" on its own).
    }
  }
  return out
}

export function findUrls(text, options) {
  return urlMatches(text, options).map(m => m.text)
}

function urlKey(url) {
  try {
    const u = new URL(/^www\./i.test(url) ? `http://${url}` : url)
    return `${u.protocol}//${u.host}${u.pathname}${u.search}${u.hash}`
  } catch {
    return url
  }
}

export function hostOf(url) {
  try {
    return new URL(/^www\./i.test(url) ? `http://${url}` : url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

// ── Emails ────────────────────────────────────────────────────────────────

const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+\p{L}{2,}(?![\p{L}\p{N}-])/gu

/** Email addresses with where they are: [{ text, start, end }]. Leading dots are not part of the address. */
export function emailMatches(text) {
  const out = []
  for (const match of text.matchAll(EMAIL)) {
    const email = match[0].replace(/^\.+/, '')
    const local = email.split('@')[0]
    if (!local || local.endsWith('.') || local.includes('..')) continue
    const end = match.index + match[0].length
    out.push({ text: email, start: end - email.length, end })
  }
  return out
}

export function findEmails(text) {
  return emailMatches(text).map(m => m.text)
}

// ── Hashtags and mentions ─────────────────────────────────────────────────

// A hashtag needs at least one letter (#1 is not a hashtag) and must not follow
// a letter, digit or & (so "a#b" and "&#123;" are skipped).
const HASHTAG = /(?<![\p{L}\p{N}\p{M}_&#])[#＃]([\p{L}\p{M}\p{N}_]*\p{L}[\p{L}\p{M}\p{N}_]*)/gu
export function findHashtags(text) {
  return Array.from(text.matchAll(HASHTAG), m => `#${m[1]}`)
}

// @name, allowing inner dots (Instagram) and an @server part (Mastodon); emails are skipped.
const MENTION = /(?<![\p{L}\p{N}\p{M}_.@\/])@([A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)(@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)?(?![A-Za-z0-9_@])/gu
export function findMentions(text) {
  return Array.from(text.matchAll(MENTION), m => `@${m[1]}${m[2] || ''}`)
}

// ── Numbers ───────────────────────────────────────────────────────────────

// A run of digits with separators. A minus sign only counts when it does not follow a letter or digit (pre-2020, 2024-01-15).
const NUMBER_CANDIDATE = /(?:(?<![\p{L}\p{N}])[-−])?\d(?:[\d.,]*\d)?(?:[eE][-+]?\d+)?/gu

/**
 * Finds numbers, with where they are: [{ text, value, plain, start, end }]. decimal is
 * '.' (1,234.5) or ',' (1.234,5); a run that does not fit that pattern, like 1,2,3 or a
 * version number 1.2.3, is split into its parts. Numbers too large for JavaScript (1e999,
 * or more than about 300 digits) are left out unless finite is false; their value is Infinity.
 */
export function numberMatches(text, { decimal = '.', negatives = true, finite = true } = {}) {
  const group = decimal === '.' ? ',' : '.'
  const g = group === '.' ? '\\.' : ','
  const d = decimal === '.' ? '\\.' : ','
  const valid = new RegExp(`^[-−]?(?:\\d{1,3}(?:${g}\\d{3})+|\\d+)(?:${d}\\d+)?(?:[eE][-+]?\\d+)?$`)
  const out = []
  for (const match of text.matchAll(NUMBER_CANDIDATE)) {
    let raw = match[0]
    if (!negatives) raw = raw.replace(/^[-−]/, '')
    const at = match.index + match[0].length - raw.length
    // [part, offset in raw]: the runs between . and , (a minus sign only counts on the first).
    const parts = valid.test(raw) ? [[raw, 0]] : Array.from(raw.matchAll(/[^.,]+/g), (m, i) => (i > 0 && /^[-−]/.test(m[0]) ? [m[0].slice(1), m.index + 1] : [m[0], m.index]))
    for (const [part, offset] of parts) {
      const plain = part.replace(/^−/, '-').split(group).join('').replace(decimal, '.')
      const value = Number(plain)
      if (!finite || Number.isFinite(value)) out.push({ text: part, value, plain, start: at + offset, end: at + offset + part.length })
    }
  }
  return out
}

/** Finds numbers: [{ text, value, plain }], as numberMatches without the positions. */
export function findNumbers(text, options) {
  return numberMatches(text, options).map(n => ({ text: n.text, value: n.value, plain: n.plain }))
}

// ── Phone numbers ─────────────────────────────────────────────────────────

// Digit groups need a separator between them ("." "-" "–", optionally spaced, or one space), so a long
// run of digits can only be read one way; an optional separator here backtracks exponentially.
const PHONE_CANDIDATE = /(?<![\p{L}\p{N}+])(?:\+[ \t]?)?(?:\(\d{1,5}\)[ \t.\-–]?)?\d+(?:(?:[ \t]?[.\-–][ \t]?|[ \t])\(?\d+\)?)*(?![\p{L}\p{N}])/gu

/**
 * Finds text shaped like a phone number: 7 to 15 digits, optionally with a
 * leading + and spaces, dots, dashes or brackets between groups. Dates, year
 * ranges and decimals are skipped, and so are bare digit runs shorter than 10.
 * This finds look-alikes; it does not check that a number exists.
 */
export function findPhones(text, options) {
  return phoneMatches(text, options).map(m => m.text)
}

/** Phone numbers as findPhones finds them, with where they are: [{ text, start, end }]. */
export function phoneMatches(text, { minDigits = 7 } = {}) {
  const out = []
  for (const match of text.matchAll(PHONE_CANDIDATE)) {
    let raw = match[0].trim()
    // A closing bracket that belongs to the surrounding text: "(call +1 555 0123)".
    while (raw.endsWith(')') && (raw.match(/\)/g) || []).length > (raw.match(/\(/g) || []).length) raw = raw.slice(0, -1).trimEnd()
    const digits = raw.replace(/\D/g, '')
    if (digits.length < minDigits || digits.length > 15) continue
    if ((raw.match(/\(/g) || []).length !== (raw.match(/\)/g) || []).length) continue
    const separated = /[ \t.\-–()]/.test(raw) || raw.startsWith('+')
    if (!separated && digits.length < 10) continue
    if (/^\d{4}[-.–]\d{1,2}[-.–]\d{1,2}$/.test(raw) || /^\d{1,2}[-.–]\d{1,2}[-.–]\d{2,4}$/.test(raw)) continue // dates
    if (/^\d{4}[ \t]?[-–][ \t]?\d{4}$/.test(raw)) continue // 2019-2023
    if (/^\d+\.\d+$/.test(raw)) continue // 1234567.89
    if (/^\d{3}-\d{2}-\d{4}$/.test(raw)) continue // shaped like a US social security number, not a phone
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw)) continue // an IPv4 address
    // After the first trim only the end was shortened, so the number starts after any leading space.
    const start = match.index + match[0].length - match[0].trimStart().length
    out.push({ text: raw, start, end: start + raw.length })
  }
  return out
}

export const digitsOnly = phone => (phone.trim().startsWith('+') ? '+' : '') + phone.replace(/\D/g, '')

// ── Spec ──────────────────────────────────────────────────────────────────

const SEPARATORS = { newline: '\n', comma: ', ', commaOnly: ',', semicolon: '; ', space: ' ' }

const KINDS = {
  urls: { noun: 'link', find: (text, o) => findUrls(text, o) },
  emails: { noun: 'email address', plural: 'email addresses', find: text => findEmails(text) },
  hashtags: { noun: 'hashtag', find: text => findHashtags(text) },
  mentions: { noun: 'mention', find: text => findMentions(text) },
  numbers: { noun: 'number', find: (text, o) => findNumbers(text, o) },
  phones: { noun: 'phone number', find: text => findPhones(text) },
}

/** Applies the shared output options: dedupe (case-insensitive where it makes sense), sort, format. */
export function extract(text, o) {
  const kind = KINDS[o.what]
  if (!kind) throw new Error(`Unknown extractor "${o.what}"`)
  let items = kind.find(text, o)
  let values = null
  if (o.what === 'numbers') {
    values = items.map(n => n.value)
    items = items.map(n => (o.numberFormat === 'plain' ? n.plain : n.text))
  }
  // Every number found, repeats included: totals must not change when the list drops repeats.
  const all = values
  if (o.what === 'urls' && o.urlFormat === 'domain') items = items.map(hostOf)
  if (o.what === 'phones' && o.phoneFormat === 'digits') items = items.map(digitsOnly)
  if ((o.what === 'hashtags' || o.what === 'mentions') && o.symbol === false) items = items.map(item => item.slice(1))
  if (o.lowercase) items = items.map(item => item.toLowerCase())
  const found = items.length
  if (o.unique) {
    // Links compare with the host in any case but the path exactly; everything else ignores case.
    const keyOf = o.what === 'urls' && o.urlFormat !== 'domain' ? urlKey : item => item.toLowerCase()
    const seen = new Set()
    const keep = []
    items.forEach((item, i) => {
      const key = keyOf(item)
      if (seen.has(key)) return
      seen.add(key)
      keep.push(i)
    })
    items = keep.map(i => items[i])
    if (values) values = keep.map(i => values[i])
  }
  if (o.sort) {
    if (values) {
      const order = items.map((item, i) => i).sort((a, b) => values[a] - values[b])
      items = order.map(i => items[i])
      values = order.map(i => values[i])
    } else items = [...items].sort(new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare)
  }
  return { items, found, values, all }
}

const round = n => Number(n.toFixed(10))

export const extractor = {
  input: { label: 'Text to search', placeholder: 'Paste text, HTML, a CSV or an email thread…' },
  options: [
    {
      key: 'what', label: 'Find', type: 'select', default: 'urls', choices: [
        { value: 'urls', label: 'Links (URLs)' }, { value: 'emails', label: 'Email addresses' }, { value: 'hashtags', label: 'Hashtags' },
        { value: 'mentions', label: 'Mentions (@name)' }, { value: 'numbers', label: 'Numbers' }, { value: 'phones', label: 'Phone numbers' },
      ],
    },
    { key: 'www', label: 'Include links that start with www. (no http)', type: 'toggle', default: true, show: v => v.what === 'urls' },
    { key: 'urlFormat', label: 'Write each link as', type: 'select', default: 'full', show: v => v.what === 'urls', choices: [{ value: 'full', label: 'Full address' }, { value: 'domain', label: 'Domain only (example.com)' }] },
    { key: 'decimal', label: 'Decimal separator', type: 'select', default: '.', show: v => v.what === 'numbers', choices: [{ value: '.', label: 'Dot (1,234.5)' }, { value: ',', label: 'Comma (1.234,5)' }] },
    { key: 'negatives', label: 'Keep minus signs', type: 'toggle', default: true, show: v => v.what === 'numbers' },
    { key: 'numberFormat', label: 'Write numbers', type: 'select', default: 'asis', show: v => v.what === 'numbers', choices: [{ value: 'asis', label: 'As they appear' }, { value: 'plain', label: 'Plain (1234.5)' }] },
    { key: 'phoneFormat', label: 'Write numbers', type: 'select', default: 'asis', show: v => v.what === 'phones', choices: [{ value: 'asis', label: 'As they appear' }, { value: 'digits', label: 'Digits only (+15551234567)' }] },
    { key: 'symbol', label: 'Keep the # or @ sign', type: 'toggle', default: true, show: v => v.what === 'hashtags' || v.what === 'mentions' },
    { key: 'lowercase', label: 'Make lowercase', type: 'toggle', default: false, show: v => ['emails', 'hashtags', 'mentions'].includes(v.what) },
    { key: 'unique', label: 'Remove duplicates', type: 'toggle', default: true },
    { key: 'sort', label: 'Sort the list', type: 'toggle', default: false },
    {
      key: 'separator', label: 'Put each result on', type: 'select', default: 'newline', choices: [
        { value: 'newline', label: 'Its own line' }, { value: 'comma', label: 'One line, comma and space' }, { value: 'commaOnly', label: 'One line, commas only' },
        { value: 'semicolon', label: 'One line, semicolons' }, { value: 'space', label: 'One line, spaces' },
      ],
    },
  ],
  output: { label: 'Found', filename: 'extracted.txt' },
  run(input, options) {
    const { items, found, all } = extract(input, options)
    const kind = KINDS[options.what]
    const many = kind.plural || `${kind.noun}s`
    const stats = [{ label: 'Found', value: formatCount(found) }]
    if (options.unique) stats.push({ label: 'Unique', value: formatCount(items.length) })
    if (all && all.length) {
      // A loop, not Math.min(...all): spreading more than about 120,000 numbers overflows the stack.
      let sum = 0
      let min = Infinity
      let max = -Infinity
      for (const value of all) {
        sum += value
        if (value < min) min = value
        if (value > max) max = value
      }
      const repeats = all.length > items.length ? `all ${formatCount(all.length)} found, repeats included` : undefined
      stats.push(
        { label: 'Sum', value: formatCount(round(sum)), hint: repeats },
        { label: 'Average', value: formatCount(Number((sum / all.length).toFixed(4))), hint: repeats },
        { label: 'Smallest', value: formatCount(min) },
        { label: 'Largest', value: formatCount(max) },
      )
    }
    return {
      output: items.join(SEPARATORS[options.separator] ?? '\n'),
      stats,
      note: input.trim() && !found ? `No ${many} found.` : undefined,
    }
  },
}

// Each page fixes `what` and keeps only the options that apply to it.
function forKind(what, sample, label) {
  const spec = preset(extractor, { fixed: { what }, input: { ...extractor.input, sample }, output: { ...extractor.output, label, filename: `${what}.txt` } })
  return { ...spec, options: spec.options.filter(o => !o.show || o.show({ what })) }
}

const MIXED = 'Hi team! Docs are at https://example.com/docs?page=2 and www.example.org (mirror).\n' +
  'Write to Jane.Doe@example.com or support@example.co.uk, or call +1 (555) 123-4567 / 020 7946 0958.\n' +
  'Follow @filezard and @jane.doe on Mastodon (@jane@mastodon.social). #privacy #OpenSource #2024 #100DaysOfCode\n' +
  'Prices: 1,299.99 and -15.5, ratio 3.14, version 1.2.3, released 2024-05-01.'

export const extractUrls = forKind('urls', MIXED, 'Links')
export const extractEmails = forKind('emails', MIXED, 'Email addresses')
export const extractHashtags = forKind('hashtags', MIXED, 'Hashtags')
export const extractMentions = forKind('mentions', MIXED, 'Mentions')
export const extractNumbers = forKind('numbers', MIXED, 'Numbers')
export const extractPhoneNumbers = forKind('phones', MIXED, 'Phone numbers')
