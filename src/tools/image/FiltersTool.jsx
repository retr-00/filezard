import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography, Chip } from '@mui/material'
import UploadZone, { DownloadButton, Slider } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

export default function FiltersTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [filters, setFilters] = useState({
    brightness: 100,
    contrast: 100,
    saturation: 100,
    blur: 0,
    sharpen: 0,
    hueRotate: 0,
    sepia: 0,
    grayscale: 0,
    invert: 0,
  })

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const img = await loadImage(f)
    setImage(img)
  }, [])

  const updateFilter = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }))
  }

  useEffect(() => {
    if (!image) return
    const timer = setTimeout(() => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext('2d')

      const filterStr = [
        `brightness(${filters.brightness}%)`,
        `contrast(${filters.contrast}%)`,
        `saturate(${filters.saturation}%)`,
        `blur(${filters.blur}px)`,
        `hue-rotate(${filters.hueRotate}deg)`,
        `sepia(${filters.sepia}%)`,
        `grayscale(${filters.grayscale}%)`,
        `invert(${filters.invert}%)`,
      ].join(' ')

      ctx.filter = filterStr
      ctx.drawImage(image, 0, 0)
      setPreviewUrl(canvas.toDataURL())
    }, 100)
    return () => clearTimeout(timer)
  }, [image, filters])

  const resetFilters = () => {
    setFilters({
      brightness: 100, contrast: 100, saturation: 100,
      blur: 0, sharpen: 0, hueRotate: 0, sepia: 0, grayscale: 0, invert: 0,
    })
  }

  const presets = [
    { name: 'Vivid', filters: { brightness: 110, contrast: 120, saturation: 140, blur: 0, sharpen: 0, hueRotate: 0, sepia: 0, grayscale: 0, invert: 0 } },
    { name: 'B&W', filters: { brightness: 100, contrast: 110, saturation: 0, blur: 0, sharpen: 0, hueRotate: 0, sepia: 0, grayscale: 100, invert: 0 } },
    { name: 'Warm', filters: { brightness: 105, contrast: 105, saturation: 110, blur: 0, sharpen: 0, hueRotate: -10, sepia: 30, grayscale: 0, invert: 0 } },
    { name: 'Cool', filters: { brightness: 100, contrast: 105, saturation: 90, blur: 0, sharpen: 0, hueRotate: 20, sepia: 0, grayscale: 0, invert: 0 } },
    { name: 'Dreamy', filters: { brightness: 115, contrast: 90, saturation: 80, blur: 1, sharpen: 0, hueRotate: 0, sepia: 15, grayscale: 0, invert: 0 } },
  ]

  const processAndDownload = useCallback(async () => {
    if (!image) return
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.filter = [
      `brightness(${filters.brightness}%)`,
      `contrast(${filters.contrast}%)`,
      `saturate(${filters.saturation}%)`,
      `blur(${filters.blur}px)`,
      `hue-rotate(${filters.hueRotate}deg)`,
      `sepia(${filters.sepia}%)`,
      `grayscale(${filters.grayscale}%)`,
      `invert(${filters.invert}%)`,
    ].join(' ')
    ctx.drawImage(image, 0, 0)
    const blob = await canvasToBlob(canvas, file.type || 'image/png')
    const ext = file.name.split('.').pop()
    downloadBlob(blob, `filtered.${ext}`)
  }, [image, filters, file])

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to apply filters" />
  }

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2, maxHeight: '80vh', overflow: 'auto' }}>
          {/* Presets */}
          <Box>
            <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 1, display: 'block' }}>Presets</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {presets.map(p => (
                <Chip
                  key={p.name}
                  label={p.name}
                  size="small"
                  onClick={() => setFilters(p.filters)}
                  sx={{ bgcolor: '#f5f5f5', fontWeight: 500, '&:hover': { bgcolor: '#fef2f2', color: '#e5322d' } }}
                />
              ))}
            </Box>
          </Box>

          <Slider label="Brightness" value={filters.brightness} onChange={v => updateFilter('brightness', v)} min={0} max={200} suffix="%" />
          <Slider label="Contrast" value={filters.contrast} onChange={v => updateFilter('contrast', v)} min={0} max={200} suffix="%" />
          <Slider label="Saturation" value={filters.saturation} onChange={v => updateFilter('saturation', v)} min={0} max={200} suffix="%" />
          <Slider label="Blur" value={filters.blur} onChange={v => updateFilter('blur', v)} min={0} max={20} suffix="px" />
          <Slider label="Sharpen" value={filters.sharpen} onChange={v => updateFilter('sharpen', v)} min={0} max={100} suffix="%" />
          <Slider label="Hue Rotate" value={filters.hueRotate} onChange={v => updateFilter('hueRotate', v)} min={0} max={360} suffix="°" />
          <Slider label="Sepia" value={filters.sepia} onChange={v => updateFilter('sepia', v)} min={0} max={100} suffix="%" />
          <Slider label="Grayscale" value={filters.grayscale} onChange={v => updateFilter('grayscale', v)} min={0} max={100} suffix="%" />
          <Slider label="Invert" value={filters.invert} onChange={v => updateFilter('invert', v)} min={0} max={100} suffix="%" />

          <Box sx={{ display: 'flex', gap: 1, pt: 1 }}>
            <Button fullWidth variant="outlined" onClick={resetFilters}
              sx={{ textTransform: 'none', borderColor: 'grey.200', color: 'text.secondary', borderRadius: 2 }}>
              Reset
            </Button>
          </Box>
          <DownloadButton onClick={processAndDownload} label="Download" />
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


const FILTER_RESET_VALUES = { brightness: 100, contrast: 100, saturation: 100, blur: 0 }
