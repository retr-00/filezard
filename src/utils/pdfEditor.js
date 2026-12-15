import { getPdfjs, pdfjsAssetParams } from './pdfUtils'
import { describeFont, sampleColors } from './pdfFonts'
import { jpegForPdf } from '../specs/pdf/pdf-pages-jpeg.js'

/**
 * Finds the editable text lines on a rendered page.
 * Call after page.render() has finished (fonts are resolved then).
 * @param {object} page - pdf.js page
 * @param {object} vp - the viewport the page was rendered with
 * @param {CanvasRenderingContext2D} ctx - context of the rendered canvas (used to sample colours)
 * @param {number} dpr - canvas pixels per CSS pixel
 * @returns {Promise<object[]>} lines with fractional coordinates (0-1 of the displayed page)
 */
export async function detectTextLines(page, vp, ctx, dpr = 1) {
  const pdfjs = await getPdfjs()
  const tc = await page.getTextContent()
  const runs = []
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue
    const t = pdfjs.Util.transform(vp.transform, it.transform)
    // Only text that reads left-to-right horizontally on screen
    if (Math.abs(t[1]) > 1e-3 || Math.abs(t[2]) > 1e-3 || t[0] <= 0) continue
    const size = Math.abs(t[3])
    if (size < 2) continue
    runs.push({
      str: it.str, x: t[4], base: t[5], size,
      w: it.width * vp.scale, // width is in PDF user units
      font: describeFont(page, it.fontName, tc.styles),
    })
  }
  runs.sort((a, b) => (Math.abs(a.base - b.base) > Math.min(a.size, b.size) * 0.3 ? a.base - b.base : a.x - b.x))

  const lines = []
  for (const r of runs) {
    const line = lines[lines.length - 1]
    const end = line && line.x + line.w
    // Gaps up to 3x the font size are word gaps (justified text can be wide); larger gaps are separate columns
    if (line && Math.abs(line.base - r.base) <= Math.min(line.size, r.size) * 0.3 && r.x - end < r.size * 3 && r.x - end > -r.size) {
      if (r.x - end > r.size * 0.15 && !line.text.endsWith(' ') && !r.str.startsWith(' ')) line.text += ' '
      if (r.x - end > r.size * 0.45) line.wideGaps = (line.wideGaps || 0) + 1
      line.text += r.str
      line.w = Math.max(line.w, r.x + r.w - line.x)
      if (r.size > line.size) line.size = r.size
      line.runs.push(r)
    } else {
      lines.push({ x: r.x, base: r.base, w: r.w, size: r.size, text: r.str, runs: [r] })
    }
  }

  return lines.map((l, i) => {
    // Use the font of the longest run in the line
    const main = l.runs.reduce((a, b) => (b.str.length > a.str.length ? b : a))
    const top = l.base - l.size * 0.92
    const h = l.size * 1.17
    const { bg, fg } = sampleColors(ctx, l.x * dpr, top * dpr, l.w * dpr, h * dpr)
    return {
      key: `${i}:${Math.round(l.x)}:${Math.round(l.base)}`,
      text: l.text.replace(/\s+/g, ' ').trim(),
      x: l.x / vp.width,
      baseline: l.base / vp.height,
      fontSize: l.size / vp.scale, // PDF points
      font: main.font,
      color: fg,
      // Justified line: keep its full width when the text is rewritten
      justify: (l.wideGaps || 0) >= 2,
      width: l.w / vp.width,
      cover: {
        x: (l.x - 1) / vp.width,
        y: top / vp.height,
        w: (l.w + 2) / vp.width,
        h: h / vp.height,
        color: bg,
      },
    }
  }).filter(l => l.text)
}

