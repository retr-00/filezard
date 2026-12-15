// Opens a PDF with pdf.js and measures how much of each page is marked, for Remove Blank Pages.
// The drawing and measuring is measurePages() in src/specs/pdf/pdf-pages-blank.js (tested in
// Node); this file only supplies the browser's pdf.js and a canvas.
import { getPdfjs, pdfjsAssetParams } from '../../../utils/pdfUtils.js'
import { measurePages } from '../../../specs/pdf/pdf-pages-blank.js'

/**
 * One entry per page, in page order: its inkRatio(), or null for a page with a picture that
 * could not be drawn. `bytes` may be detached by pdf.js; pass a copy.
 */
export async function measurePageInk(bytes, { edge = 0, signal, progress } = {}) {
  const pdfjs = await getPdfjs()
  const doc = await pdfjs.getDocument({ ...pdfjsAssetParams(), data: bytes }).promise
  const canvas = document.createElement('canvas')
  try {
    return await measurePages(doc, { canvas, OPS: pdfjs.OPS, edge, signal, progress })
  } finally {
    canvas.width = 0
    canvas.height = 0
    await doc.destroy()
  }
}
