// PDF layout for the business documents (pdf-lib, DOM-free, so it runs in tests too).
// The figures come from computeDocument() and summaryRows() in ./documents.js, the
// same functions the form uses, so the PDF and the page always agree.
import { PDFDocument } from 'pdf-lib'
import { typeOf, computeDocument, summaryRows, itemFields, formatDate } from './documents.js'
import { formatMoney, formatPrice, formatQuantity, isZero } from './money.js'
import { PAGE_SIZES, embedFonts, createKit, Flow, accentColors, INK, MUTED, RULE, stampFooters, embedDataImage, printsExactly } from './pdf-kit.js'

const MAX_ROW_LINES = 40
const MAX_PARTY_LINES = 12
const MARGIN = 48

/**
 * Money for the PDF: with the currency symbol where the standard fonts have it,
 * otherwise with the ISO code ("INR 1,234.00", "1234,00 PLN").
 */
export function pdfMoney(currency, locale) {
  const pick = format => {
    const symbol = format('symbol', locale)
    if (printsExactly(symbol)) return symbol
    const code = format('code', locale)
    return printsExactly(code) ? code : format('code', 'en-US')
  }
  return {
    amount: units => pick((display, loc) => formatMoney(units, { currency, locale: loc, display })),
    price: value => (value ? pick((display, loc) => formatPrice(value, { currency, locale: loc, display })) : ''),
  }
}

const NUMERIC = new Set(['number', 'hours', 'money', 'percent'])

/** The table columns: [{ key, header, align, main?, cell(item, line) }]. */
function tableColumns(doc, c, money, date) {
  const quantity = value => (value ? formatQuantity(value, c.locale, 4) : '')
  const raw = (item, key) => String(item[key] ?? '').trim()
  const cols = itemFields(doc).map(f => ({
    key: f.key,
    header: f.label,
    main: !!f.main,
    // Item codes and categories may wrap; numbers and dates stay on one line.
    wraps: f.kind === 'text' && !f.main,
    align: NUMERIC.has(f.kind) ? 'right' : 'left',
    cell(item, line) {
      if (line.invalid[f.key]) return raw(item, f.key)
      switch (f.kind) {
        case 'date': return date(item.date)
        case 'hours': return /^\d+:\d{1,2}$/.test(raw(item, f.key)) ? raw(item, f.key) : quantity(line.quantity)
        case 'number':
          if (c.kind === 'shipping') return quantity(f.key === 'shipped' ? line.shipped : line.ordered)
          return quantity(line.quantity)
        case 'money': return c.kind === 'expense' ? money.amount(line.amount) : money.price(line.price)
        case 'percent':
          if (f.key === 'taxRate') return quantity(line.taxRate) || '0'
          return raw(item, 'discount') && line.discount ? quantity(line.discount) : ''
        default: return raw(item, f.key)
      }
    },
  }))
  if (c.kind === 'priced' || c.kind === 'hours') cols.push({ key: 'amount', header: 'Amount', align: 'right', cell: (item, line) => money.amount(line.amount) })
  if (c.kind === 'shipping' && c.lines.some(l => !l.blank && !isZero(l.backordered))) {
    cols.push({ key: 'backordered', header: 'Backordered', align: 'right', cell: (item, line) => (isZero(line.backordered) ? '' : quantity(line.backordered)) })
  }
  return cols
}

const TABLE_SIZES = [9, 8.5, 8, 7.5, 7]
const MIN_COLUMN = 42
const MAX_TEXT_COLUMN = 150
const MAX_NUMBER_COLUMN = 220
const MIN_MAIN_COLUMN = 90
const HEADING_SHARE = 64

/**
 * Sizes the items table for a page `width` points wide.
 * cols: [{ header, main, wraps }]; cells: the text of every row; measure(text, size, bold)
 * gives a width. Returns { size, headSize, lineHeight, widths, squeezed }.
 *
 * Every column except the main one (the description) is as wide as its widest cell, so
 * an amount, a quantity or a date is never broken over two lines. When that leaves the
 * description less than about a third of the page, the table is set in smaller type
 * (down to 7 pt); if that is not enough, item codes and categories wrap, then the
 * description narrows. `squeezed` is true only when even that fails and every column
 * had to be scaled down, so that numbers may break.
 * A heading longer than its cells (a long tax name) widens its column a little; it gets
 * its full width only where the description has room to spare, and is shortened otherwise.
 */
