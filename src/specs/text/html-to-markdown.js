// HTML to Markdown with turndown. In the browser turndown parses with
// DOMParser, which builds an inert document (no scripts run, no images load);
// in Node it uses its bundled parser, so this module also runs in tests.
import TurndownService from 'turndown'
import { formatCount } from './spec-utils.js'
import { formatMarkdown } from './markdown.js'

// Plain DOM walking only: turndown's Node parser (domino) lacks iterable collections and closest().
const elements = node => Array.from(node.children || [])
const childIndex = node => elements(node.parentNode).indexOf(node)

function ancestor(node, name) {
  for (let n = node.parentNode; n; n = n.parentNode) if (n.nodeName === name) return n
  return null
}

function tableRows(table) {
  const rows = []
  for (const section of elements(table)) {
    if (section.nodeName === 'TR') rows.push(section)
    else if (/^(THEAD|TBODY|TFOOT)$/.test(section.nodeName)) for (const row of elements(section)) if (row.nodeName === 'TR') rows.push(row)
  }
  return rows
}

function cellAlign(cell) {
  const value = (cell.getAttribute('align') || (cell.getAttribute('style') || '').match(/text-align\s*:\s*(\w+)/i)?.[1] || '').toLowerCase()
  return value === 'left' || value === 'right' || value === 'center' ? value : ''
}

/** Adds rules for GitHub-flavoured tables, strikethrough and task lists, and tidier list items. */
function addRules(service, { bullet }) {
  // Elements that are not content: drop them with everything inside.
  service.remove(['head', 'script', 'style', 'noscript', 'template', 'title', 'meta', 'link', 'iframe', 'object', 'embed', 'canvas'])

  service.addRule('strikethrough', {
    filter: ['del', 's', 'strike'],
    replacement: content => (content.trim() ? `~~${content}~~` : content),
  })

  service.addRule('taskListCheckbox', {
    filter: node => node.nodeName === 'INPUT' && (node.getAttribute('type') || '').toLowerCase() === 'checkbox' && node.parentNode?.nodeName === 'LI',
    replacement: (content, node) => (node.hasAttribute('checked') ? '[x] ' : '[ ] '),
  })

  // "- item" with one space, numbered from the list's start attribute.
  service.addRule('listItem', {
    filter: 'li',
    replacement: (content, node) => {
      const parent = node.parentNode
      let marker = `${bullet} `
      if (parent.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start')) || 1
        marker = `${start + childIndex(node)}. `
      }
      const body = content
        .replace(/^\n+/, '')
        .replace(/^(\[[ x]\]) +/, '$1 ')
        .replace(/\n+$/, '\n')
        .replace(/\n(?!$)/g, `\n${' '.repeat(marker.length)}`)
      return marker + body + (node.nextSibling && !/\n$/.test(body) ? '\n' : '')
    },
  })

  service.addRule('tableSection', {
    filter: ['thead', 'tbody', 'tfoot'],
    replacement: content => content,
  })

  service.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: content => ` ${content.replace(/\s*\n+\s*/g, ' ').trim().replace(/\|/g, '\\|')} |`,
  })

  service.addRule('tableRow', {
    filter: 'tr',
    replacement: (content, node) => {
      let row = `|${content}\n`
      // GitHub tables need a header row; the first row of the table plays that part.
      const table = ancestor(node, 'TABLE')
      if (table && tableRows(table)[0] === node) {
        const cells = elements(node).filter(c => c.nodeName === 'TH' || c.nodeName === 'TD')
        const rule = cells.map(cell => ({ left: ':---', right: '---:', center: ':---:' })[cellAlign(cell)] || '---')
        row += `| ${rule.join(' | ')} |\n`
      }
      return row
    },
  })

  service.addRule('table', {
    filter: 'table',
    replacement: content => `\n\n${content.replace(/\n+/g, '\n').trim()}\n\n`,
  })
}

