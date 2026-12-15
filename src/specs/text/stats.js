// Counting and analysing text: words, characters, sentences, paragraphs,
// lines, reading time and readability. Each counter page is its own spec;
// they share the functions below.
import { graphemes, splitLines, numberOption, formatCount, plural } from './spec-utils.js'

// ── Words ─────────────────────────────────────────────────────────────────

// Chinese and Japanese are written without spaces, so each of these
// characters counts as a word (the convention word processors use).
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu
const HAS_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const HAS_WORD_CHAR = /[\p{L}\p{N}]/u

/** Words separated by spaces that contain a letter or digit, plus one per CJK character. */
export function countWords(text) {
  if (!text) return 0
  const cjk = (text.match(CJK) || []).length
  const tokens = text.replace(CJK, ' ').split(/\s+/)
  let words = 0
  for (const token of tokens) if (HAS_WORD_CHAR.test(token)) words++
  return words + cjk
}

const WORD = /[\p{L}\p{N}\p{M}]+(?:['’\-][\p{L}\p{N}\p{M}]+)*/gu

/** The words themselves (letters and digits, keeping inner apostrophes and hyphens), for frequency lists. */
export function wordList(text) {
  if (!text) return []
  const words = []
  for (const match of text.matchAll(WORD)) {
    const word = match[0]
    if (HAS_CJK.test(word)) {
      // Split runs of CJK characters into single characters, keep other parts whole.
      for (const part of word.split(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/u)) if (part) words.push(part)
    } else words.push(word)
  }
  return words
}

// ── Characters ────────────────────────────────────────────────────────────

const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\p{Regional_Indicator}/u

/** Counts by user-perceived character, so an emoji with a skin tone or a flag is one character. */
export function characterStats(text) {
  const chars = graphemes(text)
  const counts = { characters: chars.length, letters: 0, digits: 0, spaces: 0, lineBreaks: 0, punctuation: 0, emoji: 0, other: 0 }
  for (const ch of chars) {
    if (ch === '\n' || ch === '\r\n' || ch === '\r') counts.lineBreaks++
    else if (/^\s+$/u.test(ch)) counts.spaces++
    else if (EMOJI.test(ch)) counts.emoji++
    else if (/^\p{L}/u.test(ch)) counts.letters++
    else if (/^\p{N}/u.test(ch)) counts.digits++
    else if (/^[\p{P}\p{S}]/u.test(ch)) counts.punctuation++
    else counts.other++
  }
  counts.withoutSpaces = counts.characters - counts.spaces - counts.lineBreaks
  counts.bytes = new TextEncoder().encode(text).length
  counts.codeUnits = text.length
  return counts
}

// ── Sentences ─────────────────────────────────────────────────────────────

// Abbreviations that are followed by a full stop but do not end a sentence.
const TITLES = new Set(['mr', 'mrs', 'ms', 'mx', 'dr', 'prof', 'rev', 'fr', 'st', 'gen', 'sen', 'rep', 'gov', 'capt', 'col', 'lt', 'sgt', 'vs', 'cf', 'e.g', 'i.e', 'approx', 'ca'])
const BEFORE_NUMBER = new Set(['no', 'nos', 'fig', 'figs', 'vol', 'p', 'pp', 'ch', 'sec', 'art', 'ed'])

// The lookbehinds start each attempt at the beginning of a run of marks, so a long run is tried once, not once per mark.
const ENDING = /(?<![。！？])[。！？]+["'”’」』）)\]]*|(?<![.!?…])[.!?…]+["'”’)\]]*(?=\s|$)/gu

/** Splits text into sentences. Blank lines always end a sentence (headings, list blocks). */
export function splitSentences(text) {
  const sentences = []
  if (!text) return sentences
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    let start = 0
    for (const match of block.matchAll(ENDING)) {
      const end = match.index + match[0].length
      const marks = match[0].replace(/["'”’)\]]+$/u, '')
      const nextChar = block.slice(end).match(/^\s*(\S)/u)?.[1]
      if (/^[.…]+$/.test(marks)) {
        // "approx. five", "Inc. in town", "Well... maybe": a lowercase word continues the sentence.
        if (nextChar && /\p{Ll}/u.test(nextChar)) continue
        if (marks === '.') {
          const previous = block.slice(start, match.index).match(/([\p{L}.]+)$/u)?.[1] || ''
          const word = previous.toLowerCase()
          if (TITLES.has(word)) continue
          if (BEFORE_NUMBER.has(word) && nextChar && /\p{N}/u.test(nextChar)) continue
          // Initials: "J. R. R. Tolkien".
          if (/^\p{Lu}$/u.test(previous) && nextChar && /\p{Lu}/u.test(nextChar)) continue
        }
      }
      const sentence = block.slice(start, end).trim()
      if (HAS_WORD_CHAR.test(sentence)) sentences.push(sentence)
      start = end
    }
    const rest = block.slice(start).trim()
    if (HAS_WORD_CHAR.test(rest)) sentences.push(rest)
  }
  return sentences
}

export const countSentences = text => splitSentences(text).length

// ── Paragraphs and lines ──────────────────────────────────────────────────

/** Paragraphs are separated by blank lines, or by any line break when eachLine is true. */
export function splitParagraphs(text, { eachLine = false } = {}) {
  if (!text) return []
  const normal = text.replace(/\r\n?/g, '\n')
  const blocks = eachLine ? normal.split('\n') : normal.split(/\n[ \t\u00A0]*\n/)
  return blocks.map(block => block.trim()).filter(block => block.length > 0)
}

export function lineStats(text, { blankIsEmpty = true } = {}) {
  const { lines } = splitLines(text)
  let empty = 0
  let longest = 0
  let total = 0
  for (const line of lines) {
    const length = graphemes(line).length
    if (blankIsEmpty ? line.trim() === '' : line === '') empty++
    longest = Math.max(longest, length)
    total += length
  }
  return { lines: lines.length, empty, nonEmpty: lines.length - empty, longest, average: lines.length ? total / lines.length : 0 }
}

// ── Time and readability ──────────────────────────────────────────────────

/** "45 sec", "3 min 20 sec", "1 hr 5 min". */
export function formatDuration(minutes) {
  const seconds = Math.round(minutes * 60)
  if (seconds < 60) return `${seconds} sec`
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h) return m ? `${h} hr ${m} min` : `${h} hr`
  return s ? `${m} min ${s} sec` : `${m} min`
}

export const DEFAULT_READING_WPM = 238
export const DEFAULT_SPEAKING_WPM = 140

/** Estimated English syllables in a word: vowel groups, minus silent endings. */
export function countSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return 0
  if (w.length <= 3) return 1
  let count = (w.match(/[aeiouy]+/g) || []).length
  if (/[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) count-- // make, but not table
  else if (/[^aeiouy]ed$/.test(w) && !/[td]ed$/.test(w)) count-- // jumped, but not wanted
  else if (/[^aeiouy]es$/.test(w) && !/(?:[sxz]|[cs]h|[cg])es$/.test(w)) count-- // makes, but not boxes or places
  return Math.max(1, count)
}

/** Flesch Reading Ease and Flesch–Kincaid grade, for English text. */
export function readability(words, sentences) {
  if (!words.length || !sentences) return null
  const syllables = words.reduce((sum, word) => sum + countSyllables(word), 0)
  const wordsPerSentence = words.length / sentences
  const syllablesPerWord = syllables / words.length
  return {
    syllables,
    ease: 206.835 - 1.015 * wordsPerSentence - 84.6 * syllablesPerWord,
    grade: 0.39 * wordsPerSentence + 11.8 * syllablesPerWord - 15.59,
  }
}

export function easeLabel(score) {
  if (score >= 90) return 'Very easy'
  if (score >= 80) return 'Easy'
  if (score >= 70) return 'Fairly easy'
  if (score >= 60) return 'Plain English'
  if (score >= 50) return 'Fairly hard'
  if (score >= 30) return 'Hard'
  return 'Very hard'
}

export const STOP_WORDS = new Set(('a about above after again against all am an and any are as at be because been before being below between both but by ' +
  'can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it ' +
  "its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than " +
  "that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who " +
  "whom why will with would you your yours yourself yourselves i'm it's don't can't won't isn't aren't wasn't weren't i've you're we're they're " +
  "that's there's let's also one get got like may might must shall us").split(/\s+/))

/** Word frequencies, most common first; ties keep first-seen order. */
export function wordFrequencies(words, { skipStopWords = false, minLength = 1 } = {}) {
  const counts = new Map()
  for (const word of words) {
    const key = word.toLowerCase().replace(/’/g, "'")
    if (key.length < minLength || (skipStopWords && STOP_WORDS.has(key))) continue
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return [...counts].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count)
}

const round1 = n => Math.round(n * 10) / 10
const percent = (part, whole) => (whole ? `${round1((part / whole) * 100)}%` : '0%')
const MAX_ROWS = 500

// ── Specs ─────────────────────────────────────────────────────────────────

const INPUT = { label: 'Your text', placeholder: 'Type or paste your text here…' }
const PROSE_SAMPLE = 'Writing is easier to judge when you can measure it. This tool counts words, sentences and paragraphs as you type.\n\n' +
  'Dr. Rivera reviewed the draft on 3 March. She trimmed it by 12% and asked: "Can we say it in fewer words?" We could!\n\n' +
  'Short paragraphs, plain words and active verbs make text faster to read. 文章 also counts Chinese characters.'

export const wordCounter = {
  input: { ...INPUT, sample: PROSE_SAMPLE },
  output: false,
  run(input) {
    const words = countWords(input)
    const chars = characterStats(input)
    return {
      stats: [
        { label: 'Words', value: formatCount(words) },
        { label: 'Characters', value: formatCount(chars.characters) },
        { label: 'Characters without spaces', value: formatCount(chars.withoutSpaces) },
        { label: 'Sentences', value: formatCount(countSentences(input)) },
        { label: 'Paragraphs', value: formatCount(splitParagraphs(input).length) },
        { label: 'Reading time', value: formatDuration(words / DEFAULT_READING_WPM), hint: `at ${DEFAULT_READING_WPM} words a minute` },
      ],
    }
  },
}

export const characterCounter = {
  input: { ...INPUT, sample: 'Café ☕ costs €3.50 — a bargain! 👍🏽\nNew line, 2nd line.' },
  output: false,
  options: [
    { key: 'limit', label: 'Character limit (optional)', type: 'number', default: '', min: 1, step: 1, help: 'For example 60 for a page title, 160 for a meta description or 280 for a post.' },
    { key: 'table', label: 'Show how often each character appears', type: 'toggle', default: false },
  ],
  run(input, options) {
    const c = characterStats(input)
    const stats = [
      { label: 'Characters', value: formatCount(c.characters) },
      { label: 'Without spaces', value: formatCount(c.withoutSpaces) },
      { label: 'Letters', value: formatCount(c.letters) },
      { label: 'Digits', value: formatCount(c.digits) },
      { label: 'Spaces', value: formatCount(c.spaces) },
      { label: 'Punctuation and symbols', value: formatCount(c.punctuation) },
      { label: 'Emoji', value: formatCount(c.emoji) },
      { label: 'Line breaks', value: formatCount(c.lineBreaks) },
      { label: 'Size in UTF-8', value: plural(c.bytes, 'byte') },
    ]
    const limit = numberOption(options.limit, null, 1)
    if (limit) {
      const left = limit - c.characters
      stats.unshift({ label: left >= 0 ? 'Characters left' : 'Over the limit by', value: formatCount(Math.abs(left)), hint: `limit ${formatCount(limit)}` })
    }
    let table
    if (options.table && input) {
      const counts = new Map()
      for (const ch of graphemes(input)) counts.set(ch, (counts.get(ch) || 0) + 1)
      const rows = [...counts].sort((a, b) => b[1] - a[1]).slice(0, MAX_ROWS).map(([ch, count]) => [
        describeChar(ch),
        Array.from(ch, cp => `U+${cp.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`).join(' '),
        formatCount(count),
      ])
      table = { columns: ['Character', 'Code point', 'Count'], rows }
    }
    return { stats, table, note: c.codeUnits !== c.characters && c.characters ? 'Emoji and accented letters made of several code points count as one character here.' : undefined }
  },
}

function describeChar(ch) {
  if (ch === ' ') return '(space)'
  if (ch === '\n' || ch === '\r\n' || ch === '\r') return '(line break)'
  if (ch === '\t') return '(tab)'
  if (/^\s$/u.test(ch)) return '(other space)'
  return ch
}

export const readingTime = {
  input: { ...INPUT, sample: PROSE_SAMPLE },
  output: false,
  options: [
    { key: 'readWpm', label: 'Reading speed', type: 'number', default: DEFAULT_READING_WPM, min: 50, max: 1500, step: 10, unit: 'wpm', help: 'Silent reading is usually 200–260 words a minute.' },
    { key: 'speakWpm', label: 'Speaking speed', type: 'number', default: DEFAULT_SPEAKING_WPM, min: 50, max: 400, step: 10, unit: 'wpm', help: 'Talks and voice-overs are usually 120–160 words a minute.' },
  ],
  run(input, options) {
    const words = countWords(input)
    const read = numberOption(options.readWpm, DEFAULT_READING_WPM, 1)
    const speak = numberOption(options.speakWpm, DEFAULT_SPEAKING_WPM, 1)
    return {
      stats: [
        { label: 'Reading time', value: formatDuration(words / read), hint: `at ${formatCount(read)} wpm` },
        { label: 'Speaking time', value: formatDuration(words / speak), hint: `at ${formatCount(speak)} wpm` },
        { label: 'Words', value: formatCount(words) },
      ],
    }
  },
}

export const sentenceCounter = {
  input: { ...INPUT, sample: PROSE_SAMPLE },
  output: false,
  options: [{ key: 'list', label: 'List each sentence', type: 'toggle', default: true }],
  run(input, options) {
    const sentences = splitSentences(input)
    const lengths = sentences.map(countWords)
    const total = lengths.reduce((a, b) => a + b, 0)
    // reduce, not Math.max(...lengths): spreading more than about 120,000 values overflows the stack.
    const longest = lengths.reduce((a, b) => Math.max(a, b), 0)
    const shortest = lengths.reduce((a, b) => Math.min(a, b), Infinity)
    const stats = [
      { label: 'Sentences', value: formatCount(sentences.length) },
      { label: 'Words', value: formatCount(countWords(input)) },
      { label: 'Average sentence', value: sentences.length ? plural(round1(total / sentences.length), 'word') : '—' },
      { label: 'Longest sentence', value: sentences.length ? plural(longest, 'word') : '—' },
      { label: 'Shortest sentence', value: sentences.length ? plural(shortest, 'word') : '—' },
    ]
    const table = options.list && sentences.length
      ? { columns: ['#', 'Sentence', 'Words'], rows: sentences.slice(0, MAX_ROWS).map((s, i) => [i + 1, s, lengths[i]]) }
      : undefined
    return { stats, table, note: sentences.length > MAX_ROWS && options.list ? `Showing the first ${MAX_ROWS} sentences.` : undefined }
  },
}

export const paragraphCounter = {
  input: { ...INPUT, sample: PROSE_SAMPLE },
  output: false,
  options: [
    { key: 'eachLine', label: 'Treat every line break as a new paragraph', type: 'toggle', default: false, help: 'Off: paragraphs are separated by a blank line.' },
    { key: 'list', label: 'List each paragraph', type: 'toggle', default: true },
  ],
  run(input, options) {
    const paragraphs = splitParagraphs(input, { eachLine: options.eachLine })
    const words = paragraphs.map(countWords)
    const total = words.reduce((a, b) => a + b, 0)
    const stats = [
      { label: 'Paragraphs', value: formatCount(paragraphs.length) },
      { label: 'Sentences', value: formatCount(countSentences(input)) },
      { label: 'Words', value: formatCount(countWords(input)) },
      { label: 'Average paragraph', value: paragraphs.length ? plural(round1(total / paragraphs.length), 'word') : '—' },
    ]
    const table = options.list && paragraphs.length
      ? {
          columns: ['#', 'Starts with', 'Words'],
          rows: paragraphs.slice(0, MAX_ROWS).map((p, i) => {
            const start = graphemes(p.replace(/\s+/g, ' '))
            return [i + 1, start.length > 80 ? `${start.slice(0, 80).join('')}…` : start.join(''), words[i]]
          }),
        }
      : undefined
    return { stats, table }
  },
}

export const lineCounter = {
  input: { ...INPUT, sample: 'First line\nSecond line\n\n   \nFifth line, after two blank ones\nLast line' },
  output: false,
  options: [{ key: 'blankIsEmpty', label: 'Count lines with only spaces as empty', type: 'toggle', default: true }],
  run(input, options) {
    const s = lineStats(input, options)
    return {
      stats: [
        { label: 'Lines', value: formatCount(s.lines) },
        { label: 'Non-empty lines', value: formatCount(s.nonEmpty) },
        { label: 'Empty lines', value: formatCount(s.empty) },
        { label: 'Longest line', value: plural(s.longest, 'character') },
        { label: 'Average line', value: plural(round1(s.average), 'character') },
        { label: 'Words', value: formatCount(countWords(input)) },
      ],
      note: input && /(?:\r\n|\r|\n)$/.test(input) ? 'The line break at the very end does not start a new line.' : undefined,
    }
  },
}

export const textAnalyzer = {
  input: { ...INPUT, sample: PROSE_SAMPLE },
  output: false,
  options: [
    { key: 'top', label: 'Most used words to list', type: 'number', default: 20, min: 0, max: 200, step: 1 },
    { key: 'skipStopWords', label: 'Leave out common words (the, and, of…)', type: 'toggle', default: true },
  ],
  run(input, options) {
    const words = wordList(input)
    const wordCount = countWords(input)
    const sentences = splitSentences(input)
    const chars = characterStats(input)
    const frequencies = wordFrequencies(words)
    const unique = frequencies.length
    const letters = words.reduce((sum, w) => sum + graphemes(w).length, 0)
    const score = readability(words, sentences.length)
    const longest = words.reduce((best, w) => (graphemes(w).length > graphemes(best).length ? w : best), '')
    const stats = [
      { label: 'Words', value: formatCount(wordCount) },
      { label: 'Unique words', value: formatCount(unique) },
      { label: 'Characters', value: formatCount(chars.characters) },
      { label: 'Sentences', value: formatCount(sentences.length) },
      { label: 'Paragraphs', value: formatCount(splitParagraphs(input).length) },
      { label: 'Average word length', value: words.length ? plural(round1(letters / words.length), 'letter') : '—' },
      { label: 'Average sentence length', value: sentences.length ? plural(round1(words.length / sentences.length), 'word') : '—' },
      { label: 'Longest word', value: longest || '—' },
      { label: 'Vocabulary variety', value: percent(unique, words.length), hint: 'unique words ÷ all words' },
      { label: 'Reading time', value: formatDuration(wordCount / DEFAULT_READING_WPM) },
      { label: 'Speaking time', value: formatDuration(wordCount / DEFAULT_SPEAKING_WPM) },
    ]
    if (score) {
      stats.push(
        { label: 'Reading ease', value: String(Math.round(score.ease)), hint: `${easeLabel(score.ease)} (Flesch, English)` },
        { label: 'Grade level', value: String(Math.max(0, round1(score.grade))), hint: 'Flesch–Kincaid, English' },
      )
    }
    const top = numberOption(options.top, 20, 0, 200)
    const listed = wordFrequencies(words, { skipStopWords: options.skipStopWords }).slice(0, top)
    const table = listed.length
      ? { columns: ['Word', 'Count', 'Share of words'], rows: listed.map(({ word, count }) => [word, count, percent(count, words.length)]) }
      : undefined
    return { stats, table }
  },
}
