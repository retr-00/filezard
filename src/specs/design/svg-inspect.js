// SVG inspector (TextTool spec, kind "stats"): reads SVG code and reports its
// size, elements, colours, fonts, IDs, embedded or linked images, editor
// leftovers and anything active (scripts, event handlers, javascript: links).
// The SVG is parsed as XML text; nothing in it is displayed or run.
import { formatBytes, formatNumber } from '../util.js'
import { parseColor, toHex } from './color.js'
import { parseSvg, nodeTag, toElement, svgSize, utf8Length } from './svg-tools.js'

const SHAPES = new Set(['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])
const TEXT = new Set(['text', 'tspan', 'textPath'])
const PAINT_PROPS = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color']
const PAINT_KEYWORDS = new Set(['none', 'currentcolor', 'inherit', 'transparent', 'context-fill', 'context-stroke', 'initial', 'unset'])
const EDITOR_PREFIXES = ['inkscape:', 'sodipodi:', 'sketch:', 'serif:', 'i:', 'x:', 'graph:', 'figma:', 'a:', 'adobe:']
const MAX_TREE_LINES = 400

const localName = tag => tag.slice(tag.indexOf(':') + 1)
const hrefOf = attrs => attrs.href ?? attrs['xlink:href']

/** "inkscape data" for inkscape:… names and xmlns:inkscape, or null. */
function editorPrefix(name) {
  const prefix = EDITOR_PREFIXES.find(p => name.startsWith(p) || name === `xmlns:${p.slice(0, -1)}`)
  return prefix ? `${prefix.slice(0, -1)}: data` : null
}

/** "fill: red; stroke: #00f" → [['fill', 'red'], ['stroke', '#00f']]. */
function declarations(style) {
  return String(style).split(';').map(part => {
    const i = part.indexOf(':')
    return i < 0 ? null : [part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim()]
  }).filter(Boolean)
}

/** Most decimal places in the numbers of a string ("M0.125 3" → 3). */
function maxDecimals(text) {
  let most = 0
  for (const m of String(text).matchAll(/\d\.(\d+)/g)) most = Math.max(most, m[1].length)
  return most
}

/**
 * Inspects SVG markup. Returns a report object, or { error } in plain words.
 */
export function inspectSvg(text) {
  const parsed = parseSvg(text)
  if (parsed.error) return { error: parsed.error }
  const { root, nodes } = parsed

  const report = {
    bytes: utf8Length(text),
    size: svgSize(root.attrs),
    root: root.attrs,
    elements: 0,
    byTag: new Map(),
    depth: 0,
    paths: 0,
    pathChars: 0,
    shapes: 0,
    texts: 0,
    colors: new Map(),
    fonts: new Set(),
    ids: new Map(),
    references: new Set(),
    classes: 0,
    styleAttributes: 0,
    styleBlocks: 0,
    scripts: 0,
    handlers: new Set(),
    jsLinks: 0,
    foreignObjects: 0,
    embeddedImages: 0,
    embeddedBytes: 0,
    externalImages: [],
    externalLinks: 0,
    editorData: new Set(),
    comments: 0,
    decimals: 0,
    tree: [],
  }

  const addColor = value => {
    const v = String(value).trim()
    if (!v || PAINT_KEYWORDS.has(v.toLowerCase()) || v.startsWith('url(')) return
    const color = parseColor(v)
    if (!color) return
    const hex = toHex(color)
    report.colors.set(hex, (report.colors.get(hex) || 0) + 1)
  }
  const addReferences = value => {
    for (const m of String(value).matchAll(/url\(\s*['"]?#([^'")\s]+)/g)) report.references.add(m[1])
  }
  const scanCss = css => {
    for (const [prop, value] of declarations(css.replace(/[{}]/g, ';'))) {
      if (PAINT_PROPS.includes(prop)) addColor(value.replace(/!important/i, ''))
      if (prop === 'font-family') value.split(',').forEach(f => report.fonts.add(f.trim().replace(/^['"]|['"]$/g, '')))
    }
    addReferences(css)
  }

  const visit = (list, depth) => {
    for (const node of list) {
      const tag = nodeTag(node)
      if (!tag || tag.startsWith('?')) continue
      if (tag === '#comment') { report.comments++; continue }
      if (tag === '#text' || tag === '#cdata') continue
      const { attrs, children } = toElement(node)
      const name = localName(tag)
      report.elements++
      report.depth = Math.max(report.depth, depth)
      report.byTag.set(name, (report.byTag.get(name) || 0) + 1)
      if (name === 'path') { report.paths++; report.pathChars += String(attrs.d || '').length }
      if (SHAPES.has(name)) report.shapes++
      if (TEXT.has(name)) report.texts++
      if (name === 'script') report.scripts++
      if (name === 'foreignObject') report.foreignObjects++
      if (name === 'metadata') report.editorData.add('<metadata>')
      if (editorPrefix(tag)) report.editorData.add(editorPrefix(tag))
      if (name === 'style') {
        report.styleBlocks++
        const css = children.map(c => (c['#text'] ?? (c['#cdata'] || []).map(t => t['#text']).join(''))).join('')
        scanCss(css)
      }

      for (const [key, raw] of Object.entries(attrs)) {
        const value = raw === true ? '' : String(raw)
        const lower = key.toLowerCase()
        if (/^on[a-z]+$/.test(lower)) report.handlers.add(lower)
        if (editorPrefix(key)) report.editorData.add(editorPrefix(key))
        if (lower === 'data-name') report.editorData.add('data-name (Illustrator)')
        if (PAINT_PROPS.includes(lower)) addColor(value)
        if (lower === 'font-family') value.split(',').forEach(f => report.fonts.add(f.trim().replace(/^['"]|['"]$/g, '')))
        if (lower === 'style') { report.styleAttributes++; scanCss(value) }
        if (lower === 'class') report.classes++
        if (lower === 'id') report.ids.set(value, (report.ids.get(value) || 0) + 1)
        if (['d', 'points', 'transform', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'x2', 'y1', 'y2'].includes(lower)) {
          report.decimals = Math.max(report.decimals, maxDecimals(value))
        }
        addReferences(value)
      }

      const href = hrefOf(attrs)
      if (typeof href === 'string') {
        const link = href.trim()
        if (link.startsWith('#')) report.references.add(link.slice(1))
        else if (/^javascript:/i.test(link)) report.jsLinks++
        else if (name === 'image' || name === 'feImage') {
          if (/^data:/i.test(link)) { report.embeddedImages++; report.embeddedBytes += link.length }
          else report.externalImages.push(link)
        } else if (name === 'use' || name === 'a') {
          if (/^[a-z][a-z0-9+.-]*:/i.test(link)) report.externalLinks++
        }
      }

      if (report.tree.length < MAX_TREE_LINES) {
        const label = [attrs.id ? `#${attrs.id}` : '', attrs.class ? `.${String(attrs.class).trim().split(/\s+/).join('.')}` : ''].join('')
        report.tree.push(`${'  '.repeat(depth)}<${tag}${label ? ` ${label}` : ''}>`)
      }
      visit(children, depth + 1)
    }
  }
  visit(nodes, 0)
  return report
}

/** Gzip size in bytes, or null where the runtime cannot compress. */
export async function gzipSize(text) {
  if (typeof CompressionStream === 'undefined') return null
  try {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
    return (await new Response(stream).arrayBuffer()).byteLength
  } catch {
    return null
  }
}

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="120" height="120" viewBox="0 0 120 120" inkscape:version="1.3">
  <!-- Badge exported from a drawing app -->
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#38bdf8"/>
      <stop offset="1" stop-color="#6366f1"/>
    </linearGradient>
    <clipPath id="unused-clip"><rect width="10" height="10"/></clipPath>
  </defs>
  <circle cx="60" cy="60" r="56.123456" fill="url(#sky)" stroke="#1e293b" stroke-width="4"/>
  <path d="M38.5 64.25l14.75 14.5L83.125 45" fill="none" stroke="white" stroke-width="9" stroke-linecap="round"/>
  <text x="60" y="112" text-anchor="middle" font-family="Georgia, serif" font-size="10" fill="#1e293b">OK</text>
</svg>`

const join = (items, max = 12) => {
  const list = [...items]
  return list.length > max ? `${list.slice(0, max).join(', ')} and ${list.length - max} more` : list.join(', ')
}

export const svgInspector = {
  input: { label: 'SVG code', placeholder: 'Paste SVG code or open an .svg file…', accept: '.svg,image/svg+xml,text/xml,.xml', sample: SAMPLE, rows: 10 },
  output: { label: 'Element tree', rows: 10, filename: 'svg-elements.txt' },
  monospace: true,
  async run(input) {
    const report = inspectSvg(input)
    if (report.error) return { error: report.error }
    const gzip = await gzipSize(input)
    const { width, height, source } = report.size
    const unusedIds = [...report.ids.keys()].filter(id => !report.references.has(id))
    const duplicateIds = [...report.ids].filter(([, count]) => count > 1).map(([id]) => id)
    const tags = [...report.byTag].sort((a, b) => b[1] - a[1]).map(([tag, count]) => `${tag} ${count}`)
    const colors = [...report.colors].sort((a, b) => b[1] - a[1]).map(([hex]) => hex)
    const rows = [
      ['Display size', `${formatNumber(width, 2)} × ${formatNumber(height, 2)} px (from ${source})`],
      ['width / height attributes', `${report.root.width ?? '(none)'} / ${report.root.height ?? '(none)'}`],
      ['viewBox', report.root.viewBox ?? '(none, so the SVG cannot scale cleanly)'],
      ['Elements by type', join(tags, 20)],
      ['Colours', colors.length ? join(colors, 16) : 'None found (black by default, or set by CSS outside the file)'],
      ['Fonts', report.fonts.size ? join(report.fonts) : 'None named'],
      ['IDs', `${formatNumber(report.ids.size)}${unusedIds.length ? `, ${formatNumber(unusedIds.length)} not referenced inside the file (${join(unusedIds, 8)})` : ''}`],
      ['Duplicate IDs', duplicateIds.length ? join(duplicateIds) : 'None'],
      ['Styling', `${report.styleBlocks} <style> block(s), ${report.styleAttributes} style attribute(s), ${report.classes} class attribute(s)`],
      ['Path data', `${formatNumber(report.paths)} path(s), ${formatNumber(report.pathChars)} characters`],
      ['Number precision', report.decimals ? `Up to ${report.decimals} decimal places` : 'Whole numbers'],
      ['Embedded images', report.embeddedImages ? `${report.embeddedImages} (${formatBytes(report.embeddedBytes)} of data URIs)` : 'None'],
      ['Linked images', report.externalImages.length ? join(report.externalImages, 5) : 'None'],
      ['Scripts and event handlers', report.scripts || report.handlers.size || report.jsLinks
        ? `${report.scripts} <script>, ${report.handlers.size ? `handlers: ${join(report.handlers)}` : 'no handlers'}, ${report.jsLinks} javascript: link(s)`
        : 'None'],
      ['HTML inside (foreignObject)', report.foreignObjects ? String(report.foreignObjects) : 'None'],
      ['Editor leftovers', report.editorData.size ? join(report.editorData) : 'None'],
      ['Comments', String(report.comments)],
      ['Namespaces', join(Object.keys(report.root).filter(k => k === 'xmlns' || k.startsWith('xmlns:')))],
    ]

    const notes = []
    if (report.scripts || report.handlers.size || report.jsLinks) notes.push('This SVG contains script code. Filezard does not run it, but a browser would if the file were opened directly or pasted into a web page.')
    if (report.externalImages.length) notes.push('It links to outside images; viewers that load them contact those sites.')
    if (report.editorData.size || report.comments || report.decimals > 3) notes.push('The SVG Optimizer can remove editor data and comments and round long numbers.')

    return {
      stats: [
        { label: 'File size', value: formatBytes(report.bytes) },
        { label: 'Gzipped', value: gzip === null ? '—' : formatBytes(gzip) },
        { label: 'Elements', value: formatNumber(report.elements) },
        { label: 'Paths', value: formatNumber(report.paths) },
        { label: 'Shapes', value: formatNumber(report.shapes) },
        { label: 'Colours', value: formatNumber(report.colors.size) },
        { label: 'Text elements', value: formatNumber(report.texts) },
        { label: 'Deepest nesting', value: formatNumber(report.depth) },
      ],
      table: { columns: ['Property', 'Value'], rows },
      output: report.tree.join('\n') + (report.elements > MAX_TREE_LINES ? `\n… ${formatNumber(report.elements - MAX_TREE_LINES)} more elements` : ''),
      note: notes.join(' ') || undefined,
    }
  },
}
