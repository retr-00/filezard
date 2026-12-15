// Code to image (VisualTool canvas spec). highlight.js colours the code (the
// core plus only the languages offered here), then the code is drawn on a
// canvas as a window with a title bar, optional line numbers and a background,
// and saved as PNG by the shell.
//
// Text sits on a character grid: every character takes one cell and wide ones
// (CJK, emoji) take two. size() measures one cell (OffscreenCanvas in the
// browser), works out the whole layout and returns it on the size object, and
// paint() draws exactly that layout, so the canvas always fits the text.
// highlight.js returns HTML; htmlToTokens() reads it back into plain tokens
// (it only ever contains <span class="…">, </span> and escaped text), so no
// HTML is ever put into the page.
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import plaintext from 'highlight.js/lib/languages/plaintext'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import { graphemes } from '../text/spec-utils.js'

export const LANGUAGES = [
  { value: 'bash', label: 'Bash / shell', grammar: bash },
  { value: 'c', label: 'C', grammar: c },
  { value: 'cpp', label: 'C++', grammar: cpp },
  { value: 'csharp', label: 'C#', grammar: csharp },
  { value: 'css', label: 'CSS', grammar: css },
  { value: 'go', label: 'Go', grammar: go },
  { value: 'xml', label: 'HTML / XML', grammar: xml },
  { value: 'java', label: 'Java', grammar: java },
  { value: 'javascript', label: 'JavaScript', grammar: javascript },
  { value: 'json', label: 'JSON', grammar: json },
  { value: 'kotlin', label: 'Kotlin', grammar: kotlin },
  { value: 'markdown', label: 'Markdown', grammar: markdown },
  { value: 'php', label: 'PHP', grammar: php },
  { value: 'plaintext', label: 'Plain text', grammar: plaintext },
  { value: 'python', label: 'Python', grammar: python },
  { value: 'ruby', label: 'Ruby', grammar: ruby },
  { value: 'rust', label: 'Rust', grammar: rust },
  { value: 'scss', label: 'SCSS', grammar: scss },
  { value: 'sql', label: 'SQL', grammar: sql },
  { value: 'swift', label: 'Swift', grammar: swift },
  { value: 'typescript', label: 'TypeScript', grammar: typescript },
  { value: 'yaml', label: 'YAML', grammar: yaml },
]
for (const lang of LANGUAGES) if (!hljs.getLanguage(lang.value)) hljs.registerLanguage(lang.value, lang.grammar)
const DETECTABLE = LANGUAGES.map(l => l.value).filter(v => v !== 'plaintext')

// Colour roles used by the themes.
const ROLE_OF = {
  keyword: 'keyword', 'built_in': 'builtin', type: 'type', literal: 'literal', number: 'number', string: 'string', regexp: 'string',
  char: 'string', symbol: 'literal', comment: 'comment', quote: 'comment', doctag: 'keyword', meta: 'meta', title: 'function',
  section: 'function', attr: 'attribute', attribute: 'attribute', variable: 'variable', 'template-variable': 'variable', 'template-tag': 'keyword',
  tag: 'punctuation', name: 'tag', 'selector-tag': 'tag', 'selector-class': 'attribute', 'selector-id': 'attribute', 'selector-attr': 'attribute',
  'selector-pseudo': 'keyword', property: 'property', punctuation: 'punctuation', operator: 'operator', bullet: 'literal', link: 'string',
  code: 'string', addition: 'addition', deletion: 'deletion', params: 'default', subst: 'default', emphasis: 'default', strong: 'default',
}

