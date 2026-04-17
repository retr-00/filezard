import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography, Alert } from '@mui/material'
import UploadZone, { DownloadButton } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

export default function RemoveBgTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [originalUrl, setOriginalUrl] = useState(null)
  const [processed, setProcessed] = useState(false)
  const [showOriginal, setShowOriginal] = useState(false)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const img = await loadImage(f)
    setImage(img)
    setOriginalUrl(URL.createObjectURL(f))
    setProcessed(false)
  }, [])

  const simulate = useCallback(() => {
    if (!image) return
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')

    // Draw checkered background pattern to simulate transparency
    const size = 20
    for (let y = 0; y < canvas.height; y += size) {
      for (let x = 0; x < canvas.width; x += size) {
        ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? '#e5e5e5' : '#ffffff'
        ctx.fillRect(x, y, size, size)
      }
    }

    // Draw image with simulated bg removal (center ellipse mask)
    ctx.save()
    ctx.beginPath()
    const cx = canvas.width / 2
    const cy = canvas.height / 2
    const rx = canvas.width * 0.4
    const ry = canvas.height * 0.45
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
    ctx.clip()
    ctx.drawImage(image, 0, 0)
    ctx.restore()

    setPreviewUrl(canvas.toDataURL())
    setProcessed(true)
  }, [image])

  const processAndDownload = useCallback(async () => {
    if (!image) return
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')

    ctx.beginPath()
    const cx = canvas.width / 2
    const cy = canvas.height / 2
    ctx.ellipse(cx, cy, canvas.width * 0.4, canvas.height * 0.45, 0, 0, Math.PI * 2)
    ctx.clip()
    ctx.drawImage(image, 0, 0)

    const blob = await canvasToBlob(canvas, 'image/png')
    downloadBlob(blob, 'nobg.png')
  }, [image])

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to remove background" />
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Alert severity="warning" variant="outlined" sx={{ borderRadius: 2 }}>
        <strong>Demo Mode:</strong> True AI-powered background removal requires a server-side model. This tool provides a simulated preview using an elliptical center mask. For production-quality results, consider tools like remove.bg or Photoshop.
      </Alert>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          {!processed ? (
            <Button
              fullWidth variant="contained" onClick={simulate}
              sx={{ bgcolor: '#e5322d', textTransform: 'none', fontWeight: 600, py: 1.3, borderRadius: 2, '&:hover': { bgcolor: '#c0281f' } }}
            >
              Remove Background
            </Button>
          ) : (
            <>
              <Button
                fullWidth variant="outlined" onClick={() => setShowOriginal(o => !o)}
                sx={{ textTransform: 'none', borderColor: 'grey.200', color: 'text.primary', borderRadius: 2 }}
              >
                {showOriginal ? 'Show Result' : 'Show Original'}
              </Button>
              <DownloadButton onClick={processAndDownload} label="Download PNG" />
            </>
          )}
          <Button fullWidth onClick={() => { setFile(null); setImage(null); setProcessed(false) }}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}>
            Change Image
          </Button>
        </Paper>

        <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'grey.200', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, minHeight: 400 }}>
          <img
            src={showOriginal || !processed ? originalUrl : previewUrl}
            alt="Preview"
            style={{ maxWidth: '100%', maxHeight: 500, objectFit: 'contain', borderRadius: 8 }}
          />
        </Paper>
      </Box>
    </Box>
  )
}


const EDGE_DETECTION_THRESHOLD = 30 // pixel similarity threshold for bg detection

const BG_SAMPLE_RADIUS = 3 // px radius for corner color sampling
