// Special whitespace and invisible characters: a shared table, and the
// Whitespace Visualizer that makes them visible.
import { splitLines, formatCount } from './spec-utils.js'

// code point → [name, short label, kind]
//   kind: space (looks like a space), invisible (zero width), joiner, bidi (text direction), control, break
export const SPECIAL_CHARS = new Map([
  [0x00a0, ['No-break space', 'NBSP', 'space']],
  [0x1680, ['Ogham space mark', 'OGHAM', 'space']],
  [0x2000, ['En quad', 'NQSP', 'space']],
  [0x2001, ['Em quad', 'MQSP', 'space']],
  [0x2002, ['En space', 'ENSP', 'space']],
  [0x2003, ['Em space', 'EMSP', 'space']],
  [0x2004, ['Three-per-em space', '3/MSP', 'space']],
  [0x2005, ['Four-per-em space', '4/MSP', 'space']],
  [0x2006, ['Six-per-em space', '6/MSP', 'space']],
  [0x2007, ['Figure space', 'FSP', 'space']],
  [0x2008, ['Punctuation space', 'PSP', 'space']],
  [0x2009, ['Thin space', 'THSP', 'space']],
  [0x200a, ['Hair space', 'HSP', 'space']],
  [0x202f, ['Narrow no-break space', 'NNBSP', 'space']],
  [0x205f, ['Medium mathematical space', 'MMSP', 'space']],
  [0x3000, ['Ideographic space', 'IDSP', 'space']],
  [0x2800, ['Braille blank', 'BRAILLE', 'space']],
  [0x200b, ['Zero-width space', 'ZWSP', 'invisible']],
  [0x2060, ['Word joiner', 'WJ', 'invisible']],
  [0xfeff, ['Byte order mark (zero-width no-break space)', 'BOM', 'invisible']],
  [0x00ad, ['Soft hyphen', 'SHY', 'invisible']],
  [0x180e, ['Mongolian vowel separator', 'MVS', 'invisible']],
  [0x034f, ['Combining grapheme joiner', 'CGJ', 'invisible']],
  [0x115f, ['Hangul choseong filler', 'HCF', 'invisible']],
  [0x1160, ['Hangul jungseong filler', 'HJF', 'invisible']],
  [0x3164, ['Hangul filler', 'HF', 'invisible']],
  [0xffa0, ['Half-width Hangul filler', 'HWHF', 'invisible']],
  [0x200c, ['Zero-width non-joiner', 'ZWNJ', 'joiner']],
  [0x200d, ['Zero-width joiner', 'ZWJ', 'joiner']],
  [0x200e, ['Left-to-right mark', 'LRM', 'bidi']],
  [0x200f, ['Right-to-left mark', 'RLM', 'bidi']],
  [0x061c, ['Arabic letter mark', 'ALM', 'bidi']],
  [0x202a, ['Left-to-right embedding', 'LRE', 'bidi']],
  [0x202b, ['Right-to-left embedding', 'RLE', 'bidi']],
  [0x202c, ['Pop directional formatting', 'PDF', 'bidi']],
  [0x202d, ['Left-to-right override', 'LRO', 'bidi']],
  [0x202e, ['Right-to-left override', 'RLO', 'bidi']],
  [0x2066, ['Left-to-right isolate', 'LRI', 'bidi']],
  [0x2067, ['Right-to-left isolate', 'RLI', 'bidi']],
  [0x2068, ['First strong isolate', 'FSI', 'bidi']],
  [0x2069, ['Pop directional isolate', 'PDI', 'bidi']],
  [0x2028, ['Line separator', 'LSEP', 'break']],
  [0x2029, ['Paragraph separator', 'PSEP', 'break']],
  [0x0085, ['Next line', 'NEL', 'break']],
  [0x000b, ['Vertical tab', 'VT', 'control']],
  [0x000c, ['Form feed', 'FF', 'control']],
])

/** Name, label and kind for any special or control character; null for ordinary characters. */
export function describeSpecial(ch) {
  const cp = ch.codePointAt(0)
  if (SPECIAL_CHARS.has(cp)) {
    const [name, label, kind] = SPECIAL_CHARS.get(cp)
    return { name, label, kind, code: codeOf(cp) }
  }
  if ((cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) || (cp >= 0x7f && cp <= 0x9f)) {
    return { name: 'Control character', label: codeOf(cp), kind: 'control', code: codeOf(cp) }
  }
  return null
}