/** Colour role for one class attribute: "hljs-title function_" → function, "hljs-title class_" → type. */
export function roleOf(className) {
  const [main, ...modifiers] = className.split(/\s+/)
  const scope = main.replace(/^hljs-/, '')
  if (scope === 'title' && modifiers.includes('class_')) return 'type'
  if (scope === 'variable' && modifiers.includes('language_')) return 'keyword'
  if (scope === 'variable' && modifiers.includes('constant_')) return 'literal'
  return ROLE_OF[scope] || null
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" }

/**
 * Reads highlight.js HTML back into tokens: [{ text, role }]. The role is the
 * innermost scope that has a colour ('default' when none does).
 */
export function htmlToTokens(html) {
  const tokens = []
  const stack = []
  const pattern = /<span class="([^"]*)">|<\/span>|([^<]+)/g
  let m
  while ((m = pattern.exec(html))) {
    if (m[1] !== undefined) stack.push(roleOf(m[1]))
    else if (m[2] === undefined) stack.pop()
    else {
      const role = [...stack].reverse().find(r => r) || 'default'
      tokens.push({ text: m[2].replace(/&(?:amp|lt|gt|quot|#x27|#39);/g, e => ENTITIES[e]), role })
    }
  }
  return tokens
}

// Detection runs every grammar, so it only looks at the start of long code.
export const DETECT_SAMPLE = 4000

/** Colours code: { tokens, language } (language is the detected one for 'auto'). */
export function highlightCode(code, language = 'auto') {
  if (!code) return { tokens: [], language: language === 'auto' ? 'plaintext' : language }
  let lang = language
  if (language === 'auto') {
    if (code.length <= DETECT_SAMPLE) {
      const result = hljs.highlightAuto(code, DETECTABLE)
      return { tokens: htmlToTokens(result.value), language: result.language || 'plaintext' }
    }
    lang = hljs.highlightAuto(code.slice(0, DETECT_SAMPLE), DETECTABLE).language || 'plaintext'
  }
  if (!hljs.getLanguage(lang)) lang = 'plaintext'
  return { tokens: htmlToTokens(hljs.highlight(code, { language: lang, ignoreIllegals: true }).value), language: lang }
}

let lastHighlight = null

/** highlightCode with a one-entry cache, so changing the theme or padding does not colour the code again. */
function highlightCached(code, language) {
  if (lastHighlight && lastHighlight.code === code && lastHighlight.language === language) return lastHighlight.result
  const result = highlightCode(code, language)
  lastHighlight = { code, language, result }
  return result
}

/**
 * Trims code to what can be drawn before it is coloured: the first MAX_LINES
 * lines, each cut well past MAX_COLUMNS. Returns { text, hiddenLines }.
 */
export function limitCode(code) {
  const body = code.endsWith('\n') ? code.slice(0, -1) : code
  const lines = body.split('\n')
  const cap = MAX_COLUMNS * 4
  return {
    text: lines.slice(0, MAX_LINES).map(line => (line.length > cap ? line.slice(0, cap) : line)).join('\n'),
    hiddenLines: Math.max(0, lines.length - MAX_LINES),
  }
}

// ── Grid layout ─────────────────────────────────────────────────────────────

const WIDE = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f300, 0x1faff], [0x20000, 0x3fffd],
]
// Emoji shown as pictures: those that default to emoji style, or ask for it with VS16 (U+FE0F).
// (© and ™ are pictographic too but are drawn as narrow text.)
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u
const INVISIBLE = /^[\p{Cf}\p{Cc}]+$/u

/** Grid cells a character takes: 2 for wide characters and emoji, 0 for invisible ones, else 1. */
export function cellWidth(grapheme) {
  if (INVISIBLE.test(grapheme)) return 0
  const cp = grapheme.codePointAt(0)
  if (EMOJI.test(grapheme) || WIDE.some(([a, b]) => cp >= a && cp <= b)) return 2
  return 1
}

export const MAX_LINES = 400
export const MAX_COLUMNS = 300

// Only printable ASCII is joined into runs. Other characters may come from a
// fallback font whose advance is not one cell (✓ is about 1.4 cells in Consolas),
// and inside a run that error added up until text ran out of the window.
const RUN_CHAR = /^[\x20-\x7e]$/

/**
 * Splits tokens into lines of runs on the grid: [{ cols, runs: [{ text, col, role }] }].
 * Tabs move to the next tab stop; wide and non-ASCII characters get their own
 * run so each one is placed on its cell; lines and columns are capped.
 */
export function gridLines(tokens, { tabSize = 4, maxLines = MAX_LINES, maxColumns = MAX_COLUMNS, hiddenLines = 0 } = {}) {
  const lines = [{ cols: 0, runs: [] }]
  let truncatedLines = 0
  const push = (line, text, col, role) => {
    const last = line.runs[line.runs.length - 1]
    if (last && last.role === role && last.col + last.cells === col && last.joinable && RUN_CHAR.test(text)) {
      last.text += text
      last.cells += 1
    } else line.runs.push({ text, col, role, cells: cellWidth(text), joinable: RUN_CHAR.test(text) })
  }
  for (const token of tokens) {
    const pieces = token.text.split('\n')
    pieces.forEach((piece, index) => {
      if (index > 0) lines.push({ cols: 0, runs: [] })
      const line = lines[lines.length - 1]
      if (line.cut) return
      for (const g of graphemes(piece)) {
        if (g === '\r') continue
        if (g === '\t') {
          const next = (Math.floor(line.cols / tabSize) + 1) * tabSize
          line.cols = next
          continue
        }
        const width = cellWidth(g)
        if (width === 0) continue
        if (line.cols + width > maxColumns) {
          push(line, '…', line.cols, 'comment')
          line.cols += 1
          line.cut = true
          break
        }
        push(line, g, line.cols, token.role)
        line.cols += width
      }
    })
  }
  // A final newline does not make an extra empty line.
  if (lines.length > 1 && lines[lines.length - 1].runs.length === 0 && lines[lines.length - 1].cols === 0) lines.pop()
  if (lines.length > maxLines || hiddenLines > 0) {
    truncatedLines = Math.max(0, lines.length - maxLines) + hiddenLines
    lines.length = Math.min(lines.length, maxLines)
    lines.push({ cols: 0, runs: [{ text: `… ${truncatedLines} more line${truncatedLines === 1 ? '' : 's'}`, col: 0, role: 'comment', cells: 0, narrow: true }] })
    lines[lines.length - 1].cols = lines[lines.length - 1].runs[0].text.length
  }
  return { lines: lines.map(l => ({ cols: l.cols, runs: l.runs.map(({ text, col, role }) => ({ text, col, role })) })), truncatedLines }
}

// ── Themes and backgrounds ──────────────────────────────────────────────────

// Our own palettes. Every theme defines every role.
export const THEMES = {
  midnight: {
    label: 'Midnight (dark blue)', window: '#0f172a', border: 'rgba(255,255,255,0.08)', default: '#e2e8f0', chrome: '#94a3b8', lineNumber: '#475569',
    keyword: '#c4b5fd', builtin: '#f9a8d4', type: '#fcd34d', literal: '#fdba74', number: '#fdba74', string: '#86efac', comment: '#64748b',
    meta: '#94a3b8', function: '#7dd3fc', attribute: '#a5b4fc', variable: '#fca5a5', tag: '#7dd3fc', property: '#a5f3fc', punctuation: '#cbd5e1',
    operator: '#e2e8f0', addition: '#86efac', deletion: '#fca5a5',
  },
  ember: {
    label: 'Ember (dark warm)', window: '#1c1917', border: 'rgba(255,255,255,0.08)', default: '#e7e5e4', chrome: '#a8a29e', lineNumber: '#57534e',
    keyword: '#fb923c', builtin: '#f472b6', type: '#fde047', literal: '#facc15', number: '#facc15', string: '#bef264', comment: '#78716c',
    meta: '#a8a29e', function: '#fcd34d', attribute: '#fdba74', variable: '#fda4af', tag: '#fb923c', property: '#fed7aa', punctuation: '#d6d3d1',
    operator: '#e7e5e4', addition: '#bef264', deletion: '#fda4af',
  },
  forest: {
    label: 'Forest (dark green)', window: '#0c1f17', border: 'rgba(255,255,255,0.08)', default: '#d1fae5', chrome: '#86a898', lineNumber: '#3f5f50',
    keyword: '#5eead4', builtin: '#f0abfc', type: '#fde68a', literal: '#fda4af', number: '#fda4af', string: '#bbf7d0', comment: '#5f8574',
    meta: '#86a898', function: '#a5f3fc', attribute: '#99f6e4', variable: '#fecaca', tag: '#5eead4', property: '#ccfbf1', punctuation: '#a7c4b5',
    operator: '#d1fae5', addition: '#bbf7d0', deletion: '#fecaca',
  },
  paper: {
    label: 'Paper (light)', window: '#ffffff', border: 'rgba(15,23,42,0.12)', default: '#1f2937', chrome: '#6b7280', lineNumber: '#9ca3af',
    keyword: '#7c3aed', builtin: '#be185d', type: '#b45309', literal: '#c2410c', number: '#c2410c', string: '#15803d', comment: '#6b7280',
    meta: '#475569', function: '#1d4ed8', attribute: '#4338ca', variable: '#b91c1c', tag: '#1d4ed8', property: '#0e7490', punctuation: '#374151',
    operator: '#374151', addition: '#15803d', deletion: '#b91c1c',
  },
  sand: {
    label: 'Sand (light warm)', window: '#fbf7ef', border: 'rgba(63,58,51,0.14)', default: '#3f3a33', chrome: '#8a7f70', lineNumber: '#b3a894',
    keyword: '#9a3412', builtin: '#86198f', type: '#a16207', literal: '#b45309', number: '#b45309', string: '#4d7c0f', comment: '#8a7f70',
    meta: '#6b6358', function: '#1e40af', attribute: '#7c2d12', variable: '#9f1239', tag: '#9a3412', property: '#155e75', punctuation: '#57534e',
    operator: '#57534e', addition: '#4d7c0f', deletion: '#9f1239',
  },
  contrast: {
    label: 'High contrast', window: '#000000', border: 'rgba(255,255,255,0.35)', default: '#ffffff', chrome: '#d4d4d4', lineNumber: '#a3a3a3',
    keyword: '#ffd75f', builtin: '#ff87ff', type: '#87ffff', literal: '#ffaf5f', number: '#ffaf5f', string: '#87ff87', comment: '#bcbcbc',
    meta: '#d4d4d4', function: '#87d7ff', attribute: '#d7afff', variable: '#ff8787', tag: '#87d7ff', property: '#afffff', punctuation: '#ffffff',
    operator: '#ffffff', addition: '#87ff87', deletion: '#ff8787',
  },
}

export const BACKGROUNDS = {
  ocean: { label: 'Ocean gradient', stops: ['#0ea5e9', '#6366f1'] },
  sunset: { label: 'Sunset gradient', stops: ['#f97316', '#db2777'] },
  mint: { label: 'Mint gradient', stops: ['#34d399', '#0ea5e9'] },
  grape: { label: 'Grape gradient', stops: ['#a855f7', '#6366f1'] },
  slate: { label: 'Slate gradient', stops: ['#64748b', '#0f172a'] },
  solid: { label: 'One colour' },
  none: { label: 'Transparent' },
}

export const MONO_FONT = '"SFMono-Regular", Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace'
const TITLE_FONT = '600 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const MAX_SIDE = 16384
const MAX_AREA = 16777216 // what iOS Safari allows for one canvas

const charWidths = new Map()
let measureContext

/** Width of one grid cell for a font, measured on an OffscreenCanvas; 0.6 em where none exists (Node). */
export function measureCellWidth(fontSize) {
  const font = `${fontSize}px ${MONO_FONT}`
  if (charWidths.has(font)) return charWidths.get(font)
  let width = fontSize * 0.6
  try {
    if (measureContext === undefined) {
      measureContext = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(8, 8).getContext('2d')
        : typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
    }
    if (measureContext) {
      measureContext.font = font
      const measured = measureContext.measureText('0'.repeat(20)).width / 20
      if (measured > 0) width = measured
    }
  } catch {
    measureContext = null
  }
  charWidths.set(font, width)
  return width
}

/** Everything paint() needs, in CSS pixels, plus the export scale. cell: width of one grid cell. */
export function codeLayout(o, cell = measureCellWidth(o.fontSize)) {
  const fontSize = o.fontSize
  const lineHeight = Math.round(fontSize * 1.6)
  const { text, hiddenLines } = limitCode(String(o.code ?? '').replace(/\r\n?/g, '\n'))
  const { tokens, language } = highlightCached(text, o.language)
  const { lines, truncatedLines } = gridLines(tokens, { tabSize: Number(o.tabSize) || 4, hiddenLines })
  const gutterCols = o.lineNumbers ? String(lines.length - (truncatedLines ? 1 : 0)).length + 2 : 0
  const contentCols = Math.max(20, ...lines.map(l => l.cols))
  const padX = Math.round(fontSize * 1.6)
  const padY = Math.round(fontSize * 1.2)
  const titleBar = o.windowControls ? 40 : 0
  const windowWidth = Math.max(o.windowControls ? 280 : 0, Math.ceil((gutterCols + contentCols) * cell) + padX * 2)
  const windowHeight = titleBar + lines.length * lineHeight + padY * 2
  const width = windowWidth + o.padding * 2
  const height = windowHeight + o.padding * 2
  const wanted = Number(o.scale) || 2
  let scale = Math.max(0.25, Math.min(wanted, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height))))
  // The canvas is rounded up to whole pixels, which must not take it past the limits either.
  const fits = s => Math.ceil(width * s) <= MAX_SIDE && Math.ceil(height * s) <= MAX_SIDE && Math.ceil(width * s) * Math.ceil(height * s) <= MAX_AREA
  while (scale > 0.25 && !fits(scale)) scale = Math.max(0.25, scale * 0.999)
  return {
    width, height, scale, scaled: scale < wanted,
    window: { x: o.padding, y: o.padding, width: windowWidth, height: windowHeight, radius: 12 },
    titleBar, padX, padY, lineHeight, fontSize, cellWidth: cell, gutterCols, lines, truncatedLines, language,
    font: `${fontSize}px ${MONO_FONT}`, italicFont: `italic ${fontSize}px ${MONO_FONT}`,
  }
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1)
  return `${s}…`
}

