// Shared helpers for the "pdf-pages" tools (DOM-free: pdf-lib only, so node --test runs them).
//
// - Opening PDFs with plain-language errors (encrypted, damaged, not a PDF).
// - Page lists typed by people: "1-3, 7, 10-", "last", "odd".
// - Page geometry that follows the CropBox and /Rotate, so "top" and "left" mean what the
//   reader sees on screen.
// - Rebuilding a document's page list in place (assemblePages) and then removing what no
//   longer belongs to it (prunePdf): pages that were left out are really gone from the file,
//   and links, bookmarks and form fields that pointed at them are cleaned up.
import {
  PDFDocument, PDFPage, PDFPageLeaf, PDFObjectCopier, PDFDict, PDFArray, PDFRef, PDFStream, PDFName, PDFNull, PDFNumber,
  PDFString, PDFHexString, PDFContentStream, EncryptedPDFError, degrees,
} from 'pdf-lib'
import { formatCount, plural } from '../text/spec-utils.js'

export { formatCount, plural }

export const PDF_ACCEPT = '.pdf,application/pdf'
export const MAX_OUTPUT_PAGES = 10000

/** An error whose message can be shown to the user as it is. */
export class PdfToolError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PdfToolError'
  }
}

const quoted = name => `“${name}”`

/** True when the first kilobyte holds the "%PDF-" signature. */
export function looksLikePdf(bytes) {
  const end = Math.min(bytes.length - 4, 1024)
  for (let i = 0; i < end; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) return true
  }
  return false
}

/** Loads PDF bytes with pdf-lib, or throws a PdfToolError that says what is wrong. */
export async function loadPdf(bytes, name = 'This file') {
  if (!bytes?.length || !looksLikePdf(bytes)) throw new PdfToolError(`${quoted(name)} is not a PDF file.`)
  let doc
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
    relinkPageTree(doc)
  } catch (e) {
    if (e instanceof EncryptedPDFError || /encrypted/i.test(String(e?.message))) {
      throw new PdfToolError(`${quoted(name)} is encrypted (it has a password or editing restrictions). Remove them with the Unlock PDF tool first, then try again.`)
    }
    throw new PdfToolError(`${quoted(name)} could not be read. The file may be damaged.`)
  }
  if (doc.getPageCount() === 0) throw new PdfToolError(`${quoted(name)} has no pages.`)
  return doc
}

/**
 * Points each page-tree node's /Parent at the node whose /Kids lists it. Some PDF writers get
 * /Parent wrong (for example pointing at the catalog); readers ignore it, but pdf-lib follows
 * it to find inherited attributes (MediaBox, Rotate, Resources) and then fails on every page.
 * Links that are already right are left alone. Returns how many were changed.
 */
export function relinkPageTree(doc) {
  const ctx = doc.context
  const PARENT = PDFName.of('Parent')
  const KIDS = PDFName.of('Kids')
  const rootRef = doc.catalog.get(PDFName.of('Pages'))
  const root = rootRef instanceof PDFRef ? ctx.lookup(rootRef) : null
  if (!(root instanceof PDFDict)) return 0
  let changed = 0
  if (root.has(PARENT)) {
    root.delete(PARENT)
    changed++
  }
  const seen = new Set([rootRef.toString()])
  const stack = [rootRef]
  while (stack.length) {
    const ref = stack.pop()
    const node = ctx.lookup(ref)
    const kids = node instanceof PDFDict ? ctx.lookup(node.get(KIDS)) : null
    if (!(kids instanceof PDFArray)) continue
    for (const kidRef of kids.asArray()) {
      if (!(kidRef instanceof PDFRef) || seen.has(kidRef.toString())) continue
      seen.add(kidRef.toString())
      const kid = ctx.lookup(kidRef)
      if (!(kid instanceof PDFDict)) continue
      if (kid.get(PARENT)?.toString() !== ref.toString()) {
        kid.set(PARENT, ref)
        changed++
      }
      if (kid.has(KIDS)) stack.push(kidRef)
    }
  }
  return changed
}

/**
 * Plain words for an error thrown while opening or saving a PDF, for tools that call pdf-lib
 * themselves (Merge, Split, Rotate, Page Numbers and Compress PDF). `name` is the file's name.
 */
export function pdfProblem(error, name) {
  if (error instanceof PdfToolError) return error.message
  const subject = name ? quoted(name) : 'This PDF'
  if (error instanceof EncryptedPDFError || /encrypted/i.test(String(error?.message))) {
    return `${subject} is encrypted (it has a password or editing restrictions). Remove them with the Unlock PDF tool first, then try again.`
  }
  return `${subject} could not be read. It may be damaged, or not be a PDF.`
}

/** Reads a File (browser or Node) and loads it: { doc, bytes, name }. */
export async function readPdfFile(file) {
  if (!file) throw new PdfToolError('Add a PDF file first.')
  const name = file.name || 'document.pdf'
  const bytes = new Uint8Array(await file.arrayBuffer())
  const doc = await loadPdf(bytes, name)
  return { doc, bytes, name }
}

/** Throws when the user pressed Stop (the file shell ignores whatever comes after). */
export function stopIfAborted(signal) {
  if (signal?.aborted) throw new PdfToolError('Stopped.')
}

