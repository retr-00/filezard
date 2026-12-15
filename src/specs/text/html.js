// DOM-free HTML helpers: decode character references and turn HTML into
// plain text. A small tokenizer is enough here because the goal is readable
// text, not a faithful DOM; nothing is ever rendered or executed.

// HTML 4 Latin-1 names, in code point order from U+00A0 and U+00C0.
const LATIN1_A0 = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest'
const LATIN1_C0 = 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'

const NAMED = new Map([
  ['amp', 38], ['lt', 60], ['gt', 62], ['quot', 34], ['apos', 39],
  ['OElig', 338], ['oelig', 339], ['Scaron', 352], ['scaron', 353], ['Yuml', 376], ['fnof', 402], ['circ', 710], ['tilde', 732],
  ['Delta', 916], ['Pi', 928], ['Sigma', 931], ['Omega', 937], ['alpha', 945], ['beta', 946], ['gamma', 947], ['delta', 948],
  ['epsilon', 949], ['theta', 952], ['lambda', 955], ['mu', 956], ['pi', 960], ['sigma', 963], ['omega', 969],
  ['ensp', 8194], ['emsp', 8195], ['thinsp', 8201], ['zwnj', 8204], ['zwj', 8205], ['lrm', 8206], ['rlm', 8207],
  ['ndash', 8211], ['mdash', 8212], ['lsquo', 8216], ['rsquo', 8217], ['sbquo', 8218], ['ldquo', 8220], ['rdquo', 8221], ['bdquo', 8222],
  ['dagger', 8224], ['Dagger', 8225], ['bull', 8226], ['hellip', 8230], ['permil', 8240], ['prime', 8242], ['Prime', 8243],
  ['lsaquo', 8249], ['rsaquo', 8250], ['oline', 8254], ['frasl', 8260], ['euro', 8364], ['trade', 8482],
  ['larr', 8592], ['uarr', 8593], ['rarr', 8594], ['darr', 8595], ['harr', 8596],
  ['prod', 8719], ['sum', 8721], ['minus', 8722], ['radic', 8730], ['infin', 8734], ['asymp', 8776], ['ne', 8800], ['le', 8804], ['ge', 8805],
  ['spades', 9824], ['clubs', 9827], ['hearts', 9829], ['diams', 9830],
])
LATIN1_A0.split(' ').forEach((name, i) => NAMED.set(name, 0xa0 + i))
LATIN1_C0.split(' ').forEach((name, i) => NAMED.set(name, 0xc0 + i))

function fromCodePoint(n) {
  if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '\uFFFD'
  return String.fromCodePoint(n)
}

/** Decodes &amp; &#169; &#xA9; and the common named references. Unknown names are left as they are. */
export function decodeEntities(text) {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g, (match, dec, hex, name) => {
    if (dec) return fromCodePoint(Number(dec))
    if (hex) return fromCodePoint(parseInt(hex, 16))
    return NAMED.has(name) ? String.fromCodePoint(NAMED.get(name)) : match
  })
}

