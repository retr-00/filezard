import { getPdfjs, pdfjsAssetParams } from './pdfUtils'
import { describeFont, sampleColors } from './pdfFonts'

/*
 * In-browser PDF -> Word (.docx) conversion that keeps formatting:
 *  - fonts (family, size, bold, italic) and text colour per run
 *  - paragraphs, alignment (left/centre/right/justified), indents and spacing
 *  - page size and margins, so Word wraps lines close to the original
 *  - simple tables (text laid out in aligned columns)
 *  - images, cropped from the rendered page at their original size
 *  - page breaks between PDF pages
 * Vector drawings (charts made of lines), multi-column flow and exact
 * positioning are approximated, not reproduced.
 */

const RENDER_SCALE = 2
const TWIP = 20 // twips per point

const OPS_SAVE = 'save'
const OPS_RESTORE = 'restore'
const OPS_TRANSFORM = 'transform'
const OPS_IMAGES = ['paintImageXObject', 'paintInlineImageXObject', 'paintImageXObjectRepeat']

function mul(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

/** Image placements (in display coordinates of `vp`) from a page's operator list. */
async function findImages(page, vp, pdfjs) {
  const ops = await page.getOperatorList()
  const names = Object.fromEntries(Object.entries(pdfjs.OPS).map(([k, v]) => [v, k]))
  const stack = []
  let ctm = [1, 0, 0, 1, 0, 0]
  const boxes = []
  for (let i = 0; i < ops.fnArray.length; i++) {
    const op = names[ops.fnArray[i]]
    if (op === OPS_SAVE) stack.push(ctm)
    else if (op === OPS_RESTORE) ctm = stack.pop() || [1, 0, 0, 1, 0, 0]
    else if (op === OPS_TRANSFORM) ctm = mul(ctm, ops.argsArray[i])
    else if (op === 'paintFormXObjectBegin') {
      stack.push(ctm)
      const m = ops.argsArray[i][0]
      if (Array.isArray(m) && m.length === 6) ctm = mul(ctm, m)
    } else if (op === 'paintFormXObjectEnd') ctm = stack.pop() || [1, 0, 0, 1, 0, 0]
    else if (OPS_IMAGES.includes(op)) {
      // The image fills the unit square under the current transform
      const m = mul(vp.transform, ctm)
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
      // Clip to the page
      const x2 = Math.min(vp.width, box.x + box.w), y2 = Math.min(vp.height, box.y + box.h)
      box.x = Math.max(0, box.x); box.y = Math.max(0, box.y); box.w = x2 - box.x; box.h = y2 - box.y
      if (box.w >= 12 && box.h >= 12) boxes.push(box)
    }
  }
  return boxes
}

/** Text runs in display coordinates (top-left origin, points), with font and colour. */
async function getRuns(page, vp, pdfjs, ctx) {
  const tc = await page.getTextContent()
  const runs = []
  for (const it of tc.items) {
    if (!it.str) continue
    const t = pdfjs.Util.transform(vp.transform, it.transform)
    const horizontal = Math.abs(t[1]) < 1e-3 && Math.abs(t[2]) < 1e-3 && t[0] > 0
    const size = horizontal ? Math.abs(t[3]) : Math.hypot(t[2], t[3])
    if (!it.str.trim() && !runs.length) continue
    const font = describeFont(page, it.fontName, tc.styles)
    const run = { str: it.str, x: t[4], base: t[5], size: Math.max(size, 1), w: it.width, font, horizontal, color: '#000000' }
    if (horizontal && it.str.trim()) {
      const top = run.base - size * 0.85
      run.color = sampleColors(ctx, run.x * RENDER_SCALE, top * RENDER_SCALE, Math.max(1, run.w) * RENDER_SCALE, size * RENDER_SCALE).fg
    }
    runs.push(run)
  }
  return runs.filter(r => r.horizontal)
}

const sameStyle = (a, b) =>
  a.font.wordFont === b.font.wordFont && a.font.bold === b.font.bold && a.font.italic === b.font.italic &&
  Math.abs(a.size - b.size) < 0.25 && a.color === b.color

/** Groups runs into lines, and each line into segments separated by wide gaps (columns). */
function buildLines(runs) {
  runs = runs.filter(r => r.str.trim() || r.w > 0)
  runs.sort((a, b) => (Math.abs(a.base - b.base) > Math.min(a.size, b.size) * 0.35 ? a.base - b.base : a.x - b.x))
  const lines = []
  for (const r of runs) {
    const line = lines[lines.length - 1]
    if (line && Math.abs(line.base - r.base) <= Math.min(line.size, r.size) * 0.35) {
      line.runs.push(r)
      line.size = Math.max(line.size, r.size)
    } else {
      lines.push({ base: r.base, size: r.size, runs: [r] })
    }
  }

  for (const line of lines) {
    line.runs.sort((a, b) => a.x - b.x)
    const segs = []
    let seg = null
    let prevEnd = null
    let pendingSpace = false
    for (const r of line.runs) {
      // pdf.js reports some spaces as separate items; remember them but don't let them bridge column gaps
      if (!r.str.trim()) { if (seg) pendingSpace = true; continue }
      const gap = prevEnd === null ? 0 : r.x - prevEnd
      if (!seg || gap > Math.max(r.size, 6) * 2.2) {
        seg = { x: r.x, end: r.x + r.w, parts: [] }
        segs.push(seg)
      } else if (pendingSpace || gap > r.size * 0.12) {
        const last = seg.parts[seg.parts.length - 1]
        if (!last.text.endsWith(' ') && !r.str.startsWith(' ')) last.text += ' '
      }
      const last = seg.parts[seg.parts.length - 1]
      if (last && sameStyle(last, r)) last.text += r.str
      else seg.parts.push({ text: r.str, font: r.font, size: r.size, color: r.color })
      seg.end = Math.max(seg.end, r.x + r.w)
      prevEnd = r.x + r.w
      pendingSpace = false
    }
    line.segs = segs
    line.x = segs[0]?.x ?? 0
    line.end = segs[segs.length - 1]?.end ?? 0
  }
  return lines.filter(l => l.segs.length)
}

/** Detects runs of consecutive lines that form a table (2+ aligned columns). */
function markTables(lines) {
  const blocks = []
  let i = 0
  while (i < lines.length) {
    if (lines[i].segs.length >= 2) {
      const cols = lines[i].segs.map(s => s.x)
      let j = i + 1
      while (
        j < lines.length && lines[j].segs.length >= 2 &&
        lines[j].base - lines[j - 1].base < lines[j].size * 3 &&
        lines[j].segs.every(s => cols.some(c => Math.abs(c - s.x) < 12) || s.x > cols[cols.length - 1])
      ) {
        for (const s of lines[j].segs) if (!cols.some(c => Math.abs(c - s.x) < 12)) cols.push(s.x)
        j++
      }
      if (j - i >= 2) {
        cols.sort((a, b) => a - b)
        blocks.push({ type: 'table', lines: lines.slice(i, j), cols, top: lines[i].base - lines[i].size })
        i = j
        continue
      }
    }
    blocks.push({ type: 'line', line: lines[i] })
    i++
  }
  return blocks
}

/** Merges consecutive lines into paragraphs. */
function buildParagraphs(blocks, content) {
  const out = []
  let para = null
  const contentW = content.right - content.left
  for (const b of blocks) {
    if (b.type !== 'line') { para = null; out.push(b); continue }
    const line = b.line
    const prev = para && para.lines[para.lines.length - 1]
    const gap = prev ? line.base - prev.base : 0
    const firstPart = line.segs[0].parts[0]
    const prevPart = prev?.segs[prev.segs.length - 1].parts.slice(-1)[0]
    const continues =
      prev && line.segs.length === 1 && prev.segs.length === 1 &&
      Math.abs(prev.size - line.size) < 0.6 &&
      gap > 0 && gap < line.size * 1.75 &&
      prev.end > content.left + contentW * 0.75 && // previous line ran to (near) the margin
      Math.abs(line.x - para.lines[para.lines.length > 1 ? 1 : 0].x) < line.size * 2.5 &&
      !/^[•▪◦●■\-–*]\s|^\d+[.)]\s/.test(firstPart.text) && // a new list item
      prevPart.font.bold === firstPart.font.bold
    if (continues) {
      para.lines.push(line)
    } else {
      para = { type: 'para', lines: [line] }
      out.push(para)
    }
  }
  return out
}

