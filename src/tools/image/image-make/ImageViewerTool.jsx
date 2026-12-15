// Image Viewer: open pictures from the device and look at them closely. Zoom with the
// buttons, the mouse wheel or the keyboard, drag to move, turn the view, check single
// pixels and their colours, and step through many pictures. Pictures are shown with
// <img> from local object URLs (SVG files included, so their scripts never run); nothing
// is uploaded. The view maths is in src/specs/image/image-make-viewer.js (tested in Node).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { previewUrl } from '../../../utils/imagePreview.js'
import { Paper, Box, Button, IconButton, Tooltip, Typography, ToggleButton, ToggleButtonGroup, Alert } from '@mui/material'
import ZoomInIcon from '@mui/icons-material/ZoomIn'
import ZoomOutIcon from '@mui/icons-material/ZoomOut'
import FitScreenIcon from '@mui/icons-material/FitScreen'
import RotateRightIcon from '@mui/icons-material/RotateRight'
import FullscreenIcon from '@mui/icons-material/Fullscreen'
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit'
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore'
import NavigateNextIcon from '@mui/icons-material/NavigateNext'
import UploadZone from '../../../components/UploadZone'
import { StatGrid, panelSx } from '../../shells/common'
import { fitScale, zoomAt, pixelAt, hexColour, stepZoom } from '../../../specs/image/image-make-viewer.js'
import { aspectRatio } from '../../../specs/image/image-make-dimensions.js'
import { formatBytes, formatNumber } from '../../../specs/util.js'

const ACCEPT = 'image/*,.svg,.ico,.cur,.avif,.heic,.heif,.bmp,.tif,.tiff'
const BACKGROUNDS = {
  checker: { label: 'Checks', sx: { bgcolor: '#f3f4f6', backgroundImage: 'linear-gradient(45deg,#e5e7eb 25%,transparent 25%),linear-gradient(-45deg,#e5e7eb 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e7eb 75%),linear-gradient(-45deg,transparent 75%,#e5e7eb 75%)', backgroundSize: '20px 20px', backgroundPosition: '0 0,0 10px,10px -10px,-10px 0' } },
  light: { label: 'White', sx: { bgcolor: '#ffffff' } },
  dark: { label: 'Dark', sx: { bgcolor: '#111827' } },
}
const MAX_PICK_PIXELS = 40_000_000

const isImageFile = f => f.type.startsWith('image/') || /\.(svg|ico|cur|avif|heic|heif|bmp|tiff?)$/i.test(f.name)

