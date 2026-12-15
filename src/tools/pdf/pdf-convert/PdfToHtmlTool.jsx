// PDF to HTML. The text is read with pdf.js and written as HTML by
// src/specs/pdf/pdf-convert-html.js; the preview goes through SafeHtmlFrame.
import React, { useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, Typography, LinearProgress } from '@mui/material'
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined'
import UploadZone, { FilePreview, DownloadButton } from '../../../components/UploadZone'
import { OptionsForm, defaultsFor, effectiveValues, downloadData, CopyButton, StatGrid, panelSx, nextPaint } from '../../shells/common'
import SafeHtmlFrame, { safeFrameHtml } from '../../shells/SafeHtmlFrame'
import { cssFontStack } from '../../../utils/pdfFonts'
import { readPdfLayout, buildHtml } from '../../../specs/pdf/pdf-convert-html.js'
import { parsePageRange } from '../../../specs/pdf/pdf-convert-text.js'
import { openWithPdfjs, PdfReadError, plainMessage } from '../../../specs/pdf/pdf-convert-engines.js'
import { renderPage, safeScale, canvasToBlob } from './pdfCanvas.js'

const OPTIONS = [
  {
    key: 'mode', label: 'Style', type: 'select', default: 'flow', choices: [
      { value: 'flow', label: 'Readable text (headings, paragraphs, lists)' },
      { value: 'layout', label: 'Same layout as the PDF' },
    ],
    help: 'Readable text fits any screen. Same layout keeps every line where it was on the page.',
  },
  { key: 'pictures', label: 'Include a picture of each page behind the text', type: 'toggle', default: true, show: v => v.mode === 'layout', help: 'Keeps images, drawings and colours. The text stays selectable on top. Makes the file much larger.' },
  { key: 'quality', label: 'Picture quality', type: 'select', default: 1.5, show: v => v.mode === 'layout' && v.pictures, choices: [{ value: 1, label: 'Small file (72 dpi)' }, { value: 1.5, label: 'Standard (108 dpi)' }, { value: 2.5, label: 'Sharp (180 dpi)' }] },
  { key: 'pages', label: 'Pages', type: 'text', default: '', placeholder: 'All pages, or e.g. 1-3, 5', wide: true },
]

const blobToDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

const baseName = name => String(name || 'document').replace(/\.pdf$/i, '') || 'document'

// The preview frame shows the first pages only: cleaning and drawing the HTML of a long PDF
// (with page pictures, tens of megabytes) would hold up the page. Download and copy have all.
const PREVIEW_PAGES = 15

