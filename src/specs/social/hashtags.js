// Hashtag tools (TextTool specs):
//   textToHashtags     turn words and phrases into hashtags (#SummerVibes)
//   hashtagOrganizer   clean a hashtag list: remove duplicates, sort, cap, split into sets,
//                      and check the count against each platform's rules
import { graphemes, formatCount, numberOption, plural } from '../text/spec-utils.js'
import { findHashtags } from '../text/extract.js'
import { removeAccents } from '../text/case.js'
import { HASHTAG_RULES, CHANGE_NOTE } from './platform-data.js'

// What a hashtag can be made of on the big platforms: letters, marks, digits and
// underscores. It must contain at least one letter (#2024 is not a hashtag).
const PIECE = /[\p{L}\p{M}\p{N}_]+/gu
const HAS_LETTER = /\p{L}/u
const UPPER = /\p{Lu}/u
const LOWER = /\p{Ll}/u
const CAPITALS = /\p{Lu}/gu

const firstOf = word => String.fromCodePoint(word.codePointAt(0))

/** Capitalises a word, but leaves words with inner capitals (iPhone, NASA) as typed. */
function capitalize(word) {
  const first = firstOf(word)
  const rest = word.slice(first.length)
  return UPPER.test(rest) ? word : first.toUpperCase() + rest
}

/** One word with two or more capitals and no small letters (NASA, UK): an abbreviation, not caps lock. */
function isAbbreviation(text) {
  const words = (text.match(PIECE) || []).filter(word => HAS_LETTER.test(word))
  return words.length === 1 && !LOWER.test(words[0]) && (words[0].match(CAPITALS) || []).length >= 2
}

/**
 * One hashtag from a word or phrase, or null when it has no letters.
 *   style  pascal  #SummerVibes (each word capitalised: easier to read, and screen
 *                  readers say the words instead of spelling them out)
 *          lower   #summervibes
 *          keep    letters as typed, spaces removed
 *   ascii  remove accents (é → e) for platforms or audiences that need plain letters
 */
