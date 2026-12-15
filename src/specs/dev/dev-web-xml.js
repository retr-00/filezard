// XML formatter and well-formedness checker.
// fast-xml-parser's XMLValidator checks tags and attributes; our own tokenizer
// then checks what it lets through (a single root element, nothing but comments
// outside it, the XML declaration first, "<" in attribute values, undefined
// entities, characters XML forbids, "--" in comments) and builds the tree the
// formatter prints. Neither checks a DTD or XSD schema: this is well-formedness only.
import { XMLValidator } from 'fast-xml-parser'
import { formatCount } from '../text/spec-utils.js'
import { lineColumn, sizeChange, indentUnit, INDENT_CHOICES } from './dev-web-common.js'

export class XmlError extends Error {
  constructor(message, offset, line, column) {
    super(message)
    this.name = 'XmlError'
    this.offset = offset
    this.line = line
    this.column = column
  }
}

const fail = (message, offset) => { throw new XmlError(message, offset) }

// Deeper documents are refused rather than risking the browser's stack while printing.
export const MAX_XML_DEPTH = 1000

const PREDEFINED = new Set(['amp', 'lt', 'gt', 'quot', 'apos'])
// Characters XML 1.0 does not allow anywhere (besides tab, line feed and carriage return).
const FORBIDDEN_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function validCodePoint(cp) {
  return cp === 0x9 || cp === 0xa || cp === 0xd || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff)
}

/** Checks the & references in a piece of text (offset is where the text starts in the document). */
function checkReferences(text, offset, entities, lenient) {
  for (let at = text.indexOf('&'); at !== -1; at = text.indexOf('&', at + 1)) {
    const m = /^&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z_:][\w.:-]*);/.exec(text.slice(at, at + 64))
    if (!m) fail('A bare "&" must be written as &amp;.', offset + at)
    const ref = m[1]
    if (ref[0] === '#') {
      const cp = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
      if (!validCodePoint(cp)) fail(`&${ref}; refers to a character that XML does not allow.`, offset + at)
    } else if (!PREDEFINED.has(ref) && !entities.has(ref) && !lenient) {
      fail(`The entity &${ref}; is not defined. XML only knows &amp; &lt; &gt; &quot; and &apos; unless the DOCTYPE declares more.`, offset + at)
    }
  }
}

/**
 * Splits XML into tokens: decl, pi, comment, cdata, doctype, open (name, attrs, selfClosing),
 * close (name) and text, each with its start offset. Throws XmlError on constructs it cannot read.
 */
