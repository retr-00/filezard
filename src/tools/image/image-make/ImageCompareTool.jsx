// Compare Images: two pictures with a sliding divider, side by side, faded one over the
// other, or with every changed pixel highlighted, plus counts of what changed.
// The pixel maths is in src/specs/image/image-make-compare.js (tested in Node); this file
// only decodes the pictures and draws. Nothing is uploaded.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, Alert, Slider, ToggleButton, ToggleButtonGroup, LinearProgress } from '@mui/material'
import SwapHorizIcon from '@mui/icons-material/SwapHoriz'
import DownloadIcon from '@mui/icons-material/Download'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { StatGrid, panelSx, downloadData, nextPaint } from '../../shells/common'
import { compareImages, differencePicture, compareSize } from '../../../specs/image/image-make-compare.js'
import { decodeImageFile, createCanvas, canvasToBlob } from '../../../specs/image/image-make-raster.js'
import { formatNumber } from '../../../specs/util.js'

const CHECKER = 'linear-gradient(45deg,#e5e7eb 25%,transparent 25%),linear-gradient(-45deg,#e5e7eb 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e7eb 75%),linear-gradient(-45deg,transparent 75%,#e5e7eb 75%)'
const stageSx = { position: 'relative', width: '100%', borderRadius: 2, overflow: 'hidden', bgcolor: '#f3f4f6', backgroundImage: CHECKER, backgroundSize: '16px 16px', backgroundPosition: '0 0,0 8px,8px -8px,-8px 0' }
const fillImg = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', display: 'block', userSelect: 'none', pointerEvents: 'none' }
const MAX_VIEW = 1600

function Tag({ children, side }) {
  return (
    <Box sx={{ position: 'absolute', top: 8, [side]: 8, px: 1, py: 0.25, borderRadius: 1, bgcolor: 'rgba(17,24,39,0.72)', color: '#fff', fontSize: '0.75rem', fontWeight: 600, pointerEvents: 'none' }}>
      {children}
    </Box>
  )
}

function useObjectUrl(file) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!file) { setUrl(null); return undefined }
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url
}