/** Draws the layout on a 2D context (the shell has already sized and cleared the canvas). */
export function paintCode(ctx, o, layout) {
  const L = layout
  const theme = THEMES[o.theme] || THEMES.midnight
  const background = BACKGROUNDS[o.background] ? o.background : 'ocean'
  ctx.save()
  ctx.scale(L.scale, L.scale)

  if (background === 'solid') {
    ctx.fillStyle = o.bgColor || '#e2e8f0'
    ctx.fillRect(0, 0, L.width, L.height)
  } else if (background !== 'none') {
    const gradient = ctx.createLinearGradient(0, 0, L.width, L.height)
    BACKGROUNDS[background].stops.forEach((color, i, all) => gradient.addColorStop(i / (all.length - 1), color))
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, L.width, L.height)
  }

  const w = L.window
  if (o.shadow && o.padding > 0) {
    // Shadow sizes ignore ctx.scale(), so they are scaled by hand.
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'
    ctx.shadowBlur = Math.min(40, o.padding) * L.scale
    ctx.shadowOffsetY = Math.min(14, o.padding / 3) * L.scale
  }
  roundedRect(ctx, w.x, w.y, w.width, w.height, w.radius)
  ctx.fillStyle = theme.window
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 0
  ctx.lineWidth = 1
  ctx.strokeStyle = theme.border
  roundedRect(ctx, w.x + 0.5, w.y + 0.5, w.width - 1, w.height - 1, w.radius)
  ctx.stroke()

  if (L.titleBar) {
    const cy = w.y + L.titleBar / 2 + 2
    ;['#ff5f57', '#febc2e', '#28c840'].forEach((color, i) => {
      ctx.beginPath()
      ctx.arc(w.x + 20 + i * 20, cy, 6, 0, Math.PI * 2)
      ctx.fillStyle = color
      ctx.fill()
    })
    const title = String(o.title ?? '').trim()
    if (title) {
      ctx.font = TITLE_FONT
      ctx.fillStyle = theme.chrome
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(fitText(ctx, title, w.width - 160), w.x + w.width / 2, cy)
    }
  }

  const left = w.x + L.padX
  const top = w.y + L.titleBar + L.padY
  const codeLeft = left + L.gutterCols * L.cellWidth
  ctx.textBaseline = 'middle'
  if (L.gutterCols) {
    ctx.font = L.font
    ctx.fillStyle = theme.lineNumber
    ctx.textAlign = 'right'
    const numbered = L.lines.length - (L.truncatedLines ? 1 : 0)
    for (let i = 0; i < numbered; i++) ctx.fillText(String(i + 1), left + (L.gutterCols - 2) * L.cellWidth, top + L.lineHeight * (i + 0.5))
  }
  ctx.textAlign = 'left'
  let currentFont = ''
  L.lines.forEach((line, i) => {
    const y = top + L.lineHeight * (i + 0.5)
    for (const run of line.runs) {
      const font = run.role === 'comment' ? L.italicFont : L.font
      if (font !== currentFont) { ctx.font = font; currentFont = font }
      ctx.fillStyle = theme[run.role] || theme.default
      ctx.fillText(run.text, codeLeft + run.col * L.cellWidth, y)
    }
  })
  ctx.restore()
}

