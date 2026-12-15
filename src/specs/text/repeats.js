// Finding repetition: words used too often, accidental doubles ("the the"),
// and phrases that appear more than once.
import { numberOption, formatCount, splitLines } from './spec-utils.js'
import { wordList, wordFrequencies, splitSentences, STOP_WORDS } from './stats.js'

const MAX_ROWS = 500

/** Returns a function giving the 1-based line of a character offset; offsets must not go backwards. */
function lineCounter(text) {
  let line = 1
  let at = 0
  return offset => {
    for (; at < offset; at++) {
      const ch = text.charCodeAt(at)
      if (ch === 10 || (ch === 13 && text.charCodeAt(at + 1) !== 10)) line++
    }
    return line
  }
}

// A word, then one or more copies of it separated only by whitespace. The
// backreference matches regardless of case because of the i flag.
const DOUBLED = /(?<![\p{L}\p{N}\p{M}'’-])(\p{L}[\p{L}\p{N}\p{M}'’-]*)((?:\s+\1)+)(?![\p{L}\p{N}\p{M}'’-])/giu

/** Doubled words like "the the", with the line they start on and some context. */
export function findDoubledWords(text) {
  const found = []
  const lineAt = lineCounter(text)
  for (const m of text.matchAll(DOUBLED)) {
    const start = Math.max(0, m.index - 25)
    const end = Math.min(text.length, m.index + m[0].length + 25)
    found.push({
      word: m[1],
      copies: m[0].split(/\s+/).length,
      index: m.index,
      line: lineAt(m.index),
      context: `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ')}${end < text.length ? '…' : ''}`,
    })
  }
  return found
}

/** Removes the extra copies of doubled words: "the the cat" → "the cat". */
export function removeDoubledWords(text) {
  return text.replace(DOUBLED, (match, word) => word)
}

const LINE_OF = (text) => {
  // First line each lowercase word appears on, for the frequency table.
  const first = new Map()
  splitLines(text).lines.forEach((line, i) => {
    for (const word of wordList(line)) {
      const key = word.toLowerCase().replace(/’/g, "'")
      if (!first.has(key)) first.set(key, i + 1)
    }
  })
  return first
}

export const duplicateWordFinder = {
  input: {
    label: 'Text',
    sample: 'The plan is simple. We will will test the plan, then we will improve the plan.\nThe the team agreed that the plan was really really good.',
  },
  options: [
    {
      key: 'mode', label: 'Look for', type: 'select', default: 'overused', choices: [
        { value: 'overused', label: 'Words used more than once' },
        { value: 'doubled', label: 'Doubled words (the the)' },
      ],
    },
    { key: 'minCount', label: 'Used at least', type: 'number', default: 2, min: 2, step: 1, unit: 'times', show: v => v.mode === 'overused' },
    { key: 'minLength', label: 'Shortest word to count', type: 'number', default: 3, min: 1, step: 1, unit: 'letters', show: v => v.mode === 'overused' },
    { key: 'skipStopWords', label: 'Leave out common words (the, and, of…)', type: 'toggle', default: true, show: v => v.mode === 'overused' },
  ],
  output: { label: 'Result', filename: 'duplicate-words.txt' },
  run(input, options) {
    if (options.mode === 'doubled') {
      const found = findDoubledWords(input)
      return {
        output: removeDoubledWords(input),
        stats: [{ label: 'Doubled words', value: formatCount(found.length) }],
        table: found.length ? { columns: ['Word', 'Copies', 'Line', 'Context'], rows: found.slice(0, MAX_ROWS).map(f => [f.word, f.copies, f.line, f.context]) } : undefined,
        note: found.length
          ? 'The result has the extra copies removed. Some doubles are correct ("had had", "that that"), so check before you use it.'
          : input.trim() ? 'No doubled words found.' : undefined,
      }
    }
    const minCount = numberOption(options.minCount, 2, 2)
    const minLength = numberOption(options.minLength, 3, 1)
    const repeated = wordFrequencies(wordList(input), { skipStopWords: options.skipStopWords, minLength })
      .filter(w => w.count >= minCount)
    const firstLine = repeated.length ? LINE_OF(input) : new Map()
    return {
      output: repeated.map(w => `${w.word} (${w.count})`).join('\n'),
      stats: [
        { label: 'Repeated words', value: formatCount(repeated.length) },
        { label: 'Most used', value: repeated[0] ? `${repeated[0].word} (${repeated[0].count}×)` : '—' },
      ],
      table: repeated.length ? { columns: ['Word', 'Times', 'First on line'], rows: repeated.slice(0, MAX_ROWS).map(w => [w.word, w.count, firstLine.get(w.word) ?? '']) } : undefined,
      note: input.trim() && !repeated.length ? 'No word is used that often.' : undefined,
    }
  },
}

// ── Phrases ───────────────────────────────────────────────────────────────

/**
 * Phrases of minWords..maxWords words that appear at least minCount times.
 * Case and punctuation are ignored. With withinSentences, phrases do not run
 * across sentence ends. With skipShorter, a phrase is hidden when a longer
 * repeated phrase contains it the same number of times.
 */
export function findRepeatedPhrases(text, { minWords = 3, maxWords = 6, minCount = 2, withinSentences = true, skipShorter = true, skipCommon = true } = {}) {
  const segments = withinSentences ? splitSentences(text) : [text]
  const tokens = segments.map(s => wordList(s).map(w => w.toLowerCase().replace(/’/g, "'")))
  const levels = new Map()
  for (let n = maxWords; n >= minWords; n--) {
    const counts = new Map()
    for (const words of tokens) {
      for (let i = 0; i + n <= words.length; i++) {
        const key = words.slice(i, i + n).join(' ')
        counts.set(key, (counts.get(key) || 0) + 1)
      }
    }
    levels.set(n, counts)
  }
  const covered = new Set()
  if (skipShorter) {
    for (let n = maxWords; n > minWords; n--) {
      for (const [phrase, count] of levels.get(n)) {
        if (count < minCount) continue
        const words = phrase.split(' ')
        for (const part of [words.slice(0, -1).join(' '), words.slice(1).join(' ')]) {
          if (levels.get(n - 1).get(part) === count) covered.add(part)
        }
      }
    }
  }
  const found = []
  for (const [n, counts] of levels) {
    for (const [phrase, count] of counts) {
      if (count < minCount || covered.has(phrase)) continue
      if (skipCommon && phrase.split(' ').every(w => STOP_WORDS.has(w))) continue
      found.push({ phrase, words: n, count })
    }
  }
  return found.sort((a, b) => b.count - a.count || b.words - a.words || a.phrase.localeCompare(b.phrase))
}

export const repeatedPhraseFinder = {
  input: {
    label: 'Text',
    sample: 'At the end of the day, what matters is the customer. At the end of the day we ship.\n' +
      'In other words, the customer is always right. In other words, listen to the customer is always the rule.',
  },
  options: [
    { key: 'minWords', label: 'Shortest phrase', type: 'number', default: 2, min: 2, max: 10, step: 1, unit: 'words' },
    { key: 'maxWords', label: 'Longest phrase', type: 'number', default: 6, min: 2, max: 12, step: 1, unit: 'words' },
    { key: 'minCount', label: 'Repeated at least', type: 'number', default: 2, min: 2, step: 1, unit: 'times' },
    { key: 'skipShorter', label: 'Hide phrases that are part of a longer repeat', type: 'toggle', default: true },
    { key: 'skipCommon', label: 'Skip phrases made only of common words (of the, in a)', type: 'toggle', default: true },
    { key: 'withinSentences', label: 'Keep phrases inside one sentence', type: 'toggle', default: true },
  ],
  output: { label: 'Repeated phrases', filename: 'repeated-phrases.txt' },
  run(input, options) {
    const minWords = Math.trunc(numberOption(options.minWords, 2, 2, 12))
    const maxWords = Math.max(minWords, Math.trunc(numberOption(options.maxWords, 6, 2, 12)))
    const minCount = Math.trunc(numberOption(options.minCount, 2, 2))
    const found = findRepeatedPhrases(input, { ...options, minWords, maxWords, minCount })
    return {
      output: found.map(f => `${f.phrase} (${f.count})`).join('\n'),
      stats: [
        { label: 'Repeated phrases', value: formatCount(found.length) },
        { label: 'Most repeated', value: found[0] ? `${found[0].count}×` : '—', hint: found[0]?.phrase },
      ],
      table: found.length ? { columns: ['Phrase', 'Words', 'Times'], rows: found.slice(0, MAX_ROWS).map(f => [f.phrase, f.words, f.count]) } : undefined,
      note: input.trim() && !found.length ? 'No phrase appears more than once with these settings.' : undefined,
    }
  },
}
