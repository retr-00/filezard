// Redact PDF: finding text to cover, and rebuilding the PDF so covered content is really gone.
//
// Pages with redactions are replaced by a picture of the page with the boxes painted in (drawn by
// the caller, see `rasterize`), so nothing under a box survives: not the text, not the drawing
// instructions, not hidden layers, not what lies outside the visible area. The pictures are drawn
// without comments, stamps, links or form fields (whose text the search cannot see), as the
// preview shows them. Other pages are copied into a brand-new document after removing everything
// that could pull in content from elsewhere: comments, links and form fields (which can point at
// redacted pages), page metadata, camera details in photos, and any font, image or drawing their
// own content does not use (some files share one resource list across all pages). Document-wide
// parts (bookmarks, attachments, forms, metadata, scripts) are not copied at all. DOM-free.
import { PDFDocument, PDFName, PDFDict, PDFStream } from 'pdf-lib'
import { buildPattern, luhnValid } from '../text/find.js'
import { emailMatches, phoneMatches } from '../text/extract.js'
import { escapeRegExp } from '../text/spec-utils.js'
import { resolve, get, nameText, numberOf, arrayItems, decodeStream, pageContent } from './pdf-convert-pdf.js'
import { usedResourceNames, scanContent, nameOf } from './pdf-convert-content.js'
import { pixelBox } from './pdf-convert-region.js'
import { PdfReadError } from './pdf-convert-engines.js'
import { cleanPhotoStream, isPhotoFilter } from './pdf-convert-photos.js'

/**
 * pdf.js's AnnotationMode.DISABLE: pages are drawn without comments, stamps, links and form
 * fields. Their text is not in the page text the search reads, so a picture page must not show
 * them; the preview uses the same mode, so it shows what the redacted file will hold.
 */
export const WITHOUT_ANNOTATIONS = 0

/**
 * Draws a pdf.js page (without its annotations) and paints the boxes over it in solid black,
 * before the picture is ever encoded, so the covered pixels are gone. Boxes are in points from
 * the top left of the page as shown; each is grown to whole pixels. createCanvas(width, height)
 * makes the canvas (a browser canvas, or @napi-rs/canvas in tests). Returns { canvas, width,
 * height } (size in points).
 */
export async function paintRedactions(page, boxes, { scale, createCanvas }) {
  const viewport = page.getViewport({ scale })
  const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)))
  const ctx = canvas.getContext('2d')
  await page.render({ canvasContext: ctx, viewport, background: '#ffffff', annotationMode: WITHOUT_ANNOTATIONS }).promise
  ctx.fillStyle = '#000000'
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  for (const box of boxes) {
    // A box that cannot be placed must stop the redaction, not leave what it should cover visible.
    if (![box.x, box.y, box.width, box.height].every(Number.isFinite)) {
      throw new PdfReadError('A redaction box could not be placed, so nothing was saved. Remove it and draw a box there by hand.')
    }
    const p = pixelBox(box, scale, 0, { width: canvas.width, height: canvas.height })
    if (p.width > 0 && p.height > 0) ctx.fillRect(p.x, p.y, p.width, p.height)
  }
  return { canvas, width: viewport.width / scale, height: viewport.height / scale }
}

// ── Finding text ────────────────────────────────────────────────────────────

/**
 * The text of a page from pdf.js items, with the item each character came from
 * (-1 for the line breaks added between lines).
 */
export function indexText(items) {
  let text = ''
  const owner = []
  const starts = []
  let line = null // { y, size } of the line being read
  items.forEach((item, i) => {
    const str = typeof item?.str === 'string' ? item.str : ''
    const t = item?.transform
    // pdf.js marks no line end where text goes into a drawing (a form XObject) or comes back from
    // one. Level text clearly on another line gets a break, or the two lines would run together
    // ("0958Inside") and a whole-word or phone number search would miss what ends the first.
    if (t && str.trim()) {
      const size = Math.hypot(t[2], t[3]) || item.height || 0
      if (line && !t[1] && !t[2] && Math.abs(t[5] - line.y) > Math.max(size, line.size) * 0.5) { text += '\n'; owner.push(-1); line = null }
      if (!line) line = { y: t[5], size }
      else line.size = Math.max(line.size, size)
    }
    starts.push(text.length)
    text += str
    for (let k = 0; k < str.length; k++) owner.push(i)
    if (item?.hasEOL) { text += '\n'; owner.push(-1); line = null }
  })
  return { text, owner, starts }
}

const CARD = /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g

/**
 * A detector's matches ({ start, end }) as ranges of one kind. The detectors say where each match
 * is, so every kind takes one pass over the text. (Searching the whole text again for every item
 * found took time that grew with the square of its length.)
 */
const rangesFrom = (matches, kind) => matches.map(m => ({ start: m.start, end: m.end, kind }))

