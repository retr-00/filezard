// CSS formatter (js-beautify) and minifier (our own tokenizer).
// The minifier knows whether it is in a selector or a declaration, so it keeps
// the spaces that change meaning: "div :hover" (a descendant) is not "div:hover",
// "a + b" inside calc() needs its spaces, and "and (" in a media query must not
// become a function call.
import beautifyModule from 'js-beautify'
import { formatCount } from '../text/spec-utils.js'
import { sizeChange, indentUnit, INDENT_CHOICES } from './dev-web-common.js'

// js-beautify is CommonJS; bundlers expose either its exports object or { default }.
export function beautifier(kind) {
  const mod = beautifyModule
  const api = mod && typeof mod[kind] === 'function' ? mod : mod?.default
  if (!api || typeof api[kind] !== 'function') throw new Error('The formatting library could not be loaded.')
  return api[kind]
}

// ── Formatter ───────────────────────────────────────────────────────────

/** Formats CSS with js-beautify. */
export function formatCss(css, { indent = '2', braceStyle = 'collapse', newlineBetweenRules = true, selectorPerLine = true, spaceAroundCombinator = true, preserveNewlines = true } = {}) {
  const unit = indentUnit(indent)
  return beautifier('css')(css, {
    indent_size: unit === '\t' ? 1 : unit.length,
    indent_char: unit === '\t' ? '\t' : ' ',
    indent_with_tabs: unit === '\t',
    brace_style: braceStyle,
    newline_between_rules: newlineBetweenRules,
    selector_separator_newline: selectorPerLine,
    space_around_combinator: spaceAroundCombinator,
    preserve_newlines: preserveNewlines,
    max_preserve_newlines: 2,
    end_with_newline: false,
  })
}

const CSS_SAMPLE = `/* Card component */
.card{display:flex;gap:12px;padding:16px 20px;border:1px solid #DDDDDD;border-radius:8px;background:rgba(255,255,255,.9)}
.card>h2 , .card .title{font:600 1.25rem/1.3 system-ui,sans-serif;margin:0}
.card :is(a,button):hover{color:#0066ff}
@media (max-width:600px){.card{flex-direction:column;padding:calc(1rem + 2px)}}`

export const cssFormatter = {
  input: { label: 'CSS', placeholder: 'Paste CSS here…', sample: CSS_SAMPLE, accept: '.css,.scss,.less,.txt,text/css' },
  options: [
    { key: 'indent', label: 'Indent', type: 'select', default: '2', choices: INDENT_CHOICES },
    { key: 'braceStyle', label: 'Opening brace', type: 'select', default: 'collapse', choices: [{ value: 'collapse', label: 'Same line (a {)' }, { value: 'expand', label: 'Own line' }] },
    { key: 'newlineBetweenRules', label: 'Blank line between rules', type: 'toggle', default: true },
    { key: 'selectorPerLine', label: 'Each selector in a list on its own line', type: 'toggle', default: true },
    { key: 'spaceAroundCombinator', label: 'Spaces around > + ~', type: 'toggle', default: true },
    { key: 'preserveNewlines', label: 'Keep blank lines you added', type: 'toggle', default: true },
  ],
  output: { label: 'Formatted CSS', filename: 'formatted.css', type: 'text/css' },
  monospace: true,
  run(input, options) {
    const output = formatCss(input, options)
    return { output, stats: [{ label: 'Size', value: sizeChange(input, output) }] }
  },
}

// ── Tokenizer ───────────────────────────────────────────────────────────

