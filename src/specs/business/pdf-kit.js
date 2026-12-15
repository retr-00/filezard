// Shared PDF helpers for the business documents, résumé and cover letter (pdf-lib, DOM-free).
//
// The PDFs use the standard PDF fonts (Helvetica, Times), which every viewer has, so
// the files are small and the text stays selectable. Those fonts only cover the
// Windows-1252 ("WinAnsi") characters: Western European letters and common symbols.
// pdfSafe() turns anything else into the closest printable text ("ł" → "l",
// "→" → "->") or "?", and reports what it changed so the page can say so.
import { StandardFonts, rgb } from 'pdf-lib'
import { jpegForPdf } from '../pdf/pdf-pages-jpeg.js'

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

/** Code points the standard fonts can print (pdf-lib's WinAnsi encoding, minus the soft hyphen). */
export const WIN_ANSI = new Set([
  ...range(0x20, 0x7e), ...range(0xa0, 0xff),
  0x152, 0x153, 0x160, 0x161, 0x178, 0x17d, 0x17e, 0x192, 0x2c6, 0x2dc, 0x2013, 0x2014, 0x2018, 0x2019, 0x201a,
  0x201c, 0x201d, 0x201e, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122,
])
WIN_ANSI.delete(0xad)

// Layout characters with an exact printable equivalent: changed without a warning.
const SILENT = new Map([
  [0x09, '    '], [0x0d, ''], [0x2028, ' '], [0x2029, ' '], [0xad, ''],
  [0x200b, ''], [0x200c, ''], [0x200d, ''], [0x2060, ''], [0xfeff, ''],
  [0x200e, ''], [0x200f, ''], [0x202a, ''], [0x202b, ''], [0x202c, ''], [0x202d, ''], [0x202e, ''],
  [0x2066, ''], [0x2067, ''], [0x2068, ''], [0x2069, ''],
  [0x2002, ' '], [0x2003, ' '], [0x2004, ' '], [0x2005, ' '], [0x2006, ' '], [0x2008, ' '], [0x2009, ' '], [0x200a, ' '],
  [0x2007, '\u00A0'], [0x202f, '\u00A0'], [0x205f, ' '], [0x3000, ' '],
  [0x2212, '-'], [0x2010, '-'], [0x2011, '-'], [0x2012, '–'], [0x2015, '—'],
])

// Characters printed as a close equivalent (reported as changed).
const APPROX = new Map([
  ['ł', 'l'], ['Ł', 'L'], ['đ', 'd'], ['Đ', 'D'], ['ħ', 'h'], ['Ħ', 'H'], ['ı', 'i'],
  ['ŧ', 't'], ['Ŧ', 'T'], ['ŀ', 'l'], ['Ŀ', 'L'], ['ĸ', 'k'], ['ſ', 's'], ['ə', 'e'],
  ['Ə', 'E'], ['ŋ', 'n'], ['Ŋ', 'N'],
  ['←', '<-'], ['→', '->'], ['↔', '<->'], ['⇒', '=>'], ['≤', '<='], ['≥', '>='],
  ['≠', '!='], ['≈', '~'], ['′', "'"], ['″', '"'], ['⁃', '-'], ['∙', '·'],
  ['●', '•'], ['▪', '•'], ['◦', '•'], ['‣', '•'], ['✓', 'v'], ['✔', 'v'],
  ['✕', 'x'], ['✗', 'x'], ['№', 'No.'], ['℅', 'c/o'], ['₹', 'Rs'], ['⅓', '1/3'], ['⅔', '2/3'],
])

// Marks that change the character before them (accents, skin tones, variation selectors, tags).
const isModifier = cp => (cp >= 0x300 && cp <= 0x36f) || (cp >= 0x1f3fb && cp <= 0x1f3ff) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0020 && cp <= 0xe007f) || /\p{M}/u.test(String.fromCodePoint(cp))

/**
 * Makes text printable with the standard fonts. Line breaks are kept.
 * Returns { text, replaced } where replaced is the set of characters that could not
 * be printed as typed (accents dropped, symbols approximated or shown as "?").
 */