/**
 * The search pattern for a typed word or phrase. Its characters are literal (not a pattern),
 * but the space between words matches any run of spaces and line breaks, or none: a phrase is
 * found when the PDF breaks it over two lines, spaces it twice, or stores no space at all.
 */
function termPattern(term, { matchCase, wholeWord }) {
  const source = term.split(/\s+/).map(escapeRegExp).join('\\s*')
  return buildPattern(source, { regex: true, matchCase, wholeWord, escapes: false })
}

/**
 * Ranges [start, end) of text to redact.
 *   terms      words or phrases (one per entry), found as typed (not as patterns); the space
 *              between the words of a phrase also matches a line break, several spaces or none
 *   matchCase, wholeWord
 *   emails, phones, cards  find these kinds of data too
 */
export function findRanges(text, { terms = [], matchCase = false, wholeWord = false, emails = false, phones = false, cards = false } = {}) {
  let ranges = []
  for (const term of terms.map(t => String(t).trim()).filter(Boolean)) {
    const pattern = termPattern(term, { matchCase, wholeWord })
    for (const m of text.matchAll(pattern)) if (m[0]) ranges.push({ start: m.index, end: m.index + m[0].length, kind: 'term' })
  }
  // concat, not push(...list): a list of more than about 120,000 ranges overflows the stack.
  if (emails) ranges = ranges.concat(rangesFrom(emailMatches(text), 'email'))
  if (phones) ranges = ranges.concat(rangesFrom(phoneMatches(text), 'phone'))
  if (cards) for (const m of text.matchAll(CARD)) if (luhnValid(m[0].replace(/\D/g, ''))) ranges.push({ start: m.index, end: m.index + m[0].length, kind: 'card' })
  ranges.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r.start < last.end) last.end = Math.max(last.end, r.end)
    else merged.push({ ...r })
  }
  return merged
}

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]

/**
 * Where an item sits on the page as shown: viewportTransform is pdf.js's viewport.transform
 * at scale 1. Returns { x, y (baseline), size, angle, width, ascent, descent, vertical, matrix }
 * (matrix: the item's own axes on the page as shown; vertical: text that runs down the page).
 */
export function itemGeometry(item, viewportTransform, style = {}) {
  const tx = multiply(viewportTransform, item.transform || [1, 0, 0, 1, 0, 0])
  const size = Math.hypot(tx[2], tx[3]) || item.height || 10
  const angle = Math.atan2(tx[1], tx[0])
  // pdf.js gives NaN, not a missing value, for fonts it has no metrics for (the standard Symbol
  // and ZapfDingbats fonts when they are not embedded); a NaN would make a box with no height.
  const ascent = Number.isFinite(style?.ascent) && style.ascent > 0 ? style.ascent : 0.9
  const descent = Number.isFinite(style?.descent) ? Math.abs(style.descent) : 0.25
  return { x: tx[4], y: tx[5], size, angle, width: item.width || 0, ascent, descent, vertical: !!style?.vertical || item.dir === 'ttb', matrix: tx }
}

// Scripts written right to left (Hebrew, Arabic, Syriac, Thaana, N'Ko and others, with their
// presentation forms), in the Basic and the Supplementary Multilingual Plane.
const RIGHT_TO_LEFT = new RegExp(`[${[[0x0590, 0x08ff], [0xfb1d, 0xfdff], [0xfe70, 0xfeff], [0x10800, 0x10fff], [0x1e800, 0x1efff]].map(([a, b]) => `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`).join('')}]`, 'u')

/**
 * True when a box over part of an item could miss what it must cover, so the whole item is
 * covered instead:
 *   right-to-left text: pdf.js gives it in reading order, but its position is the left end as
 *     drawn, so a part's place cannot be worked out from the characters before it (this holds for
 *     a left-to-right line with right-to-left words in it, whose order pdf.js also changes);
 *   vertical text (CJK tategaki): it runs down the page, which part boxes do not follow.
 */
export function coversWholeItem(item, g) {
  return !!g?.vertical || (typeof item?.dir === 'string' && item.dir !== 'ltr') || RIGHT_TO_LEFT.test(item?.str || '')
}

/**
 * The upright box around a whole item, built from the item's own axes, so turned and mirrored
 * text is covered too. A vertical run is covered down from its start for item.height plus one
 * character for every space in it (pdf.js leaves the advance of spaces out of a vertical item's
 * height, so the drawn run can be longer), and one character to each side of its centre line.
 */