const WORD_CHAR = /[-\w.#%@\\\u0080-￿*&]/

/**
 * Splits CSS into tokens { type, text }: 'space', 'comment' (with .important for /*! *\/),
 * 'string', 'url' (unquoted url(…) as one token), 'word' and 'punct' (one character).
 * Unclosed strings and comments run to the end and set .open.
 */
export function tokenizeCss(css) {
  const tokens = []
  const n = css.length
  let i = 0
  while (i < n) {
    const start = i
    const c = css[i]
    if (/\s/.test(c)) {
      while (i < n && /\s/.test(css[i])) i++
      tokens.push({ type: 'space', text: css.slice(start, i) })
      continue
    }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
      tokens.push({ type: 'comment', text: css.slice(start, i), important: css[start + 2] === '!', open: end === -1 })
      continue
    }
    if (c === '"' || c === "'") {
      i++
      while (i < n && css[i] !== c && css[i] !== '\n') i += css[i] === '\\' ? 2 : 1
      const closed = css[i] === c
      if (closed) i++
      tokens.push({ type: 'string', text: css.slice(start, i), open: !closed })
      continue
    }
    if (/^url\(\s*[^'"\s)]/i.test(css.slice(i, i + 6)) || /^url\(\s*\)/i.test(css.slice(i, i + 6))) {
      while (i < n && css[i] !== ')') i += css[i] === '\\' ? 2 : 1
      i = Math.min(n, i + 1)
      tokens.push({ type: 'url', text: css.slice(start, i) })
      continue
    }
    if (WORD_CHAR.test(c)) {
      while (i < n && WORD_CHAR.test(css[i])) {
        if (css[i] === '\\') {
          // A hex escape (\31) may end with one whitespace character that belongs to it.
          const hex = /^[0-9a-fA-F]{1,6}\s?/.exec(css.slice(i + 1, i + 8))
          i += hex ? 1 + hex[0].length : 2
          continue
        }
        i++
      }
      tokens.push({ type: 'word', text: css.slice(start, i) })
      continue
    }
    i++
    tokens.push({ type: 'punct', text: c })
  }
  return tokens
}

// ── Minifier ────────────────────────────────────────────────────────────

/**
 * For each statement, whether it is a declaration (ends at ; or }) or a prelude
 * (a selector or at-rule before {). Returns an array parallel to tokens.
 */
function statementKinds(tokens) {
  const kinds = new Array(tokens.length)
  let start = 0
  while (start < tokens.length) {
    let depth = 0
    let end = start
    let kind = 'declaration'
    for (; end < tokens.length; end++) {
      const t = tokens[end]
      if (t.type !== 'punct') continue
      if (t.text === '(' || t.text === '[') depth++
      else if (t.text === ')' || t.text === ']') depth = Math.max(0, depth - 1)
      else if (depth === 0 && t.text === '{') { kind = 'prelude'; break }
      else if (depth === 0 && (t.text === ';' || t.text === '}')) break
    }
    for (let k = start; k <= end && k < tokens.length; k++) kinds[k] = kind
    start = end + 1
  }
  return kinds
}

function shortColor(word) {
  const m = /^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3(?:([0-9a-f])\4)?$/i.exec(word)
  return m ? `#${m[1]}${m[2]}${m[3]}${m[4] || ''}`.toLowerCase() : word
}

/** Minifies CSS. options: keepImportantComments, shortColors, dropLeadingZeros. */
export function minifyCss(css, { keepImportantComments = true, shortColors = true, dropLeadingZeros = true } = {}) {
  const tokens = tokenizeCss(css)
  const kinds = statementKinds(tokens)
  const out = []
  let prev = null
  let prevKind = null
  let gap = false
  let depth = 0 // ( and [ nesting
  let property = null // first word of the current statement
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k]
    if (t.type === 'space' || (t.type === 'comment' && !(keepImportantComments && t.important))) {
      gap = true
      continue
    }
    const kind = kinds[k]
    if (!prev || (prev.type === 'punct' && (prev.text === '{' || prev.text === '}' || prev.text === ';'))) property = t.type === 'word' ? t.text : ''
    let text = t.text
    // Value tweaks only in declarations, and never in custom properties (scripts may read them as written).
    if (t.type === 'word' && kind === 'declaration' && !property.startsWith('--')) {
      if (shortColors && text[0] === '#') text = shortColor(text)
      if (dropLeadingZeros) text = text.replace(/^(-?)0+(\.\d)/, '$1$2')
    }
    // Semicolons right before } (or doubled, or straight after {) are not needed.
    if (t.type === 'punct' && t.text === ';') {
      let next = k + 1
      while (next < tokens.length && (tokens[next].type === 'space' || (tokens[next].type === 'punct' && tokens[next].text === ';') || (tokens[next].type === 'comment' && !(keepImportantComments && tokens[next].important)))) next++
      if (next >= tokens.length || (tokens[next].type === 'punct' && tokens[next].text === '}')) { gap = false; continue }
      if (!prev || (prev.type === 'punct' && (prev.text === ';' || prev.text === '{'))) { gap = false; continue }
    }
    if (prev && gap && needsCssSpace(prev, t, prevKind, kind, depth)) out.push(' ')
    out.push(text)
    if (t.type === 'punct') {
      if (t.text === '(' || t.text === '[') depth++
      else if ((t.text === ')' || t.text === ']') && depth > 0) depth--
    }
    prev = t
    prevKind = kind
    gap = false
  }
  return out.join('')
}