export function pdfSafe(input) {
  const text = String(input ?? '').normalize('NFC')
  const replaced = new Set()
  let out = ''
  let joined = false
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    const afterJoiner = joined
    joined = cp === 0x200d
    if (cp === 0x0a) { out += '\n'; continue }
    if (WIN_ANSI.has(cp)) { out += ch; continue }
    if (SILENT.has(cp)) { out += SILENT.get(cp); continue }
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) continue
    if (isModifier(cp)) continue
    if (APPROX.has(ch)) { out += APPROX.get(ch); replaced.add(ch); continue }
    const base = ch.normalize('NFD').replace(/\p{M}/gu, '')
    if (base && base !== ch && [...base].every(c => WIN_ANSI.has(c.codePointAt(0)))) { out += base; replaced.add(ch); continue }
    // An emoji joined to the one before (a family, a flag) is one picture: one "?".
    if (!afterJoiner) out += '?'
    replaced.add(ch)
  }
  return { text: out, replaced }
}

/** True when the text prints exactly as typed (apart from spacing characters). */
export const printsExactly = text => pdfSafe(text).replaced.size === 0

/**
 * Slack when comparing widths, in points. A width that went through arithmetic can come
 * back a hair smaller ((w + 10) - 10 < w for some w), and text exactly as wide as its box
 * must still fit: without this the last digit of an amount dropped to a second line.
 */
export const FIT = 1e-6

/**
 * Breaks text into lines no wider than maxWidth. Line breaks in the text start new
 * lines (blank lines are kept); a word wider than the line is split between letters.
 * measure(text) returns the width of a piece of text.
 */
export function wrapText(text, maxWidth, measure) {
  const limit = maxWidth + FIT
  const lines = []
  for (const paragraph of String(text ?? '').split('\n')) {
    const words = paragraph.split(' ').filter(Boolean)
    if (!words.length) { lines.push(''); continue }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= limit) { line = candidate; continue }
      if (line) lines.push(line)
      if (measure(word) <= limit) { line = word; continue }
      let chunk = ''
      for (const ch of word) {
        if (chunk && measure(chunk + ch) > limit) { lines.push(chunk); chunk = ch } else chunk += ch
      }
      line = chunk
    }
    lines.push(line)
  }
  return lines
}

/**
 * Keeps at most `max` lines, ending the last kept one with "…" when some were cut.
 * Without fits, the last word of that line makes room for the "…". fits(text) (optional)
 * says whether a line fits its box: the word then goes only when the "…" needs the room,
 * and letters are taken off a line that is one long word, so the "…" never prints past the edge.
 */
export function clampLines(lines, max, fits) {
  if (lines.length <= max) return { lines, cut: false }
  const kept = lines.slice(0, max)
  const whole = kept[max - 1]
  const last = [...(fits && fits(`${whole}…`) ? whole : whole.replace(/\s+\S*$/, '') || whole)]
  if (fits) while (last.length > 1 && !fits(`${last.join('')}…`)) last.pop()
  kept[max - 1] = `${last.join('')}…`
  return { lines: kept, cut: true }
}

// ── Fonts, colours and pages ─────────────────────────────────────────────────────

export const PAGE_SIZES = { A4: [595.28, 841.89], Letter: [612, 792] }

/** Regular, bold, italic and bold italic of a standard font family. */
export async function embedFonts(pdf, family = 'helvetica') {
  const names = family === 'times'
    ? [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic]
    : [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique]
  const [regular, bold, italic, boldItalic] = await Promise.all(names.map(name => pdf.embedFont(name)))
  return { regular, bold, italic, boldItalic }
}