// A tag, allowing ">" inside quoted attribute values. The name and the
// attributes are separated by whitespace or "/" so there is only one way to
// split them (an ambiguous split makes a failed match slow on long input).
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`
const TAG = new RegExp(`<\\/?[a-zA-Z][^\\s/>]*(?:[\\s/]${ATTRS})?>`, 'g')
// Elements whose content is not page text. An unclosed one runs to the end, as in a browser.
const HIDDEN_OPEN = new RegExp(`<(script|style|noscript|template|head)\\b${ATTRS}>`, 'gi')

/** Removes hidden elements with their content. Opening tags are only looked for before the last ">". */
function removeHidden(text) {
  const head = text.slice(0, text.lastIndexOf('>') + 1)
  let out = ''
  let at = 0
  HIDDEN_OPEN.lastIndex = 0
  for (let m = HIDDEN_OPEN.exec(head); m; m = HIDDEN_OPEN.exec(head)) {
    const close = new RegExp(`<\\/${m[1]}\\s*>`, 'gi')
    close.lastIndex = m.index + m[0].length
    const found = close.exec(text)
    const end = found ? found.index + found[0].length : text.length
    out += `${text.slice(at, m.index)} `
    at = end
    if (end >= head.length) break
    HIDDEN_OPEN.lastIndex = end
  }
  return out + text.slice(at)
}
const PARAGRAPH_TAGS = 'p|h[1-6]|blockquote|pre|ul|ol|dl|table|hr|section|article|header|footer|nav|aside|main|figure|address|details|fieldset|form'
const LINE_TAGS = 'div|li|tr|dt|dd|figcaption|summary|caption|option|legend'
const PARAGRAPH = new RegExp(`<\\/?(?:${PARAGRAPH_TAGS})\\b${ATTRS}>`, 'gi')
const LINE = new RegExp(`<\\/?(?:${LINE_TAGS})\\b${ATTRS}>`, 'gi')
const BR = new RegExp(`<br\\b${ATTRS}>`, 'gi')
const CELL = new RegExp(`<\\/(?:td|th)\\s*>\\s*(?=<(?:td|th)\\b)`, 'gi')

// Break markers, resolved once all tags are gone: a run of markers that holds a
// paragraph marker becomes a blank line; otherwise each <br> is one line break
// and block edges (</li><li>, </div><div>) count once together.
const P = '\u0001'
const L = '\u0002'
const B = '\u0003'
function resolveBreaks(text) {
  return text.replace(/[ \t]*[\u0001-\u0003](?:[ \t]*[\u0001-\u0003])*[ \t]*/g, run => {
    if (run.includes(P)) return '\n\n'
    const brs = run.split(B).length - 1
    return '\n'.repeat(Math.max(1, brs))
  })
}

/**
 * Turns HTML into plain text.
 *   lineBreaks  paragraphs, line breaks, list items and table rows become new lines
 *   decode      decode character references (&amp; → &)
 *   collapse    squeeze source whitespace the way a browser does (except inside <pre>)
 *   links       write link addresses after the link text: "text (https://…)"
 */
export function htmlToText(html, { lineBreaks = true, decode = true, collapse = true, links = false } = {}) {
  if (!html) return ''
  let s = html
    .replace(/[\u0000-\u0003]/g, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<\?[\s\S]*?(?:\?>|$)/g, '')

  // No tag can end after the last ">", so tag patterns only ever run on the
  // text before it. That keeps text full of "<" (maths, code) fast.
  const tagPart = fn => {
    const cut = s.lastIndexOf('>') + 1
    s = fn(s.slice(0, cut)) + s.slice(cut)
  }

  s = removeHidden(s)

  // Keep <pre> blocks exactly as written: park their content, restore it last.
  const pre = []
  tagPart(head => head
    .replace(/<![^>]*>/g, '')
    .replace(new RegExp(`(<pre\\b${ATTRS}>)([\\s\\S]*?)(<\\/pre\\s*>|$)`, 'gi'), (m, open, body, close) => {
      pre.push(body)
      return `${open}\u0000${pre.length - 1}\u0000${close}`
    }))

  // HTML whitespace (not non-breaking spaces) collapses to one space.
  if (collapse) s = s.replace(/[ \t\n\r\f]+/g, ' ')
  tagPart(head => {
    let h = head
    if (links) {
      h = h.replace(new RegExp(`(<a\\b${ATTRS}>)([\\s\\S]*?)<\\/a\\s*>`, 'gi'), (m, open, inner) => {
        const href = open.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
        const url = href ? (href[1] ?? href[2] ?? href[3]).trim() : ''
        const text = stripTags(inner).trim()
        return url && !/^(?:#|javascript:)/i.test(url) && url !== text ? `${inner} (${url})` : inner
      })
    }
    if (lineBreaks) h = h.replace(CELL, '\t').replace(PARAGRAPH, P).replace(LINE, L).replace(BR, B)
    return stripTags(h)
  })
  if (lineBreaks) s = resolveBreaks(s)
  if (decode) s = decodeEntities(s)

  if (collapse || lineBreaks) {
    s = s
      .split('\n')
      .map(line => (collapse ? line.replace(/ *\t */g, '\t').replace(/^ +| +$/g, '') : line))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+|\n+$/g, '')
  }
  return s.replace(/\u0000(\d+)\u0000/g, (m, i) => {
    // A browser drops one line break straight after <pre>.
    const body = stripTags((pre[Number(i)] ?? '').replace(/^\r?\n/, ''))
    return decode ? decodeEntities(body) : body
  })
}

/** Removes tags, looking only before the last ">" (nothing after it can be a tag). */
function stripTags(text) {
  const cut = text.lastIndexOf('>') + 1
  return text.slice(0, cut).replace(TAG, '') + text.slice(cut)
}

/** Number of tags in a piece of HTML (for stats). */
export function countTags(html) {
  return (html.slice(0, html.lastIndexOf('>') + 1).match(TAG) || []).length
}
