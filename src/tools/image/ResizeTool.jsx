import React, { useState, useRef, useEffect, useCallback } from 'react'
import { Alert, Paper, Box, Button, Typography, Checkbox, FormControlLabel } from '@mui/material'
import UploadZone, { DownloadButton, Slider, NumberInput, Select, TabGroup } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

const PRESETS = [
  { value: 'custom', label: 'Custom' },
  { value: '1920x1080', label: 'Full HD (1920×1080)' },
  { value: '3840x2160', label: '4K UHD (3840×2160)' },
  { value: '1280x720', label: 'HD (1280×720)' },
  { value: '1080x1080', label: 'Instagram Square (1080×1080)' },
  { value: '1200x630', label: 'Facebook Share (1200×630)' },
  { value: '1500x500', label: 'Twitter Header (1500×500)' },
  { value: '800x800', label: 'Profile Pic (800×800)' },
  { value: '2560x1440', label: '2K QHD (2560×1440)' },
]

export default function ResizeTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [mode, setMode] = useState('pixels')
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(0)
  const [percentage, setPercentage] = useState(100)
  const [preset, setPreset] = useState('custom')
  const [lockRatio, setLockRatio] = useState(true)
  const [aspectRatio, setAspectRatio] = useState(1)
  const [previewUrl, setPreviewUrl] = useState(null)
  const canvasRef = useRef(null)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    const img = await loadImage(f)
    setFile(f)
    setImage(img)
    setWidth(img.naturalWidth)
    setHeight(img.naturalHeight)
    setAspectRatio(img.naturalWidth / img.naturalHeight)
    setPreviewUrl(URL.createObjectURL(f))
  }, [])

  useEffect(() => {
    if (preset !== 'custom' && preset) {
      const [w, h] = preset.split('x').map(Number)
      setWidth(w)
      setHeight(h)
    }
  }, [preset])

  const handleWidthChange = useCallback((w) => {
    setWidth(w)
    setPreset('custom')
    if (lockRatio) setHeight(Math.round(w / aspectRatio))
  }, [lockRatio, aspectRatio])

  const handleHeightChange = useCallback((h) => {
    setHeight(h)
    setPreset('custom')
    if (lockRatio) setWidth(Math.round(h * aspectRatio))
  }, [lockRatio, aspectRatio])

  const validSize = mode === 'percentage' || [width, height].every(n => Number.isInteger(n) && n >= 1 && n <= 10000)

  const processAndDownload = useCallback(async () => {
    if (!image || !validSize) return
    const canvas = document.createElement('canvas')
    let w, h
    if (mode === 'percentage') {
      w = Math.max(1, Math.round(image.naturalWidth * percentage / 100))
      h = Math.max(1, Math.round(image.naturalHeight * percentage / 100))
    } else {
      w = width
      h = height
    }
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, w, h)
    const blob = await canvasToBlob(canvas, file.type || 'image/png')
    const ext = file.name.split('.').pop()
    downloadBlob(blob, `resized_${w}x${h}.${ext}`)
  }, [image, file, mode, width, height, percentage, validSize])

  // Live preview
  useEffect(() => {
    if (!image) return
    const canvas = document.createElement('canvas')
    let w, h
    if (mode === 'percentage') {
      w = Math.max(1, Math.round(image.naturalWidth * percentage / 100))
      h = Math.max(1, Math.round(image.naturalHeight * percentage / 100))
    } else {
      w = width
      h = height
    }
    if (w <= 0 || h <= 0) return
    const scale = Math.min(1, 800 / w, 600 / h)
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    setPreviewUrl(canvas.toDataURL())
  }, [image, mode, width, height, percentage])

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to resize" />
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        {/* Controls */}
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <TabGroup
            tabs={[
              { value: 'pixels', label: 'Pixels' },
              { value: 'percentage', label: 'Percent' },
              { value: 'preset', label: 'Presets' },
            ]}
            activeTab={mode}
            onTabChange={setMode}
          />

          {mode === 'pixels' && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <NumberInput label="Width" value={width} onChange={handleWidthChange} min={1} max={10000} suffix="px" />
              <NumberInput label="Height" value={height} onChange={handleHeightChange} min={1} max={10000} suffix="px" />
              <FormControlLabel
                control={<Checkbox checked={lockRatio} onChange={e => setLockRatio(e.target.checked)} sx={{ color: '#e5322d', '&.Mui-checked': { color: '#e5322d' } }} size="small" />}
                label={<Typography variant="body2" color="text.secondary">Lock aspect ratio</Typography>}
              />
            </Box>
          )}

          {mode === 'percentage' && (
            <Slider label="Scale" value={percentage} onChange={setPercentage} min={1} max={500} suffix="%" />
          )}

          {mode === 'preset' && (
            <Select label="Preset Size" value={preset} onChange={setPreset} options={PRESETS} />
          )}

          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#f9fafb' }}>
            <Typography variant="caption" color="text.secondary">
              Original: {image?.naturalWidth} × {image?.naturalHeight}
            </Typography>
            <br />
            <Typography variant="caption" color="text.secondary">
              New: {mode === 'percentage' ? `${Math.max(1, Math.round(image?.naturalWidth * percentage / 100))} × ${Math.max(1, Math.round(image?.naturalHeight * percentage / 100))}` : `${width} × ${height}`}
            </Typography>
          </Paper>

          {!validSize && <Alert severity="warning">Use whole numbers from 1 to 10,000 pixels for each dimension.</Alert>}
          <DownloadButton disabled={!validSize} onClick={processAndDownload} label="Download Resized" />
          <Button
            fullWidth
            onClick={() => { setFile(null); setImage(null); setPreviewUrl(null) }}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}
          >
            Change Image
          </Button>
        </Paper>

        {/* Preview */}
        <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'grey.200', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, minHeight: 400 }}>
          {previewUrl && (
            <img src={previewUrl} alt="Preview" style={{ maxWidth: '100%', maxHeight: 500, objectFit: 'contain', borderRadius: 8 }} />
          )}
        </Paper>
      </Box>
    </Box>
  )
}


const MAX_DIMENSION = 16384 // browser canvas size limit

const MIN_DIMENSION = 1 // prevent zero-size canvas output