/**
 * Runs a tool body and turns any failure into the { error } the file shell shows, in plain
 * words. Unexpected errors are logged for debugging but never shown raw.
 */
export async function guard(body) {
  try {
    return await body()
  } catch (e) {
    if (e instanceof PdfToolError) return { error: e.message }
    console.warn('PDF tool failed', e)
    return { error: 'The PDF could not be processed. It may be damaged, or use a feature this tool does not support.' }
  }
}

// ── Names ──────────────────────────────────────────────────────────────────

/** "Report 2024.pdf" -> "Report 2024" (characters that file systems reject become "-"). */
export function stemOf(name) {
  const stem = String(name || '')
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '-')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return stem || 'document'
}

/** "report.pdf" + "extracted" -> "report-extracted.pdf". */
export function pdfFileName(name, suffix = '') {
  return `${stemOf(name)}${suffix ? `-${suffix}` : ''}.pdf`
}

export const pdfOutput = (name, data) => ({ name, data, type: 'application/pdf' })

// ── Page lists ─────────────────────────────────────────────────────────────

const rangeOf = (from, to) => {
  const out = []
  if (from <= to) for (let i = from; i <= to; i++) out.push(i)
  else for (let i = from; i >= to; i--) out.push(i)
  return out
}

/**
 * Reads a page list such as "1-3, 7, 10-" for a document of `count` pages.
 * Accepts page numbers, ranges (4-9; 9-4 counts down; 10- runs to the end; -3 starts at 1),
 * the words first, last (or end), odd, even and all, separated by commas, semicolons or spaces.
 * Returns { pages, groups } with 0-based indexes in the order typed (each comma-separated item
 * is one group), or { error } in plain words.
 */
export function parsePageList(text, count) {
  const source = String(text ?? '')
    .toLowerCase()
    .replace(/[‐-―−]/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/\s*-\s*/g, '-')
    .trim()
  if (!source) return { error: 'Enter the pages, for example 1-3, 7.' }
  const groups = []
  const number = (part) => {
    if (part === 'first') return 1
    if (part === 'last' || part === 'end') return count
    return Number(part)
  }
  for (const token of source.split(/[\s,;]+/).filter(Boolean)) {
    if (token === 'all') { groups.push(rangeOf(1, count)); continue }
    if (token === 'odd' || token === 'even') {
      const pages = rangeOf(1, count).filter(n => n % 2 === (token === 'odd' ? 1 : 0))
      if (!pages.length) return { error: `This PDF has no ${token} pages.` }
      groups.push(pages)
      continue
    }
    const m = /^(\d+|first|last|end)?(-)?(\d+|first|last|end)?$/.exec(token)
    if (!m || (!m[1] && !m[3]) || (!m[2] && m[1] && m[3])) return { error: `“${token}” is not a page number or a range.` }
    const from = m[1] ? number(m[1]) : 1
    const to = m[2] ? (m[3] ? number(m[3]) : count) : from
    for (const n of [from, to]) {
      if (!Number.isSafeInteger(n) || n < 1) return { error: 'Page numbers start at 1.' }
      if (n > count) return { error: `There is no page ${formatCount(n)}: this PDF has ${plural(count, 'page')}.` }
    }
    groups.push(rangeOf(from, to))
  }
  const zeroBased = groups.map(group => group.map(n => n - 1))
  return { groups: zeroBased, pages: zeroBased.flat() }
}

/** Sorted, de-duplicated copy of a list of page indexes. */
export const uniqueSorted = pages => [...new Set(pages)].sort((a, b) => a - b)

/** 0-based indexes -> "1-3, 5, 8-9" (1-based, ranges joined with an en dash). */
export function formatPageList(pages) {
  const sorted = uniqueSorted(pages)
  const parts = []
  for (let i = 0; i < sorted.length; i++) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    parts.push(j > i ? `${sorted[i] + 1}–${sorted[j] + 1}` : `${sorted[i] + 1}`)
    i = j
  }
  return parts.join(', ')
}

export const PAGE_SCOPES = [
  { value: 'all', label: 'All pages' },
  { value: 'odd', label: 'Odd pages (1, 3, 5…)' },
  { value: 'even', label: 'Even pages (2, 4, 6…)' },
  { value: 'skip-first', label: 'All but the first page' },
  { value: 'first', label: 'First page only' },
  { value: 'last', label: 'Last page only' },
  { value: 'custom', label: 'Pages I choose' },
]

/** Option pair for "which pages": a scope select plus a page list shown for "Pages I choose". */
export function scopeOptions({ label = 'Pages', scopes, defaultScope = 'all' } = {}) {
  const choices = scopes ? PAGE_SCOPES.filter(s => scopes.includes(s.value)) : PAGE_SCOPES
  return [
    { key: 'scope', label, type: 'select', default: defaultScope, choices },
    {
      key: 'pageList', label: 'Page numbers', type: 'text', default: '', placeholder: 'e.g. 1-3, 7, 10-',
      help: 'Commas between pages; ranges like 4-9 or 10- (to the end).', show: v => v.scope === 'custom',
    },
  ]
}

