// Social Share Link Generator (TextTool spec with no input box): builds the links that
// open a platform's share or compose window with a page and some text filled in, for
// share buttons on a website, newsletters or QR codes. Building them sends nothing
// anywhere; a request only happens when someone opens a link.
//
// Link formats: X, Threads, Bluesky, WhatsApp, Telegram and Pinterest document theirs
// (checked December 2026); mailto: is RFC 6068. Facebook, LinkedIn, Reddit, Hacker News,
// Mastodon and sms: links are long-standing conventions without current documentation.
import { formatCount } from '../text/spec-utils.js'

/** encodeURIComponent plus ! ' ( ) *, so links are also safe inside Markdown and HTML. */
export const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)

/** "a=1&b=2" from [key, value] pairs, skipping empty values. Spaces become %20, never "+". */
export const query = pairs => pairs.filter(([, value]) => value).map(([key, value]) => `${key}=${encode(value)}`).join('&')

const joinText = (parts, sep = ' ') => parts.filter(Boolean).join(sep)
const tagText = tags => tags.map(tag => `#${tag}`).join(' ')

export const SHARE_TARGETS = [
  { id: 'x', name: 'X', needs: 'any', uses: 'text, link, hashtags, username', documented: true,
    build: o => `https://x.com/intent/tweet?${query([['text', o.text], ['url', o.url], ['hashtags', o.tags.join(',')], ['via', o.via]])}` },
  { id: 'facebook', name: 'Facebook', needs: 'url', uses: 'link', documented: false,
    build: o => `https://www.facebook.com/sharer/sharer.php?${query([['u', o.url]])}` },
  { id: 'linkedin', name: 'LinkedIn', needs: 'url', uses: 'link', documented: false,
    build: o => `https://www.linkedin.com/sharing/share-offsite/?${query([['url', o.url]])}` },
  { id: 'threads', name: 'Threads', needs: 'any', uses: 'text, link, first hashtag as topic', documented: true,
    build: o => `https://www.threads.com/intent/post?${query([['text', o.text], ['url', o.url], ['tag', o.tags.find(tag => tag.length <= 50)]])}` },
  { id: 'bluesky', name: 'Bluesky', needs: 'any', uses: 'text, hashtags, link', documented: true,
    build: o => `https://bsky.app/intent/compose?${query([['text', joinText([o.text, tagText(o.tags), o.url])]])}` },
  { id: 'mastodon', name: 'Mastodon', needs: 'any', uses: 'text, hashtags, link', documented: false,
    build: o => `https://${o.server}/share?${query([['text', joinText([o.text, tagText(o.tags), o.url])]])}` },
  { id: 'reddit', name: 'Reddit', needs: 'url', uses: 'link, title', documented: false,
    build: o => `https://www.reddit.com/submit?${query([['url', o.url], ['title', o.title]])}` },
  { id: 'hacker-news', name: 'Hacker News', needs: 'url', uses: 'link, title', documented: false,
    build: o => `https://news.ycombinator.com/submitlink?${query([['u', o.url], ['t', o.title]])}` },
  { id: 'whatsapp', name: 'WhatsApp', needs: 'any', uses: 'text, link', documented: true,
    build: o => `https://wa.me/?${query([['text', joinText([o.text, o.url])]])}` },
  { id: 'telegram', name: 'Telegram', needs: 'url', uses: 'link, text', documented: true,
    build: o => `https://t.me/share/url?${query([['url', o.url], ['text', o.text]])}` },
  { id: 'pinterest', name: 'Pinterest', needs: 'url', uses: 'link, image, text', documented: true,
    build: o => `https://www.pinterest.com/pin/create/button/?${query([['url', o.url], ['media', o.image], ['description', o.text]])}` },
  // RFC 6068: line breaks in a mailto: body are written as %0D%0A.
  { id: 'email', name: 'Email', needs: 'any', uses: 'title as subject, text, link', documented: true,
    build: o => `mailto:?${query([['subject', o.title], ['body', joinText([o.body, o.url], '\n\n').replace(/\r?\n/g, '\r\n')]])}` },
  { id: 'sms', name: 'Text message', needs: 'any', uses: 'text, link', documented: false,
    build: o => `sms:?&${query([['body', joinText([o.text, o.url])]])}` },
]

/**
 * Reads a web address typed by a person: adds https:// when it is missing and refuses
 * anything that is not http or https. Returns { url } or { error } ({ url: '' } when blank).
 */
