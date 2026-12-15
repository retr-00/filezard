// Counting text the way each platform counts it, plus the Social Media
// Character Counter (TextTool spec, kind "stats").
//
// X:        weighted count from X's "Counting characters" docs and its twitter-text
//           config (v3): code points in U+0000–U+10FF, U+2000–U+200D, U+2010–U+201F
//           and U+2032–U+2037 weigh 1, everything else 2; an emoji counts 2 however
//           many code points it has; every link counts 23; text is NFC-normalised first.
// Threads:  500 characters, and "emojis are counted as the number of UTF-8 bytes".
// Bluesky:  300 grapheme clusters (characters as people see them).
// Mastodon: characters, with links counted as 23 and @user@server as @user.
// Others:   platforms that do not say how they count are counted in UTF-16 units,
//           as most apps do, so an emoji usually counts 2. That errs on the safe side.
import { graphemes, formatCount } from '../text/spec-utils.js'
import { findHashtags, findMentions } from '../text/extract.js'
import { countWords } from '../text/stats.js'
import {
  TEXT_LIMITS, CHANGE_NOTE, INSTAGRAM_HASHTAG_LIMIT, INSTAGRAM_MENTION_LIMIT, THREADS_LINK_LIMIT, YOUTUBE_HASHTAG_LIMIT,
} from './platform-data.js'

export const X_LIMIT = 280
export const X_LINK_LENGTH = 23
export const MASTODON_LINK_LENGTH = 23

// ── Links ─────────────────────────────────────────────────────────────────

// Common generic top-level domains. A bare domain (no http://) only counts as a
// link when it ends in one of these, or in a two-letter country code and either
// has a path ("bit.ly/abc") or more than one label before it ("bbc.co.uk").
// This follows twitter-text's rules closely; very new or rare endings may be missed.
const GENERIC_TLDS = new Set((
  'com net org info biz edu gov mil int app dev blog shop store online site website xyz tech news page link live art ' +
  'design cloud club space email agency studio media social life world today travel photo photography music video ' +
  'games wiki pro name mobi asia top vip one ltd inc company center network systems solutions digital global group ' +
  'academy guru ninja rocks fun love blue red green pink black gold city land tips tools works zone team chat ' +
  'events health care fit run bike golf movie film radio show'
).split(' '))
// Country codes that twitter-text accepts without a path.
const SHORT_OK = new Set(['co', 'tv'])

