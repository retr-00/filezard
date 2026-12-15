// PDF Presentation Mode: shows a PDF one page at a time, filling the screen, like slides.
// Keys: → ↓ Space PageDown Enter = next · ← ↑ PageUp Backspace = back · Home/End · B = black
// screen · W = white screen · a number then Enter = that page · F = full screen · Esc = leave.
// The next page is drawn ahead of time so it appears at once. Nothing is uploaded.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, Alert, TextField, FormControlLabel, Switch, CircularProgress, IconButton, Tooltip } from '@mui/material'
import SlideshowIcon from '@mui/icons-material/Slideshow'
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore'
import NavigateNextIcon from '@mui/icons-material/NavigateNext'
import CloseIcon from '@mui/icons-material/Close'
import FullscreenIcon from '@mui/icons-material/Fullscreen'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { usePdfDocument, PasswordPrompt } from './usePdfDocument.jsx'
import { safeScale, isCancelled } from './pdfCanvas.js'

const formatTime = seconds => {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

function Stage({ doc, startPage, autoSeconds, showCounter, showTimer, onExit }) {
  const numPages = doc.numPages
  const root = useRef(null)
  const canvasRef = useRef(null)
  const cache = useRef(new Map()) // `${page}@${w}x${h}` → canvas
  const [page, setPage] = useState(Math.min(numPages, Math.max(1, startPage)))
  const [blank, setBlank] = useState(null) // 'black' | 'white'
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [fullscreen, setFullscreen] = useState(false)
  const [controls, setControls] = useState(true)
  const [elapsed, setElapsed] = useState(0)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const started = useRef(Date.now())

  const go = useCallback(n => { setBlank(null); setPage(p => Math.min(numPages, Math.max(1, typeof n === 'function' ? n(p) : n))) }, [numPages])

  // Size of the stage.
  useEffect(() => {
    const el = root.current
    if (!el) return undefined
    const measure = () => setArea({ width: el.clientWidth, height: el.clientHeight })
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', onChange)
    root.current?.requestFullscreen?.().catch(() => {})
    root.current?.focus()
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
      for (const c of cache.current.values()) { c.width = 0; c.height = 0 }
      cache.current.clear()
    }
  }, [])

  // Draws a page to fit the stage (cached), so the next one can be prepared ahead.
  const drawPage = useCallback(async (n, width, height, key) => {
    const pdfPage = await doc.getPage(n)
    const one = pdfPage.getViewport({ scale: 1 })
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const fit = Math.min(width / one.width, height / one.height)
    const viewport = pdfPage.getViewport({ scale: safeScale(one.width, one.height, fit * ratio) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    await pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    canvas.dataset.cssWidth = String(Math.floor(one.width * fit))
    canvas.dataset.cssHeight = String(Math.floor(one.height * fit))
    cache.current.set(key, canvas)
    // Keep the last few pages drawn (each can take tens of megabytes on large screens).
    if (cache.current.size > 3) {
      const first = cache.current.keys().next().value
      const old = cache.current.get(first)
      old.width = 0
      cache.current.delete(first)
    }
    return canvas
  }, [doc])

  // A page already being drawn ahead is waited for, not drawn a second time.
  const pending = useRef(new Map())
  const draw = useCallback((n, width, height) => {
    const key = `${n}@${width}x${height}`
    if (cache.current.has(key)) return Promise.resolve(cache.current.get(key))
    if (!pending.current.has(key)) {
      const job = drawPage(n, width, height, key)
      pending.current.set(key, job)
      job.then(() => pending.current.delete(key), () => pending.current.delete(key))
    }
    return pending.current.get(key)
  }, [drawPage])

  useEffect(() => {
    if (area.width < 10 || area.height < 10) return undefined
    let cancelled = false
    ;(async () => {
      try {
        const canvas = await draw(page, area.width, area.height)
        if (cancelled || !canvasRef.current) return
        const target = canvasRef.current
        target.width = canvas.width
        target.height = canvas.height
        target.style.width = `${canvas.dataset.cssWidth}px`
        target.style.height = `${canvas.dataset.cssHeight}px`
        target.getContext('2d').drawImage(canvas, 0, 0)
        setError('')
        if (page < numPages) draw(page + 1, area.width, area.height).catch(() => {})
      } catch (e) {
        if (!cancelled && !isCancelled(e)) setError(`Page ${page} could not be drawn.`)
      }
    })()
    return () => { cancelled = true }
  }, [page, area, draw, numPages])

  // Timer, and automatic advance.
  useEffect(() => {
    const t = setInterval(() => setElapsed((Date.now() - started.current) / 1000), 1000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (!autoSeconds || blank) return undefined
    const t = setTimeout(() => go(p => (p >= numPages ? 1 : p + 1)), autoSeconds * 1000)
    return () => clearTimeout(t)
  }, [autoSeconds, page, blank, go, numPages])

  // Controls fade out after a few seconds without the mouse moving.
  useEffect(() => {
    if (!controls) return undefined
    const t = setTimeout(() => setControls(false), 2500)
    return () => clearTimeout(t)
  }, [controls, page])

  const onKeyDown = e => {
    const k = e.key
    if (/^\d$/.test(k)) { setTyped(t => (t + k).slice(-5)); return }
    if (k === 'Enter' && typed) { go(Number(typed)); setTyped(''); e.preventDefault(); return }
    if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter', 'n', 'N'].includes(k)) { e.preventDefault(); go(p => p + 1) }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) { e.preventDefault(); go(p => p - 1) }
    else if (k === 'Home') { e.preventDefault(); go(1) }
    else if (k === 'End') { e.preventDefault(); go(numPages) }
    else if (k === 'b' || k === 'B' || k === '.') setBlank(b => (b === 'black' ? null : 'black'))
    else if (k === 'w' || k === 'W' || k === ',') setBlank(b => (b === 'white' ? null : 'white'))
    else if (k === 'f' || k === 'F') { if (document.fullscreenElement) document.exitFullscreen?.(); else root.current?.requestFullscreen?.().catch(() => {}) }
    else if (k === 'Escape' && !document.fullscreenElement) onExit()
    setTyped('')
  }

  // Tap or click: right two thirds forward, left third back. Swipes work too.
  const touch = useRef(null)
  const onPointerUp = e => {
    if (e.target.closest('button')) return
    const rect = root.current.getBoundingClientRect()
    if (touch.current && Math.abs(e.clientX - touch.current.x) > 40) go(p => p + (e.clientX < touch.current.x ? 1 : -1))
    else go(p => p + (e.clientX - rect.left < rect.width / 3 ? -1 : 1))
    touch.current = null
  }

  return (
    <Box
      ref={root}
      tabIndex={0}
      role="region"
      aria-label={`Presentation, page ${page} of ${numPages}`}
      onKeyDown={onKeyDown}
      onPointerDown={e => { touch.current = { x: e.clientX } }}
      onPointerUp={onPointerUp}
      onMouseMove={() => setControls(true)}
      sx={{
        position: 'relative', bgcolor: blank === 'white' ? '#fff' : '#000', outline: 'none', userSelect: 'none', touchAction: 'pan-y',
        height: fullscreen ? '100vh' : { xs: '60vh', md: '75vh' }, borderRadius: fullscreen ? 0 : 2, overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: controls ? 'default' : 'none',
      }}
    >
      <canvas ref={canvasRef} role="img" aria-label={`Page ${page}`} style={{ display: blank ? 'none' : 'block', background: '#fff' }} />
      {error && <Typography color="#fff" sx={{ position: 'absolute' }}>{error}</Typography>}
      {(showCounter || showTimer || typed) && !blank && (
        <Box sx={{ position: 'absolute', right: 12, bottom: 10, px: 1, py: 0.25, borderRadius: 1, bgcolor: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 13, fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}>
          {typed ? `Go to page ${typed}…` : [showCounter && `${page} / ${numPages}`, showTimer && formatTime(elapsed)].filter(Boolean).join('  ·  ')}
        </Box>
      )}
      <Box sx={{ position: 'absolute', left: 8, top: 8, display: 'flex', gap: 0.5, opacity: controls ? 1 : 0, transition: 'opacity .3s', bgcolor: 'rgba(0,0,0,.55)', borderRadius: 1 }}>
        <Tooltip title="Previous page"><IconButton size="small" sx={{ color: '#fff' }} aria-label="Previous page" onClick={() => go(p => p - 1)}><NavigateBeforeIcon /></IconButton></Tooltip>
        <Tooltip title="Next page"><IconButton size="small" sx={{ color: '#fff' }} aria-label="Next page" onClick={() => go(p => p + 1)}><NavigateNextIcon /></IconButton></Tooltip>
        {!fullscreen && <Tooltip title="Full screen"><IconButton size="small" sx={{ color: '#fff' }} aria-label="Full screen" onClick={() => root.current?.requestFullscreen?.().catch(() => {})}><FullscreenIcon /></IconButton></Tooltip>}
        <Tooltip title="End the presentation"><IconButton size="small" sx={{ color: '#fff' }} aria-label="End the presentation" onClick={onExit}><CloseIcon /></IconButton></Tooltip>
      </Box>
    </Box>
  )
}

export default function PdfPresentTool() {
  const pdf = usePdfDocument()
  const [startPage, setStartPage] = useState(1)
  const [auto, setAuto] = useState(0)
  const [showCounter, setShowCounter] = useState(true)
  const [showTimer, setShowTimer] = useState(false)
  const [presenting, setPresenting] = useState(false)

  if (!pdf.file) {
    return <UploadZone accept=".pdf,application/pdf" onFiles={files => { setPresenting(false); pdf.open(files[0]) }} label="Drop a PDF to present" />
  }
  if (pdf.needsPassword) {
    return <PasswordPrompt fileName={pdf.file.name} error={pdf.error} busy={pdf.loading} onUnlock={pdf.unlock} onCancel={pdf.close} />
  }
  if (pdf.error) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Alert severity="error" variant="outlined">{pdf.error}</Alert>
        <Button variant="outlined" onClick={pdf.close} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>Choose another file</Button>
      </Box>
    )
  }
  if (!pdf.doc) {
    return <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 6, justifyContent: 'center', color: 'text.secondary' }}><CircularProgress size={20} /><Typography variant="body2">Opening…</Typography></Box>
  }
  if (presenting) {
    return (
      <Stage
        doc={pdf.doc} startPage={startPage} autoSeconds={auto} showCounter={showCounter} showTimer={showTimer}
        onExit={() => setPresenting(false)}
      />
    )
  }
  const pages = pdf.doc.numPages
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <FilePreview file={pdf.file} onRemove={pdf.close} />
      <Typography variant="body2" color="text.secondary">{pages} {pages === 1 ? 'page' : 'pages'}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
        <TextField size="small" type="number" label="Start at page" value={startPage} onChange={e => setStartPage(Math.min(pages, Math.max(1, Number(e.target.value) || 1)))} slotProps={{ htmlInput: { min: 1, max: pages } }} />
        <TextField size="small" type="number" label="Next page every (seconds)" helperText="0 = only when you move on" value={auto} onChange={e => setAuto(Math.min(3600, Math.max(0, Number(e.target.value) || 0)))} slotProps={{ htmlInput: { min: 0, max: 3600 } }} />
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
        <FormControlLabel control={<Switch checked={showCounter} onChange={e => setShowCounter(e.target.checked)} />} label={<Typography variant="body2">Show the page number</Typography>} />
        <FormControlLabel control={<Switch checked={showTimer} onChange={e => setShowTimer(e.target.checked)} />} label={<Typography variant="body2">Show a timer</Typography>} />
      </Box>
      <Button variant="contained" size="large" disableElevation startIcon={<SlideshowIcon />} onClick={() => setPresenting(true)} sx={{ textTransform: 'none', fontWeight: 600, bgcolor: '#e5322d', '&:hover': { bgcolor: '#c0281f' } }}>
        Start presentation
      </Button>
      <Typography variant="caption" color="text.secondary">
        Keys: → or Space for the next page, ← to go back, B for a black screen, W for a white one, a page number then Enter to jump, Esc to leave. Click or tap the right of the screen to go on, the left to go back. Nothing is uploaded.
      </Typography>
    </Paper>
  )
}
