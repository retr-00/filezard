// Lays out text, Markdown and HTML (as blocks from pdf-convert-markup.js) on PDF pages with
// pdf-lib: real, selectable text, links that work, tables, lists, code and embedded images.
// The standard PDF fonts are used (every reader has them, so files stay small); they cover
// Western European characters only, and pdfSafe() from the business tools replaces the rest
// and reports what it replaced. DOM-free.
import { PDFDocument, StandardFonts, rgb, PDFString, PDFName } from 'pdf-lib'
import { pdfSafe } from '../business/pdf-kit.js'
import { jpegForPdf } from './pdf-pages-jpeg.js'

export const PAGE_SIZES = {
  A4: [595.28, 841.89], Letter: [612, 792], Legal: [612, 1008], A5: [419.53, 595.28], A3: [841.89, 1190.55],
}
export const MARGINS = { narrow: 36, normal: 56, wide: 80 }

const FAMILIES = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
}

const INK = rgb(0.12, 0.14, 0.17)
const MUTED = rgb(0.38, 0.42, 0.47)
const LINK = rgb(0.04, 0.36, 0.78)
const RULE = rgb(0.82, 0.84, 0.87)
const CODE_BG = rgb(0.95, 0.96, 0.97)
const HEAD_BG = rgb(0.95, 0.96, 0.97)
const HEADING_SCALE = [2, 1.6, 1.3, 1.12, 1, 0.92]

/** Images that can be embedded: PNG and JPEG data URLs. */
const DATA_IMAGE = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/\s]+=*)$/i

/**
 * A link target as a PDF string. pdf-lib writes PDFString values between parentheses exactly as
 * given, so a backslash or an unbalanced parenthesis (legal in URLs: "https://x.org/a)b",
 * "mailto:a\b@x.org") would end the string early or start an escape and damage the file.
 * safeLink() has already made the URL ASCII (new URL() percent-encodes the rest).
 */
export const uriString = url => PDFString.of(String(url).replace(/[\\()]/g, c => `\\${c}`))

function base64Bytes(b64) {
  const clean = b64.replace(/\s+/g, '')
  if (typeof atob === 'function') {
    const bin = atob(clean)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }
  return new Uint8Array(Buffer.from(clean, 'base64'))
}

class Layout {
  constructor(pdf, fonts, options) {
    this.pdf = pdf
    this.fonts = fonts
    this.o = options
    this.replaced = new Set()
    this.skippedImages = []
    this.pages = []
    this.bars = [] // open quote bars: { x, top }
    this.newPage()
  }

  // ── pages ──
  newPage() {
    if (this.page) this.closeBars()
    this.page = this.pdf.addPage(this.o.size)
    this.pages.push(this.page)
    this.y = this.o.size[1] - this.o.margin
    this.fresh = true
    for (const bar of this.bars) bar.top = this.y
  }

  get bottom() { return this.o.margin + (this.o.pageNumbers ? 14 : 0) }
  get contentWidth() { return this.o.size[0] - this.o.margin * 2 }

  room() { return this.y - this.bottom }

  /** Starts a new page unless `height` fits (a fresh page always takes it). */
  ensure(height) {
    if (height <= this.room() || this.fresh) return
    this.newPage()
  }

  advance(height) {
    this.y -= height
    this.fresh = false
  }

  gap(height) {
    if (this.fresh) return
    this.y -= Math.min(height, Math.max(0, this.room()))
  }

  closeBars() {
    for (const bar of this.bars) {
      if (bar.top - this.y > 1) this.page.drawRectangle({ x: bar.x, y: this.y, width: 2.5, height: bar.top - this.y, color: RULE })
    }
  }

  // ── text ──
  clean(text) {
    const out = pdfSafe(text)
    for (const ch of out.replaced) this.replaced.add(ch)
    return out.text
  }

  fontFor(run, base = 'body', forceBold = false) {
    const family = run.code ? this.fonts.mono : base === 'mono' ? this.fonts.mono : this.fonts.body
    const bold = forceBold || run.bold
    return family[(bold ? 1 : 0) + (run.italic ? 2 : 0)]
  }

