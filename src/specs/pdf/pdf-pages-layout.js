// Imposition tools (FileTool specs): several pages per sheet (N-up) and booklets.
// The sheet layouts and page orders are small pure functions, tested on their own. Pages are
// placed as embedded form XObjects, so text stays sharp and selectable. Rotated pages are
// placed the way they are displayed. Form fields and comments are drawn into the pages
// first, so they are printed as they look on screen.
import { rgb } from 'pdf-lib'
import {
  PDF_ACCEPT, readPdfFile, pdfOutput, pdfFileName, guard, formatCount, PAPER_SIZES, paperChoices, toPoints, pageFrame,
  frameBounds, uprightPlacement, hasContent, newDocumentLike, collectGarbage, stopIfAborted, PdfToolError,
} from './pdf-pages-util.js'
import { drawAnnotationsIntoPages, refreshFieldAppearances } from './pdf-pages-flatten.js'

const BORDER = rgb(0.62, 0.64, 0.68)

// ── N-up ───────────────────────────────────────────────────────────────────

/** Columns and rows on a portrait sheet; a landscape sheet swaps them. */
export const N_UP_GRIDS = { 2: [1, 2], 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 16: [4, 4] }

export function nUpGrid(n, landscape) {
  const [cols, rows] = N_UP_GRIDS[n] || N_UP_GRIDS[2]
  return landscape ? { cols: rows, rows: cols } : { cols, rows }
}

/**
 * Sheet layout for n pages per sheet: { width, height, cols, rows, cellWidth, cellHeight, scale }.
 * `sheet` is the paper size (either orientation), `page` the size of a typical page as shown.
 * With orientation 'auto' the orientation that shows the pages larger wins (portrait on a tie).
 */
export function nUpLayout({ n, sheet, orientation = 'auto', margin = 0, gap = 0, page }) {
  const long = Math.max(sheet[0], sheet[1])
  const short = Math.min(sheet[0], sheet[1])
  let best = null
  for (const landscape of [false, true]) {
    if ((orientation === 'portrait' && landscape) || (orientation === 'landscape' && !landscape)) continue
    const width = landscape ? long : short
    const height = landscape ? short : long
    const { cols, rows } = nUpGrid(n, landscape)
    const cellWidth = (width - 2 * margin - (cols - 1) * gap) / cols
    const cellHeight = (height - 2 * margin - (rows - 1) * gap) / rows
    const scale = cellWidth > 0 && cellHeight > 0 ? Math.min(cellWidth / page[0], cellHeight / page[1]) : 0
    const candidate = { width, height, cols, rows, cellWidth, cellHeight, scale }
    if (!best || candidate.scale > best.scale + 1e-9) best = candidate
  }
  return best
}

/** Where the k-th page of a sheet goes: { col, row }, row 0 at the top. */
export function nUpCell(k, cols, rows, order = 'rows') {
  if (order === 'columns') return { col: Math.floor(k / rows), row: k % rows }
  if (order === 'rows-rtl') return { col: cols - 1 - (k % cols), row: Math.floor(k / cols) }
  return { col: k % cols, row: Math.floor(k / cols) }
}

/** Page indexes grouped into sheets of n. */
export function nUpSheets(count, n) {
  const sheets = []
  for (let start = 0; start < count; start += n) sheets.push(Array.from({ length: Math.min(n, count - start) }, (_, i) => start + i))
  return sheets
}

// ── Booklet ────────────────────────────────────────────────────────────────

/**
 * Booklet (saddle-stitch) order. The pages are padded with blanks to a multiple of four and,
 * when perBooklet > 0, split into booklets (signatures) of that many pages. Returns the
 * printed sides in printing order, front then back of each sheet: [{ left, right }], with
 * 0-based page indexes or null for a blank. For 8 pages: 8|1, 2|7, 6|3, 4|5.
 * binding 'right' (right-to-left reading) mirrors every side.
 */
export function bookletSides(count, { perBooklet = 0, binding = 'left' } = {}) {
  const size = perBooklet > 0 ? perBooklet : Math.ceil(count / 4) * 4
  const sides = []
  for (let start = 0; start < count; start += size) {
    const here = Math.min(size, count - start)
    const n = Math.ceil(here / 4) * 4
    const at = i => (i < here ? start + i : null)
    for (let s = 0; s < n / 4; s++) {
      const front = { left: at(n - 1 - 2 * s), right: at(2 * s) }
      const back = { left: at(2 * s + 1), right: at(n - 2 - 2 * s) }
      for (const side of [front, back]) sides.push(binding === 'right' ? { left: side.right, right: side.left } : side)
    }
  }
  return sides
}

// ── Drawing ────────────────────────────────────────────────────────────────

