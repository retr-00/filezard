// Text stamps (FileTool specs): watermark, header and footer, date, and Bates numbers.
//
// Text is drawn with the standard PDF fonts (Helvetica, Times, Courier), which every reader
// has, so no font files are added. They cover Western European letters; other characters
// are replaced by pdfSafe() (from the business group's PDF kit) and the result says which.
// Text is placed on the page as it is displayed, so it reads upright on rotated pages too.
import { StandardFonts, degrees, pushGraphicsState, popGraphicsState, setGraphicsState } from 'pdf-lib'
import { pdfSafe, color as pdfColor } from '../business/pdf-kit.js'
import {
  PDF_ACCEPT, readPdfFile, pdfOutput, pdfFileName, stemOf, guard, formatCount, scopeOptions, scopePages, toPoints,
  pageFrame, toPdfPoint, stopIfAborted, PdfToolError,
} from './pdf-pages-util.js'

export const FONT_CHOICES = [
  { value: 'helvetica', label: 'Helvetica (sans-serif)' },
  { value: 'helvetica-bold', label: 'Helvetica Bold' },
  { value: 'times', label: 'Times (serif)' },
  { value: 'times-bold', label: 'Times Bold' },
  { value: 'courier', label: 'Courier (typewriter)' },
  { value: 'courier-bold', label: 'Courier Bold' },
]
const FONTS = {
  helvetica: StandardFonts.Helvetica, 'helvetica-bold': StandardFonts.HelveticaBold, times: StandardFonts.TimesRoman,
  'times-bold': StandardFonts.TimesRomanBold, courier: StandardFonts.Courier, 'courier-bold': StandardFonts.CourierBold,
}

export const POSITION_CHOICES = [
  { value: 'top-left', label: 'Top left' }, { value: 'top-center', label: 'Top centre' }, { value: 'top-right', label: 'Top right' },
  { value: 'middle-left', label: 'Middle left' }, { value: 'middle-center', label: 'Centre' }, { value: 'middle-right', label: 'Middle right' },
  { value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-center', label: 'Bottom centre' }, { value: 'bottom-right', label: 'Bottom right' },
]

// Approximate cap height and descender of the standard fonts, as a share of the font size.
const CAP = 0.72
const DESCENT = 0.22
const MIN_SIZE = 4

const FONT_NOTE = 'Text uses the built-in PDF fonts, which cover English and Western European letters; other characters are replaced.'

// ── Dates and templates ────────────────────────────────────────────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const DATE_FORMATS = [
  { value: 'long', label: '31 December 2026' },
  { value: 'us-long', label: 'December 31, 2026' },
  { value: 'short', label: '31 Dec 2026' },
  { value: 'iso', label: '2026-12-31' },
  { value: 'dmy', label: '31/12/2026' },
  { value: 'mdy', label: '12/31/2026' },
  { value: 'dmy-dots', label: '31.12.2026' },
]

/** Today's date on this device: { y, m, d } (m from 1). */
export function today(now = new Date()) {
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() }
}

/** "2026-12-31" from a date field -> { y, m, d }, or null. No time zones involved. */
export function parseDateInput(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim())
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const check = new Date(Date.UTC(y, mo - 1, d))
  return check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? { y, m: mo, d } : null
}