function wholeItemBox(item, g, pad) {
  const m = g.matrix || [Math.cos(g.angle) * g.size, Math.sin(g.angle) * g.size, Math.sin(g.angle) * g.size, -Math.cos(g.angle) * g.size, g.x, g.y]
  const alongLength = Math.hypot(m[0], m[1]) || 1
  const upLength = Math.hypot(m[2], m[3]) || 1
  const along = [m[0] / alongLength, m[1] / alongLength]
  const up = [m[2] / upLength, m[3] / upLength]
  let u
  let w
  if (g.vertical) {
    const spaces = ((item.str || '').match(/\s/gu) || []).length
    const length = Math.abs(item.height || 0) + g.size * (1 + spaces)
    u = [-g.size - pad, g.size + pad]
    w = [-length - pad, g.size * 0.6 + pad]
  } else {
    u = [-pad, Math.abs(g.width) + pad]
    w = [-g.size * g.descent - pad * 0.5, g.size * g.ascent + pad * 0.5]
  }
  const corners = [[u[0], w[0]], [u[1], w[0]], [u[0], w[1]], [u[1], w[1]]].map(([a, b]) => [m[4] + a * along[0] + b * up[0], m[5] + a * along[1] + b * up[1]])
  const xs = corners.map(p => p[0])
  const ys = corners.map(p => p[1])
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

/**
 * Boxes (in points, from the top left of the page as shown) that cover a range of the page text.
 * Within an item, a part's position comes from measure(text, item) when given (the width a
 * similar font gives it), else from its share of the characters. Boxes get a margin; turned text
 * is covered with the upright box around the matched part, and right-to-left and vertical text
 * with the box around the whole item, along its own direction (see coversWholeItem).
 */
export function rangeBoxes(range, index, items, geometries, { measure, margin = 0.2 } = {}) {
  const boxes = []
  const seen = new Set()
  for (let c = range.start; c < range.end; c++) {
    const i = index.owner[c]
    if (i < 0 || seen.has(i)) continue
    seen.add(i)
    const item = items[i]
    const g = geometries[i]
    const str = item.str
    const from = Math.max(range.start, index.starts[i]) - index.starts[i]
    const to = Math.min(range.end, index.starts[i] + str.length) - index.starts[i]
    const pad = g.size * margin
    if (coversWholeItem(item, g)) {
      boxes.push(wholeItemBox(item, g, pad))
      continue
    }
    const total = measure ? measure(str, item) : str.length
    const at = n => (total > 0 ? ((measure ? measure(str.slice(0, n), item) : n) / total) * g.width : 0)
    if (Math.abs(g.angle) > 0.01) {
      // Turned text (or a page shown turned): the matched part along the baseline, then the
      // upright box around it. Diagonal text gets a box larger than the text, never smaller.
      const cos = Math.cos(g.angle)
      const sin = Math.sin(g.angle)
      const [u0, u1] = [at(from) - pad, at(to) + pad]
      const [v0, v1] = [-g.size * g.ascent - pad * 0.5, g.size * g.descent + pad * 0.5]
      const corners = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]].map(([u, v]) => [g.x + u * cos - v * sin, g.y + u * sin + v * cos])
      const xs = corners.map(p => p[0])
      const ys = corners.map(p => p[1])
      boxes.push({ x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) })
      continue
    }
    const left = g.x + at(from)
    const right = g.x + at(to)
    boxes.push({ x: left - pad, y: g.y - g.size * g.ascent - pad * 0.5, width: right - left + pad * 2, height: g.size * (g.ascent + g.descent) + pad })
  }
  return boxes
}

// ── Rebuilding the document ─────────────────────────────────────────────────