/** The 0-based pages a scope selects, sorted: { pages } or { error }. */
export function scopePages(scope, pageList, count) {
  const all = rangeOf(0, count - 1)
  switch (scope) {
    case 'odd': return { pages: all.filter(i => i % 2 === 0) }
    case 'even': {
      const pages = all.filter(i => i % 2 === 1)
      return pages.length ? { pages } : { error: 'This PDF has only one page, so it has no even pages.' }
    }
    case 'skip-first': return count > 1 ? { pages: all.slice(1) } : { error: 'This PDF has only one page.' }
    case 'first': return { pages: [0] }
    case 'last': return { pages: [count - 1] }
    case 'custom': {
      const parsed = parsePageList(pageList, count)
      return parsed.error ? parsed : { pages: uniqueSorted(parsed.pages) }
    }
    default: return { pages: all }
  }
}

// ── Units and paper ────────────────────────────────────────────────────────

export const UNIT_CHOICES = [
  { value: 'mm', label: 'Millimetres' },
  { value: 'in', label: 'Inches' },
  { value: 'pt', label: 'Points (1/72 in)' },
]

/** A length in mm, inches or points, in PDF points. */
export function toPoints(value, unit = 'mm') {
  const n = Number(value) || 0
  if (unit === 'in') return n * 72
  if (unit === 'pt') return n
  return (n * 72) / 25.4
}

/** PDF points in mm, inches or points, rounded for display. */
export function fromPoints(points, unit = 'mm') {
  if (unit === 'in') return Math.round((points / 72) * 100) / 100
  if (unit === 'pt') return Math.round(points * 10) / 10
  return Math.round(((points * 25.4) / 72) * 10) / 10
}

/** Paper sizes in points, portrait. */
export const PAPER_SIZES = {
  a3: { label: 'A3 (297 × 420 mm)', size: [841.89, 1190.55] },
  a4: { label: 'A4 (210 × 297 mm)', size: [595.28, 841.89] },
  a5: { label: 'A5 (148 × 210 mm)', size: [419.53, 595.28] },
  b5: { label: 'B5 (176 × 250 mm)', size: [498.9, 708.66] },
  letter: { label: 'Letter (8.5 × 11 in)', size: [612, 792] },
  legal: { label: 'Legal (8.5 × 14 in)', size: [612, 1008] },
  tabloid: { label: 'Tabloid (11 × 17 in)', size: [792, 1224] },
}

export const paperChoices = (keys = Object.keys(PAPER_SIZES)) => keys.map(value => ({ value, label: PAPER_SIZES[value].label }))

// ── Geometry ───────────────────────────────────────────────────────────────

/** Any angle -> 0, 90, 180 or 270 (rounded to a quarter turn, as /Rotate must be). */
export function normalizeRotation(angle) {
  const quarter = Math.round((Number(angle) || 0) / 90) * 90
  return ((quarter % 360) + 360) % 360
}

const boxOf = r => ({
  x0: Math.min(r.x, r.x + r.width), y0: Math.min(r.y, r.y + r.height),
  x1: Math.max(r.x, r.x + r.width), y1: Math.max(r.y, r.y + r.height),
})

/**
 * The visible area of a page (CropBox clipped to MediaBox, as PDF readers and pdf.js use it)
 * in PDF user space, its /Rotate, and its size as displayed.
 */
export function pageFrame(page) {
  const media = boxOf(page.getMediaBox())
  const crop = boxOf(page.getCropBox())
  let box = {
    x0: Math.max(media.x0, crop.x0), y0: Math.max(media.y0, crop.y0),
    x1: Math.min(media.x1, crop.x1), y1: Math.min(media.y1, crop.y1),
  }
  if (box.x1 - box.x0 <= 0 || box.y1 - box.y0 <= 0) box = media
  const rotation = normalizeRotation(page.getRotation().angle)
  const width = box.x1 - box.x0
  const height = box.y1 - box.y0
  const turned = rotation === 90 || rotation === 270
  return { ...box, width, height, rotation, displayWidth: turned ? height : width, displayHeight: turned ? width : height }
}

/**
 * PDF user-space point of a point on the page as displayed, measured from the displayed
 * bottom-left corner (x to the right, y up). /Rotate turns the page clockwise for display,
 * so the display axes are the PDF axes turned counter-clockwise by the rotation.
 */
export function toPdfPoint(frame, dx, dy) {
  const { x0, y0, x1, y1, rotation } = frame
  switch (rotation) {
    case 90: return { x: x1 - dy, y: y0 + dx }
    case 180: return { x: x1 - dx, y: y1 - dy }
    case 270: return { x: x0 + dy, y: y1 - dx }
    default: return { x: x0 + dx, y: y0 + dy }
  }
}

/** Margins measured on the page as displayed -> margins of the unrotated PDF box. */
export function marginsToPdf({ top = 0, right = 0, bottom = 0, left = 0 }, rotation) {
  switch (normalizeRotation(rotation)) {
    case 90: return { left: top, right: bottom, bottom: left, top: right }
    case 180: return { left: right, right: left, bottom: top, top: bottom }
    case 270: return { left: bottom, right: top, top: left, bottom: right }
    default: return { top, right, bottom, left }
  }
}

/**
 * How to draw an embedded page (an XObject of width w and height h, unrotated) so that it
 * appears upright as the reader would see it, scaled by s, with the bottom-left corner of
 * the displayed result at (x, y). Returns the options for pdf-lib's page.drawPage().
 */
