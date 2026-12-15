// Remove Blank Pages (FileTool spec, made by createRemoveBlankPages).
//
// A page counts as blank when almost none of it is marked once it is drawn, so blank pages
// from scanners (paper texture, a speck of dust) are found as well as truly empty ones.
// Judging the marks is pure and tested here. Drawing the pages needs a canvas, so the tool's
// component passes in a measurer (src/tools/pdf/pdf-pages/pageInk.js) that opens the file with
// pdf.js and hands it, with a browser canvas, to measurePages() below. Blank pages are then
// removed the same way Delete PDF Pages removes pages: really gone from the file, the rest
// kept intact. A page pdf.js could not draw in full is never called blank.
import {
  PDF_ACCEPT, readPdfFile, assemblePages, finishPdf, pdfOutput, pdfFileName, guard, formatCount, formatPageList, plural,
  stopIfAborted, PdfToolError,
} from './pdf-pages-util.js'
import { formatNumber } from '../util.js'

/**
 * How much of a page may be marked for it to count as blank (share of its area, drawn with
 * INK_LONG_SIDE pixels on its longer side). Measured on A4 pages drawn by pdf.js (566 x 800 =
 * 452,800 pixels): a 2 pt speck marks about 4 pixels; a lone page number 7 to 50 in Node, and in
 * Chrome (which draws text a little heavier) up to 68 for "128" at 12 pt and about 80 for "1234"
 * or a bold "128"; a footer line such as "Page 3 of 12" about 130 in Node and 164 in Chrome; one
 * long line of 11 pt text about 970 to 1,100. 'scans' sits between the page numbers and the
 * footer line in both (about 100 pixels). The calibration tests in pdf-pages-blank.test.js check
 * these limits against such pages.
 */
export const BLANK_LEVELS = [
  { value: 'empty', label: 'Completely empty pages only', limit: 0 },
  { value: 'specks', label: 'Empty, or a stray speck (recommended)', limit: 0.000012 },
  { value: 'scans', label: 'Scanned blanks: some dust, or a lone page number, counts as blank', limit: 0.00022 },
  { value: 'loose', label: 'Nearly empty: one short line, such as a footer, counts as blank', limit: 0.001 },
]

/**
 * Share of the width and height ignored on each side with the "edges" option: about 8 mm at the
 * sides of an A4 page and 12 mm at its top and bottom. That covers scanner shadows and staple
 * marks. Punch holes sit further in (9 to 15 mm from the edge) and are still counted.
 */
export const EDGE = 0.04

/** Pixels on the longer side of a page drawn to be checked: enough to see a page number or a speck. */
export const INK_LONG_SIDE = 800

/** The pdf.js scale that draws a page of width x height points with INK_LONG_SIDE pixels on its longer side. */
export const inkScale = (width, height) => Math.min(4, INK_LONG_SIDE / Math.max(width, height, 1))

/**
 * Share of pixels that are marked in RGBA pixel data, once composited over white. A pixel is
 * marked when it is darker than `level` (0-255), or when any of its colour channels is more than
 * `contrast` away from the page's own colour (the most common value of each channel: white on
 * most pages, the paper tone on a scan). The second test sees light but clearly coloured content
 * (yellow text, a highlighted block, pale blue rules) that is not dark; for greys on a white
 * page both tests agree, since 255 - 55 = 200. `edge` leaves out that share of the width and
 * height on each side.
 */