export function readWebAddress(raw, what = 'The page link') {
  const value = String(raw || '').trim()
  if (!value) return { url: '' }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) {
    const scheme = value.slice(0, value.indexOf(':'))
    // "example.com:8080/page" is a host with a port, not a scheme.
    if (!scheme.includes('.')) return { error: `${what} must start with http:// or https://.` }
  }
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`
  try {
    const parsed = new URL(candidate)
    if (!/\.[a-z0-9-]{2,}$/i.test(parsed.hostname) && !/\.xn--/i.test(parsed.hostname)) return { error: `${what} needs a full address, such as example.com/page.` }
    return { url: parsed.href }
  } catch {
    return { error: `${what} does not look like a web address.` }
  }
}

/** Mastodon server name from "mastodon.social", "https://mastodon.social/" or "@me@mastodon.social". */
export function readServer(raw) {
  const host = String(raw || '').trim().replace(/^https?:\/\//i, '').replace(/^@?[^@/\s]+@/, '').replace(/[/?#].*$/, '').toLowerCase()
  if (!host) return { server: 'mastodon.social' }
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host) ? { server: host } : { error: 'The Mastodon server should look like mastodon.social.' }
}

/** Hashtags typed as "news, #recipes cooking" → ['news', 'recipes', 'cooking']. */
export function readTags(raw) {
  return String(raw || '').split(/[\s,;]+/).map(tag => tag.replace(/^[#＃]+/, '')).filter(tag => /^[\p{L}\p{M}\p{N}_]*\p{L}[\p{L}\p{M}\p{N}_]*$/u.test(tag))
}

/** Builds every share link that has what it needs. Returns { links: [{ target, link }], skipped, error }. */
export function buildShareLinks(options) {
  const page = readWebAddress(options.url)
  if (page.error) return { error: page.error }
  const image = readWebAddress(options.image, 'The image link')
  if (image.error) return { error: image.error }
  const server = readServer(options.server)
  if (server.error) return { error: server.error }
  const via = String(options.via || '').trim().replace(/^@/, '')
  if (via && !/^[A-Za-z0-9_]{1,15}$/.test(via)) return { error: 'An X username has up to 15 letters, numbers or underscores.' }
  const title = String(options.title || '').trim()
  const body = String(options.text || '').trim()
  const values = {
    url: page.url,
    title,
    body,
    // Post text falls back to the title, so a title alone still fills in every link.
    text: body || title,
    tags: readTags(options.hashtags),
    via,
    image: image.url,
    server: server.server,
  }
  if (!values.url && !values.text) return { links: [], skipped: [] }
  const links = []
  const skipped = []
  for (const target of SHARE_TARGETS) {
    if (target.needs === 'url' && !values.url) skipped.push(target)
    else links.push({ target, link: target.build(values) })
  }
  return { links, skipped }
}

const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const FORMATS = {
  list: ({ target, link }) => `${target.name}: ${link}`,
  links: ({ link }) => link,
  html: ({ target, link }) => `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">Share on ${escapeHtml(target.name)}</a>`,
  markdown: ({ target, link }) => `[Share on ${target.name}](${link})`,
}

// HTML and Markdown links download as .html and .md files; the plain lists as text.
const DOWNLOADS = {
  html: { filename: 'share-links.html', type: 'text/html' },
  markdown: { filename: 'share-links.md', type: 'text/markdown' },
  text: { filename: 'share-links.txt', type: 'text/plain' },
}

function listNames(targets) {
  const names = targets.map(t => t.name)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
}

export const shareLinkGenerator = {
  input: false,
  options: [
    { key: 'url', label: 'Page link', type: 'text', default: '', placeholder: 'https://example.com/your-page', wide: true },
    { key: 'title', label: 'Title', type: 'text', default: '', placeholder: 'Used by Reddit, Hacker News and email', wide: true, help: 'Also used as the post text when that is empty.' },
    { key: 'text', label: 'Post text', type: 'textarea', default: '', placeholder: 'Ready-made words people can edit before posting', rows: 3 },
    { key: 'hashtags', label: 'Hashtags', type: 'text', default: '', placeholder: 'news, recipes', help: 'Without the #. Added on X, Bluesky and Mastodon; Threads uses the first as its topic.' },
    { key: 'via', label: 'Your X username', type: 'text', default: '', placeholder: 'yourname', help: 'Adds “via @yourname” to posts on X.' },
    { key: 'image', label: 'Image link for Pinterest', type: 'text', default: '', placeholder: 'https://example.com/picture.jpg' },
    { key: 'server', label: 'Mastodon server', type: 'text', default: 'mastodon.social', help: 'Mastodon has no central site, so links open on one server.' },
    {
      key: 'format', label: 'Write the links as', type: 'select', default: 'list', choices: [
        { value: 'list', label: 'Name and link' },
        { value: 'links', label: 'Links only' },
        { value: 'html', label: 'HTML links for a web page' },
        { value: 'markdown', label: 'Markdown links' },
      ],
    },
  ],
  output: { label: 'Share links', filename: 'share-links.txt' },
  run(_input, options) {
    const { links, skipped, error } = buildShareLinks(options)
    if (error) return { output: '', error }
    if (!links.length) return { output: '', note: 'Enter a page link, some text, or both, and the share links appear here.' }
    const format = FORMATS[options.format] || FORMATS.list
    const notes = []
    if (skipped.length) notes.push(`${listNames(skipped)} need a page link.`)
    const undocumented = links.filter(l => !l.target.documented).map(l => l.target)
    if (undocumented.length) notes.push(`${listNames(undocumented)} do not document their share links; these long-standing formats could change.`)
    notes.push('Nothing is sent anywhere until someone opens a link.')
    return {
      output: links.map(format).join('\n'),
      ...(DOWNLOADS[options.format] || DOWNLOADS.text),
      stats: [
        { label: 'Links', value: formatCount(links.length) },
        { label: 'Need a page link', value: formatCount(skipped.length) },
      ],
      table: { columns: ['Where', 'Fills in', 'Share link'], rows: links.map(({ target, link }) => [target.name, target.uses, link]) },
      note: notes.join(' '),
    }
  },
}
