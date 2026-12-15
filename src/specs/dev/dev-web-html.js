// HTML formatter (js-beautify) and minifier (our own tokenizer).
// The minifier never touches <pre>, <textarea>, <script> or <title> content,
// keeps one space wherever a space can show (between inline elements and text),
// and removes it only next to block-level tags, where browsers ignore it.
import { formatCount } from '../text/spec-utils.js'
import { sizeChange, indentUnit, INDENT_CHOICES } from './dev-web-common.js'
import { beautifier, minifyCss } from './dev-web-css.js'
import { parseJson, printJson } from './dev-web-json.js'

// ── Formatter ───────────────────────────────────────────────────────────

export function formatHtml(html, { indent = '2', wrap = '0', wrapAttributes = 'auto', indentInner = false, preserveNewlines = true, indentScripts = 'normal' } = {}) {
  const unit = indentUnit(indent)
  return beautifier('html')(html, {
    indent_size: unit === '\t' ? 1 : unit.length,
    indent_char: unit === '\t' ? '\t' : ' ',
    indent_with_tabs: unit === '\t',
    wrap_line_length: Number(wrap) || 0,
    wrap_attributes: wrapAttributes,
    indent_inner_html: indentInner,
    preserve_newlines: preserveNewlines,
    max_preserve_newlines: 1,
    indent_scripts: indentScripts,
    end_with_newline: false,
    extra_liners: [],
  })
}

