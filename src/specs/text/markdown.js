// Markdown tools built on marked: rendering to HTML (unsanitised here; the
// components sanitise before showing anything), table of contents, link
// extraction, a conservative formatter, and Markdown to plain text.
import { Marked } from 'marked'
import { graphemes, formatCount } from './spec-utils.js'
import { decodeEntities, htmlToText } from './html.js'

// ── Slugs ─────────────────────────────────────────────────────────────────

/**
 * GitHub-style heading anchors: lowercase, drop punctuation except - and _,
 * spaces become hyphens, repeats get -1, -2…
 */
export function createSlugger() {
  // How many times each base slug has been handed out with a number after it.
  const seen = new Map()
  return text => {
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-')
    let slug = base
    while (seen.has(slug)) {
      const n = seen.get(base) + 1
      seen.set(base, n)
      slug = `${base}-${n}`
    }
    seen.set(slug, 0)
    return slug
  }
}

// ── Inline text ───────────────────────────────────────────────────────────

/** Plain text of inline tokens: links and emphasis lose their markup, images give their alt text. */
export function inlineText(tokens = []) {
  let out = ''
  for (const t of tokens) {
    switch (t.type) {
      case 'text': out += t.tokens ? inlineText(t.tokens) : decodeEntities(t.text); break
      case 'escape': out += t.text; break
      case 'codespan': out += t.text; break
      case 'br': out += '\n'; break
      case 'html': break
      case 'image': out += t.text; break
      case 'checkbox': out += t.checked ? '[x] ' : '[ ] '; break
      default: out += t.tokens ? inlineText(t.tokens) : (t.text ?? '')
    }
  }
  return out
}

