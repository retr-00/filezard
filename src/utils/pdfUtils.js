import { PDFDocument } from 'pdf-lib'

export async function loadPdfBytes(file) {
  return new Uint8Array(await file.arrayBuffer())
}

export function downloadPdfBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function getPdfPageCount(file) {
  const bytes = await loadPdfBytes(file)
  const pdf = await PDFDocument.load(bytes)
  return pdf.getPageCount()
}

export async function renderPdfPageToCanvas(file, pageNum, scale = 1.5) {
  // Use pdf.js for rendering
  const pdfjsLib = await getPdfjs()
  const arrayBuffer = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise
  const page = await pdf.getPage(pageNum)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  const ctx = canvas.getContext('2d')
  await page.render({ canvasContext: ctx, viewport }).promise
  return canvas
}

let pdfjsPromise = null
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