const HTML_SAMPLE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>My   page</title>
  <!-- Styles -->
  <style type="text/css">
    body { margin : 0; font-family : system-ui, sans-serif }
    .note { color : #FF0000 }
  </style>
  <script type="application/ld+json">
    { "@context": "https://schema.org", "@type": "WebSite", "name": "My page" }
  </script>
</head>
<body>
  <header class="top"   id="top">
    <h1>Hello,   <em>world</em> !</h1>
  </header>
  <ul>
    <li><a href="/a">First</a></li>
    <li><a href="/b">Second</a></li>
  </ul>
  <p style="color : red ; margin : 0 auto">Text with <b>bold</b> and <i>italic</i> words.</p>
  <pre>
  keep   this
     exactly
  </pre>
  <form><input type="checkbox" checked="checked" disabled=""> <button type="submit">Send</button></form>
  <script type="text/javascript">
    console.log("scripts are left as they are")
  </script>
</body>
</html>`

const FORMAT_SAMPLE = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>My page</title><style>body{margin:0;font-family:system-ui,sans-serif}</style></head><body><header class="top" id="top"><h1>Hello, <em>world</em>!</h1><nav><ul><li><a href="/">Home</a></li><li><a href="/about">About</a></li></ul></nav></header><main><p>Some <b>bold</b> text.</p><table><tr><th>Name</th><th>Score</th></tr><tr><td>Ada</td><td>98</td></tr></table></main><script>document.querySelector("h1").addEventListener("click",function(){alert("hi")})</script></body></html>'

export const htmlFormatter = {
  input: { label: 'HTML', placeholder: 'Paste HTML here…', sample: FORMAT_SAMPLE, accept: '.html,.htm,.xhtml,.vue,.svelte,.txt,text/html' },
  options: [
    { key: 'indent', label: 'Indent', type: 'select', default: '2', choices: INDENT_CHOICES },
    { key: 'wrap', label: 'Wrap long lines', type: 'select', default: '0', choices: [{ value: '0', label: 'Never' }, { value: '80', label: 'At 80 characters' }, { value: '120', label: 'At 120 characters' }] },
    { key: 'wrapAttributes', label: 'Attributes', type: 'select', default: 'auto', choices: [
      { value: 'auto', label: 'Wrap only when the line is too long' },
      { value: 'force', label: 'One per line when there are several' },
      { value: 'force-expand-multiline', label: 'One per line, closing > on its own line' },
      { value: 'preserve', label: 'Keep as written' },
    ] },
    { key: 'indentScripts', label: 'Inline <script> and <style>', type: 'select', default: 'normal', choices: [{ value: 'normal', label: 'Format and indent' }, { value: 'keep', label: 'Keep their indentation' }, { value: 'separate', label: 'Format without page indentation' }] },
    { key: 'indentInner', label: 'Indent <head> and <body> inside <html>', type: 'toggle', default: false },
    { key: 'preserveNewlines', label: 'Keep blank lines you added', type: 'toggle', default: true },
  ],
  output: { label: 'Formatted HTML', filename: 'formatted.html', type: 'text/html' },
  monospace: true,
  run(input, options) {
    const output = formatHtml(input, options)
    return { output, stats: [{ label: 'Size', value: sizeChange(input, output) }] }
  },
}

// ── Tokenizer ───────────────────────────────────────────────────────────

// Elements whose content is not HTML: it ends only at the matching end tag.
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext'])

/**
 * Splits HTML into tokens: text, comment, doctype, cdata, pi (<?…?>), open
 * ({ name, attrs: [{ name, value (null if none), quote }], selfClosing }), close ({ name })
 * and raw (the content of script, style, textarea…: { parent }).
 */
export function tokenizeHtml(html) {
  const tokens = []
  const n = html.length
  let i = 0
  let text = ''
  const flush = () => { if (text) { tokens.push({ type: 'text', text }); text = '' } }
  while (i < n) {
    if (html[i] !== '<') {
      const next = html.indexOf('<', i)
      text += html.slice(i, next === -1 ? n : next)
      i = next === -1 ? n : next
      continue
    }
    const rest = html.slice(i, i + 10)
    if (rest.startsWith('<!--')) {
      flush()
      const end = html.indexOf('-->', i + 4)
      const stop = end === -1 ? n : end + 3
      tokens.push({ type: 'comment', text: html.slice(i, stop) })
      i = stop
      continue
    }
    if (/^<!\[CDATA\[/.test(rest)) {
      flush()
      const end = html.indexOf(']]>', i)
      const stop = end === -1 ? n : end + 3
      tokens.push({ type: 'cdata', text: html.slice(i, stop) })
      i = stop
      continue
    }
    if (rest.startsWith('<!') || rest.startsWith('<?')) {
      flush()
      const php = rest.startsWith('<?') && html.indexOf('?>', i) !== -1
      const end = php ? html.indexOf('?>', i) + 1 : html.indexOf('>', i)
      const stop = end === -1 ? n : end + 1
      tokens.push({ type: /^<!doctype/i.test(rest) ? 'doctype' : rest.startsWith('<?') ? 'pi' : 'comment', text: html.slice(i, stop) })
      i = stop
      continue
    }
    const close = /^<\/([A-Za-z][^\s/>]*)[^>]*>/.exec(html.slice(i, i + 256))
    if (close) {
      flush()
      tokens.push({ type: 'close', name: close[1], text: close[0] })
      i += close[0].length
      continue
    }
    const open = /^<([A-Za-z][^\s/>]*)/.exec(html.slice(i, i + 256))
    if (!open) { text += '<'; i++; continue }
    flush()
    const start = i
    i += open[0].length
    const attrs = []
    let selfClosing = false
    while (i < n) {
      while (i < n && /[\s/]/.test(html[i])) {
        if (html[i] === '/' && html[i + 1] === '>') { selfClosing = true; break }
        i++
      }
      if (selfClosing) { i += 2; break }
      if (i >= n) break
      if (html[i] === '>') { i++; break }
      const nameMatch = /^[^\s/>][^\s/>=]*/.exec(html.slice(i, i + 256))
      const name = nameMatch[0]
      i += name.length
      let j = i
      while (j < n && /\s/.test(html[j])) j++
      if (html[j] !== '=') { attrs.push({ name, value: null, quote: '' }); continue }
      j++
      while (j < n && /\s/.test(html[j])) j++
      const q = html[j]
      if (q === '"' || q === "'") {
        const end = html.indexOf(q, j + 1)
        const stop = end === -1 ? n : end
        attrs.push({ name, value: html.slice(j + 1, stop), quote: q })
        i = Math.min(n, stop + 1)
      } else {
        const m = /^[^\s>]*/.exec(html.slice(j))
        attrs.push({ name, value: m[0], quote: '' })
        i = j + m[0].length
      }
    }
    const name = open[1]
    tokens.push({ type: 'open', name, attrs, selfClosing, text: html.slice(start, i) })
    const lower = name.toLowerCase()
    if (RAW_TEXT.has(lower) && !selfClosing) {
      const re = new RegExp(`</${lower}(?=[\\s/>])`, 'i')
      const m = re.exec(html.slice(i))
      const end = m ? i + m.index : n
      if (end > i) tokens.push({ type: 'raw', parent: lower, text: html.slice(i, end), attrs })
      i = end
    }
  }
  flush()
  return tokens
}

// ── Minifier ────────────────────────────────────────────────────────────

// Elements around which white space never shows (block-level by default, or not rendered in the flow).
const BLOCK = new Set(('html head body title meta link base address article aside blockquote caption col colgroup dd details dialog div dl dt ' +
  'fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr legend li main menu nav ol optgroup option p ' +
  'section summary table tbody td tfoot th thead tr ul br frameset frame').split(' '))
const BOOLEAN = new Set(('allowfullscreen async autofocus autoplay checked controls default defer disabled formnovalidate hidden inert ismap itemscope ' +
  'loop multiple muted nomodule novalidate open playsinline readonly required reversed selected').split(' '))

const isBoundary = token => !token || token.type === 'doctype' || ((token.type === 'open' || token.type === 'close') && BLOCK.has(token.name.toLowerCase()))
// Not drawn at all: white space between two of these (or one and a block tag) cannot show either.
const INVISIBLE = new Set(['script', 'style', 'template'])
const isQuiet = token => isBoundary(token) || token.type === 'raw' || ((token.type === 'open' || token.type === 'close') && INVISIBLE.has(token.name.toLowerCase()))
const keepComment = text => /^<!--\[if|^<!--<!\[endif|<!\[endif\]-->$/i.test(text)

function minifyAttributes(token, options) {
  const lower = token.name.toLowerCase()
  const out = []
  for (const attr of token.attrs) {
    const name = attr.name.toLowerCase()
    let value = attr.value
    if (options.removeDefaultTypes && name === 'type' && value !== null) {
      if (lower === 'script' && /^\s*(text|application)\/javascript\s*$/i.test(value)) continue
      if ((lower === 'style' || lower === 'link') && /^\s*text\/css\s*$/i.test(value)) continue
    }
    if (options.collapseBooleans && BOOLEAN.has(name) && value !== null && (value === '' || value.toLowerCase() === name)) value = null
    // Values with &…; references are left alone: dropping a ";" could change how they decode.
    if (options.minifyCss && name === 'style' && value && !value.includes('&')) {
      const css = minifyCss(`x{${value}}`)
      if (css.startsWith('x{') && css.endsWith('}')) value = css.slice(2, -1)
    }
    if (value === null) { out.push(attr.name); continue }
    let quote = attr.quote || '"'
    if (!attr.quote && /["'\s=<>`]/.test(value)) quote = '"'
    if (options.removeQuotes && value !== '' && /^[^\s"'=<>`]+$/.test(value) && !value.endsWith('/')) quote = ''
    if (quote === '"' && value.includes('"')) quote = "'"
    out.push(`${attr.name}=${quote}${value}${quote}`)
  }
  return out
}

