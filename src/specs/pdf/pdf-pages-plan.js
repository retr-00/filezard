// Page plans for the visual page organizer (Organize PDF Pages, Reorder PDF Pages and PDF Page
// Studio). A plan is the list of page cards the user arranges. Editing it is pure array work,
// tested on its own; buildPlanPdf() turns a plan into a PDF with assemblePages, so the result
// keeps the bookmarks, links and form fields of the first PDF's pages and really drops pages
// that were deleted.
//
// Plan items:
//   { id, source, page, rotate }       page `page` (0-based) of sources[source], turned `rotate`
//                                      degrees clockwise on top of its own rotation
//   { id, blank: true, width, height, rotate }   an empty page (size in points)
// Sources: { kind: 'pdf', bytes, name } or { kind: 'image', bytes, type: 'image/png' | 'image/jpeg', name }.
import {
  loadPdf, assemblePages, finishPdf, parsePageList, normalizeRotation, newDocumentLike, PAPER_SIZES, PdfToolError,
  stopIfAborted, plural,
} from './pdf-pages-util.js'
import { jpegOrientation, jpegForPdf } from './pdf-pages-jpeg.js'

export { jpegOrientation }

let counter = 0
/** A new id for a plan item (unique while the page is open). */
export const newItemId = () => `item-${++counter}`

/** One card per page of a source. */
export function itemsForSource(source, pageCount) {
  return Array.from({ length: pageCount }, (_, page) => ({ id: newItemId(), source, page, rotate: 0 }))
}

/** A blank page card, A4 unless a size is given. */
export function blankItem([width, height] = PAPER_SIZES.a4.size) {
  return { id: newItemId(), blank: true, width, height, rotate: 0 }
}

const asSet = ids => (ids instanceof Set ? ids : new Set(ids))

/**
 * Moves the chosen items, in their current order, so they land where position `to` is now
 * (0 = the start, items.length = the end). Positions count the list before the move.
 */
export function moveItems(items, ids, to) {
  const chosen = asSet(ids)
  const moving = items.filter(it => chosen.has(it.id))
  if (!moving.length) return items
  const rest = items.filter(it => !chosen.has(it.id))
  const at = items.slice(0, Math.max(0, Math.min(items.length, to))).filter(it => !chosen.has(it.id)).length
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)]
}

/** Moves the chosen items, in their current order, so the first of them ends up at position `index` (0-based). */
export function moveItemsTo(items, ids, index) {
  const chosen = asSet(ids)
  const moving = items.filter(it => chosen.has(it.id))
  if (!moving.length) return items
  const rest = items.filter(it => !chosen.has(it.id))
  const at = Math.max(0, Math.min(rest.length, Math.round(index) || 0))
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)]
}

