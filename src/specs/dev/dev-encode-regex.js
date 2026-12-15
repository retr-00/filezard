// Regex tools on the TextTool shell: Regex Splitter, Regex Match Extractor and
// Regex Escape. The splitter and extractor run the user's pattern through
// runRegex (a Web Worker with a time limit); escaping is plain string work.
import { formatCount } from '../text/spec-utils.js'
import { parsePatternInput, combineFlags } from './dev-encode-regex-core.js'
import { runRegex } from './dev-encode-regex-run.js'

// Toggles shared by the regex tools (g is always on: they work on every match).
const FLAG_OPTIONS = [
  { key: 'ignoreCase', label: 'Ignore case (i)', type: 'toggle', default: false },
  { key: 'multiline', label: '^ and $ match at every line (m)', type: 'toggle', default: false },
  { key: 'dotAll', label: 'Dot also matches line breaks (s)', type: 'toggle', default: false },
  { key: 'unicode', label: 'Unicode mode (u)', type: 'toggle', default: false, help: 'Needed for \\p{…} classes and to treat emoji as one character.' },
]

/** The pattern and flags from the options; a /pattern/flags literal in the pattern box adds its flags. */
export function patternFromOptions(o) {
  const { source, flags, literal } = parsePatternInput(o.pattern ?? '')
  return { source, flags: combineFlags(flags, o.ignoreCase ? 'i' : '', o.multiline ? 'm' : '', o.dotAll ? 's' : '', o.unicode ? 'u' : '', 'g'), literal }
}

/** Tells the user when the pattern box was read as a /pattern/flags literal. */
const literalNote = (literal, source) => (literal ? `The slashes were read as a /pattern/flags literal, so the pattern is ${source}. To match slashes, write \\/ instead.` : '')

const csvCell = value => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

/** The download for a JSON or CSV result; plain lists keep the spec's .txt name. */
const downloadAs = (stem, format) => (format === 'json' ? { filename: `${stem}.json`, type: 'application/json' }
  : format === 'csv' ? { filename: `${stem}.csv`, type: 'text/csv' }
    : { filename: `${stem}.txt`, type: 'text/plain' })

// ── Splitter ──────────────────────────────────────────────────────────────

export const regexSplitter = {
  input: {
    label: 'Text to split',
    placeholder: 'Paste the text to cut into pieces…',
    sample: 'apples, pears;bananas | cherries\nlemons,,limes',
    sampleOptions: { pattern: '\\s*[,;|\\n]\\s*' },
  },
  options: [
    { key: 'pattern', label: 'Split where this pattern matches', type: 'text', default: '[,;]', placeholder: '\\s*,\\s* or /\\d+/', wide: true, help: 'A regular expression. You can also paste a /pattern/flags literal.' },
    ...FLAG_OPTIONS,
    { key: 'keepSeparators', label: 'Keep the separators as their own pieces', type: 'toggle', default: false },
    { key: 'trim', label: 'Trim spaces around each piece', type: 'toggle', default: true },
    { key: 'removeEmpty', label: 'Leave out empty pieces', type: 'toggle', default: true },
    {
      key: 'join', label: 'Write the pieces as', type: 'select', default: 'lines',
      choices: [{ value: 'lines', label: 'One per line' }, { value: 'numbered', label: 'A numbered list' }, { value: 'json', label: 'A JSON array' }],
    },
  ],
  monospace: true,
  output: { label: 'Pieces', filename: 'pieces.txt' },
  async run(input, o) {
    const { source, flags, literal } = patternFromOptions(o)
    if (!source) return { output: '', note: 'Type a pattern to split at.' }
    const result = await runRegex({ op: 'split', source, flags, text: input, options: { keepSeparators: o.keepSeparators, trim: o.trim, removeEmpty: o.removeEmpty } })
    if (result.cancelled) return { output: '' }
    if (result.error) return { output: '', error: result.error, note: literalNote(literal, source) }
    const { pieces } = result
    const output = o.join === 'json' ? JSON.stringify(pieces, null, 2)
      : o.join === 'numbered' ? pieces.map((p, i) => `${i + 1}. ${p}`).join('\n')
        : pieces.join('\n')
    const multiLine = o.join === 'lines' && pieces.some(p => /[\r\n]/.test(p))
    return {
      output,
      ...downloadAs('pieces', o.join),
      stats: [{ label: 'Pieces', value: formatCount(pieces.length) }],
      note: [
        literalNote(literal, source),
        result.capped ? `Stopped after ${formatCount(pieces.length)} pieces.` : '',
        multiLine ? 'Some pieces contain line breaks; choose “A JSON array” to keep them apart.' : '',
      ].filter(Boolean).join(' '),
    }
  },
}

