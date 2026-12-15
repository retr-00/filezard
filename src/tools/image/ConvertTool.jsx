// Convert Format: one picture to PNG, JPG, WebP, GIF or BMP. PNG, JPG and WebP come from the
// browser's canvas; a canvas cannot make GIF or BMP (it quietly returns a PNG), so those are
// written by gifenc and a BMP encoder (src/specs/image/image-make-still.js). The download is
// named after the format the file really has, and the page says when the browser fell back.
import React, { useState, useCallback, useEffect, useRef } from 'react'
import { Paper, Box, Button, Typography, Chip, Alert } from '@mui/material'
import UploadZone, { DownloadButton, Select } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'
import { SpecNotes } from '../shells/common'
import { STILL_FORMATS, stillFormatNotes, canvasResult, gifStillProblem, encodeGif, encodeBmp } from '../../specs/image/image-make-still.js'

const JPEG_QUALITY = 0.92 // balances file size and fidelity
const OPTIONS = STILL_FORMATS.map(f => ({ value: f.value, label: f.label }))
// Lets React paint "Converting…" before a GIF's colours are chosen on this thread.
const nextFrame = () => new Promise(resolve => setTimeout(resolve, 0))

/** The picture in `format`: { blob, ext, label, note } or { error }. */
async function convertImage(image, format) {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: !format.canvas })
  if (!ctx) return { error: 'This picture is too large for your browser to convert.' }
  // JPG and BMP have no transparency: see-through areas become white, not black.
  if (format.opaque) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.drawImage(image, 0, 0)
  if (format.canvas) {
    const blob = await canvasToBlob(canvas, format.mime, JPEG_QUALITY)
    if (!blob) return { error: 'Your browser could not save this picture. It may be too large; try a smaller one.' }
    const real = canvasResult(format.mime, blob.type)
    return { blob, ext: real.ext, label: real.label, note: real.note }
  }
  if (format.value === 'gif') {
    const problem = gifStillProblem(canvas.width, canvas.height)
    if (problem) return { error: problem }
  }
  await nextFrame()
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const bytes = format.value === 'gif' ? encodeGif(data, canvas.width, canvas.height) : encodeBmp(data, canvas.width, canvas.height)
  return { blob: new Blob([bytes], { type: format.mime }), ext: format.ext, label: format.label, note: '' }
}

export default function ConvertTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null)
  const [targetFormat, setTargetFormat] = useState('png')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sourceUrl, setSourceUrl] = useState(null)
  const [resultUrl, setResultUrl] = useState(null)
  const job = useRef(0)

  // Object URLs hold the pictures in memory until they are revoked.
  useEffect(() => () => { if (sourceUrl) URL.revokeObjectURL(sourceUrl) }, [sourceUrl])
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl) }, [resultUrl])

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setError('')
    setResult(null)
    setResultUrl(null)
    try {
      const img = await loadImage(f)
      setFile(f)
      setImage(img)
      setSourceUrl(URL.createObjectURL(f))
    } catch {
      setFile(null)
      setImage(null)
      setError('This picture could not be opened in your browser. Try a JPG, PNG, WebP, GIF or BMP file.')
    }
  }, [])

  useEffect(() => {
    if (!image) return undefined
    const format = STILL_FORMATS.find(f => f.value === targetFormat) || STILL_FORMATS[0]
    const id = ++job.current
    setBusy(true)
    setError('')
    setResult(null)
    setResultUrl(null)
    convertImage(image, format)
      .catch(() => ({ error: 'This picture could not be converted in your browser. It may be too large; try a smaller one.' }))
      .then((out) => {
        if (id !== job.current) return
        setBusy(false)
        if (out.error) {
          setResult(null)
          setResultUrl(null)
          setError(out.error)
          return
        }
        setResult(out)
        setResultUrl(URL.createObjectURL(out.blob))
      })
    return undefined
  }, [image, targetFormat])

  const download = useCallback(() => {
    if (!result || !file) return
    const name = file.name.replace(/\.[^.]+$/, '') || 'image'
    downloadBlob(result.blob, `${name}.${result.ext}`)
  }, [result, file])

  const reset = () => {
    job.current += 1
    setFile(null)
    setImage(null)
    setResult(null)
    setResultUrl(null)
    setSourceUrl(null)
    setError('')
    setBusy(false)
  }

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to convert" />
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Box>
    )
  }

  const srcExt = file.name.includes('.') ? file.name.split('.').pop().toUpperCase() : 'IMAGE'
  const shownLabel = result ? result.label : (STILL_FORMATS.find(f => f.value === targetFormat)?.label || targetFormat.toUpperCase())

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#f9fafb', textAlign: 'center' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
              <Chip label={srcExt} size="small" sx={{ bgcolor: '#fef2f2', color: '#e5322d', fontWeight: 700 }} />
              <Typography color="text.secondary">→</Typography>
              <Chip label={shownLabel.toUpperCase()} size="small" sx={{ bgcolor: '#fef2f2', color: '#e5322d', fontWeight: 700 }} />
            </Box>
          </Paper>

          <Select label="Convert To" value={targetFormat} onChange={setTargetFormat} options={OPTIONS} />

          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#f9fafb', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Original</Typography>
              <Typography variant="caption" fontFamily="monospace">{(file.size / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Converted</Typography>
              <Typography variant="caption" fontFamily="monospace" color="#e5322d">
                {busy ? 'Converting…' : result ? `${(result.blob.size / 1024).toFixed(1)} KB` : '—'}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Dimensions</Typography>
              <Typography variant="caption" fontFamily="monospace">{image?.naturalWidth} × {image?.naturalHeight}</Typography>
            </Box>
          </Paper>

          {error && <Alert severity="error" variant="outlined">{error}</Alert>}
          {result?.note && <Alert severity="info" variant="outlined">{result.note}</Alert>}

          <DownloadButton onClick={download} disabled={busy || !result} label={`Download as ${shownLabel}`} />
          <SpecNotes notes={[...stillFormatNotes(targetFormat), 'An animated GIF becomes a still picture of its first frame. The picture is converted on this device and never uploaded.']} />
          <Button
            fullWidth
            onClick={reset}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}
          >
            Change Image
          </Button>
        </Paper>

        <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid', borderColor: 'grey.200', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, minHeight: 400 }}>
          {(resultUrl || sourceUrl) && <img src={resultUrl || sourceUrl} alt="Preview of the converted picture" style={{ maxWidth: '100%', maxHeight: 500, objectFit: 'contain', borderRadius: 8 }} />}
        </Paper>
      </Box>
    </Box>
  )
}
