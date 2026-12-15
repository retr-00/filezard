// Thread Maker (TextTool spec): splits long text into numbered posts that fit X,
// Threads, Bluesky or Mastodon, counting every post the way that platform counts it
// (see count.js).
//
// Posts end at a sentence where possible, otherwise between words. A word longer than
// a whole post is cut between characters, but never inside a character (an emoji with a
// skin tone stays whole) and never inside a link: on X and Mastodon a link always counts
// 23, and elsewhere a link longer than a post gets a post of its own and is flagged.
// A line holding only --- always starts a new post.
import { graphemes, formatCount, numberOption } from '../text/spec-utils.js'
import { countFor, clusterWeight, findLinks } from './count.js'
import { CHANGE_NOTE } from './platform-data.js'

export const THREAD_PLATFORMS = {
  x: { label: 'X (280; every link counts 23)', limit: 280, count: 'x' },
  threads: { label: 'Threads (500)', limit: 500, count: 'threads' },
  bluesky: { label: 'Bluesky (300)', limit: 300, count: 'graphemes' },
  mastodon: { label: 'Mastodon (your server’s limit)', limit: 500, count: 'mastodon' },
  custom: { label: 'Another limit', limit: 500, count: 'graphemes' },
}

// How good a place to break is just before a token.
const FORCED = 3
const PARAGRAPH = 2
const LINE = 1.5
const SENTENCE = 1
const WORD = 0

const BREAK_MARK = /^\s*-{3,}\s*$/
const SENTENCE_END = /[.!?…。！？]["'”’)\]]*$/u
const AFTER_CJK_STOP = /(?<=[。！？])/u

/**
 * Turns text into tokens { text, sep, level }: `sep` is what joins the token to the one
 * before it inside a post (' ', '\n', '\n\n' or ''), and `level` how good a break it is.
 */
export function tokenize(text) {
  const tokens = []
  let pending = { sep: '', level: FORCED }
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (BREAK_MARK.test(line)) {
      if (tokens.length) pending = { sep: '\n\n', level: FORCED }
      continue
    }
    const words = line.split(/\s+/u).filter(Boolean)
    if (!words.length) {
      if (tokens.length && pending.level < PARAGRAPH) pending = { sep: '\n\n', level: PARAGRAPH }
      continue
    }
    words.forEach((word, i) => {
      word.split(AFTER_CJK_STOP).filter(Boolean).forEach((part, j) => {
        let sep = ' '
        let level = WORD
        if (i === 0 && j === 0) ({ sep, level } = tokens.length ? pending : { sep: '', level: FORCED })
        else if (j > 0) { sep = ''; level = SENTENCE }
        else if (SENTENCE_END.test(tokens[tokens.length - 1].text)) level = SENTENCE
        tokens.push({ text: part, sep, level })
      })
    })
    pending = { sep: '\n', level: LINE }
  }
  return tokens
}

/** Groups tokens into sentences: runs that start at a break of sentence level or better. */
function sentencesOf(tokens) {
  const out = []
  let current = null
  for (const token of tokens) {
    if (!current || token.level >= SENTENCE) {
      current = { tokens: [token], level: token.level, sep: token.sep, weight: token.weight }
      out.push(current)
    } else {
      current.tokens.push(token)
      current.weight += token.sep.length + token.weight
    }
  }
  return out
}

/**
 * Cuts one over-long word into pieces of at most `budget`: between characters, and
 * never inside a link (a link longer than the budget becomes a piece of its own).
 */