export function uprightPlacement(rotation, w, h, s, x, y) {
  switch (normalizeRotation(rotation)) {
    case 90: return { x, y: y + w * s, xScale: s, yScale: s, rotate: degrees(-90) }
    case 180: return { x: x + w * s, y: y + h * s, xScale: s, yScale: s, rotate: degrees(-180) }
    case 270: return { x: x + h * s, y, xScale: s, yScale: s, rotate: degrees(-270) }
    default: return { x, y, xScale: s, yScale: s, rotate: degrees(0) }
  }
}

/** pdf-lib bounding box (for embedPages) of a page's visible area. */
export const frameBounds = frame => ({ left: frame.x0, bottom: frame.y0, right: frame.x1, top: frame.y1 })

/** True when a page has a content stream that embedPages can read (blank pages have none). */
export function hasContent(page) {
  const contents = page.node.Contents()
  if (contents instanceof PDFArray) return contents.size() > 0
  return contents instanceof PDFStream
}

/**
 * Surrounds a page's content with extra operators: `before` runs first and `after` last,
 * inside a saved graphics state (the content keeps its own q/Q balance).
 */
export function wrapPageContent(page, before, after = []) {
  const ctx = page.doc.context
  page.node.normalize()
  if (!(page.node.Contents() instanceof PDFArray)) return false
  const start = ctx.register(PDFContentStream.of(ctx.obj({}), before))
  const end = ctx.register(PDFContentStream.of(ctx.obj({}), after))
  return page.node.wrapContentStreams(start, end)
}

const ANNOT_POINT_KEYS = ['Rect', 'QuadPoints', 'Vertices', 'L', 'CL']

/** Moves and scales a page's annotations with its content: (x, y) -> (s*x + tx, s*y + ty). */
export function transformAnnotations(page, s, tx, ty) {
  const annots = page.node.Annots()
  if (!annots) return
  const ctx = page.doc.context
  const pairs = (array) => {
    if (!(array instanceof PDFArray)) return null
    const values = array.asArray().map(v => ctx.lookup(v)?.asNumber?.())
    if (values.some(v => typeof v !== 'number')) return null
    return values.map((v, i) => (i % 2 === 0 ? s * v + tx : s * v + ty))
  }
  for (let i = 0; i < annots.size(); i++) {
    const annot = annots.lookup(i)
    if (!(annot instanceof PDFDict)) continue
    for (const key of ANNOT_POINT_KEYS) {
      const name = PDFName.of(key)
      const next = pairs(annot.lookup(name))
      if (next) annot.set(name, ctx.obj(next))
    }
    const ink = annot.lookup(PDFName.of('InkList'))
    if (ink instanceof PDFArray) {
      annot.set(PDFName.of('InkList'), ctx.obj(ink.asArray().map(stroke => pairs(ctx.lookup(stroke)) || [])))
    }
    const rd = annot.lookup(PDFName.of('RD'))
    if (rd instanceof PDFArray) {
      const values = rd.asArray().map(v => ctx.lookup(v)?.asNumber?.())
      if (values.every(v => typeof v === 'number')) annot.set(PDFName.of('RD'), ctx.obj(values.map(v => v * s)))
    }
  }
}

/** Removes the print-production boxes (Bleed, Trim, Art) after a page's size changes. */
export function dropProductionBoxes(page) {
  for (const key of ['BleedBox', 'TrimBox', 'ArtBox']) page.node.delete(PDFName.of(key))
}

// ── Rebuilding the page list ───────────────────────────────────────────────

const INHERITABLE = ['Resources', 'MediaBox', 'CropBox', 'Rotate']

/** Copies inherited page attributes onto the page itself, so it can move in the page tree. */
function localizeInheritable(leaf) {
  for (const key of INHERITABLE) {
    const name = PDFName.of(key)
    if (leaf.get(name) !== undefined) continue
    const value = leaf.getInheritableAttribute(name)
    if (value !== undefined) leaf.set(name, value)
  }
}

/** A second page object that shows the same content (for duplicated pages). */
function clonePage(doc, page) {
  const ctx = doc.context
  const leaf = page.node.clone()
  const contents = leaf.lookup(PDFName.of('Contents'))
  if (contents instanceof PDFArray) leaf.set(PDFName.of('Contents'), ctx.obj(contents.asArray()))
  const ref = ctx.register(leaf)
  const annots = leaf.lookup(PDFName.of('Annots'))
  if (annots instanceof PDFArray) {
    const copies = []
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i)
      if (!(annot instanceof PDFDict)) continue
      const copy = annot.clone(ctx)
      copy.delete(PDFName.of('Popup'))
      copy.delete(PDFName.of('Parent'))
      if (copy.get(PDFName.of('P'))) copy.set(PDFName.of('P'), ref)
      copies.push(ctx.register(copy))
    }
    leaf.set(PDFName.of('Annots'), ctx.obj(copies))
  }
  return PDFPage.of(leaf, ref, doc)
}

/**
 * A copier from another document that does not follow references to that document's pages
 * outside `keep` (links to other pages, a form field's widgets on other pages). They point at
 * a stand-in page that prunePdf treats as removed, so links to them are deleted. Without this,
 * every page reachable through "next page" links would be copied each time, then thrown away.
 */
