// Markdown and HTML turned into a small block model that pdf-convert-compose.js lays out.
// Markdown is read with marked; HTML is first turned into Markdown with the text tools'
// converter (turndown), which parses it inertly: no scripts run and nothing is loaded.
// DOM-free (turndown brings its own parser in Node).
//
// Blocks: heading { level, runs } · paragraph { runs } · list { ordered, start, items: [{ checked, blocks }] }
//         quote { blocks } · code { text } · rule · table { align, header: runs[], rows: runs[][] }
//         image { src, alt } · pagebreak
// Runs:   { text, bold?, italic?, code?, strike?, link? }
import { Marked } from 'marked'
import { splitFrontMatter } from '../text/markdown.js'
import { htmlToMarkdown } from '../text/html-to-markdown.js'
import { decodeEntities } from '../text/html.js'

const SAFE_LINK = /^(?:https?:|mailto:)/i

/** A link target the PDF may point to, or null (relative links and javascript: are dropped). */
export function safeLink(href) {
  const value = String(href || '').trim()
  if (!SAFE_LINK.test(value)) return null
  try {
    return new URL(value).href
  } catch {
    return null
  }
}

function inline(tokens = [], style = {}, out = []) {
  for (const t of tokens) {
    switch (t.type) {
      case 'text':
        if (t.tokens?.length) inline(t.tokens, style, out)
        else out.push({ ...style, text: decodeEntities(t.text ?? '') })
        break
      case 'escape': out.push({ ...style, text: t.text }); break
      case 'strong': inline(t.tokens, { ...style, bold: true }, out); break
      case 'em': inline(t.tokens, { ...style, italic: true }, out); break
      case 'del': inline(t.tokens, { ...style, strike: true }, out); break
      case 'codespan': out.push({ ...style, code: true, text: decodeEntities(t.text ?? '') }); break
      case 'br': out.push({ ...style, text: '\n' }); break
      case 'link': {
        const link = safeLink(t.href)
        inline(t.tokens, link ? { ...style, link } : style, out)
        break
      }
      case 'image': out.push({ ...style, italic: true, text: `[Image${t.text ? `: ${decodeEntities(t.text)}` : ''}]` }); break
      case 'html': if (/^<br\s*\/?>$/i.test(t.text.trim())) out.push({ ...style, text: '\n' }); break
      case 'checkbox': break
      default:
        if (t.tokens?.length) inline(t.tokens, style, out)
        else if (typeof t.text === 'string') out.push({ ...style, text: decodeEntities(t.text) })
    }
  }
  return out
}

/** A paragraph's tokens, split so images on their own become image blocks. */
function paragraphBlocks(tokens) {
  const blocks = []
  let pending = []
  const flush = () => {
    const runs = inline(pending)
    if (runs.some(r => r.text.trim())) blocks.push({ type: 'paragraph', runs: trimRuns(runs) })
    pending = []
  }
  for (const t of tokens || []) {
    if (t.type === 'image') {
      flush()
      blocks.push({ type: 'image', src: t.href || '', alt: decodeEntities(t.text || '') })
    } else pending.push(t)
  }
  flush()
  return blocks
}

/** Removes line breaks and spaces at the start and end of a run list. */
function trimRuns(runs) {
  const out = runs.map(r => ({ ...r }))
  while (out.length && !out[0].text.replace(/^[\s\n]+/, '')) out.shift()
  while (out.length && !out[out.length - 1].text.replace(/[\s\n]+$/, '')) out.pop()
  if (out.length) {
    out[0].text = out[0].text.replace(/^[ \t\n]+/, '')
    out[out.length - 1].text = out[out.length - 1].text.replace(/[ \t\n]+$/, '')
  }
  return out
}

const PAGE_BREAK = /^\s*(?:<!--\s*page-?break\s*-->|<div[^>]*page-break-(?:before|after)\s*:\s*always[^>]*>\s*<\/div>|\\pagebreak|\\newpage)\s*$/i

