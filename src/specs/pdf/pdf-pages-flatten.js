// Flatten PDF (FileTool spec), plus the shared step that draws annotation appearances into
// page content (also used before pages are placed on N-up and booklet sheets).
//
// Every annotation (form field widget, comment, highlight, stamp, drawing) carries an
// appearance stream: a small drawing that readers show inside its rectangle. Flattening draws
// that appearance into the page itself, exactly where readers show it (PDF 1.7, 12.5.5), and
// removes the annotation, so the result looks the same everywhere and can no longer be edited.
import {
  PDFDict, PDFArray, PDFName, PDFRef, PDFStream, PDFNumber, PDFBool, PDFNull, PDFString, PDFHexString, PDFCheckBox,
  PDFRadioGroup, StandardFonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, setGraphicsState,
} from 'pdf-lib'
import {
  PDF_ACCEPT, readPdfFile, pdfOutput, pdfFileName, guard, formatCount, collectGarbage, pruneFormFields, stopIfAborted,
  forgetAnnotations,
} from './pdf-pages-util.js'
import { formatBytes } from '../util.js'

const N = name => PDFName.of(name)
const HIDDEN = 1 << 1
const NO_VIEW = 1 << 5

function numbers(ctx, value, length) {
  const array = ctx.lookup(value)
  if (!(array instanceof PDFArray) || array.size() < length) return null
  const out = array.asArray().slice(0, length).map(v => ctx.lookup(v)?.asNumber?.())
  return out.every(v => typeof v === 'number' && Number.isFinite(v)) ? out : null
}

/**
 * The matrix that maps an appearance stream onto its annotation rectangle: the stream's BBox,
 * transformed by its own Matrix, is scaled and moved to fill Rect.
 */