// ── Match extractor ───────────────────────────────────────────────────────

export const regexMatchExtractor = {
  input: {
    label: 'Text to search',
    placeholder: 'Paste text to pull matches out of…',
    sample: 'Order #1042 shipped to ada@example.com on 2024-05-01.\nOrder #1043 shipped to grace@example.org on 2024-05-03.\nOrder #1044 was cancelled.',
    sampleOptions: { pattern: '#(?<order>\\d+) shipped to (?<email>\\S+) on (?<date>\\d{4}-\\d{2}-\\d{2})', group: 'email' },
  },
  options: [
    { key: 'pattern', label: 'Pattern', type: 'text', default: '\\d+', placeholder: '[\\w.+-]+@[\\w-]+\\.[\\w.]+', wide: true, help: 'A regular expression. You can also paste a /pattern/flags literal.' },
    { key: 'group', label: 'Take', type: 'text', default: '', placeholder: 'The whole match', help: 'Leave blank for the whole match, or give a group number (1) or name (year).' },
    {
      key: 'format', label: 'Write the matches as', type: 'select', default: 'lines',
      choices: [
        { value: 'lines', label: 'One per line' },
        { value: 'comma', label: 'Comma-separated' },
        { value: 'json', label: 'A JSON array' },
        { value: 'csv', label: 'CSV with every group' },
      ],
    },
    ...FLAG_OPTIONS,
    { key: 'unique', label: 'Leave out repeats', type: 'toggle', default: false },
  ],
  monospace: true,
  output: { label: 'Matches', filename: 'matches.txt' },
  async run(input, o) {
    const { source, flags, literal } = patternFromOptions(o)
    if (!source) return { output: '', note: 'Type a pattern to look for.' }
    const result = await runRegex({ op: 'extract', source, flags, text: input, options: { group: o.group } })
    if (result.cancelled) return { output: '' }
    if (result.error) return { output: '', error: result.error, note: literalNote(literal, source) }
    let values = result.values
    if (o.unique) values = [...new Set(values)]
    let output
    if (o.format === 'csv') {
      const header = result.columns.slice(2).map(csvCell).join(',')
      const seen = new Set()
      const lines = result.matches
        .map(m => [m.text, ...m.groups.map(g => g.text ?? '')].map(csvCell).join(','))
        .filter(line => !o.unique || (!seen.has(line) && seen.add(line)))
      output = [header, ...lines].join('\n')
    } else if (o.format === 'json') output = JSON.stringify(values, null, 2)
    else if (o.format === 'comma') output = values.join(', ')
    else output = values.join('\n')
    const notes = []
    if (literal) notes.push(literalNote(literal, source))
    if (!result.total) notes.push('No matches.')
    if (result.capped) notes.push(`Stopped after ${formatCount(result.total)} matches.`)
    if (result.rows.length < result.total) notes.push(`The table shows the first ${formatCount(result.rows.length)}.`)
    return {
      output,
      ...downloadAs('matches', o.format),
      stats: [
        { label: 'Matches', value: formatCount(result.total) },
        { label: 'Different values', value: formatCount(new Set(result.values).size) },
      ],
      table: result.rows.length ? { columns: result.columns, rows: result.rows } : undefined,
      note: notes.join(' '),
    }
  },
}

// ── Escape ────────────────────────────────────────────────────────────────

// Characters each regex dialect treats as special (escaping them makes them literal).
export const REGEX_FLAVORS = {
  js: { label: 'JavaScript', chars: '\\^$.*+?()[]{}|/' },
  pcre: { label: 'PCRE: PHP preg_quote and Perl', chars: '.\\+*?[^]$(){}=!<>|:-#/' },
  python: { label: 'Python (re.escape)', chars: '()[]{}?*+-|^$\\.&~# \t\n\r\v\f' },
  java: { label: 'Java', chars: '\\^$.|?*+()[]{}' },
  dotnet: { label: '.NET (Regex.Escape)', chars: '\\*+?|{[()^$.# \t\n\r\f' },
  go: { label: 'Go and RE2 (QuoteMeta)', chars: '\\.+*?()|[]{}^$' },
  rust: { label: 'Rust (regex::escape)', chars: '\\.+*?()|[]{}^$#&-~' },
  ere: { label: 'POSIX extended (grep -E, awk)', chars: '\\.[]()*+?{}|^$' },
  bre: { label: 'POSIX basic (grep, sed)', chars: '\\.[]*^$' },
}
const DOTNET_WHITESPACE = { '\t': '\\t', '\n': '\\n', '\r': '\\r', '\f': '\\f', ' ': '\\ ' }