// Page keys kept on pages that are copied; everything else (Annots, AA, B, Metadata, PieceInfo,
// StructParents, Thumb, …) is dropped, because it can refer to other pages or hold other content.
const PAGE_KEYS = new Set(['Type', 'Parent', 'MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'Rotate', 'UserUnit', 'Resources', 'Contents', 'Group'])
const CATEGORIES = ['Font', 'XObject', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading', 'Properties']
const LIMIT = 64 * 1024 * 1024

// Keys kept on the streams a copied page draws with; the rest (Metadata, AF associated files,
// Alternates, OPI, PieceInfo, StructParent, Ref, external-file keys and anything unknown) is
// dropped, because pdf-lib copies whatever a kept key points to, and none of it is drawn.
const STREAM_KEYS = ['Length', 'Filter', 'DecodeParms', 'DL']
const STREAM_KEEP = {
  content: new Set(STREAM_KEYS),
  image: new Set([...STREAM_KEYS, 'Type', 'Subtype', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent', 'Intent', 'ImageMask', 'Mask', 'Decode', 'Interpolate', 'SMask', 'SMaskInData', 'Matte', 'Name']),
  form: new Set([...STREAM_KEYS, 'Type', 'Subtype', 'FormType', 'BBox', 'Matrix', 'Resources', 'Group', 'Name']),
  pattern: new Set([...STREAM_KEYS, 'Type', 'PatternType', 'PaintType', 'TilingType', 'BBox', 'XStep', 'YStep', 'Resources', 'Matrix']),
}
const GROUP_KEYS = new Set(['Type', 'S', 'CS', 'I', 'K'])

function keepOnly(dict, allowed) {
  if (!(dict instanceof PDFDict)) return
  for (const key of dict.keys()) if (!allowed.has(key.decodeText())) dict.delete(key)
}

class UnsafePage extends Error {}

/**
 * Runs `work` once per shared object (a form, pattern, Type 3 font or image several pages use).
 * An object whose check failed stays failed: every later page that uses it becomes a picture
 * too, instead of copying it half-trimmed.
 */
async function once(state, obj, work) {
  if (state.unsafe.has(obj)) throw new UnsafePage('it uses a drawing that could not be checked')
  if (state.done.has(obj)) return
  state.done.add(obj)
  try {
    await work()
  } catch (error) {
    // Whatever went wrong (a check that failed, or an object pdf-lib could not handle), the object
    // may be half-trimmed now, so no page may copy it.
    state.unsafe.add(obj)
    throw error instanceof UnsafePage ? error : new UnsafePage('a drawing could not be checked')
  }
}

/**
 * Which layers (optional content groups) are certainly shown when the file opens, from the
 * default configuration in /OCProperties /D. The rebuilt file has no layer settings, so a
 * kept page shows all its layers: fine for layers shown anyway (stamps, watermarks, headers
 * added by editors), wrong for hidden ones. Membership dictionaries (OCMD), states that follow
 * usage (/AS) and anything unusual count as "not certain", so such a page becomes a picture.
 * Returns (ocg) => boolean.
 */
function layerVisibility(doc) {
  const properties = get(doc, doc.catalog, 'OCProperties')
  if (properties === undefined) return ocg => isLayer(doc, ocg) // no layer settings: every layer is shown
  const config = get(doc, properties, 'D')
  if (!(config instanceof PDFDict) || arrayItems(doc, get(doc, config, 'AS')).length) return () => false
  const base = nameText(get(doc, config, 'BaseState')) || 'ON'
  const on = new Set(arrayItems(doc, get(doc, config, 'ON')))
  const off = new Set(arrayItems(doc, get(doc, config, 'OFF')))
  return ocg => {
    if (!isLayer(doc, ocg)) return false
    if (base === 'ON') return !off.has(ocg)
    if (base === 'OFF') return on.has(ocg)
    return false
  }
}

const isLayer = (doc, obj) => obj instanceof PDFDict && nameText(get(doc, obj, 'Type')) === 'OCG'

/** Trims resources one level deeper (forms inside forms), restoring the depth whatever happens. */
async function pruneNested(doc, resources, content, state) {
  state.depth++
  try {
    return await pruneResources(doc, resources, content, state)
  } finally {
    state.depth--
  }
}

/**
 * An image a kept page draws, with its soft mask and stencil mask: only the keys that draw it,
 * and a photo (JPEG or JPEG 2000) without its camera details (EXIF, GPS, XMP, extra pictures and
 * data after the image). A photo that cannot be read makes the page a picture instead.
 */
async function sanitizeImage(doc, image, state, depth = 0) {
  if (!(image instanceof PDFStream) || depth > 4) return
  await once(state, image, async () => {
    const oc = get(doc, image, 'OC')
    if (oc !== undefined && !state.layerShown(oc)) throw new UnsafePage('it uses a layer that may be hidden')
    keepOnly(image.dict, STREAM_KEEP.image)
    const photo = await cleanPhotoStream(doc, image, { limit: LIMIT })
    if (photo?.status === 'failed') throw new UnsafePage('a photo could not be checked for camera details')
    if (photo?.status === 'cleaned') state.photos++
    for (const key of ['SMask', 'Mask']) await sanitizeImage(doc, get(doc, image, key), state, depth + 1)
  })
}

/** True when drawing instructions hold a photo themselves (an inline JPEG or JPEG 2000 image). */
function drawsInlinePhoto(content) {
  let found = false
  scanContent(content, (op, args) => {
    if (op !== 'BI') return true
    const filter = args[0]?.F ?? args[0]?.Filter
    found = (Array.isArray(filter) ? filter.map(nameOf) : [nameOf(filter)]).some(name => name && isPhotoFilter(name))
    return !found
  })
  return found
}

/**
 * A resource dictionary holding only what `content` uses. Forms, tiling patterns, soft masks and
 * Type 3 fonts it keeps are trimmed the same way (by their own content). Throws UnsafePage when
 * some content cannot be read, so the caller can turn that page into a picture instead.
 */
async function pruneResources(doc, resources, content, state) {
  if (state.depth > 16) throw new UnsafePage('nested too deeply')
  const { used, complete } = usedResourceNames(content)
  if (!complete) throw new UnsafePage('content too long to read')
  // Photos stored in the drawing instructions keep their camera details; the picture of the page does not.
  if (drawsInlinePhoto(content)) throw new UnsafePage('it draws a photo stored in its drawing instructions')
  const out = doc.context.obj({})
  if (!(resources instanceof PDFDict)) return out
  const procset = resources.get(PDFName.of('ProcSet'))
  if (procset) out.set(PDFName.of('ProcSet'), procset)
  for (const category of CATEGORIES) {
    const names = used[category]
    const group = get(doc, resources, category)
    if (!names.size || !(group instanceof PDFDict)) continue
    const kept = doc.context.obj({})
    for (const name of names) {
      const raw = group.get(PDFName.of(name))
      if (raw === undefined) continue
      kept.set(PDFName.of(name), raw)
      const target = resolve(doc, raw)
      const subtype = nameText(get(doc, target, 'Subtype'))
      // Layers (optional content): the new file has no layer settings, so content on a layer that
      // is hidden by default would be shown. Such a page becomes a picture, drawn with the layers
      // as they are; layers that are certainly shown can stay (see layerVisibility).
      if (category === 'Properties' && ['OCG', 'OCMD'].includes(nameText(get(doc, target, 'Type'))) && !state.layerShown(target)) throw new UnsafePage('it uses a layer that may be hidden')
      if (category === 'XObject' && get(doc, target, 'OC') !== undefined && !state.layerShown(get(doc, target, 'OC'))) throw new UnsafePage('it uses a layer that may be hidden')
      if (category === 'XObject' && target instanceof PDFStream && subtype === 'Form') await pruneStream(doc, target, resources, state, 'form')
      else if (category === 'XObject' && target instanceof PDFStream && subtype === 'Image') await sanitizeImage(doc, target, state)
      else if (category === 'XObject') throw new UnsafePage('an unknown kind of drawing') // e.g. PostScript XObjects
      else if (category === 'Pattern' && target instanceof PDFStream && numberOf(get(doc, target, 'PatternType')) === 1) await pruneStream(doc, target, resources, state, 'pattern')
      else if (category === 'ExtGState') {
        const smask = get(doc, target, 'SMask')
        const form = smask instanceof PDFDict ? resolve(doc, smask.get(PDFName.of('G'))) : null
        if (form instanceof PDFStream) await pruneStream(doc, form, resources, state, 'form')
      } else if (category === 'Font' && subtype === 'Type3') await pruneType3(doc, target, resources, state)
    }
    out.set(PDFName.of(category), kept)
  }
  return out
}

/**
 * Trims the resources of a form or pattern by its own content (a form without resources gets an
 * explicit copy), and keeps only the keys that draw it. kind: 'form' | 'pattern'.
 */
async function pruneStream(doc, stream, parentResources, state, kind = 'form') {
  await once(state, stream, async () => {
    let data
    try {
      data = await decodeStream(doc, stream, { limit: LIMIT })
    } catch {
      throw new UnsafePage('a drawing could not be read')
    }
    const own = get(doc, stream, 'Resources')
    const pruned = await pruneNested(doc, own instanceof PDFDict ? own : parentResources, data, state)
    stream.dict.set(PDFName.of('Resources'), pruned)
    keepOnly(stream.dict, STREAM_KEEP[kind] || STREAM_KEEP.form)
    keepOnly(get(doc, stream, 'Group'), GROUP_KEYS)
  })
}

async function pruneType3(doc, font, parentResources, state) {
  await once(state, font, async () => {
    const procs = get(doc, font, 'CharProcs')
    const parts = []
    if (procs instanceof PDFDict) {
      for (const [, raw] of procs.entries()) {
        const s = resolve(doc, raw)
        if (!(s instanceof PDFStream)) continue
        try {
          parts.push(await decodeStream(doc, s, { limit: LIMIT }))
        } catch {
          throw new UnsafePage('a Type 3 font could not be read')
        }
        keepOnly(s.dict, STREAM_KEEP.content)
      }
    }
    const joined = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0))
    let at = 0
    for (const p of parts) { joined.set(p, at); at += p.length; joined[at++] = 0x0a }
    const own = get(doc, font, 'Resources')
    font.set(PDFName.of('Resources'), await pruneNested(doc, own instanceof PDFDict ? own : parentResources, joined, state))
  })
}

/** Strips a page of everything but its own drawing. Returns false when that cannot be done safely. */
async function sanitizePage(doc, page, state) {
  const node = page.node
  for (const key of ['MediaBox', 'CropBox', 'Rotate', 'Resources']) {
    if (node.get(PDFName.of(key)) === undefined) {
      const inheritedValue = node.getInheritableAttribute(PDFName.of(key))
      if (inheritedValue !== undefined) node.set(PDFName.of(key), inheritedValue)
    }
  }
  for (const key of node.keys()) if (!PAGE_KEYS.has(key.decodeText())) node.delete(key)
  const content = await pageContent(doc, page, { limit: LIMIT })
  if (!content.complete) return false
  try {
    const resources = resolve(doc, node.get(PDFName.of('Resources')))
    node.set(PDFName.of('Resources'), await pruneResources(doc, resources instanceof PDFDict ? resources : null, content.bytes, state))
  } catch {
    // UnsafePage, or anything unexpected in a damaged file: the page is not copied but drawn
    // as a picture, which is always safe.
    return false
  }
  // The content streams themselves: only how their data is stored.
  const contents = resolve(doc, node.get(PDFName.of('Contents')))
  for (const stream of contents instanceof PDFStream ? [contents] : arrayItems(doc, contents)) {
    if (stream instanceof PDFStream) keepOnly(stream.dict, STREAM_KEEP.content)
  }
  // A transparency group may name a colour space only; keep nothing else from it.
  keepOnly(get(doc, node, 'Group'), GROUP_KEYS)
  return true
}

/**
 * Builds the redacted PDF from unencrypted bytes.
 *   pages      0-based indexes of the pages that have redactions
 *   rasterize  async (index) => { bytes, type: 'png' | 'jpeg', width, height } — a picture of the page
 *              with its boxes painted in; width and height in points (the page as shown)
 * Pages whose content cannot be checked are turned into pictures too (reported in `forced`).
 * Returns { bytes, pageCount, pictures: [indexes], forced: [indexes], photos } (photos: how many
 * photos on pages kept as text lost their camera details).
 */
export async function buildRedactedPdf(bytes, { pages = [], rasterize, signal, progress } = {}) {
  let src
  let srcPages
  try {
    src = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false })
    srcPages = src.getPages()
  } catch {
    throw new PdfReadError('This PDF is too damaged to rebuild safely. Open it in a PDF viewer, save it as a new PDF, and redact that copy.', 'invalid')
  }
  const count = srcPages.length
  const pictures = new Set(pages.filter(i => Number.isInteger(i) && i >= 0 && i < count))
  const forced = []
  let layerShown
  try {
    layerShown = layerVisibility(src)
  } catch {
    layerShown = () => false
  }
  const state = { done: new Set(), unsafe: new Set(), depth: 0, layerShown, photos: 0 }
  const keep = []
  for (let i = 0; i < count; i++) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
    if (pictures.has(i)) continue
    if (await sanitizePage(src, srcPages[i], state)) keep.push(i)
    else { pictures.add(i); forced.push(i) }
  }
  const out = await PDFDocument.create()
  const copied = keep.length ? await out.copyPages(src, keep) : []
  const byIndex = new Map(keep.map((index, k) => [index, copied[k]]))
  let done = 0
  for (let i = 0; i < count; i++) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
    if (byIndex.has(i)) { out.addPage(byIndex.get(i)); continue }
    progress?.(done / pictures.size, `Redacting page ${i + 1}`)
    const shot = await rasterize(i)
    const image = shot.type === 'png' ? await out.embedPng(shot.bytes) : await out.embedJpg(shot.bytes)
    const page = out.addPage([shot.width, shot.height])
    page.drawImage(image, { x: 0, y: 0, width: shot.width, height: shot.height })
    done++
  }
  out.setCreator('Filezard Redact PDF')
  const result = await out.save({ updateFieldAppearances: false })
  return { bytes: result, pageCount: count, pictures: [...pictures].sort((a, b) => a - b), forced, photos: state.photos }
}

