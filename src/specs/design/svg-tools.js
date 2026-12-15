// DOM-free helpers for working with someone else's SVG: parsing it as XML,
// finding its size, and making sure it displays through <img>.
import { XMLParser, XMLValidator } from 'fast-xml-parser'

/** Longest SVG the tools read (characters); bigger files are refused with a message. */
export const MAX_SVG_CHARS = 5_000_000

const PARSE_OPTIONS = {
  ignoreAttributes: false,
  attributeNamePrefix: '',
  preserveOrder: true,
  allowBooleanAttributes: true,
  commentPropName: '#comment',
  cdataPropName: '#cdata',
  processEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
}

/** Byte length of text as UTF-8. */
export const utf8Length = text => new TextEncoder().encode(text).length

/**
 * Parses SVG markup. Returns { root, nodes } where root is
 * { tag, attrs, children } for the <svg> element, or { error } in plain words.
 */
export function parseSvg(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '')
  if (!source.trim()) return { error: 'Paste SVG code or open an .svg file.' }
  if (source.length > MAX_SVG_CHARS) return { error: `This SVG is too large to read here (over ${MAX_SVG_CHARS / 1e6} million characters).` }
  if (!/<svg[\s>/]/i.test(source) && !/<[a-z][\w.-]*:svg[\s>/]/i.test(source)) {
    return { error: 'This does not look like SVG: SVG code starts with <svg …>.' }
  }
  const valid = XMLValidator.validate(source, { allowBooleanAttributes: true })
  if (valid !== true) {
    const { msg, line, col } = valid.err || {}
    return { error: `The SVG is not well-formed XML${line ? ` (line ${line}, column ${col})` : ''}: ${msg || 'it could not be read'}` }
  }
  let nodes
  try {
    nodes = new XMLParser(PARSE_OPTIONS).parse(source)
  } catch (e) {
    return { error: `The SVG could not be read: ${e?.message || e}` }
  }
  const rootNode = nodes.find(n => nodeTag(n) && !nodeTag(n).startsWith('?') && !nodeTag(n).startsWith('#'))
  if (!rootNode) return { error: 'No <svg> element was found.' }
  const root = toElement(rootNode)
  if (root.tag !== 'svg' && !root.tag.endsWith(':svg')) return { error: `The document starts with <${root.tag}>, not <svg>.` }
  return { root, nodes }
}

/** The tag of a parser node ('#text', '#comment', '#cdata', '?xml' or an element name). */
export function nodeTag(node) {
  return Object.keys(node).find(k => k !== ':@')
}

/** A parser node as { tag, attrs, children } (children are parser nodes). */
export function toElement(node) {
  const tag = nodeTag(node)
  return { tag, attrs: node[':@'] || {}, children: Array.isArray(node[tag]) ? node[tag] : [] }
}

const UNIT_PX = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, q: 96 / 101.6 }

/** A CSS length in pixels ("10mm" → 37.8), or null for percentages, font units or nonsense. */
export function lengthToPx(value) {
  if (value === undefined || value === null || value === true) return null
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|pt|pc|mm|cm|in|q)?\s*$/i.exec(String(value))
  if (!m) return null
  const n = Number(m[1]) * UNIT_PX[(m[2] || 'px').toLowerCase()]
  return Number.isFinite(n) && n > 0 ? n : null
}

/** viewBox "minX minY width height" (commas or spaces), or null when invalid. */
export function parseViewBox(text) {
  if (typeof text !== 'string') return null
  const parts = text.trim().split(/[\s,]+/).map(Number)
  if (parts.length !== 4 || parts.some(v => !Number.isFinite(v)) || parts[2] <= 0 || parts[3] <= 0) return null
  return { minX: parts[0], minY: parts[1], width: parts[2], height: parts[3] }
}

/**
 * The size a browser gives the SVG as an image: from width and height, else
 * from the viewBox, else 300 × 150 (the CSS default for replaced elements).
 * source says where it came from.
 */
export function svgSize(attrs = {}) {
  const w = lengthToPx(attrs.width)
  const h = lengthToPx(attrs.height)
  const box = parseViewBox(attrs.viewBox)
  if (w && h) return { width: w, height: h, source: 'width and height' }
  if (box) {
    if (w) return { width: w, height: (w * box.height) / box.width, source: 'width and viewBox' }
    if (h) return { width: (h * box.width) / box.height, height: h, source: 'height and viewBox' }
    return { width: box.width, height: box.height, source: 'viewBox' }
  }
  return { width: w || 300, height: h || 150, source: 'browser default' }
}

/**
 * SVG markup that displays through <img>: the root <svg> tag gets the SVG
 * namespace (and the xlink one when xlink: attributes are used) if missing,
 * because an image without them shows nothing.
 */
export function ensureSvgNamespaces(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '')
  const m = /<svg(?=[\s>/])([^>]*)>/i.exec(source)
  if (!m) return source
  let attrs = m[1]
  const selfClosing = attrs.endsWith('/')
  if (selfClosing) attrs = attrs.slice(0, -1)
  if (!/\sxmlns\s*=/.test(attrs)) attrs += ' xmlns="http://www.w3.org/2000/svg"'
  if (/\bxlink:/.test(source) && !/\sxmlns:xlink\s*=/.test(attrs)) attrs += ' xmlns:xlink="http://www.w3.org/1999/xlink"'
  return source.slice(0, m.index) + `<svg${attrs}${selfClosing ? '/' : ''}>` + source.slice(m.index + m[0].length)
}

/**
 * A copy whose root <svg> has explicit pixel width and height (replacing any
 * existing ones). Some browsers cannot draw an SVG onto a canvas without them.
 */
export function setSvgSize(text, width, height) {
  const source = ensureSvgNamespaces(text)
  const m = /<svg(?=[\s>/])([^>]*)>/i.exec(source)
  if (!m) return source
  let attrs = m[1]
  const selfClosing = attrs.endsWith('/')
  if (selfClosing) attrs = attrs.slice(0, -1)
  attrs = attrs.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
  attrs += ` width="${Math.round(width * 1000) / 1000}" height="${Math.round(height * 1000) / 1000}"`
  return source.slice(0, m.index) + `<svg${attrs}${selfClosing ? '/' : ''}>` + source.slice(m.index + m[0].length)
}

/** Base64 of text as UTF-8 (works in browsers and Node). */
export function base64Utf8(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
