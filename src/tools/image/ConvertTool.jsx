import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography, Chip } from '@mui/material'
import UploadZone, { DownloadButton, Select } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob, getFormatMime } from '../../utils/imageUtils'

const FORMATS = [
  { value: 'png', label: 'PNG' },
  { value: 'jpg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
  { value: 'gif', label: 'GIF' },
  { value: 'bmp', label: 'BMP' },
]

export default function ConvertTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [targetFormat, setTargetFormat] = useState('png')
  const [previewUrl, setPreviewUrl] = useState(null)
  const [convertedSize, setConvertedSize] = useState(0)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const img = await loadImage(f)
    setImage(img)
    setPreviewUrl(URL.createObjectURL(f))
  }, [])

  useEffect(() => {
    if (!image) return
    const convert = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext('2d')
      if (targetFormat === 'jpg' || targetFormat === 'bmp') {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      ctx.drawImage(image, 0, 0)
      const mime = getFormatMime(targetFormat)
      const blob = await canvasToBlob(canvas, mime, 0.92)
      setConvertedSize(blob.size)
      setPreviewUrl(URL.createObjectURL(blob))
    }
    convert()
  }, [image, targetFormat])

  const processAndDownload = useCallback(async () => {
    if (!image) return
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    if (targetFormat === 'jpg' || targetFormat === 'bmp') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    ctx.drawImage(image, 0, 0)
    const mime = getFormatMime(targetFormat)
    const blob = await canvasToBlob(canvas, mime, 0.92)
    const name = file.name.replace(/\.[^.]+$/, '')
    downloadBlob(blob, `${name}.${targetFormat}`)
  }, [image, targetFormat, file])

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to convert" />
  }

  const srcExt = file.name.split('.').pop().toUpperCase()

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#f9fafb', textAlign: 'center' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
              <Chip label={srcExt} size="small" sx={{ bgcolor: '#fef2f2', color: '#e5322d', fontWeight: 700 }} />
              <Typography color="text.secondary">→</Typography>
              <Chip label={targetFormat.toUpperCase()} size="small" sx={{ bgcolor: '#fef2f2', color: '#e5322d', fontWeight: 700 }} />
            </Box>
          </Paper>

          <Select label="Convert To" value={targetFormat} onChange={setTargetFormat} options={FORMATS} />

          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#f9fafb', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Original</Typography>
              <Typography variant="caption" fontFamily="monospace">{(file.size / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Converted</Typography>
              <Typography variant="caption" fontFamily="monospace" color="#e5322d">{(convertedSize / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Dimensions</Typography>
              <Typography variant="caption" fontFamily="monospace">{image?.naturalWidth} × {image?.naturalHeight}</Typography>
            </Box>
          </Paper>

          <DownloadButton onClick={processAndDownload} label={`Download as ${targetFormat.toUpperCase()}`} />
          <Button
            fullWidth
            onClick={() => { setFile(null); setImage(null); setPreviewUrl(null) }}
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


const DEFAULT_JPEG_QUALITY = 0.92 // balances file size and fidelity
