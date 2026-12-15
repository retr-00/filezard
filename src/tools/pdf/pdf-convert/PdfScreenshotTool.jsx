// PDF Screenshot: save a page, or a part of it you select, as a PNG, JPG or WebP picture at the
// resolution you choose, or copy it to the clipboard. Nothing is uploaded.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, IconButton, TextField, Typography, Alert, MenuItem, CircularProgress, ToggleButtonGroup, ToggleButton } from '@mui/material'
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore'
import NavigateNextIcon from '@mui/icons-material/NavigateNext'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DownloadIcon from '@mui/icons-material/Download'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { downloadData } from '../../shells/common'
import { usePdfDocument, PasswordPrompt } from './usePdfDocument.jsx'
import { renderPage, canvasToBlob, EXTENSION_OF, isCancelled, safeScale } from './pdfCanvas.js'
import { dragRect, isTiny, outputSize } from '../../../specs/pdf/pdf-convert-region.js'
import { plainMessage } from '../../../specs/pdf/pdf-convert-engines.js'

const FORMATS = { png: { type: 'image/png', label: 'PNG' }, jpeg: { type: 'image/jpeg', label: 'JPG' }, webp: { type: 'image/webp', label: 'WebP' } }
const DPIS = [72, 150, 300, 600]
const baseName = name => String(name || 'document').replace(/\.pdf$/i, '') || 'document'

