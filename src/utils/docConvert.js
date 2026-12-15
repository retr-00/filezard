import { cleanRenderedDocx } from '../specs/pdf/pdf-pages-docx-safety.js'

export { pdfToDocx } from './pdfToWord'

const PX_TO_PT = 0.75 // CSS px (96 dpi) -> PDF points (72 dpi)

/**
 * docx-preview sizes the <svg> of each VML shape from its contents in an animation frame, which
 * may run before the cleaned document is attached. Size them again once it is laid out.
 */
function fitVmlShapes(host) {
  for (const svg of host.querySelectorAll('svg')) {
    if (svg.parentElement?.closest('svg')) continue
    const shape = svg.firstElementChild
    if (typeof shape?.getBBox !== 'function') continue
    try {
      const box = shape.getBBox()
      if (box.width || box.height) {
        svg.setAttribute('width', `${Math.ceil(box.x + box.width)}`)
        svg.setAttribute('height', `${Math.ceil(box.y + box.height)}`)
      }
    } catch { /* not laid out: keep the size it has */ }
  }
}

/**
 * Finds a row near `target` (searching upward) where every pixel is near-white,
 * so page cuts land between lines of text rather than through them.
 */
function findCleanCut(ctx, width, target, minY) {
  const searchFrom = Math.max(minY, Math.floor(target - (target - minY) * 0.2))
  const band = ctx.getImageData(0, searchFrom, width, target - searchFrom).data
  for (let row = target - searchFrom - 1; row >= 0; row--) {
    let clean = true
    const off = row * width * 4
    for (let x = 0; x < width * 4; x += 4) {
      if (band[off + x] < 245 || band[off + x + 1] < 245 || band[off + x + 2] < 245) {
        clean = false
        break
      }
    }
    if (clean) return searchFrom + row
  }
  return target
}

/**
 * Converts a .docx file to a PDF entirely in the browser.
 * The document is laid out with docx-preview, rasterised page by page, and
 * packed into a PDF (text is rendered as images, so it is not selectable).
 *
 * A .docx is untrusted: it is laid out in a container that is not in the page yet, cleaned by
 * cleanRenderedDocx() (no scripts, frames or outside addresses; see pdf-pages-docx-safety.js),
 * and only then attached to be measured and drawn. Embedded HTML parts (altChunk) are not
 * rendered at all; `onNotice` is told when a document has some.
 * @param {File|Blob} file - The .docx file.
 * @param {(progress: number) => void} [onProgress] - Progress callback (0-100).
 * @param {{ onNotice?: (message: string) => void }} [options]
 * @returns {Promise<Uint8Array>} The PDF bytes.
 */
export async function docxToPdf(file, onProgress = () => {}, { onNotice } = {}) {
  const [{ renderAsync }, { default: html2canvas }, { PDFDocument }] = await Promise.all([
    import('docx-preview'),
    import('html2canvas-pro'),
    import('pdf-lib'),
  ])

  // Off-screen once attached (not display:none, or nothing gets measured). Not attached yet.
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-20000px;top:0;background:#fff;'

  try {
    const doc = await renderAsync(await file.arrayBuffer(), host, null, {
      inWrapper: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      // An embedded HTML part would be shown in an <iframe srcdoc>, which runs its scripts.
      renderAltChunks: false,
    })
    cleanRenderedDocx(host)
    document.body.appendChild(host)
    fitVmlShapes(host)
    const htmlParts = (doc?.documentPart?.rels || []).filter(rel => /afchunk$/i.test(String(rel?.type || ''))).length
    if (htmlParts) {
      onNotice?.(`This document has ${htmlParts === 1 ? 'a part' : `${htmlParts} parts`} stored as embedded web content (HTML), which ${htmlParts === 1 ? 'is' : 'are'} not in the PDF: embedded web content is never opened, for safety.`)
    }
    if (document.fonts?.ready) await document.fonts.ready
    onProgress(10)

    const sections = Array.from(host.querySelectorAll('section.docx'))
    if (!sections.length) throw new Error('The document appears to be empty.')

    const pdf = await PDFDocument.create()
    const SCALE = 2

    for (let s = 0; s < sections.length; s++) {
      const section = sections[s]
      const cs = getComputedStyle(section)
      const widthPx = section.offsetWidth
      let pageHPx = parseFloat(cs.minHeight) || 0
      if (!pageHPx || pageHPx < 100) pageHPx = widthPx * Math.SQRT2
      const padT = parseFloat(cs.paddingTop) || 0
      const padB = parseFloat(cs.paddingBottom) || 0

      const canvas = await html2canvas(section, {
        scale: SCALE,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      })
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const pageW = canvas.width
      const pageH = Math.round(pageHPx * SCALE)
      const top = Math.round(padT * SCALE)
      const bottom = Math.round(padB * SCALE)
      const contentH = Math.max(pageH - top - bottom, 50)

      // Slice overflowing sections into page-sized strips with consistent margins
      const strips = []
      if (canvas.height <= pageH + 2) {
        strips.push({ sy: 0, sh: canvas.height, dy: 0 })
      } else {
        let y = 0
        let first = true
        const end = canvas.height - bottom
        while (y < end - 1) {
          const avail = first ? pageH - bottom : contentH
          const startY = first ? 0 : y
          let cut = startY + avail
          if (cut < end) cut = findCleanCut(ctx, pageW, cut, startY + Math.floor(avail / 2))
          else cut = end
          strips.push({ sy: startY, sh: cut - startY, dy: first ? 0 : top })
          y = cut
          first = false
        }
      }

      for (const strip of strips) {
        const page = document.createElement('canvas')
        page.width = pageW
        page.height = pageH
        const pctx = page.getContext('2d')
        pctx.fillStyle = '#fff'
        pctx.fillRect(0, 0, pageW, pageH)
        pctx.drawImage(canvas, 0, strip.sy, pageW, strip.sh, 0, strip.dy, pageW, strip.sh)
        const jpg = await (await fetch(page.toDataURL('image/jpeg', 0.85))).arrayBuffer()
        const img = await pdf.embedJpg(jpg)
        const w = (pageW / SCALE) * PX_TO_PT
        const h = (pageH / SCALE) * PX_TO_PT
        pdf.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h })
      }
      onProgress(10 + ((s + 1) / sections.length) * 85)
    }

    const bytes = await pdf.save()
    onProgress(100)
    return bytes
  } finally {
    host.remove()
  }
}
