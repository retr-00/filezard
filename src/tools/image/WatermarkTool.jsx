import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography, TextField } from '@mui/material'
import UploadZone, { DownloadButton, Slider, Select, TabGroup } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

const POSITIONS = [
  { value: 'top-left', label: 'Top Left' },
  { value: 'top-center', label: 'Top Center' },
  { value: 'top-right', label: 'Top Right' },
  { value: 'center-left', label: 'Center Left' },
  { value: 'center', label: 'Center' },
  { value: 'center-right', label: 'Center Right' },
  { value: 'bottom-left', label: 'Bottom Left' },
  { value: 'bottom-center', label: 'Bottom Center' },
  { value: 'bottom-right', label: 'Bottom Right' },
]

export default function WatermarkTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [mode, setMode] = useState('text')
  const [text, setText] = useState('Watermark')
  const [fontSize, setFontSize] = useState(48)
  const [opacity, setOpacity] = useState(30)
  const [position, setPosition] = useState('bottom-right')
  const [color, setColor] = useState('#ffffff')
  const [wmImage, setWmImage] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const img = await loadImage(f)
    setImage(img)
  }, [])

  const handleWmImage = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    const img = await loadImage(f)
    setWmImage(img)
  }, [])

  const renderWatermark = useCallback(() => {
    if (!image) return null
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    ctx.globalAlpha = opacity / 100

    const padding = 30
    let x, y

    const getPos = (totalW, totalH, objW, objH) => {
      const positions = {
        'top-left': [padding, padding + (mode === 'text' ? fontSize : 0)],
        'top-center': [(totalW - objW) / 2, padding + (mode === 'text' ? fontSize : 0)],
        'top-right': [totalW - objW - padding, padding + (mode === 'text' ? fontSize : 0)],
        'center-left': [padding, (totalH + (mode === 'text' ? fontSize : 0)) / 2],
        'center': [(totalW - objW) / 2, (totalH + (mode === 'text' ? fontSize : 0)) / 2],
        'center-right': [totalW - objW - padding, (totalH + (mode === 'text' ? fontSize : 0)) / 2],
        'bottom-left': [padding, totalH - padding],
        'bottom-center': [(totalW - objW) / 2, totalH - padding],
        'bottom-right': [totalW - objW - padding, totalH - padding],
      }
      return positions[position] || positions['bottom-right']
    }

    if (mode === 'text' && text) {
      ctx.font = `bold ${fontSize}px Arial`
      ctx.fillStyle = color
      ctx.shadowColor = 'rgba(0,0,0,0.5)'
      ctx.shadowBlur = 4
      const metrics = ctx.measureText(text)
      const [tx, ty] = getPos(canvas.width, canvas.height, metrics.width, fontSize)
      ctx.fillText(text, tx, ty)
    } else if (mode === 'image' && wmImage) {
      const wmW = Math.min(wmImage.naturalWidth, canvas.width * 0.3)
      const wmH = wmW * (wmImage.naturalHeight / wmImage.naturalWidth)
      const [ix, iy] = getPos(canvas.width, canvas.height, wmW, wmH)
      ctx.drawImage(wmImage, ix, iy - wmH, wmW, wmH)
    }

    ctx.globalAlpha = 1
    return canvas
  }, [image, mode, text, fontSize, opacity, position, color, wmImage])

  useEffect(() => {
    const canvas = renderWatermark()
    if (canvas) setPreviewUrl(canvas.toDataURL())
  }, [renderWatermark])

  const processAndDownload = useCallback(async () => {
    const canvas = renderWatermark()
    if (!canvas) return
    const blob = await canvasToBlob(canvas, file.type || 'image/png')
    const ext = file.name.split('.').pop()
    downloadBlob(blob, `watermarked.${ext}`)
  }, [renderWatermark, file])

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to add watermark" />
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <TabGroup
            tabs={[{ value: 'text', label: 'Text' }, { value: 'image', label: 'Image' }]}
            activeTab={mode}
            onTabChange={setMode}
          />

          {mode === 'text' ? (
            <>
              <TextField
                label="Watermark Text"
                value={text}
                onChange={e => setText(e.target.value)}
                size="small" fullWidth placeholder="Enter watermark text..."
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, '&.Mui-focused fieldset': { borderColor: '#e5322d' } }, '& .MuiInputLabel-root.Mui-focused': { color: '#e5322d' } }}
              />
              <Slider label="Font Size" value={fontSize} onChange={setFontSize} min={12} max={200} suffix="px" />
              <Box>
                <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>Color</Typography>
                <input type="color" value={color} onChange={e => setColor(e.target.value)} style={{ width: '100%', height: 40, borderRadius: 8, cursor: 'pointer', border: 'none' }} />
              </Box>
            </>
          ) : (
            <Box>
              <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 1, display: 'block' }}>Watermark Image</Typography>
              <Paper
                elevation={0}
                onClick={() => {
                  const input = document.createElement('input')
                  input.type = 'file'
                  input.accept = 'image/*'
                  input.onchange = e => handleWmImage(e.target.files)
                  input.click()
                }}
                sx={{ border: '2px dashed', borderColor: 'grey.300', borderRadius: 2, p: 2, textAlign: 'center', cursor: 'pointer', '&:hover': { borderColor: '#e5322d', bgcolor: '#fef8f8' } }}
              >
                <Typography variant="caption" color="text.secondary">
                  {wmImage ? '✓ Image loaded' : 'Click to select overlay image'}
                </Typography>
              </Paper>
            </Box>
          )}

          <Slider label="Opacity" value={opacity} onChange={setOpacity} min={1} max={100} suffix="%" />
          <Select label="Position" value={position} onChange={setPosition} options={POSITIONS} />

          <DownloadButton onClick={processAndDownload} label="Download Watermarked" />
          <Button fullWidth onClick={() => { setFile(null); setImage(null) }}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}>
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


const DEFAULT_FONT_SIZE = 36 // watermark font size in points

const WATERMARK_PADDING = 16 // edge padding so text is never clipped
const MAX_WATERMARK_OPACITY = 1
const MIN_WATERMARK_OPACITY = 0.05