export function toHashtag(phrase, { style = 'pascal', ascii = false } = {}) {
  let text = phrase.normalize('NFC').replace(/(?<=\p{L})['’](?=\p{L})/gu, '')
  if (ascii) text = removeAccents(text)
  // A phrase typed in capitals (caps lock) is treated as lowercase before capitalising,
  // but one word in capitals (NASA) is an abbreviation and stays as written.
  if (style === 'pascal' && UPPER.test(text) && !LOWER.test(text) && !isAbbreviation(text)) text = text.toLowerCase()
  const words = text.match(PIECE) || []
  let body
  if (style === 'lower') body = words.join('').toLowerCase()
  else if (style === 'pascal') body = words.map(capitalize).join('')
  else body = words.join('')
  return HAS_LETTER.test(body) ? `#${body}` : null
}

/** Splits input into the words or phrases that become hashtags. A # also starts a new one. */
export function phrasesOf(text, split = 'phrases') {
  const marked = text.replace(/(^|\s)[#＃]+/gu, '$1\n')
  const parts = split === 'words' ? marked.split(/[\s,;]+/u) : marked.split(/[\r\n,;]+/u)
  return parts.map(part => part.trim()).filter(Boolean)
}

const key = tag => tag.normalize('NFC').toLowerCase()

/** Removes repeats, ignoring case (#Travel and #travel are the same hashtag everywhere). Keeps the first spelling. */
export function uniqueTags(tags) {
  const seen = new Set()
  return tags.filter(tag => {
    const k = key(tag)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

const SEPARATORS = { space: ' ', newline: '\n' }

export const textToHashtags = {
  input: {
    label: 'Words or phrases',
    placeholder: 'One phrase per line, or separated by commas…',
    sample: 'summer vibes, beach day\nno filter\nself-care Sunday\nNASA photos\niPhone tips\ncafé au lait\n2024\nSummer Vibes',
  },
  options: [
    {
      key: 'split', label: 'Make a hashtag from', type: 'select', default: 'phrases', choices: [
        { value: 'phrases', label: 'Each line or comma-separated phrase' },
        { value: 'words', label: 'Each word' },
      ],
    },
    {
      key: 'style', label: 'Letters', type: 'select', default: 'pascal', choices: [
        { value: 'pascal', label: 'Capitalise each word (#SummerVibes)' },
        { value: 'lower', label: 'All lowercase (#summervibes)' },
        { value: 'keep', label: 'As typed' },
      ],
      help: 'Capitalised words are easier to read, and screen readers can say them as words.',
    },
    { key: 'ascii', label: 'Remove accents (é → e)', type: 'toggle', default: false },
    { key: 'unique', label: 'Remove duplicates', type: 'toggle', default: true },
    { key: 'separator', label: 'Put hashtags', type: 'select', default: 'space', choices: [{ value: 'space', label: 'On one line, with spaces' }, { value: 'newline', label: 'One per line' }] },
  ],
  output: { label: 'Hashtags', filename: 'hashtags.txt' },
  run(input, options) {
    const phrases = phrasesOf(input, options.split)
    const made = []
    const skipped = []
    for (const phrase of phrases) {
      const tag = toHashtag(phrase, options)
      if (tag) made.push(tag)
      else skipped.push(phrase)
    }
    const tags = options.unique ? uniqueTags(made) : made
    const output = tags.join(SEPARATORS[options.separator] ?? ' ')
    const notes = []
    if (skipped.length) {
      const shown = skipped.slice(0, 5).map(s => `“${s}”`).join(', ')
      notes.push(`Skipped ${shown}${skipped.length > 5 ? ' and more' : ''}: a hashtag needs at least one letter.`)
    }
    return {
      output,
      stats: [
        { label: 'Hashtags', value: formatCount(tags.length) },
        { label: 'Duplicates removed', value: formatCount(made.length - tags.length) },
        { label: 'Skipped', value: formatCount(skipped.length) },
        { label: 'Characters', value: formatCount(graphemes(output).length) },
      ],
      note: notes.join(' ') || undefined,
    }
  },
}

// ── Organizer ─────────────────────────────────────────────────────────────

/**
 * Reads hashtags from text. mode: tags  only #words
 *                                 words every word, adding # where missing
 *                                 auto  #words, or every word when there are none
 */
export function readHashtags(text, mode = 'auto') {
  const tagged = findHashtags(text)
  if (mode === 'tags' || (mode === 'auto' && tagged.length)) return { tags: tagged, fromWords: false, skipped: [] }
  const tags = []
  const skipped = []
  for (const word of phrasesOf(text, 'words')) {
    const tag = toHashtag(word, { style: 'keep' })
    if (tag) tags.push(tag)
    else skipped.push(word)
  }
  return { tags, fromWords: true, skipped }
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })
const length = tag => graphemes(tag).length

/** Sorts hashtags: original | alpha | short | long. Stable, so ties keep their order. */
export function sortTags(tags, order = 'original') {
  const out = [...tags]
  if (order === 'alpha') out.sort((a, b) => collator.compare(a.slice(1), b.slice(1)))
  else if (order === 'short') out.sort((a, b) => length(a) - length(b) || collator.compare(a, b))
  else if (order === 'long') out.sort((a, b) => length(b) - length(a) || collator.compare(a, b))
  return out
}

/** Splits a list into sets of `size` (the last set may be smaller). */
export function chunk(items, size) {
  if (!size || size >= items.length) return items.length ? [items] : []
  const out = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** One row per platform: does a post with `count` hashtags follow its rules? */
export function hashtagChecks(count) {
  return HASHTAG_RULES.map(rule => {
    let status = 'Fits'
    if (rule.max !== undefined && count > rule.max) status = rule.over
    else if (rule.suggested !== undefined && count > rule.suggested) status = 'Allowed, but more than suggested'
    else if (rule.max === undefined && rule.suggested === undefined) status = 'No limit'
    return [rule.name, rule.rule, status]
  })
}

export const hashtagOrganizer = {
  input: {
    label: 'Hashtags',
    placeholder: 'Paste hashtags from a caption, a note or a spreadsheet…',
    sample: 'Sunset over the bay tonight 🌅 #sunset #Travel #beach #photography\n#Sunset #travelgram #beach #2024 #NoFilter #wanderlust #travel #goldenhour',
  },
  options: [
    {
      key: 'read', label: 'Take', type: 'select', default: 'auto', choices: [
        { value: 'auto', label: 'Hashtags, or every word when there are none' },
        { value: 'tags', label: 'Only words that start with #' },
        { value: 'words', label: 'Every word, adding # where missing' },
      ],
    },
    { key: 'unique', label: 'Remove duplicates (#Travel and #travel are the same)', type: 'toggle', default: true },
    { key: 'lowercase', label: 'Make every hashtag lowercase', type: 'toggle', default: false },
    {
      key: 'sort', label: 'Order', type: 'select', default: 'original', choices: [
        { value: 'original', label: 'As they appear' },
        { value: 'alpha', label: 'A to Z' },
        { value: 'short', label: 'Shortest first' },
        { value: 'long', label: 'Longest first' },
      ],
    },
    { key: 'max', label: 'Keep at most', type: 'number', default: '', min: 1, step: 1, help: 'Blank keeps them all. Instagram and TikTok allow 5 per post.' },
    { key: 'setSize', label: 'Split into sets of', type: 'number', default: '', min: 1, step: 1, help: 'Blank keeps one list. Sets are separated by a blank line, ready to use on different posts.' },
    { key: 'separator', label: 'Put hashtags', type: 'select', default: 'space', choices: [{ value: 'space', label: 'On one line, with spaces' }, { value: 'newline', label: 'One per line' }] },
  ],
  output: { label: 'Organized hashtags', filename: 'hashtags.txt' },
  run(input, options) {
    const { tags: found, fromWords, skipped } = readHashtags(input, options.read)
    let tags = options.lowercase ? found.map(tag => tag.toLowerCase()) : found
    if (options.unique) tags = uniqueTags(tags)
    const unique = tags.length
    tags = sortTags(tags, options.sort)
    const max = numberOption(options.max, null, 1)
    if (max) tags = tags.slice(0, Math.floor(max))
    const size = numberOption(options.setSize, null, 1)
    const sets = chunk(tags, size ? Math.floor(size) : 0)
    const sep = SEPARATORS[options.separator] ?? ' '
    const output = sets.map(set => set.join(sep)).join('\n\n')
    const perPost = sets.reduce((most, set) => Math.max(most, set.length), 0)

    const stats = [{ label: 'Found', value: formatCount(found.length) }]
    if (options.unique) stats.push({ label: 'Duplicates removed', value: formatCount(found.length - unique) })
    stats.push({ label: 'In the result', value: formatCount(tags.length) })
    if (sets.length > 1) stats.push({ label: 'Sets', value: formatCount(sets.length) })

    const notes = []
    if (input.trim() && !found.length) notes.push(options.read === 'tags' ? 'No #hashtags found. Choose “Every word” to turn plain words into hashtags.' : 'No hashtags found.')
    else if (fromWords && options.read === 'auto') notes.push('No #hashtags found, so every word became one.')
    if (skipped.length) notes.push(`${plural(skipped.length, 'word')} without letters skipped.`)
    if (found.length) notes.push(`Rules below are for ${sets.length > 1 ? 'your largest set' : 'one post'} of ${plural(perPost, 'hashtag')}. ${CHANGE_NOTE}`)
    return {
      output,
      stats,
      table: found.length ? { columns: ['Where', 'Rule', 'Your hashtags'], rows: hashtagChecks(perPost) } : undefined,
      note: notes.join(' ') || undefined,
    }
  },
}
