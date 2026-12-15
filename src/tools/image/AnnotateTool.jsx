import React, { useState, useCallback, useRef, useEffect } from 'react'
import { Paper, Box, Button, Divider, TextField, Alert } from '@mui/material'
import UploadZone, { DownloadButton, Select, Slider } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

export default function AnnotateTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const canvasRef = useRef(null)
  const [tool, setTool] = useState('pen')
  const [color, setColor] = useState('#ef4444')
  const [lineWidth, setLineWidth] = useState(3)
  const [fontSize, setFontSize] = useState(24)
  const [textInput, setTextInput] = useState('')
  const [drawing, setDrawing] = useState(false)
  const [history, setHistory] = useState([])
  const [displayScale, setDisplayScale] = useState(1)
  const [error, setError] = useState('')
  const lastPos = useRef(null)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    let img
    try {
      img = await loadImage(f)
    } catch {
      setError('This image could not be opened. It may be damaged, or in a format this browser cannot read.')
      return
    }
    setError('')
    setFile(f)
    setImage(img)
    const s = Math.min(700 / img.naturalWidth, 500 / img.naturalHeight, 1)
    setDisplayScale(s)
  }, [])

  useEffect(() => {
    if (!image || !canvasRef.current) return
    const canvas = canvasRef.current
    canvas.width = Math.round(image.naturalWidth * displayScale)
    canvas.height = Math.round(image.naturalHeight * displayScale)
    redraw()
  }, [image, displayScale])

  const redraw = useCallback(() => {
    if (!image || !canvasRef.current) return
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    // Replay history
    history.forEach(item => {
      ctx.strokeStyle = item.color
      ctx.fillStyle = item.color
      ctx.lineWidth = item.lineWidth
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      if (item.type === 'path' && item.points.length > 1) {
        ctx.beginPath()
        ctx.moveTo(item.points[0].x, item.points[0].y)
        item.points.forEach(p => ctx.lineTo(p.x, p.y))
        ctx.stroke()
      } else if (item.type === 'rect') {
        ctx.strokeRect(item.x, item.y, item.w, item.h)
      } else if (item.type === 'circle') {
        ctx.beginPath()
        const r = Math.sqrt(item.w * item.w + item.h * item.h)
        ctx.arc(item.x, item.y, r, 0, Math.PI * 2)
        ctx.stroke()
      } else if (item.type === 'arrow') {
        const ex = item.x + item.w
        const ey = item.y + item.h
        ctx.beginPath()
        ctx.moveTo(item.x, item.y)
        ctx.lineTo(ex, ey)
        ctx.stroke()
        const angle = Math.atan2(item.h, item.w)
        const headLen = 15
        ctx.beginPath()
        ctx.moveTo(ex, ey)
        ctx.lineTo(ex - headLen * Math.cos(angle - 0.4), ey - headLen * Math.sin(angle - 0.4))
        ctx.moveTo(ex, ey)
        ctx.lineTo(ex - headLen * Math.cos(angle + 0.4), ey - headLen * Math.sin(angle + 0.4))
        ctx.stroke()
      } else if (item.type === 'text') {
        ctx.font = `${item.fontSize}px Arial`
        ctx.fillText(item.text, item.x, item.y)
      }
    })
  }, [image, history])

  useEffect(() => { redraw() }, [redraw])

  const getPos = (e) => {
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    // On narrow screens the canvas is shown smaller than its pixels.
    const k = rect.width ? canvas.width / rect.width : 1
    return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k }
  }

  const onMouseDown = (e) => {
    const pos = getPos(e)
    lastPos.current = pos
    if (tool === 'text') {
      if (textInput) {
        setHistory(h => [...h, { type: 'text', x: pos.x, y: pos.y, text: textInput, color, fontSize }])
      }
      return
    }
    setDrawing(true)
    if (tool === 'pen') {
      setHistory(h => [...h, { type: 'path', points: [pos], color, lineWidth }])
    }
  }

  const onMouseMove = (e) => {
    if (!drawing) return
    const pos = getPos(e)
    if (tool === 'pen') {
      setHistory(h => {
        const updated = [...h]
        const last = { ...updated[updated.length - 1] }
        last.points = [...last.points, pos]
        updated[updated.length - 1] = last
        return updated
      })
    }
  }

  const onMouseUp = (e) => {
    if (!drawing) return
    setDrawing(false)
    const pos = getPos(e)
    if (tool === 'rect') {
      setHistory(h => [...h, { type: 'rect', x: lastPos.current.x, y: lastPos.current.y, w: pos.x - lastPos.current.x, h: pos.y - lastPos.current.y, color, lineWidth }])
    } else if (tool === 'circle') {
      setHistory(h => [...h, { type: 'circle', x: lastPos.current.x, y: lastPos.current.y, w: pos.x - lastPos.current.x, h: pos.y - lastPos.current.y, color, lineWidth }])
    } else if (tool === 'arrow') {
      setHistory(h => [...h, { type: 'arrow', x: lastPos.current.x, y: lastPos.current.y, w: pos.x - lastPos.current.x, h: pos.y - lastPos.current.y, color, lineWidth }])
    }
  }

  const undo = () => setHistory(h => h.slice(0, -1))

  const processAndDownload = useCallback(async () => {
    if (!image) return
    // Render at full resolution
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const scale = 1 / displayScale
    history.forEach(item => {
      ctx.strokeStyle = item.color
      ctx.fillStyle = item.color
      ctx.lineWidth = item.lineWidth * scale
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      if (item.type === 'path' && item.points.length > 1) {
        ctx.beginPath()
        ctx.moveTo(item.points[0].x * scale, item.points[0].y * scale)
        item.points.forEach(p => ctx.lineTo(p.x * scale, p.y * scale))
        ctx.stroke()
      } else if (item.type === 'rect') {
        ctx.strokeRect(item.x * scale, item.y * scale, item.w * scale, item.h * scale)
      } else if (item.type === 'circle') {
        ctx.beginPath()
        const r = Math.sqrt(item.w * item.w + item.h * item.h) * scale
        ctx.arc(item.x * scale, item.y * scale, r, 0, Math.PI * 2)
        ctx.stroke()
      } else if (item.type === 'arrow') {
        const x1 = item.x * scale, y1 = item.y * scale
        const x2 = (item.x + item.w) * scale, y2 = (item.y + item.h) * scale
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        const angle = Math.atan2(item.h, item.w)
        const headLen = 15 * scale
        ctx.beginPath()
        ctx.moveTo(x2, y2)
        ctx.lineTo(x2 - headLen * Math.cos(angle - 0.4), y2 - headLen * Math.sin(angle - 0.4))
        ctx.moveTo(x2, y2)
        ctx.lineTo(x2 - headLen * Math.cos(angle + 0.4), y2 - headLen * Math.sin(angle + 0.4))
        ctx.stroke()
      } else if (item.type === 'text') {
        ctx.font = `${item.fontSize * scale}px Arial`
        ctx.fillText(item.text, item.x * scale, item.y * scale)
      }
    })
    const blob = await canvasToBlob(canvas, 'image/png')
    downloadBlob(blob, 'annotated.png')
  }, [image, history, displayScale])

  const tools = [
    { id: 'pen', label: '✏️ Pen' },
    { id: 'rect', label: '▭ Rect' },
    { id: 'circle', label: '○ Circle' },
    { id: 'arrow', label: '→ Arrow' },
    { id: 'text', label: 'T Text' },
  ]

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to annotate" />
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Box>
    )
  }

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 2, animation: 'fadeIn 0.35s ease-out' }}>
      <Paper elevation={0} sx={{ p: 2, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        {tools.map(t => (
          <Button
            key={t.id}
            onClick={() => setTool(t.id)}
            size="small"
            sx={{
              textTransform: 'none', fontSize: '0.75rem', fontWeight: 500, borderRadius: 2,
              bgcolor: tool === t.id ? '#fef2f2' : '#f5f5f5',
              color: tool === t.id ? '#e5322d' : 'text.primary',
              '&:hover': { bgcolor: tool === t.id ? '#fde8e8' : '#eeeeee' },
            }}
          >
            {t.label}
          </Button>
        ))}
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        <input type="color" value={color} onChange={e => setColor(e.target.value)} style={{ width: 32, height: 32, borderRadius: 8, cursor: 'pointer', border: 'none' }} />
        <Box sx={{ width: 80 }}>
          <Slider value={lineWidth} onChange={setLineWidth} min={1} max={20} />
        </Box>
        {tool === 'text' && (
          <TextField
            value={textInput} onChange={e => setTextInput(e.target.value)}
            placeholder="Type text..." size="small"
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, fontSize: '0.85rem' } }}
          />
        )}
        <Box sx={{ flex: 1 }} />
        <Button size="small" onClick={undo}
          sx={{ textTransform: 'none', bgcolor: '#f5f5f5', color: 'text.primary', borderRadius: 2 }}>
          Undo
        </Button>
        <DownloadButton onClick={processAndDownload} label="Download" />
      </Paper>

      <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'grey.200', overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
        {/* Pointer events, so fingers and pens draw too; shrunk to fit narrow screens. */}
        <canvas
          ref={canvasRef}
          style={{ cursor: 'crosshair', maxWidth: '100%', height: 'auto', touchAction: 'none' }}
          onPointerDown={onMouseDown}
          onPointerMove={onMouseMove}
          onPointerUp={onMouseUp}
          onPointerLeave={() => setDrawing(false)}
        />
      </Paper>
    </Box>
  )
}


const DEFAULT_STROKE_COLOR = "#ef4444" // annotation default pen color
