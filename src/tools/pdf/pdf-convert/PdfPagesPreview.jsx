// Draws the first pages of a PDF (bytes) with pdf.js, so a preview shows exactly the file that
// will be downloaded. Pages are drawn off-screen and swapped in when ready (no flicker while typing).
import React, { useEffect, useRef, useState } from 'react'
import { Box, Typography, Alert } from '@mui/material'
import { openWithPdfjs } from '../../../specs/pdf/pdf-convert-engines.js'

const CANVAS_STYLE = {
  width: '100%', height: 'auto', display: 'block', background: '#fff',
  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.18)', borderRadius: '2px', marginBottom: '14px',
}

export default function PdfPagesPreview({ bytes, busy = false, maxPages = 3, label = 'Preview of the PDF' }) {
  const host = useRef(null)
  const [width, setWidth] = useState(0)
  const [status, setStatus] = useState({ pages: 0, error: '' })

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
      el.replaceChildren()
      setStatus({ pages: 0, error: '' })
      return undefined
    }
    if (width < 50) return undefined
    let cancelled = false
    let doc = null
    const renders = []
    ;(async () => {
      try {
        const opened = await openWithPdfjs(bytes)
        // Cleaned up while opening (the text changed again): nothing else will release it.
        if (cancelled) { opened.destroy().catch(() => {}); return }
        doc = opened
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
          const render = page.render({ canvasContext: canvas.getContext('2d'), viewport })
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
      doc?.destroy().catch(() => {})
    }
  }, [bytes, width, maxPages])

  return (
    <Box>
      <Box sx={{ bgcolor: '#eef1f5', borderRadius: 2, p: { xs: 1, sm: 2 }, position: 'relative' }}>
        {/* React never renders children here: the canvases are added by the effect above. */}
        <Box ref={host} role="group" aria-label={label} sx={{ width: '100%', minHeight: 160 }} />
        {!bytes && !status.error && (
          <Typography variant="body2" color="text.secondary" sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', px: 2, textAlign: 'center' }}>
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