function copierFor(src, base, keep) {
  const copier = PDFObjectCopier.for(src.context, base.context)
  // traversedObjects is pdf-lib's map of objects already copied; without it, copy everything.
  if (copier.traversedObjects instanceof Map) {
    const stub = base.context.register(base.context.obj({ Type: 'Page' }))
    for (const page of src.getPages()) if (!keep.has(page.ref)) copier.traversedObjects.set(page.ref, stub)
  }
  return copier
}

/**
 * Rebuilds the page list of `base` from a plan, in place:
 *   { source, page, rotate? }   page `page` (0-based) of sources[source], turned `rotate`
 *                               more degrees clockwise
 *   { blank: { width, height } }  a new empty page
 * Pages of `base` itself (when it is one of the sources) are reused, so bookmarks, links and
 * form fields that point at them keep working; a page used twice is cloned. Pages of other
 * documents are copied in. Call prunePdf (finishPdf does) before saving, so that pages left
 * out are removed from the file. Returns the new pages.
 */
export function assemblePages(base, sources, plan, { signal } = {}) {
  if (!plan.length) throw new PdfToolError('There are no pages left to save.')
  if (plan.length > MAX_OUTPUT_PAGES) throw new PdfToolError(`That would make ${plural(plan.length, 'page')}; the limit is ${formatCount(MAX_OUTPUT_PAGES)}.`)
  const ctx = base.context
  const ownPages = base.getPages()
  const sourcePages = sources.map(src => (src === base ? ownPages : src.getPages()))
  for (const page of ownPages) localizeInheritable(page.node)
  // Each page's own rotation, read before anything is changed: a page used twice must not
  // pass the turn given to its first use on to its copy.
  const ownAngles = new Map(ownPages.map(page => [page.ref, normalizeRotation(page.getRotation().angle)]))
  for (let i = ownPages.length - 1; i >= 0; i--) base.removePage(i)
  // Page labels are keyed by page position, which no longer holds.
  base.catalog.delete(PDFName.of('PageLabels'))

  const used = new Set()
  const copiers = new Map()
  const added = []
  for (const item of plan) {
    stopIfAborted(signal)
    let page
    let angle = 0
    if (item.blank) {
      page = base.addPage([item.blank.width, item.blank.height])
    } else {
      const src = sources[item.source]
      const original = sourcePages[item.source]?.[item.page]
      if (!src || !original) throw new Error(`Plan points at a missing page (${item.source}:${item.page})`)
      if (src === base) {
        angle = ownAngles.get(original.ref)
        page = used.has(original.ref) ? clonePage(base, original) : original
        used.add(original.ref)
      } else {
        // Pages of other documents are never changed, so their rotation is still the original.
        angle = normalizeRotation(original.getRotation().angle)
        if (!copiers.has(item.source)) {
          const keep = new Set(plan.filter(it => !it.blank && it.source === item.source).map(it => sourcePages[item.source][it.page]?.ref))
          copiers.set(item.source, copierFor(src, base, keep))
        }
        const ref = copiers.get(item.source).copy(original.ref)
        const copied = PDFPage.of(ctx.lookup(ref, PDFPageLeaf), ref, base)
        page = used.has(ref) ? clonePage(base, copied) : copied
        used.add(ref)
      }
      base.addPage(page)
    }
    const target = normalizeRotation(angle + (item.rotate || 0))
    if (normalizeRotation(page.getRotation().angle) !== target) page.setRotation(degrees(target))
    added.push(page)
  }
  return added
}

const isPageLeaf = obj => obj instanceof PDFPageLeaf || (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Page'))

const isText = value => value instanceof PDFString || value instanceof PDFHexString

/** The text of a PDF string, or null when it cannot be decoded. */
function textOf(value) {
  try {
    return value.decodeText()
  } catch {
    return null
  }
}

/**
 * The document's named destinations: names from the /Dests dictionary (PDF 1.1) and strings
 * from the /Names /Dests tree (what LaTeX and most tools write), each mapped to its destination.
 */
function namedDestinations(doc) {
  const ctx = doc.context
  const byName = new Map()
  const byString = new Map()
  const dests = doc.catalog.lookup(PDFName.of('Dests'))
  if (dests instanceof PDFDict) for (const [key, value] of dests.entries()) byName.set(key, value)
  const names = doc.catalog.lookup(PDFName.of('Names'))
  const stack = [[names instanceof PDFDict ? names.lookup(PDFName.of('Dests')) : undefined, 0]]
  const seen = new Set()
  while (stack.length) {
    const [node, depth] = stack.pop()
    if (!(node instanceof PDFDict) || seen.has(node) || depth > 32) continue
    seen.add(node)
    const pairs = node.lookup(PDFName.of('Names'))
    if (pairs instanceof PDFArray) {
      for (let i = 0; i + 1 < pairs.size(); i += 2) {
        const key = pairs.lookup(i)
        const text = isText(key) ? textOf(key) : null
        if (text !== null) byString.set(text, pairs.get(i + 1))
      }
    }
    const kids = node.lookup(PDFName.of('Kids'))
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) stack.push([kids.lookup(i), depth + 1])
  }
  return { byName, byString }
}

