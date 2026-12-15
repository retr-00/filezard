// Find and replace, and the Text Redactor (which finds sensitive items and
// replaces them in the output, so the original characters are gone).
import { escapeRegExp, formatCount } from './spec-utils.js'
import { emailMatches, phoneMatches, urlMatches, numberMatches } from './extract.js'
import { runRegex } from '../dev/dev-encode-regex-run.js'

/** "\n" → line break, "\t" → tab, "\\" → backslash. */
export function unescapeText(text) {
  return text.replace(/\\([ntr\\])/g, (m, c) => ({ n: '\n', t: '\t', r: '\r', '\\': '\\' })[c])
}

/** Turns "Invalid regular expression: /(/gimu: Unterminated group" into "unterminated group". */
function regexProblem(error) {
  const message = String(error?.message || error)
  const detail = message.includes(': ') ? message.slice(message.lastIndexOf(': ') + 2) : message
  return detail.charAt(0).toLowerCase() + detail.slice(1)
}

/**
 * Builds the search RegExp. Tries Unicode mode first (needed for \p{…} and
 * whole-word checks in any script) and falls back to classic mode, so patterns
 * with harmless extra escapes like \: still work.
 */
export function buildPattern(find, { regex = false, matchCase = false, wholeWord = false, escapes = true } = {}) {
  const source = regex ? find : escapeRegExp(escapes ? unescapeText(find) : find)
  const flags = `g${matchCase ? '' : 'i'}m`
  try {
    return new RegExp(wholeWord ? `(?<![\\p{L}\\p{N}\\p{M}_])(?:${source})(?![\\p{L}\\p{N}\\p{M}_])` : source, `${flags}u`)
  } catch (unicodeError) {
    try {
      return new RegExp(wholeWord ? `(?<!\\w)(?:${source})(?!\\w)` : source, flags)
    } catch {
      throw new Error(`The search is not a valid regular expression: ${regexProblem(unicodeError)}.`)
    }
  }
}

export function findAndReplace(input, { find = '', replace = '', regex = false, matchCase = false, wholeWord = false, escapes = true } = {}) {
  if (!find) return { output: input, count: 0 }
  const pattern = buildPattern(find, { regex, matchCase, wholeWord, escapes })
  let replacement = escapes ? unescapeText(replace) : replace
  // In plain mode "$" is just a dollar sign; in regex mode $1, $<name> and $& refer to the match.
  if (!regex) replacement = replacement.replace(/\$/g, '$$$$')
  let count = 0
  for (const _ of input.matchAll(pattern)) count++
  return { output: count ? input.replace(pattern, replacement) : input, count }
}

/** findAndReplace for a regular expression: built here (same checks and errors), run by regexRunner. */
async function replaceWithRunner(input, { find, replace = '', matchCase = false, wholeWord = false, escapes = true }, regexRunner) {
  const pattern = buildPattern(find, { regex: true, matchCase, wholeWord, escapes })
  const replacement = escapes ? unescapeText(replace) : replace
  // limit: 0 skips the list of match details; replacedCount counts every match.
  const result = await regexRunner({ op: 'match', source: pattern.source, flags: pattern.flags, text: input, replacement, limit: 0 })
  if (result.cancelled || result.error) return result
  return { output: result.replacedCount ? result.replaced : input, count: result.replacedCount }
}

/**
 * What the Find and Replace tool shows. Plain text is replaced right here. A regular
 * expression is the user's own code (rule 11), so it runs through regexRunner: in the
 * browser a Web Worker that is stopped after 1.5 seconds (dev-encode-regex-run.js), so a
 * pattern that backtracks for a long time cannot freeze the page. Tests pass their own runner.
 */
export async function runFindReplace(input, options, regexRunner = runRegex) {
  if (!options.find) return { output: input, note: 'Type what to find above.' }
  const windows = windowsLineEnds(input, options)
  const text = windows ? input.replace(/\r\n/g, '\n') : input
  let result
  try {
    result = options.regex ? await replaceWithRunner(text, options, regexRunner) : findAndReplace(text, options)
  } catch (error) {
    return { output: '', error: error.message }
  }
  if (result.cancelled) return { output: '' } // a newer run took over
  if (result.error) return { output: '', error: result.error }
  const { count } = result
  // Nothing replaced: the text goes back exactly as it came.
  const output = !count ? input : windows ? result.output.replace(/\r?\n/g, '\r\n') : result.output
  return { output, stats: [{ label: 'Replacements', value: formatCount(count) }], note: count ? undefined : 'No matches found.' }
}