/** Parses '#rrggbb' into pdf-lib rgb(). */
function hexToRgb(rgb, hex) {
  const n = parseInt(hex.replace('#', ''), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

// CSS line-height used by the editor's text boxes, and where the first baseline
// sits (as a fraction of font size) for Helvetica/Arial at that line-height.
export const TEXT_LINE_HEIGHT = 1.2
const FIRST_BASELINE = 0.946

/**
 * Writes editor items onto a PDF.
 *
 * Item coordinates are fractions (0-1) of the page as displayed (after /Rotate),
 * so they are independent of zoom. Supported items:
 *  - { type: 'text', x, y, text, fontSize (pt), color }
 *  - { type: 'rect' | 'highlight' | 'whiteout', x, y, w, h, color, strokeWidth }
 *  - { type: 'draw', points: [{x,y}], color, strokeWidth }
 *  - { type: 'image', x, y, w, h, bytes: Uint8Array, mime }
 *
 * @param {Uint8Array} bytes - Original PDF bytes (not modified).
 * @param {Record<number, object[]>} itemsByPage - Items keyed by 0-based page index.
 * @returns {Promise<Uint8Array>} The edited PDF.
 */
export async function applyPdfEdits(bytes, itemsByPage) {
  const [{ PDFDocument, StandardFonts, rgb, degrees, LineCapStyle }, pdfjs] = await Promise.all([
    import('pdf-lib'),
    getPdfjs(),
  ])

  const pdfDoc = await PDFDocument.load(bytes.slice(), { ignoreEncryption: true })
  // pdf.js gives us the exact display<->PDF transform (handles /Rotate and MediaBox offsets)
  const jsDoc = await pdfjs.getDocument({ ...pdfjsAssetParams(), data: bytes.slice() }).promise
  const pages = pdfDoc.getPages()

  // Closest standard font for edited existing text
  const STD = {
    sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
    serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
    mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
  }
  const fontCache = {}
  const fontFor = async (f = {}) => {
    const name = STD[f.generic || 'sans'][(f.bold ? 1 : 0) + (f.italic ? 2 : 0)]
    if (!fontCache[name]) fontCache[name] = await pdfDoc.embedFont(StandardFonts[name])
    return fontCache[name]
  }

  for (const [key, items] of Object.entries(itemsByPage)) {
    const idx = Number(key)
    if (!items?.length || !pages[idx]) continue
    const page = pages[idx]
    const vp = (await jsDoc.getPage(idx + 1)).getViewport({ scale: 1 })
    const rot = ((vp.rotation % 360) + 360) % 360
    const toPdf = (fx, fy) => {
      const [x, y] = vp.convertToPdfPoint(fx * vp.width, fy * vp.height)
      return { x, y }
    }
    // Upright box on screen -> anchor at its on-screen bottom-left, rotated with the page
    const box = (x, y, w, h) => {
      const o = toPdf(x, y + h)
      return { x: o.x, y: o.y, width: w * vp.width, height: h * vp.height, rotate: degrees(rot) }
    }

    for (const it of items) {
      if (it.type === 'textedit') {
        const c = it.cover
        page.drawRectangle({ ...box(c.x, c.y, c.w, c.h), color: hexToRgb(rgb, c.color) })
        if (!it.text.trim()) continue
        const f = await fontFor(it.font)
        const color = hexToRgb(rgb, it.color)
        try {
          const words = it.text.trim().split(/\s+/)
          const wordsW = words.reduce((n, w) => n + f.widthOfTextAtSize(w, it.fontSize), 0)
          const targetW = (it.width || 0) * vp.width
          const gap = words.length > 1 ? (targetW - wordsW) / (words.length - 1) : 0
          const naturalGap = f.widthOfTextAtSize(' ', it.fontSize)
          if (it.justify && words.length > 1 && gap > naturalGap && gap < it.fontSize * 3) {
            // Spread words across the original line width, like the justified original
            let off = 0
            for (const w of words) {
              const o = toPdf(it.x + off / vp.width, it.baseline)
              page.drawText(w, { x: o.x, y: o.y, size: it.fontSize, font: f, color, rotate: degrees(rot) })
              off += f.widthOfTextAtSize(w, it.fontSize) + gap
            }
          } else {
            const o = toPdf(it.x, it.baseline)
            page.drawText(it.text, { x: o.x, y: o.y, size: it.fontSize, font: f, color, rotate: degrees(rot) })
          }
        } catch {
          throw new Error(`The text "${it.text}" contains characters the built-in PDF fonts can't encode. Use basic Latin characters.`)
        }
      } else if (it.type === 'whiteout') {
        page.drawRectangle({ ...box(it.x, it.y, it.w, it.h), color: rgb(1, 1, 1) })
      } else if (it.type === 'highlight') {
        page.drawRectangle({ ...box(it.x, it.y, it.w, it.h), color: hexToRgb(rgb, it.color), opacity: 0.35 })
      } else if (it.type === 'rect') {
        page.drawRectangle({
          ...box(it.x, it.y, it.w, it.h),
          borderColor: hexToRgb(rgb, it.color),
          borderWidth: it.strokeWidth,
        })
      } else if (it.type === 'draw') {
        const color = hexToRgb(rgb, it.color)
        for (let i = 1; i < it.points.length; i++) {
          page.drawLine({
            start: toPdf(it.points[i - 1].x, it.points[i - 1].y),
            end: toPdf(it.points[i].x, it.points[i].y),
            thickness: it.strokeWidth,
            color,
            lineCap: LineCapStyle.Round,
          })
        }
      } else if (it.type === 'image') {
        // A photo of a signature carries EXIF (GPS, phone, time): it goes in without it.
        const img = it.mime === 'image/png' ? await pdfDoc.embedPng(it.bytes) : await pdfDoc.embedJpg(jpegForPdf(it.bytes))
        page.drawImage(img, box(it.x, it.y, it.w, it.h))
      } else if (it.type === 'text') {
        const lines = it.text.split('\n')
        const textFont = await fontFor(it.font)
        const fy = it.fontSize / vp.height // font size as a fraction of page height
        lines.forEach((line, i) => {
          if (!line) return
          const baseline = it.y + fy * (FIRST_BASELINE + i * TEXT_LINE_HEIGHT)
          const o = toPdf(it.x, baseline)
          try {
            page.drawText(line, {
              x: o.x, y: o.y, size: it.fontSize, font: textFont,
              color: hexToRgb(rgb, it.color), rotate: degrees(rot),
            })
          } catch {
            throw new Error(`The text "${line}" contains characters the built-in PDF font can't encode. Use basic Latin characters.`)
          }
        })
      }
    }
  }

  jsDoc.destroy()
  return pdfDoc.save()
}