/**
 * Converts HTML to Markdown.
 *   headingStyle atx (#) | setext (underlined)    bullet - * +
 *   codeBlockStyle fenced | indented               fence ``` | ~~~
 *   emDelimiter _ | *    strongDelimiter ** | __    linkStyle inlined | referenced
 *   tidy: run the Markdown formatter over the result (lines up tables)
 */
export function htmlToMarkdown(html, options = {}) {
  const {
    headingStyle = 'atx', bullet = '-', codeBlockStyle = 'fenced', fence = '```',
    emDelimiter = '_', strongDelimiter = '**', linkStyle = 'inlined', tidy = true,
  } = options
  if (!html.trim()) return ''
  const service = new TurndownService({ headingStyle, bulletListMarker: bullet, codeBlockStyle, fence, emDelimiter, strongDelimiter, linkStyle, hr: '---' })
  addRules(service, { bullet })
  const markdown = service.turndown(html)
  return tidy ? formatMarkdown(markdown, { bullet, headings: headingStyle === 'atx', hardBreaks: 'spaces' }).replace(/\n$/, '') : markdown
}

export const htmlToMarkdownSpec = {
  input: {
    label: 'HTML',
    placeholder: 'Paste HTML (a whole page or a fragment)…',
    sample: '<h1>Release notes</h1>\n<p>Version <strong>2.0</strong> is <em>finally</em> out. Read the <a href="https://example.com/blog" title="Blog">announcement</a>.</p>\n' +
      '<ul><li>Faster start-up</li><li><del>Old API</del> removed</li><li><input type="checkbox" checked> Docs updated</li></ul>\n' +
      '<ol start="3"><li>Third step</li><li>Fourth step</li></ol>\n<pre><code class="language-js">const answer = 42\n</code></pre>\n' +
      '<table><thead><tr><th>Plan</th><th align="right">Price</th></tr></thead><tbody><tr><td>Free</td><td align="right">$0</td></tr><tr><td>Pro | Team</td><td align="right">$8</td></tr></tbody></table>\n' +
      '<blockquote><p>Privacy first.</p></blockquote>\n<script>alert("not copied")</script>',
  },
  options: [
    { key: 'headingStyle', label: 'Headings', type: 'select', default: 'atx', choices: [{ value: 'atx', label: '# Heading' }, { value: 'setext', label: 'Underlined (H1 and H2 only)' }] },
    { key: 'bullet', label: 'Bullets', type: 'select', default: '-', choices: [{ value: '-', label: '- (hyphen)' }, { value: '*', label: '* (asterisk)' }, { value: '+', label: '+ (plus)' }] },
    { key: 'codeBlockStyle', label: 'Code blocks', type: 'select', default: 'fenced', choices: [{ value: 'fenced', label: 'Fenced (```)' }, { value: 'indented', label: 'Indented (4 spaces)' }] },
    { key: 'emDelimiter', label: 'Italic', type: 'select', default: '_', choices: [{ value: '_', label: '_text_' }, { value: '*', label: '*text*' }] },
    { key: 'strongDelimiter', label: 'Bold', type: 'select', default: '**', choices: [{ value: '**', label: '**text**' }, { value: '__', label: '__text__' }] },
    { key: 'linkStyle', label: 'Links', type: 'select', default: 'inlined', choices: [{ value: 'inlined', label: 'Inline [text](url)' }, { value: 'referenced', label: 'Reference [text][1]' }] },
    { key: 'tidy', label: 'Tidy the result (line up tables, tidy spacing)', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'Markdown', filename: 'converted.md', type: 'text/markdown' },
  run(input, options) {
    const output = htmlToMarkdown(input, options)
    return {
      output,
      stats: [{ label: 'Markdown lines', value: formatCount(output ? output.split('\n').length : 0) }],
      note: input.trim() && !output.trim() ? 'This HTML has no visible content to convert.' : undefined,
    }
  },
}
