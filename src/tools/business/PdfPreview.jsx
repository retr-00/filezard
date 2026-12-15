// Shows the pages of a PDF (bytes) by drawing them with pdf.js, so the preview is the
// exact file that will be downloaded. Pages are drawn off-screen and swapped in when
// ready, so typing does not make the preview flicker. Every build is parsed in one
// pdf.js worker shared by the previews on the page (src/specs/business/pdf-worker.js).
import React, { useEffect, useRef, useState } from 'react'
import { Box, Typography, Alert } from '@mui/material'
import { holdPdfWorker, openPdf, closePdf } from '../../specs/business/pdf-worker.js'
import { pdfjsAssetParams } from '../../utils/pdfUtils.js'

let pdfjsPromise = null

/** Loads pdf.js once and points it at its worker (bundled by Vite, never fetched from elsewhere). */
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist')
      .then(lib => {
        if (!lib.GlobalWorkerOptions.workerSrc) {
          lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString()
        }
        return lib
      })
      .catch(error => {
        pdfjsPromise = null
        throw error
      })
  }
  return pdfjsPromise
}

const CANVAS_STYLE = {
  width: '100%', height: 'auto', display: 'block', background: '#fff',
  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.18)', borderRadius: '2px', marginBottom: '14px',
}

export default function PdfPreview({ bytes, busy = false, maxPages = 5, label = 'Preview of the PDF' }) {
  const host = useRef(null)
  const [width, setWidth] = useState(0)
  const [status, setStatus] = useState({ pages: 0, error: '' })

  // Follow the width of the preview column.
  useEffect(() => {
    const el = host.current
    if (!el) return undefined
    const measure = () => setWidth(Math.floor(el.clientWidth))
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const el = host.current
    if (!el) return undefined
    if (!bytes) {
      // No PDF (nothing built yet, or the details have an error): never show outdated pages.
      el.replaceChildren()
      setStatus({ pages: 0, error: '' })
      return undefined
    }
    if (width < 50) return undefined
    let cancelled = false
    let loading = null
    const renders = []
    ;(async () => {
      try {
        const pdfjs = await loadPdfjs()
        if (cancelled) return
        loading = openPdf(pdfjs, { ...pdfjsAssetParams(), data: bytes.slice(), verbosity: 0, isEvalSupported: false })
        const doc = await loading.promise
        if (cancelled) return
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        const canvases = []
        for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
          const page = await doc.getPage(i)
          if (cancelled) return
          const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * ratio })
          const canvas = document.createElement('canvas')
          canvas.width = Math.floor(viewport.width)
          canvas.height = Math.floor(viewport.height)
          canvas.setAttribute('role', 'img')
          canvas.setAttribute('aria-label', `Page ${i} of ${doc.numPages}`)
          Object.assign(canvas.style, CANVAS_STYLE)
          const render = page.render({ canvas, viewport })
          renders.push(render)
          await render.promise
          if (cancelled) return
          canvases.push(canvas)
        }
        el.replaceChildren(...canvases)
        setStatus({ pages: doc.numPages, error: '' })
      } catch (error) {
        if (!cancelled && error?.name !== 'RenderingCancelledException') {
          setStatus({ pages: 0, error: 'The preview could not be drawn in this browser. The download still works.' })
        }
      }
    })()
    return () => {
      cancelled = true
      for (const render of renders) render.cancel()
      // Closes this build's document (and cancels its loading); the shared worker stays.
      if (loading) closePdf(loading)
    }
  }, [bytes, width, maxPages])

  // Keeps the shared worker while this preview is on the page; it stops after the last
  // preview closes and its documents are closed.
  useEffect(() => holdPdfWorker(), [])

  return (
    <Box>
      <Box sx={{ bgcolor: '#eef1f5', borderRadius: 2, p: { xs: 1, sm: 2 }, position: 'relative' }}>
        {/* React never renders children here: the canvases are added by the effect above. */}
        <Box ref={host} role="group" aria-label={label} sx={{ width: '100%', minHeight: 160 }} />
        {!bytes && !status.error && (
          <Typography variant="body2" color="text.secondary" sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {busy ? 'Preparing the preview…' : 'The preview appears here.'}
          </Typography>
        )}
      </Box>
      <Box sx={{ mt: 1, minHeight: 20 }} aria-live="polite">
        {status.error && <Alert severity="warning" variant="outlined">{status.error}</Alert>}
        {!status.error && (
          <Typography variant="caption" color="text.secondary">
            {busy ? 'Updating…' : status.pages > maxPages
              ? `Showing the first ${maxPages} of ${status.pages} pages. The download has all of them.`
              : status.pages ? `${status.pages} ${status.pages === 1 ? 'page' : 'pages'}` : ''}
          </Typography>
        )}
      </Box>
    </Box>
  )
}