export default function ImageViewerTool() {
  const [files, setFiles] = useState([])
  const [index, setIndex] = useState(0)
  const [url, setUrl] = useState(null)
  const [natural, setNatural] = useState(null)
  const [view, setView] = useState({ scale: 1, x: 0, y: 0, rotation: 0 })
  const [background, setBackground] = useState('checker')
  const [loadError, setLoadError] = useState('')
  const [pick, setPick] = useState(null)
  const [fullscreen, setFullscreen] = useState(false)
  const stageRef = useRef(null)
  const wrapRef = useRef(null)
  const drag = useRef(null)
  const pickCanvas = useRef(null)
  const viewRef = useRef(view)
  viewRef.current = view

  const file = files[index] || null

  useEffect(() => {
    if (!file) { setUrl(null); return undefined }
    setNatural(null)
    setLoadError('')
    setPick(null)
    pickCanvas.current = null
    // SVGs get a data: URL so their scripts can never run as this site (see utils/imagePreview.js).
    let cancelled = false
    let revoke = () => {}
    previewUrl(file).then((p) => {
      if (cancelled) p.revoke()
      else { revoke = p.revoke; setUrl(p.url) }
    }).catch(() => setLoadError('This file could not be read.'))
    return () => { cancelled = true; revoke() }
  }, [file])

  const stageSize = () => {
    const box = stageRef.current?.getBoundingClientRect()
    return { width: box?.width || 800, height: box?.height || 500 }
  }

  const fit = useCallback((size = natural, rotation = viewRef.current.rotation) => {
    if (!size) return
    setView({ scale: fitScale(size, stageSize(), rotation), x: 0, y: 0, rotation })
  }, [natural])

  const onLoad = (e) => {
    const img = e.currentTarget
    // SVGs without a size report 0; browsers then draw them at 300 × 150.
    const size = { width: img.naturalWidth || 300, height: img.naturalHeight || 150 }
    setNatural(size)
    setView({ scale: Math.min(1, fitScale(size, stageSize(), 0)), x: 0, y: 0, rotation: 0 })
    // A copy for reading pixel colours (skipped for huge pictures to save memory).
    if (size.width * size.height <= MAX_PICK_PIXELS) {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = size.width
        canvas.height = size.height
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0, size.width, size.height)
        pickCanvas.current = ctx
      } catch {
        pickCanvas.current = null
      }
    }
  }

  const zoomBy = (factor, point) => setView(v => zoomAt(v, factor, point))
  const zoomStep = (direction) => setView(v => zoomAt(v, stepZoom(v.scale, direction) / v.scale))
  const actualSize = () => setView(v => ({ ...v, scale: 1, x: 0, y: 0 }))
  const rotate = () => {
    const rotation = (viewRef.current.rotation + 90) % 360
    if (natural) setView({ scale: fitScale(natural, stageSize(), rotation), x: 0, y: 0, rotation })
  }
  const go = (delta) => { if (files.length > 1) setIndex(i => (i + delta + files.length) % files.length) }

  // Wheel zoom needs a listener that may cancel scrolling, which React's onWheel cannot.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return undefined
    const onWheel = (e) => {
      e.preventDefault()
      const box = stage.getBoundingClientRect()
      const point = { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 }
      zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), point)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [url])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === wrapRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await wrapRef.current?.requestFullscreen?.()
    } catch {
      // Some browsers (iPhone Safari) do not allow full screen for page elements.
    }
  }

  const pointFromEvent = (e) => {
    const box = stageRef.current.getBoundingClientRect()
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 }
  }

  const onPointerDown = (e) => {
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: { ...viewRef.current } }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onPointerMove = (e) => {
    if (drag.current && drag.current.id === e.pointerId) {
      const { start } = drag.current
      setView({ ...start, x: start.x + e.clientX - drag.current.x, y: start.y + e.clientY - drag.current.y })
      return
    }
    if (!natural) return
    const px = pixelAt(viewRef.current, natural, pointFromEvent(e))
    if (!px) { setPick(null); return }
    let colour = null
    if (pickCanvas.current) {
      try {
        const d = pickCanvas.current.getImageData(px.x, px.y, 1, 1).data
        colour = { hex: hexColour(d[0], d[1], d[2]), alpha: d[3] }
      } catch {
        colour = null
      }
    }
    setPick({ ...px, colour })
  }

  const onPointerUp = () => { drag.current = null }

  const onKeyDown = (e) => {
    const keys = {
      ArrowLeft: () => go(-1), ArrowRight: () => go(1), '+': () => zoomStep(1), '=': () => zoomStep(1), '-': () => zoomStep(-1),
      0: () => fit(), 1: () => actualSize(), r: () => rotate(), R: () => rotate(), f: () => toggleFullscreen(),
    }
    const action = keys[e.key]
    if (action) { e.preventDefault(); action() }
  }

  const addFiles = (list) => {
    const images = list.filter(isImageFile)
    if (!images.length) { setLoadError('Please choose image files.'); return }
    setFiles(prev => {
      if (!prev.length) setIndex(0)
      return [...prev, ...images]
    })
  }

  const stats = useMemo(() => {
    if (!file) return []
    const out = []
    if (natural) {
      out.push({ label: 'Size', value: `${formatNumber(natural.width)} × ${formatNumber(natural.height)}`, hint: `${formatNumber((natural.width * natural.height) / 1e6, 2)} megapixels` })
      out.push({ label: 'Aspect ratio', value: aspectRatio(natural.width, natural.height).label })
    }
    out.push({ label: 'File size', value: formatBytes(file.size) })
    out.push({ label: 'Type', value: (file.type || file.name.split('.').pop() || '?').replace(/^image\//, '').toUpperCase() })
    if (file.lastModified) out.push({ label: 'Modified', value: new Date(file.lastModified).toLocaleDateString() })
    out.push({ label: 'Zoom', value: `${formatNumber(view.scale * 100, view.scale < 0.1 ? 1 : 0)} %` })
    if (pick) out.push({ label: `Pixel ${pick.x}, ${pick.y}`, value: pick.colour ? pick.colour.hex : '—', hint: pick.colour && pick.colour.alpha < 255 ? `opacity ${Math.round((pick.colour.alpha / 255) * 100)} %` : undefined })
    return out
  }, [file, natural, view.scale, pick])

  if (!files.length) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept={ACCEPT} multiple onFiles={addFiles} label="Drop pictures to view" />
        {loadError && <Alert severity="error" variant="outlined">{loadError}</Alert>}
      </Box>
    )
  }

  const pixelated = view.scale >= 4
  const iconBtn = (title, onClick, icon, disabled = false) => (
    <Tooltip title={title}>
      <span>
        <IconButton size="small" aria-label={title} onClick={onClick} disabled={disabled}>{icon}</IconButton>
      </span>
    </Tooltip>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box ref={wrapRef} sx={{ display: 'flex', flexDirection: 'column', gap: 1, bgcolor: fullscreen ? '#000' : 'transparent', height: fullscreen ? '100%' : 'auto', p: fullscreen ? 1 : 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap', color: fullscreen ? '#fff' : 'inherit', '& .MuiIconButton-root': { color: 'inherit' } }}>
            {iconBtn('Previous picture (Left arrow)', () => go(-1), <NavigateBeforeIcon />, files.length < 2)}
            {iconBtn('Next picture (Right arrow)', () => go(1), <NavigateNextIcon />, files.length < 2)}
            {iconBtn('Zoom out (-)', () => zoomStep(-1), <ZoomOutIcon />)}
            {iconBtn('Zoom in (+)', () => zoomStep(1), <ZoomInIcon />)}
            {iconBtn('Fit to the window (0)', () => fit(), <FitScreenIcon />)}
            <Tooltip title="Actual size (1)">
              <Button size="small" color="inherit" onClick={actualSize} sx={{ minWidth: 0, textTransform: 'none', fontWeight: 700 }}>1:1</Button>
            </Tooltip>
            {iconBtn('Turn the view (R)', rotate, <RotateRightIcon />)}
            {iconBtn(fullscreen ? 'Leave full screen (F)' : 'Full screen (F)', toggleFullscreen, fullscreen ? <FullscreenExitIcon /> : <FullscreenIcon />)}
            <Box sx={{ flex: 1 }} />
            <ToggleButtonGroup exclusive size="small" value={background} onChange={(_, v) => v && setBackground(v)} aria-label="Background" sx={{ '& .MuiToggleButton-root': { textTransform: 'none', py: 0.25, color: fullscreen ? '#ddd' : undefined } }}>
              {Object.entries(BACKGROUNDS).map(([key, b]) => <ToggleButton key={key} value={key}>{b.label}</ToggleButton>)}
            </ToggleButtonGroup>
          </Box>

          <Box
            ref={stageRef}
            tabIndex={0}
            role="application"
            aria-label={`${file?.name || 'Picture'}. Drag to move, wheel or plus and minus to zoom, arrows for other pictures.`}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => setPick(null)}
            onDoubleClick={(e) => zoomBy(2, pointFromEvent(e))}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); addFiles(Array.from(e.dataTransfer.files || [])) }}
            sx={{
              position: 'relative', overflow: 'hidden', borderRadius: 2, outline: 'none', touchAction: 'none', cursor: 'grab', '&:active': { cursor: 'grabbing' },
              height: fullscreen ? 'calc(100vh - 64px)' : { xs: '60vh', md: '68vh' }, minHeight: 280,
              '&:focus-visible': { boxShadow: '0 0 0 2px #e5322d' },
              ...BACKGROUNDS[background].sx,
            }}
          >
            {url && (
              <img
                src={url}
                alt={file?.name || 'Picture'}
                draggable={false}
                onLoad={onLoad}
                onError={() => setLoadError(`${file?.name} could not be shown. This browser may not open this format (HEIC and TIFF, for example, only open in some browsers).`)}
                style={{
                  position: 'absolute', left: '50%', top: '50%', maxWidth: 'none', userSelect: 'none', pointerEvents: 'none',
                  width: natural ? natural.width : 'auto', height: natural ? natural.height : 'auto',
                  transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${view.rotation}deg) scale(${view.scale})`,
                  imageRendering: pixelated ? 'pixelated' : 'auto',
                  visibility: natural ? 'visible' : 'hidden',
                }}
              />
            )}
          </Box>
          <Typography variant="caption" sx={{ color: fullscreen ? '#ccc' : 'text.secondary' }}>
            {files.length > 1 ? `Picture ${index + 1} of ${files.length}: ` : ''}{file?.name}. Drag to move, use the wheel or double-click to zoom, and point at a pixel to see its colour.
          </Typography>
        </Box>
        {loadError && <Alert severity="warning" variant="outlined">{loadError}</Alert>}
      </Paper>

      <StatGrid stats={stats} />

      {files.length > 1 && (
        <Box sx={{ display: 'flex', gap: 1, overflowX: 'auto', pb: 1 }} role="list" aria-label="Pictures">
          {files.map((f, i) => <Thumb key={`${f.name}-${i}`} file={f} active={i === index} onClick={() => setIndex(i)} />)}
        </Box>
      )}

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button component="label" size="small" sx={{ textTransform: 'none' }}>
          Add more pictures
          <input hidden type="file" accept={ACCEPT} multiple onChange={e => { addFiles(Array.from(e.target.files || [])); e.target.value = '' }} />
        </Button>
        <Button size="small" color="inherit" onClick={() => { setFiles(prev => prev.filter((_, i) => i !== index)); setIndex(i => Math.max(0, Math.min(i, files.length - 2))) }} sx={{ textTransform: 'none' }}>
          Close this picture
        </Button>
        <Button size="small" color="inherit" onClick={() => { setFiles([]); setIndex(0) }} sx={{ textTransform: 'none' }}>Close all</Button>
      </Box>
    </Box>
  )
}

function Thumb({ file, active, onClick }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let cancelled = false
    let revoke = () => {}
    previewUrl(file).then((p) => {
      if (cancelled) p.revoke()
      else { revoke = p.revoke; setSrc(p.url) }
    }).catch(() => {})
    return () => { cancelled = true; revoke() }
  }, [file])
  return (
    <Box
      component="button"
      type="button"
      role="listitem"
      onClick={onClick}
      aria-label={`Show ${file.name}`}
      aria-current={active ? 'true' : undefined}
      sx={{ flex: '0 0 auto', width: 72, height: 72, p: 0, borderRadius: 1.5, overflow: 'hidden', cursor: 'pointer', bgcolor: '#f3f4f6', border: active ? '2px solid #e5322d' : '1px solid #ddd' }}
    >
      {src && <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
    </Box>
  )
}
