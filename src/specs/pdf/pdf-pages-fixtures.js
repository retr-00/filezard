// Test helpers for the "pdf-pages" specs (used by the *.test.js files only, never by the app).
// Builds small PDFs with pdf-lib and reads results back with pdf-lib and pdf.js (legacy build,
// which runs in Node) so tests can check page order, positions and what is left in the file.
import {
  PDFDocument, StandardFonts, PDFName, PDFString, PDFHexString, PDFNumber, PDFDict, PDFArray, PDFStream, PDFRef, degrees,
} from 'pdf-lib'

/**
 * Builds a PDF. Each page: { width, height, label, rotate, crop: [x, y, w, h], media: [x, y, w, h],
 * marker, blank }. The label is drawn in Helvetica near the top-left of the unrotated page;
 * `marker` adds an uncompressed content stream holding that text as a comment, so tests can
 * check whether the page's content is still somewhere in the saved bytes.
 */
export async function makePdf(pages, { outline = [], links = [], fields = [], title } = {}) {
  const doc = await PDFDocument.create()
  if (title) doc.setTitle(title)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  pages.forEach((spec, i) => {
    const width = spec.width ?? 300
    const height = spec.height ?? 400
    const page = doc.addPage([width, height])
    if (spec.media) page.setMediaBox(...spec.media)
    if (spec.crop) page.setCropBox(...spec.crop)
    if (spec.rotate) page.setRotation(degrees(spec.rotate))
    if (!spec.blank) {
      const box = page.getCropBox()
      page.drawText(spec.label ?? `P${i + 1}`, { x: box.x + 10, y: box.y + box.height - 30, size: 16, font })
    }
    if (spec.marker) {
      const ref = doc.context.register(doc.context.stream(`% ${spec.marker}\n`))
      page.node.addContentStream(ref)
    }
  })
  const ctx = doc.context
  const all = doc.getPages()
  if (outline.length) {
    const root = ctx.obj({ Type: 'Outlines' })
    const rootRef = ctx.register(root)
    const items = outline.map(target => ctx.obj({
      Title: PDFString.of(`Go to page ${target + 1}`), Parent: rootRef, Dest: [all[target].ref, PDFName.of('Fit')],
    }))
    const refs = items.map(item => ctx.register(item))
    items.forEach((item, i) => {
      if (i > 0) item.set(PDFName.of('Prev'), refs[i - 1])
      if (i < refs.length - 1) item.set(PDFName.of('Next'), refs[i + 1])
    })
    root.set(PDFName.of('First'), refs[0])
    root.set(PDFName.of('Last'), refs[refs.length - 1])
    root.set(PDFName.of('Count'), PDFNumber.of(refs.length))
    doc.catalog.set(PDFName.of('Outlines'), rootRef)
  }
  for (const { from, to } of links) {
    const link = ctx.register(ctx.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 110, 40], Border: [0, 0, 0], Dest: [all[to].ref, PDFName.of('Fit')],
    }))
    all[from].node.addAnnot(link)
  }
  if (fields.length) {
    const form = doc.getForm()
    for (const { name, value, page } of fields) {
      const field = form.createTextField(name)
      field.setText(value)
      field.addToPage(all[page], { x: 20, y: 60, width: 200, height: 24, font })
    }
  }
  return doc.save()
}

export const pdfFile = (bytes, name = 'test.pdf') => new File([bytes], name, { type: 'application/pdf' })

/**
 * A hand-written Letter PDF ("Page 1", "Page 2"… in Helvetica) whose pages give the catalog,
 * not the page tree, as their /Parent. PDF readers open it; pdf-lib alone cannot read the size
 * or rotation of its pages.
 */
export function brokenParentPdf(pages = 3) {
  const objects = ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const catalogId = 2 * pages + 3
  const pageIds = []
  for (let p = 1; p <= pages; p++) {
    const body = `BT /F1 24 Tf 72 720 Td (Page ${p}) Tj ET`
    objects.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`)
    objects.push(`<< /Type /Page /Parent ${catalogId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 1 0 R >> >> /Contents ${objects.length} 0 R >>`)
    pageIds.push(objects.length)
  }
  objects.push(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages} >>`)
  objects.push(`<< /Type /Catalog /Pages ${objects.length} 0 R >>`)
  let out = '%PDF-1.7\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

/** [width, height] of every page's MediaBox. */
export async function pageSizes(bytes) {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map(p => {
    const box = p.getMediaBox()
    return [Math.round(box.width * 100) / 100, Math.round(box.height * 100) / 100]
  })
}

/** Text on every page as pdf.js reads it: [{ str, x, y }] in displayed coordinates (y down). */
export async function pageTexts(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise
  const out = []
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const vp = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      out.push(content.items.filter(it => it.str.trim()).map((it) => {
        const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5])
        return { str: it.str, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }
      }))
    }
  } finally {
    await doc.destroy()
  }
  return out
}

/** Labels per page in reading order (top to bottom, then left to right). */
export async function pageLabels(bytes) {
  const texts = await pageTexts(bytes)
  return texts.map(items => [...items].sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x)).map(it => it.str))
}

/** True when the saved bytes contain the text (only useful for uncompressed streams). */
export const bytesInclude = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, 'latin1'))

/** References (reachable from the trailer) that point at objects missing from the file. */
export async function danglingRefs(bytes) {
  const doc = await PDFDocument.load(bytes)
  const ctx = doc.context
  const missing = []
  const seen = new Set()
  const stack = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean)
  while (stack.length) {
    let obj = stack.pop()
    if (obj instanceof PDFRef) {
      if (seen.has(obj)) continue
      seen.add(obj)
      const target = ctx.lookup(obj)
      if (target === undefined) { missing.push(obj.toString()); continue }
      obj = target
    }
    if (obj instanceof PDFStream) obj = obj.dict
    if (obj instanceof PDFDict) for (const [, value] of obj.entries()) stack.push(value)
    else if (obj instanceof PDFArray) for (const value of obj.asArray()) stack.push(value)
  }
  return missing
}

/** Every PDF string in the file, decoded, for checking that a value is gone. */
export async function allStrings(bytes) {
  const doc = await PDFDocument.load(bytes)
  const found = []
  const walk = (obj, depth = 0) => {
    if (depth > 20 || !obj) return
    if (obj instanceof PDFString || obj instanceof PDFHexString) found.push(obj.decodeText())
    else if (obj instanceof PDFDict) for (const [, v] of obj.entries()) walk(v, depth + 1)
    else if (obj instanceof PDFArray) for (const v of obj.asArray()) walk(v, depth + 1)
  }
  for (const [, obj] of doc.context.enumerateIndirectObjects()) walk(obj instanceof PDFStream ? obj.dict : obj)
  return found
}
