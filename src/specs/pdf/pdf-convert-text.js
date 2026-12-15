// Reading the text of a PDF with pdf.js: PDF to Text and PDF Word Counter (FileTool specs),
// plus the line and paragraph rebuilding the other text-based tools share. DOM-free.
import { formatCount, plural } from '../text/spec-utils.js'
import { countWords, characterStats, countSentences, formatDuration, DEFAULT_READING_WPM } from '../text/stats.js'
import { openWithPdfjs, plainMessage, NEEDS_PASSWORD_MESSAGE } from './pdf-convert-engines.js'

export const PDF_ACCEPT = '.pdf,application/pdf'

// ── Page ranges ─────────────────────────────────────────────────────────────

/**
 * Page numbers from text like "1-3, 5, 8-" (1-based, sorted, no repeats).
 * Blank means every page. Returns { pages } or { error }.
 */
export function parsePageRange(text, total) {
  const source = String(text ?? '').trim()
  if (!source) return { pages: Array.from({ length: total }, (_, i) => i + 1) }
  const set = new Set()
  for (const raw of source.split(/[,;]+/)) {
    const part = raw.trim()
    if (!part) continue
    const m = part.match(/^(\d*)\s*(?:[-–—]|to)\s*(\d*)$/i) || part.match(/^(\d+)$/)
    if (!m) return { error: `"${part}" is not a page or a range like 2-5.` }
    const from = m[1] === '' ? 1 : Number(m[1])
    const to = m.length > 2 ? (m[2] === '' ? total : Number(m[2])) : from
    if (!from || !to) return { error: 'Pages are numbered from 1.' }
    if (from > to) return { error: `"${part}" goes backwards; write it as ${to}-${from}.` }
    for (let p = from; p <= Math.min(to, total); p++) set.add(p)
  }
  if (!set.size) return { error: `This PDF has ${plural(total, 'page')}; none of those pages exist.` }
  return { pages: [...set].sort((a, b) => a - b) }
}

// ── Lines and paragraphs ────────────────────────────────────────────────────

/**
 * Lines from pdf.js text items (in the order the page draws them). pdf.js marks line ends
 * with hasEOL and puts spaces between words, so a line is the items up to a line end.
 * Each line: { text, x, y, size, right } in PDF units (y grows upwards).
 */
export function itemsToLines(items) {
  const lines = []
  let current = null
  for (const item of items || []) {
    if (!item || typeof item.str !== 'string') continue
    const t = item.transform || [1, 0, 0, 1, 0, 0]
    const size = Math.hypot(t[2], t[3]) || item.height || 0
    // pdf.js marks no line end where the text goes into a drawing (a form XObject) or comes back
    // from one, so level text clearly on another line starts a new line here.
    if (current && current.text.trim() && item.str.trim() && !t[1] && !t[2] && Math.abs(t[5] - current.y) > Math.max(size, current.size) * 0.5) {
      lines.push(current)
      current = null
    }
    if (!current) current = { text: '', x: t[4], y: t[5], size: 0, right: t[4] }
    current.text += item.str
    if (item.str.trim()) {
      if (size > current.size) current.size = size
      current.right = Math.max(current.right, t[4] + (item.width || 0))
      if (current.text.trim() === item.str.trim()) { current.x = t[4]; current.y = t[5] }
    }
    if (item.hasEOL) { lines.push(current); current = null }
  }
  if (current) lines.push(current)
  return lines.map(l => ({ ...l, text: l.text.replace(/\s+$/u, '') }))
}

