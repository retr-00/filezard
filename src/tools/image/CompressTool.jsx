import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography } from '@mui/material'
import UploadZone, { DownloadButton, Slider, Toggle, ProgressBar } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

const SIZE_PRESETS = [
  { label: '10 KB', kb: 10 },
  { label: '20 KB', kb: 20 },
  { label: '50 KB', kb: 50 },
  { label: '100 KB', kb: 100 },
  { label: '200 KB', kb: 200 },
]

export default function CompressTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [quality, setQuality] = useState(80)
  const [lossless, setLossless] = useState(false)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [originalSize, setOriginalSize] = useState(0)
  const [compressedSize, setCompressedSize] = useState(0)
  const [processing, setProcessing] = useState(false)
  const [activePreset, setActivePreset] = useState(null)
  const [targetScale, setTargetScale] = useState(1)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setOriginalSize(f.size)
    const img = await loadImage(f)
    setFile(f)
    setImage(img)
    setPreviewUrl(URL.createObjectURL(f))
    setActivePreset(null)
    setTargetScale(1)
  }, [])

  const applyPreset = useCallback(async (kb) => {
    if (!image) return
    const targetBytes = kb * 1024
    const W = image.naturalWidth
    const H = image.naturalHeight

    const tryScale = async (scale) => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(W * scale))
      canvas.height = Math.max(1, Math.round(H * scale))
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      let lo = 1, hi = 100, best = 1
      for (let i = 0; i < 10; i++) {
        const mid = Math.round((lo + hi) / 2)
        const blob = await canvasToBlob(canvas, 'image/jpeg', mid / 100)
        if (blob.size <= targetBytes) { best = mid; lo = mid + 1 }
        else hi = mid - 1
      }
      const blob = await canvasToBlob(canvas, 'image/jpeg', best / 100)
      return { best, fits: blob.size <= targetBytes }
    }

    let scale = 1.0
    let { best, fits } = await tryScale(scale)
    while (!fits && scale > 0.05) {
      scale = Math.max(0.05, scale * 0.7)
      ;({ best, fits } = await tryScale(scale))
    }
    setQuality(best)
    setTargetScale(scale)
    setActivePreset(kb)
    setLossless(false)
  }, [image])

  useEffect(() => {
    if (!image || !file) return
    const timer = setTimeout(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * targetScale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * targetScale))
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const q = lossless ? 1.0 : quality / 100
      const format = lossless ? 'image/png' : 'image/jpeg'
      const blob = await canvasToBlob(canvas, format, q)
      setCompressedSize(blob.size)
      setPreviewUrl(URL.createObjectURL(blob))
    }, 200)
    return () => clearTimeout(timer)
  }, [image, quality, lossless, file, targetScale])

  const processAndDownload = useCallback(async () => {
    if (!image) return
    setProcessing(true)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * targetScale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * targetScale))
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const q = lossless ? 1.0 : quality / 100
    const format = lossless ? 'image/png' : 'image/jpeg'
    const blob = await canvasToBlob(canvas, format, q)
    const ext = lossless ? 'png' : 'jpg'
    downloadBlob(blob, `compressed_${quality}.${ext}`)
    setProcessing(false)
  }, [image, quality, lossless, targetScale])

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
            <Slider label="Quality" value={quality} onChange={(v) => { setQuality(v); setActivePreset(null); setTargetScale(1) }} min={1} max={100} suffix="%" />
          )}

          {!lossless && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography variant="caption" color="text.secondary" fontWeight={600}>Target Size</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {SIZE_PRESETS.map(({ label, kb }) => (
                  <Button
                    key={kb}
                    size="small"
                    variant={activePreset === kb ? 'contained' : 'outlined'}
                    onClick={() => applyPreset(kb)}
                    disabled={!image}
                    sx={{
                      textTransform: 'none',
                      fontSize: '0.75rem',
                      px: 1.5,
                      py: 0.5,
                      minWidth: 0,
                      borderRadius: 2,
                      borderColor: activePreset === kb ? 'primary.main' : 'grey.300',
                      ...(activePreset === kb ? {} : { color: 'text.primary' }),
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </Box>
            </Box>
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


const QUALITY_SEARCH_TOLERANCE = 0.02 // binary search precision for target size

const MAX_COMPRESS_ITERATIONS = 20 // binary search iteration cap
const MIN_QUALITY = 0.01 // floor to avoid totally unreadable output