export function tokenizeXml(xml) {
  const tokens = []
  const n = xml.length
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0
  while (i < n) {
    const start = i
    if (xml[i] !== '<') {
      const end = xml.indexOf('<', i)
      i = end === -1 ? n : end
      tokens.push({ type: 'text', text: xml.slice(start, i), start })
      continue
    }
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4)
      if (end === -1) fail('A comment "<!--" is never closed with "-->".', start)
      i = end + 3
      tokens.push({ type: 'comment', text: xml.slice(start, i), start })
      continue
    }
    if (xml.startsWith('<![CDATA[', i)) {
      const end = xml.indexOf(']]>', i + 9)
      if (end === -1) fail('A CDATA section "<![CDATA[" is never closed with "]]>".', start)
      i = end + 3
      tokens.push({ type: 'cdata', text: xml.slice(start, i), start })
      continue
    }
    if (xml.startsWith('<?', i)) {
      const end = xml.indexOf('?>', i + 2)
      if (end === -1) fail('A processing instruction "<?" is never closed with "?>".', start)
      i = end + 2
      const text = xml.slice(start, i)
      tokens.push({ type: /^<\?xml(?=[\s?])/i.test(text) ? 'decl' : 'pi', text, start })
      continue
    }
    if (/^<!DOCTYPE/i.test(xml.slice(i, i + 9))) {
      let depth = 0
      let quote = ''
      i += 9
      for (; i < n; i++) {
        const c = xml[i]
        if (quote) { if (c === quote) quote = ''; continue }
        if (xml.startsWith('<!--', i)) {
          const end = xml.indexOf('-->', i + 4)
          if (end === -1) fail('A comment inside the DOCTYPE is never closed.', i)
          i = end + 2
          continue
        }
        if (c === '"' || c === "'") quote = c
        else if (c === '[') depth++
        else if (c === ']') depth--
        else if (c === '>' && depth <= 0) break
      }
      if (i >= n) fail('The <!DOCTYPE …> declaration is never closed.', start)
      i++
      tokens.push({ type: 'doctype', text: xml.slice(start, i), start })
      continue
    }
    if (xml.startsWith('</', i)) {
      const m = /^<\/([^\s>]+)\s*>/.exec(xml.slice(i, i + 512))
      if (!m) fail('An end tag "</…>" is not closed properly.', start)
      i += m[0].length
      tokens.push({ type: 'close', name: m[1], text: m[0], start })
      continue
    }
    const nameMatch = /^<([^\s/>!?]+)/.exec(xml.slice(i, i + 512))
    if (!nameMatch) fail('"<" must start a tag; write a literal "<" as &lt;.', start)
    i += nameMatch[0].length
    const attrs = []
    let selfClosing = false
    for (;;) {
      while (i < n && /\s/.test(xml[i])) i++
      if (i >= n) fail(`The tag <${nameMatch[1]}> is never closed with ">".`, start)
      if (xml.startsWith('/>', i)) { selfClosing = true; i += 2; break }
      if (xml[i] === '>') { i++; break }
      const attrStart = i
      const an = /^[^\s=/>]+/.exec(xml.slice(i, i + 256))
      if (!an) fail(`Unexpected "${xml[i]}" in the tag <${nameMatch[1]}>.`, i)
      i += an[0].length
      while (i < n && /\s/.test(xml[i])) i++
      if (xml[i] !== '=') fail(`The attribute "${an[0]}" has no value. In XML every attribute needs one, like ${an[0]}="…".`, attrStart)
      i++
      while (i < n && /\s/.test(xml[i])) i++
      const quote = xml[i]
      if (quote !== '"' && quote !== "'") fail(`The value of "${an[0]}" must be in quotes.`, i)
      const end = xml.indexOf(quote, i + 1)
      if (end === -1) fail(`The value of "${an[0]}" is never closed with ${quote}.`, i)
      attrs.push({ name: an[0], value: xml.slice(i + 1, end), quote, start: attrStart, valueStart: i + 1 })
      i = end + 1
      if (i < n && !/[\s/>]/.test(xml[i])) fail(`Attributes must be separated by a space (after ${an[0]}=${quote}…${quote}).`, i)
    }
    tokens.push({ type: 'open', name: nameMatch[1], attrs, selfClosing, text: xml.slice(start, i), start })
  }
  return tokens
}

function declaredEntities(doctype) {
  const names = new Set()
  for (const m of doctype.matchAll(/<!ENTITY\s+(?!%)([^\s]+)/g)) names.add(m[1])
  return names
}

/**
 * Builds a tree from tokens and checks well-formedness beyond what XMLValidator does.
 * Returns { prolog: Node[], root, epilog: Node[], stats, warnings }.
 * Node: { type: 'element', name, attrs, selfClosing, children } | { type, text } for the rest.
 */
