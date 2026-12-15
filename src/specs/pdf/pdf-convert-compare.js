// Compare PDFs: what changed in the text (with the page of every change) and which pixels
// changed on each page. The text comparison uses the text tools' diff (jsdiff). DOM-free.
import { compareLines, collapseRows } from '../text/diff.js'
import { pageText } from './pdf-convert-text.js'

/**
 * Text units of a document: its paragraphs (so different line wrapping does not count as a
 * change) or its lines, each with the page it is on.
 * pages: [{ number, lines }] from readPdfText().
 */
export function textUnits(pages, by = 'paragraphs') {
  const units = []
  for (const page of pages) {
    const text = pageText(page.lines, by === 'lines' ? 'lines' : 'paragraphs')
    for (const part of text.split(by === 'lines' ? /\n/ : /\n{2,}/)) {
      const clean = part.replace(/\s+/g, ' ').trim()
      if (clean) units.push({ text: clean, page: page.number })
    }
  }
  return units
}

/**
 * Compares two documents' text. Returns { rows, stats } where rows come from compareLines()
 * (type same | removed | added, with word-level parts on changed lines) plus oldPage/newPage,
 * collapsed to `context` unchanged rows around each change ({ type: 'skip', count } between).
 */
export function compareTexts(unitsA, unitsB, { ignoreCase = false, ignoreWhitespace = true, context = 2 } = {}) {
  const a = unitsA.map(u => u.text).join('\n')
  const b = unitsB.map(u => u.text).join('\n')
  const { rows, stats } = compareLines(a, b, { ignoreCase, ignoreWhitespace })
  const withPages = rows.map(r => ({ ...r, oldPage: r.oldNo ? unitsA[r.oldNo - 1]?.page ?? null : null, newPage: r.newNo ? unitsB[r.newNo - 1]?.page ?? null : null }))
  const changedPages = { old: new Set(), new: new Set() }
  for (const r of withPages) {
    if (r.type === 'removed' && r.oldPage) changedPages.old.add(r.oldPage)
    if (r.type === 'added' && r.newPage) changedPages.new.add(r.newPage)
  }
  return {
    rows: collapseRows(withPages, context),
    stats: { ...stats, identical: stats.added === 0 && stats.removed === 0 },
    changedPages: { old: [...changedPages.old].sort((x, y) => x - y), new: [...changedPages.new].sort((x, y) => x - y) },
  }
}

/**
 * Compares two pictures of the same size ({ data: RGBA bytes, width, height }).
 * A pixel counts as changed when its colour differs by more than `threshold` (0–765, summed over
 * red, green and blue), which ignores the soft edges of text. Returns { changed, total, ratio,
 * image, bounds } where image shows the new page faded with changed pixels in red, and bounds is
 * the rectangle around all changes (or null).
 */
export function diffPixels(a, b, { threshold = 60 } = {}) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('The pictures must be the same size.')
  const { width, height } = a
  const total = width * height
  const image = new Uint8ClampedArray(total * 4)
  let changed = 0
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let p = 0, i = 0; p < total; p++, i += 4) {
    const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])
    if (d > threshold) {
      changed++
      image[i] = 229; image[i + 1] = 50; image[i + 2] = 45; image[i + 3] = 255
      const x = p % width
      const y = (p - x) / width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    } else {
      // Faded grey of the new page, so the changes stand out.
      const grey = (b.data[i] * 0.3 + b.data[i + 1] * 0.59 + b.data[i + 2] * 0.11)
      const faded = 255 - (255 - grey) * 0.25
      image[i] = faded; image[i + 1] = faded; image[i + 2] = faded; image[i + 3] = 255
    }
  }
  return { changed, total, ratio: total ? changed / total : 0, image, bounds: maxX >= 0 ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null }
}

/** "0.4%" with a floor so a few pixels never show as 0%. */
export function changedLabel(ratio) {
  if (!ratio) return 'No change'
  const pct = ratio * 100
  return pct < 0.1 ? 'Under 0.1%' : `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`
}