const SAMPLE = [
  '// Fetch a user and greet them',
  'async function greet(id) {',
  '  const res = await fetch(`/api/users/${id}`)',
  '  if (!res.ok) throw new Error(`Request failed: ${res.status}`)',
  '  const { name } = await res.json()',
  '  return `Hello, ${name}!`',
  '}',
].join('\n')

const choicesOf = map => Object.entries(map).map(([value, item]) => ({ value, label: item.label }))

/** The line that says which language "Detect automatically" picked ('plaintext' when none was recognised). */
export function detectedLanguageText(language) {
  if (language === 'plaintext') return 'No language was recognised, so the code is shown without colours. Pick one in the Language menu above.'
  const label = LANGUAGES.find(l => l.value === language)?.label || language
  return `Detected language: ${label}. If that is wrong, pick the right one in the Language menu above.`
}

export const codeToImage = {
  options: [
    { key: 'code', label: 'Code', type: 'textarea', rows: 10, default: SAMPLE, placeholder: 'Paste your code here' },
    { key: 'language', label: 'Language', type: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, ...LANGUAGES.map(({ value, label }) => ({ value, label }))] },
    { key: 'theme', label: 'Colour theme', type: 'select', default: 'midnight', choices: choicesOf(THEMES) },
    { key: 'background', label: 'Background', type: 'select', default: 'ocean', choices: choicesOf(BACKGROUNDS) },
    { key: 'bgColor', label: 'Background colour', type: 'color', default: '#e2e8f0', show: o => o.background === 'solid' },
    { key: 'windowControls', label: 'Window bar with a title', type: 'toggle', default: true },
    { key: 'title', label: 'Title', type: 'text', default: 'greet.js', placeholder: 'file name', show: o => o.windowControls },
    { key: 'lineNumbers', label: 'Line numbers', type: 'toggle', default: false },
    { key: 'shadow', label: 'Shadow', type: 'toggle', default: true },
    { key: 'fontSize', label: 'Text size', type: 'range', min: 10, max: 28, default: 15, unit: 'px' },
    { key: 'padding', label: 'Space around the window', type: 'range', min: 0, max: 128, step: 4, default: 48, unit: 'px' },
    { key: 'tabSize', label: 'Tab width', type: 'select', default: 4, choices: [2, 4, 8].map(n => ({ value: n, label: `${n} spaces` })) },
    { key: 'scale', label: 'Image size', type: 'select', default: 2, choices: [{ value: 1, label: '1× (smallest file)' }, { value: 2, label: '2× (sharp on most screens)' }, { value: 3, label: '3× (print, large screens)' }] },
  ],
  render(o) {
    const layout = codeLayout(o)
    const width = Math.ceil(layout.width * layout.scale)
    const height = Math.ceil(layout.height * layout.scale)
    const wanted = Number(o.scale) || 2
    const size = layout.scaled
      ? `${width} × ${height} pixels. The size was lowered from ${wanted}× to ${Number(layout.scale.toFixed(2))}× so that browsers can draw an image this large.`
      : `${width} × ${height} pixels (${wanted}×)`
    // With "Detect automatically", say which language was used (a short Java class can pass for C#).
    const detected = o.language === 'auto' && String(o.code ?? '').trim() ? detectedLanguageText(layout.language) : ''
    return {
      background: o.background === 'none' ? 'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 0 0 / 20px 20px' : '#f3f4f6',
      code: [detected ? { label: 'Image size and language', text: `${size}\n${detected}` } : { label: 'Image size', text: size }],
    }
  },
  canvas: {
    size(o) {
      const layout = codeLayout(o)
      return { width: Math.ceil(layout.width * layout.scale), height: Math.ceil(layout.height * layout.scale), layout }
    },
    paint(ctx, o, size) {
      paintCode(ctx, o, size?.layout || codeLayout(o))
    },
  },
  downloads: { png: true, svg: false },
  filename: 'code',
}