/**
 * The destination array of a link annotation or bookmark: an explicit one, or the one a named
 * destination stands for (when `named` from namedDestinations() is given).
 */
function destinationOf(ctx, dict, named) {
  let dest = dict.get(PDFName.of('Dest'))
  const action = dict.lookup(PDFName.of('A'))
  if (dest === undefined && action instanceof PDFDict && action.get(PDFName.of('S')) === PDFName.of('GoTo')) dest = action.get(PDFName.of('D'))
  let value = dest instanceof PDFRef ? ctx.lookup(dest) : dest
  if (named && value instanceof PDFName && named.byName.has(value)) value = ctx.lookup(named.byName.get(value))
  else if (named && isText(value) && named.byString.has(textOf(value))) value = ctx.lookup(named.byString.get(textOf(value)))
  if (value instanceof PDFDict) return ctx.lookup(value.get(PDFName.of('D')))
  return value
}

const pointsNowhere = (ctx, dict, named) => {
  const dest = destinationOf(ctx, dict, named)
  return dest instanceof PDFArray && dest.size() > 0 && dest.get(0) === PDFNull
}

/** Every object number reachable from the trailer (the objects a reader can ever see). */
function reachableRefs(ctx, onRef) {
  const reachable = new Set()
  const stack = []
  const visitRef = (ref) => {
    if (reachable.has(ref)) return
    reachable.add(ref)
    const obj = ctx.lookup(ref)
    if (obj) stack.push(obj)
  }
  for (const root of [ctx.trailerInfo.Root, ctx.trailerInfo.Info]) {
    if (root instanceof PDFRef) visitRef(root)
    else if (root) stack.push(root)
  }
  while (stack.length) {
    const obj = stack.pop()
    if (obj instanceof PDFStream) { stack.push(obj.dict); continue }
    if (obj instanceof PDFDict) {
      for (const [key, value] of obj.entries()) {
        if (value instanceof PDFRef) { if (onRef?.(obj, key, value) !== false) visitRef(value) } else if (value instanceof PDFDict || value instanceof PDFArray) stack.push(value)
      }
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) {
        const value = obj.get(i)
        if (value instanceof PDFRef) { if (onRef?.(obj, i, value) !== false) visitRef(value) } else if (value instanceof PDFDict || value instanceof PDFArray) stack.push(value)
      }
    }
  }
  return reachable
}

/** Deletes every object no reader can reach (pdf-lib would otherwise save them all). */
export function collectGarbage(doc) {
  const ctx = doc.context
  const reachable = reachableRefs(ctx)
  let removed = 0
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!reachable.has(ref)) { ctx.delete(ref); removed++ }
  }
  return removed
}

/** Removes form fields whose widgets are no longer on any page (liveAnnots: refs still on pages). */
export function pruneFormFields(doc, liveAnnots) {
  const ctx = doc.context
  const acroForm = doc.catalog.lookup(PDFName.of('AcroForm'))
  if (!(acroForm instanceof PDFDict)) return
  const isWidget = dict => dict.get(PDFName.of('Subtype')) === PDFName.of('Widget')
  // Returns true when the field (or widget) should stay.
  const keep = (ref, depth = 0) => {
    const dict = ref instanceof PDFRef ? ctx.lookup(ref) : ref
    if (!(dict instanceof PDFDict) || depth > 50) return false
    const kids = dict.lookup(PDFName.of('Kids'))
    if (kids instanceof PDFArray) {
      for (let i = kids.size() - 1; i >= 0; i--) if (!keep(kids.get(i), depth + 1)) kids.remove(i)
      return kids.size() > 0
    }
    if (isWidget(dict)) return ref instanceof PDFRef && liveAnnots.has(ref)
    return true
  }
  const fields = acroForm.lookup(PDFName.of('Fields'))
  if (fields instanceof PDFArray) for (let i = fields.size() - 1; i >= 0; i--) if (!keep(fields.get(i))) fields.remove(i)
  const order = acroForm.lookup(PDFName.of('CO'))
  if (order instanceof PDFArray) {
    const reachable = reachableRefs(ctx)
    for (let i = order.size() - 1; i >= 0; i--) {
      const ref = order.get(i)
      if (ref instanceof PDFRef && !reachable.has(ref)) order.remove(i)
    }
  }
}

/** Calls visit(array) for every /Nums or /Names array of a number or name tree. */
function eachTreeLeaf(ctx, node, key, visit, depth = 0, seen = new Set()) {
  const dict = ctx.lookup(node)
  if (!(dict instanceof PDFDict) || seen.has(dict) || depth > 32) return
  seen.add(dict)
  const pairs = dict.lookup(PDFName.of(key))
  if (pairs instanceof PDFArray) visit(pairs)
  const kids = dict.lookup(PDFName.of('Kids'))
  if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) eachTreeLeaf(ctx, kids.get(i), key, visit, depth + 1, seen)
}

/**
 * Takes out of the logical structure (the tags of an accessible PDF) everything that belonged
 * only to removed pages: their marked content, their annotations and form widgets, and the
 * elements left empty, with their alternate text. Otherwise the structure tree would keep a
 * removed page's field values, link addresses and image descriptions in the file.
 * Runs before references to removed pages are cut, while /Pg still says where content is.
 */