/**
 * A file saved on Windows ends its lines with \r\n, and "Open file" keeps them. Searched as it is,
 * ^ and $ match twice at every line end (before the \r and before the \n) and replacing \n leaves
 * the \r behind. So text in which every line ends with \r\n is searched with plain \n line ends, and
 * the result gets its \r\n back. Any other text is searched as it is, so what the search does not
 * touch comes back unchanged: text with no \r\n, text that also has a \n or a \r on its own (mixed
 * line ends), a search that names \r itself (as \r, or in a pattern as \x0D, \u000D, \u{D}, \cM or
 * the octal \15), and a replacement that adds a \r without a \n after it.
 */
function windowsLineEnds(input, { find, replace = '', escapes = true }) {
  if (!input.includes('\r\n') || /\r(?!\n)|(?<!\r)\n/.test(input)) return false
  if (/\r|\\(?:r|x0[dD]|u000[dD]|u\{0*[dD]\}|c[mM]|015|15(?![0-7]))/.test(find)) return false
  return !/\r(?!\n)/.test(escapes ? unescapeText(replace) : replace)
}

export const findReplace = {
  input: {
    label: 'Text',
    sample: 'Colour, flavour and honour.\nThe colour of the sky changes; colours fade.\nEmail: jane@example.com, bob@example.org',
    // British to American spelling. Whole words would miss every match, so it is turned off.
    sampleOptions: { find: 'our', replace: 'or', wholeWord: false },
  },
  options: [
    { key: 'find', label: 'Find', type: 'text', default: '', placeholder: 'Text or pattern to find' },
    { key: 'replace', label: 'Replace with', type: 'text', default: '', placeholder: 'Leave empty to delete matches' },
    { key: 'matchCase', label: 'Match case', type: 'toggle', default: false },
    { key: 'wholeWord', label: 'Whole words only', type: 'toggle', default: false },
    { key: 'regex', label: 'Use regular expressions', type: 'toggle', default: false, help: 'Use $1 or $<name> in the replacement for captured groups. ^ and $ match at each line.' },
    { key: 'escapes', label: 'Read \\n as a line break and \\t as a tab', type: 'toggle', default: true, help: 'Also \\r (carriage return) and \\\\ (one backslash). Turn this off to search for backslashes as typed, as in C:\\temp.' },
  ],
  output: { label: 'Result', filename: 'replaced.txt' },
  run(input, options) {
    return runFindReplace(input, options)
  },
}

// ── Redaction ─────────────────────────────────────────────────────────────