function minifyRaw(token, options) {
  if (token.parent === 'style' && options.minifyCss) return minifyCss(token.text)
  if (token.parent === 'script') {
    const type = token.attrs.find(a => a.name.toLowerCase() === 'type')?.value || ''
    if (/^application\/(ld\+)?json$/i.test(type.trim())) {
      try { return printJson(parseJson(token.text).tree, { indent: '' }) } catch { return token.text }
    }
  }
  return token.text
}

/**
 * Minifies HTML. options: whitespace ('collapse' | 'conservative' | 'keep'), removeComments,
 * collapseBooleans, removeDefaultTypes, removeQuotes, minifyCss.
 */
export function minifyHtml(html, options = {}) {
  const o = { whitespace: 'collapse', removeComments: true, collapseBooleans: true, removeDefaultTypes: true, removeQuotes: false, minifyCss: true, ...options }
  let tokens = tokenizeHtml(html)
  if (o.removeComments) tokens = tokens.filter(t => t.type !== 'comment' || keepComment(t.text))
  // Removing comments can leave two text tokens side by side.
  const merged = []
  for (const t of tokens) {
    const last = merged[merged.length - 1]
    if (t.type === 'text' && last?.type === 'text') last.text += t.text
    else merged.push(t.type === 'text' ? { ...t } : t)
  }
  const out = []
  let pre = 0
  for (let k = 0; k < merged.length; k++) {
    const t = merged[k]
    switch (t.type) {
      case 'text': {
        if (pre > 0 || o.whitespace === 'keep') { out.push(t.text); break }
        let text = t.text.replace(/[ \t\n\r\f]+/g, ' ')
        const before = merged[k - 1]
        const after = merged[k + 1]
        if (o.whitespace === 'collapse') {
          if (text === ' ' && isQuiet(before) && isQuiet(after)) text = ''
          if (isBoundary(before)) text = text.replace(/^ /, '')
          if (isBoundary(after)) text = text.replace(/ $/, '')
        }
        if (text) out.push(text)
        break
      }
      case 'open': {
        const lower = t.name.toLowerCase()
        if (lower === 'pre' || lower === 'listing') pre++
        const attrs = minifyAttributes(t, o)
        out.push(`<${t.name}${attrs.length ? ` ${attrs.join(' ')}` : ''}${t.selfClosing ? '/>' : '>'}`)
        break
      }
      case 'close': {
        const lower = t.name.toLowerCase()
        if ((lower === 'pre' || lower === 'listing') && pre > 0) pre--
        out.push(`</${t.name}>`)
        break
      }
      case 'raw':
        out.push(minifyRaw(t, o))
        break
      case 'doctype':
        out.push(t.text.replace(/\s+/g, ' ').replace(/\s>$/, '>'))
        break
      default:
        out.push(t.text)
    }
  }
  return out.join('')
}

