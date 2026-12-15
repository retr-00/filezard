import { PDFDocument } from 'pdf-lib'

/**
 * Loads a File object as a Uint8Array of bytes.
 * @param {File} file - The file to load.
 * @returns {Promise<Uint8Array>} A promise that resolves with the file bytes.
 */
export async function loadPdfBytes(file) {
  return new Uint8Array(await file.arrayBuffer())
}

/**
 * Triggers a download for PDF bytes.
 * @param {Uint8Array} bytes - The PDF bytes to download.
 * @param {string} filename - The name of the file to save as.
 */
export function downloadPdfBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Gets the total page count of a PDF file.
 * @param {File} file - The PDF file.
 * @returns {Promise<number>} A promise that resolves with the page count.
 */
export async function getPdfPageCount(file) {
  const bytes = await loadPdfBytes(file)
  const pdf = await PDFDocument.load(bytes)
  return pdf.getPageCount()
}

/**
 * Renders a specific PDF page to a canvas.
 * @param {File} file - The PDF file.
 * @param {number} pageNum - The page number to render (1-indexed).
 * @param {number} [scale=1.5] - The scale factor for rendering.
 * @returns {Promise<HTMLCanvasElement>} A promise that resolves with the rendered canvas.
 */
export async function renderPdfPageToCanvas(file, pageNum, scale = 1.5) {
  // Use pdf.js for rendering
  const pdfjsLib = await getPdfjs()
  const arrayBuffer = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ ...pdfjsAssetParams(), data: arrayBuffer }).promise
  const page = await pdf.getPage(pageNum)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  const ctx = canvas.getContext('2d')
  await page.render({ canvasContext: ctx, viewport }).promise
  return canvas
}

/**
 * Where pdf.js finds the data files the site ships with the app (see the pdfjs-data plugin in
 * vite.config.js): CMaps, for Chinese, Japanese and Korean text, and the standard fonts, for
 * PDFs that use one without embedding it. Spread into every pdf.js getDocument() call.
 * Outside a Vite build or dev server (Node tests) there is no base URL and this is empty, so
 * pdf.js keeps its own defaults there.
 * @returns {{ cMapUrl?: string, cMapPacked?: boolean, standardFontDataUrl?: string }}
 */
export function pdfjsAssetParams() {
  const base = import.meta.env?.BASE_URL
  if (typeof base !== 'string') return {}
  // Absolute addresses, so they stay right however the page or a worker resolves them.
  const at = (path) => {
    const url = `${base}${path}`
    try {
      return typeof document !== 'undefined' && document.baseURI ? new URL(url, document.baseURI).href : url
    } catch {
      return url
    }
  }
  return { cMapUrl: at('pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: at('pdfjs/standard_fonts/') }
}

let pdfjsPromise = null

/**
 * Lazily loads the pdf.js library and configures the worker.
 * @returns {Promise<Object>} A promise that resolves with the pdf.js library instance.
 */
export function getPdfjs() {
  if (pdfjsPromise) return pdfjsPromise
  pdfjsPromise = new Promise((resolve) => {
    // pdf.js is available via the pdfjs-dist npm package
    import('pdfjs-dist').then(pdfjsLib => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.mjs',
        import.meta.url
      ).toString()
      resolve(pdfjsLib)
    })
  })
  return pdfjsPromise
}