function Snapshot({ doc, file, onClose }) {
  const numPages = doc.numPages
  const holder = useRef(null)
  const canvasRef = useRef(null)
  const overlay = useRef(null)
  const drag = useRef(null)
  const [width, setWidth] = useState(0)
  const [pageNum, setPageNum] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [size, setSize] = useState(null) // the page in points (as shown)
  const [selecting, setSelecting] = useState(false)
  const [selection, setSelection] = useState(null)
  const [format, setFormat] = useState('png')
  const [dpi, setDpi] = useState(150)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null) // { severity, text }

  useEffect(() => {
    const el = holder.current
    if (!el) return undefined
    const measure = () => setWidth(el.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const display = size && width ? Math.min(width, 900) / size.width : 1

  // Draw the page preview.
  useEffect(() => {
    if (!width) return undefined
    let cancelled = false
    let task = null
    ;(async () => {
      const page = await doc.getPage(pageNum)
      if (cancelled) return
      const one = page.getViewport({ scale: 1 })
      setSize({ width: one.width, height: one.height })
      const cssScale = Math.min(width, 900) / one.width
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const drawn = renderPage(page, { scale: safeScale(one.width, one.height, cssScale * ratio), canvas: canvasRef.current })
      task = drawn.task
      await drawn.done
      if (cancelled || !canvasRef.current) return
      canvasRef.current.style.width = `${Math.round(one.width * cssScale)}px`
      canvasRef.current.style.height = `${Math.round(one.height * cssScale)}px`
    })().catch(error => { if (!cancelled && !isCancelled(error)) setMessage({ severity: 'error', text: `Page ${pageNum} could not be drawn.` }) })
    return () => { cancelled = true; task?.cancel() }
  }, [doc, pageNum, width])

  const goTo = n => {
    const page = Math.min(numPages, Math.max(1, Math.round(n) || 1))
    setPageNum(page)
    setPageInput(String(page))
    setSelection(null)
    setMessage(null)
  }

  const pointAt = e => {
    const r = overlay.current.getBoundingClientRect()
    return { x: (e.clientX - r.left) / display, y: (e.clientY - r.top) / display }
  }
  const onPointerDown = e => {
    if (!selecting || !size) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const start = pointAt(e)
    drag.current = start
    setSelection(dragRect(start, start, size))
  }
  const onPointerMove = e => {
    if (!drag.current || !size) return
    setSelection(dragRect(drag.current, pointAt(e), size))
  }
  const onPointerUp = () => {
    if (!drag.current) return
    drag.current = null
    setSelection(sel => (isTiny(sel) ? null : sel))
  }

  const region = selection || (size ? { x: 0, y: 0, width: size.width, height: size.height } : null)
  const out = useMemo(() => (region ? outputSize(region, dpi) : null), [region, dpi])

  const makeCanvas = async () => {
    const page = await doc.getPage(pageNum)
    const { canvas, done } = renderPage(page, { scale: out.scale, region })
    await done
    return canvas
  }

  const save = async () => {
    if (!region || busy) return
    setBusy(true)
    setMessage(null)
    try {
      const canvas = await makeCanvas()
      const wanted = FORMATS[format]
      const blob = await canvasToBlob(canvas, wanted.type, wanted.type === 'image/png' ? undefined : 0.92)
      canvas.width = 0
      const ext = EXTENSION_OF[blob.type] || 'png'
      downloadData(blob, `${baseName(file.name)}-page-${pageNum}${selection ? '-part' : ''}.${ext}`, blob.type)
      if (blob.type !== wanted.type) setMessage({ severity: 'info', text: `This browser cannot save ${wanted.label} pictures, so it was saved as ${ext.toUpperCase()}.` })
    } catch (e) {
      setMessage({ severity: 'error', text: plainMessage(e, 'The picture could not be made. The page may be too large for this browser.') })
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!region || busy) return
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      setMessage({ severity: 'warning', text: 'This browser cannot copy pictures. Download the picture instead.' })
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      // The clipboard item is made right away, inside the click, with the picture still to come:
      // Safari refuses a write that starts after the page has been drawn (the click is "used up").
      const picture = makeCanvas().then(async canvas => {
        const blob = await canvasToBlob(canvas, 'image/png')
        canvas.width = 0
        return blob
      })
      picture.catch(() => {}) // reported through the write below
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })])
      } catch {
        // Browsers that want the picture itself rather than a promise of it.
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': await picture })])
      }
      setMessage({ severity: 'success', text: 'Copied. Paste it into a document, chat or image editor.' })
    } catch {
      setMessage({ severity: 'error', text: 'The picture could not be copied. Your browser may not allow it here; download it instead.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <FilePreview file={file} onRemove={onClose} />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
          <IconButton size="small" aria-label="Previous page" disabled={pageNum <= 1} onClick={() => goTo(pageNum - 1)}><NavigateBeforeIcon /></IconButton>
          <TextField size="small" label="Page" value={pageInput} onChange={e => setPageInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') goTo(Number(pageInput)) }} onBlur={() => goTo(Number(pageInput))} slotProps={{ htmlInput: { inputMode: 'numeric', style: { width: 48 } } }} />
          <Typography variant="body2" color="text.secondary">of {numPages}</Typography>
          <IconButton size="small" aria-label="Next page" disabled={pageNum >= numPages} onClick={() => goTo(pageNum + 1)}><NavigateNextIcon /></IconButton>
          <ToggleButtonGroup size="small" exclusive value={selecting ? 'part' : 'page'} onChange={(_, v) => { if (v) { setSelecting(v === 'part'); if (v === 'page') setSelection(null) } }} aria-label="What to capture">
            <ToggleButton value="page" sx={{ textTransform: 'none' }}>Whole page</ToggleButton>
            <ToggleButton value="part" sx={{ textTransform: 'none' }}>Select an area</ToggleButton>
          </ToggleButtonGroup>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: '180px 180px' }, gap: 1.5 }}>
          <TextField select size="small" label="Format" value={format} onChange={e => setFormat(e.target.value)}>
            {Object.entries(FORMATS).map(([value, f]) => <MenuItem key={value} value={value}>{f.label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Resolution" value={dpi} onChange={e => setDpi(Number(e.target.value))}>
            {DPIS.map(d => <MenuItem key={d} value={d}>{d} dpi{d === 72 ? ' (screen)' : d === 300 ? ' (print)' : ''}</MenuItem>)}
          </TextField>
        </Box>
        {out && (
          <Typography variant="caption" color="text.secondary">
            {selection ? 'Selected area' : `Page ${pageNum}`}: {out.width.toLocaleString('en-US')} × {out.height.toLocaleString('en-US')} pixels{out.capped ? ' (made smaller: browsers cannot draw larger pictures)' : ''}.
            {selecting && !selection ? ' Drag on the page to select an area.' : ''}
          </Typography>
        )}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" disableElevation startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon />} disabled={busy || !region} onClick={save} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c0281f' } }}>
            Download {FORMATS[format].label}
          </Button>
          <Button variant="outlined" startIcon={<ContentCopyIcon />} disabled={busy || !region} onClick={copy} sx={{ textTransform: 'none' }}>
            Copy picture
          </Button>
        </Box>
        {message && <Alert severity={message.severity} variant="outlined">{message.text}</Alert>}
      </Paper>

      <Box ref={holder} sx={{ bgcolor: '#e9ecf1', borderRadius: 2, p: { xs: 1, sm: 2 }, display: 'flex', justifyContent: 'center', overflow: 'auto' }}>
        <Box sx={{ position: 'relative', lineHeight: 0, boxShadow: '0 1px 4px rgba(15,23,42,.25)' }}>
          <canvas ref={canvasRef} role="img" aria-label={`Page ${pageNum}`} style={{ display: 'block', background: '#fff' }} />
          <Box
            ref={overlay}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            sx={{ position: 'absolute', inset: 0, cursor: selecting ? 'crosshair' : 'default', touchAction: selecting ? 'none' : 'auto' }}
          >
            {selection && (
              <Box sx={{
                position: 'absolute', left: selection.x * display, top: selection.y * display, width: selection.width * display, height: selection.height * display,
                border: '2px dashed #e5322d', bgcolor: 'rgba(229,50,45,.08)', boxShadow: '0 0 0 9999px rgba(15,23,42,.35)', pointerEvents: 'none',
              }} />
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  )
}

export default function PdfScreenshotTool() {
  const pdf = usePdfDocument()
  if (!pdf.file) return <UploadZone accept=".pdf,application/pdf" onFiles={files => pdf.open(files[0])} label="Drop a PDF to take a screenshot of a page" />
  if (pdf.needsPassword) return <PasswordPrompt fileName={pdf.file.name} error={pdf.error} busy={pdf.loading} onUnlock={pdf.unlock} onCancel={pdf.close} />
  if (pdf.error) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Alert severity="error" variant="outlined">{pdf.error}</Alert>
        <Button variant="outlined" onClick={pdf.close} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>Choose another file</Button>
      </Box>
    )
  }
  if (!pdf.doc) return <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 6, justifyContent: 'center', color: 'text.secondary' }}><CircularProgress size={20} /><Typography variant="body2">Opening…</Typography></Box>
  return <Snapshot key={pdf.file.name + pdf.file.size} doc={pdf.doc} file={pdf.file} onClose={pdf.close} />
}