export function cutWord(word, budget, method) {
  const parts = []
  let pos = 0
  for (const link of findLinks(word)) {
    if (link.start > pos) parts.push({ text: word.slice(pos, link.start) })
    parts.push({ text: link.url, link: true })
    pos = link.end
  }
  if (pos < word.length) parts.push({ text: word.slice(pos) })

  const pieces = []
  let text = ''
  let weight = 0
  const flush = () => {
    if (text) pieces.push({ text, weight })
    text = ''
    weight = 0
  }
  for (const part of parts) {
    if (part.link) {
      // A link is placed whole; on X and Mastodon it counts 23 however long it is.
      const w = countFor(method, part.text)
      if (weight + w > budget) flush()
      text += part.text
      weight += w
      continue
    }
    for (const cluster of graphemes(part.text)) {
      const w = clusterWeight(method, cluster)
      if (weight + w > budget && text) flush()
      text += cluster
      weight += w
    }
  }
  flush()
  return pieces
}

/** Packs sentences into posts of at most `budget`. Returns [{ text, weight }]. */
function pack(sentences, budget, { method, paragraphs }) {
  const posts = []
  let cur = { text: '', weight: 0 }
  const close = () => {
    if (cur.text) posts.push(cur)
    cur = { text: '', weight: 0 }
  }
  const fits = (sep, weight) => (cur.text ? cur.weight + sep.length + weight : weight) <= budget
  const add = (text, sep, weight) => {
    if (cur.text) {
      cur.text += sep + text
      cur.weight += sep.length + weight
    } else {
      cur.text = text
      cur.weight = weight
    }
  }
  for (const s of sentences) {
    if (cur.text && (s.level >= FORCED || (paragraphs && s.level >= PARAGRAPH))) close()
    if (fits(s.sep, s.weight)) { add(joinTokens(s.tokens), s.sep, s.weight); continue }
    if (s.weight <= budget) { close(); add(joinTokens(s.tokens), '', s.weight); continue }
    // Longer than a whole post: place it word by word.
    s.tokens.forEach((token, i) => {
      const sep = i === 0 ? s.sep : token.sep
      if (fits(sep, token.weight)) { add(token.text, sep, token.weight); return }
      close()
      if (token.weight <= budget) { add(token.text, '', token.weight); return }
      const pieces = cutWord(token.text, budget, method)
      pieces.forEach((piece, k) => {
        if (k < pieces.length - 1) posts.push(piece)
        else add(piece.text, '', piece.weight)
      })
    })
  }
  close()
  return posts
}

function joinTokens(tokens) {
  let text = ''
  tokens.forEach((token, i) => { text += (i === 0 ? '' : token.sep) + token.text })
  return text
}

function label(style, i, n) {
  if (style === 'start') return `${i}/${n} `
  if (style === 'paren') return ` (${i}/${n})`
  return ` ${i}/${n}`
}

/** The longest numbering label for posts whose numbers have `digits` digits. */
const labelRoom = (style, digits) => label(style, '9'.repeat(digits), '9'.repeat(digits)).length

/**
 * Splits text into posts. Options: platform (x | threads | bluesky | mastodon | custom),
 * limit (mastodon and custom), numbering (end | start | paren | none), paragraphs (each
 * paragraph starts a post). Returns { posts: [{ text, weight }], limit, method }.
 */
export function splitThread(text, { platform = 'x', limit, numbering = 'end', paragraphs = false } = {}) {
  const spec = THREAD_PLATFORMS[platform] || THREAD_PLATFORMS.x
  const max = platform === 'mastodon' || platform === 'custom' ? Math.floor(numberOption(limit, spec.limit, 20)) : spec.limit
  const method = spec.count
  const tokens = tokenize(text)
  if (!tokens.length) return { posts: [], limit: max, method }
  for (const token of tokens) token.weight = countFor(method, token.text)
  const sentences = sentencesOf(tokens)
  const options = { method, paragraphs }
  let posts = pack(sentences, max, options)
  if (numbering !== 'none' && posts.length > 1) {
    // Room for "12/15" depends on how many posts there are, so pack again until it is stable.
    let digits = 1
    for (;;) {
      posts = pack(sentences, Math.max(1, max - labelRoom(numbering, digits)), options)
      const needed = String(posts.length).length
      if (needed <= digits) break
      digits = needed
    }
    posts = posts.map((post, i) => {
      const text = numbering === 'start' ? label(numbering, i + 1, posts.length) + post.text : post.text + label(numbering, i + 1, posts.length)
      return { text }
    })
  }
  // Count every finished post with the platform's own rule.
  return { posts: posts.map(post => ({ text: post.text, weight: countFor(method, post.text) })), limit: max, method }
}