export function inkRatio(data, width, height, { level = 200, edge = 0, contrast = 55 } = {}) {
  const ex = Math.floor(width * edge)
  const ey = Math.floor(height * edge)
  // The page's own colour: the most common value of each channel (the lighter one on a tie).
  const counts = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  for (let y = ey; y < height - ey; y++) {
    let i = (y * width + ex) * 4
    for (let x = ex; x < width - ex; x++, i += 4) {
      const alpha = data[i + 3] / 255
      const white = 255 * (1 - alpha)
      counts[0][Math.round(data[i] * alpha + white)]++
      counts[1][Math.round(data[i + 1] * alpha + white)]++
      counts[2][Math.round(data[i + 2] * alpha + white)]++
    }
  }
  const paper = counts.map((count) => {
    let best = 255
    for (let v = 254; v >= 0; v--) if (count[v] > count[best]) best = v
    return best
  })
  let marked = 0
  let total = 0
  for (let y = ey; y < height - ey; y++) {
    let i = (y * width + ex) * 4
    for (let x = ex; x < width - ex; x++, i += 4) {
      const alpha = data[i + 3] / 255
      const white = 255 * (1 - alpha)
      const r = data[i] * alpha + white
      const g = data[i + 1] * alpha + white
      const b = data[i + 2] * alpha + white
      if (0.2126 * r + 0.7152 * g + 0.0722 * b < level
        || Math.abs(r - paper[0]) > contrast || Math.abs(g - paper[1]) > contrast || Math.abs(b - paper[2]) > contrast) marked++
      total++
    }
  }
  return total ? marked / total : 0
}

/** True for a page that was measured; false for one that could not be checked (null from the measurer). */
const isChecked = ratio => typeof ratio === 'number' && ratio >= 0

/** Indexes of pages whose marked share is at most `limit`. Pages that could not be checked are never blank. */
export function blankPageIndexes(ratios, limit) {
  const out = []
  ratios.forEach((ratio, i) => { if (isChecked(ratio) && ratio <= limit) out.push(i) })
  return out
}

/** "0.012%" for a share. */
export const formatInk = ratio => `${formatNumber(ratio * 100, ratio * 100 < 1 ? 3 : 1)}%`

/** A page marked more than this is kept at every level. */
const LOOSEST_LIMIT = Math.max(...BLANK_LEVELS.map(level => level.limit))

/**
 * True when a page draws a picture that pdf.js could not decode. pdf.js leaves such a picture
 * out and carries on, so a page that is one scanned picture would be drawn as an empty sheet.
 * pdf.js keeps a failed picture as null: among the page's own objects, or, once several pages
 * share the picture, among the document's (ids starting "g_"), where the page's list of drawing
 * operators says whether this page uses it. Call it after the page is drawn and before
 * page.cleanup().
 */
async function hasUndrawnPicture(page, OPS) {
  const anyFailed = (objs) => {
    for (const [, data] of objs) if (data === null) return true
    return false
  }
  if (anyFailed(page.objs)) return true
  if (!anyFailed(page.commonObjs)) return false
  const { fnArray, argsArray } = await page.getOperatorList()
  for (let i = 0; i < fnArray.length; i++) {
    if (fnArray[i] !== OPS.paintImageXObject && fnArray[i] !== OPS.paintImageXObjectRepeat) continue
    const id = argsArray[i]?.[0]
    if (typeof id !== 'string' || !id.startsWith('g_')) continue
    const data = await new Promise((resolve) => { page.commonObjs.get(id, resolve) })
    if (data === null) return true
  }
  return false
}

/**
 * Draws every page of a document opened with pdf.js and measures it: one entry per page, in
 * page order, either its inkRatio() or null when the page looks blank only because a picture on
 * it could not be drawn. `canvas` is a canvas pdf.js can draw on (a DOM canvas in the browser,
 * @napi-rs/canvas in the Node tests) and is resized for each page; `OPS` is pdf.js's table of
 * drawing operators (pdfjs.OPS). Stops early, with fewer entries, once `signal` is aborted.
 */
export async function measurePages(jsDoc, { canvas, OPS, edge = 0, signal, progress } = {}) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const ratios = []
  for (let n = 1; n <= jsDoc.numPages; n++) {
    if (signal?.aborted) break
    const page = await jsDoc.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: inkScale(base.width, base.height) })
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, canvas, viewport }).promise
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const ratio = inkRatio(data, canvas.width, canvas.height, { edge })
    // Only a page that could be called blank needs the second look.
    ratios.push(ratio <= LOOSEST_LIMIT && await hasUndrawnPicture(page, OPS) ? null : ratio)
    page.cleanup()
    progress?.(n / jsDoc.numPages, `Checking page ${n} of ${jsDoc.numPages}`)
  }
  return ratios
}

/**
 * The Remove Blank Pages spec. measureInk(bytes, { edge, signal, progress }) must resolve to one
 * entry per page, in page order: the page's inkRatio(), or null for a page that could not be
 * checked (it is kept, and the result says so). measurePages() makes such a list.
 */