export default function ImageCompareTool() {
  const [first, setFirst] = useState(null)
  const [second, setSecond] = useState(null)
  const [mode, setMode] = useState('slider')
  const [split, setSplit] = useState(50)
  const [fade, setFade] = useState(50)
  const [tolerance, setTolerance] = useState(0)
  const [pixels, setPixels] = useState(null)
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const diffCanvas = useRef(null)
  const viewCanvas = useRef(null)
  const dragging = useRef(false)
  const urlA = useObjectUrl(first)
  const urlB = useObjectUrl(second)

  const addFiles = (list) => {
    const images = list.filter(f => f.type.startsWith('image/') || /\.(svg|avif|heic|bmp|ico)$/i.test(f.name))
    if (!images.length) { setError('Please choose image files.'); return }
    setError('')
    if (!first) {
      setFirst(images[0])
      if (images[1]) setSecond(images[1])
    } else {
      setSecond(images[0])
    }
  }

  // Decode both pictures once and keep their pixels at a shared size.
  useEffect(() => {
    if (!first || !second) { setPixels(null); return undefined }
    let cancelled = false
    // Results of the last pair must not stay on screen for this one (for example when it fails to open).
    setPixels(null)
    ;(async () => {
      setBusy(true)
      setError('')
      await nextPaint()
      let a
      let b
      try {
        [a, b] = await Promise.all([decodeImageFile(first), decodeImageFile(second)])
        const size = compareSize(a.width, a.height)
        const read = (decoded) => {
          const canvas = createCanvas(size.width, size.height)
          const ctx = canvas.getContext('2d', { willReadFrequently: true })
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(decoded.image, 0, 0, size.width, size.height)
          return ctx.getImageData(0, 0, size.width, size.height)
        }
        const next = { a: read(a), b: read(b), size, sizeA: { width: a.width, height: a.height }, sizeB: { width: b.width, height: b.height } }
        if (!cancelled) setPixels(next)
      } catch (e) {
        if (!cancelled) setError(e?.message || 'These pictures could not be read.')
      } finally {
        a?.close()
        b?.close()
        if (!cancelled) setBusy(false)
      }
    })()
    return () => { cancelled = true }
  }, [first, second])

  // Count the differences and draw the difference picture (again when the tolerance moves).
  useEffect(() => {
    if (!pixels) { setReport(null); return undefined }
    const t = setTimeout(() => {
      const stats = compareImages(pixels.a, pixels.b, { tolerance })
      const canvas = createCanvas(pixels.size.width, pixels.size.height)
      const ctx = canvas.getContext('2d')
      const out = ctx.createImageData(pixels.size.width, pixels.size.height)
      differencePicture(pixels.a, pixels.b, out, { tolerance })
      ctx.putImageData(out, 0, 0)
      diffCanvas.current = canvas
      setReport(stats)
    }, 120)
    return () => clearTimeout(t)
  }, [pixels, tolerance])

  // The visible difference view: a smaller copy of the difference picture.
  useEffect(() => {
    const target = viewCanvas.current
    const source = diffCanvas.current
    if (mode !== 'diff' || !target || !source || !report) return
    const k = Math.min(1, MAX_VIEW / Math.max(source.width, source.height))
    target.width = Math.max(1, Math.round(source.width * k))
    target.height = Math.max(1, Math.round(source.height * k))
    const ctx = target.getContext('2d')
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(source, 0, 0, target.width, target.height)
  }, [mode, report])

  const aspect = pixels ? `${pixels.sizeA.width} / ${pixels.sizeA.height}` : '4 / 3'

  const moveDivider = (e) => {
    const box = e.currentTarget.getBoundingClientRect()
    setSplit(Math.round(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100))))
  }

  const stats = useMemo(() => {
    if (!report || !pixels) return []
    const { sizeA, sizeB, size } = pixels
    const scale = sizeA.width / size.width
    const box = report.box
    return [
      { label: 'Result', value: report.identical ? 'Identical' : tolerance && !report.changed ? 'Same within tolerance' : 'Different' },
      { label: 'Changed pixels', value: `${formatNumber(report.changed)}`, hint: `${formatNumber(report.percent, 3)} % of ${formatNumber(report.total)}` },
      { label: 'Largest difference', value: `${report.maxDelta} of 255` },
      { label: 'PSNR', value: report.psnr === Infinity ? '∞' : `${formatNumber(report.psnr, 2)} dB`, hint: 'Higher means more alike' },
      { label: 'First picture', value: `${sizeA.width} × ${sizeA.height}` },
      { label: 'Second picture', value: `${sizeB.width} × ${sizeB.height}` },
      ...(box ? [{ label: 'Changed area', value: `${Math.round(box.w * scale)} × ${Math.round(box.h * scale)}`, hint: `from ${Math.round(box.x * scale)}, ${Math.round(box.y * scale)}` }] : []),
    ]
  }, [report, pixels, tolerance])

  const downloadDiff = async () => {
    if (!diffCanvas.current) return
    try {
      downloadData(await canvasToBlob(diffCanvas.current, 'image/png'), 'differences.png')
    } catch (e) {
      setError(e?.message || 'The picture could not be saved.')
    }
  }

  const reset = () => { setFirst(null); setSecond(null); setPixels(null); setReport(null); setError('') }

  if (!first || !second) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {first && <FilePreview file={first} onRemove={reset} />}
        <UploadZone accept="image/*" multiple={!first} onFiles={addFiles} label={first ? 'Now drop the second picture' : 'Drop two pictures to compare'} />
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Box>
    )
  }

  const differentSizes = pixels && (pixels.sizeA.width !== pixels.sizeB.width || pixels.sizeA.height !== pixels.sizeB.height)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, v) => v && setMode(v)} aria-label="How to compare" sx={{ flexWrap: 'wrap', '& .MuiToggleButton-root': { textTransform: 'none', px: 1.5 } }}>
          <ToggleButton value="slider">Slider</ToggleButton>
          <ToggleButton value="side">Side by side</ToggleButton>
          <ToggleButton value="fade">Fade</ToggleButton>
          <ToggleButton value="diff">Differences</ToggleButton>
        </ToggleButtonGroup>

        {mode === 'slider' && urlA && urlB && (
          <>
            <Box
              sx={{ ...stageSx, aspectRatio: aspect, cursor: 'ew-resize', touchAction: 'none' }}
              onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); moveDivider(e) }}
              onPointerMove={(e) => { if (dragging.current) moveDivider(e) }}
              onPointerUp={() => { dragging.current = false }}
              onPointerCancel={() => { dragging.current = false }}
            >
              <img src={urlB} alt="Second picture" style={fillImg} draggable={false} />
              <img src={urlA} alt="First picture" style={{ ...fillImg, clipPath: `inset(0 ${100 - split}% 0 0)` }} draggable={false} />
              <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: `${split}%`, width: 2, ml: '-1px', bgcolor: '#fff', boxShadow: '0 0 0 1px rgba(0,0,0,0.35)', pointerEvents: 'none' }} />
              <Tag side="left">1</Tag>
              <Tag side="right">2</Tag>
            </Box>
            <Box sx={{ px: 1 }}>
              <Typography variant="body2" color="text.secondary">Divider: <strong>{split}%</strong> (drag on the picture or use the slider)</Typography>
              <Slider size="small" value={split} min={0} max={100} onChange={(_, v) => setSplit(v)} aria-label="Divider position" />
            </Box>
          </>
        )}

        {mode === 'side' && urlA && urlB && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
            {[[urlA, 'First picture', first], [urlB, 'Second picture', second]].map(([url, label, file]) => (
              <Box key={label}>
                <Box sx={{ ...stageSx, p: 1, textAlign: 'center' }}>
                  <img src={url} alt={label} style={{ maxWidth: '100%', maxHeight: 420, display: 'inline-block' }} />
                </Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }} noWrap title={file.name}>{label}: {file.name}</Typography>
              </Box>
            ))}
          </Box>
        )}

        {mode === 'fade' && urlA && urlB && (
          <>
            <Box sx={{ ...stageSx, aspectRatio: aspect }}>
              <img src={urlA} alt="First picture" style={fillImg} />
              <img src={urlB} alt="Second picture" style={{ ...fillImg, opacity: fade / 100 }} />
            </Box>
            <Box sx={{ px: 1 }}>
              <Typography variant="body2" color="text.secondary">Second picture showing: <strong>{fade}%</strong></Typography>
              <Slider size="small" value={fade} min={0} max={100} onChange={(_, v) => setFade(v)} aria-label="Second picture opacity" />
            </Box>
          </>
        )}

        {mode === 'diff' && (
          <>
            <Box sx={{ ...stageSx, p: 1, textAlign: 'center', backgroundImage: 'none', bgcolor: '#fff', border: '1px solid #eee' }}>
              <canvas ref={viewCanvas} style={{ maxWidth: '100%', maxHeight: 520, display: 'inline-block', imageRendering: 'pixelated' }} aria-label="Changed pixels highlighted" />
            </Box>
            <Box sx={{ px: 1 }}>
              <Typography variant="body2" color="text.secondary">Tolerance: <strong>{tolerance}</strong> of 255 (ignore smaller colour changes, such as JPEG noise)</Typography>
              <Slider size="small" value={tolerance} min={0} max={64} onChange={(_, v) => setTolerance(v)} aria-label="Tolerance" />
            </Box>
            <Button variant="outlined" size="small" startIcon={<DownloadIcon />} onClick={downloadDiff} disabled={!report} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
              Download the difference picture
            </Button>
          </>
        )}

        {busy && <LinearProgress sx={{ height: 6, borderRadius: 3 }} aria-label="Comparing" />}
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        {differentSizes && (
          <Alert severity="info" variant="outlined">
            The pictures are different sizes, so the second one is stretched to the size of the first for the slider, fade and pixel counts.
          </Alert>
        )}
        {pixels?.size && pixels.size.width !== pixels.sizeA.width && (
          <Typography variant="caption" color="text.secondary">These pictures are large, so pixels were compared at {pixels.size.width} × {pixels.size.height}.</Typography>
        )}
        <Typography variant="caption" color="text.secondary">Changed pixels are shown in pink in the differences view. A pixel counts as changed when its red, green, blue or opacity differs by more than the tolerance.</Typography>
      </Paper>

      {stats.length > 0 && <StatGrid stats={stats} />}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <FilePreview file={first} onRemove={() => { setFirst(second); setSecond(null) }} />
        <FilePreview file={second} onRemove={() => setSecond(null)} />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" startIcon={<SwapHorizIcon />} onClick={() => { setFirst(second); setSecond(first) }} sx={{ textTransform: 'none' }}>
            Swap the pictures
          </Button>
          <Button size="small" color="inherit" onClick={reset} sx={{ textTransform: 'none' }}>Start over</Button>
        </Box>
      </Box>
    </Box>
  )
}
