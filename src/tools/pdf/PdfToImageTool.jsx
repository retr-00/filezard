import React, { useState, useCallback, useEffect } from 'react'
import UploadZone, { DownloadButton, Slider, ProgressBar } from '../../components/UploadZone'
import { downloadBlob } from '../../utils/imageUtils'
import { downloadData } from '../shells/common'
// Opens the PDF once with pdf.js: files that only restrict printing or copying open as they are,
// and files that need a password ask for it (it stays in this page).
import { usePdfDocument, PasswordPrompt } from './pdf-convert/usePdfDocument.jsx'
import { Paper, Box, Typography, Button, Alert } from '@mui/material'
import FolderZipIcon from '@mui/icons-material/FolderZip'

// Optional preset props (registry entries "pdf-to-jpg", "pdf-to-png", "pdf-to-webp"):
//   format   'png' | 'jpeg' | 'webp'  image format of the exported pages (without it: PNG, as before)
//   quality  0–1, for JPEG and WebP
const FORMATS = {
  png: { type: 'image/png', ext: 'png', label: 'PNG' },
  jpeg: { type: 'image/jpeg', ext: 'jpg', label: 'JPG' },
  webp: { type: 'image/webp', ext: 'webp', label: 'WebP' },
}
const EXT_OF_TYPE = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const PREVIEW_PAGES = 6

/** Draws a page of an open pdf.js document into a new canvas, `scale` pixels per point. */
async function drawPage(doc, pageNum, scale) {
  const page = await doc.getPage(pageNum)
  try {
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    return canvas
  } finally {
    page.cleanup()
  }
}

const releaseCanvas = (canvas) => {
  canvas.width = 0
  canvas.height = 0
}

class PageTooLargeError extends Error {
  constructor(pageNum) {
    super(`Page ${pageNum} is too large to save at this quality scale in this browser. Choose a lower scale and try again.`)
    this.name = 'PageTooLargeError'
  }
}

const exportProblem = error => (error instanceof PageTooLargeError ? error.message : 'The pages could not be saved. The PDF may be damaged, or too large for this browser at this scale.')

const stemOf = name => String(name || '').replace(/\.pdf$/i, '').trim() || 'pages'

