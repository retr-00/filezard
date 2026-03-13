import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography } from '@mui/material'
import UploadZone, { DownloadButton, Slider, Toggle, ProgressBar } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

export default function CompressTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [quality, setQuality] = useState(80)
  const [lossless, setLossless] = useState(false)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [originalSize, setOriginalSize] = useState(0)
  const [compressedSize, setCompressedSize] = useState(0)
  const [processing, setProcessing] = useState(false)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setOriginalSize(f.size)
    const img = await loadImage(f)
    setImage(img)
    setPreviewUrl(URL.createObjectURL(f))
  }, [])

  useEffect(() => {
    if (!image || !file) return
    const timer = setTimeout(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      const q = lossless ? 1.0 : quality / 100
      const format = lossless ? 'image/png' : 'image/jpeg'
      const blob = await canvasToBlob(canvas, format, q)
      setCompressedSize(blob.size)
      setPreviewUrl(URL.createObjectURL(blob))
    }, 200)
    return () => clearTimeout(timer)
  }, [image, quality, lossless, file])

  const processAndDownload = useCallback(async () => {
    if (!image) return
    setProcessing(true)
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const q = lossless ? 1.0 : quality / 100
    const format = lossless ? 'image/png' : 'image/jpeg'
    const blob = await canvasToBlob(canvas, format, q)
    const ext = lossless ? 'png' : 'jpg'
    downloadBlob(blob, `compressed_${quality}.${ext}`)
    setProcessing(false)
  }, [image, quality, lossless])

  const savings = originalSize > 0 ? Math.max(0, ((1 - compressedSize / originalSize) * 100)).toFixed(1) : 0

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to compress" />
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Toggle label="Lossless (PNG)" checked={lossless} onChange={setLossless} />

          {!lossless && (
            <Slider label="Quality" value={quality} onChange={setQuality} min={1} max={100} suffix="%" />
          )}

          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#f9fafb', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Original</Typography>
              <Typography variant="caption" fontWeight={600} fontFamily="monospace">{(originalSize / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Compressed</Typography>
              <Typography variant="caption" fontWeight={600} fontFamily="monospace" color="#e5322d">{(compressedSize / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Savings</Typography>
              <Typography variant="caption" fontWeight={600} fontFamily="monospace" sx={{ color: savings > 0 ? '#27ae60' : '#f39c12' }}>{savings}%</Typography>
            </Box>
          </Paper>

          {processing && <ProgressBar progress={70} label="Compressing..." />}

          <DownloadButton onClick={processAndDownload} label="Download Compressed" disabled={processing} />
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