const NO_SPACE_AROUND = new Set(['{', '}', ';', ','])

const combinator = s => s === '>' || s === '~' || s === '+'

/**
 * Whether whitespace between two tokens must stay (as one space). Anything not listed
 * keeps its space: two words ("solid red", "div span"), "and (" in a media query,
 * "a [href]" and ") .b" (descendant selectors).
 */
export function needsCssSpace(a, b, kindA, kindB, depth) {
  const at = a.type === 'punct' ? a.text : null
  const bt = b.type === 'punct' ? b.text : null
  if (a.type === 'comment' || b.type === 'comment') return true
  if (NO_SPACE_AROUND.has(at) || NO_SPACE_AROUND.has(bt)) return false
  if (at === '!' || bt === '!') return false
  if (at === '(' || at === '[' || bt === ')' || bt === ']') return false
  if (at === ':') return false
  if (bt === ':') return kindB === 'prelude' // "div :hover" is a descendant selector; "color : red" is not
  // Combinators can lose their spaces in selectors, but + and - in calc() cannot.
  if (combinator(at) || combinator(bt)) return !(depth === 0 && kindA === 'prelude' && kindB === 'prelude')
  if (at === '/' || bt === '/' || at === '=' || bt === '=') return false
  return true
}

/** Meaningful tokens: no whitespace, no removed comments, no semicolons that do nothing. For tests. */
export function cssSignificant(css, keepImportantComments = true) {
  const list = tokenizeCss(css).filter(t => t.type !== 'space' && !(t.type === 'comment' && !(keepImportantComments && t.important))).map(t => t.text)
  const out = []
  for (let k = 0; k < list.length; k++) {
    if (list[k] === ';') {
      let next = k + 1
      while (list[next] === ';') next++
      const before = out[out.length - 1]
      if (next >= list.length || list[next] === '}' || before === undefined || before === ';' || before === '{') continue
    }
    out.push(list[k])
  }
  return out
}

export const cssMinifier = {
  input: { label: 'CSS', placeholder: 'Paste CSS to minify…', sample: CSS_SAMPLE, accept: cssFormatter.input.accept },
  options: [
    { key: 'keepImportantComments', label: 'Keep /*! licence comments */', type: 'toggle', default: true },
    { key: 'shortColors', label: 'Shorten colours (#ffffff → #fff)', type: 'toggle', default: true },
    { key: 'dropLeadingZeros', label: 'Drop leading zeros (0.5 → .5)', type: 'toggle', default: true },
  ],
  output: { label: 'Minified CSS', filename: 'style.min.css', type: 'text/css' },
  monospace: true,
  run(input, options) {
    const tokens = tokenizeCss(input)
    const output = minifyCss(input, options)
    const open = tokens.find(t => t.open)
    return {
      output,
      stats: [
        { label: 'Size', value: sizeChange(input, output) },
        { label: 'Comments removed', value: formatCount(tokens.filter(t => t.type === 'comment' && !(options.keepImportantComments && t.important)).length) },
      ],
      note: open ? `A ${open.type === 'comment' ? 'comment' : 'string'} is never closed; everything after it was kept as it is.` : '',
    }
  },
}
