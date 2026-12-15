import React, { useState, useCallback, useEffect } from 'react'
import { Paper, Box, Button, Typography, TextField, Alert } from '@mui/material'
import UploadZone, { DownloadButton, Select, Slider } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

export default function MemeTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [topText, setTopText] = useState('')
  const [bottomText, setBottomText] = useState('')
  const [fontSize, setFontSize] = useState(48)
  const [fontFamily, setFontFamily] = useState('Impact')
  const [previewUrl, setPreviewUrl] = useState(null)
  const [error, setError] = useState('')

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    try {
      const img = await loadImage(f)
      setError('')
      setFile(f)
      setImage(img)
    } catch {
      setError('This image could not be opened. It may be damaged, or in a format this browser cannot read.')
    }
  }, [])

  const renderMeme = useCallback(() => {
    if (!image) return null
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)

    const drawMemeText = (text, y, baseline) => {
      if (!text) return
      const size = Math.round(canvas.width * fontSize / 800)
      ctx.font = `bold ${size}px ${fontFamily}`
      ctx.textAlign = 'center'
      ctx.textBaseline = baseline

      // Stroke (outline)
      ctx.strokeStyle = '#000000'
      ctx.lineWidth = size / 8
      ctx.lineJoin = 'round'
      ctx.strokeText(text.toUpperCase(), canvas.width / 2, y)

      // Fill
      ctx.fillStyle = '#ffffff'
      ctx.fillText(text.toUpperCase(), canvas.width / 2, y)
    }

    drawMemeText(topText, canvas.height * 0.08, 'top')
    drawMemeText(bottomText, canvas.height * 0.92, 'bottom')

    return canvas
  }, [image, topText, bottomText, fontSize, fontFamily])

  useEffect(() => {
    const canvas = renderMeme()
    if (canvas) setPreviewUrl(canvas.toDataURL())
  }, [renderMeme])

  const processAndDownload = useCallback(async () => {
    const canvas = renderMeme()
    if (!canvas) return
    const blob = await canvasToBlob(canvas, 'image/png')
    downloadBlob(blob, 'meme.png')
  }, [renderMeme])

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to create a meme" />
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Box>
    )
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <TextField
            label="Top Text" value={topText} onChange={e => setTopText(e.target.value)}
            placeholder="TOP TEXT" size="small" fullWidth
            slotProps={{ htmlInput: { style: { fontWeight: 700, textTransform: 'uppercase' } } }}
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, '&.Mui-focused fieldset': { borderColor: '#e5322d' } }, '& .MuiInputLabel-root.Mui-focused': { color: '#e5322d' } }}
          />

          <TextField
            label="Bottom Text" value={bottomText} onChange={e => setBottomText(e.target.value)}
            placeholder="BOTTOM TEXT" size="small" fullWidth
            slotProps={{ htmlInput: { style: { fontWeight: 700, textTransform: 'uppercase' } } }}
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, '&.Mui-focused fieldset': { borderColor: '#e5322d' } }, '& .MuiInputLabel-root.Mui-focused': { color: '#e5322d' } }}
          />

          <Select
            label="Font"
            value={fontFamily}
            onChange={setFontFamily}
            options={[
              { value: 'Impact', label: 'Impact (Classic)' },
              { value: 'Arial Black', label: 'Arial Black' },
              { value: 'Comic Sans MS', label: 'Comic Sans' },
              { value: 'Courier New', label: 'Courier New' },
            ]}
          />

          <Slider label="Font Size" value={fontSize} onChange={setFontSize} min={20} max={100} suffix="px" />

          <DownloadButton onClick={processAndDownload} label="Download Meme" />
          <Button fullWidth onClick={() => { setFile(null); setImage(null); setTopText(''); setBottomText('') }}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}>
            Change Image
          </Button>
        </Paper>

        <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'grey.200', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, minHeight: 400 }}>
          {previewUrl && <img src={previewUrl} alt="Meme Preview" style={{ maxWidth: '100%', maxHeight: 500, objectFit: 'contain', borderRadius: 8 }} />}
        </Paper>
      </Box>
    </Box>
  )
}


const TEXT_STROKE_WIDTH = 2 // outline width for meme text readability