function pruneStructTree(doc, isDeadPage, isLiveAnnot) {
  const ctx = doc.context
  const root = doc.catalog.lookup(PDFName.of('StructTreeRoot'))
  if (!(root instanceof PDFDict)) return
  const [K, Pg, Type, Obj] = ['K', 'Pg', 'Type', 'Obj'].map(name => PDFName.of(name))
  const removed = new Set()
  const judged = new Map()
  const dead = page => page instanceof PDFRef && isDeadPage(page)
  const pageOf = (dict, fallback) => (dict.get(Pg) instanceof PDFRef ? dict.get(Pg) : fallback)

  // Prunes the kids of an element (or of the root); returns whether any are left.
  const pruneKids = (holder, page, depth) => {
    const k = holder.get(K)
    if (k === undefined) return !dead(page)
    const list = k instanceof PDFRef ? ctx.lookup(k) : k
    if (list instanceof PDFArray) {
      const before = list.size()
      for (let i = list.size() - 1; i >= 0; i--) if (!keepKid(list.get(i), page, depth)) list.remove(i)
      return list.size() > 0 || (before === 0 && !dead(page))
    }
    if (keepKid(k, page, depth)) return true
    holder.delete(K)
    return false
  }

  const keepKid = (kid, page, depth) => {
    const value = kid instanceof PDFRef ? ctx.lookup(kid) : kid
    if (value instanceof PDFNumber) return !dead(page) // marked content on the element's page
    if (!(value instanceof PDFDict)) return true
    const type = value.get(Type)
    if (type === PDFName.of('MCR')) return !dead(pageOf(value, page))
    if (type === PDFName.of('OBJR')) {
      const obj = value.get(Obj)
      // An annotation (a dictionary) stays only if it is still on a page; an XObject goes with its page.
      if (obj instanceof PDFRef && ctx.lookup(obj) instanceof PDFDict) return isLiveAnnot(obj)
      return !dead(pageOf(value, page))
    }
    if (judged.has(value)) return judged.get(value)
    judged.set(value, true) // a loop in a damaged tree ends here
    const keep = depth > 256 || pruneKids(value, pageOf(value, undefined), depth + 1)
    judged.set(value, keep)
    if (!keep) removed.add(value)
    return keep
  }

  pruneKids(root, undefined, 0)
  if (!removed.size) return
  // The parent tree maps pages and annotations back to elements; drop entries for removed ones.
  const isGone = value => value === PDFNull || (value instanceof PDFDict && removed.has(value))
  eachTreeLeaf(ctx, root.get(PDFName.of('ParentTree')), 'Nums', (nums) => {
    for (let i = nums.size() - 2; i >= 0; i -= 2) {
      const value = nums.lookup(i + 1)
      if (value instanceof PDFArray) {
        for (let j = 0; j < value.size(); j++) if (isGone(value.lookup(j))) value.set(j, PDFNull)
        if (value.size() && !value.asArray().every(v => v === PDFNull)) continue
      } else if (!isGone(value)) continue
      nums.remove(i + 1)
      nums.remove(i)
    }
  })
  eachTreeLeaf(ctx, root.get(PDFName.of('IDTree')), 'Names', (names) => {
    for (let i = names.size() - 2; i >= 0; i -= 2) {
      if (isGone(names.lookup(i + 1))) { names.remove(i + 1); names.remove(i) }
    }
  })
}

/**
 * Removes every trace of annotations that were taken off their pages (Flatten PDF): the parts of
 * the logical structure (tags) that pointed at them, emptied elements and their parent-tree
 * entries included, and any other reference left to them (a reply's /IRT, a pop-up's /Parent,
 * an action's target). collectGarbage() then drops them with their contents (comment text, field
 * values). `removed`: the annotations' references. Returns how many other references were cut.
 */
export function forgetAnnotations(doc, removed) {
  if (!removed?.size) return 0
  pruneStructTree(doc, () => false, ref => !removed.has(ref))
  let cut = 0
  reachableRefs(doc.context, (container, key, ref) => {
    if (!removed.has(ref)) return true
    if (container instanceof PDFArray) container.set(key, PDFNull)
    else container.delete(key)
    cut++
    return false
  })
  return cut
}

/**
 * Removes bookmarks that went to removed pages, unless they still hold bookmarks that work,
 * and headings whose bookmarks were all removed. Recounts what stays.
 */