/** Luhn checksum used by payment card numbers. */
export function luhnValid(digits) {
  if (!/^\d+$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

// 13 to 19 digits with single spaces or hyphens between them, taken as far as they go and judged as
// one number. It finds a number however its digits are grouped ("41111111 11111111 2027").
const CARD = /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g
// Groups of digits with a hyphen or one or two spaces between them: "4111 1111 1111 1111 123", "4111-1111".
const DIGIT_RUN = /\d+(?:(?: {1,2}|-)\d+)*/g

/**
 * Payment card numbers: 13 to 19 digits that pass the Luhn checksum, as [start, end) ranges.
 * A card number often has more digits right next to it (its expiry date or security code after it,
 * a reference before it), so a run of digit groups is not judged only as CARD takes it (in `text`,
 * the text as it is): every stretch of whole groups is tried too, the longest first from each group
 * (in `plain`, where look-alike spaces and hyphens are the plain ones). A stretch inside a
 * longer run must look like a card: one unbroken group, or a group of four digits, then groups of
 * four or more, then a group of three or more. And it may not cut a number written with hyphens in
 * two ("851-655-7966 839-489-9850" is two phone numbers, not a card from 7966 to 9850). So the
 * parts of dates, phone lists and tables of small numbers are not put together into cards.
 */
function cardRanges(text, plain) {
  const out = []
  for (const m of text.matchAll(CARD)) if (luhnValid(m[0].replace(/\D/g, ''))) out.push({ start: m.index, end: m.index + m[0].length, type: 'card' })
  for (const run of plain.matchAll(DIGIT_RUN)) {
    const groups = Array.from(run[0].matchAll(/\d+/g), g => ({ start: run.index + g.index, digits: g[0] }))
    const afterHyphen = n => n > 0 && n < groups.length && plain[groups[n].start - 1] === '-'
    // Every stretch that passes, as [first group, last group], in the order of the first group.
    const hits = []
    for (let i = 0; i < groups.length; i++) {
      let digits = ''
      let shaped = groups[i].digits.length === 4 && !afterHyphen(i)
      let last = -1
      for (let j = i; j < groups.length && digits.length + groups[j].digits.length <= 19; j++) {
        digits += groups[j].digits
        if (j > i + 1 && groups[j - 1].digits.length < 4) shaped = false
        const whole = i === 0 && j === groups.length - 1
        const card = j === i || whole || (shaped && groups[j].digits.length >= 3 && !afterHyphen(j + 1))
        if (card && digits.length >= 13 && luhnValid(digits)) last = j
      }
      if (last >= 0) hits.push([i, last])
    }
    // Two stretches that overlap may both be the real number ("2028 4111 1111 1111" also passes in
    // "2028 4111 1111 1111 1111"), so every group of every stretch is redacted. To do that with the
    // fewest stretches, take for the first group still to redact the stretch that reaches furthest:
    // two card numbers in a row stay two items, even when a stretch across both passes too.
    let done = -1
    for (let k = 0; k < hits.length; k++) {
      if (hits[k][1] <= done) continue
      const need = Math.max(hits[k][0], done + 1)
      let best = hits[k]
      for (let n = k + 1; n < hits.length && hits[n][0] <= need; n++) if (hits[n][1] > best[1]) best = hits[n]
      out.push({ start: groups[best[0]].start, end: groups[best[1]].start + groups[best[1]].digits.length, type: 'card' })
      done = best[1]
    }
  }
  return out
}

// Looser than the email extractor on purpose: text shaped like an address is redacted even when it
// is not a valid one (a doubled or trailing dot before the @), and an apostrophe may be part of the
// name (o'brien@example.com), so the start of the name is not left behind. It is used next to the
// extractor, not in its place: with the apostrophe as part of the name, an address that follows
// more letters and an apostrophe with no space (...x-o'brien@example.com) has no place to start.
const EMAIL_LIKE = /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+\p{L}{2,}(?![\p{L}\p{N}-])/gu

function emailRanges(text) {
  const out = []
  for (const m of text.matchAll(EMAIL_LIKE)) {
    // Quote marks and dots in front are not part of the address: 'jane@example.com'.
    const skip = /^['.]*/.exec(m[0])[0].length
    if (m[0][skip] !== '@') out.push({ start: m.index + skip, end: m.index + m[0].length, type: 'email' })
  }
  return out
}

// A date with the hour after it ("2024-05-01 10" in "2024-05-01 10:30"), with the minutes or seconds
// before it ("30 2024-05-01" in "10:30 2024-05-01"), or with both, has the shape of a phone number.
// Groups: the gap after the minutes, the date, the gap before the hour.
const DATE_AND_TIME = /^(?:[0-5]\d([ \t]))?(\d{4}[-.]\d{1,2}[-.]\d{1,2}|\d{1,2}[-.]\d{1,2}[-.]\d{2,4})(?:([ \t])(?:[01]?\d|2[0-3]))?$/

/**
 * Whether "2024-05-01", "01.05.2024" or "5-1-2024" can be a date: a month up to 12 and a day up to 31,
 * in either order, and a year from 1900 to 2099. With any other year ("12-20-1354", "5-4-582") the
 * digits are more likely a phone number, and that must not be left in. A year of two digits is not
 * enough either: "26-11-56" next to opening hours is a short local phone number ("Tel 26-11-56
 * 10:00-18:00"), so a date and time written that way is still redacted, as it always was.
 */
function possibleDate(date) {
  const parts = date.split(/[-.]/)
  const yearFirst = parts[0].length === 4
  const year = yearFirst ? parts[0] : parts[2]
  if (!/^(?:19|20)\d\d$/.test(year)) return false
  const [a, b] = (yearFirst ? [parts[2], parts[1]] : parts).map(Number)
  return a >= 1 && b >= 1 && ((a <= 31 && b <= 12) || (a <= 12 && b <= 31))
}

/**
 * Whether the phone match at [start, end) is part of a date and time. Only when the date can be
 * one and the rest of the time stands right next to it ("10:" before the minutes, ":30" after the
 * hour); anything else shaped like this stays a phone number ("06-12-3456 78").
 */
function isTimestamp(text, start, end) {
  const m = DATE_AND_TIME.exec(text.slice(start, end))
  if (!m || !(m[1] || m[3]) || !possibleDate(m[2])) return false
  if (m[1] && !/(?<!\d)\d{1,2}:$/.test(text.slice(Math.max(0, start - 4), start))) return false
  return !m[3] || /^:[0-5]\d(?!\d)/.test(text.slice(end, end + 4))
}

// A code in brackets right before a number, with or without a country code before it: "+1(555)" in
// "+1(555)123-4567", "+44 (0)" in "+44 (0)20 7946 0958", "(+44) " in "(+44) 20 7946 0958".
const PHONE_PREFIX = /(?<![\p{L}\p{N}+])(?:\+?\d{1,4}[ \t]?)?\(\+?\d{1,5}\)[ \t]?$/u

/**
 * Phone numbers as the extractor finds them in `source`, without timestamps, and with a bracketed
 * code in front included. `plain` is the text with plain spaces and hyphens, for what stands around a match.
 */
function phoneRanges(source, plain) {
  const out = []
  for (const m of phoneMatches(source)) {
    if (isTimestamp(plain, m.start, m.end)) continue
    // 24 characters: more than the longest prefix, so the character before it is seen too.
    const before = plain.slice(Math.max(0, m.start - 24), m.start)
    const prefix = PHONE_PREFIX.exec(before)
    out.push({ start: m.start - (prefix ? prefix[0].length : 0), end: m.end, type: 'phone' })
  }
  return out
}

// Characters that stand in for a space, a hyphen, a digit, a plus sign or a bracket in numbers copied
// from web pages and documents: no-break and thin spaces, non-breaking hyphens and dashes, the minus
// sign and full-width forms. Each is one UTF-16 unit, like the character it stands for.
const LOOKALIKES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000\u2010-\u2013\u2212\uFF08\uFF09\uFF0B\uFF0D\uFF10-\uFF19]/g

/**
 * The text with those characters as their plain twin, for the detectors only: "+1 555 123 4567"
 * written with no-break spaces is still a phone number. The copy has the same length, so a range
 * found in it is the same range in the original.
 */
function plainLookalikes(text) {
  return text.replace(LOOKALIKES, (ch) => {
    const code = ch.charCodeAt(0)
    if (code >= 0xff10) return String(code - 0xff10)
    if (code === 0xff08) return '('
    if (code === 0xff09) return ')'
    if (code === 0xff0b) return '+'
    if (code === 0xff0d || code === 0x2212 || (code >= 0x2010 && code <= 0x2013)) return '-'
    return ' '
  })
}

/**
 * The search for one listed word or phrase. Its letters are literal; the space between two words
 * also matches several spaces, a tab, a no-break space or a line break (a name that wraps onto the
 * next line), and accented letters match whether they are stored as one character or as a letter
 * plus a combining mark.
 */
function termPattern(term, o) {
  const forms = [...new Set([term, term.normalize('NFC'), term.normalize('NFD')])]
  const source = forms.map(form => form.split(/\s+/).map(escapeRegExp).join('\\s+')).join('|')
  return buildPattern(source, { regex: true, matchCase: o.matchCase, wholeWord: o.wholeWords })
}
// Four numbers of 0–255; a full stop after the address may end the sentence.
const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?!\d|\.\d)/g

/** A detector's matches ({ start, end }) as [start, end) ranges of one type. */
const rangesFrom = (matches, type) => matches.map(m => ({ start: m.start, end: m.end, type }))

const LABELS = { term: 'TEXT', email: 'EMAIL', phone: 'PHONE', card: 'CARD', url: 'URL', ip: 'IP', number: 'NUMBER' }

/**
 * Finds what to redact and replaces it. style: label ([REDACTED]), type ([EMAIL]) or blocks (█ per character).
 * Returns the redacted text and a count per type.
 */
export function redact(text, o = {}) {
  let ranges = []
  const terms = String(o.terms || '').split(/\r?\n/).map(t => t.trim()).filter(Boolean)
  for (const term of terms) {
    // The phrase exactly as typed, and then across any white space. Both, because one search finds
    // matches that do not overlap, so the wider one alone can start a match earlier and pass over a
    // later one: for "Walla Walla" in "Walla  Walla Walla" it takes the first two words and leaves the third.
    const exact = buildPattern(term, { matchCase: o.matchCase, wholeWord: o.wholeWords, escapes: false })
    for (const pattern of [exact, termPattern(term, o)]) {
      for (const m of text.matchAll(pattern)) if (m[0]) ranges.push({ start: m.index, end: m.index + m[0].length, type: 'term' })
    }
  }
  // Each detector says where it matched: one pass over the text per detector. (Searching the
  // whole text again for each item it found took time that grew with the square of the length.)
  // concat, not push(...list): a list of more than about 120,000 ranges overflows the stack.
  // The detectors read the text as it is, and then a copy in which look-alike spaces, hyphens and
  // digits are the plain ones. Both, because the copy can also hide an item: with a plain space or
  // hyphen in their place, "555-123-4567\u00A0555-987-6543" reads as one number that is too long,
  // and the dash in "jane@example.com\u2013thanks" as part of the address.
  const plain = plainLookalikes(text)
  const inBoth = find => (plain === text ? find(text) : find(text).concat(find(plain)))
  if (o.emails) ranges = ranges.concat(inBoth(emailRanges), rangesFrom(emailMatches(text), 'email'))
  if (o.urls) ranges = ranges.concat(rangesFrom(urlMatches(text), 'url'))
  if (o.cards) ranges = ranges.concat(cardRanges(text, plain))
  if (o.phones) {
    // Two numbers with one space or a tab between them ("555-123-4567 555-987-6543", a pasted table
    // row) read as one number that is too long, which is not a phone number. So a number is also
    // looked for in each table cell and in each word on its own: in a copy with a line break in
    // place of each tab, and in one with a line break in place of each space as well.
    const cells = plain.replace(/\t/g, '\n')
    for (const source of new Set([text, plain, cells, cells.replace(/ /g, '\n')])) ranges = ranges.concat(phoneRanges(source, plain))
  }
  if (o.ips) ranges = ranges.concat(inBoth(source => Array.from(source.matchAll(IPV4), m => ({ start: m.index, end: m.index + m[0].length, type: 'ip' }))))
  // finite: false, so digits too large for a JavaScript number (1e999) are redacted too.
  if (o.numbers) ranges = ranges.concat(inBoth(source => rangesFrom(numberMatches(source, { finite: false }), 'number')))

  // Longest first at each position, then merge anything that overlaps.
  ranges.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r.start < last.end) last.end = Math.max(last.end, r.end)
    else merged.push({ ...r })
  }
  const counts = {}
  let out = ''
  let at = 0
  for (const r of merged) {
    counts[r.type] = (counts[r.type] || 0) + 1
    const original = text.slice(r.start, r.end)
    const mask = o.style === 'blocks'
      ? Array.from(original, ch => (/\s/.test(ch) ? ch : '█')).join('')
      : o.style === 'type' ? `[${LABELS[r.type]}]` : (o.label || '[REDACTED]')
    out += text.slice(at, r.start) + mask
    at = r.end
  }
  out += text.slice(at)
  return { text: out, counts, total: merged.length }
}