export function formatDate({ y, m, d }, format = 'long') {
  const dd = String(d).padStart(2, '0')
  const mm = String(m).padStart(2, '0')
  switch (format) {
    case 'us-long': return `${MONTHS[m - 1]} ${d}, ${y}`
    case 'short': return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`
    case 'iso': return `${y}-${mm}-${dd}`
    case 'dmy': return `${dd}/${mm}/${y}`
    case 'mdy': return `${mm}/${dd}/${y}`
    case 'dmy-dots': return `${dd}.${mm}.${y}`
    default: return `${d} ${MONTHS[m - 1]} ${y}`
  }
}

/** Fills {page}, {pages}, {date} and {file} (any letter case); other text stays as typed. */
export function fillTemplate(template, values) {
  return String(template ?? '').replace(/\{(page|pages|date|file)\}/gi, (match, key) => String(values[key.toLowerCase()] ?? match))
}

/** Bates number: prefix + number padded with zeros + suffix (longer numbers are never cut). */
export function batesLabel(n, { prefix = '', digits = 6, suffix = '' } = {}) {
  return `${prefix}${String(n).padStart(Math.max(1, Math.round(digits) || 1), '0')}${suffix}`
}

/** First and last Bates number of each file when numbering runs on from file to file. */
export function batesRanges(pageCounts, start = 1) {
  let next = Math.max(0, Math.round(start) || 0)
  return pageCounts.map((count) => {
    const range = { first: next, last: next + count - 1 }
    next += count
    return range
  })
}

// ── Placement ──────────────────────────────────────────────────────────────

/**
 * Where a line of text starts (its baseline, measured from the displayed bottom-left corner)
 * so that it sits at `position` with `margin` from the page edges: capitals touch the top
 * margin, descenders touch the bottom one.
 */
export function anchorText(page, position, textWidth, size, margin) {
  const [v, h] = String(position || 'bottom-center').split('-')
  const x = h === 'left' ? margin : h === 'right' ? page.width - margin - textWidth : (page.width - textWidth) / 2
  const y = v === 'top' ? page.height - margin - size * CAP : v === 'bottom' ? margin + size * DESCENT : (page.height - size * CAP) / 2
  return { x, y }
}

/**
 * The widths the left, centre and right texts of one row may take so that none overlaps another.
 * `widths` holds each text's own width ({ left, center, right }, 0 or missing when that slot is
 * empty), `room` the width between the margins and `gap` the space kept between neighbours.
 * A text alone in its row may use the whole row. Otherwise the row is shared: a text narrower
 * than its fair share keeps its width and leaves the rest to the others. The centre text stays
 * centred on the page, so the left and right texts get equal widths on either side of it (a
 * third each when all three are too long). Returns { left, center, right }; the widths of the
 * texts that are drawn, plus the gaps, never add up to more than `room`.
 */
export function rowShares({ left = 0, center = 0, right = 0 } = {}, room, gap = 0) {
  const present = [left, center, right].filter(w => w > 0).length
  if (present <= 1) return { left: room, center: room, right: room }
  if (!(center > 0)) {
    const space = Math.max(0, room - gap)
    const fair = space / 2
    if (left <= fair) return { left, center: 0, right: space - left }
    if (right <= fair) return { left: space - right, center: 0, right }
    return { left: fair, center: 0, right: fair }
  }
  const space = Math.max(0, room - 2 * gap)
  const fair = space / 3
  const side = Math.max(left, right)
  if (center <= fair) {
    const s = (space - center) / 2
    return { left: s, center, right: s }
  }
  if (side <= fair) return { left: side, center: space - 2 * side, right: side }
  return { left: fair, center: fair, right: fair }
}

/**
 * The width each line may take: lines at the same height (top, middle or bottom) share their
 * row as rowShares() says. lines: [{ position, width }]. With no room between the margins
 * nothing is limited.
 */
export function lineLimits(lines, room, gap) {
  if (!(room > 0)) return lines.map(() => Infinity)
  const rows = new Map()
  const slotOf = (position) => {
    const [v, h] = String(position || 'bottom-center').split('-')
    return { row: v, slot: h === 'left' || h === 'right' ? h : 'center' }
  }
  for (const line of lines) {
    const { row, slot } = slotOf(line.position)
    const widths = rows.get(row) || {}
    widths[slot] = Math.max(widths[slot] || 0, line.width)
    rows.set(row, widths)
  }
  const shares = new Map([...rows].map(([row, widths]) => [row, rowShares(widths, room, gap)]))
  return lines.map((line) => {
    const { row, slot } = slotOf(line.position)
    return shares.get(row)[slot]
  })
}

const ELLIPSIS = '…'

/**
 * Fits a line of text into `limit` points: smaller type when it is too wide, down to the
 * smallest size. With cut, text still too wide at that size is shortened to end in an ellipsis
 * (or dropped when not even that fits). Returns { text, size, width, cut }.
 */
export function fitText(font, text, size, limit, { cut = false } = {}) {
  let width = font.widthOfTextAtSize(text, size)
  if (!(width > limit)) return { text, size, width, cut: false }
  const smaller = Math.max(MIN_SIZE, (size * limit) / width)
  width = font.widthOfTextAtSize(text, smaller)
  if (!cut || width <= limit + 1e-6) return { text, size: smaller, width, cut: false }
  const measure = n => font.widthOfTextAtSize(`${text.slice(0, n).trimEnd()}${ELLIPSIS}`, MIN_SIZE)
  // The longest start of the text that fits with the ellipsis (widths only grow with n).
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measure(mid) <= limit) lo = mid
    else hi = mid - 1
  }
  const short = measure(lo) <= limit ? `${text.slice(0, lo).trimEnd()}${ELLIPSIS}` : ''
  return { text: short, size: MIN_SIZE, width: font.widthOfTextAtSize(short, MIN_SIZE), cut: true }
}

/**
 * Centres of watermark copies: one in the middle, or a staggered grid along the text
 * direction that covers the whole page. Points are in display coordinates.
 */
export function watermarkCentres(page, { tile, angle, textWidth, size }) {
  const cx = page.width / 2
  const cy = page.height / 2
  if (!tile) return [{ x: cx, y: cy }]
  const a = (angle * Math.PI) / 180
  const u = [Math.cos(a), Math.sin(a)]
  const v = [-Math.sin(a), Math.cos(a)]
  let along = textWidth + size * 2
  let across = size * 3
  const reach = Math.hypot(page.width, page.height) / 2 + textWidth / 2 + size
  // Keep the number of copies reasonable for tiny text on huge pages.
  while ((2 * reach / along + 1) * (2 * reach / across + 1) > 600) { along *= 1.25; across *= 1.25 }
  const out = []
  const rows = Math.ceil(reach / across)
  const cols = Math.ceil(reach / along) + 1
  for (let j = -rows; j <= rows; j++) {
    const shift = (j % 2 ? 0.5 : 0) * along
    for (let i = -cols; i <= cols; i++) {
      const s = i * along + shift
      const t = j * across
      const x = cx + s * u[0] + t * v[0]
      const y = cy + s * u[1] + t * v[1]
      if (Math.hypot(x - cx, y - cy) <= reach) out.push({ x, y })
    }
  }
  return out
}

// ── Drawing ────────────────────────────────────────────────────────────────

const styleOptions = ({ font = 'helvetica', size = 10, color = '#000000', margin = 12, sizeMax = 144 } = {}) => [
  { key: 'font', label: 'Font', type: 'select', default: font, choices: FONT_CHOICES },
  { key: 'size', label: 'Text size', type: 'number', default: size, min: MIN_SIZE, max: sizeMax, step: 1, unit: 'pt' },
  { key: 'color', label: 'Text colour', type: 'color', default: color },
  ...(margin === null ? [] : [{ key: 'margin', label: 'Distance from the edge', type: 'number', default: margin, min: 0, max: 200, step: 1, unit: 'mm' }]),
]

/** Text helpers for one document: the chosen font, pdfSafe cleaning and drawing upright. */
async function createWriter(doc, options) {
  const font = await doc.embedFont(FONTS[options.font] || StandardFonts.Helvetica)
  const color = pdfColor(options.color, '#000000')
  const replaced = new Set()
  const clean = (text) => {
    const out = pdfSafe(String(text ?? '').replace(/\s*\n\s*/g, ' '))
    for (const ch of out.replaced) replaced.add(ch)
    return out.text
  }
  /** Draws text starting at display point (x, y), turned `angle` degrees counter-clockwise. */
  const draw = (page, frame, text, { x, y, size, angle = 0 }) => {
    const p = toPdfPoint(frame, x, y)
    page.drawText(text, { x: p.x, y: p.y, size, color, rotate: degrees(frame.rotation + angle) })
  }
  return { font, clean, draw, replaced }
}

/** Starts drawing on a page: picks the font once and, below full opacity, one shared graphics state. */
function beginPage(page, writer, gsRef) {
  page.setFont(writer.font)
  if (gsRef) page.pushOperators(pushGraphicsState(), setGraphicsState(page.node.newExtGState('GS', gsRef)))
}

const endPage = (page, gsRef) => { if (gsRef) page.pushOperators(popGraphicsState()) }

function replacedNote(writer) {
  if (!writer.replaced.size) return ''
  const list = [...writer.replaced].slice(0, 12).join(' ')
  return `Some characters are not in the built-in PDF fonts and were replaced: ${list}.`
}

/**
 * Stamps lines of text at corner and edge positions. linesFor(index, number, frame) returns
 * [{ text, position }] for a page (number counts the stamped pages from options.startNumber).
 * Lines on the same row share its width (see rowShares); a line alone in its row may use the
 * whole width between the margins. Too-wide lines get smaller type, and with `cut` a line still
 * too wide at the smallest size is shortened (counted in `shortened`).
 */
async function stampLines(doc, pages, options, linesFor, { signal, cut = false } = {}) {
  const writer = await createWriter(doc, options)
  const all = doc.getPages()
  const margin = toPoints(options.margin, 'mm')
  let stamped = 0
  let shortened = 0
  pages.forEach((index, n) => {
    stopIfAborted(signal)
    const page = all[index]
    const frame = pageFrame(page)
    const display = { width: frame.displayWidth, height: frame.displayHeight }
    const lines = linesFor(index, n, frame).map(line => ({ ...line, text: writer.clean(line.text) })).filter(line => line.text.trim())
    if (!lines.length) return
    const room = display.width - 2 * margin
    const limits = lineLimits(lines.map(line => ({ position: line.position, width: writer.font.widthOfTextAtSize(line.text, options.size) })), room, Math.min(options.size, room / 10))
    beginPage(page, writer)
    lines.forEach((line, i) => {
      const fitted = fitText(writer.font, line.text, options.size, limits[i], { cut })
      if (fitted.cut) shortened++
      if (!fitted.text) return
      writer.draw(page, frame, fitted.text, { ...anchorText(display, line.position, fitted.width, fitted.size, margin), size: fitted.size })
    })
    stamped++
  })
  return { writer, stamped, shortened }
}

// ── Watermark ──────────────────────────────────────────────────────────────

export const watermarkPdf = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to watermark',
  actionLabel: 'Add watermark',
  options: [
    { key: 'text', label: 'Watermark text', type: 'text', default: 'CONFIDENTIAL', wide: true, placeholder: 'e.g. DRAFT' },
    ...styleOptions({ font: 'helvetica-bold', size: 60, color: '#9ca3af', margin: null, sizeMax: 400 }),
    { key: 'opacity', label: 'Opacity', type: 'range', default: 30, min: 5, max: 100, step: 5, unit: '%' },
    {
      key: 'angle', label: 'Direction', type: 'select', default: 45,
      choices: [
        { value: 45, label: 'Diagonal, rising' },
        { value: -45, label: 'Diagonal, falling' },
        { value: 0, label: 'Across' },
        { value: 90, label: 'Upwards' },
      ],
    },
    {
      key: 'layout', label: 'Placement', type: 'select', default: 'center',
      choices: [{ value: 'center', label: 'Once, in the middle' }, { value: 'tile', label: 'Repeated across the page' }],
    },
    { key: 'fit', label: 'Shrink long text to fit the page', type: 'toggle', default: true, show: v => v.layout !== 'tile' },
    ...scopeOptions({ label: 'Pages' }),
  ],
  notes: [
    'The watermark is drawn on top of the page at the opacity you choose: below 100% the content under it shows through, at 100% the text covers it. It is part of the page, but someone with a PDF editor could still remove it.',
    FONT_NOTE,
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      if (!String(options.text || '').trim()) return { error: 'Type the watermark text.' }
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const all = doc.getPages()
      const chosen = scopePages(options.scope, options.pageList, all.length)
      if (chosen.error) return { error: chosen.error }
      const writer = await createWriter(doc, options)
      const text = writer.clean(options.text)
      // Characters the fonts lack come back as "?": text made only of those would stamp "??".
      if (!text.replace(/\?/g, '').trim() && !String(options.text).includes('?')) {
        return { error: 'None of the watermark’s characters can be printed with the built-in PDF fonts.' }
      }
      const alpha = Math.min(1, Math.max(0.01, (Number(options.opacity) || 30) / 100))
      const gsRef = alpha < 1 ? doc.context.register(doc.context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha })) : null
      const angle = Number(options.angle) || 0
      const a = (angle * Math.PI) / 180
      for (const index of chosen.pages) {
        stopIfAborted(signal)
        const page = all[index]
        const frame = pageFrame(page)
        const display = { width: frame.displayWidth, height: frame.displayHeight }
        let size = options.size
        let width = writer.font.widthOfTextAtSize(text, size)
        if (options.layout !== 'tile' && options.fit !== false) {
          const boxW = width * Math.abs(Math.cos(a)) + size * Math.abs(Math.sin(a))
          const boxH = width * Math.abs(Math.sin(a)) + size * Math.abs(Math.cos(a))
          const k = Math.min(1, (display.width * 0.9) / boxW, (display.height * 0.9) / boxH)
          size = Math.max(MIN_SIZE, size * k)
          width = writer.font.widthOfTextAtSize(text, size)
        }
        beginPage(page, writer, gsRef)
        // From the centre of the text back to where its baseline starts, turned with the text.
        const back = { x: (width / 2) * Math.cos(a) - size * 0.36 * Math.sin(a), y: (width / 2) * Math.sin(a) + size * 0.36 * Math.cos(a) }
        for (const c of watermarkCentres(display, { tile: options.layout === 'tile', angle, textWidth: width, size })) {
          writer.draw(page, frame, text, { x: c.x - back.x, y: c.y - back.y, size, angle })
        }
        endPage(page, gsRef)
      }
      progress?.(0.7, 'Saving')
      const data = await doc.save()
      return {
        outputs: [pdfOutput(pdfFileName(name, 'watermarked'), data)],
        stats: [{ label: 'Pages watermarked', value: formatCount(chosen.pages.length) }],
        note: replacedNote(writer) || undefined,
      }
    })
  },
}

// ── Header and footer ──────────────────────────────────────────────────────

const SLOTS = [
  ['headerLeft', 'top-left'], ['headerCenter', 'top-center'], ['headerRight', 'top-right'],
  ['footerLeft', 'bottom-left'], ['footerCenter', 'bottom-center'], ['footerRight', 'bottom-right'],
]

const SHORTENED_NOTE = 'Some header or footer text did not fit in its part of the line, even in the smallest type, so it was cut short and ends in “…”. Use shorter text, or put less text on the same line.'

export const headerFooter = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to add a header and footer to',
  actionLabel: 'Add header and footer',
  // Three columns: the left, centre and right texts of the header, then of the footer, side by side.
  columns: 3,
  options: [
    { key: 'headerLeft', label: 'Header, left', type: 'text', default: '', placeholder: 'e.g. {file}' },
    { key: 'headerCenter', label: 'Header, centre', type: 'text', default: '' },
    { key: 'headerRight', label: 'Header, right', type: 'text', default: '', placeholder: 'e.g. {date}' },
    { key: 'footerLeft', label: 'Footer, left', type: 'text', default: '' },
    { key: 'footerCenter', label: 'Footer, centre', type: 'text', default: 'Page {page} of {pages}' },
    { key: 'footerRight', label: 'Footer, right', type: 'text', default: '' },
    ...styleOptions({ size: 10, color: '#374151', margin: 12, sizeMax: 72 }),
    { key: 'startNumber', label: 'First page number', type: 'number', default: 1, min: 0, max: 100000000, step: 1, help: 'What {page} shows on the first page that gets a header or footer.' },
    { key: 'dateFormat', label: 'Style of {date}', type: 'select', default: 'long', choices: DATE_FORMATS },
    ...scopeOptions({ label: 'Pages', scopes: ['all', 'skip-first', 'odd', 'even', 'custom'] }),
  ],
  notes: [
    'Placeholders: {page} is the page number, {pages} the last page number (with numbering from 1, the number of pages that get a header or footer), {date} today’s date and {file} the file name.',
    'Texts on the same line share it: when they are too long to fit side by side, they are set in smaller type.',
    FONT_NOTE,
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      if (!SLOTS.some(([key]) => String(options[key] || '').trim())) return { error: 'Type some text for the header or footer.' }
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const chosen = scopePages(options.scope, options.pageList, doc.getPageCount())
      if (chosen.error) return { error: chosen.error }
      const start = Math.round(Number(options.startNumber) || 0)
      const values = { pages: start + chosen.pages.length - 1, date: formatDate(today(), options.dateFormat), file: stemOf(name) }
      const { writer, shortened } = await stampLines(doc, chosen.pages, options, (index, n) => SLOTS.map(([key, position]) => ({
        text: fillTemplate(options[key], { ...values, page: start + n }), position,
      })), { signal, cut: true })
      progress?.(0.7, 'Saving')
      const data = await doc.save()
      const notes = [replacedNote(writer), shortened ? SHORTENED_NOTE : ''].filter(Boolean)
      return {
        outputs: [pdfOutput(pdfFileName(name, 'header-footer'), data)],
        stats: [{ label: 'Pages stamped', value: formatCount(chosen.pages.length) }],
        note: notes.join(' ') || undefined,
      }
    })
  },
}

// ── Date ───────────────────────────────────────────────────────────────────

export const addDate = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to add a date to',
  actionLabel: 'Add date',
  options: [
    { key: 'date', label: 'Date', type: 'date', default: '', help: 'Leave empty to use today’s date.' },
    { key: 'format', label: 'Date style', type: 'select', default: 'long', choices: DATE_FORMATS },
    { key: 'prefix', label: 'Text before the date', type: 'text', default: 'Date: ', placeholder: 'e.g. Received: ' },
    { key: 'position', label: 'Position', type: 'select', default: 'top-right', choices: POSITION_CHOICES },
    ...styleOptions({ size: 11, color: '#111827', margin: 12, sizeMax: 72 }),
    ...scopeOptions({ label: 'Pages', scopes: ['all', 'first', 'last', 'custom'] }),
  ],
  notes: [FONT_NOTE],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      const typed = String(options.date || '').trim()
      const date = typed ? parseDateInput(typed) : today()
      if (!date) return { error: 'That date is not valid.' }
      progress?.(0.1, 'Reading the PDF')
      const { doc, name } = await readPdfFile(files[0])
      const chosen = scopePages(options.scope, options.pageList, doc.getPageCount())
      if (chosen.error) return { error: chosen.error }
      const text = `${options.prefix ?? ''}${formatDate(date, options.format)}`
      const { writer } = await stampLines(doc, chosen.pages, options, () => [{ text, position: options.position }], { signal })
      progress?.(0.7, 'Saving')
      const data = await doc.save()
      return {
        outputs: [pdfOutput(pdfFileName(name, 'dated'), data)],
        stats: [
          { label: 'Pages stamped', value: formatCount(chosen.pages.length) },
          { label: 'Text', value: writer.clean(text) },
        ],
        note: replacedNote(writer) || undefined,
      }
    })
  },
}

// ── Bates numbering ────────────────────────────────────────────────────────

export const batesNumbering = {
  accept: PDF_ACCEPT,
  multiple: true,
  ordered: true,
  dropLabel: 'Drop the PDFs to number, in order',
  actionLabel: 'Add Bates numbers',
  zipName: 'bates-numbered.zip',
  options: [
    { key: 'prefix', label: 'Prefix', type: 'text', default: 'ABC', placeholder: 'e.g. SMITH-' },
    { key: 'suffix', label: 'Suffix', type: 'text', default: '' },
    { key: 'start', label: 'Start number', type: 'number', default: 1, min: 0, max: 999999999999, step: 1 },
    { key: 'digits', label: 'Digits', type: 'number', default: 6, min: 1, max: 12, step: 1, help: 'Numbers are padded with zeros: 6 digits gives 000001.' },
    { key: 'position', label: 'Position', type: 'select', default: 'bottom-right', choices: POSITION_CHOICES },
    ...styleOptions({ font: 'helvetica-bold', size: 10, color: '#000000', margin: 10, sizeMax: 48 }),
    { key: 'rename', label: 'Name each file after its numbers', type: 'toggle', default: false, help: 'For example ABC000001-ABC000012.pdf' },
  ],
  notes: [
    'Numbers run on from one file to the next, in the order of the list; move files up or down to change it. Every page gets a number.',
    FONT_NOTE,
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      if (!files.length) return { error: 'Add at least one PDF.' }
      const docs = []
      for (let i = 0; i < files.length; i++) {
        stopIfAborted(signal)
        progress?.((i / files.length) * 0.3, `Reading ${files[i].name}`)
        docs.push(await readPdfFile(files[i]))
      }
      const ranges = batesRanges(docs.map(d => d.doc.getPageCount()), options.start)
      const label = n => batesLabel(n, options)
      const outputs = []
      const rows = []
      let writer = null
      for (let i = 0; i < docs.length; i++) {
        stopIfAborted(signal)
        progress?.(0.3 + (i / docs.length) * 0.7, `Numbering ${docs[i].name}`)
        const { doc, name } = docs[i]
        const pages = Array.from({ length: doc.getPageCount() }, (_, k) => k)
        const result = await stampLines(doc, pages, options, index => [{ text: label(ranges[i].first + index), position: options.position }], { signal })
        writer ||= result.writer
        for (const ch of result.writer.replaced) writer.replaced.add(ch)
        // The log and file names show the numbers exactly as printed on the pages.
        const first = writer.clean(label(ranges[i].first))
        const last = writer.clean(label(ranges[i].last))
        const fileName = options.rename ? `${stemOf(`${first}-${last}`)}.pdf` : pdfFileName(name, 'bates')
        outputs.push(pdfOutput(fileName, await doc.save()))
        rows.push([name, pages.length, first, last])
      }
      if (!writer) throw new PdfToolError('No pages were numbered.')
      const csvCell = cell => (/[",\n]/.test(String(cell)) ? `"${String(cell).replace(/"/g, '""')}"` : String(cell))
      const csv = [['File', 'Pages', 'First number', 'Last number'], ...rows].map(row => row.map(csvCell).join(',')).join('\n')
      return {
        outputs,
        stats: [
          { label: 'Files', value: formatCount(docs.length) },
          { label: 'Pages numbered', value: formatCount(ranges[ranges.length - 1].last - ranges[0].first + 1) },
          { label: 'Numbers', value: `${writer.clean(label(ranges[0].first))} – ${writer.clean(label(ranges[ranges.length - 1].last))}` },
        ],
        table: { columns: ['File', 'Pages', 'First number', 'Last number'], rows: rows.map(([file, count, first, last]) => [file, formatCount(count), first, last]) },
        text: csv,
        textLabel: 'Numbering log (CSV)',
        textFilename: 'bates-log.csv',
        note: replacedNote(writer) || undefined,
      }
    })
  },
}