function alignmentOf(para, content) {
  const ls = para.lines
  const cw = content.right - content.left
  const center = (content.left + content.right) / 2
  const tol = Math.max(cw * 0.02, 4)
  const centred = ls.every(l => Math.abs((l.x + l.end) / 2 - center) < tol) && ls[0].x > content.left + cw * 0.05
  if (centred) return 'center'
  const rightAligned = ls.every(l => Math.abs(l.end - content.right) < tol) && ls[0].x > content.left + cw * 0.25
  if (rightAligned) return 'right'
  if (ls.length > 1 && ls.slice(0, -1).every(l => Math.abs(l.end - content.right) < tol)) return 'both'
  return 'left'
}

/**
 * Converts a PDF to an editable Word (.docx) file entirely in the browser.
 * @param {File|Blob} file - The PDF file.
 * @param {(progress: number) => void} [onProgress] - Progress callback (0-100).
 * @returns {Promise<Blob>} The .docx file.
 */
export async function pdfToDocx(file, onProgress = () => {}) {
  const [pdfjs, docx] = await Promise.all([getPdfjs(), import('docx')])
  const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, BorderStyle, AlignmentType } = docx

  const pdf = await pdfjs.getDocument({ ...pdfjsAssetParams(), data: new Uint8Array(await file.arrayBuffer()) }).promise
  const children = []
  let section = null
  let totalText = 0
  const sizeWeights = new Map()
  const fontWeights = new Map()

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p)
    const vp = page.getViewport({ scale: 1 })

    // Render once: used to sample text colours and to crop images
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(vp.width * RENDER_SCALE)
    canvas.height = Math.ceil(vp.height * RENDER_SCALE)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: RENDER_SCALE }), intent: 'print' }).promise

    const imageBoxes = await findImages(page, vp, pdfjs)
    const runs = await getRuns(page, vp, pdfjs, ctx)
    const lines = buildLines(runs)
    totalText += lines.reduce((n, l) => n + l.segs.reduce((m, s) => m + s.parts.reduce((k, pt) => k + pt.text.length, 0), 0), 0)

    for (const l of lines) for (const s of l.segs) for (const pt of s.parts) {
      const k = Math.round(pt.size * 2) / 2
      sizeWeights.set(k, (sizeWeights.get(k) || 0) + pt.text.length)
      fontWeights.set(pt.font.wordFont, (fontWeights.get(pt.font.wordFont) || 0) + pt.text.length)
    }

    // Content box: where text sits on the page (sets the Word margins)
    const xs = lines.map(l => l.x), ends = lines.map(l => l.end)
    const content = lines.length
      ? { left: Math.min(...xs), right: Math.max(...ends), top: Math.min(...lines.map(l => l.base - l.size)), bottom: Math.max(...lines.map(l => l.base)) }
      : { left: 72, right: vp.width - 72, top: 72, bottom: vp.height - 72 }
    content.left = Math.max(18, content.left)
    content.right = Math.min(vp.width - 18, Math.max(content.right, content.left + 100))

    if (!section) {
      section = {
        width: vp.width, height: vp.height,
        margin: {
          left: content.left, right: vp.width - content.right,
          top: Math.max(18, content.top - 2), bottom: Math.max(18, vp.height - content.bottom - 12),
        },
      }
    }
    const marginLeft = section.margin.left
    const textWidth = section.width - section.margin.left - section.margin.right

    // Skip a full-page image when the page also has text (e.g. an OCR'd scan) to avoid duplicates
    const images = imageBoxes.filter(b => !(lines.length && b.w * b.h > vp.width * vp.height * 0.8))

    const blocks = buildParagraphs(markTables(lines), content)
    // Interleave images with text blocks by vertical position
    const flow = [
      ...blocks.map(b => ({ b, top: b.type === 'para' ? b.lines[0].base - b.lines[0].size : b.top })),
      ...images.map(img => ({ b: { type: 'image', img }, top: img.y })),
    ].sort((a, b) => a.top - b.top)

    let first = true
    let prevBottom = section.margin.top
    const pageStart = () => {
      const v = p > 1 && first
      first = false
      return v
    }

    const runOf = (pt) => new TextRun({
      text: pt.text,
      font: pt.font.wordFont,
      size: Math.max(2, Math.round(pt.size * 2)),
      bold: pt.font.bold,
      italics: pt.font.italic,
      color: pt.color.replace('#', ''),
    })

    for (const { b, top } of flow) {
      const before = Math.max(0, Math.min(top - prevBottom, 200))
      if (b.type === 'image') {
        const { img } = b
        const c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(img.w * RENDER_SCALE))
        c.height = Math.max(1, Math.round(img.h * RENDER_SCALE))
        c.getContext('2d').drawImage(canvas, img.x * RENDER_SCALE, img.y * RENDER_SCALE, c.width, c.height, 0, 0, c.width, c.height)
        const data = new Uint8Array(await (await fetch(c.toDataURL('image/png'))).arrayBuffer())
        const maxW = textWidth
        const scale = Math.min(1, maxW / img.w)
        const centreX = img.x + img.w / 2
        const alignment =
          Math.abs(centreX - (content.left + content.right) / 2) < textWidth * 0.08 ? AlignmentType.CENTER
            : img.x > content.left + textWidth * 0.5 ? AlignmentType.RIGHT : AlignmentType.LEFT
        children.push(new Paragraph({
          pageBreakBefore: pageStart(),
          alignment,
          indent: alignment === AlignmentType.LEFT ? { left: Math.max(0, Math.round((img.x - marginLeft) * TWIP)) } : undefined,
          spacing: { before: Math.round(before * TWIP), after: 0 },
          children: [new ImageRun({ type: 'png', data, transformation: { width: img.w * scale * (96 / 72), height: img.h * scale * (96 / 72) } })],
        }))
        prevBottom = img.y + img.h
      } else if (b.type === 'table') {
        const cols = b.cols
        const bounds = cols.map((c, i) => [c, i + 1 < cols.length ? cols[i + 1] : content.right])
        const widths = bounds.map(([a, z]) => Math.max(200, Math.round((z - a) * TWIP)))
        const rows = b.lines.map(line => {
          const cells = cols.map(() => [])
          for (const s of line.segs) {
            let ci = cols.findIndex(c => Math.abs(c - s.x) < 12)
            if (ci < 0) ci = Math.max(0, cols.findIndex(c => c > s.x) - 1)
            cells[ci].push(...s.parts)
          }
          return new TableRow({
            children: cells.map((parts, ci) => new TableCell({
              width: { size: widths[ci], type: WidthType.DXA },
              children: [new Paragraph({ children: parts.map(runOf) })],
            })),
          })
        })
        const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
        if (pageStart()) children.push(new Paragraph({ pageBreakBefore: true, children: [] }))
        children.push(new Table({
          columnWidths: widths,
          rows,
          borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
          indent: { size: Math.max(0, Math.round((cols[0] - marginLeft) * TWIP)), type: WidthType.DXA },
        }))
        const last = b.lines[b.lines.length - 1]
        prevBottom = last.base + last.size * 0.25
      } else {
        const ls = b.lines
        const align = alignmentOf(b, content)
        const restX = ls.length > 1 ? ls[1].x : ls[0].x
        const lineGap = ls.length > 1 ? (ls[ls.length - 1].base - ls[0].base) / (ls.length - 1) : null
        // Exact line height; Word puts the first baseline ~80% of the way down the first line
        const L = Math.max(lineGap || 0, ls[0].size * 1.2)
        const paraBefore = Math.max(0, Math.min(ls[0].base - 0.8 * L - prevBottom, 300))
        const runs = []
        ls.forEach((l, li) => {
          l.segs.forEach((s, si) => {
            s.parts.forEach((pt, pi) => {
              let text = pt.text
              if (pi === 0 && (li > 0 || si > 0)) {
                // Join wrapped lines; drop soft hyphens at line ends
                const prevRun = runs[runs.length - 1]
                if (prevRun && si === 0 && /[A-Za-z]-$/.test(prevRun.text)) prevRun.text = prevRun.text.slice(0, -1)
                else if (prevRun && !/\s$/.test(prevRun.text)) text = (si > 0 ? '\t' : ' ') + text.replace(/^\s+/, '')
              }
              runs.push({ ...pt, text: li === ls.length - 1 && si === l.segs.length - 1 && pi === s.parts.length - 1 ? text.replace(/\s+$/, '') : text })
            })
          })
        })
        const isLeft = align === 'left' || align === 'both'
        children.push(new Paragraph({
          pageBreakBefore: pageStart(),
          alignment: { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, both: AlignmentType.JUSTIFIED }[align],
          indent: isLeft
            ? (() => {
              // Word wants positive values: a first line further left than the rest is a "hanging" indent
              const left = Math.max(0, Math.round((restX - marginLeft) * TWIP))
              const first = Math.round((ls[0].x - restX) * TWIP)
              return first >= 0 ? { left, firstLine: first } : { left, hanging: Math.min(-first, left) }
            })()
            : undefined,
          spacing: {
            before: Math.round(paraBefore * TWIP),
            after: 0,
            line: Math.round(L * TWIP),
            lineRule: 'exact',
          },
          children: runs.filter(r => r.text).map(runOf),
        }))
        prevBottom = ls[ls.length - 1].base + 0.2 * L
      }
    }

    if (first && p > 1) children.push(new Paragraph({ pageBreakBefore: true, children: [] }))
    page.cleanup()
    onProgress((p / pdf.numPages) * 90)
  }

  if (!totalText && !children.length) {
    throw new Error('No text or images were found in this PDF.')
  }
  if (!totalText) {
    throw new Error('No selectable text was found. This PDF is probably a scanned image, which needs OCR to convert to editable text.')
  }

  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const bodyFont = top(fontWeights) || 'Calibri'
  const bodySize = top(sizeWeights) || 11
  const tw = (pt) => Math.round(pt * TWIP)

  const doc = new Document({
    styles: { default: { document: { run: { font: bodyFont, size: Math.round(bodySize * 2) }, paragraph: { spacing: { after: 0 } } } } },
    sections: [{
      properties: {
        page: {
          size: { width: tw(section.width), height: tw(section.height) },
          margin: { top: tw(section.margin.top), bottom: tw(section.margin.bottom), left: tw(section.margin.left), right: tw(section.margin.right), header: 0, footer: 0 },
        },
      },
      children,
    }],
  })

  const blob = await Packer.toBlob(doc)
  pdf.destroy()
  onProgress(100)
  return blob
}