export function tableLayout(cols, cells, width, measure, pad = 5) {
  // Widths grow in step with the type size, so one measurement of each column is enough.
  const head = cols.map(col => (col.main ? 0 : measure(col.header, 8, true)))
  const body = cols.map((col, i) => (col.main ? 0 : cells.reduce((widest, row) => Math.max(widest, measure(row[i], 9, false)), 0)))
  const mainMin = width * 0.32
  let size
  let headSize
  let widths
  let narrowest
  const total = () => widths.reduce((sum, w) => sum + w, 0)
  for (size of TABLE_SIZES) {
    headSize = Math.min(8, size)
    narrowest = cols.map((col, i) => (col.main ? 0 : Math.max(Math.min((head[i] * headSize) / 8, HEADING_SHARE) + pad * 2, MIN_COLUMN)))
    widths = cols.map((col, i) => {
      if (col.main) return 0
      const text = Math.min((body[i] * size) / 9, (col.wraps ? MAX_TEXT_COLUMN : MAX_NUMBER_COLUMN) - pad * 2)
      return Math.max(text + pad * 2, narrowest[i])
    })
    if (width - total() >= mainMin) break
  }
  let squeezed = false
  if (width - total() < mainMin) {
    // Still too wide in the smallest type: columns whose text may wrap give way first.
    const give = widths.map((w, i) => (cols[i].wraps ? w - narrowest[i] : 0))
    const giveSum = give.reduce((sum, w) => sum + w, 0)
    if (giveSum > 0) {
      const part = Math.min(1, (mainMin - (width - total())) / giveSum)
      widths = widths.map((w, i) => w - give[i] * part)
    }
    if (width - total() < MIN_MAIN_COLUMN) {
      const scale = (width - MIN_MAIN_COLUMN) / total()
      widths = widths.map(w => w * scale)
      squeezed = true
    }
  }
  // Room the description can spare goes to headings that are longer than their column.
  let spare = width - total() - mainMin
  for (let i = 0; i < cols.length && spare > 0; i++) {
    if (cols[i].main) continue
    const more = Math.min(Math.min((head[i] * headSize) / 8, MAX_TEXT_COLUMN - pad * 2) + pad * 2 - widths[i], spare)
    if (more > 0) {
      widths[i] += more
      spare -= more
    }
  }
  const main = cols.findIndex(col => col.main)
  if (main >= 0) widths[main] = width - total()
  return { size, headSize, lineHeight: Math.round(size * 1.28 * 2) / 2, widths, squeezed }
}

/**
 * Builds the PDF of a business document.
 * Returns { bytes, pageCount, replaced, warnings } or { error } when the totals cannot be worked out.
 * replaced lists characters the standard fonts could not print as typed.
 */