export const codeOf = cp => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`

const SPECIAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F-\u2060\u2066-\u2069\u2800\u3000\u3164\uFEFF\uFFA0]/u

/**
 * Makes whitespace visible: · for spaces, → for tabs, ¶ for line feeds, ␍ for
 * carriage returns, and ⟨NAME⟩ for special or invisible characters.
 */
export function visualizeWhitespace(text, { spaces = true, tabs = true, lineBreaks = true, special = true } = {}) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === ' ') out += spaces ? '·' : ch
    else if (ch === '\t') out += tabs ? '→\t' : ch
    else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        out += lineBreaks ? '␍¶\n' : '\r\n'
        i++
      } else out += lineBreaks ? '␍\n' : '\r'
    } else if (ch === '\n') out += lineBreaks ? '¶\n' : ch
    else if (special && SPECIAL.test(ch)) {
      const info = describeSpecial(ch)
      out += info ? `⟨${info.label}⟩` : ch
    } else out += ch
  }
  return out
}

/** Counts of each kind of whitespace and every special character found, with the first line it is on. */
export function whitespaceReport(text) {
  const report = { spaces: 0, tabs: 0, lf: 0, crlf: 0, cr: 0, special: new Map(), trailingLines: [], mixedIndent: 0 }
  let line = 1
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === ' ') report.spaces++
    else if (ch === '\t') report.tabs++
    else if (ch === '\r') {
      if (text[i + 1] === '\n') { report.crlf++; i++ } else report.cr++
      line++
    } else if (ch === '\n') { report.lf++; line++ } else if (SPECIAL.test(ch)) {
      const info = describeSpecial(ch)
      if (!info) continue
      const entry = report.special.get(info.code) || { ...info, count: 0, line }
      entry.count++
      report.special.set(info.code, entry)
    }
  }
  splitLines(text).lines.forEach((l, i) => {
    if (/[ \t\u00A0]$/.test(l)) report.trailingLines.push(i + 1)
    if (/^(?: +\t|\t+ )/.test(l)) report.mixedIndent++
  })
  return report
}

export const whitespaceVisualizer = {
  input: {
    label: 'Text to inspect',
    placeholder: 'Paste text to see its spaces, tabs, line breaks and hidden characters…',
    sample: 'Two  spaces,\ta tab and a trailing space \nA no-break\u00A0space and a zero\u200Bwidth space.\r\nIndented with a tab:\n\tdone',
  },
  options: [
    { key: 'spaces', label: 'Show spaces as ·', type: 'toggle', default: true },
    { key: 'tabs', label: 'Show tabs as →', type: 'toggle', default: true },
    { key: 'lineBreaks', label: 'Show line breaks as ¶ (and ␍ for Windows)', type: 'toggle', default: true },
    { key: 'special', label: 'Name special and invisible characters', type: 'toggle', default: true, help: 'For example ⟨NBSP⟩ for a no-break space or ⟨ZWSP⟩ for a zero-width space.' },
  ],
  monospace: true,
  output: { label: 'Visible whitespace', filename: 'whitespace.txt' },
  run(input, options) {
    const r = whitespaceReport(input)
    const specialTotal = [...r.special.values()].reduce((sum, e) => sum + e.count, 0)
    const stats = [
      { label: 'Spaces', value: formatCount(r.spaces) },
      { label: 'Tabs', value: formatCount(r.tabs) },
      { label: 'Line breaks', value: formatCount(r.lf + r.crlf + r.cr), hint: [r.lf && `${r.lf} LF`, r.crlf && `${r.crlf} CRLF`, r.cr && `${r.cr} CR`].filter(Boolean).join(', ') || undefined },
      { label: 'Special characters', value: formatCount(specialTotal) },
      { label: 'Lines ending in spaces', value: formatCount(r.trailingLines.length), hint: r.trailingLines.length ? `line ${r.trailingLines.slice(0, 5).join(', ')}${r.trailingLines.length > 5 ? '…' : ''}` : undefined },
    ]
    if (r.mixedIndent) stats.push({ label: 'Lines indented with tabs and spaces', value: formatCount(r.mixedIndent) })
    const table = r.special.size
      ? { columns: ['Character', 'Code', 'Shown as', 'Count', 'First on line'], rows: [...r.special.values()].map(e => [e.name, e.code, `⟨${e.label}⟩`, e.count, e.line]) }
      : undefined
    const notes = []
    if (r.crlf && r.lf) notes.push('This text mixes Windows (CRLF) and Unix (LF) line breaks.')
    if ([...r.special.values()].some(e => e.kind === 'bidi')) notes.push('Direction-control characters can make text display in a different order from how it is stored.')
    return { output: visualizeWhitespace(input, options), stats, table, note: notes.join(' ') || undefined }
  },
}