export function buildXmlTree(xml) {
  const tokens = tokenizeXml(xml)
  const bad = FORBIDDEN_CHAR.exec(xml)
  if (bad) fail(`XML does not allow the character U+${bad[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')} here.`, bad.index)
  const warnings = []
  const stats = { elements: 0, attributes: 0, depth: 0, comments: 0, cdata: 0, pis: 0, namespaces: [] }
  const prolog = []
  const epilog = []
  let root = null
  let entities = new Set()
  let lenientEntities = false
  const stack = []
  const firstAt = xml.charCodeAt(0) === 0xfeff ? 1 : 0

  for (const token of tokens) {
    const parent = stack[stack.length - 1]
    const target = parent ? parent.children : root ? epilog : prolog
    switch (token.type) {
      case 'decl':
        if (token.start !== firstAt) fail('The XML declaration <?xml …?> must be the very first thing in the document, with nothing before it.', token.start)
        prolog.push({ type: 'decl', text: token.text })
        break
      case 'pi':
        stats.pis++
        target.push({ type: 'pi', text: token.text })
        break
      case 'comment':
        if (token.text.slice(4, -3).includes('--') || token.text.endsWith('--->')) fail('Comments cannot contain "--".', token.start)
        stats.comments++
        target.push({ type: 'comment', text: token.text })
        break
      case 'doctype':
        if (root || stack.length) fail('<!DOCTYPE …> must come before the root element.', token.start)
        entities = declaredEntities(token.text)
        if (/\b(SYSTEM|PUBLIC)\b/.test(token.text.split('[')[0])) {
          lenientEntities = true
          warnings.push('The DOCTYPE points to an external DTD: entities defined there were not checked.')
        }
        prolog.push({ type: 'doctype', text: token.text })
        break
      case 'cdata':
        if (!parent) fail('A CDATA section must be inside the root element.', token.start)
        stats.cdata++
        target.push({ type: 'cdata', text: token.text })
        break
      case 'text':
        if (!parent) {
          if (token.text.trim()) fail(root ? 'Text is not allowed after the root element ends.' : 'Text is not allowed before the root element.', token.start + token.text.search(/\S/))
          break
        }
        if (token.text.includes(']]>')) fail('"]]>" is not allowed in text; write "]]&gt;".', token.start + token.text.indexOf(']]>'))
        checkReferences(token.text, token.start, entities, lenientEntities)
        target.push({ type: 'text', text: token.text })
        break
      case 'open': {
        if (!parent && root) fail(`Only one root element is allowed, but <${token.name}> starts a second one after </${root.name}>.`, token.start)
        const seen = new Set()
        for (const attr of token.attrs) {
          if (seen.has(attr.name)) fail(`The attribute "${attr.name}" appears twice in <${token.name}>.`, attr.start)
          seen.add(attr.name)
          if (attr.value.includes('<')) fail(`The value of "${attr.name}" contains "<", which must be written as &lt;.`, attr.valueStart + attr.value.indexOf('<'))
          checkReferences(attr.value, attr.valueStart, entities, lenientEntities)
          if (attr.name === 'xmlns' || attr.name.startsWith('xmlns:')) stats.namespaces.push(`${attr.name}="${attr.value}"`)
        }
        const element = { type: 'element', name: token.name, attrs: token.attrs, selfClosing: token.selfClosing, children: [] }
        stats.elements++
        stats.attributes += token.attrs.length
        if (!parent) root = element
        else target.push(element)
        if (stack.length + 1 > MAX_XML_DEPTH) fail(`Elements are nested more than ${MAX_XML_DEPTH.toLocaleString('en-US')} levels deep, which is more than this tool handles.`, token.start)
        if (stack.length + 1 > stats.depth) stats.depth = stack.length + 1
        if (!token.selfClosing) stack.push(element)
        break
      }
      case 'close': {
        if (!parent) fail(`The end tag </${token.name}> has no matching start tag.`, token.start)
        if (parent.name !== token.name) fail(`Expected </${parent.name}> but found </${token.name}>.`, token.start)
        stack.pop()
        break
      }
      default:
    }
  }
  if (stack.length) fail(`The element <${stack[stack.length - 1].name}> is never closed.`, xml.length)
  if (!root) fail('There is no root element.', 0)
  warnings.push(...namespaceWarnings(root))
  return { prolog, root, epilog, stats, warnings }
}

function namespaceWarnings(root) {
  const missing = new Set()
  const walk = (node, scope) => {
    const local = new Set(scope)
    for (const a of node.attrs) if (a.name.startsWith('xmlns:')) local.add(a.name.slice(6))
    const prefixOf = name => (name.includes(':') ? name.split(':')[0] : null)
    for (const name of [node.name, ...node.attrs.map(a => a.name)]) {
      const p = prefixOf(name)
      if (p && p !== 'xml' && p !== 'xmlns' && !local.has(p)) missing.add(p)
    }
    for (const child of node.children) if (child.type === 'element') walk(child, local)
  }
  walk(root, new Set())
  return [...missing].map(p => `The namespace prefix "${p}:" is used without an xmlns:${p}="…" declaration.`)
}