export default function PdfToHtmlTool() {
  const [file, setFile] = useState(null)
  const [options, setOptions] = useState(() => defaultsFor(OPTIONS))
  const values = useMemo(() => effectiveValues(OPTIONS, options), [options])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const controller = useRef(null)

  const measure = useMemo(() => {
    if (typeof document === 'undefined') return undefined
    const ctx = document.createElement('canvas').getContext('2d')
    return (text, font, size) => {
      ctx.font = `${font.italic ? 'italic ' : ''}${font.bold ? 'bold ' : ''}100px ${cssFontStack(font.generic)}`
      return (ctx.measureText(text).width / 100) * size
    }
  }, [])

  const reset = () => {
    controller.current?.abort()
    setFile(null)
    setResult(null)
    setError('')
    setBusy(false)
    setProgress(null)
  }

  const convert = async () => {
    if (!file || busy) return
    controller.current?.abort()
    const ac = new AbortController()
    controller.current = ac
    setBusy(true)
    setError('')
    setResult(null)
    setProgress(null)
    await nextPaint()
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let pages
      if (values.pages.trim()) {
        const doc = await openWithPdfjs(bytes)
        const range = parsePageRange(values.pages, doc.numPages)
        await doc.destroy()
        if (range.error) throw new PdfReadError(range.error)
        pages = range.pages
      }
      const wantPictures = values.mode === 'layout' && values.pictures
      const render = wantPictures
        ? async (page, viewport) => {
          const scale = safeScale(viewport.width, viewport.height, Number(values.quality) || 1.5)
          const { canvas, done } = renderPage(page, { scale })
          await done
          const data = await blobToDataUrl(await canvasToBlob(canvas, 'image/jpeg', 0.8))
          canvas.width = 0
          canvas.height = 0
          return data
        }
        : undefined
      const layout = await readPdfLayout(bytes, {
        pages, render, signal: ac.signal,
        progress: (fraction, label) => { if (!ac.signal.aborted) setProgress({ fraction, label }) },
      })
      if (ac.signal.aborted) return
      const built = buildHtml(layout.pages, { mode: values.mode, images: wantPictures, title: baseName(file.name), measure, previewPages: PREVIEW_PAGES })
      const runs = layout.pages.reduce((n, p) => n + p.runs.filter(r => r.text.trim()).length, 0)
      setResult({ ...built, pages: layout.pages.length, total: layout.total, runs, size: new Blob([built.html]).size })
    } catch (e) {
      if (!ac.signal.aborted && e?.name !== 'AbortError') setError(plainMessage(e, 'This PDF could not be converted. It may be damaged.'))
    } finally {
      if (controller.current === ac) { setBusy(false); setProgress(null) }
    }
  }

  const stop = () => {
    controller.current?.abort()
    setBusy(false)
    setProgress(null)
  }

  const preview = useMemo(() => (result ? safeFrameHtml(result.preview).html : ''), [result])

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept=".pdf,application/pdf" onFiles={files => { if (files[0]) { setFile(files[0]); setResult(null); setError('') } }} label="Drop a PDF to turn into HTML" />
        <Typography variant="caption" color="text.secondary">Text is read from the PDF; scanned pages have no text to convert. Nothing is uploaded.</Typography>
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <FilePreview file={file} onRemove={reset} />
        <OptionsForm options={OPTIONS} values={options} onChange={v => { setOptions(v); setResult(null) }} />
        <Typography variant="caption" color="text.secondary">
          The HTML uses your browser’s fonts, so letter shapes can differ from the PDF. Scanned pages have no text to convert. Nothing is uploaded.
        </Typography>
        {busy && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="caption" color="text.secondary">{progress?.label || 'Working…'}</Typography>
              <LinearProgress variant={progress ? 'determinate' : 'indeterminate'} value={progress ? Math.round(progress.fraction * 100) : undefined} sx={{ height: 6, borderRadius: 3 }} />
            </Box>
            <Button size="small" variant="outlined" color="inherit" startIcon={<StopCircleOutlinedIcon />} onClick={stop} sx={{ textTransform: 'none', flexShrink: 0 }}>Stop</Button>
          </Box>
        )}
        <DownloadButton onClick={convert} disabled={busy} label={busy ? 'Working…' : 'Convert to HTML'} />
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {result && result.runs === 0 && (
        <Alert severity="info" variant="outlined">No text was found on these pages. They are probably scanned pictures of text{values.mode === 'layout' && values.pictures ? ', so the HTML holds only the page pictures' : ''}.</Alert>
      )}
      {result && (
        <Paper variant="outlined" sx={panelSx}>
          <StatGrid stats={[
            { label: 'Pages', value: `${result.pages} of ${result.total}` },
            { label: 'Text pieces', value: result.runs.toLocaleString('en-US') },
            { label: 'HTML size', value: result.size < 1024 * 1024 ? `${(result.size / 1024).toFixed(1)} KB` : `${(result.size / 1024 / 1024).toFixed(2)} MB` },
          ]} />
          <SafeHtmlFrame html={preview} css={result.css} height={560} title="Preview of the HTML" />
          {result.pages > PREVIEW_PAGES && (
            <Typography variant="caption" color="text.secondary">
              The preview shows the first {PREVIEW_PAGES} pages. The download and the copied HTML have all {result.pages}.
            </Typography>
          )}
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="contained" disableElevation onClick={() => downloadData(result.html, `${baseName(file.name)}.html`, 'text/html;charset=utf-8')} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c0281f' } }}>
              Download HTML
            </Button>
            <CopyButton text={result.html} label="Copy HTML" />
          </Box>
        </Paper>
      )}
    </Box>
  )
}