export const htmlMinifier = {
  input: { label: 'HTML', placeholder: 'Paste HTML to minify…', sample: HTML_SAMPLE, accept: htmlFormatter.input.accept },
  options: [
    { key: 'whitespace', label: 'White space', type: 'select', default: 'collapse', wide: true, help: 'If items styled as inline or inline-block lose their gaps, choose "Collapse to one space".', choices: [
      { value: 'collapse', label: 'Collapse, and remove it next to block tags' },
      { value: 'conservative', label: 'Collapse to one space' },
      { value: 'keep', label: 'Keep as written' },
    ] },
    { key: 'removeComments', label: 'Remove comments (not conditional ones)', type: 'toggle', default: true },
    { key: 'collapseBooleans', label: 'Shorten boolean attributes (checked="checked" → checked)', type: 'toggle', default: true },
    { key: 'removeDefaultTypes', label: 'Remove type="text/javascript" and type="text/css"', type: 'toggle', default: true },
    { key: 'minifyCss', label: 'Minify CSS in <style> and style=""', type: 'toggle', default: true },
    { key: 'removeQuotes', label: 'Remove attribute quotes where allowed', type: 'toggle', default: false },
  ],
  output: { label: 'Minified HTML', filename: 'index.min.html', type: 'text/html' },
  monospace: true,
  run(input, options) {
    const output = minifyHtml(input, options)
    const scripts = tokenizeHtml(input).filter(t => t.type === 'raw' && t.parent === 'script' && t.text.trim() && !/json/i.test(t.attrs.find(a => a.name.toLowerCase() === 'type')?.value || '')).length
    return {
      output,
      stats: [{ label: 'Size', value: sizeChange(input, output) }],
      note: scripts ? `${formatCount(scripts)} inline script${scripts === 1 ? ' was' : 's were'} left as written: JavaScript is not minified here.` : '',
    }
  },
}