  /**
   * Breaks runs into lines no wider than `width`. Returns lines of segments
   * { text, font, run, width } (spaces belong to the segment before them).
   */
  wrap(runs, width, size, { base = 'body', bold = false, keepSpaces = false } = {}) {
    const lines = [[]]
    let lineWidth = 0
    const pushWord = (word, run, font) => {
      const w = font.widthOfTextAtSize(word, size)
      const line = lines[lines.length - 1]
      if (lineWidth + w > width + 0.01 && line.length && word.trim()) {
        // Drop trailing spaces of the line that ends here.
        const last = line[line.length - 1]
        if (last) { last.text = last.text.replace(/ +$/, ''); last.width = last.font.widthOfTextAtSize(last.text, size) }
        lines.push([])
        lineWidth = 0
        if (!word.trim()) return
      }
      if (w > width && word.trim()) {
        // A word wider than the line is split between letters.
        let chunk = ''
        for (const ch of word) {
          if (chunk && font.widthOfTextAtSize(chunk + ch, size) + lineWidth > width) {
            lines[lines.length - 1].push({ text: chunk, font, run, width: font.widthOfTextAtSize(chunk, size) })
            lines.push([])
            lineWidth = 0
            chunk = ch
          } else chunk += ch
        }
        if (chunk) {
          const cw = font.widthOfTextAtSize(chunk, size)
          lines[lines.length - 1].push({ text: chunk, font, run, width: cw })
          lineWidth += cw
        }
        return
      }
      if (!lines[lines.length - 1].length && !word.trim() && !keepSpaces) return
      lines[lines.length - 1].push({ text: word, font, run, width: w })
      lineWidth += w
    }
    for (const run of runs) {
      const font = this.fontFor(run, base, bold)
      const text = this.clean(run.text).replace(/\t/g, '    ')
      const parts = text.split('\n')
      parts.forEach((part, i) => {
        if (i > 0) { lines.push([]); lineWidth = 0 }
        const words = keepSpaces ? part.match(/ +|[^ ]+/g) || [] : part.match(/[^ ]+ */g) || (part ? [part] : [])
        if (!keepSpaces && /^ +/.test(part) && lines[lines.length - 1].length) words.unshift(' ')
        for (const word of words) pushWord(word, run, font)
      })
    }
    return lines.map(line => line.filter(seg => seg.text.length))
  }

  /** Draws wrapped lines at x; returns nothing. Adds link annotations, code backgrounds and strikes. */
  drawLines(lines, x, size, { color = INK, align = 'left', width = this.contentWidth, lineHeight = size * this.o.lineSpacing } = {}) {
    for (const line of lines) {
      this.ensure(lineHeight)
      const baseline = this.y - size * 0.8 - (lineHeight - size) / 2
      const total = line.reduce((n, s) => n + s.width, 0)
      let cx = align === 'right' ? x + width - total : align === 'center' ? x + (width - total) / 2 : x
      for (const seg of line) {
        const run = seg.run
        if (run.code && seg.text.trim()) {
          this.page.drawRectangle({ x: cx - 1, y: baseline - size * 0.22, width: seg.width + 2, height: size * 1.12, color: CODE_BG })
        }
        const segColor = run.link ? LINK : color
        if (seg.text.trim()) this.page.drawText(seg.text, { x: cx, y: baseline, size, font: seg.font, color: segColor })
        if (run.link && seg.text.trim()) {
          const textWidth = seg.font.widthOfTextAtSize(seg.text.replace(/ +$/, ''), size)
          this.page.drawLine({ start: { x: cx, y: baseline - 1.2 }, end: { x: cx + textWidth, y: baseline - 1.2 }, thickness: 0.5, color: LINK })
          this.addLink(run.link, [cx, baseline - size * 0.25, cx + textWidth, baseline + size * 0.85])
        }
        if (run.strike && seg.text.trim()) {
          const textWidth = seg.font.widthOfTextAtSize(seg.text.replace(/ +$/, ''), size)
          this.page.drawLine({ start: { x: cx, y: baseline + size * 0.3 }, end: { x: cx + textWidth, y: baseline + size * 0.3 }, thickness: 0.6, color: segColor })
        }
        cx += seg.width
      }
      this.advance(lineHeight)
    }
  }