/**
 * Pages of a pdf.js document where any of `searches` still finds something: the check after
 * redacting, which runs each search the user made again, with the same options.
 * Each search is a findRanges() options object ({ terms, matchCase, wholeWord, emails, phones, cards }).
 */
export async function pagesStillContaining(doc, searches, pageNumbers) {
  const list = (searches || []).filter(s => s && ((s.terms || []).some(t => String(t).trim()) || s.emails || s.phones || s.cards))
  const found = []
  if (!list.length) return found
  for (const n of pageNumbers) {
    const content = await (await doc.getPage(n)).getTextContent()
    const { text } = indexText(content.items)
    if (list.some(search => findRanges(text, search).length)) found.push(n)
  }
  return found
}

// ── Text the page does not show ─────────────────────────────────────────────

// Larger than anything drawn on a page (readers stop at far smaller coordinates).
const EVERYWHERE = 1e7

/**
 * A copy of the PDF whose pages show everything they draw: their media and crop boxes are made
 * huge. pdf.js leaves text outside a page's visible area out of its text, so without this a crop
 * (or a media box smaller than the drawing) hides text from the search and from the check after
 * redacting, while the page still holds it. For reading text only: the text keeps its coordinates,
 * so boxes are still placed with the original page's viewport.
 */
export async function widenPages(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false })
  const box = [-EVERYWHERE, -EVERYWHERE, EVERYWHERE, EVERYWHERE]
  for (const page of doc.getPages()) {
    page.node.set(PDFName.of('MediaBox'), doc.context.obj(box))
    page.node.set(PDFName.of('CropBox'), doc.context.obj(box))
  }
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false })
}

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const boxKey = b => [b.x, b.y, b.width, b.height].map(v => Math.round(v * 100)).join(':')

