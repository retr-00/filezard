// Word to PDF safety (DOM-free, so node --test can run it).
//
// Word to PDF lays a .docx out with docx-preview, then draws the pages. A .docx is untrusted:
// docx-preview copies parts of it into HTML as they are. Embedded HTML parts (altChunk) become
// an <iframe srcdoc>, style names, font names and colours from styles.xml are pasted into
// <style> elements, VML shapes keep their own style="" and fill, and hyperlinks keep their
// address. So a crafted file could run script in the page or make the browser fetch an
// outside address (a tracking beacon) while it is converted.
//
// docConvert.js therefore renders with altChunks turned off into a container that is not in
// the page yet, runs cleanRenderedDocx() on it, and only then attaches it to be measured and
// drawn. cleanRenderedDocx() removes:
//   - elements that run script or load something: script, iframe, frame, object, embed, link,
//     meta, base, audio, video, SVG animation elements and the like;
//   - event handler attributes (on...) and URL attributes (href, src, srcset, ...) whose
//     address is not local (data:, blob: or a #fragment);
//   - in <style> elements, style="" and CSS-like attributes (fill, filter, ...): url() with an
//     address other than data: or blob: (docx-preview itself only writes those, for embedded
//     fonts and pictures), the functions that take addresses as plain strings (image-set(),
//     image(), src(), cross-fade(), ...), and @import rules.
// cleanCss() follows the CSS tokenizer (CSS Syntax Level 3) closely enough that escaped
// names (\75 rl(...)), comments and strings cannot hide an address from it.

const WHITESPACE = new Set([' ', '\t', '\n', '\r', '\f'])
const isWs = c => WHITESPACE.has(c)
const isNewline = c => c === '\n' || c === '\r' || c === '\f'
const isHex = c => c !== undefined && /^[0-9a-fA-F]$/.test(c)

/** Name code points (CSS Syntax 4.2): letters, digits, '-', '_' and everything from U+0080. */
function isNameCode(code) {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || code === 0x2d || code === 0x5f || code >= 0x80
}

/** A backslash that starts an escape: anything but a newline may follow it. */
const isValidEscape = (s, i) => s[i] === '\\' && !isNewline(s[i + 1])

function isNonPrintable(c) {
  const code = c.charCodeAt(0)
  return code <= 0x08 || code === 0x0b || (code >= 0x0e && code <= 0x1f) || code === 0x7f
}

