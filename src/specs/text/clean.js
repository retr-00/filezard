// Cleaning text: the all-in-one Text Cleaner, plus focused tools for trimming,
// extra spaces, HTML tags and quotes.
import { splitLines, joinLines, formatCount } from './spec-utils.js'
import { htmlToText, countTags } from './html.js'
import { removeAccents } from './case.js'

// Zero-width and formatting characters that are safe to drop. Zero-width
// joiners (U+200C, U+200D) are kept: emoji sequences and several scripts need them.
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u0084\u0086-\u009F\u00AD\u034F\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu
const SPECIAL_SPACE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/gu
const SPECIAL_BREAK = /[\u0085\u2028\u2029]/gu
const EMOJI = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier}|\uFE0F|[\u{E0020}-\u{E007F}]|\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic})\uFE0F?)*|\p{Regional_Indicator}{1,2}|[#*0-9]\uFE0F?\u20E3/gu

export const removeInvisible = text => text.replace(INVISIBLE, '')
export const removeEmoji = text => text.replace(EMOJI, '')

/** Curly quotes, primes and low quotes to ' and ". */
export function straightenQuotes(text) {
  return text.replace(/[“”„‟″〝〞＂]/g, '"').replace(/[‘’‚‛′＇]/g, "'")
}

/** Straight quotes to curly ones, with apostrophes in contractions and before abbreviated years. */
export function smartenQuotes(text) {
  return text
    .replace(/(?<=[\p{L}\p{N}])'(?=\p{L})/gu, '’') // don't, it's, O'Neil
    .replace(/(?<=^|[\s([{"“—–-])'(?=\d\ds?\b)/gmu, '’') // '90s
    .replace(/(?<=^|[\s([{"“—–-])'/gmu, '‘')
    .replace(/'/g, '’')
    .replace(/(?<=^|[\s([{‘—–-])"/gmu, '“')
    .replace(/"/g, '”')
}

export function smartenDashes(text) {
  return text.replace(/(?<!-)---(?!-)/g, '—').replace(/(?<!-)--(?!-)/g, '–')
}

export function plainDashes(text) {
  return text.replace(/—/g, '--').replace(/[–‒−]/g, '-')
}

/** Joins the lines inside each paragraph; blank lines still separate paragraphs. */
export function unwrapLines(text) {
  return text
    .split(/(\n[ \t]*\n+)/)
    .map((block, i) => (i % 2 ? block : block.replace(/-[ \t]*\n[ \t]*(?=\S)/g, '-').replace(/[ \t]*\n[ \t]*/g, ' ')))
    .join('')
}

function squeezeEmptyLines(lines, mode) {
  if (mode === 'keep') return lines
  const out = []
  for (const line of lines) {
    const blank = line.trim() === ''
    if (!blank) out.push(line)
    else if (mode === 'squeeze' && out.length && out[out.length - 1].trim() !== '') out.push('')
  }
  while (out.length && out[out.length - 1].trim() === '') out.pop()
  return out
}

/** The Text Cleaner pipeline. Every step is optional; see textCleaner.options for the meaning of each flag. */
export function cleanText(input, o = {}) {
  let s = input
  const removed = { invisible: 0 }
  const { eol } = splitLines(s)
  if (o.html) s = htmlToText(s)
  s = s.replace(/\r\n?/g, '\n')
  if (o.invisible) {
    removed.invisible = (s.match(INVISIBLE) || []).length
    s = removeInvisible(s)
  }
  if (o.lookalikes) s = s.normalize('NFKC')
  if (o.accents) s = removeAccents(s)
  if (o.emoji) s = removeEmoji(s)
  if (o.quotes) s = straightenQuotes(s)
  if (o.dashes) s = plainDashes(s).replace(/…/g, '...')
  if (o.spaces) s = s.replace(SPECIAL_SPACE, ' ').replace(SPECIAL_BREAK, '\n')
  if (o.collapse) s = s.replace(/[ \t]{2,}|\t/g, ' ')
  if (o.punctuation) s = fixPunctuationSpaces(s)
  let lines = s.split('\n')
  if (o.trimLines) lines = lines.map(line => line.trim())
  if (o.unwrap) lines = unwrapLines(lines.join('\n')).split('\n')
  lines = squeezeEmptyLines(lines, o.emptyLines || 'keep')
  const ending = o.lineEndings === 'crlf' ? '\r\n' : o.lineEndings === 'lf' ? '\n' : eol
  return { text: lines.join(ending), removed }
}

/** "word , next ( x )" \u2192 "word, next (x)". English spacing; French puts a space before ; : ! ? on purpose. */
export function fixPunctuationSpaces(text) {
  return text.replace(/[ \t]+([,.;:!?%)\]}])/g, '$1').replace(/([([{])[ \t]+/g, '$1')
}

const MESSY_SAMPLE = '  This   text was\u00A0copied from a PDF,  and it shows.\u200B\n\n\n\nIt has “curly quotes”, extra   spaces\tand tabs.   \n   Trailing spaces too.   \n\n\n'

export const textCleaner = {
  input: { label: 'Messy text', placeholder: 'Paste text to clean up…', sample: MESSY_SAMPLE },
  options: [
    { key: 'invisible', label: 'Remove invisible characters', type: 'toggle', default: true, help: 'Zero-width spaces, soft hyphens, direction marks and control codes. Emoji joiners are kept.' },
    { key: 'spaces', label: 'Turn special spaces into normal spaces', type: 'toggle', default: true, help: 'No-break, thin, ideographic and other Unicode spaces.' },
    { key: 'collapse', label: 'Squeeze repeated spaces and tabs into one space', type: 'toggle', default: true },
    { key: 'trimLines', label: 'Trim spaces at the start and end of lines', type: 'toggle', default: true },
    {
      key: 'emptyLines', label: 'Empty lines', type: 'select', default: 'squeeze', choices: [
        { value: 'keep', label: 'Keep them' },
        { value: 'squeeze', label: 'Keep at most one in a row' },
        { value: 'remove', label: 'Remove them all' },
      ],
    },
    { key: 'punctuation', label: 'Remove spaces before punctuation (word , → word,)', type: 'toggle', default: false, help: 'Not for French, which puts a space before ; : ! and ?.' },
    { key: 'unwrap', label: 'Join lines inside paragraphs', type: 'toggle', default: false, help: 'Undoes hard line breaks in text copied from PDFs and emails.' },
    { key: 'quotes', label: 'Straighten curly quotes (“ ” ‘ ’ → " \')', type: 'toggle', default: false },
    { key: 'dashes', label: 'Plain dashes and dots (— – … → -- - ...)', type: 'toggle', default: false },
    { key: 'html', label: 'Remove HTML tags', type: 'toggle', default: false },
    { key: 'emoji', label: 'Remove emoji', type: 'toggle', default: false },
    { key: 'accents', label: 'Remove accents (é → e)', type: 'toggle', default: false },
    { key: 'lookalikes', label: 'Replace look-alike characters', type: 'toggle', default: false, help: 'Turns fancy, full-width and ligature letters (𝐁, Ｂ, ﬁ) into plain ones using Unicode NFKC.' },
    {
      key: 'lineEndings', label: 'Line endings', type: 'select', default: 'keep', choices: [
        { value: 'keep', label: 'Keep as they are' },
        { value: 'lf', label: 'Unix / macOS (LF)' },
        { value: 'crlf', label: 'Windows (CRLF)' },
      ],
    },
  ],
  output: { label: 'Clean text', filename: 'clean.txt' },
  run(input, options) {
    const { text, removed } = cleanText(input, options)
    const before = splitLines(input).lines.length
    const after = splitLines(text).lines.length
    const stats = [
      { label: 'Characters removed', value: formatCount(Math.max(0, Array.from(input).length - Array.from(text).length)) },
      { label: 'Lines', value: `${formatCount(before)} → ${formatCount(after)}` },
    ]
    if (options.invisible) stats.push({ label: 'Invisible characters removed', value: formatCount(removed.invisible) })
    return { output: text, stats }
  },
}

// ── Trim whitespace ───────────────────────────────────────────────────────

export function trimText(text, { side = 'both', scope = 'lines' } = {}) {
  const trim = side === 'start' ? s => s.trimStart() : side === 'end' ? s => s.trimEnd() : s => s.trim()
  if (scope === 'text') return trim(text)
  const { lines, eol, trailing } = splitLines(text)
  return joinLines(lines.map(trim), eol, trailing)
}

export const trimWhitespace = {
  input: { label: 'Text', sample: '   Indented line\nTrailing spaces here    \n\t\tTabbed line\t\n   Both sides   ' },
  options: [
    { key: 'side', label: 'Trim', type: 'select', default: 'both', choices: [{ value: 'both', label: 'Both ends' }, { value: 'start', label: 'Start only (leading)' }, { value: 'end', label: 'End only (trailing)' }] },
    { key: 'scope', label: 'Apply to', type: 'select', default: 'lines', choices: [{ value: 'lines', label: 'Every line' }, { value: 'text', label: 'The whole text only' }] },
  ],
  monospace: true,
  output: { label: 'Trimmed text', filename: 'trimmed.txt' },
  run(input, options) {
    const output = trimText(input, options)
    const stats = [{ label: 'Characters removed', value: formatCount(input.length - output.length) }]
    if (options.scope !== 'text') {
      const before = splitLines(input).lines
      const after = splitLines(output).lines
      stats.push({ label: 'Lines changed', value: formatCount(before.filter((line, i) => line !== after[i]).length) })
    }
    return { output, stats }
  },
}

// ── Extra spaces ──────────────────────────────────────────────────────────

export function removeExtraSpaces(text, { tabs = true, special = true, trim = true, punctuation = false } = {}) {
  const space = `[ ${tabs ? '\\t' : ''}${special ? '\\u00A0\\u1680\\u2000-\\u200A\\u202F\\u205F\\u3000' : ''}]`
  // Runs of two or more become one space; with tabs or special spaces included, single ones become a space too.
  const run = new RegExp(`${space}{2,}${tabs || special ? `|${space}` : ''}`, 'gu')
  const { lines, eol, trailing } = splitLines(text)
  const out = lines.map(line => {
    let l = line.replace(run, ' ')
    if (trim) l = l.trim()
    if (punctuation) l = fixPunctuationSpaces(l)
    return l
  })
  return joinLines(out, eol, trailing)
}

export const removeExtraSpacesSpec = {
  input: { label: 'Text', sample: 'Too   many    spaces   between words.\n  And a\u00A0\u00A0no-break  run,\there.   ' },
  options: [
    { key: 'trim', label: 'Remove spaces at the start and end of lines', type: 'toggle', default: true },
    { key: 'tabs', label: 'Turn tabs into single spaces', type: 'toggle', default: true },
    { key: 'special', label: 'Include no-break and other special spaces', type: 'toggle', default: true },
    { key: 'punctuation', label: 'Remove spaces before punctuation (word , → word,)', type: 'toggle', default: false, help: 'Not for French, which puts a space before ; : ! and ?.' },
  ],
  output: { label: 'Result', filename: 'spaces-fixed.txt' },
  run(input, options) {
    const output = removeExtraSpaces(input, options)
    return { output, stats: [{ label: 'Spaces removed', value: formatCount(Math.max(0, input.length - output.length)) }] }
  },
}

// ── Strip HTML tags ───────────────────────────────────────────────────────

export const stripHtmlTags = {
  input: {
    label: 'HTML',
    placeholder: 'Paste HTML to turn into plain text…',
    sample: '<!DOCTYPE html>\n<html><head><title>Page</title><style>p { color: red }</style></head>\n<body>\n  <h1>Hello &amp; welcome</h1>\n  <p>This is <b>bold</b> and <a href="https://example.com">a link</a>.</p>\n  <ul><li>First</li><li>Second</li></ul>\n  <script>alert("hi")</script>\n  <table><tr><td>Cell 1</td><td>Cell 2</td></tr></table>\n</body></html>',
  },
  options: [
    { key: 'lineBreaks', label: 'Keep paragraphs and line breaks', type: 'toggle', default: true },
    { key: 'decode', label: 'Decode entities (&amp;amp; → &)', type: 'toggle', default: true },
    { key: 'collapse', label: 'Squeeze spaces like a browser does', type: 'toggle', default: true },
    { key: 'links', label: 'Keep link addresses after the link text', type: 'toggle', default: false },
  ],
  output: { label: 'Plain text', filename: 'text.txt' },
  run(input, options) {
    const output = htmlToText(input, options)
    return { output, stats: [{ label: 'Tags removed', value: formatCount(countTags(input)) }], note: input.trim() && !output ? 'No visible text was found in this HTML.' : undefined }
  },
}

// ── Smart quotes ──────────────────────────────────────────────────────────

export const smartQuotes = {
  input: { label: 'Text', sample: '"Don\'t worry," she said. "It\'s only the \'90s -- and it\'s \'fine\'..."' },
  options: [
    { key: 'direction', label: 'Convert', type: 'select', default: 'curly', choices: [{ value: 'curly', label: 'Straight to curly (" → “ ”)' }, { value: 'straight', label: 'Curly to straight (“ ” → ")' }] },
    { key: 'dashes', label: 'Dashes too (-- ↔ –, --- ↔ —)', type: 'toggle', default: true },
    { key: 'ellipsis', label: 'Ellipsis too (... ↔ …)', type: 'toggle', default: true },
  ],
  output: { label: 'Result', filename: 'quotes.txt' },
  run(input, options) {
    if (options.direction === 'straight') {
      let s = straightenQuotes(input)
      if (options.dashes) s = plainDashes(s)
      if (options.ellipsis) s = s.replace(/…/g, '...')
      return s
    }
    let s = smartenQuotes(input)
    if (options.dashes) s = smartenDashes(s)
    if (options.ellipsis) s = s.replace(/(?<!\.)\.\.\.(?!\.)/g, '…')
    const quotes = (input.match(/["']/g) || []).length
    return { output: s, stats: [{ label: 'Quotes converted', value: formatCount(quotes) }], note: /\d['"]/.test(input) ? 'Feet and inches (5\'10") also become curly quotes; change those by hand if needed.' : undefined }
  },
}