// YAML (---) or TOML (+++) front matter at the very top, as used by static site
// generators. Its first line must look like "key: value" or "key = value", so a
// document that simply opens with a horizontal rule is not mistaken for it.
const FRONT_MATTER = /^\uFEFF?(---|\+\+\+)[ \t]*\n(?=[ \t]*[^\s#:=][^\n]*[:=])[\s\S]*?\n(?:\1|\.\.\.)[ \t]*(?:\n|$)/

/** Splits off front matter so it is never read as a horizontal rule and a heading. */
export function splitFrontMatter(md) {
  const text = md.replace(/\r\n?/g, '\n')
  const match = text.match(FRONT_MATTER)
  return match ? { front: match[0].replace(/\n?$/, '\n'), body: text.slice(match[0].length) } : { front: '', body: text }
}

const lexer = (md, gfm = true) => new Marked({ gfm }).lexer(splitFrontMatter(md).body)

// ── Rendering ─────────────────────────────────────────────────────────────

/**
 * Markdown to an HTML string. headingIds adds GitHub-style id attributes so
 * table-of-contents links work. The result is NOT sanitised.
 */
export function renderMarkdown(md, { gfm = true, breaks = false, headingIds = true } = {}) {
  const slug = createSlugger()
  const marked = new Marked({ gfm, breaks: gfm && breaks })
  if (headingIds) {
    marked.use({
      renderer: {
        heading({ tokens, depth }) {
          const id = slug(inlineText(tokens))
          return `<h${depth}${id ? ` id="${id}"` : ''}>${this.parser.parseInline(tokens)}</h${depth}>\n`
        },
      },
    })
  }
  // Front matter is shown as a code block rather than read as Markdown.
  const { front, body } = splitFrontMatter(md)
  return (front ? `<pre><code class="language-yaml">${escapeHtml(front.trimEnd())}</code></pre>\n` : '') + marked.parse(body)
}

const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A complete, self-contained HTML page around rendered Markdown. */
export function wrapHtmlDocument(body, { title = 'Document' } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body { font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1f2328; max-width: 46rem; margin: 2rem auto; padding: 0 1rem; }
pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; }
pre { background: #f6f8fa; padding: 1rem; overflow: auto; border-radius: 6px; }
code { background: #f6f8fa; padding: 0.1em 0.3em; border-radius: 4px; }
pre code { background: none; padding: 0; }
blockquote { margin: 0; padding: 0 1rem; color: #59636e; border-left: 4px solid #d1d9e0; }
table { border-collapse: collapse; } th, td { border: 1px solid #d1d9e0; padding: 0.4rem 0.8rem; }
img { max-width: 100%; }
</style>
</head>
<body>
${body}
</body>
</html>
`
}

/** The first heading's text, for a document title ('' when there is none). */
export function firstHeading(md) {
  try {
    const heading = lexer(md).find(t => t.type === 'heading')
    return heading ? inlineText(heading.tokens).trim() : ''
  } catch {
    // Thousands of nested > or list levels overflow marked's stack. The editor works out a title
    // on every change, so this must not throw; its preview explains the problem instead.
    return ''
  }
}

// ── Table of contents ─────────────────────────────────────────────────────

/** Top-level headings with their level, plain text and GitHub-style anchor. */
export function headingsOf(md) {
  const slug = createSlugger()
  return lexer(md).filter(t => t.type === 'heading').map(t => {
    const text = inlineText(t.tokens).trim()
    return { level: t.depth, text, slug: slug(text) }
  })
}

export function markdownToc(md, { minLevel = 1, maxLevel = 3, ordered = false, links = true, skipTitle = true } = {}) {
  let headings = headingsOf(md)
  if (skipTitle && headings.length > 1) {
    const top = Math.min(...headings.map(h => h.level))
    if (headings[0].level === top && headings.filter(h => h.level === top).length === 1) headings = headings.slice(1)
  }
  headings = headings.filter(h => h.level >= minLevel && h.level <= maxLevel && h.text)
  if (!headings.length) return { toc: '', count: 0 }
  const base = Math.min(...headings.map(h => h.level))
  const indent = ordered ? '   ' : '  '
  const counters = []
  const lines = headings.map(h => {
    const depth = h.level - base
    counters.length = depth + 1
    counters[depth] = (counters[depth] || 0) + 1
    const label = h.text.replace(/([\\[\]])/g, '\\$1')
    const item = links ? `[${label}](#${h.slug})` : label
    return `${indent.repeat(depth)}${ordered ? `${counters[depth]}.` : '-'} ${item}`
  })
  return { toc: lines.join('\n'), count: headings.length }
}

// ── Links ─────────────────────────────────────────────────────────────────

const HTML_LINK = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi
const HTML_IMAGE = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi

function htmlLinks(html, found) {
  for (const m of html.matchAll(HTML_LINK)) found.push({ kind: 'link', text: htmlToText(m[4]).trim(), url: decodeEntities(m[1] ?? m[2] ?? m[3]), title: '' })
  for (const m of html.matchAll(HTML_IMAGE)) {
    const alt = m[0].match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
    found.push({ kind: 'image', text: alt ? decodeEntities(alt[1] ?? alt[2]) : '', url: decodeEntities(m[1] ?? m[2] ?? m[3]), title: '' })
  }
}

/** Every link and image in a Markdown document, in order, including reference links and raw HTML. */
export function extractMarkdownLinks(md) {
  const tokens = lexer(md)
  const found = []
  const marked = new Marked({ gfm: true })
  marked.walkTokens(tokens, t => {
    if (t.type === 'link') found.push({ kind: 'link', text: inlineText(t.tokens).trim(), url: t.href, title: t.title || '' })
    else if (t.type === 'image') found.push({ kind: 'image', text: t.text, url: t.href, title: t.title || '' })
    else if (t.type === 'html' && t.block) htmlLinks(t.text, found)
    // Inline HTML arrives one tag per token, so read <a>…</a> from the block's own text (minus code spans).
    else if (t.type === 'paragraph' || t.type === 'heading' || (t.type === 'text' && t.tokens)) htmlLinks(t.raw.replace(/(`+)[\s\S]*?\1/g, ''), found)
  })
  return found
}

const csvCell = value => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

// The download follows the output format.
const LINK_DOWNLOADS = {
  urls: { filename: 'links.txt', type: 'text/plain' },
  markdown: { filename: 'links.md', type: 'text/markdown' },
  csv: { filename: 'links.csv', type: 'text/csv' },
}

export const markdownLinkExtractor = {
  input: {
    label: 'Markdown',
    sample: '# Project\n\nRead the [guide](https://example.com/guide "Guide") and the [FAQ][faq].\n' +
      'Logo: ![Company logo](images/logo.png)\n\nVisit <https://example.org> or https://example.net/page.\n\n' +
      '<a href="https://example.com/html-link">an HTML link</a>\n\n[faq]: https://example.com/faq',
  },
  options: [
    { key: 'images', label: 'Include images', type: 'toggle', default: true },
    { key: 'webOnly', label: 'Only web addresses (http and https)', type: 'toggle', default: false },
    { key: 'unique', label: 'Remove duplicate addresses', type: 'toggle', default: true },
    {
      key: 'format', label: 'Output', type: 'select', default: 'urls', choices: [
        { value: 'urls', label: 'Addresses only, one per line' },
        { value: 'markdown', label: 'Markdown list of links' },
        { value: 'csv', label: 'CSV (text, address, kind)' },
      ],
    },
  ],
  output: { label: 'Links', filename: 'links.txt' },
  run(input, options) {
    let links = extractMarkdownLinks(input)
    if (!options.images) links = links.filter(l => l.kind !== 'image')
    if (options.webOnly) links = links.filter(l => /^https?:\/\//i.test(l.url))
    const total = links.length
    if (options.unique) {
      const seen = new Set()
      links = links.filter(l => (seen.has(l.url) ? false : seen.add(l.url)))
    }
    let output
    if (options.format === 'markdown') output = links.map(l => `- ${l.kind === 'image' ? '!' : ''}[${(l.text || l.url).replace(/([\\[\]])/g, '\\$1')}](${/[\s()]/.test(l.url) ? `<${l.url}>` : l.url})`).join('\n')
    else if (options.format === 'csv') output = ['text,url,kind', ...links.map(l => [l.text, l.url, l.kind].map(csvCell).join(','))].join('\n')
    else output = links.map(l => l.url).join('\n')
    return {
      output: links.length ? output : '',
      ...(LINK_DOWNLOADS[options.format] || LINK_DOWNLOADS.urls),
      stats: [
        { label: 'Links', value: formatCount(links.filter(l => l.kind === 'link').length) },
        { label: 'Images', value: formatCount(links.filter(l => l.kind === 'image').length) },
        ...(options.unique ? [{ label: 'Duplicates removed', value: formatCount(total - links.length) }] : []),
      ],
      table: links.length ? { columns: ['Text', 'Address', 'Kind'], rows: links.slice(0, 500).map(l => [l.text || '—', l.url, l.kind]) } : undefined,
      note: input.trim() && !total ? 'No links found.' : undefined,
    }
  },
}

export const markdownTocSpec = {
  input: {
    label: 'Markdown',
    sample: '# My Project\n\n## Getting started\n\n### Install\n\n### First run\n\n## Usage\n\n```sh\n# not a heading\n```\n\n## FAQ & help\n\n## Usage\n',
  },
  options: [
    { key: 'minLevel', label: 'From heading level', type: 'select', default: 1, choices: [1, 2, 3, 4, 5, 6].map(n => ({ value: n, label: `H${n}` })) },
    { key: 'maxLevel', label: 'To heading level', type: 'select', default: 3, choices: [1, 2, 3, 4, 5, 6].map(n => ({ value: n, label: `H${n}` })) },
    { key: 'links', label: 'Link each entry to its heading', type: 'toggle', default: true, help: 'Anchors follow GitHub’s rules.' },
    { key: 'ordered', label: 'Numbered list', type: 'toggle', default: false },
    { key: 'skipTitle', label: 'Leave out the document title', type: 'toggle', default: true, help: 'Skips the first heading when it is the only one at the top level.' },
  ],
  output: { label: 'Table of contents', filename: 'toc.md' },
  run(input, options) {
    const minLevel = Math.min(options.minLevel, options.maxLevel)
    const maxLevel = Math.max(options.minLevel, options.maxLevel)
    const { toc, count } = markdownToc(input, { ...options, minLevel, maxLevel })
    const all = headingsOf(input).length
    return {
      output: toc,
      stats: [{ label: 'Headings listed', value: formatCount(count) }],
      note: !input.trim() ? undefined : !all ? 'No headings found. Headings start with # at the beginning of a line.' : !count ? `No headings between H${minLevel} and H${maxLevel}.` : undefined,
    }
  },
}

// ── Formatter ─────────────────────────────────────────────────────────────

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const THEMATIC = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/

/** Splits a table row on pipes that are not escaped, keeping each cell's text exactly. */
export function splitTableRow(line) {
  let row = line.trim()
  if (row.startsWith('|')) row = row.slice(1)
  const cells = []
  let cell = ''
  for (let i = 0; i < row.length; i++) {
    const ch = row[i]
    if (ch === '\\' && i + 1 < row.length) {
      cell += ch + row[i + 1]
      i++
    } else if (ch === '|') {
      cells.push(cell)
      cell = ''
    } else cell += ch
  }
  if (cell.trim() !== '' || !row.endsWith('|')) cells.push(cell)
  return cells.map(c => c.trim())
}

// Wide characters (CJK, full-width, emoji) take two columns in a monospace editor.
const WIDE = /^(?:[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Extended_Pictographic})/u
export const displayWidth = text => graphemes(text).reduce((w, g) => w + (WIDE.test(g) ? 2 : 1), 0)

function formatTable(raw, align) {
  const lines = raw.split('\n').filter(line => line.trim())
  const header = splitTableRow(lines[0])
  const columns = header.length
  const rows = lines.slice(2).map(line => {
    const cells = splitTableRow(line)
    while (cells.length < columns) cells.push('')
    return cells
  })
  const widths = header.map((cell, i) => Math.max(3, displayWidth(cell), ...rows.map(r => displayWidth(r[i] ?? ''))))
  const pad = (cell, i) => {
    const space = ' '.repeat(Math.max(0, widths[i] - displayWidth(cell)))
    if (align[i] === 'right') return space + cell
    if (align[i] === 'center') {
      const left = Math.floor(space.length / 2)
      return space.slice(0, left) + cell + space.slice(left)
    }
    return cell + space
  }
  const line = cells => `| ${cells.map((c, i) => (i < columns ? pad(c, i) : c)).join(' | ')} |`
  const rule = widths.map((w, i) => {
    const a = align[i]
    if (a === 'center') return `:${'-'.repeat(w - 2)}:`
    if (a === 'left') return `:${'-'.repeat(w - 1)}`
    if (a === 'right') return `${'-'.repeat(w - 1)}:`
    return '-'.repeat(w)
  })
  return [line(header), `| ${rule.join(' | ')} |`, ...rows.map(line)].join('\n')
}

/** Trailing spaces: two or more before another line are a hard break; anything else goes. */
function trimLineEnds(lines, { hardBreaks = 'backslash', isBreakBefore = () => true } = {}) {
  return lines.map((line, i) => {
    const match = line.match(/^(.*?)([ \t]+)$/)
    if (!match) return line
    const next = lines[i + 1]
    const hard = / {2,}$/.test(match[2]) && next !== undefined && next.trim() !== '' && isBreakBefore(next) && match[1].trim() !== ''
    if (!hard) return match[1]
    return hardBreaks === 'backslash' ? `${match[1]}\\` : `${match[1]}  `
  })
}

const BULLET = /^(\s*)([*+-])(?=[ \t]|$)/

function formatList(raw, bullet, options) {
  const lines = raw.split('\n')
  // Leave the markers alone if items at the same indent use different bullets (they are separate lists).
  const byIndent = new Map()
  let fence = null
  for (const line of lines) {
    const f = line.trimStart().match(/^(`{3,}|~{3,})/)
    if (f) {
      if (!fence) fence = f[1]
      else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null
      continue
    }
    if (fence || THEMATIC.test(line)) continue
    const m = line.match(BULLET)
    if (m) {
      const seen = byIndent.get(m[1].length)
      if (seen && seen !== m[2]) return trimLineEnds(lines, { ...options, isBreakBefore: next => !BULLET.test(next) }).join('\n')
      byIndent.set(m[1].length, m[2])
    }
  }
  fence = null
  const out = lines.map(line => {
    const f = line.trimStart().match(/^(`{3,}|~{3,})/)
    if (f) {
      if (!fence) fence = f[1]
      else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null
      return line
    }
    if (fence || THEMATIC.test(line)) return line
    return line.replace(BULLET, (m, indent) => indent + bullet)
  })
  // Only trim line ends outside code fences.
  fence = null
  const inFence = out.map(line => {
    const f = line.trimStart().match(/^(`{3,}|~{3,})/)
    const was = !!fence
    if (f) {
      if (!fence) fence = f[1]
      else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null
    }
    return was || !!f
  })
  const trimmed = trimLineEnds(out, { ...options, isBreakBefore: next => !BULLET.test(next) && !/^\s*\d+[.)](?:\s|$)/.test(next) })
  return out.map((line, i) => (inFence[i] ? line : trimmed[i])).join('\n')
}

/**
 * A conservative Markdown tidy-up. It never changes what the document renders to:
 *  - one blank line between blocks, no trailing spaces, a single final newline
 *  - underlined (setext) headings become # headings; closing #s are removed
 *  - horizontal rules become ---
 *  - bullet markers become the chosen one (when that does not merge separate lists)
 *  - table columns are padded so the pipes line up
 *  - hard line breaks made of two trailing spaces become a visible backslash (optional)
 * Code blocks, HTML blocks and block quotes are left exactly as they are.
 */
export function formatMarkdown(md, { bullet = '-', hardBreaks = 'backslash', headings = true, tables = true } = {}) {
  const { front } = splitFrontMatter(md)
  const tokens = lexer(md)
  const options = { hardBreaks }
  const blocks = []
  let previous = null
  for (const t of tokens) {
    if (t.type === 'space') continue
    let raw = t.raw.replace(/\n+$/, '')
    if (t.type === 'heading' && headings) {
      // A heading that ends in " #" would lose it as a closing sequence, so escape it.
      const text = t.text.split('\n').map(s => s.trim()).join(' ').trim().replace(/(\s)(#+)$/, '$1\\$2')
      raw = `${'#'.repeat(t.depth)}${text ? ` ${text}` : ''}`
    } else if (t.type === 'hr') raw = '---'
    else if (t.type === 'paragraph') raw = trimLineEnds(raw.split('\n'), options).join('\n')
    else if (t.type === 'table' && tables) raw = formatTable(raw, t.align)
    else if (t.type === 'list') {
      const afterList = previous?.type === 'list' && !previous.ordered && !t.ordered
      const mark = afterList ? (previous.bulletUsed === '-' ? '*' : '-') : bullet
      raw = formatList(raw, mark, options)
      t.bulletUsed = mark
    } else if (t.type === 'code' && t.codeBlockStyle === 'indented') raw = raw.replace(/(?:\n[ \t]*)+$/, '')
    if (t.type === 'def' && previous?.type === 'def') blocks[blocks.length - 1] += `\n${raw}`
    else blocks.push(raw)
    previous = t
  }
  const body = blocks.length ? `${blocks.join('\n\n')}\n` : ''
  // Front matter is kept exactly as written.
  return front ? `${front}${body ? `\n${body}` : ''}` : body
}

export const markdownFormatter = {
  input: {
    label: 'Markdown',
    sample: 'My Project\n==========\n\n\n\nSome text with a trailing space \nand a hard break above.  \nNext line.\n' +
      '* first item\n* second item\n    * nested item\n\n***\n\nSection ##\n----------\n\n| Name | Role |\n|:--|--|\n| Ada | Engineer |\n| Grace Hopper | Admiral |\n\n```js\n*  keep   code   as is  \n```\n',
  },
  options: [
    { key: 'bullet', label: 'Bullet for lists', type: 'select', default: '-', choices: [{ value: '-', label: '- (hyphen)' }, { value: '*', label: '* (asterisk)' }, { value: '+', label: '+ (plus)' }] },
    { key: 'hardBreaks', label: 'Hard line breaks', type: 'select', default: 'backslash', choices: [{ value: 'backslash', label: 'Show as a backslash at the line end' }, { value: 'spaces', label: 'Keep as two trailing spaces' }] },
    { key: 'headings', label: 'Turn underlined headings into # headings', type: 'toggle', default: true },
    { key: 'tables', label: 'Line up table columns', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'Formatted Markdown', filename: 'formatted.md', type: 'text/markdown' },
  run(input, options) {
    if (!input.trim()) return ''
    const output = formatMarkdown(input, options)
    return { output, note: output === input ? 'This Markdown is already tidy.' : undefined }
  },
}

// ── Markdown to plain text ────────────────────────────────────────────────

function blockText(tokens) {
  const parts = []
  for (const t of tokens) {
    switch (t.type) {
      case 'space': case 'hr': case 'def': break
      case 'heading': case 'paragraph': parts.push(inlineText(t.tokens)); break
      case 'text': parts.push(t.tokens ? inlineText(t.tokens) : decodeEntities(t.text)); break
      case 'code': parts.push(t.text); break
      case 'blockquote': parts.push(blockText(t.tokens)); break
      case 'list': parts.push(t.items.map(item => blockText(item.tokens)).join('\n')); break
      case 'table': parts.push([t.header, ...t.rows].map(row => row.map(cell => inlineText(cell.tokens)).join('\t')).join('\n')); break
      case 'html': parts.push(htmlToText(t.text)); break
      default: if (t.text) parts.push(t.text)
    }
  }
  return parts.filter(p => p !== '').join('\n\n')
}

/** The text of a Markdown document without its markup: what a reader sees, one block per paragraph. */
export function markdownToPlainText(md) {
  return blockText(lexer(md)).replace(/\n{3,}/g, '\n\n').trim()
}