export function appearanceMatrix(rect, bbox, matrix = [1, 0, 0, 1, 0, 0]) {
  const [a, b, c, d, e, f] = matrix
  const corners = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]]
    .map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  const xs = corners.map(p => p[0])
  const ys = corners.map(p => p[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const spanX = Math.max(...xs) - minX
  const spanY = Math.max(...ys) - minY
  if (!(spanX > 0) || !(spanY > 0)) return null
  const rx = Math.min(rect[0], rect[2])
  const ry = Math.min(rect[1], rect[3])
  const sx = Math.abs(rect[2] - rect[0]) / spanX
  const sy = Math.abs(rect[3] - rect[1]) / spanY
  return [sx, 0, 0, sy, rx - sx * minX, ry - sy * minY]
}

/** The appearance a reader shows for this annotation now (following /AS for on/off states). */
function normalAppearance(ctx, annot) {
  const ap = annot.lookup(N('AP'))
  if (!(ap instanceof PDFDict)) return null
  let raw = ap.get(N('N'))
  let value = ctx.lookup(raw)
  if (value instanceof PDFDict) {
    const state = annot.lookup(N('AS'))
    if (!(state instanceof PDFName)) return null
    raw = value.get(state)
    value = ctx.lookup(raw)
  }
  return value instanceof PDFStream ? { ref: raw instanceof PDFRef ? raw : null, stream: value } : null
}

const textOf = (value) => {
  try {
    return value.decodeText()
  } catch {
    return ''
  }
}

/**
 * The field a widget belongs to: its full name and whether it holds a value (read from the
 * widget or the fields above it, as /V is inherited).
 */
export function widgetField(ctx, widget) {
  const names = []
  let value
  let node = widget
  for (let depth = 0; node instanceof PDFDict && depth < 32; depth++) {
    if (value === undefined && node.get(N('V')) !== undefined) value = node.lookup(N('V'))
    const title = node.lookup(N('T'))
    if (title instanceof PDFString || title instanceof PDFHexString) names.unshift(textOf(title))
    node = node.lookup(N('Parent'))
  }
  const empty = value === undefined || value === PDFNull || value === N('Off')
    || ((value instanceof PDFString || value instanceof PDFHexString) && !textOf(value))
    || (value instanceof PDFArray && value.size() === 0)
  return { name: names.join('.'), filled: !empty }
}

function drawAppearance(page, annot, appearance) {
  const ctx = page.doc.context
  const rect = numbers(ctx, annot.get(N('Rect')), 4)
  const bbox = numbers(ctx, appearance.stream.dict.get(N('BBox')), 4)
  const matrix = numbers(ctx, appearance.stream.dict.get(N('Matrix')), 6) || undefined
  if (!rect || !bbox) return false
  const m = appearanceMatrix(rect, bbox, matrix)
  if (!m) return false
  const dict = appearance.stream.dict
  if (!dict.get(N('Type'))) dict.set(N('Type'), N('XObject'))
  if (!dict.get(N('Subtype'))) dict.set(N('Subtype'), N('Form'))
  const ref = appearance.ref || ctx.register(appearance.stream)
  const name = page.node.newXObject('Flat', ref)
  const ops = [pushGraphicsState()]
  const opacity = annot.lookup(N('CA'))
  if (opacity instanceof PDFNumber && opacity.asNumber() < 1) {
    const alpha = Math.max(0, opacity.asNumber())
    ops.push(setGraphicsState(page.node.newExtGState('GS', ctx.obj({ Type: 'ExtGState', ca: alpha, CA: alpha }))))
  }
  ops.push(concatTransformationMatrix(...m), drawObject(name), popGraphicsState())
  page.pushOperators(...ops)
  return true
}

/**
 * Draws annotations into their pages and removes them.
 *   forms      form field widgets
 *   markups    everything else with an appearance (comments, highlights, stamps, drawings);
 *              their pop-up notes are removed with them
 *   keepLinks  leave link annotations clickable (they have nothing to draw)
 * Hidden annotations are removed without drawing. A filled-in field with no appearance to draw
 * stays as it is (a fillable field), so its value is not lost; `unflattened` lists their names.
 * Returns counts of what was done, and `removed`: the references of the annotations that are no
 * longer on any page (pass them to forgetAnnotations() before saving).
 */
export function drawAnnotationsIntoPages(doc, { forms = true, markups = true, keepLinks = true } = {}) {
  const ctx = doc.context
  const counts = { fields: 0, markups: 0, links: 0, hidden: 0, blank: 0, unflattened: [], removed: new Set() }
  const before = new Set()
  const after = new Set()
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots || !annots.size()) continue
    const keep = []
    for (let i = 0; i < annots.size(); i++) {
      const raw = annots.get(i)
      if (raw instanceof PDFRef) before.add(raw)
      const annot = annots.lookup(i)
      if (!(annot instanceof PDFDict)) continue
      const subtype = annot.get(N('Subtype'))
      if (subtype === N('Link')) {
        if (keepLinks) keep.push(raw)
        else counts.links++
        continue
      }
      const widget = subtype === N('Widget')
      if (widget ? !forms : !markups) { keep.push(raw); continue }
      if (subtype === N('Popup')) continue
      const flags = annot.lookup(N('F'))
      if (flags instanceof PDFNumber && (flags.asNumber() & (HIDDEN | NO_VIEW))) { counts.hidden++; continue }
      const appearance = normalAppearance(ctx, annot)
      if (appearance && drawAppearance(page, annot, appearance)) {
        counts[widget ? 'fields' : 'markups']++
        continue
      }
      const field = widget ? widgetField(ctx, annot) : null
      if (field?.filled) {
        keep.push(raw)
        counts.unflattened.push(field.name || 'unnamed field')
      } else {
        counts.blank++
      }
    }
    if (keep.length) page.node.set(N('Annots'), ctx.obj(keep))
    else page.node.delete(N('Annots'))
    for (const raw of keep) if (raw instanceof PDFRef) after.add(raw)
  }
  // An annotation listed on two pages and kept on one of them is still in use.
  for (const ref of before) if (!after.has(ref)) counts.removed.add(ref)
  return counts
}

/**
 * Makes sure form fields have up-to-date appearances before they are drawn (some PDFs leave
 * that to the reader with NeedAppearances). Missing ones are made with Helvetica. Returns the
 * names of fields that could not be redrawn.
 */
export async function refreshFieldAppearances(doc) {
  const acroForm = doc.catalog.lookup(N('AcroForm'))
  if (!(acroForm instanceof PDFDict)) return []
  const failed = []
  try {
    const form = doc.getForm()
    const all = acroForm.lookup(N('NeedAppearances')) === PDFBool.True
    let font = null
    for (const field of form.getFields()) {
      try {
        if (!all && !field.needsAppearancesUpdate()) continue
        if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) field.defaultUpdateAppearances()
        else if (typeof field.defaultUpdateAppearances === 'function') {
          font ||= await doc.embedFont(StandardFonts.Helvetica)
          field.defaultUpdateAppearances(font)
        }
      } catch {
        failed.push(field.getName())
      }
    }
  } catch {
    failed.push('(the form)')
  }
  return failed
}