export default function PdfToImageTool({ format, quality = 0.92 } = {}) {
  const preset = format ? FORMATS[format] || FORMATS.png : null
  const pdf = usePdfDocument()
  const { file, doc, open, close } = pdf
  const pageCount = doc ? doc.numPages : 0
  const [scale, setScale] = useState(2)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [progressLabel, setProgressLabel] = useState('Exporting...')
  const [previews, setPreviews] = useState([])
  const [fallbackNote, setFallbackNote] = useState('')
  const [error, setError] = useState('')

  // Small pictures of the first pages, once the document is open.
  useEffect(() => {
    setPreviews([])
    if (!doc) return undefined
    let cancelled = false
    ;(async () => {
      const urls = []
      try {
        for (let i = 1; i <= Math.min(doc.numPages, PREVIEW_PAGES); i++) {
          const canvas = await drawPage(doc, i, 1)
          if (cancelled) return
          urls.push(canvas.toDataURL())
          releaseCanvas(canvas)
        }
      } catch {
        // A page that cannot be drawn ends the previews; saving it reports the problem.
      }
      if (!cancelled) setPreviews(urls)
    })()
    return () => { cancelled = true }
  }, [doc])

  // Some browsers cannot write WebP and quietly return PNG; name the file after what was made.
  const encodeCanvas = useCallback(async (canvas, pageNum) => {
    const type = preset ? preset.type : 'image/png'
    const blob = await new Promise(resolve => canvas.toBlob(resolve, type, preset && preset.type !== 'image/png' ? quality : undefined))
    if (!blob) throw new PageTooLargeError(pageNum)
    if (!preset) return { blob, name: `page_${pageNum}.png` }
    const ext = EXT_OF_TYPE[blob.type] || preset.ext
    if (blob.type && blob.type !== preset.type) setFallbackNote(`This browser cannot save ${preset.label} images, so the pages were saved as ${ext.toUpperCase()}.`)
    return { blob, name: `page_${pageNum}.${ext}` }
  }, [preset, quality])

  const pageImage = useCallback(async (pageNum) => {
    const canvas = await drawPage(doc, pageNum, scale)
    try {
      return await encodeCanvas(canvas, pageNum)
    } finally {
      releaseCanvas(canvas)
    }
  }, [doc, scale, encodeCanvas])

  const handleFile = useCallback((files) => {
    const f = files[0]
    if (!f) return
    setPreviews([])
    setFallbackNote('')
    setError('')
    // Opening errors (no PDF, a password) are shown from the hook's state.
    open(f).catch(() => {})
  }, [open])

  const reset = useCallback(() => {
    close()
    setPreviews([])
    setFallbackNote('')
    setError('')
  }, [close])

  const exportAll = useCallback(async () => {
    if (!doc || processing) return
    setProcessing(true)
    setProgress(0)
    setProgressLabel('Exporting...')
    setError('')
    try {
      for (let i = 1; i <= pageCount; i++) {
        const { blob, name } = await pageImage(i)
        downloadBlob(blob, name)
        setProgress(Math.round((i / pageCount) * 100))
      }
    } catch (e) {
      setError(exportProblem(e))
    } finally {
      setProcessing(false)
    }
  }, [doc, processing, pageCount, pageImage])

  // Every page in one ZIP, named as the single downloads are.
  const exportZip = useCallback(async () => {
    if (!doc || processing) return
    setProcessing(true)
    setProgress(0)
    setProgressLabel('Making the ZIP...')
    setError('')
    try {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      for (let i = 1; i <= pageCount; i++) {
        const { blob, name } = await pageImage(i)
        zip.file(name, blob)
        setProgress(Math.round((i / pageCount) * 90))
      }
      const data = await zip.generateAsync({ type: 'blob' }, meta => setProgress(90 + Math.round(meta.percent / 10)))
      downloadData(data, `${stemOf(file?.name)}-pages.zip`, 'application/zip')
    } catch (e) {
      setError(exportProblem(e))
    } finally {
      setProcessing(false)
    }
  }, [doc, processing, pageCount, pageImage, file])

  const exportSingle = useCallback(async (pageNum) => {
    if (!doc) return
    setError('')
    try {
      const { blob, name } = await pageImage(pageNum)
      downloadBlob(blob, name)
    } catch (e) {
      setError(exportProblem(e))
    }
  }, [doc, pageImage])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label={preset ? `Drop a PDF to convert to ${preset.label} images` : 'Drop a PDF to convert to images'} />
  }

  if (pdf.needsPassword) {
    return (
      <Box className="max-w-4xl mx-auto animate-fade-in">
        <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <PasswordPrompt fileName={file.name} error={pdf.error} busy={pdf.loading} onUnlock={pdf.unlock} onCancel={reset} />
          <Typography variant="caption" color="text.secondary">
            To keep a copy without the password, use the Unlock PDF tool.
          </Typography>
        </Paper>
      </Box>
    )
  }

  if (pdf.error && !doc) {
    return (
      <Box className="max-w-4xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Alert severity="error" variant="outlined">{pdf.error}</Alert>
        <Box>
          <Button variant="text" color="inherit" size="small" onClick={reset}>Choose another file</Button>
        </Box>
      </Box>
    )
  }

  return (
    <Box className="max-w-4xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-end' }}>
        <Box>
          <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
          <Typography variant="caption" color="text.secondary">{doc ? `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : 'Reading the PDF…'}</Typography>
        </Box>
        <Box sx={{ width: 192 }}>
          <Slider label="Quality Scale" value={scale} onChange={setScale} min={1} max={4} suffix="x" />
        </Box>
        <Box sx={{ flex: 1 }} />
        {processing && <Box sx={{ width: 192 }}><ProgressBar progress={progress} label={progressLabel} /></Box>}
        <DownloadButton onClick={exportAll} label={preset ? `Export All Pages as ${preset.label}` : 'Export All Pages'} disabled={processing || !doc} />
        {pageCount > 1 && (
          <Button
            variant="outlined"
            color="inherit"
            onClick={exportZip}
            disabled={processing}
            startIcon={<FolderZipIcon />}
            sx={{ textTransform: 'none', fontWeight: 600, borderRadius: 2, whiteSpace: 'nowrap' }}
          >
            Download all (ZIP)
          </Button>
        )}
        <Button variant="text" color="inherit" size="small" onClick={reset} disabled={processing}>Change</Button>
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {fallbackNote && <Alert severity="info" variant="outlined">{fallbackNote}</Alert>}

      {previews.length > 0 && (
        <Box className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {previews.map((url, i) => (
            <Paper key={i} variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
              <img src={url} alt={`Page ${i + 1}`} className="w-full" />
              <Box sx={{ p: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary" fontWeight={500}>Page {i + 1}</Typography>
                <Button size="small" variant="text" onClick={() => exportSingle(i + 1)}>Save</Button>
              </Box>
            </Paper>
          ))}
          {pageCount > PREVIEW_PAGES && (
            <Paper variant="outlined" sx={{ borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 4 }}>
              <Typography variant="body2" color="text.secondary" textAlign="center">
                + {pageCount - PREVIEW_PAGES} more {pageCount - PREVIEW_PAGES === 1 ? 'page' : 'pages'}<br />
                <Typography variant="caption" component="span">Use "Export All" or the ZIP to download</Typography>
              </Typography>
            </Paper>
          )}
        </Box>
      )}
    </Box>
  )
}