/** The boxes of every match of `search` in a page's text content, one list per match. */
function matchBoxes(content, viewportTransform, search, measure, margin) {
  const index = indexText(content.items)
  const ranges = findRanges(index.text, search)
  if (!ranges.length) return []
  const geometries = content.items.map(item => itemGeometry(item, viewportTransform, content.styles?.[item.fontName]))
  const m = measure ? (text, item) => measure(text, item, content.styles?.[item.fontName]) : undefined
  return ranges.map(range => rangeBoxes(range, index, content.items, geometries, { measure: m, margin }))
}

/**
 * What `search` (findRanges() options) finds on one page, and the boxes that cover it.
 *   page      the pdf.js page as shown: its text, and its viewport, which places the boxes
 *   widePage  the same page from a widenPages() copy, or null. Its text also holds what the page
 *             does not show; a match there whose boxes all lie outside the page is counted in
 *             `hidden`, because only rebuilding the page as a picture (of what it shows) removes it
 *   measure   (text, item, style) => the width of text in a font like the item's (see rangeBoxes)
 * Returns { matches, boxes, hidden } with boxes in points from the top left of the page as shown.
 */
export async function findOnPage(page, search, { widePage = null, measure, margin } = {}) {
  const viewport = page.getViewport({ scale: 1 })
  const area = { x: 0, y: 0, width: viewport.width, height: viewport.height }
  const boxes = []
  const seen = new Set()
  const add = list => {
    for (const box of list) {
      if (!overlaps(box, area)) continue
      // Only what the page shows can be painted, so a box ends at the page's edge.
      const x = Math.max(0, box.x)
      const y = Math.max(0, box.y)
      const b = { x, y, width: Math.min(area.width, box.x + box.width) - x, height: Math.min(area.height, box.y + box.height) - y }
      const k = boxKey(b)
      if (!seen.has(k)) { seen.add(k); boxes.push(b) }
    }
  }
  const shown = matchBoxes(await page.getTextContent(), viewport.transform, search, measure, margin)
  for (const list of shown) add(list)
  let hidden = 0
  let all = shown.length
  if (widePage) {
    const wide = matchBoxes(await widePage.getTextContent(), viewport.transform, search, measure, margin)
    all = Math.max(all, wide.length)
    for (const list of wide) {
      const inside = list.filter(b => overlaps(b, area))
      if (inside.length) add(inside) // a match the page shows (at least in part)
      else hidden++
    }
  }
  return { matches: all, boxes, hidden }
}