export function createRemoveBlankPages(measureInk) {
  return {
    accept: PDF_ACCEPT,
    dropLabel: 'Drop a PDF to remove its blank pages',
    actionLabel: 'Remove blank pages',
    options: [
      { key: 'level', label: 'What counts as blank', type: 'select', default: 'specks', wide: true, choices: BLANK_LEVELS.map(({ value, label }) => ({ value, label })) },
      { key: 'edges', label: 'Ignore marks near the edges', type: 'toggle', default: false, help: 'For scans: shadows and staple marks at the very edge of the page are not counted. Punch holes are further in and still count.' },
    ],
    notes: [
      'Every page is drawn in your browser and checked for marks, so blank pages from a scanner are found too. The table shows how much of each page is marked.',
      'Very faint marks, such as a light grey watermark or a pale tint on a white page, are not counted, so a page that holds nothing else is treated as blank. Look through the table before you download.',
      'Removed pages are deleted from the file itself. Bookmarks, links and form fields of the pages you keep still work.',
    ],
    async run(files, options, { progress, signal } = {}) {
      return guard(async () => {
        progress?.(0.02, 'Reading the PDF')
        const { doc, bytes, name } = await readPdfFile(files[0])
        const count = doc.getPageCount()
        const ratios = await measureInk(bytes.slice(), {
          edge: options.edges ? EDGE : 0,
          signal,
          progress: (fraction, label) => progress?.(0.05 + fraction * 0.8, label),
        })
        stopIfAborted(signal)
        if (!Array.isArray(ratios) || ratios.length !== count) throw new PdfToolError('The pages could not be checked.')
        const limit = (BLANK_LEVELS.find(l => l.value === options.level) || BLANK_LEVELS[1]).limit
        const blank = blankPageIndexes(ratios, limit)
        const isBlank = new Set(blank)
        // Pages with a picture that could not be drawn: they may not be blank at all, so they stay.
        const unchecked = []
        ratios.forEach((ratio, i) => { if (!isChecked(ratio)) unchecked.push(i) })
        const table = {
          columns: ['Page', 'Marked', 'Result'],
          rows: ratios.map((ratio, i) => (isChecked(ratio)
            ? [String(i + 1), formatInk(ratio), isBlank.has(i) ? 'Blank: removed' : 'Kept']
            : [String(i + 1), 'Not checked', 'Kept: a picture on it could not be drawn'])),
        }
        const stats = [
          { label: 'Pages checked', value: formatCount(count - unchecked.length) },
          ...(unchecked.length ? [{ label: 'Not checked', value: formatCount(unchecked.length) }] : []),
          { label: 'Blank pages', value: formatCount(blank.length) },
          { label: 'Pages left', value: formatCount(count - blank.length) },
        ]
        const one = unchecked.length === 1
        const uncheckedNote = unchecked.length
          ? ` ${one ? 'Page' : 'Pages'} ${formatPageList(unchecked)} ${one ? 'has' : 'have'} a picture that could not be drawn here (some scans are stored in a format this tool cannot read), so ${one ? 'it was' : 'they were'} kept without being checked.`
          : ''
        if (!blank.length) {
          const found = unchecked.length === count ? 'Nothing was removed.' : 'No blank pages were found, so nothing was removed. If you expected some, choose a looser setting.'
          return { note: `${found}${uncheckedNote}`, stats, table }
        }
        if (blank.length === count) return { error: 'Every page looks blank, so nothing was removed.', table }
        assemblePages(doc, [doc], Array.from({ length: count }, (_, i) => i).filter(i => !isBlank.has(i)).map(page => ({ source: 0, page })), { signal })
        progress?.(0.9, 'Saving')
        const data = await finishPdf(doc)
        return {
          outputs: [pdfOutput(pdfFileName(name, 'no-blank-pages'), data)],
          stats,
          table,
          note: `Removed ${plural(blank.length, 'blank page')}: ${blank.length === 1 ? 'page' : 'pages'} ${formatPageList(blank)}.${uncheckedNote}`,
        }
      })
    },
  }
}