/** Loads the source, draws its form fields and comments into the pages, and embeds them. */
async function prepareSource(file, signal) {
  const { doc, name } = await readPdfFile(file)
  await refreshFieldAppearances(doc)
  drawAnnotationsIntoPages(doc)
  // A font made for redrawn fields is only written on flush, and embedPages copies objects now.
  await doc.flush()
  stopIfAborted(signal)
  const pages = doc.getPages()
  const frames = pages.map(pageFrame)
  const out = await newDocumentLike(doc)
  const drawable = pages.map(hasContent)
  const withContent = pages.filter((_, i) => drawable[i])
  const embedded = await out.embedPages(withContent, withContent.map(p => frameBounds(pageFrame(p))))
  const byIndex = []
  let next = 0
  for (let i = 0; i < pages.length; i++) byIndex.push(drawable[i] ? embedded[next++] : null)
  return { name, out, frames, embedded: byIndex, count: pages.length }
}

/** Saves the sheets, leaving out the page copies embedPages needed only while it worked. */
async function saveSheets(out) {
  await out.flush()
  collectGarbage(out)
  return out.save()
}

/** Draws page `index` fitted into a box, upright as displayed; returns the drawn rectangle. */
function placePage(sheet, source, index, box, align = 'center') {
  const frame = source.frames[index]
  const s = Math.min(box.width / frame.displayWidth, box.height / frame.displayHeight)
  const w = frame.displayWidth * s
  const h = frame.displayHeight * s
  const x = align === 'right' ? box.x + box.width - w : align === 'left' ? box.x : box.x + (box.width - w) / 2
  const y = box.y + (box.height - h) / 2
  const embedded = source.embedded[index]
  if (embedded) sheet.drawPage(embedded, uprightPlacement(frame.rotation, frame.width, frame.height, s, x, y))
  return { x, y, width: w, height: h }
}

/** N-up paper: the first page's size as shown, or a named paper size. */
const sheetSizeFor = (paper, frame) => (paper === 'same' ? [frame.displayWidth, frame.displayHeight] : (PAPER_SIZES[paper] || PAPER_SIZES.a4).size)

/** Booklet sheet [width, height] in landscape: named paper, the page size, or twice the page width. */
export function bookletSheet(paper, frame) {
  if (paper === 'double') return [frame.displayWidth * 2, frame.displayHeight]
  const size = sheetSizeFor(paper, frame)
  return [Math.max(size[0], size[1]), Math.min(size[0], size[1])]
}

export const nUpPages = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to put several pages on each sheet',
  actionLabel: 'Make sheets',
  options: [
    { key: 'perSheet', label: 'Pages per sheet', type: 'select', default: 2, choices: [2, 4, 6, 8, 9, 16].map(n => ({ value: n, label: `${n} pages` })) },
    { key: 'paper', label: 'Sheet size', type: 'select', default: 'same', choices: [{ value: 'same', label: 'Same as the pages' }, ...paperChoices(['a4', 'a3', 'a5', 'letter', 'legal', 'tabloid'])] },
    {
      key: 'orientation', label: 'Sheet orientation', type: 'select', default: 'auto',
      choices: [
        { value: 'auto', label: 'Whichever shows the pages larger' },
        { value: 'portrait', label: 'Portrait' },
        { value: 'landscape', label: 'Landscape' },
      ],
    },
    {
      key: 'order', label: 'Page order on a sheet', type: 'select', default: 'rows',
      choices: [
        { value: 'rows', label: 'Left to right, then down' },
        { value: 'columns', label: 'Top to bottom, then across' },
        { value: 'rows-rtl', label: 'Right to left, then down' },
      ],
    },
    { key: 'margin', label: 'Sheet margin', type: 'number', default: 5, min: 0, max: 50, step: 1, unit: 'mm' },
    { key: 'gap', label: 'Space between pages', type: 'number', default: 3, min: 0, max: 50, step: 1, unit: 'mm' },
    { key: 'border', label: 'Draw a thin frame around each page', type: 'toggle', default: false },
  ],
  notes: [
    'Pages keep their proportions and are shrunk to fit; text stays sharp and selectable.',
    'Form fields and comments are printed as they look. Links and bookmarks do not carry over to the sheets.',
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.05, 'Reading the PDF')
      const source = await prepareSource(files[0], signal)
      const n = Number(options.perSheet) || 2
      const first = source.frames[0]
      const margin = toPoints(options.margin, 'mm')
      const gap = toPoints(options.gap, 'mm')
      const layout = nUpLayout({ n, sheet: sheetSizeFor(options.paper, first), orientation: options.orientation, margin, gap, page: [first.displayWidth, first.displayHeight] })
      if (!(layout.cellWidth >= 18 && layout.cellHeight >= 18)) throw new PdfToolError('The margin and spacing leave no room for the pages. Make them smaller.')
      const sheets = nUpSheets(source.count, n)
      sheets.forEach((group, s) => {
        stopIfAborted(signal)
        if (s % 20 === 0) progress?.(0.2 + (s / sheets.length) * 0.6, `Placing sheet ${s + 1} of ${sheets.length}`)
        const sheet = source.out.addPage([layout.width, layout.height])
        group.forEach((index, k) => {
          const { col, row } = nUpCell(k, layout.cols, layout.rows, options.order)
          const cell = {
            x: margin + col * (layout.cellWidth + gap),
            y: layout.height - margin - (row + 1) * layout.cellHeight - row * gap,
            width: layout.cellWidth,
            height: layout.cellHeight,
          }
          const drawn = placePage(sheet, source, index, cell)
          if (options.border) sheet.drawRectangle({ ...drawn, borderColor: BORDER, borderWidth: 0.5 })
        })
      })
      progress?.(0.85, 'Saving')
      const data = await saveSheets(source.out)
      return {
        outputs: [pdfOutput(pdfFileName(source.name, `${n}-up`), data)],
        stats: [
          { label: 'Pages', value: formatCount(source.count) },
          { label: 'Sheets', value: formatCount(sheets.length) },
          { label: 'Layout', value: `${layout.cols} × ${layout.rows}, ${layout.width > layout.height ? 'landscape' : 'portrait'}` },
          { label: 'Page scale', value: `${Math.round(layout.scale * 100)}%` },
        ],
      }
    })
  },
}