/** Swaps one item with its neighbour (delta -1 or +1); unchanged at either end. */
export function nudgeItem(items, id, delta) {
  const i = items.findIndex(it => it.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= items.length) return items
  const out = [...items]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

/** Turns the chosen items by delta degrees (clockwise, a multiple of 90). */
export function rotateItems(items, ids, delta) {
  const chosen = asSet(ids)
  return items.map(it => (chosen.has(it.id) ? { ...it, rotate: normalizeRotation((it.rotate || 0) + delta) } : it))
}

export function removeItems(items, ids) {
  const chosen = asSet(ids)
  return items.filter(it => !chosen.has(it.id))
}

/** Puts a copy (with a new id) right after each chosen item. */
export function duplicateItems(items, ids) {
  const chosen = asSet(ids)
  return items.flatMap(it => (chosen.has(it.id) ? [it, { ...it, id: newItemId() }] : [it]))
}

/** Inserts an item at a position (0 = start). */
export function insertItem(items, item, at = items.length) {
  const i = Math.max(0, Math.min(items.length, at))
  return [...items.slice(0, i), item, ...items.slice(i)]
}

/**
 * Reverses the order of the chosen items within the places they occupy (two or more chosen),
 * or of the whole list (nothing or one item chosen).
 */
export function reverseItems(items, ids = []) {
  const chosen = asSet(ids)
  const picked = items.filter(it => chosen.has(it.id))
  if (picked.length < 2) return [...items].reverse()
  const reversed = [...picked].reverse()
  let k = 0
  return items.map(it => (chosen.has(it.id) ? reversed[k++] : it))
}

/** Puts pages back in their original order: by source, then page; blank pages at the end. */
export function originalOrder(items) {
  return [...items].sort((a, b) => (a.blank ? 1 : 0) - (b.blank ? 1 : 0) || (a.source ?? 0) - (b.source ?? 0) || (a.page ?? 0) - (b.page ?? 0))
}

/**
 * Reorders by a typed list of current positions, such as "3, 1, 2, 5-8". Each card is used
 * once; cards that are not listed keep their order at the end. Returns { items, left } or { error }.
 */
export function orderFromText(items, text) {
  const parsed = parsePageList(text, items.length)
  if (parsed.error) return { error: parsed.error.replace('this PDF has', 'there are') }
  const seen = new Set()
  const listed = []
  for (const index of parsed.pages) if (!seen.has(index)) { seen.add(index); listed.push(items[index]) }
  const left = items.filter((_, i) => !seen.has(i))
  return { items: [...listed, ...left], left: left.length }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * Whether picture bytes are a PNG: by their signature when they start with a PNG or JPEG one
 * (a PNG saved as .jpg is still a PNG), otherwise by the MIME type.
 */
export function isPngPicture(bytes, type) {
  if (PNG_SIGNATURE.every((b, i) => bytes?.[i] === b)) return true
  if (bytes?.[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return false
  return type === 'image/png'
}

/** Page size for an image page: A4, turned to match the picture. */
export function imagePageSize(width, height) {
  const [short, long] = PAPER_SIZES.a4.size
  return width > height ? [long, short] : [short, long]
}

/**
 * Builds the PDF for a plan. The first added PDF that the plan still uses is rebuilt in place
 * (keeping its bookmarks, links and form fields for the pages that stay); pages from other
 * PDFs are copied in; images become A4 pages, scaled down to fit when they are larger.
 * Returns the PDF bytes.
 */
export async function buildPlanPdf(sources, items, { signal, progress } = {}) {
  if (!items.length) throw new PdfToolError('There are no pages to save. Add or keep at least one page.')
  const used = [...new Set(items.filter(it => !it.blank).map(it => it.source))]
  const docs = new Map()
  for (const [n, index] of used.entries()) {
    const source = sources[index]
    if (source?.kind !== 'pdf') continue
    stopIfAborted(signal)
    progress?.((n / Math.max(1, used.length)) * 0.5, `Reading ${source.name}`)
    docs.set(index, await loadPdf(source.bytes, source.name))
  }
  // The earliest added PDF that is still used is rebuilt in place.
  const firstPdf = [...docs.keys()].sort((x, y) => x - y)[0]
  const base = firstPdf !== undefined ? docs.get(firstPdf) : await newDocumentLike(null)
  const order = [base, ...[...docs.entries()].filter(([index]) => index !== firstPdf).map(([, doc]) => doc)]
  const position = new Map(order.map((doc, i) => [doc, i]))

  const images = new Map()
  const imageAt = async (index) => {
    if (!images.has(index)) {
      const source = sources[index]
      try {
        // JPEGs go in without their EXIF (GPS, camera), XMP and extra data; see pdf-pages-jpeg.js.
        images.set(index, isPngPicture(source.bytes, source.type) ? await base.embedPng(source.bytes) : await base.embedJpg(jpegForPdf(source.bytes)))
      } catch {
        throw new PdfToolError(`The picture “${source.name}” could not be read.`)
      }
    }
    return images.get(index)
  }

  const plan = []
  const drawings = []
  for (const [i, it] of items.entries()) {
    const rotate = normalizeRotation(it.rotate || 0)
    if (it.blank) {
      plan.push({ blank: { width: it.width, height: it.height }, rotate })
    } else if (sources[it.source]?.kind === 'image') {
      const image = await imageAt(it.source)
      const [width, height] = imagePageSize(image.width, image.height)
      plan.push({ blank: { width, height }, rotate })
      drawings.push({ at: i, image, width, height })
    } else {
      plan.push({ source: position.get(docs.get(it.source)), page: it.page, rotate })
    }
  }
  progress?.(0.6, 'Arranging pages')
  const pages = assemblePages(base, order, plan, { signal })
  for (const { at, image, width, height } of drawings) {
    const scale = Math.min(1, width / image.width, height / image.height)
    const w = image.width * scale
    const h = image.height * scale
    pages[at].drawImage(image, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h })
  }
  progress?.(0.8, 'Saving')
  return finishPdf(base)
}

/** "12 pages from 2 files" for the organizer's summary line. */
export function planSummary(items, sources) {
  const files = new Set(items.filter(it => !it.blank).map(it => it.source)).size
  const blanks = items.filter(it => it.blank).length
  const parts = [plural(items.length, 'page')]
  if (sources.length > 1) parts.push(`from ${plural(files, 'file')}`)
  if (blanks) parts.push(`(${plural(blanks, 'blank page')})`)
  return parts.join(' ')
}