/**
 * Full check: XMLValidator first (it reports tag and attribute errors with a line and column),
 * then our own checks and tree. Throws XmlError with line and column set.
 */
export function parseXml(xml) {
  if (!xml.trim()) throw new XmlError('There is no XML here.', 0, 1, 1)
  // A declaration after leading spaces is a common paste mistake: point at it exactly.
  const declAt = xml.search(/<\?xml[\s?]/i)
  if (declAt > (xml.charCodeAt(0) === 0xfeff ? 1 : 0) && !xml.slice(0, declAt).includes('<')) {
    const { line, column } = lineColumn(xml, declAt)
    throw new XmlError('The XML declaration <?xml …?> must be the very first thing in the document, with nothing before it (not even spaces or blank lines).', declAt, line, column)
  }
  const result = XMLValidator.validate(xml, { allowBooleanAttributes: false })
  if (result !== true) {
    const { msg, line, col } = result.err
    throw new XmlError(plainValidatorMessage(msg), null, line || 1, col || 1)
  }
  try {
    return buildXmlTree(xml)
  } catch (e) {
    if (e instanceof XmlError && e.offset !== null && e.offset !== undefined) {
      const { line, column } = lineColumn(xml, e.offset)
      e.line = line
      e.column = column
    }
    throw e
  }
}