export const BULLET = /^\s*(?:[•●▪◦‣\-–—*]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/iu

/**
 * The usual distance between lines of the same size. The lower quarter is used, not the middle:
 * in short texts paragraph gaps can be as common as line gaps, and must not count as normal.
 */
function typicalGap(real) {
  const gaps = []
  for (let i = 1; i < real.length; i++) {
    const gap = real[i - 1].y - real[i].y
    if (gap > 0 && Math.abs(real[i].size - real[i - 1].size) < 0.5) gaps.push(gap)
  }
  gaps.sort((a, b) => a - b)
  // With fewer than three gaps there is too little to learn the spacing from; the text size decides.
  return gaps.length >= 3 ? gaps[Math.floor((gaps.length - 1) * 0.25)] : 0
}

/** True when the space above `line` is more than a normal line gap (or the text jumps up, e.g. to a new column). */
function isBigGap(prev, line, typical) {
  const gap = prev.y - line.y
  const size = Math.max(prev.size, line.size) || 12
  return gap <= 0 || (typical ? gap > typical * 1.45 : gap > size * 1.9)
}

/**
 * Groups lines (with text) into paragraphs: a new paragraph starts after a larger gap, at a
 * bullet, after a short line that ends a sentence, or when the text size changes.
 * Returns arrays of lines.
 */
export function groupParagraphs(lines) {
  const real = lines.filter(l => l.text.trim())
  if (!real.length) return []
  const typical = typicalGap(real)
  const widest = Math.max(...real.map(l => l.right - l.x))
  const groups = [[real[0]]]
  for (let i = 1; i < real.length; i++) {
    const prev = real[i - 1]
    const line = real[i]
    const bigGap = isBigGap(prev, line, typical)
    const sizeChange = prev.size && line.size && Math.abs(prev.size - line.size) > Math.max(1, prev.size * 0.15)
    const shortEnd = prev.right - prev.x < widest * 0.7 && /[.!?:;。！？]["'”’)]*$/u.test(prev.text.trim())
    if (bigGap || sizeChange || shortEnd || BULLET.test(line.text)) groups.push([line])
    else groups[groups.length - 1].push(line)
  }
  return groups
}

/** True when a line ends with a word split by a hyphen that the next line finishes. */
export const joinsHyphen = (text, next) => /\p{L}-$/u.test(text) && /^\p{Ll}/u.test(next)

/** Joins lines into paragraph texts, rejoining words split with a hyphen at a line end. */
export function linesToParagraphs(lines) {
  return groupParagraphs(lines).map(group => {
    let text = group[0].text.trim()
    for (const line of group.slice(1)) {
      const next = line.text.trim()
      if (joinsHyphen(text, next)) text = text.slice(0, -1) + next
      else text += (/\s$/u.test(text) ? '' : ' ') + next
    }
    return text
  })
}

/**
 * The text of one page: its lines as they are (a blank line where the page leaves a gap),
 * or joined into paragraphs.
 */
export function pageText(lines, layout = 'lines') {
  if (layout === 'paragraphs') return linesToParagraphs(lines).join('\n\n')
  const real = lines.filter(l => l.text.trim())
  const typical = typicalGap(real)
  const out = []
  real.forEach((line, i) => {
    if (i > 0 && isBigGap(real[i - 1], line, typical)) out.push('')
    out.push(line.text)
  })
  return out.join('\n').trim()
}

/**
 * Reads the text of the chosen pages with pdf.js.
 * Returns { total, pages: [{ number, lines }] }.
 */
export async function readPdfText(bytes, { pages, signal, progress } = {}) {
  const doc = await openWithPdfjs(bytes)
  try {
    const numbers = pages || Array.from({ length: doc.numPages }, (_, i) => i + 1)
    const out = []
    for (let i = 0; i < numbers.length; i++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
      progress?.(i / numbers.length, `Reading page ${numbers[i]} of ${doc.numPages}`)
      const page = await doc.getPage(numbers[i])
      const content = await page.getTextContent()
      out.push({ number: numbers[i], lines: itemsToLines(content.items) })
      page.cleanup()
    }
    return { total: doc.numPages, pages: out }
  } finally {
    await doc.destroy()
  }
}

/** Opens the PDF just to learn its page count, then resolves the page range against it. */
async function pagesFor(bytes, range) {
  if (!String(range ?? '').trim()) return { pages: undefined }
  const doc = await openWithPdfjs(bytes)
  const total = doc.numPages
  await doc.destroy()
  return parsePageRange(range, total)
}

const baseName = name => String(name || 'document').replace(/\.pdf$/i, '') || 'document'

const SEPARATORS = {
  blank: { label: 'A blank line', join: (parts) => parts.map(p => p.text).join('\n\n') },
  marker: { label: 'A line saying "Page 2"', join: (parts) => parts.map(p => `--- Page ${p.number} ---\n\n${p.text}`).join('\n\n') },
  formfeed: { label: 'A page break character (form feed)', join: (parts) => parts.map(p => p.text).join('\n\f') },
  none: { label: 'Nothing (one continuous text)', join: (parts) => parts.map(p => p.text).filter(Boolean).join('\n') },
}

// These tools ask for no password, so a protected file gets the message that says how to go on.
const failure = error => (error?.name === 'AbortError' ? {} : { error: error?.reason === 'password' ? NEEDS_PASSWORD_MESSAGE : plainMessage(error, 'This PDF could not be read. It may be damaged.') })

const NO_TEXT_NOTE = (pages) => `${pages.length === 1 ? `Page ${pages[0]} has` : `Pages ${pages.join(', ')} have`} no text to copy (probably scanned or pictures of text). This tool does not do OCR.`

export const pdfToText = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to get its text',
  actionLabel: 'Get text',
  options: [
    {
      key: 'layout', label: 'Line breaks', type: 'select', default: 'paragraphs', choices: [
        { value: 'paragraphs', label: 'Join lines into paragraphs' },
        { value: 'lines', label: 'Keep every line as in the PDF' },
      ],
    },
    { key: 'separator', label: 'Between pages', type: 'select', default: 'marker', choices: Object.entries(SEPARATORS).map(([value, s]) => ({ value, label: s.label })) },
    { key: 'pages', label: 'Pages', type: 'text', default: '', placeholder: 'All pages, or e.g. 1-3, 5', wide: true },
  ],
  notes: [
    'Text is read in the order the PDF draws it, which is usually reading order. Columns and tables may come out line by line.',
    'Scanned pages hold pictures of text, not text, so they come out empty. Nothing is uploaded.',
  ],
  async run(files, options, { signal, progress } = {}) {
    try {
      const file = files[0]
      const bytes = new Uint8Array(await file.arrayBuffer())
      const range = await pagesFor(bytes, options.pages)
      if (range.error) return { error: range.error }
      const { pages, total } = await readPdfText(bytes, { pages: range.pages, signal, progress })
      const parts = pages.map(p => ({ number: p.number, text: pageText(p.lines, options.layout) }))
      const text = (SEPARATORS[options.separator] || SEPARATORS.blank).join(parts).trim()
      const empty = parts.filter(p => !p.text).map(p => p.number)
      if (empty.length === parts.length) return { error: `No text was found on ${pages.length === total ? 'any page' : 'those pages'}. The PDF is probably scanned or made of pictures of text, and this tool does not do OCR.` }
      // Counts cover the PDF's own text, not the page markers added here.
      const content = parts.map(p => p.text).join('\n\n')
      return {
        text,
        textLabel: 'Text',
        textFilename: `${baseName(file?.name)}.txt`,
        stats: [
          { label: 'Pages read', value: `${formatCount(pages.length)} of ${formatCount(total)}` },
          { label: 'Words', value: formatCount(countWords(content)) },
          { label: 'Characters', value: formatCount(characterStats(content).characters) },
        ],
        note: empty.length ? NO_TEXT_NOTE(empty) : undefined,
      }
    } catch (error) {
      return failure(error)
    }
  },
}

export const pdfWordCounter = {
  accept: PDF_ACCEPT,
  auto: true,
  dropLabel: 'Drop a PDF to count its words',
  options: [
    { key: 'pages', label: 'Pages', type: 'text', default: '', placeholder: 'All pages, or e.g. 1-3, 5', wide: true },
  ],
  notes: [
    'Words are counted the way word processors do: text between spaces, and each Chinese or Japanese character as one word. Words split with a hyphen at the end of a line count once.',
    'Scanned pages hold pictures of text, so they count as empty. Nothing is uploaded.',
  ],
  async run(files, options, { signal, progress } = {}) {
    try {
      const bytes = new Uint8Array(await files[0].arrayBuffer())
      const range = await pagesFor(bytes, options.pages)
      if (range.error) return { error: range.error }
      const { pages, total } = await readPdfText(bytes, { pages: range.pages, signal, progress })
      const rows = []
      let words = 0
      let chars = 0
      let noSpaces = 0
      let sentences = 0
      const empty = []
      for (const p of pages) {
        const text = pageText(p.lines, 'paragraphs')
        const w = countWords(text)
        const c = characterStats(text)
        words += w
        chars += c.characters
        noSpaces += c.withoutSpaces
        sentences += countSentences(text)
        if (!text) empty.push(p.number)
        rows.push([String(p.number), formatCount(w), formatCount(c.characters)])
      }
      return {
        stats: [
          { label: 'Words', value: formatCount(words) },
          { label: 'Characters', value: formatCount(chars) },
          { label: 'Without spaces', value: formatCount(noSpaces) },
          { label: 'Sentences', value: formatCount(sentences) },
          { label: 'Pages counted', value: `${formatCount(pages.length)} of ${formatCount(total)}` },
          { label: 'Words per page', value: formatCount(pages.length ? Math.round(words / pages.length) : 0), hint: 'average' },
          { label: 'Reading time', value: formatDuration(words / DEFAULT_READING_WPM), hint: `at ${DEFAULT_READING_WPM} words a minute` },
        ],
        table: { columns: ['Page', 'Words', 'Characters'], rows },
        note: empty.length ? NO_TEXT_NOTE(empty) : undefined,
      }
    } catch (error) {
      return failure(error)
    }
  },
}