  addLink(url, rect) {
    const annot = this.pdf.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: uriString(url) },
    })
    this.page.node.addAnnot(this.pdf.context.register(annot))
  }

  // ── blocks ──
  async blocks(list, x, width) {
    for (const block of list) await this.block(block, x, width)
  }

  async block(block, x, width) {
    const size = this.o.fontSize
    switch (block.type) {
      case 'heading': {
        const hs = size * HEADING_SCALE[(block.level || 1) - 1]
        const lines = this.wrap(block.runs, width, hs, { bold: true })
        this.gap(hs * 0.9)
        // Keep the heading with at least one line of what follows.
        this.ensure(lines.length * hs * 1.25 + size * this.o.lineSpacing * 1.5)
        this.drawLines(lines, x, hs, { lineHeight: hs * 1.25 })
        if (block.level <= 2) {
          this.page.drawLine({ start: { x, y: this.y - 2 }, end: { x: x + width, y: this.y - 2 }, thickness: 0.6, color: RULE })
          this.advance(5)
        }
        this.gap(hs * 0.35)
        break
      }
      case 'paragraph': {
        const lines = this.wrap(block.runs, width, size)
        this.drawLines(lines, x, size, { width, align: block.align })
        // Items of a list sit closer together than paragraphs.
        this.gap(this.listDepth ? size * 0.25 : size * 0.65)
        break
      }
      case 'plain': {
        const font = block.mono ? 'mono' : 'body'
        const pages = String(block.text).replace(/\r\n?/g, '\n').split('\f')
        for (let p = 0; p < pages.length; p++) {
          if (p > 0) this.newPage()
          for (const raw of pages[p].split('\n')) {
            if (!raw.trim()) { this.ensure(size * this.o.lineSpacing); this.advance(size * this.o.lineSpacing); continue }
            const lines = this.wrap([{ text: raw }], width, size, { base: font, keepSpaces: true })
            this.drawLines(lines, x, size, { width })
          }
        }
        break
      }
      case 'list': {
        const indent = Math.max(18, size * 1.7)
        let n = block.start ?? 1
        const depth = this.listDepth || 0
        this.listDepth = depth + 1
        for (const item of block.items) {
          const markerSize = size
          this.ensure(size * this.o.lineSpacing)
          const top = this.y
          const baseline = top - markerSize * 0.8 - (size * this.o.lineSpacing - markerSize) / 2
          if (item.checked !== null && item.checked !== undefined) {
            const box = size * 0.72
            const bx = x + indent - box - 6
            const by = baseline - size * 0.05
            this.page.drawRectangle({ x: bx, y: by, width: box, height: box, borderColor: MUTED, borderWidth: 0.8 })
            if (item.checked) {
              this.page.drawLine({ start: { x: bx + box * 0.2, y: by + box * 0.5 }, end: { x: bx + box * 0.42, y: by + box * 0.22 }, thickness: 1.1, color: INK })
              this.page.drawLine({ start: { x: bx + box * 0.42, y: by + box * 0.22 }, end: { x: bx + box * 0.82, y: by + box * 0.8 }, thickness: 1.1, color: INK })
            }
          } else {
            const marker = block.ordered ? `${n}.` : ['•', '–', '·'][depth % 3]
            const font = this.fonts.body[0]
            const mw = font.widthOfTextAtSize(marker, markerSize)
            this.page.drawText(marker, { x: x + indent - mw - 5, y: baseline, size: markerSize, font, color: INK })
          }
          n++
          await this.blocks(item.blocks.length ? item.blocks : [{ type: 'paragraph', runs: [{ text: '' }] }], x + indent, width - indent)
        }
        this.listDepth = depth
        this.gap(size * 0.5)
        break
      }
      case 'quote': {
        const bar = { x: x + 2, top: this.y }
        this.bars.push(bar)
        await this.blocks(block.blocks, x + 16, width - 16)
        this.bars.pop()
        if (bar.top - this.y > 1) this.page.drawRectangle({ x: bar.x, y: this.y + size * 0.4, width: 2.5, height: Math.max(0, bar.top - this.y - size * 0.4), color: RULE })
        this.gap(size * 0.3)
        break
      }
      case 'code': {
        const cs = size * 0.88
        const lh = cs * 1.4
        const lines = []
        for (const raw of String(block.text).replace(/\r\n?/g, '\n').split('\n')) {
          const wrapped = this.wrap([{ text: raw || ' ' }], width - 16, cs, { base: 'mono', keepSpaces: true })
          lines.push(...(wrapped.length ? wrapped : [[]]))
        }
        this.gap(size * 0.2)
        for (const line of lines) {
          this.ensure(lh)
          this.page.drawRectangle({ x, y: this.y - lh, width, height: lh, color: CODE_BG })
          const baseline = this.y - cs * 0.8 - (lh - cs) / 2
          let cx = x + 8
          for (const seg of line) {
            if (seg.text.trim()) this.page.drawText(seg.text, { x: cx, y: baseline, size: cs, font: seg.font, color: INK })
            cx += seg.width
          }
          this.advance(lh)
        }
        this.gap(size * 0.8)
        break
      }
      case 'rule': {
        this.gap(size * 0.4)
        this.ensure(size)
        this.page.drawLine({ start: { x, y: this.y - size * 0.5 }, end: { x: x + width, y: this.y - size * 0.5 }, thickness: 0.8, color: RULE })
        this.advance(size)
        this.gap(size * 0.4)
        break
      }
      case 'pagebreak':
        if (!this.fresh) this.newPage()
        break
      case 'image':
        await this.image(block, x, width)
        break
      case 'table':
        this.table(block, x, width)
        break
      default:
    }
  }

  async image(block, x, width) {
    const m = DATA_IMAGE.exec(String(block.src || '').trim())
    let embedded = null
    if (m) {
      try {
        const bytes = base64Bytes(m[2])
        // JPEGs go in without their EXIF (GPS, camera) and other metadata segments.
        embedded = m[1].toLowerCase() === 'png' ? await this.pdf.embedPng(bytes) : await this.pdf.embedJpg(jpegForPdf(bytes))
      } catch {
        embedded = null
      }
    }
    if (!embedded) {
      this.skippedImages.push(block.alt || block.src || 'image')
      await this.block({ type: 'paragraph', runs: [{ text: `[Image${block.alt ? `: ${block.alt}` : ''}]`, italic: true }] }, x, width)
      return
    }
    // Pictures are shown at 96 dpi, shrunk to fit the column and the page.
    let w = embedded.width * 0.75
    let h = embedded.height * 0.75
    const maxH = this.o.size[1] - this.o.margin * 2 - 30
    const scale = Math.min(1, width / w, maxH / h)
    w *= scale
    h *= scale
    this.gap(this.o.fontSize * 0.3)
    this.ensure(h)
    this.page.drawImage(embedded, { x, y: this.y - h, width: w, height: h })
    this.advance(h)
    this.gap(this.o.fontSize * 0.8)
  }

  table(block, x, width) {
    const size = this.o.fontSize * 0.92
    const pad = 4
    const cols = Math.max(block.header.length, ...block.rows.map(r => r.length))
    if (!cols) return
    const cell = (row, i) => row[i] || []
    const measure = (runs, bold) => {
      let natural = 0
      let longest = 0
      for (const r of runs) {
        const font = this.fontFor(r, 'body', bold)
        const text = this.clean(r.text)
        natural += font.widthOfTextAtSize(text.replace(/\n/g, ' '), size)
        for (const word of text.split(/[\s\n]+/)) longest = Math.max(longest, font.widthOfTextAtSize(word, size))
      }
      return { natural, longest }
    }
    const nat = new Array(cols).fill(0)
    const min = new Array(cols).fill(0)
    for (const [row, bold] of [[block.header, true], ...block.rows.map(r => [r, false])]) {
      for (let i = 0; i < cols; i++) {
        const m = measure(cell(row, i), bold)
        nat[i] = Math.max(nat[i], m.natural + pad * 2)
        min[i] = Math.max(min[i], Math.min(m.longest + pad * 2, width / cols))
      }
    }
    const sumNat = nat.reduce((a, b) => a + b, 0)
    let widths
    if (sumNat <= width) widths = nat.map(v => (v / sumNat) * width)
    else {
      const sumMin = min.reduce((a, b) => a + b, 0)
      if (sumMin >= width) widths = min.map(v => (v / sumMin) * width)
      else {
        const extra = width - sumMin
        const want = nat.map((v, i) => Math.max(0, v - min[i]))
        const sumWant = want.reduce((a, b) => a + b, 0) || 1
        widths = min.map((v, i) => v + (want[i] / sumWant) * extra)
      }
    }
    const lh = size * 1.3
    const layoutRow = (row, bold) => {
      const cells = widths.map((w, i) => this.wrap(cell(row, i), w - pad * 2, size, { bold }))
      const height = Math.max(1, ...cells.map(c => c.length)) * lh + pad * 2
      return { cells, height }
    }
    const header = layoutRow(block.header, true)
    const drawRow = ({ cells, height }, isHeader) => {
      const top = this.y
      if (isHeader) this.page.drawRectangle({ x, y: top - height, width, height, color: HEAD_BG })
      let cx = x
      cells.forEach((lines, i) => {
        const align = block.align?.[i] || 'left'
        let ly = top - pad
        for (const line of lines) {
          const total = line.reduce((n, s) => n + s.width, 0)
          const inner = widths[i] - pad * 2
          let sx = cx + pad + (align === 'right' ? inner - total : align === 'center' ? (inner - total) / 2 : 0)
          const baseline = ly - size * 0.8 - (lh - size) / 2
          for (const seg of line) {
            const color = seg.run.link ? LINK : INK
            if (seg.text.trim()) this.page.drawText(seg.text, { x: sx, y: baseline, size, font: seg.font, color })
            if (seg.run.link && seg.text.trim()) this.addLink(seg.run.link, [sx, baseline - size * 0.25, sx + seg.width, baseline + size * 0.85])
            sx += seg.width
          }
          ly -= lh
        }
        cx += widths[i]
      })
      // Grid lines.
      this.page.drawLine({ start: { x, y: top - height }, end: { x: x + width, y: top - height }, thickness: 0.6, color: RULE })
      if (isHeader) this.page.drawLine({ start: { x, y: top }, end: { x: x + width, y: top }, thickness: 0.6, color: RULE })
      let vx = x
      for (let i = 0; i <= cols; i++) {
        this.page.drawLine({ start: { x: vx, y: top }, end: { x: vx, y: top - height }, thickness: 0.6, color: RULE })
        vx += widths[i] || 0
      }
      this.advance(height)
    }
    this.gap(size * 0.4)
    this.ensure(header.height + lh * 2)
    drawRow(header, true)
    const newTablePage = () => {
      this.newPage()
      drawRow(header, true) // repeat the header on each page
    }
    const pageRoom = this.o.size[1] - this.o.margin - this.bottom - header.height
    for (const row of block.rows) {
      let laid = layoutRow(row, false)
      // A row that does not fit here but fits on a page of its own starts a new page.
      if (laid.height > this.room() && laid.height <= pageRoom) newTablePage()
      // A row taller than a whole page is split between pages, line by line.
      let justTurned = false
      while (laid.height > this.room() + 0.01) {
        const fit = Math.floor((this.room() - pad * 2) / lh)
        if (fit < 1) {
          if (justTurned) break // not even one line fits on an empty page: draw it as it is
          newTablePage()
          justTurned = true
          continue
        }
        drawRow({ cells: laid.cells.map(c => c.slice(0, fit)), height: fit * lh + pad * 2 }, false)
        const rest = laid.cells.map(c => c.slice(fit))
        laid = { cells: rest, height: Math.max(1, ...rest.map(c => c.length)) * lh + pad * 2 }
        newTablePage()
        justTurned = true
      }
      drawRow(laid, false)
    }
    this.gap(this.o.fontSize * 0.8)
  }
}

