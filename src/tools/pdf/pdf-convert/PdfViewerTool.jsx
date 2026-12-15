// PDF Viewer: pages drawn with pdf.js as you scroll, zoom, turn, jump to a page and search
// the text. Pages far from view are released to keep memory low. Nothing is uploaded.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, IconButton, TextField, Typography, Alert, Tooltip, MenuItem, CircularProgress, List, ListItemButton, ListItemText } from '@mui/material'
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore'
import NavigateNextIcon from '@mui/icons-material/NavigateNext'
import ZoomInIcon from '@mui/icons-material/ZoomIn'
import ZoomOutIcon from '@mui/icons-material/ZoomOut'
import RotateRightIcon from '@mui/icons-material/RotateRight'
import FullscreenIcon from '@mui/icons-material/Fullscreen'
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit'
import SearchIcon from '@mui/icons-material/Search'
import UploadZone from '../../../components/UploadZone'
import { usePdfDocument, PasswordPrompt } from './usePdfDocument.jsx'
import { safeScale, isCancelled } from './pdfCanvas.js'

const CSS_PER_PT = 96 / 72 // "100%" shows a page at its real size on a 96 dpi screen
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]
const KEEP_AROUND = 4 // pages kept drawn around the visible ones

function PageView({ doc, number, scale, rotation, fallback, active, register, onSize }) {
  const holder = useRef(null)
  const canvasRef = useRef(null)
  const [size, setSize] = useState(null) // { width, height, rotation: the view rotation it was measured at }
  const [failed, setFailed] = useState(false)
  // A page measured before the view was turned a quarter turn swaps its sides until it is drawn again.
  const box = size ? ((rotation - size.rotation) % 180 ? { width: size.height, height: size.width } : size) : fallback

  useEffect(() => { register(number, holder.current) }, [register, number])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!active) {
      if (canvas) { canvas.width = 0; canvas.height = 0 }
      return undefined
    }
    let cancelled = false
    let task = null
    ;(async () => {
      const page = await doc.getPage(number)
      if (cancelled) return
      const turn = (page.rotate + rotation) % 360
      const one = page.getViewport({ scale: 1, rotation: turn })
      setSize(prev => (prev && prev.width === one.width && prev.height === one.height && prev.rotation === rotation ? prev : { width: one.width, height: one.height, rotation }))
      onSize(number, one.width, one.height)
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const s = safeScale(one.width, one.height, scale * CSS_PER_PT * ratio)
      const viewport = page.getViewport({ scale: s, rotation: turn })
      // Draw off-screen, then copy in, so zooming never shows a blank page.
      const off = document.createElement('canvas')
      off.width = Math.floor(viewport.width)
      off.height = Math.floor(viewport.height)
      task = page.render({ canvasContext: off.getContext('2d'), viewport })
      await task.promise
      if (cancelled || !canvasRef.current) return
      const target = canvasRef.current
      target.width = off.width
      target.height = off.height
      target.getContext('2d').drawImage(off, 0, 0)
      off.width = 0
      setFailed(false)
    })().catch(error => { if (!cancelled && !isCancelled(error)) setFailed(true) })
    return () => { cancelled = true; task?.cancel() }
  }, [doc, number, scale, rotation, active, onSize])

  const width = box ? box.width * scale * CSS_PER_PT : 600
  const height = box ? box.height * scale * CSS_PER_PT : 800
  return (
    <Box ref={holder} data-page={number} sx={{ position: 'relative', width, height, mx: 'auto', mb: 2, bgcolor: '#fff', boxShadow: '0 1px 4px rgba(15,23,42,.25)', flexShrink: 0 }}>
      <canvas ref={canvasRef} role="img" aria-label={`Page ${number}`} style={{ width: '100%', height: '100%', display: 'block' }} />
      {failed && (
        <Typography variant="caption" color="error" sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, textAlign: 'center' }}>
          Page {number} could not be drawn.
        </Typography>
      )}
    </Box>
  )
}