export const bookletPages = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF to turn into a booklet',
  actionLabel: 'Make booklet',
  options: [
    {
      key: 'paper', label: 'Paper', type: 'select', default: 'same',
      choices: [
        { value: 'same', label: 'Same size as the pages (pages are shrunk)' },
        { value: 'double', label: 'Twice as wide (pages keep their size)' },
        ...paperChoices(['a4', 'a3', 'letter', 'tabloid']),
      ],
    },
    {
      key: 'binding', label: 'Reading direction', type: 'select', default: 'left',
      choices: [
        { value: 'left', label: 'Left to right (fold on the left)' },
        { value: 'right', label: 'Right to left (fold on the right)' },
      ],
    },
    {
      key: 'perBooklet', label: 'Pages per folded booklet', type: 'select', default: 0,
      choices: [{ value: 0, label: 'All pages in one booklet' }, ...[8, 12, 16, 20, 24, 32, 40].map(n => ({ value: n, label: `${n} pages (${n / 4} sheets)` }))],
      help: 'Thick documents fold better as several small booklets stacked together.',
    },
    { key: 'gutter', label: 'Space at the fold', type: 'number', default: 0, min: 0, max: 40, step: 1, unit: 'mm' },
  ],
  notes: [
    'Print double-sided and flip on the short edge. Fold the stack in half and staple along the fold.',
    'Blank pages are added at the end when the page count is not a multiple of four.',
    'Form fields and comments are printed as they look. Links and bookmarks do not carry over.',
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      progress?.(0.05, 'Reading the PDF')
      const source = await prepareSource(files[0], signal)
      // A booklet sheet holds two pages side by side, so it is used in landscape.
      const [width, height] = bookletSheet(options.paper, source.frames[0])
      const gutter = toPoints(options.gutter, 'mm')
      const half = (width - gutter) / 2
      if (half < 18) throw new PdfToolError('The space at the fold is wider than the paper. Make it smaller.')
      const sides = bookletSides(source.count, { perBooklet: Number(options.perBooklet) || 0, binding: options.binding })
      sides.forEach((side, i) => {
        stopIfAborted(signal)
        if (i % 20 === 0) progress?.(0.2 + (i / sides.length) * 0.6, `Placing side ${i + 1} of ${sides.length}`)
        const sheet = source.out.addPage([width, height])
        if (side.left !== null) placePage(sheet, source, side.left, { x: 0, y: 0, width: half, height }, 'right')
        if (side.right !== null) placePage(sheet, source, side.right, { x: half + gutter, y: 0, width: half, height }, 'left')
      })
      progress?.(0.85, 'Saving')
      const data = await saveSheets(source.out)
      const blanks = sides.reduce((n, side) => n + (side.left === null) + (side.right === null), 0)
      return {
        outputs: [pdfOutput(pdfFileName(source.name, 'booklet'), data)],
        stats: [
          { label: 'Pages', value: formatCount(source.count) },
          { label: 'Sheets of paper', value: formatCount(sides.length / 2) },
          { label: 'Blank pages added', value: formatCount(blanks) },
        ],
      }
    })
  },
}
