import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography, Chip } from '@mui/material'
import UploadZone, { DownloadButton, Slider, NumberInput } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'
import { RotateCw, RotateCcw, FlipHorizontal, FlipVertical } from 'lucide-react'

export default function RotateTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [rotation, setRotation] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)
  const [previewUrl, setPreviewUrl] = useState(null)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const img = await loadImage(f)
    setImage(img)
    setPreviewUrl(URL.createObjectURL(f))
  }, [])

  const renderCanvas = useCallback(() => {
    if (!image) return null
    const radians = (rotation * Math.PI) / 180
    const sin = Math.abs(Math.sin(radians))
    const cos = Math.abs(Math.cos(radians))
    const w = image.naturalWidth
    const h = image.naturalHeight
    const newW = Math.round(w * cos + h * sin)
    const newH = Math.round(w * sin + h * cos)

    const canvas = document.createElement('canvas')
    canvas.width = newW
    canvas.height = newH
    const ctx = canvas.getContext('2d')
    ctx.translate(newW / 2, newH / 2)
    ctx.rotate(radians)
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
    ctx.drawImage(image, -w / 2, -h / 2)
    return canvas
  }, [image, rotation, flipH, flipV])

  useEffect(() => {
    const canvas = renderCanvas()
    if (canvas) setPreviewUrl(canvas.toDataURL())
  }, [renderCanvas])

  const processAndDownload = useCallback(async () => {
    const canvas = renderCanvas()
    if (!canvas) return
    const blob = await canvasToBlob(canvas, file.type || 'image/png')
    const ext = file.name.split('.').pop()
    downloadBlob(blob, `rotated.${ext}`)
  }, [renderCanvas, file])

  const quickActions = [
    { icon: RotateCcw, label: '-90°', action: () => setRotation(r => (r - 90 + 360) % 360) },
    { icon: RotateCw, label: '+90°', action: () => setRotation(r => (r + 90) % 360) },
    { icon: FlipHorizontal, label: 'Flip H', action: () => setFlipH(f => !f) },
    { icon: FlipVertical, label: 'Flip V', action: () => setFlipV(f => !f) },
  ]

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to rotate or flip" />
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 1 }}>
            {quickActions.map(({ icon: Icon, label, action }) => (
              <Button
                key={label}
                onClick={action}
                variant="outlined"
                sx={{
                  display: 'flex', flexDirection: 'column', gap: 0.5, py: 1.5,
                  borderColor: 'grey.200', color: 'text.primary', textTransform: 'none',
                  fontSize: '0.7rem', borderRadius: 2,
                  '&:hover': { borderColor: '#e5322d', bgcolor: '#fef2f2', color: '#e5322d' },
                }}
              >
                <Icon size={18} />
                {label}
              </Button>
            ))}
          </Box>

          <Slider label="Custom Rotation" value={rotation} onChange={setRotation} min={0} max={359} suffix="°" />

          <Box sx={{ display: 'flex', gap: 1 }}>
            <Chip label={`Flip H: ${flipH ? 'ON' : 'OFF'}`} size="small"
              sx={{ bgcolor: flipH ? '#fef2f2' : '#f5f5f5', color: flipH ? '#e5322d' : '#888', fontWeight: flipH ? 700 : 400 }} />
            <Chip label={`Flip V: ${flipV ? 'ON' : 'OFF'}`} size="small"
              sx={{ bgcolor: flipV ? '#fef2f2' : '#f5f5f5', color: flipV ? '#e5322d' : '#888', fontWeight: flipV ? 700 : 400 }} />
          </Box>

          <Button
            fullWidth variant="outlined"
            onClick={() => { setRotation(0); setFlipH(false); setFlipV(false) }}
            sx={{ textTransform: 'none', borderColor: 'grey.200', color: 'text.secondary', borderRadius: 2 }}
          >
            Reset
          </Button>

          <DownloadButton onClick={processAndDownload} label="Download" />
          <Button
            fullWidth
            onClick={() => { setFile(null); setImage(null); setPreviewUrl(null); setRotation(0); setFlipH(false); setFlipV(false) }}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}
          >
            Change Image
          </Button>
        </Paper>

        <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'grey.200', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, minHeight: 400 }}>
          {previewUrl && <img src={previewUrl} alt="Preview" style={{ maxWidth: '100%', maxHeight: 500, objectFit: 'contain', borderRadius: 8 }} />}
        </Paper>
      </Box>
    </Box>
  )
}


const ROTATION_PRESETS = [90, 180, 270] // common quick-rotate steps