// After the host, a link may hold what twitter-text's path and query rules allow: ASCII
// letters and digits, Latin letters with accents, Cyrillic, and URL punctuation. Anything
// else (CJK, emoji, spaces) ends the link, so "https://example.com/a日本" is a link plus text.
// An ASCII top-level domain must not run straight into more letters or digits.
const PROTOCOL_URL = /https?:\/\/(?:[\p{L}\p{N}\p{M}-]+\.)+(?:[a-z]{2,63}(?![0-9a-z@+-])|xn--[a-z0-9-]+|[\p{L}\p{M}]{2,63})(?::\d{1,5})?(?:[/?#][a-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0300-\u036F\u1E00-\u1EFF\u0400-\u04FF!*';:=+,.$/%#\[\]\-\u2013_~@|&?()]*)?/giu
const BARE_DOMAIN = /(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?(?:[/?#][a-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0300-\u036F\u1E00-\u1EFF\u0400-\u04FF!*';:=+,.$/%#\[\]\-\u2013_~@|&?()]*)?/giu
// twitter-text: a link may not follow an ASCII letter or digit, @, $ or # (so emails and
// @handles are skipped; other scripts are fine), and a bare domain also not - _ . or /.
const BEFORE_PROTOCOL = /[A-Za-z0-9@＠$#＃]/
const BEFORE_BARE = /[A-Za-z0-9@＠$#＃_.\-/]/
const OPENER = { ')': '(', ']': '[', '}': '{' }

/** Drops sentence punctuation and unmatched closing brackets from the end of a link. */
function trimLink(url) {
  const count = { '(': 0, ')': 0, '[': 0, ']': 0, '{': 0, '}': 0 }
  for (const ch of url) if (ch in count) count[ch]++
  let end = url.length
  while (end > 0) {
    const ch = url[end - 1]
    if (".,;:!?'\"*…".includes(ch)) end--
    else if (OPENER[ch] && count[ch] > count[OPENER[ch]]) { count[ch]--; end-- }
    else break
  }
  return url.slice(0, end)
}

function validProtocolHost(url) {
  try {
    const host = new URL(url).hostname
    return /\.(?:[a-z]{2,63}|xn--[a-z0-9-]+|\p{L}{2,})$/iu.test(host)
  } catch {
    return false
  }
}

/**
 * Finds links in text: http:// and https:// addresses, and bare domains such as
 * example.com or bit.ly/abc (set bare: false to skip those, as Mastodon does).
 * Returns [{ start, end, url }] in order, without overlaps.
 */
export function findLinks(text, { bare = true } = {}) {
  const links = []
  for (const m of text.matchAll(PROTOCOL_URL)) {
    if (m.index > 0 && BEFORE_PROTOCOL.test(text[m.index - 1])) continue
    const url = trimLink(m[0])
    if (!validProtocolHost(url)) continue
    links.push({ start: m.index, end: m.index + url.length, url })
  }
  if (bare) {
    // Both lists run in text order, so one moving index finds overlaps.
    const withProtocol = links.slice()
    let next = 0
    for (const m of text.matchAll(BARE_DOMAIN)) {
      const start = m.index
      if (start > 0 && BEFORE_BARE.test(text[start - 1])) continue
      while (next < withProtocol.length && withProtocol[next].end <= start) next++
      if (next < withProtocol.length && withProtocol[next].start < start + m[0].length) continue
      const url = trimLink(m[0])
      const host = url.match(/^[^/?#:]+/)[0]
      const labels = host.split('.')
      const tld = labels[labels.length - 1].toLowerCase()
      const hasPath = url.length > host.length && /^(?::\d+)?[/?#]/.test(url.slice(host.length))
      const ok = tld.length === 2 ? (hasPath || labels.length > 2 || SHORT_OK.has(tld)) : GENERIC_TLDS.has(tld)
      if (ok) links.push({ start, end: start + url.length, url })
    }
    links.sort((a, b) => a.start - b.start)
  }
  return links
}

// ── Characters ────────────────────────────────────────────────────────────

const EMOJI_PRESENTATION = /\p{Emoji_Presentation}/u
const PICTOGRAPH = /\p{Extended_Pictographic}/u
const REGIONAL = /\p{Regional_Indicator}/u

/**
 * Whether one user-perceived character is an emoji: shown as emoji by default,
 * a flag, a keycap (1\uFE0F\u20E3), or a symbol made into an emoji with U+FE0F (☺\uFE0F).
 */
export function isEmoji(cluster) {
  return EMOJI_PRESENTATION.test(cluster) || REGIONAL.test(cluster) || cluster.includes('\u20E3') ||
    (cluster.includes('\uFE0F') && PICTOGRAPH.test(cluster))
}

const encoder = new TextEncoder()
export const utf8Length = text => encoder.encode(text).length
export const countGraphemes = text => graphemes(text).length

// twitter-text v3: ranges that weigh 1 (everything else weighs 2).
const X_LIGHT_RANGES = [[0x0000, 0x10FF], [0x2000, 0x200D], [0x2010, 0x201F], [0x2032, 0x2037]]

function xCodePointWeight(cp) {
  for (const [from, to] of X_LIGHT_RANGES) if (cp >= from && cp <= to) return 1
  return 2
}

/** X weight of text that holds no links. */
function xPlainWeight(text) {
  let weight = 0
  let emoji = 0
  for (const cluster of graphemes(text)) {
    if (isEmoji(cluster)) { weight += 2; emoji++ } else for (const ch of cluster) weight += xCodePointWeight(ch.codePointAt(0))
  }
  return { weight, emoji }
}

/** X's weighted length: { length, links, emoji }. 280 is the limit for most accounts. */
export function countX(text) {
  const normal = text.normalize('NFC')
  const links = findLinks(normal)
  let length = 0
  let emoji = 0
  let pos = 0
  const add = part => {
    const w = xPlainWeight(part)
    length += w.weight
    emoji += w.emoji
  }
  for (const link of links) {
    add(normal.slice(pos, link.start))
    length += X_LINK_LENGTH
    pos = link.end
  }
  add(normal.slice(pos))
  return { length, links: links.length, emoji }
}

/** Threads: one per character, except that an emoji counts as its UTF-8 bytes. */
export function countThreads(text) {
  let n = 0
  for (const cluster of graphemes(text)) n += isEmoji(cluster) ? utf8Length(cluster) : 1
  return n
}

// Mastodon's own rule: "@user@server" counts as "@user".
const REMOTE_MENTION = /(^|[^/\w])@(([a-z0-9_]+)@[a-z0-9.-]+[a-z0-9]+)/gi

/** Mastodon: characters, links (with http:// or https://) count 23, remote mentions count only the username. */
export function countMastodon(text) {
  const plain = part => countGraphemes(part.replace(REMOTE_MENTION, '$1@$3'))
  let n = 0
  let pos = 0
  for (const link of findLinks(text, { bare: false })) {
    n += plain(text.slice(pos, link.start)) + MASTODON_LINK_LENGTH
    pos = link.end
  }
  return n + plain(text.slice(pos))
}

/** Weight of one user-perceived character (not part of a link) under a counting rule. */
export function clusterWeight(method, cluster) {
  if (method === 'x') {
    if (isEmoji(cluster)) return 2
    let w = 0
    for (const ch of cluster.normalize('NFC')) w += xCodePointWeight(ch.codePointAt(0))
    return w
  }
  if (method === 'threads') return isEmoji(cluster) ? utf8Length(cluster) : 1
  if (method === 'utf16') return cluster.length
  return 1
}

/** Counting rules by name (see TEXT_LIMITS in platform-data.js). */
export const COUNTERS = {
  x: text => countX(text).length,
  threads: countThreads,
  graphemes: countGraphemes,
  mastodon: countMastodon,
  utf16: text => text.length,
}

export const HOW_COUNTED = {
  x: 'Links 23, emoji and CJK 2',
  threads: 'Each emoji counts its bytes (usually 4)',
  graphemes: 'Each emoji counts 1',
  mastodon: 'Links 23, @user@server as @user',
  utf16: 'Emoji usually count 2',
}

export function countFor(method, text) {
  const counter = COUNTERS[method]
  if (!counter) throw new Error(`Unknown counting rule "${method}"`)
  return counter(text)
}

// ── Social Media Character Counter ────────────────────────────────────────

const SAMPLE = 'Big news! 🎉 Our spring recipe guide is out today, with 12 easy dinners for busy weeknights.\n\n' +
  'Read it here: https://example.com/blog/spring-recipes-for-busy-weeknights?utm_source=social\n\n' +
  'Tell us your favourite in the replies 👇 @filezard #recipes #springcooking #mealprep'

/** Plain-language warnings about hashtags, mentions, links and characters some platforms refuse. */
export function postWarnings(text) {
  const tags = findHashtags(text).length
  const mentions = findMentions(text).length
  const links = findLinks(text).length
  const out = []
  if (tags > INSTAGRAM_HASHTAG_LIMIT) out.push(`Instagram and TikTok allow ${INSTAGRAM_HASHTAG_LIMIT} hashtags per post; this has ${formatCount(tags)}.`)
  if (tags > 1) out.push('Threads uses only the first hashtag, as the post’s topic.')
  if (tags > YOUTUBE_HASHTAG_LIMIT) out.push(`YouTube ignores every hashtag on a video that has more than ${YOUTUBE_HASHTAG_LIMIT}.`)
  if (mentions > INSTAGRAM_MENTION_LIMIT) out.push(`Instagram allows ${INSTAGRAM_MENTION_LIMIT} @mentions in a caption; this has ${formatCount(mentions)}.`)
  if (links > THREADS_LINK_LIMIT) out.push(`Threads refuses posts with more than ${THREADS_LINK_LIMIT} links; this has ${formatCount(links)}.`)
  if (/[<>]/.test(text)) out.push('YouTube titles and descriptions cannot contain < or >.')
  return out
}

export const socialCharacterCounter = {
  input: { label: 'Your post, caption, title or bio', placeholder: 'Type or paste your text here…', sample: SAMPLE },
  output: false,
  options: [
    {
      key: 'show', label: 'Check against', type: 'select', default: 'posts', choices: [
        { value: 'posts', label: 'Posts and captions' },
        { value: 'profiles', label: 'Titles and bios' },
        { value: 'all', label: 'Everything' },
      ],
    },
    { key: 'mastodonLimit', label: 'Mastodon server limit', type: 'number', default: 500, min: 1, max: 1000000, step: 1, unit: 'characters', help: 'Most servers allow 500; yours may allow more.', show: v => v.show !== 'profiles' },
  ],
  run(input, options) {
    const x = countX(input)
    const clusters = graphemes(input)
    const rows = TEXT_LIMITS
      .filter(item => options.show === 'all' || item.group === options.show)
      .map(item => {
        const limit = item.id === 'mastodon-post' ? options.mastodonLimit : item.limit
        const used = countFor(item.count, input)
        const left = limit - used
        return [
          item.name,
          formatCount(limit),
          formatCount(used),
          left >= 0 ? formatCount(left) : `${formatCount(-left)} over`,
          HOW_COUNTED[item.count] + (item.note ? ` (${item.note})` : ''),
        ]
      })
    const warnings = options.show === 'profiles' ? [] : postWarnings(input)
    return {
      stats: [
        { label: 'Characters', value: formatCount(clusters.length) },
        { label: 'X count', value: `${formatCount(x.length)} / ${X_LIMIT}`, hint: 'links 23, emoji 2' },
        { label: 'Words', value: formatCount(countWords(input)) },
        { label: 'Hashtags', value: formatCount(findHashtags(input).length) },
        { label: 'Mentions', value: formatCount(findMentions(input).length) },
        { label: 'Links', value: formatCount(findLinks(input).length) },
        { label: 'Emoji', value: formatCount(clusters.filter(isEmoji).length) },
      ],
      table: { columns: ['Where', 'Limit', 'Used', 'Left', 'How it counts'], rows },
      note: [...warnings, CHANGE_NOTE].join(' '),
    }
  },
}