/**
 * The checks on a redacted file before it may be saved. `check` is the new file opened with
 * pdf.js, `wide` the same file after widenPages() (or null), so that text outside the visible
 * area of pages kept as text is checked too. Throws PdfReadError when the file has another number
 * of pages or a picture page holds text; returns { remaining }: the pages kept as text where one
 * of `searches` still finds something.
 */
export async function checkRedactedFile(check, { wide = null, numPages, pictures, searches }) {
  if (check.numPages !== numPages || (wide && wide.numPages !== numPages)) throw new PdfReadError('The redacted file has a different number of pages, so it was not saved.')
  const reader = wide || check
  for (const index of pictures) {
    const content = await (await reader.getPage(index + 1)).getTextContent()
    if (content.items.some(i => i.str && i.str.trim())) throw new PdfReadError(`Page ${index + 1} still has text after redacting, so the file was not saved.`)
  }
  const kept = Array.from({ length: numPages }, (_, i) => i + 1).filter(n => !pictures.includes(n - 1))
  return { remaining: await pagesStillContaining(reader, searches, kept) }
}

/** True when the boxes cover the middle of `box` (a grid of points from 10% to 90% across and down). */
function coveredBy(box, boxes) {
  for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    for (const fy of [0.1, 0.5, 0.9]) {
      const x = box.x + box.width * fx
      const y = box.y + box.height * fy
      if (!boxes.some(b => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height)) return false
    }
  }
  return true
}

/**
 * Picture pages that still show something searched for: a match the page shows is not under the
 * boxes (a box found for it was removed, or one drawn by hand is smaller). The page is a picture,
 * so the check after redacting cannot see it in the new file; this checks the original instead.
 *   doc       the original document in pdf.js;  boxes  Map of page number to boxes
 *   pictures  page numbers of every page that becomes a picture, with boxes or without
 *   searches, measure  as for pagesStillContaining and findOnPage
 * Returns page numbers.
 */
export async function pagesWithUncoveredMatches(doc, { boxes = new Map(), pictures = [], searches = [], measure } = {}) {
  const list = (searches || []).filter(s => s && ((s.terms || []).some(t => String(t).trim()) || s.emails || s.phones || s.cards))
  const found = []
  if (!list.length) return found
  for (const n of pictures) {
    const page = await doc.getPage(n)
    const pageBoxes = boxes.get(n) || []
    for (const search of list) {
      // The matched characters themselves (no margin) must be under the boxes.
      const { boxes: needed } = await findOnPage(page, search, { measure, margin: 0 })
      if (needed.some(b => !coveredBy(b, pageBoxes))) { found.push(n); break }
    }
  }
  return found
}