function pruneOutline(doc, named) {
  const ctx = doc.context
  const root = doc.catalog.lookup(PDFName.of('Outlines'))
  if (!(root instanceof PDFDict)) return
  const [First, Last, Next, Prev, Count, Dest, A] = ['First', 'Last', 'Next', 'Prev', 'Count', 'Dest', 'A'].map(name => PDFName.of(name))
  const seen = new Set()
  const isOpen = item => (ctx.lookup(item.get(Count))?.asNumber?.() ?? 0) > 0
  // Prunes the children of `parent`; returns how many of its descendants show when it is open.
  const prune = (parent, depth) => {
    if (depth > 64) return 0 // deeper than any real outline: left as it is
    const kept = []
    let ref = parent.get(First)
    while (ref instanceof PDFRef && !seen.has(ref)) {
      seen.add(ref)
      const item = ctx.lookup(ref)
      if (!(item instanceof PDFDict)) break
      const next = item.get(Next)
      const hadKids = item.get(First) !== undefined
      const shown = prune(item, depth + 1)
      const hasKids = item.get(First) !== undefined
      const nowhere = pointsNowhere(ctx, item, named)
      const headingLeftEmpty = hadKids && !hasKids && item.get(Dest) === undefined && item.get(A) === undefined
      if (hasKids || !(nowhere || headingLeftEmpty)) {
        if (nowhere) { item.delete(Dest); item.delete(A) }
        kept.push({ ref, item, shown })
      }
      ref = next
    }
    kept.forEach(({ item }, i) => {
      if (i > 0) item.set(Prev, kept[i - 1].ref)
      else item.delete(Prev)
      if (i < kept.length - 1) item.set(Next, kept[i + 1].ref)
      else item.delete(Next)
    })
    const shown = kept.reduce((n, { item, shown: below }) => n + 1 + (isOpen(item) ? below : 0), 0)
    if (kept.length) {
      parent.set(First, kept[0].ref)
      parent.set(Last, kept[kept.length - 1].ref)
      parent.set(Count, PDFNumber.of(parent === root || isOpen(parent) ? shown : -shown))
    } else {
      for (const key of [First, Last, Count]) parent.delete(key)
    }
    return shown
  }
  prune(root, 0)
  if (root.get(First) === undefined) doc.catalog.delete(PDFName.of('Outlines'))
}

/**
 * After assemblePages: makes the file hold only what its page list shows.
 * - The logical structure (tags) loses what belonged only to removed pages.
 * - References to pages that are no longer in the document are cut: links to removed pages
 *   are deleted, and so are bookmarks to them (unless they hold bookmarks that still work).
 * - Form fields whose widgets were only on removed pages are deleted, values included.
 * - Every object nothing refers to any more (removed pages, their images and fonts) is
 *   dropped, so removed content does not stay hidden inside the file.
 */
export function prunePdf(doc) {
  const ctx = doc.context
  const pages = doc.getPages()
  const live = new Set(pages.map(p => p.ref))
  const isDeadPage = ref => !live.has(ref) && isPageLeaf(ctx.lookup(ref))
  const named = namedDestinations(doc)
  const isLink = annot => annot instanceof PDFDict && annot.get(PDFName.of('Subtype')) === PDFName.of('Link')
  const goesToRemovedPage = (annot) => {
    const dest = destinationOf(ctx, annot, named)
    const target = dest instanceof PDFArray && dest.size() > 0 ? dest.get(0) : undefined
    return target === PDFNull || (target instanceof PDFRef && isDeadPage(target))
  }
  // Annotations that will still be on a page once links to removed pages are gone.
  const staying = new Set()
  for (const page of pages) {
    const annots = page.node.Annots()
    for (let i = 0; annots && i < annots.size(); i++) {
      const raw = annots.get(i)
      if (raw instanceof PDFRef && !(isLink(ctx.lookup(raw)) && goesToRemovedPage(ctx.lookup(raw)))) staying.add(raw)
    }
  }
  pruneStructTree(doc, isDeadPage, ref => staying.has(ref))
  reachableRefs(ctx, (container, key, ref) => {
    if (!isDeadPage(ref)) return true
    if (container instanceof PDFArray) container.set(key, PDFNull)
    else container.delete(key)
    return false
  })
  // Links that now go nowhere are removed.
  const liveAnnots = new Set()
  for (const page of pages) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let i = annots.size() - 1; i >= 0; i--) {
      const raw = annots.get(i)
      if (isLink(annots.lookup(i)) && pointsNowhere(ctx, annots.lookup(i), named)) annots.remove(i)
      else if (raw instanceof PDFRef) liveAnnots.add(raw)
    }
  }
  pruneOutline(doc, named)
  const openAction = doc.catalog.get(PDFName.of('OpenAction'))
  if (openAction && pointsNowhere(ctx, ctx.obj({ Dest: openAction }), named)) doc.catalog.delete(PDFName.of('OpenAction'))
  pruneFormFields(doc, liveAnnots)
  return collectGarbage(doc)
}

/** Saves a rebuilt document: embeds pending fonts, prunes, and returns the bytes. */
export async function finishPdf(doc, { prune = true } = {}) {
  await doc.flush()
  if (prune) prunePdf(doc)
  return doc.save()
}

/** Copies title, author, subject and keywords to a new document. */
export function copyDocumentInfo(from, to) {
  const fields = [
    ['getTitle', 'setTitle'], ['getAuthor', 'setAuthor'], ['getSubject', 'setSubject'], ['getCreator', 'setCreator'],
  ]
  for (const [get, set] of fields) {
    try {
      const value = from[get]()
      if (value) to[set](value)
    } catch { /* unreadable info string: skip */ }
  }
  try {
    const keywords = from.getKeywords()
    if (keywords) to.setKeywords([keywords])
  } catch { /* skip */ }
}

/** A new, empty document that keeps the source's title and author. */
export async function newDocumentLike(source) {
  const doc = await PDFDocument.create({ updateMetadata: false })
  if (source) copyDocumentInfo(source, doc)
  return doc
}
