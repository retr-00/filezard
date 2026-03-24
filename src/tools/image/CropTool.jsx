import React, { useState, useCallback, useRef, useEffect } from 'react'
import { Paper, Box, Button, Typography, Chip } from '@mui/material'
import UploadZone, { DownloadButton, Select } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

const ASPECT_PRESETS = [
  { value: 'free', label: 'Freeform' },
  { value: '1:1', label: '1:1 Square' },
  { value: '4:3', label: '4:3' },
  { value: '16:9', label: '16:9 Widescreen' },
  { value: '3:2', label: '3:2' },
  { value: '9:16', label: '9:16 Portrait' },
  { value: '5:4', label: '5:4' },
]

export default function CropTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [aspectPreset, setAspectPreset] = useState('free')
  const [crop, setCrop] = useState({ x: 50, y: 50, w: 200, h: 200 })
  const [dragging, setDragging] = useState(false)
  const [dragType, setDragType] = useState(null)
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 })
  const canvasRef = useRef(null)
  const containerRef = useRef(null)
  const [displayScale, setDisplayScale] = useState(1)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const img = await loadImage(f)
    setImage(img)
    const s = Math.min(400 / img.naturalWidth, 400 / img.naturalHeight, 1)
    setDisplayScale(s)
    const cw = Math.round(img.naturalWidth * s * 0.6)
    const ch = Math.round(img.naturalHeight * s * 0.6)
    setCrop({
      x: Math.round((img.naturalWidth * s - cw) / 2),
      y: Math.round((img.naturalHeight * s - ch) / 2),
      w: cw,
      h: ch
    })
  }, [])

  useEffect(() => {
    if (!image || !canvasRef.current) return
    const canvas = canvasRef.current
    const w = Math.round(image.naturalWidth * displayScale)
    const h = Math.round(image.naturalHeight * displayScale)
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')

    ctx.drawImage(image, 0, 0, w, h)

    // Darken outside crop
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    ctx.fillRect(0, 0, w, crop.y)
    ctx.fillRect(0, crop.y, crop.x, crop.h)
    ctx.fillRect(crop.x + crop.w, crop.y, w - crop.x - crop.w, crop.h)
    ctx.fillRect(0, crop.y + crop.h, w, h - crop.y - crop.h)

    // Crop border
    ctx.strokeStyle = '#6366f1'
    ctx.lineWidth = 2
    ctx.strokeRect(crop.x, crop.y, crop.w, crop.h)

    // Grid lines (rule of thirds)
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'
    ctx.lineWidth = 1
    for (let i = 1; i < 3; i++) {
      ctx.beginPath()
      ctx.moveTo(crop.x + crop.w * i / 3, crop.y)
      ctx.lineTo(crop.x + crop.w * i / 3, crop.y + crop.h)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(crop.x, crop.y + crop.h * i / 3)
      ctx.lineTo(crop.x + crop.w, crop.y + crop.h * i / 3)
      ctx.stroke()
    }

    // Corner handles
    const hs = 8
    ctx.fillStyle = '#6366f1'
    const corners = [
      [crop.x, crop.y], [crop.x + crop.w, crop.y],
      [crop.x, crop.y + crop.h], [crop.x + crop.w, crop.y + crop.h]
    ]
    corners.forEach(([cx, cy]) => {
      ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs)
    })
  }, [image, crop, displayScale])

  const getMousePos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const onMouseDown = (e) => {
    const pos = getMousePos(e)
    const hs = 10
    // Check corners first
    const corners = ['nw', 'ne', 'sw', 'se']
    const cornerPoints = [
      { x: crop.x, y: crop.y },
      { x: crop.x + crop.w, y: crop.y },
      { x: crop.x, y: crop.y + crop.h },
      { x: crop.x + crop.w, y: crop.y + crop.h },
    ]
    for (let i = 0; i < 4; i++) {
      if (Math.abs(pos.x - cornerPoints[i].x) < hs && Math.abs(pos.y - cornerPoints[i].y) < hs) {
        setDragging(true)
        setDragType(corners[i])
        setDragStart(pos)
        return
      }
    }
    // Check inside crop area for move
    if (pos.x >= crop.x && pos.x <= crop.x + crop.w && pos.y >= crop.y && pos.y <= crop.y + crop.h) {
      setDragging(true)
      setDragType('move')
      setDragStart(pos)
    }
  }

  const onMouseMove = (e) => {
    if (!dragging) return
    const pos = getMousePos(e)
    const dx = pos.x - dragStart.x
    const dy = pos.y - dragStart.y
    const maxW = Math.round(image.naturalWidth * displayScale)
    const maxH = Math.round(image.naturalHeight * displayScale)

    setCrop(prev => {
      let { x, y, w, h } = prev
      if (dragType === 'move') {
        x = Math.max(0, Math.min(maxW - w, x + dx))
        y = Math.max(0, Math.min(maxH - h, y + dy))
      } else if (dragType === 'se') {
        w = Math.max(20, Math.min(maxW - x, w + dx))
        h = aspectPreset !== 'free' ? w / getAspectNum() : Math.max(20, Math.min(maxH - y, h + dy))
      } else if (dragType === 'sw') {
        const newW = Math.max(20, w - dx)
        x = x + w - newW
        w = newW
        h = aspectPreset !== 'free' ? w / getAspectNum() : Math.max(20, Math.min(maxH - y, h + dy))
      } else if (dragType === 'ne') {
        w = Math.max(20, Math.min(maxW - x, w + dx))
        const newH = aspectPreset !== 'free' ? w / getAspectNum() : Math.max(20, h - dy)
        y = y + h - newH
        h = newH
      } else if (dragType === 'nw') {
        const newW = Math.max(20, w - dx)
        const newH = aspectPreset !== 'free' ? newW / getAspectNum() : Math.max(20, h - dy)
        x = x + w - newW
        y = y + h - newH
        w = newW
        h = newH
      }
      return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
    })
    setDragStart(pos)
  }

  const getAspectNum = () => {
    if (aspectPreset === 'free') return 1
    const [a, b] = aspectPreset.split(':').map(Number)
    return a / b
  }

  const onMouseUp = () => setDragging(false)

  const processAndDownload = useCallback(async () => {
    if (!image) return
    const sx = crop.x / displayScale
    const sy = crop.y / displayScale
    const sw = crop.w / displayScale
    const sh = crop.h / displayScale

    const canvas = document.createElement('canvas')
    canvas.width = Math.round(sw)
    canvas.height = Math.round(sh)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
    const blob = await canvasToBlob(canvas, file.type || 'image/png')
    const ext = file.name.split('.').pop()
    downloadBlob(blob, `cropped.${ext}`)
  }, [image, crop, displayScale, file])

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to crop" />
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Paper elevation={0} sx={{ p: 2, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
        <Select label="Aspect Ratio" value={aspectPreset} onChange={setAspectPreset} options={ASPECT_PRESETS} />
        <Chip
          label={`${Math.round(crop.w / displayScale)} × ${Math.round(crop.h / displayScale)} px`}
          size="small"
          sx={{ bgcolor: '#f9fafb', fontFamily: 'monospace', fontWeight: 500 }}
        />
        <DownloadButton onClick={processAndDownload} label="Download Cropped" />
        <Button
          onClick={() => { setFile(null); setImage(null) }}
          sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}
        >
          Change Image
        </Button>
      </Paper>

      <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'grey.200', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
        <canvas
          ref={canvasRef}
          style={{ cursor: 'crosshair' }}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={onMouseUp}
        />
      </Paper>
    </Box>
  )
}


const MIN_CROP_SIZE = 10 // minimum crop area in pixels

const CROP_HANDLE_SIZE = 8 // drag handle size in px
const CROP_OVERLAY_OPACITY = 0.5 // darkened region outside crop