/** Reads the escape at s[i] (a backslash): { char, end }. */
function consumeEscape(s, i) {
  let j = i + 1
  if (j >= s.length) return { char: '\uFFFD', end: j }
  if (isHex(s[j])) {
    let hex = ''
    while (j < s.length && hex.length < 6 && isHex(s[j])) hex += s[j++]
    if (s[j] === '\r' && s[j + 1] === '\n') j += 2
    else if (isWs(s[j])) j += 1
    const cp = parseInt(hex, 16)
    const bad = cp === 0 || (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff
    return { char: bad ? '\uFFFD' : String.fromCodePoint(cp), end: j }
  }
  const cp = s.codePointAt(j)
  return { char: String.fromCodePoint(cp), end: j + (cp > 0xffff ? 2 : 1) }
}

/** Reads a run of name code points and escapes from s[i]: { value (decoded), end }. */
function consumeWord(s, i) {
  let value = ''
  let j = i
  while (j < s.length) {
    if (isNameCode(s.charCodeAt(j))) value += s[j++]
    else if (isValidEscape(s, j)) {
      const e = consumeEscape(s, j)
      value += e.char
      j = e.end
    } else break
  }
  return { value, end: j }
}

const startsWord = (s, i) => i < s.length && (isNameCode(s.charCodeAt(i)) || isValidEscape(s, i))

/**
 * Length of a CDO (<!--) or CDC (-->) token at s[i], or 0. Browsers read these as tokens of
 * their own before names, so in "<!--url(x)" the url( stands alone.
 */
const cdoCdc = (s, i) => (s.startsWith('<!--', i) ? 4 : s.startsWith('-->', i) ? 3 : 0)

/**
 * Skips the string that starts at s[i] (a quote). Returns the index after it: after the closing
 * quote, or at the newline that ends an unclosed string, or the end of the text.
 */
function skipString(s, i) {
  const quote = s[i]
  let j = i + 1
  while (j < s.length) {
    const c = s[j]
    if (c === quote) return j + 1
    if (isNewline(c)) return j
    if (c === '\\') {
      if (s[j + 1] === '\r' && s[j + 2] === '\n') j += 3
      else j += 2
      continue
    }
    j++
  }
  return s.length
}

/** The text of a string token's body (between its quotes), with escapes decoded. */
function decodeStringBody(s, start, end) {
  let value = ''
  let j = start
  while (j < end) {
    if (s[j] === '\\') {
      if (j + 1 >= end) { j++; continue }
      if (isNewline(s[j + 1])) { j += s[j + 1] === '\r' && s[j + 2] === '\n' ? 3 : 2; continue }
      const e = consumeEscape(s, j)
      value += e.char
      j = e.end
      continue
    }
    value += s[j++]
  }
  return value
}

const commentEnd = (s, i) => {
  const end = s.indexOf('*/', i + 2)
  return end < 0 ? s.length : end + 2
}

/**
 * Reads a url( ... ) whose '(' ends at i - 1: { end, value, bad }. The quoted form
 * url("...") is a function that runs to its matching ')'; the unquoted form is one token
 * that runs to the first unescaped ')'. `bad` marks a broken URL, which browsers ignore.
 */
function consumeUrl(s, i) {
  const n = s.length
  let j = i
  while (j < n && isWs(s[j])) j++
  if (s[j] === '"' || s[j] === "'") {
    const after = skipString(s, j)
    const closed = after - 1 > j && s[after - 1] === s[j]
    const value = decodeStringBody(s, j + 1, closed ? after - 1 : after)
    return { end: skipBlock(s, after, [')']), value, bad: !closed }
  }
  let value = ''
  let bad = false
  while (j < n) {
    const c = s[j]
    if (c === ')') return { end: j + 1, value, bad }
    if (isWs(c)) {
      let k = j
      while (k < n && isWs(s[k])) k++
      if (k >= n || s[k] === ')') return { end: Math.min(n, k + 1), value, bad }
      bad = true
      j = k
      continue
    }
    if (c === '\\') {
      if (isValidEscape(s, j)) {
        const e = consumeEscape(s, j)
        if (!bad) value += e.char
        j = e.end
      } else {
        bad = true
        j++
      }
      continue
    }
    if (c === '"' || c === "'" || c === '(' || isNonPrintable(c)) bad = true
    else if (!bad) value += c
    j++
  }
  return { end: n, value, bad }
}

const CLOSERS = { '(': ')', '[': ']', '{': '}' }

/**
 * Skips component values until the brackets in `stack` (the closers still expected, innermost
 * last) are all closed. Strings, comments, escapes and url() are read as the browser reads them,
 * so a bracket inside them does not count. Returns the index after the last closer.
 */
function skipBlock(s, i, stack) {
  const open = [...stack]
  let j = i
  while (j < s.length && open.length) {
    const c = s[j]
    if (c === '/' && s[j + 1] === '*') { j = commentEnd(s, j); continue }
    if (c === '"' || c === "'") { j = skipString(s, j); continue }
    if (cdoCdc(s, j)) { j += cdoCdc(s, j); continue }
    if (startsWord(s, j)) {
      const w = consumeWord(s, j)
      if (s[w.end] === '(') {
        if (w.value.toLowerCase() === 'url') { j = consumeUrl(s, w.end + 1).end; continue }
        open.push(')')
        j = w.end + 1
        continue
      }
      j = w.end
      continue
    }
    if (CLOSERS[c]) open.push(CLOSERS[c])
    else if (c === open[open.length - 1]) open.pop()
    j++
  }
  return j
}

/**
 * Skips the rest of an at-rule whose name ends at i: to its ';' (included), to the '}' that
 * closes the block it sits in (not included), or past its own {block}.
 */
function skipAtRule(s, i) {
  let j = i
  while (j < s.length) {
    const c = s[j]
    if (c === '/' && s[j + 1] === '*') { j = commentEnd(s, j); continue }
    if (c === '"' || c === "'") { j = skipString(s, j); continue }
    if (c === ';') return j + 1
    if (c === '}') return j
    if (c === '{') return skipBlock(s, j + 1, ['}'])
    if (c === '(' || c === '[') { j = skipBlock(s, j + 1, [CLOSERS[c]]); continue }
    if (cdoCdc(s, j)) { j += cdoCdc(s, j); continue }
    if (startsWord(s, j)) {
      const w = consumeWord(s, j)
      if (s[w.end] === '(') {
        j = w.value.toLowerCase() === 'url' ? consumeUrl(s, w.end + 1).end : skipBlock(s, w.end + 1, [')'])
        continue
      }
      j = w.end
      continue
    }
    j++
  }
  return j
}

/** CSS functions that take an image or other resource address as a plain string. */
const ADDRESS_FUNCTIONS = new Set([
  'image-set', '-webkit-image-set', 'image', 'src', 'cross-fade', '-webkit-cross-fade', 'element', '-moz-element', '-moz-image-rect',
])

/** An address as the URL parser reads it: no spaces or controls around it, no tabs or newlines in it. */
const normalizedUrl = value => String(value ?? '')
  .replace(/[\t\n\r]/g, '')
  .replace(/^[\u0000- ]+|[\u0000- ]+$/g, '')
  .toLowerCase()

/** True for data: and blob: addresses, whose content is the address itself or already in this page. */
export function isInlineUrl(value) {
  const url = normalizedUrl(value)
  return url.startsWith('data:') || url.startsWith('blob:')
}

/**
 * True for addresses that load nothing from the network, for links and pictures: data: and
 * blob: URLs, and #fragments (a place in the same document, such as a bookmark link).
 */
export function isLocalUrl(value) {
  return isInlineUrl(value) || normalizedUrl(value).startsWith('#')
}

/** One pass of cleanCss(). */
function cleanOnce(css) {
  const s = css
  const parts = []
  let from = 0
  let i = 0
  const replace = (start, end, text) => {
    parts.push(s.slice(from, start), text)
    from = end
  }
  while (i < s.length) {
    const c = s[i]
    if (c === '/' && s[i + 1] === '*') {
      const end = commentEnd(s, i)
      replace(i, end, ' ')
      i = end
      continue
    }
    if (c === '"' || c === "'") { i = skipString(s, i); continue }
    if (cdoCdc(s, i)) { i += cdoCdc(s, i); continue }
    if ((c === '@' || c === '#') && startsWord(s, i + 1)) {
      const w = consumeWord(s, i + 1)
      if (c === '@' && w.value.toLowerCase() === 'import') {
        const end = skipAtRule(s, w.end)
        replace(i, end, ' ')
        i = end
        continue
      }
      i = w.end
      continue
    }
    if (startsWord(s, i)) {
      const w = consumeWord(s, i)
      if (s[w.end] !== '(') { i = w.end; continue }
      const name = w.value.toLowerCase()
      if (name === 'url') {
        const url = consumeUrl(s, w.end + 1)
        if (url.bad || !isInlineUrl(url.value)) replace(i, url.end, ' none ')
        i = url.end
        continue
      }
      if (ADDRESS_FUNCTIONS.has(name)) {
        const end = skipBlock(s, w.end + 1, [')'])
        replace(i, end, ' none ')
        i = end
        continue
      }
      i = w.end + 1
      continue
    }
    i++
  }
  if (!parts.length) return s
  parts.push(s.slice(from))
  return parts.join('')
}

/**
 * CSS (a style sheet, a style="" value or a CSS-like attribute value) with everything that
 * could load an address taken out: url() with anything but a data: or blob: address becomes
 * `none` (#fragments too: in a background they would fetch the page itself), so do image-set(),
 * image(), src(), cross-fade() and element(); @import rules and comments are removed. data: and
 * blob: url()s are kept as they are, so embedded fonts and pictures still work. Returns '' for
 * text that would not settle.
 */
export function cleanCss(css) {
  let text = String(css ?? '')
  for (let pass = 0; pass < 5; pass++) {
    const next = cleanOnce(text)
    if (next === text) return text
    text = next
  }
  return ''
}

/** Elements that run script, show other documents or load media: always removed. */
const BLOCKED_ELEMENTS = new Set([
  'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'link', 'meta', 'base', 'portal', 'fencedframe',
  'audio', 'video', 'source', 'track', 'bgsound', 'noscript', 'template',
  // SVG animation and event elements can change other attributes (an href) after cleaning.
  'animate', 'animatemotion', 'animatetransform', 'animatecolor', 'set', 'discard', 'handler', 'listener',
])

/** Attributes that hold an address. Kept only when the address is local. */
const URL_ATTRIBUTES = new Set([
  'href', 'src', 'action', 'formaction', 'background', 'poster', 'data', 'codebase', 'cite', 'longdesc', 'lowsrc', 'dynsrc',
  'manifest', 'icon', 'profile', 'usemap', 'archive', 'classid',
])

/** Attributes that are removed whatever they hold. */
const DROPPED_ATTRIBUTES = new Set(['srcset', 'srcdoc', 'ping', 'imagesrcset', 'attributionsrc'])

/**
 * Cleans what docx-preview rendered under `root` (see the top of this file), in place. `root`
 * may be a real DOM element or anything with the same small API: querySelectorAll('*'),
 * localName, getAttributeNames(), getAttribute(), setAttribute(), removeAttribute(), remove()
 * and textContent. Returns how many elements and attributes were removed and how many style
 * sheets or style values were changed.
 */
export function cleanRenderedDocx(root) {
  const report = { elements: 0, attributes: 0, styles: 0 }
  for (const el of Array.from(root.querySelectorAll('*'))) {
    const tag = String(el.localName || el.nodeName || '').toLowerCase()
    if (BLOCKED_ELEMENTS.has(tag)) {
      el.remove()
      report.elements++
      continue
    }
    for (const name of el.getAttributeNames()) {
      const lower = name.toLowerCase()
      const local = lower.slice(lower.lastIndexOf(':') + 1)
      const value = el.getAttribute(name) ?? ''
      if (lower.startsWith('on') || DROPPED_ATTRIBUTES.has(local) || (URL_ATTRIBUTES.has(local) && !isLocalUrl(value))) {
        el.removeAttribute(name)
        report.attributes++
        continue
      }
      if (URL_ATTRIBUTES.has(local) || !/[(@\\]/.test(value)) continue
      // style="" and CSS-like attributes (fill="url(...)", filter, cursor, ...).
      const clean = cleanCss(value)
      if (clean === value) continue
      if (clean.trim()) el.setAttribute(name, clean)
      else el.removeAttribute(name)
      report.styles++
    }
    if (tag === 'style') {
      const css = el.textContent ?? ''
      const clean = cleanCss(css)
      if (clean !== css) {
        el.textContent = clean
        report.styles++
      }
    }
  }
  return report
}