const TYPE_NAMES = { term: 'Your words', email: 'Email addresses', phone: 'Phone numbers', card: 'Card numbers', url: 'Links', ip: 'IP addresses', number: 'Other numbers' }

export const textRedactor = {
  input: {
    label: 'Text to redact',
    sample: 'Hi, this is Jane Smith from Acme. Call me on +1 (555) 012-3456 or write to jane.smith@example.com.\n' +
      'The test card 4111 1111 1111 1111 was charged; the server at 192.168.1.20 logged it.\nProject Falcon launches on 12 May.',
    // The example lists the two names in the text, so it shows listed words and automatic detection together.
    sampleOptions: { terms: 'Jane Smith\nProject Falcon' },
  },
  options: [
    { key: 'terms', label: 'Words or phrases to redact (one per line)', type: 'textarea', default: '', help: 'For example names, project names, addresses or account references.' },
    { key: 'matchCase', label: 'Match case', type: 'toggle', default: false },
    { key: 'wholeWords', label: 'Whole words only', type: 'toggle', default: true },
    { key: 'emails', label: 'Email addresses', type: 'toggle', default: true },
    { key: 'phones', label: 'Phone numbers', type: 'toggle', default: true },
    { key: 'cards', label: 'Payment card numbers', type: 'toggle', default: true, help: 'Only numbers that pass the card checksum (Luhn).' },
    { key: 'urls', label: 'Links', type: 'toggle', default: false },
    { key: 'ips', label: 'IP addresses (IPv4)', type: 'toggle', default: false },
    { key: 'numbers', label: 'All other numbers', type: 'toggle', default: false },
    {
      key: 'style', label: 'Replace with', type: 'select', default: 'label', choices: [
        { value: 'label', label: '[REDACTED]' },
        { value: 'type', label: 'The kind of item ([EMAIL], [PHONE]…)' },
        { value: 'blocks', label: '█ blocks of the same length' },
      ],
      help: 'Same-length blocks show how long each redacted item was.',
    },
  ],
  output: { label: 'Redacted text', filename: 'redacted.txt' },
  run(input, options) {
    let result
    try {
      result = redact(input, options)
    } catch (error) {
      return { output: '', error: error.message }
    }
    const stats = [{ label: 'Items redacted', value: formatCount(result.total) }]
    for (const [type, n] of Object.entries(result.counts)) stats.push({ label: TYPE_NAMES[type], value: formatCount(n) })
    return {
      output: result.text,
      stats,
      note: input.trim() ? 'Automatic detection can miss things, such as names and addresses. Read the result before you share it.' : undefined,
    }
  },
}