function Viewer({ doc, file, onClose }) {
  const numPages = doc.numPages
  const root = useRef(null)
  const scroller = useRef(null)
  const pageEls = useRef(new Map())
  const [fallback, setFallback] = useState(null)
  const sizes = useRef(new Map())
  const [zoom, setZoom] = useState('width')
  const [rotation, setRotation] = useState(0)
  const [current, setCurrent] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [visible, setVisible] = useState(() => new Set([1, 2]))
  const [area, setArea] = useState({ width: 800, height: 600 })
  const [fullscreen, setFullscreen] = useState(false)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState(null) // { busy, results, query, done }
  const textCache = useRef(new Map())
  const searchId = useRef(0)

  useEffect(() => {
    let cancelled = false
    doc.getPage(1).then(page => {
      if (cancelled) return
      const v = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 })
      setFallback({ width: v.width, height: v.height })
    }).catch(() => {})
    return () => { cancelled = true }
  }, [doc, rotation])

  useEffect(() => {
    const el = scroller.current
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
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const scale = useMemo(() => {
    if (typeof zoom === 'number') return zoom
    if (!fallback) return 1
    const fitWidth = Math.max(0.1, (area.width - 40) / (fallback.width * CSS_PER_PT))
    if (zoom === 'width') return fitWidth
    return Math.min(fitWidth, Math.max(0.1, (area.height - 40) / (fallback.height * CSS_PER_PT)))
  }, [zoom, fallback, area])

  const register = useCallback((number, el) => {
    if (el) pageEls.current.set(number, el)
    else pageEls.current.delete(number)
  }, [])

  const onSize = useCallback((number, width, height) => { sizes.current.set(number, { width, height }) }, [])

  // Which pages are in view: the pages are stacked, so a binary search on their positions finds them.
  const updateVisible = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const top = el.scrollTop
    const bottom = top + el.clientHeight
    const tops = []
    for (let n = 1; n <= numPages; n++) {
      const page = pageEls.current.get(n)
      if (page) tops.push([n, page.offsetTop, page.offsetHeight])
    }
    let lo = 0
    let hi = tops.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (tops[mid][1] + tops[mid][2] < top) lo = mid + 1
      else hi = mid
    }
    const next = new Set()
    let best = null
    for (let i = lo; i < tops.length && tops[i][1] <= bottom; i++) {
      const [n, t, h] = tops[i]
      const seen = Math.min(bottom, t + h) - Math.max(top, t)
      if (!best || seen > best.seen) best = { n, seen }
      for (let k = Math.max(1, n - KEEP_AROUND); k <= Math.min(numPages, n + KEEP_AROUND); k++) next.add(k)
    }
    if (best) {
      setCurrent(best.n)
      setPageInput(String(best.n))
    }
    setVisible(prev => (prev.size === next.size && [...next].every(n => prev.has(n)) ? prev : next))
  }, [numPages])

  useEffect(() => {
    const el = scroller.current
    if (!el) return undefined
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; updateVisible() })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    updateVisible()
    return () => { el.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [updateVisible, scale, fallback])

  const goTo = useCallback((n) => {
    const page = Math.min(numPages, Math.max(1, Math.round(n) || 1))
    const el = pageEls.current.get(page)
    if (el && scroller.current) scroller.current.scrollTop = el.offsetTop - 8
    setCurrent(page)
    setPageInput(String(page))
  }, [numPages])

  // Keep the same page in view when zooming or turning. The page is taken when the change is
  // made, not when the frame comes: by then the scroll handler has already looked at the new
  // layout with the old scroll position and moved `current` to another page. A second change
  // before that frame keeps the page the first one took.
  const keep = useRef(current)
  keep.current = current
  const keeping = useRef(null)
  useEffect(() => {
    const page = keeping.current ?? keep.current
    keeping.current = page
    const frame = requestAnimationFrame(() => { keeping.current = null; goTo(page) })
    return () => cancelAnimationFrame(frame)
  }, [scale, rotation, goTo])

  const stepZoom = dir => {
    const now = scale
    const list = dir > 0 ? ZOOMS.filter(z => z > now + 0.01) : ZOOMS.filter(z => z < now - 0.01).reverse()
    if (list.length) setZoom(list[0])
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else root.current?.requestFullscreen?.().catch(() => {})
  }

  const runSearch = async () => {
    const q = query.trim().toLowerCase()
    if (!q) { setSearch(null); return }
    const id = ++searchId.current
    const results = []
    setSearch({ busy: true, results, query: q, done: 0 })
    for (let n = 1; n <= numPages && results.length < 300; n++) {
      let text = textCache.current.get(n)
      if (text === undefined) {
        try {
          const page = await doc.getPage(n)
          const content = await page.getTextContent()
          text = content.items.map(i => (i.str || '') + (i.hasEOL ? ' ' : '')).join('')
        } catch {
          text = ''
        }
        textCache.current.set(n, text)
      }
      if (id !== searchId.current) return
      const lower = text.toLowerCase()
      for (let at = lower.indexOf(q); at >= 0 && results.length < 300; at = lower.indexOf(q, at + q.length)) {
        results.push({ page: n, before: text.slice(Math.max(0, at - 40), at), match: text.slice(at, at + q.length), after: text.slice(at + q.length, at + q.length + 40) })
      }
      if (n % 10 === 0) setSearch({ busy: true, results: [...results], query: q, done: n })
    }
    if (id === searchId.current) setSearch({ busy: false, results, query: q, done: numPages })
  }

  const zoomLabel = typeof zoom === 'number' ? `${Math.round(zoom * 100)}%` : zoom
  return (
    <Box ref={root} sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, bgcolor: fullscreen ? '#e9ecf1' : 'transparent', height: fullscreen ? '100vh' : 'auto', p: fullscreen ? 1 : 0 }}>
      <Paper variant="outlined" sx={{ p: 1, borderRadius: 2, display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <Typography variant="body2" fontWeight={600} noWrap title={file.name} sx={{ maxWidth: { xs: '100%', sm: 220 }, mr: 'auto' }}>{file.name}</Typography>
        <Tooltip title="Previous page"><span><IconButton size="small" aria-label="Previous page" disabled={current <= 1} onClick={() => goTo(current - 1)}><NavigateBeforeIcon /></IconButton></span></Tooltip>
        <TextField
          size="small" value={pageInput} onChange={e => setPageInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') goTo(Number(pageInput)) }} onBlur={() => goTo(Number(pageInput))}
          slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Page number', style: { width: 44, textAlign: 'center', padding: '6px 4px' } } }}
        />
        <Typography variant="body2" color="text.secondary">of {numPages}</Typography>
        <Tooltip title="Next page"><span><IconButton size="small" aria-label="Next page" disabled={current >= numPages} onClick={() => goTo(current + 1)}><NavigateNextIcon /></IconButton></span></Tooltip>
        <Tooltip title="Zoom out"><IconButton size="small" aria-label="Zoom out" onClick={() => stepZoom(-1)}><ZoomOutIcon /></IconButton></Tooltip>
        <TextField select size="small" label="Zoom" value={typeof zoom === 'number' ? String(zoom) : zoom} onChange={e => setZoom(e.target.value === 'width' || e.target.value === 'page' ? e.target.value : Number(e.target.value))} sx={{ minWidth: 112 }}>
          <MenuItem value="width">Fit width</MenuItem>
          <MenuItem value="page">Whole page</MenuItem>
          {ZOOMS.map(z => <MenuItem key={z} value={String(z)}>{Math.round(z * 100)}%</MenuItem>)}
          {typeof zoom === 'number' && !ZOOMS.includes(zoom) && <MenuItem value={String(zoom)}>{zoomLabel}</MenuItem>}
        </TextField>
        <Tooltip title="Zoom in"><IconButton size="small" aria-label="Zoom in" onClick={() => stepZoom(1)}><ZoomInIcon /></IconButton></Tooltip>
        <Tooltip title="Turn pages (view only)"><IconButton size="small" aria-label="Turn pages a quarter turn" onClick={() => setRotation(r => (r + 90) % 360)}><RotateRightIcon /></IconButton></Tooltip>
        <Tooltip title={fullscreen ? 'Leave full screen' : 'Full screen'}><IconButton size="small" aria-label={fullscreen ? 'Leave full screen' : 'Full screen'} onClick={toggleFullscreen}>{fullscreen ? <FullscreenExitIcon /> : <FullscreenIcon />}</IconButton></Tooltip>
        {!fullscreen && <Button size="small" color="inherit" onClick={onClose} sx={{ textTransform: 'none' }}>Open another</Button>}
      </Paper>

      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        <TextField
          size="small" fullWidth placeholder="Search the text" value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') runSearch() }}
          slotProps={{ htmlInput: { 'aria-label': 'Search the text' } }}
        />
        <Button variant="outlined" startIcon={<SearchIcon />} onClick={runSearch} sx={{ textTransform: 'none', flexShrink: 0 }}>Find</Button>
      </Box>
      {search && (
        <Paper variant="outlined" sx={{ borderRadius: 2, maxHeight: 200, overflow: 'auto' }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, pt: 1 }}>
            {search.busy && <CircularProgress size={12} />}
            {search.busy ? `Searching… page ${search.done} of ${numPages}` : search.results.length ? `${search.results.length}${search.results.length >= 300 ? '+' : ''} matches` : 'No matches. Scanned pages have no text to search.'}
          </Typography>
          <List dense disablePadding>
            {search.results.map((r, i) => (
              <ListItemButton key={i} onClick={() => goTo(r.page)}>
                <ListItemText
                  primary={<span>…{r.before}<mark>{r.match}</mark>{r.after}…</span>}
                  secondary={`Page ${r.page}`}
                  slotProps={{ primary: { variant: 'body2', sx: { wordBreak: 'break-word' } } }}
                />
              </ListItemButton>
            ))}
          </List>
        </Paper>
      )}

      <Box
        ref={scroller}
        tabIndex={0}
        aria-label="PDF pages"
        onKeyDown={e => {
          if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goTo(current + 1) }
          else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goTo(current - 1) }
          else if (e.key === 'Home') { e.preventDefault(); goTo(1) }
          else if (e.key === 'End') { e.preventDefault(); goTo(numPages) }
        }}
        sx={{ position: 'relative', overflow: 'auto', bgcolor: '#e9ecf1', borderRadius: 2, p: 2.5, height: fullscreen ? 'auto' : { xs: '70vh', md: '78vh' }, flex: fullscreen ? 1 : 'none', outline: 'none' }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 'min-content' }}>
          {Array.from({ length: numPages }, (_, i) => (
            <PageView
              key={i + 1} doc={doc} number={i + 1} scale={scale} rotation={rotation}
              fallback={sizes.current.get(i + 1) || fallback} active={visible.has(i + 1)} register={register} onSize={onSize}
            />
          ))}
        </Box>
      </Box>
      {!fullscreen && (
        <Typography variant="caption" color="text.secondary">
          Pages are drawn in your browser; the file is not uploaded. Turning pages here does not change the file. To copy the text, use PDF to Text.
        </Typography>
      )}
    </Box>
  )
}

export default function PdfViewerTool() {
  const pdf = usePdfDocument()
  if (!pdf.file) {
    return <UploadZone accept=".pdf,application/pdf" onFiles={files => pdf.open(files[0])} label="Drop a PDF to view it" />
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
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 6, justifyContent: 'center', color: 'text.secondary' }}>
        <CircularProgress size={20} /><Typography variant="body2">Opening {pdf.file.name}…</Typography>
      </Box>
    )
  }
  return <Viewer key={pdf.file.name + pdf.file.size} doc={pdf.doc} file={pdf.file} onClose={pdf.close} />
}