/**
 * Builds a PDF from blocks.
 * Options: pageSize (A4, Letter, Legal, A5, A3), landscape, margin (narrow, normal, wide),
 * font (sans, serif, mono), fontSize (pt), lineSpacing, pageNumbers, title.
 * Returns { bytes, pageCount, replaced: [characters], skippedImages: [names] }.
 */
export async function composePdf(blocks, options = {}) {
  const {
    pageSize = 'A4', landscape = false, margin = 'normal', font = 'sans', fontSize = 11, lineSpacing = 1.4,
    pageNumbers = true, title = '',
  } = options
  const base = PAGE_SIZES[pageSize] || PAGE_SIZES.A4
  const size = landscape ? [base[1], base[0]] : base
  const pdf = await PDFDocument.create()
  const embed = names => Promise.all(names.map(n => pdf.embedFont(n)))
  const body = await embed(FAMILIES[font] || FAMILIES.sans)
  const mono = font === 'mono' ? body : await embed(FAMILIES.mono)
  const layout = new Layout(pdf, { body, mono }, {
    size, margin: MARGINS[margin] ?? MARGINS.normal, fontSize: Math.min(36, Math.max(6, Number(fontSize) || 11)),
    lineSpacing: Math.min(3, Math.max(1, Number(lineSpacing) || 1.4)), pageNumbers,
  })
  await layout.blocks(blocks, layout.o.margin, layout.contentWidth)
  layout.closeBars()
  const pages = pdf.getPages()
  if (pageNumbers && pages.length) {
    const f = body[0]
    pages.forEach((page, i) => {
      const label = `${i + 1} / ${pages.length}`
      const w = f.widthOfTextAtSize(label, 8.5)
      page.drawText(label, { x: (size[0] - w) / 2, y: layout.o.margin * 0.5, size: 8.5, font: f, color: MUTED })
    })
  }
  // The document title is stored as Unicode, so it needs no replacing.
  const cleanTitle = String(title ?? '').trim()
  if (cleanTitle) {
    pdf.setTitle(cleanTitle)
    pdf.catalog.set(PDFName.of('ViewerPreferences'), pdf.context.obj({ DisplayDocTitle: true }))
  }
  pdf.setCreator('Filezard')
  const bytes = await pdf.save()
  return { bytes, pageCount: pages.length, replaced: [...layout.replaced], skippedImages: layout.skippedImages }
}

/** Plain text as a single block (line breaks kept, a form feed starts a new page). */
export const textToBlocks = (text, { mono = false } = {}) => [{ type: 'plain', text: String(text ?? ''), mono }]