/** Escapes text so a regex in that dialect matches it literally. */
export function escapeRegex(text, flavor = 'js') {
  const set = REGEX_FLAVORS[flavor]?.chars
  if (!set) throw new Error(`Unknown regex dialect “${flavor}”.`)
  let out = ''
  for (const ch of text) {
    if (!set.includes(ch)) out += ch
    else if (flavor === 'dotnet' && DOTNET_WHITESPACE[ch]) out += DOTNET_WHITESPACE[ch]
    else out += `\\${ch}`
  }
  return out
}

/** Removes backslashes in front of characters that are not letters or digits (\. → ., but \d stays). */
export function unescapeRegex(text) {
  return text.replace(/\\([^A-Za-z0-9])/g, '$1')
}

/** Writes a pattern for pasting into code: as is, as a JavaScript /…/ literal, or inside a "…" string. */
export function wrapPattern(pattern, as = 'plain', flags = '') {
  if (as === 'literal') return `/${pattern}/${flags}`
  if (as === 'string') return `"${pattern.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`
  return pattern
}

export const regexEscape = {
  input: { label: 'Text to match literally', placeholder: 'Type text that contains . * ? ( ) [ ] and other special characters…', sample: 'Price: $9.99 (incl. tax)? [sale]' },
  options: [
    {
      key: 'mode', label: 'Direction', type: 'select', default: 'escape',
      choices: [{ value: 'escape', label: 'Escape special characters' }, { value: 'unescape', label: 'Remove escapes' }],
    },
    {
      key: 'flavor', label: 'Regex dialect', type: 'select', default: 'js', show: v => v.mode === 'escape',
      choices: Object.entries(REGEX_FLAVORS).map(([value, { label }]) => ({ value, label })),
    },
    { key: 'eachLine', label: 'Treat each line as its own text', type: 'toggle', default: false, show: v => v.mode === 'escape' },
    { key: 'alternation', label: 'Join the lines into one pattern (a|b|c)', type: 'toggle', default: false, show: v => v.mode === 'escape' && v.eachLine },
    {
      key: 'wrap', label: 'Write the result as', type: 'select', default: 'plain', show: v => v.mode === 'escape',
      choices: [
        { value: 'plain', label: 'The pattern only' },
        { value: 'literal', label: 'A JavaScript literal (/…/)' },
        { value: 'string', label: 'A string in quotes (backslashes doubled)' },
      ],
    },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'pattern.txt' },
  run(input, o) {
    if (o.mode === 'unescape') return unescapeRegex(input)
    let pattern
    if (o.eachLine) {
      const lines = input.split(/\r\n|\r|\n/).filter(line => line !== '').map(line => escapeRegex(line, o.flavor))
      if (o.alternation) {
        const unique = [...new Set(lines)]
        pattern = unique.length > 1 ? `(?:${unique.join('|')})` : (unique[0] ?? '')
        if (o.flavor === 'bre') pattern = unique.join('\\|')
        if (o.flavor === 'ere' && unique.length > 1) pattern = `(${unique.join('|')})`
      } else pattern = lines.join('\n')
    } else pattern = escapeRegex(input, o.flavor)
    const output = o.eachLine && !o.alternation ? pattern.split('\n').map(p => wrapPattern(p, o.wrap)).join('\n') : wrapPattern(pattern, o.wrap)
    const escaped = (input.match(new RegExp(`[${REGEX_FLAVORS[o.flavor].chars.replace(/[\\\]^-]/g, '\\$&')}]`, 'g')) || []).length
    const notes = []
    if (o.flavor === 'js' && input.includes('-')) notes.push('Hyphens are left alone: they only need escaping inside [ ] classes.')
    if (o.flavor === 'bre' && o.eachLine && o.alternation) notes.push('Basic POSIX patterns have no standard “or”; \\| works in GNU grep and sed.')
    return {
      output,
      stats: [{ label: 'Characters escaped', value: formatCount(escaped) }],
      note: notes.join(' '),
    }
  },
}