export async function buildDocumentPdf(doc, { now = new Date() } = {}) {
  const t = typeOf(doc.type)
  const c = computeDocument(doc)
  if (c.error) return { error: c.error }
  const layout = doc.layout || {}
  const warnings = [...c.warnings]
  const pdf = await PDFDocument.create()
  const title = String(doc.title || '').trim() || t.title
  const number = String(doc.number || '').trim()
  pdf.setTitle(number ? `${title} ${number}` : title)
  pdf.setSubject(t.label)
  pdf.setCreator('Filezard')
  pdf.setProducer('Filezard (pdf-lib)')
  pdf.setCreationDate(now)
  pdf.setModificationDate(now)
  const author = String(doc.parties?.from?.name || '').trim()
  if (author) pdf.setAuthor(author)

  const fonts = await embedFonts(pdf, layout.font)
  const kit = createKit(fonts)
  const colors = accentColors(layout.accent)
  const flow = new Flow(pdf, { size: PAGE_SIZES[layout.pageSize] || PAGE_SIZES.A4, margin: MARGIN, bottom: 62 })
  const money = pdfMoney(c.currency, c.locale)
  const date = iso => formatDate(iso, c.locale, layout.dateStyle)

  // ── Header: logo and issuer on the left, title and details on the right ──
  const top = flow.y
  const rightW = Math.min(240, flow.width * 0.46)
  const leftW = flow.width - rightW - 24
  let ry = top
  const titleSize = 22
  for (const line of kit.clamp(title, rightW, 2, titleSize, fonts.bold).lines) {
    kit.draw(flow.page, line, { x: flow.right, y: ry - titleSize * 0.8, size: titleSize, font: fonts.bold, color: colors.accent, align: 'right' })
    ry -= titleSize * 1.15
  }
  ry -= 6
  const meta = [[t.numberLabel, number], ...t.fields.map(f => [f.label, f.type === 'date' ? date(doc.fields?.[f.key]) : doc.fields?.[f.key]])]
    .filter(([, value]) => String(value ?? '').trim())
  const labelW = rightW * 0.46
  const valueW = rightW - labelW - 8
  for (const [label, value] of meta) {
    const labels = kit.clamp(label, labelW, 2, 8.5).lines
    const values = kit.clamp(String(value), valueW, 3, 9).lines
    labels.forEach((l, i) => kit.draw(flow.page, l, { x: flow.right - rightW, y: ry - 9 - i * 11.5, size: 8.5, color: MUTED }))
    values.forEach((l, i) => kit.draw(flow.page, l, { x: flow.right, y: ry - 9 - i * 11.5, size: 9, align: 'right' }))
    ry -= Math.max(labels.length, values.length) * 11.5 + 3
  }

  let ly = top
  if (doc.logo?.dataUrl) {
    const image = await embedDataImage(pdf, doc.logo.dataUrl)
    if (image) {
      const aspect = image.width / image.height
      const height = Math.min(60, Math.min(170, leftW) / aspect)
      const width = height * aspect
      flow.page.drawImage(image, { x: flow.left, y: ly - height, width, height })
      ly -= height + 12
    } else {
      warnings.push('The logo could not be read, so it was left out of the PDF.')
    }
  }
  const issuerDef = t.parties[0]
  const issuer = doc.parties?.[issuerDef.key] || { name: '', details: '' }
  if (issuerDef.label !== 'From' && (issuer.name.trim() || issuer.details.trim())) {
    kit.draw(flow.page, issuerDef.label.toUpperCase(), { x: flow.left, y: ly - 8, size: 7.5, font: fonts.bold, color: colors.accent })
    ly -= 13
  }
  for (const line of kit.clamp(issuer.name.trim(), leftW, 2, 12.5, fonts.bold).lines) {
    if (!line) continue
    kit.draw(flow.page, line, { x: flow.left, y: ly - 11, size: 12.5, font: fonts.bold })
    ly -= 15.5
  }
  const issuerLines = kit.clamp(issuer.details.trim(), leftW, MAX_PARTY_LINES, 9)
  for (const line of issuerLines.lines) {
    if (line) kit.draw(flow.page, line, { x: flow.left, y: ly - 9, size: 9, color: MUTED })
    ly -= 11.5
  }
  flow.y = Math.min(ly, ry) - 14
  flow.page.drawLine({ start: { x: flow.left, y: flow.y }, end: { x: flow.right, y: flow.y }, thickness: 0.75, color: RULE })
  flow.y -= 16

  // ── Other parties side by side ──
  const others = t.parties.slice(1)
    .map(p => ({ def: p, party: doc.parties?.[p.key] }))
    .filter(({ def, party }) => party && (!def.optional || party.enabled) && (party.name.trim() || party.details.trim()))
  if (others.length) {
    const gap = 20
    const colW = others.length === 1 ? Math.min(flow.width, 300) : (flow.width - gap * (others.length - 1)) / others.length
    const blocks = others.map(({ def, party }) => ({
      label: def.label.toUpperCase(),
      name: kit.clamp(party.name.trim(), colW, 2, 10.5, fonts.bold).lines.filter(Boolean),
      details: kit.clamp(party.details.trim(), colW, MAX_PARTY_LINES, 9).lines,
    }))
    const height = Math.max(...blocks.map(b => 14 + b.name.length * 13.5 + (b.details.join('') ? b.details.length * 11.5 : 0)))
    flow.ensure(height)
    blocks.forEach((b, i) => {
      const x = flow.left + i * (colW + gap)
      let y = flow.y
      kit.draw(flow.page, b.label, { x, y: y - 8, size: 7.5, font: fonts.bold, color: colors.accent })
      y -= 14
      for (const line of b.name) { kit.draw(flow.page, line, { x, y: y - 10, size: 10.5, font: fonts.bold }); y -= 13.5 }
      if (b.details.join('')) for (const line of b.details) { if (line) kit.draw(flow.page, line, { x, y: y - 9, size: 9 }); y -= 11.5 }
    })
    flow.y -= height + 18
  }

  // ── Items table ──
  const cols = tableColumns(doc, c, money, date)
  const used = c.lines.filter(l => !l.blank)
  const pad = 5
  const cells = used.map(line => cols.map(col => col.cell(doc.items[line.index], line)))
  const table = tableLayout(cols, cells, flow.width, (text, size, bold) => kit.measure(text, size, bold ? fonts.bold : fonts.regular), pad)
  const { size: bodySize, headSize, lineHeight: lineH } = table
  cols.forEach((col, i) => { col.width = table.widths[i] })
  if (table.squeezed) warnings.push('The table has more wide columns than fit across the page, so some numbers are split over two lines in the PDF.')
  const headers = cols.map(col => kit.clamp(col.header, col.width - pad * 2, 1, headSize, fonts.bold).lines[0])

  let cut = false
  const rows = cells.map(row => {
    const lines = row.map((text, i) => {
      const wrapped = kit.clamp(text, cols[i].width - pad * 2, MAX_ROW_LINES, bodySize)
      cut ||= wrapped.cut
      return wrapped.lines
    })
    return { lines, height: Math.max(...lines.map(l => l.length)) * lineH + pad * 2 }
  })
  if (cut) warnings.push('A very long line item was shortened in the PDF.')

  const drawHead = () => {
    const h = 20
    flow.page.drawRectangle({ x: flow.left, y: flow.y - h, width: flow.width, height: h, color: colors.fill })
    let x = flow.left
    for (const [i, col] of cols.entries()) {
      kit.draw(flow.page, headers[i], { x: col.align === 'right' ? x + col.width - pad : x + pad, y: flow.y - 13.2, size: headSize, font: fonts.bold, color: colors.onFill, align: col.align })
      x += col.width
    }
    flow.y -= h
  }
  flow.ensure(20 + (rows[0]?.height || 24))
  drawHead()
  flow.onNewPage = drawHead
  if (!rows.length) {
    kit.draw(flow.page, c.kind === 'shipping' ? 'No items listed yet.' : 'No items added yet.', { x: flow.left + pad, y: flow.y - 15, size: bodySize, color: MUTED })
    flow.y -= 24
  }
  for (const row of rows) {
    flow.ensure(row.height)
    let x = flow.left
    row.lines.forEach((lines, i) => {
      const col = cols[i]
      lines.forEach((text, j) => {
        kit.draw(flow.page, text, { x: col.align === 'right' ? x + col.width - pad : x + pad, y: flow.y - pad - (bodySize * 8) / 9 - j * lineH, size: bodySize, align: col.align })
      })
      x += col.width
    })
    flow.y -= row.height
    flow.page.drawLine({ start: { x: flow.left, y: flow.y }, end: { x: flow.right, y: flow.y }, thickness: 0.5, color: RULE })
  }
  flow.onNewPage = null

  // ── Totals ──
  const boxW = Math.min(270, flow.width * 0.6)
  const summary = summaryRows(c, doc, money.amount).map(r => {
    const size = r.strong ? 10.5 : 9.5
    const font = r.strong ? fonts.bold : fonts.regular
    const value = String(r.value)
    // A long tax or charge name takes a second line, so the rate at its end ("… 18%") is not cut off.
    const labels = kit.clamp(r.label, Math.max(40, boxW - kit.measure(value, size, font) - 12), 2, size, font).lines
    return { ...r, size, font, value, labels, height: (r.strong ? 21 : 16) + (labels.length - 1) * (size + 2) }
  })
  flow.y -= 8
  flow.ensure(summary.reduce((s, r) => s + r.height, 0) + 4)
  const x0 = flow.right - boxW
  for (const r of summary) {
    if (r.strong) flow.page.drawLine({ start: { x: x0, y: flow.y - 1 }, end: { x: flow.right, y: flow.y - 1 }, thickness: 0.9, color: colors.accent })
    const y = flow.y - (r.strong ? 14.5 : 11.5)
    const ink = r.muted ? MUTED : INK
    r.labels.forEach((label, i) => kit.draw(flow.page, label, { x: x0, y: y - i * (r.size + 2), size: r.size, font: r.font, color: ink }))
    kit.draw(flow.page, r.value, { x: flow.right, y, size: r.size, font: r.font, color: ink, align: 'right' })
    flow.y -= r.height
  }

  if (c.kind === 'expense' && c.categories.length > 1) {
    const w = Math.min(260, flow.width * 0.55)
    flow.y -= 14
    flow.ensure(16 + c.categories.length * 15)
    kit.draw(flow.page, 'BY CATEGORY', { x: flow.left, y: flow.y - 8, size: 7.5, font: fonts.bold, color: colors.accent })
    flow.y -= 15
    for (const cat of c.categories) {
      flow.ensure(15)
      kit.draw(flow.page, kit.clamp(cat.name, w - 90, 1, 9).lines[0], { x: flow.left, y: flow.y - 10, size: 9 })
      kit.draw(flow.page, money.amount(cat.total), { x: flow.left + w, y: flow.y - 10, size: 9, align: 'right' })
      flow.y -= 15
    }
  }

  // ── Notes, payment details, terms ──
  flow.y -= 14
  for (const s of t.sections) {
    const text = String(doc.sections?.[s.key] || '').trim()
    if (!text) continue
    const lines = kit.wrap(text, flow.width, 9.5)
    flow.ensure(15 + Math.min(lines.length, 2) * 13)
    kit.draw(flow.page, s.label.toUpperCase(), { x: flow.left, y: flow.y - 8, size: 7.5, font: fonts.bold, color: colors.accent })
    flow.y -= 14
    for (const line of lines) {
      flow.ensure(13)
      if (line) kit.draw(flow.page, line, { x: flow.left, y: flow.y - 9.5, size: 9.5 })
      flow.y -= 13
    }
    flow.y -= 10
  }

  // ── Signature lines ──
  const signatures = (doc.signatures || []).map(s => String(s).trim()).filter(Boolean)
  if (signatures.length) {
    const gap = 30
    const colW = Math.min(230, (flow.width - gap) / 2)
    flow.y -= 6
    for (let i = 0; i < signatures.length; i += 2) {
      flow.ensure(62)
      signatures.slice(i, i + 2).forEach((label, j) => {
        const x = flow.left + j * (colW + gap)
        flow.page.drawLine({ start: { x, y: flow.y - 36 }, end: { x: x + colW, y: flow.y - 36 }, thickness: 0.75, color: INK })
        kit.draw(flow.page, kit.clamp(label, colW, 1, 8.5).lines[0], { x, y: flow.y - 48, size: 8.5, color: MUTED })
      })
      flow.y -= 62
    }
  }

  // Up to three footer lines fit under the content (the pages keep 62 points free at the bottom).
  const footer = stampFooters(pdf, kit, { margin: MARGIN, left: doc.footer, maxLines: 3 })
  if (footer.cut) warnings.push('The footer is too long for three lines, so it was shortened in the PDF.')
  const bytes = await pdf.save()
  return { bytes, pageCount: pdf.getPageCount(), replaced: [...kit.replaced], warnings }
}

/** A file name such as "invoice-INV-0001.pdf". */
export function documentFileName(doc, extension = 'pdf') {
  const t = typeOf(doc.type)
  const number = String(doc.number || '').trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${t.filename}${number ? `-${number}` : ''}.${extension}`
}