// ── Fonts shared with redacted pages ────────────────────────────────────────

/**
 * Characters that only the removed parts of picture pages show (under the boxes, or outside the
 * visible area), but that a font shared with pages kept as text still holds. A kept page's fonts
 * are copied whole, so their glyphs and character maps can tell which characters were removed
 * (not the words, nor their order). That matters most for scripts with many characters (Chinese,
 * Japanese, Korean), where a name's characters may appear nowhere else.
 *   doc       the original document in pdf.js (its viewports place the boxes)
 *   textDoc   where the text is read: doc, or better its widenPages() copy, so that text outside
 *             the visible area of picture pages counts as removed
 *   boxes     Map of page number to boxes (points from the top left of the page as shown)
 *   pictures  page numbers that become pictures
 *   measure   as for findOnPage
 * Returns { characters: how many characters leak, pages: kept page numbers using those fonts }.
 */
export async function fontLeaks(doc, { textDoc = doc, boxes = new Map(), pictures = [], measure } = {}) {
  const pictureSet = new Set(pictures)
  const visible = new Set()
  const removed = new Map() // font → characters removed from picture pages
  const keptFonts = new Map() // font → kept page numbers drawing text with it
  const characters = s => Array.from(s || '').filter(ch => ch.trim())
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await textDoc.getPage(n)).getTextContent()
    if (!pictureSet.has(n)) {
      for (const item of content.items) {
        for (const ch of characters(item.str)) visible.add(ch)
        // Even a font that only draws spaces here is copied whole.
        if (!item.fontName) continue
        if (!keptFonts.has(item.fontName)) keptFonts.set(item.fontName, new Set())
        keptFonts.get(item.fontName).add(n)
      }
      continue
    }
    const pageBoxes = boxes.get(n) || []
    const viewport = (await doc.getPage(n)).getViewport({ scale: 1 })
    const area = { x: 0, y: 0, width: viewport.width, height: viewport.height }
    // At least half of a character under the boxes counts as removed (a box's margin may touch its neighbours).
    const mostlyCovered = box => {
      const size = box.width * box.height
      const under = pageBoxes.reduce((sum, p) => sum + Math.max(0, Math.min(box.x + box.width, p.x + p.width) - Math.max(box.x, p.x)) * Math.max(0, Math.min(box.y + box.height, p.y + p.height) - Math.max(box.y, p.y)), 0)
      return size > 0 ? under >= size * 0.5 : pageBoxes.some(p => overlaps(box, p))
    }
    const index = indexText(content.items)
    const geometries = content.items.map(item => itemGeometry(item, viewport.transform, content.styles?.[item.fontName]))
    const m = measure ? (text, item) => measure(text, item, content.styles?.[item.fontName]) : undefined
    content.items.forEach((item, i) => {
      const str = item.str || ''
      if (!characters(str).length) return
      const start = index.starts[i]
      const add = ch => {
        if (!removed.has(item.fontName)) removed.set(item.fontName, new Set())
        removed.get(item.fontName).add(ch)
      }
      const [whole] = rangeBoxes({ start, end: start + str.length }, index, content.items, geometries, { measure: m, margin: 0 })
      // Outside what the page shows, or (for right-to-left and vertical text, whose characters'
      // places are not known) touched by a box at all: all of it counts as removed.
      if (whole && (!overlaps(whole, area) || (coversWholeItem(item, geometries[i]) && pageBoxes.some(p => overlaps(whole, p))))) {
        for (const ch of characters(str)) add(ch)
        return
      }
      if (!whole || !pageBoxes.some(p => overlaps(whole, p))) { for (const ch of characters(str)) visible.add(ch); return }
      // Partly covered: character by character.
      for (let k = 0; k < str.length;) {
        const ch = String.fromCodePoint(str.codePointAt(k))
        if (ch.trim()) {
          const [box] = rangeBoxes({ start: start + k, end: start + k + ch.length }, index, content.items, geometries, { measure: m, margin: 0 })
          if (box && mostlyCovered(box)) add(ch)
          else visible.add(ch)
        }
        k += ch.length
      }
    })
  }
  const leaked = new Set()
  const pages = new Set()
  for (const [font, set] of removed) {
    const users = keptFonts.get(font)
    if (!users) continue
    const only = [...set].filter(ch => !visible.has(ch))
    if (!only.length) continue
    for (const ch of only) leaked.add(ch)
    for (const p of users) pages.add(p)
  }
  return { characters: leaked.size, pages: [...pages].sort((a, b) => a - b) }
}

export { arrayItems }