const SAMPLE = 'Alt text is the short description that screen readers announce in place of an image, and writing it well takes less time than you think. Here is how I approach it.\n\n' +
  'First, describe what matters for the post, not every pixel. A chart needs its main finding; a product photo needs the product and its colour.\n\n' +
  'Second, keep it short. One or two sentences is usually enough, and there is no need to start with “image of”.\n\n' +
  'Third, type out any words that appear in the image, because people who cannot see it would otherwise miss them completely.\n\n' +
  'More examples and a checklist: https://example.com/guides/writing-alt-text-for-social-media-posts\n\n' +
  'What would you add? 👇'

export const threadMaker = {
  input: { label: 'Long text', placeholder: 'Paste the text you want to post as a thread. A line with only --- starts a new post.', sample: SAMPLE, rows: 10 },
  options: [
    { key: 'platform', label: 'Post to', type: 'select', default: 'x', choices: Object.entries(THREAD_PLATFORMS).map(([value, p]) => ({ value, label: p.label })) },
    { key: 'limit', label: 'Characters per post', type: 'number', default: 500, min: 20, max: 100000, step: 1, show: v => v.platform === 'mastodon' || v.platform === 'custom', help: 'Many Mastodon servers allow 500; check yours.' },
    {
      key: 'numbering', label: 'Number the posts', type: 'select', default: 'end', choices: [
        { value: 'end', label: 'At the end (… 1/5)' },
        { value: 'start', label: 'At the start (1/5 …)' },
        { value: 'paren', label: 'At the end in brackets (… (1/5))' },
        { value: 'none', label: 'No numbers' },
      ],
    },
    { key: 'paragraphs', label: 'Start every paragraph in a new post', type: 'toggle', default: false },
    {
      key: 'divider', label: 'Between posts in the result', type: 'select', default: 'line', choices: [
        { value: 'line', label: 'A line with ---' },
        { value: 'blank', label: 'An empty line' },
      ],
      help: 'Paste a thread with --- lines back in and it splits into the same posts.',
    },
  ],
  output: { label: 'Thread', filename: 'thread.txt', rows: 12 },
  run(input, options) {
    const { posts, limit } = splitThread(input, options)
    if (!posts.length) return { output: '', note: 'Add some text to split into posts.' }
    const divider = options.divider === 'blank' ? '\n\n' : '\n\n---\n\n'
    const longest = posts.reduce((most, post) => Math.max(most, post.weight), 0)
    const over = posts.map((post, i) => (post.weight > limit ? i + 1 : 0)).filter(Boolean)
    const notes = []
    if (over.length) notes.push(`${over.length === 1 ? 'Post' : 'Posts'} ${over.join(', ')} ${over.length === 1 ? 'is' : 'are'} over the limit because a link longer than a whole post cannot be split.`)
    if (options.platform === 'mastodon') notes.push('Mastodon servers set their own limit; 500 is the most common.')
    if (options.platform !== 'custom') notes.push(CHANGE_NOTE)
    return {
      output: posts.map(post => post.text).join(divider),
      stats: [
        { label: 'Posts', value: formatCount(posts.length) },
        { label: 'Longest post', value: `${formatCount(longest)} / ${formatCount(limit)}` },
      ],
      table: { columns: ['#', 'Post', 'Length'], rows: posts.map((post, i) => [i + 1, post.text, `${formatCount(post.weight)} / ${formatCount(limit)}`]) },
      note: notes.join(' ') || undefined,
    }
  },
}