function channels(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Relative luminance (0 black … 1 white) of a #rrggbb colour. */
export function luminance(hex) {
  const c = channels(hex)
  if (!c) return 0
  const lin = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
}

/** pdf-lib colour for #rrggbb (fallback for anything else). */
export function color(hex, fallback = '#2b579a') {
  const c = channels(hex) || channels(fallback)
  return rgb(c[0] / 255, c[1] / 255, c[2] / 255)
}

/**
 * The accent colours a page uses: `accent` for headings (darkened to near black
 * when the chosen colour is too pale to read on white), `fill` for header bands
 * and `onFill` for text on them (white or black, whichever reads better).
 */
export function accentColors(hex) {
  const safeHex = channels(hex) ? hex : '#2b579a'
  const lum = luminance(safeHex)
  return {
    accent: lum > 0.45 ? color('#1f2937') : color(safeHex),
    fill: color(safeHex),
    onFill: lum > 0.4 ? color('#111111') : color('#ffffff'),
  }
}

export const INK = color('#1f2937')
export const MUTED = color('#6b7280')
export const RULE = color('#d9dde3')

/**
 * Text helpers bound to a font set. Every string goes through pdfSafe, and the
 * characters that had to be replaced are collected in `replaced`.
 */
export function createKit(fonts) {
  const replaced = new Set()
  const clean = text => {
    const out = pdfSafe(text)
    for (const ch of out.replaced) replaced.add(ch)
    return out.text
  }
  const measure = (text, size, font = fonts.regular) => font.widthOfTextAtSize(clean(text).replace(/\n/g, ' '), size)
  const wrap = (text, maxWidth, size, font = fonts.regular) => wrapText(clean(text), maxWidth, s => font.widthOfTextAtSize(s, size))
  /** wrap(), kept to `max` lines: { lines, cut }. When text was left out the last line ends with "…" and still fits. */
  const clamp = (text, maxWidth, max, size, font = fonts.regular) => clampLines(wrap(text, maxWidth, size, font), max, s => font.widthOfTextAtSize(s, size) <= maxWidth + FIT)
  /** Draws one line; x is the left edge, or the right edge for align 'right', or the centre. */
  function draw(page, text, { x, y, size, font = fonts.regular, color: fill = INK, align = 'left' }) {
    const line = clean(text).replace(/\n/g, ' ')
    if (!line) return 0
    const width = font.widthOfTextAtSize(line, size)
    const left = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x
    page.drawText(line, { x: left, y, size, font, color: fill })
    return width
  }
  return { fonts, replaced, clean, measure, wrap, clamp, draw }
}

/**
 * A cursor that flows content down pages. y is the top of the free space (PDF
 * points from the bottom); ensure(h) starts a new page when h does not fit.
 * onNewPage(flow) runs after each new page (to repeat a table header).
 */
export class Flow {
  constructor(pdf, { size = PAGE_SIZES.A4, margin = 48, top = margin, bottom = 56 } = {}) {
    this.pdf = pdf
    this.size = size
    this.margin = margin
    this.topMargin = top
    this.bottomMargin = bottom
    this.onNewPage = null
    this.addPage()
  }

  get left() { return this.margin }
  get right() { return this.size[0] - this.margin }
  get width() { return this.right - this.left }
  get top() { return this.size[1] - this.topMargin }
  get bottom() { return this.bottomMargin }

  addPage() {
    this.page = this.pdf.addPage(this.size)
    this.y = this.top
    if (this.onNewPage) this.onNewPage(this)
  }

  room() { return this.y - this.bottom }

  /** Starts a new page unless `height` fits, or the page is still empty (then it overflows). */
  ensure(height) {
    if (height <= this.room() || this.y >= this.top - 0.5) return false
    this.addPage()
    return true
  }
}

/**
 * Writes "Page 1 of 3" and an optional footer text on every page. The footer wraps onto
 * up to `maxLines` lines, stacked upwards from y (leave that much room under the content).
 * Returns { cut }: true when the footer was too long and ends with "…".
 */
export function stampFooters(pdf, kit, { margin = 48, y = 28, left = '', size = 8, numbers = 'auto', maxLines = 1 } = {}) {
  const pages = pdf.getPages()
  const count = pages.length
  const numbered = numbers === 'always' || (numbers === 'auto' && count > 1)
  const lineHeight = size * 1.25
  let cut = false
  pages.forEach((page, i) => {
    const width = page.getWidth()
    if (String(left ?? '').trim()) {
      const room = width - margin * 2 - (numbered ? 70 : 0)
      const footer = kit.clamp(String(left).trim(), room, maxLines, size)
      cut ||= footer.cut
      footer.lines.forEach((line, j) => {
        kit.draw(page, line, { x: margin, y: y + (footer.lines.length - 1 - j) * lineHeight, size, color: MUTED })
      })
    }
    if (numbered) kit.draw(page, `Page ${i + 1} of ${count}`, { x: width - margin, y, size, color: MUTED, align: 'right' })
  })
  return { cut }
}

/** Decodes a PNG or JPEG data URL and embeds it, or returns null when it cannot be read. */
export async function embedDataImage(pdf, dataUrl) {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl || ''))
  if (!m) return null
  try {
    if (m[1] === 'png') return await pdf.embedPng(m[2])
    // JPEGs go in without their EXIF (GPS, camera) and other metadata segments.
    const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))
    return await pdf.embedJpg(jpegForPdf(bytes))
  } catch {
    return null
  }
}