// XMLValidator's messages, reworded where they are cryptic.
function plainValidatorMessage(msg) {
  return msg
    .replace(/^char '&' is not expected\.$/, 'A bare "&" must be written as &amp;.')
    .replace(/^char '(.)' is not expected\.$/, 'Unexpected "$1": text must be inside an element, and XML must start with a tag such as <root>.')
    .replace(/^Start tag expected\.$/, 'A start tag such as <root> was expected.')
    .replace(/^boolean attribute '(.+)' is not allowed\.$/, 'The attribute "$1" has no value. In XML every attribute needs one, like $1="…".')
    .replace(/^Attribute '(.+)' is without value\.$/, 'The attribute "$1" has no value in quotes. Write $1="…".')
    .replace(/^Attribute '(.+)' has no space in starting\.$/, 'Attributes must be separated by a space (before "$1").')
    .replace(/^Attribute '(.+)' is repeated\.$/, 'The attribute "$1" appears twice in the same tag.')
    .replace(/^Attribute '(.+)' is an invalid name\.$/, '"$1" is not a valid attribute name.')
    .replace(/^Attributes for '(.+)' have open quote\.$/, 'An attribute value in <$1> is missing its closing quote.')
    .replace(/^Closing tag '(.+)' has not been opened\.$/, 'The end tag </$1> has no matching start tag.')
    .replace(/^Closing tag '(.+)' doesn't have proper closing\.$/, 'The end tag </$1> is not closed with ">".')
    .replace(/^Closing tag '(.+)' can't have attributes or invalid starting\.$/, 'The end tag </$1> cannot have attributes.')
    .replace(/^Unclosed tag '(.+)'\.$/, 'The element <$1> is never closed.')
    .replace(/^Multiple possible root nodes found\.$/, 'Only one root element is allowed.')
    .replace(/^Extra text at the end$/, 'There is extra text after the root element.')
    .replace(/^XML declaration allowed only at the start of the document\.$/, 'The XML declaration <?xml …?> must be the very first thing in the document, with nothing before it.')
}

// ── Printing ────────────────────────────────────────────────────────────

const attrText = attrs => attrs.map(a => ` ${a.name}=${a.quote}${a.value}${a.quote}`).join('')

function serializeInline(node) {
  if (node.type !== 'element') return node.text
  const open = `<${node.name}${attrText(node.attrs)}`
  if (node.selfClosing) return `${open}/>`
  return `${open}>${node.children.map(serializeInline).join('')}</${node.name}>`
}

/**
 * Prints the tree. indent '' minifies. Elements whose content includes text keep it exactly
 * (mixed content); xml:space="preserve" keeps an element as written; whitespace-only text
 * between elements is treated as formatting. comments: false removes comments.
 */
export function printXml(tree, { indent = '  ', comments = true, collapseEmpty = false } = {}) {
  const lines = []
  const nl = indent ? '\n' : ''
  const pad = level => indent.repeat(level)
  const keep = node => comments || node.type !== 'comment'

  function element(node, level, preserve) {
    const open = `<${node.name}${attrText(node.attrs)}`
    const space = node.attrs.find(a => a.name === 'xml:space')?.value
    const keepSpace = space === 'preserve' ? true : space === 'default' ? false : preserve
    if (node.selfClosing || (collapseEmpty && node.children.length === 0)) return `${pad(level)}${open}/>`
    if (!node.children.length) return `${pad(level)}${open}></${node.name}>`
    const kids = node.children.filter(keep)
    // Text (including CDATA) is content: an element that has any keeps its children exactly.
    const mixed = kids.some(c => (c.type === 'text' && c.text.trim()) || c.type === 'cdata')
    if (keepSpace || mixed) return `${pad(level)}${open}>${kids.map(serializeInline).join('')}</${node.name}>`
    const parts = kids.filter(c => c.type !== 'text').map(c => (c.type === 'element' ? element(c, level + 1, keepSpace) : `${pad(level + 1)}${c.text}`))
    if (!parts.length) return collapseEmpty ? `${pad(level)}${open}/>` : `${pad(level)}${open}></${node.name}>`
    return `${pad(level)}${open}>${nl}${parts.join(nl)}${nl}${pad(level)}</${node.name}>`
  }

  for (const node of tree.prolog.filter(keep)) lines.push(node.text)
  lines.push(element(tree.root, 0, false))
  for (const node of tree.epilog.filter(keep)) lines.push(node.text)
  return lines.join(nl) + (indent ? '\n' : '')
}

/** A short outline of the element structure; siblings with the same name are shown once with a count. */
export function xmlOutline(root, { maxLines = 200 } = {}) {
  const lines = []
  const walk = (node, level) => {
    if (lines.length >= maxLines) return
    const groups = new Map()
    for (const child of node.children) {
      if (child.type !== 'element') continue
      if (!groups.has(child.name)) groups.set(child.name, [])
      groups.get(child.name).push(child)
    }
    for (const [name, list] of groups) {
      if (lines.length >= maxLines) { lines.push(`${'  '.repeat(level)}…`); return }
      lines.push(`${'  '.repeat(level)}${name}${list.length > 1 ? ` ×${list.length}` : ''}`)
      walk(list[0], level + 1)
    }
  }
  lines.push(root.name)
  walk(root, 1)
  return lines.join('\n')
}

/** The lines around an error with a caret under the column. */
export function errorContext(text, line, column) {
  const all = text.split(/\r\n|\r|\n/)
  const target = all[line - 1]
  if (target === undefined) return ''
  const width = String(line).length
  const from = Math.max(0, column - 61)
  const shown = (from ? '…' : '') + target.slice(from, from + 120) + (target.length > from + 120 ? '…' : '')
  const caret = ' '.repeat(column - 1 - from + (from ? 1 : 0)) + '^'
  const out = []
  if (line > 1 && all[line - 2] !== undefined) out.push(`${String(line - 1).padStart(width)} | ${all[line - 2].slice(0, 120)}`)
  out.push(`${String(line).padStart(width)} | ${shown}`)
  out.push(`${' '.repeat(width)} | ${caret}`)
  return out.join('\n')
}

const where = e => (e.line ? `Line ${e.line}, column ${e.column}: ` : '')

const XML_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Book list -->
<catalog xmlns:dc="http://purl.org/dc/elements/1.1/"><book id="bk101" lang="en"><dc:title>XML Basics</dc:title><author>Ada Smith</author><price currency="EUR">29.90</price><summary>A <em>short</em> guide to tags &amp; attributes.</summary></book><book id="bk102"><dc:title>Data &lt;Formats&gt;</dc:title><author>Lin Wu</author><price currency="EUR">35.00</price><tags/><code xml:space="preserve">  keep   this  </code><notes><![CDATA[Use <b> for bold]]></notes></book></catalog>`

export const xmlFormatter = {
  input: { label: 'XML', placeholder: 'Paste XML here…', sample: XML_SAMPLE, accept: '.xml,.svg,.xsd,.xsl,.xslt,.rss,.atom,.plist,.config,.csproj,.txt,application/xml,text/xml' },
  options: [
    { key: 'mode', label: 'Output', type: 'select', default: 'pretty', choices: [{ value: 'pretty', label: 'Beautify (indented)' }, { value: 'minify', label: 'Minify' }] },
    { key: 'indent', label: 'Indent', type: 'select', default: '2', choices: INDENT_CHOICES, show: v => v.mode === 'pretty' },
    { key: 'comments', label: 'Keep comments', type: 'toggle', default: true },
    { key: 'collapseEmpty', label: 'Write empty elements as <tag/>', type: 'toggle', default: false },
  ],
  output: { label: 'Formatted XML', filename: 'formatted.xml', type: 'application/xml' },
  monospace: true,
  run(input, options) {
    let tree
    try {
      tree = parseXml(input)
    } catch (e) {
      // The output then shows where the problem is; that report is text, not XML.
      if (e instanceof XmlError) return { error: `${where(e)}${e.message}`, output: e.line ? errorContext(input, e.line, e.column) : '', filename: 'xml-error.txt', type: 'text/plain' }
      return { error: `This XML could not be read: ${e?.message || e}` }
    }
    const output = printXml(tree, { indent: options.mode === 'minify' ? '' : indentUnit(options.indent), comments: options.comments, collapseEmpty: options.collapseEmpty })
    return {
      output,
      stats: [
        { label: 'Elements', value: formatCount(tree.stats.elements) },
        { label: 'Attributes', value: formatCount(tree.stats.attributes) },
        { label: 'Depth', value: formatCount(tree.stats.depth) },
        { label: 'Size', value: sizeChange(input, output) },
      ],
      note: [...tree.warnings, 'Text inside elements is kept exactly; spaces between elements are treated as layout.'].join(' '),
    }
  },
}

export const xmlValidator = {
  input: { label: 'XML', placeholder: 'Paste XML to check…', sample: XML_SAMPLE.replace('<author>Lin Wu</author>', '<author>Lin Wu</autor>'), accept: xmlFormatter.input.accept },
  output: { label: 'Details', filename: 'xml-check.txt', rows: 10 },
  monospace: true,
  run(input) {
    let tree
    try {
      tree = parseXml(input)
    } catch (e) {
      if (e instanceof XmlError) {
        return {
          error: `Not well-formed. ${where(e)}${e.message}`,
          output: e.line ? errorContext(input, e.line, e.column) : '',
        }
      }
      return { error: `This XML could not be read: ${e?.message || e}` }
    }
    const { stats } = tree
    return {
      output: `Element structure:\n${xmlOutline(tree.root)}`,
      stats: [
        { label: 'Well-formed', value: 'Yes' },
        { label: 'Root element', value: `<${tree.root.name}>` },
        { label: 'Elements', value: formatCount(stats.elements) },
        { label: 'Attributes', value: formatCount(stats.attributes) },
        { label: 'Depth', value: formatCount(stats.depth) },
        { label: 'Namespaces', value: formatCount(stats.namespaces.length) },
        { label: 'Comments', value: formatCount(stats.comments) },
        { label: 'CDATA sections', value: formatCount(stats.cdata) },
      ],
      note: [...tree.warnings, 'This checks that the XML is well-formed. It does not validate it against a DTD or XSD schema.'].join(' '),
    }
  },
}