export const flattenPdf = {
  accept: PDF_ACCEPT,
  dropLabel: 'Drop a PDF with form fields or comments',
  actionLabel: 'Flatten PDF',
  options: [
    { key: 'forms', label: 'Flatten form fields', type: 'toggle', default: true, help: 'Typed answers, ticks and choices become part of the page and can no longer be changed.' },
    { key: 'markups', label: 'Flatten comments, highlights and stamps', type: 'toggle', default: true, help: 'The text inside pop-up notes is not printed on the page.' },
    { key: 'keepLinks', label: 'Keep links clickable', type: 'toggle', default: true },
  ],
  notes: [
    'The result looks the same in every PDF reader and printer, and the fields can no longer be edited.',
    'Flattening is not a security feature: the text is still in the file and can be copied. Hidden fields and comments are removed, not drawn.',
  ],
  async run(files, options, { progress, signal } = {}) {
    return guard(async () => {
      if (!options.forms && !options.markups && options.keepLinks) return { error: 'Turn on at least one of the options.' }
      progress?.(0.1, 'Reading the PDF')
      const { doc, bytes, name } = await readPdfFile(files[0])
      const failed = options.forms ? await refreshFieldAppearances(doc) : []
      stopIfAborted(signal)
      progress?.(0.4, 'Flattening')
      const counts = drawAnnotationsIntoPages(doc, options)
      const unflattened = [...new Set(counts.unflattened)]
      const hadForm = doc.catalog.lookup(N('AcroForm')) instanceof PDFDict
      if (options.forms && hadForm) {
        if (unflattened.length) {
          // Fields that could not be drawn stay fillable: the form keeps just them.
          const onPages = new Set()
          for (const page of doc.getPages()) {
            const annots = page.node.Annots()
            for (let i = 0; annots && i < annots.size(); i++) if (annots.get(i) instanceof PDFRef) onPages.add(annots.get(i))
          }
          pruneFormFields(doc, onPages)
        } else {
          doc.catalog.delete(N('AcroForm'))
        }
      }
      const total = counts.fields + counts.markups + counts.links + counts.hidden + counts.blank + unflattened.length
      if (!total && !(options.forms && hadForm)) return { note: 'This PDF has no form fields or comments, so there is nothing to flatten.' }
      progress?.(0.7, 'Saving')
      // Tagged (accessible) PDFs point at annotations from their structure tree too: without
      // this, removed fields and comments, hidden ones included, would stay in the file.
      forgetAnnotations(doc, counts.removed)
      await doc.flush()
      collectGarbage(doc)
      const data = await doc.save({ updateFieldAppearances: false })
      const notes = []
      const names = list => `${list.slice(0, 5).join(', ')}${list.length > 5 ? '…' : ''}`
      if (counts.blank) notes.push(`${formatCount(counts.blank)} had nothing to show and ${counts.blank === 1 ? 'was' : 'were'} removed.`)
      if (unflattened.length) {
        const one = unflattened.length === 1
        notes.push(`${one ? 'One filled-in field' : `${formatCount(unflattened.length)} filled-in fields`} could not be drawn into the page, so ${one ? 'it was left as a fillable field, with its value' : 'they were left as fillable fields, with their values'}: ${names(unflattened)}.`)
      }
      const redrawnAsSaved = failed.filter(name => !unflattened.includes(name))
      if (redrawnAsSaved.length) notes.push(`Some fields could not be redrawn and are shown as they were saved: ${names(redrawnAsSaved)}.`)
      return {
        outputs: [pdfOutput(pdfFileName(name, 'flattened'), data)],
        stats: [
          { label: 'Form fields', value: formatCount(counts.fields) },
          { label: 'Comments and markups', value: formatCount(counts.markups) },
          { label: 'Hidden, removed', value: formatCount(counts.hidden) },
          { label: 'Size', value: `${formatBytes(bytes.length)} → ${formatBytes(data.length)}` },
        ],
        note: notes.join(' ') || undefined,
      }
    })
  },
}
