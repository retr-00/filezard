// Caption tools (TextTool specs):
//   captionFormatter    tidy a caption: keep empty lines, trim line ends, move or remove the
//                       hashtags at the end of lines, and check it against Instagram's limits
//   captionLineBreaks   the same spec with hashtags left alone: it only keeps the line breaks
//
// Some apps drop empty lines when a caption or bio is posted. A line holding an invisible
// character (U+2800 BRAILLE PATTERN BLANK, shown as empty space) is not empty, so it stays.
import { graphemes, formatCount, plural, preset } from '../text/spec-utils.js'
import { findHashtags, findMentions } from '../text/extract.js'
import { uniqueTags } from './hashtags.js'
import { INSTAGRAM_HASHTAG_LIMIT, CHANGE_NOTE } from './platform-data.js'

export const BRAILLE_BLANK = '\u2800'
export const INSTAGRAM_CAPTION_LIMIT = 2200

const FILLERS = { invisible: BRAILLE_BLANK, dot: '.', none: '' }

// A line holding only spaces, invisible fillers or a single full stop (the visible filler)
// counts as empty, so formatting twice changes nothing.
const BLANK = /^[\s\u2800\u3164\u200B\u200C\u200D\u2060\uFEFF]*\.?[\s\u2800\u3164\u200B\u200C\u200D\u2060\uFEFF]*$/u
// A hashtag token, allowing a full stop or comma straight after it.
const TAG_TOKEN = /^[#＃][\p{L}\p{M}\p{N}_]*\p{L}[\p{L}\p{M}\p{N}_]*[.,!?]*$/u
// A # that starts a hashtag inside a sentence (same rule as the hashtag extractor).
const INLINE_HASH = /(?<![\p{L}\p{N}\p{M}_&#])[#＃](?=[\p{L}\p{M}\p{N}_]*\p{L})/gu

const isBlank = line => BLANK.test(line)

/** Splits the run of hashtags at the end of a line from the rest: { text, tags }. */
export function splitTrailingTags(line) {
  const tokens = line.split(/(\s+)/u)
  let end = tokens.length
  const tags = []
  while (end > 0) {
    const token = tokens[end - 1]
    if (token === '' || /^\s+$/u.test(token)) end--
    else if (TAG_TOKEN.test(token)) {
      tags.unshift(token.replace(/[.,!?]+$/u, ''))
      end--
    } else break
  }
  if (!tags.length) return { text: line, tags }
  return { text: tokens.slice(0, end).join('').trimEnd(), tags }
}

/**
 * Formats a caption. Options:
 *   blankLines  invisible | dot | none   what goes on empty lines
 *   squeeze     runs of empty lines become one
 *   trimEnds    remove spaces at the end of lines
 *   hashtags    keep | end | remove      what happens to the hashtags at the end of lines
 *               (hashtags inside a sentence stay; "remove" keeps their word without the #)
 *   spacer      empty lines between the caption and the moved hashtags
 *   dedupeTags  drop repeated hashtags when moving them
 */
export function formatCaption(text, { blankLines = 'invisible', squeeze = true, trimEnds = true, hashtags = 'keep', spacer = 1, dedupeTags = true } = {}) {
  let lines = text.split(/\r\n|\r|\n/)
  if (trimEnds) lines = lines.map(line => line.trimEnd())
  const moved = []
  if (hashtags === 'end' || hashtags === 'remove') {
    const kept = []
    for (const line of lines) {
      if (isBlank(line)) { kept.push(''); continue }
      const { text: rest, tags } = splitTrailingTags(line)
      moved.push(...tags)
      if (tags.length && !rest.trim()) continue // the line held only hashtags
      kept.push(hashtags === 'remove' ? rest.replace(INLINE_HASH, '') : rest)
    }
    lines = kept
  }
  lines = lines.map(line => (isBlank(line) ? '' : line))
  if (squeeze) lines = lines.filter((line, i) => line !== '' || i === 0 || lines[i - 1] !== '')
  while (lines.length && lines[0] === '') lines.shift()
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  if (hashtags === 'end' && moved.length) {
    const tags = dedupeTags ? uniqueTags(moved) : moved
    if (lines.length) for (let i = 0; i < Math.max(0, Math.floor(spacer || 0)); i++) lines.push('')
    lines.push(tags.join(' '))
  }
  const filler = FILLERS[blankLines] ?? BRAILLE_BLANK
  return lines.map(line => (line === '' ? filler : line)).join('\n')
}

const CAPTION_SAMPLE = 'Golden hour at the pier 🌅   \n\n\n' +
  'We nearly missed it, but the light was worth the wait.   \n' +
  'Tag someone you would watch it with! #sunset #goldenhour\n\n' +
  'I love #photography walks like this.\n\n' +
  '#travel #Sunset #beachlife'

export const captionFormatter = {
  input: { label: 'Caption', placeholder: 'Paste your caption or bio…', sample: CAPTION_SAMPLE, rows: 10 },
  options: [
    {
      key: 'blankLines', label: 'Empty lines', type: 'select', default: 'invisible', choices: [
        { value: 'invisible', label: 'Keep them with an invisible character' },
        { value: 'dot', label: 'Keep them with a full stop (.)' },
        { value: 'none', label: 'Leave them empty' },
      ],
      help: 'Some apps drop empty lines when you post. The invisible character (U+2800) shows as empty space; screen readers may call it a blank braille cell.',
    },
    { key: 'squeeze', label: 'Use one empty line between paragraphs', type: 'toggle', default: true },
    { key: 'trimEnds', label: 'Remove spaces at the end of lines', type: 'toggle', default: true, help: 'A space before a line break can make some apps drop the break.' },
    {
      key: 'hashtags', label: 'Hashtags at the end of lines', type: 'select', default: 'end', choices: [
        { value: 'keep', label: 'Leave them where they are' },
        { value: 'end', label: 'Move them to the end of the caption' },
        { value: 'remove', label: 'Remove them' },
      ],
      help: 'Hashtags inside a sentence stay where they are. Removing keeps their word without the #.',
    },
    { key: 'spacer', label: 'Empty lines before the hashtags', type: 'number', default: 1, min: 0, max: 10, step: 1, show: v => v.hashtags === 'end' },
    { key: 'dedupeTags', label: 'Remove repeated hashtags', type: 'toggle', default: true, show: v => v.hashtags === 'end' },
  ],
  output: { label: 'Formatted caption', filename: 'caption.txt', rows: 10 },
  run(input, options) {
    const output = formatCaption(input, options)
    const tags = findHashtags(output).length
    const left = INSTAGRAM_CAPTION_LIMIT - output.length
    const lines = output ? output.split('\n').length : 0
    const notes = []
    if (left < 0) notes.push(`Instagram captions stop at ${formatCount(INSTAGRAM_CAPTION_LIMIT)} characters; this is ${plural(-left, 'character')} over.`)
    if (tags > INSTAGRAM_HASHTAG_LIMIT) notes.push(`Instagram and TikTok allow ${INSTAGRAM_HASHTAG_LIMIT} hashtags per post; this caption has ${formatCount(tags)}.`)
    if (options.blankLines === 'invisible' && output.includes(BRAILLE_BLANK)) notes.push('Empty lines now hold an invisible character, so copy the result rather than retyping it.')
    notes.push(CHANGE_NOTE)
    return {
      output,
      stats: [
        { label: 'Characters', value: formatCount(graphemes(output).length) },
        { label: 'Instagram limit', value: left >= 0 ? `${formatCount(left)} left` : `${formatCount(-left)} over`, hint: `of ${formatCount(INSTAGRAM_CAPTION_LIMIT)}, emoji count 2` },
        { label: 'Hashtags', value: formatCount(tags) },
        { label: 'Mentions', value: formatCount(findMentions(output).length) },
        { label: 'Lines', value: formatCount(lines) },
      ],
      note: notes.join(' '),
    }
  },
}

export const captionLineBreaks = preset(captionFormatter, {
  fixed: { hashtags: 'keep' },
  hide: ['spacer', 'dedupeTags'],
  defaults: { squeeze: false },
  input: {
    label: 'Caption or bio',
    placeholder: 'Type with empty lines where you want them…',
    sample: 'Weekend plans:   \n\n☕ Slow breakfast\n🚲 Bike ride by the river\n📚 A new book\n\n\nWhat are yours? 👇',
    rows: 10,
  },
  output: { label: 'Text with line breaks kept', filename: 'caption.txt', rows: 10 },
})