function blocksFromTokens(tokens, depth = 0) {
  const blocks = []
  for (const t of tokens || []) {
    switch (t.type) {
      case 'heading': blocks.push({ type: 'heading', level: Math.min(6, Math.max(1, t.depth)), runs: trimRuns(inline(t.tokens)) }); break
      case 'paragraph': blocks.push(...paragraphBlocks(t.tokens)); break
      case 'text': {
        const runs = trimRuns(t.tokens?.length ? inline(t.tokens) : [{ text: decodeEntities(t.text || '') }])
        if (runs.length) blocks.push({ type: 'paragraph', runs })
        break
      }
      case 'list':
        blocks.push({
          type: 'list', ordered: !!t.ordered, start: Number.isFinite(t.start) ? t.start : 1,
          items: t.items.map(item => ({ checked: item.task ? !!item.checked : null, blocks: blocksFromTokens(item.tokens, depth + 1) })),
        })
        break
      case 'blockquote': blocks.push({ type: 'quote', blocks: blocksFromTokens(t.tokens, depth + 1) }); break
      case 'code': blocks.push({ type: 'code', text: t.text || '' }); break
      case 'hr': blocks.push({ type: 'rule' }); break
      case 'table':
        blocks.push({
          type: 'table',
          align: t.align.map(a => a || 'left'),
          header: t.header.map(cell => trimRuns(inline(cell.tokens))),
          rows: t.rows.map(row => row.map(cell => trimRuns(inline(cell.tokens)))),
        })
        break
      case 'html': {
        if (PAGE_BREAK.test(t.text) || /^\s*\\(?:pagebreak|newpage)\s*$/.test(t.raw || '')) { blocks.push({ type: 'pagebreak' }); break }
        if (depth < 4) {
          const md = htmlToMarkdown(t.text, { tidy: false })
          if (md.trim() && md.trim() !== t.text.trim()) blocks.push(...markdownToBlocks(md, { depth: depth + 1 }))
        }
        break
      }
      default:
        if (t.type === 'paragraph' || !t.raw) break
        if (/^\s*\\(?:pagebreak|newpage)\s*$/.test(t.raw)) blocks.push({ type: 'pagebreak' })
    }
  }
  return blocks
}

/** Markdown (GitHub flavoured) as blocks. "<!-- pagebreak -->" on its own line starts a new page. */
export function markdownToBlocks(markdown, { depth = 0 } = {}) {
  const body = splitFrontMatter(String(markdown ?? '')).body
  // "\pagebreak" and "\newpage" lines, as in Pandoc.
  const prepared = body.replace(/^[ \t]*\\(?:pagebreak|newpage)[ \t]*$/gm, '<!-- pagebreak -->')
  const tokens = new Marked({ gfm: true }).lexer(prepared)
  return blocksFromTokens(tokens, depth)
}

/** HTML as blocks (through Markdown). Styles are not kept; structure, links, tables and embedded images are. */
export function htmlToBlocks(html) {
  const source = String(html ?? '')
  if (!source.trim()) return []
  // Page-break hints survive the trip through Markdown as comments.
  const marked = source.replace(/<(?:div|p|br|hr|span)[^>]*page-break-(?:before|after)\s*:\s*always[^>]*>(?:\s*<\/(?:div|p|span)>)?/gi, '\n\n<p>@@PDF-PAGE-BREAK@@</p>\n\n')
  const md = htmlToMarkdown(marked, { tidy: false })
  const blocks = markdownToBlocks(md)
  return blocks.map(b => (b.type === 'paragraph' && b.runs.map(r => r.text).join('').trim() === '@@PDF-PAGE-BREAK@@' ? { type: 'pagebreak' } : b))
}

/** The text of runs, for tests and previews. */
export const runsText = runs => runs.map(r => r.text).join('')
