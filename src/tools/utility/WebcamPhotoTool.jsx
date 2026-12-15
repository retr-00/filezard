// Webcam photo: take pictures with the camera, with an optional self-timer, mirror
// and filters, then download them one by one or as a ZIP. Photos are drawn on a
// canvas in this page; nothing is uploaded.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, TextField, MenuItem, FormControlLabel, Switch, Alert, IconButton, Tooltip } from '@mui/material'
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera'
import VideocamIcon from '@mui/icons-material/Videocam'
import VideocamOffIcon from '@mui/icons-material/VideocamOff'
import DownloadIcon from '@mui/icons-material/Download'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import { panelSx, downloadData } from '../shells/common'
import { PHOTO_FILTERS, RESOLUTIONS, applyPhotoFilter, photoFilename, videoConstraints } from '../../specs/utility/camera.js'
import { useCameraStream, useVideoStream } from './hooks'

const TIMERS = [{ value: 0, label: 'Off' }, { value: 3, label: '3 seconds' }, { value: 5, label: '5 seconds' }, { value: 10, label: '10 seconds' }]
const FORMATS = [{ value: 'image/png', label: 'PNG (best quality)', ext: 'png' }, { value: 'image/jpeg', label: 'JPEG (smaller file)', ext: 'jpg' }]
const primarySx = { textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }

export default function WebcamPhotoTool() {
  const camera = useCameraStream()
  const videoRef = useRef(null)
  const [deviceId, setDeviceId] = useState('')
  const [resolution, setResolution] = useState('1280x720')
  const [mirror, setMirror] = useState(true)
  const [filter, setFilter] = useState('none')
  const [delay, setDelay] = useState(0)
  const [format, setFormat] = useState('image/png')
  const [countdown, setCountdown] = useState(null)
  const [flash, setFlash] = useState(false)
  const [photos, setPhotos] = useState([])
  const [message, setMessage] = useState('')
  const countdownTimer = useRef(null)
  const photoCount = useRef(0)
  const photosRef = useRef(photos)
  photosRef.current = photos
  // The self-timer fires later; it must use the settings chosen by then.
  const look = useRef({ mirror, filter, format })
  look.current = { mirror, filter, format }

  useVideoStream(videoRef, camera.stream)

  // Free photo memory when the page closes.
  useEffect(() => () => {
    clearInterval(countdownTimer.current)
    photosRef.current.forEach(p => URL.revokeObjectURL(p.url))
  }, [])

  const startCamera = (id = deviceId, res = resolution) => camera.start(videoConstraints({ deviceId: id, resolution: res }))

  const snap = () => {
    const { mirror, filter, format } = look.current
    const video = videoRef.current
    if (!video || !video.videoWidth) { setMessage('The camera is not ready yet. Wait a moment and try again.'); return }
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1) }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    if (filter !== 'none') {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
      applyPhotoFilter(pixels, filter)
      ctx.putImageData(pixels, 0, 0)
    }
    const type = FORMATS.find(f => f.value === format)
    canvas.toBlob(blob => {
      if (!blob) { setMessage('The photo could not be saved in this format. Try PNG.'); return }
      const taken = new Date()
      const photo = { id: ++photoCount.current, url: URL.createObjectURL(blob), blob, taken, width: canvas.width, height: canvas.height }
      // The name is picked from the up-to-date list, so quick shots in the same second never share a
      // name (the ZIP would keep only one of them).
      setPhotos(prev => {
        const used = new Set(prev.map(p => p.name))
        let counter = 0
        while (used.has(photoFilename(taken, type.ext, counter))) counter++
        return [{ ...photo, name: photoFilename(taken, type.ext, counter) }, ...prev]
      })
    }, format, 0.92)
    setFlash(true)
    setTimeout(() => setFlash(false), 180)
  }

  const takePhoto = () => {
    setMessage('')
    if (countdown !== null) return
    if (!delay) { snap(); return }
    let left = delay
    setCountdown(left)
    countdownTimer.current = setInterval(() => {
      left -= 1
      if (left <= 0) {
        clearInterval(countdownTimer.current)
        setCountdown(null)
        snap()
      } else setCountdown(left)
    }, 1000)
  }

  const removePhoto = id => setPhotos(prev => {
    const gone = prev.find(p => p.id === id)
    if (gone) URL.revokeObjectURL(gone.url)
    return prev.filter(p => p.id !== id)
  })

  const downloadAll = async () => {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    for (const p of photos) zip.file(p.name, p.blob)
    downloadData(await zip.generateAsync({ type: 'blob' }), 'webcam-photos.zip', 'application/zip')
  }

  const css = PHOTO_FILTERS.find(f => f.value === filter)?.css || 'none'
  const on = !!camera.stream

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ position: 'relative', borderRadius: 2, overflow: 'hidden', bgcolor: '#111827', aspectRatio: '16 / 9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            aria-label="Camera preview"
            style={{ width: '100%', height: '100%', objectFit: 'contain', transform: mirror ? 'scaleX(-1)' : 'none', filter: css, display: on ? 'block' : 'none' }}
          />
          {!on && (
            <Box sx={{ textAlign: 'center', color: '#e5e7eb', p: 2 }}>
              <VideocamIcon sx={{ fontSize: 48, opacity: 0.7 }} />
              <Typography variant="body2">The camera is off. Press Start camera and allow access when your browser asks.</Typography>
            </Box>
          )}
          {countdown !== null && (
            <Typography role="status" sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: { xs: '5rem', sm: '8rem' }, fontWeight: 800, color: '#fff', textShadow: '0 2px 12px rgba(0,0,0,0.6)' }}>
              {countdown}
            </Typography>
          )}
          <Box sx={{ position: 'absolute', inset: 0, bgcolor: '#fff', opacity: flash ? 0.85 : 0, transition: 'opacity 180ms', pointerEvents: 'none' }} />
        </Box>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {on ? (
            <>
              <Button variant="contained" startIcon={<PhotoCameraIcon />} onClick={takePhoto} disabled={countdown !== null} sx={primarySx}>
                {countdown !== null ? 'Get ready…' : 'Take photo'}
              </Button>
              <Button variant="outlined" startIcon={<VideocamOffIcon />} onClick={() => { clearInterval(countdownTimer.current); setCountdown(null); camera.stop() }} sx={{ textTransform: 'none' }}>Stop camera</Button>
            </>
          ) : (
            <Button variant="contained" startIcon={<VideocamIcon />} onClick={() => startCamera()} disabled={camera.starting} sx={primarySx}>
              {camera.starting ? 'Starting…' : 'Start camera'}
            </Button>
          )}
        </Box>
        {camera.error && <Alert severity="error" variant="outlined">{camera.error}</Alert>}
        {message && <Alert severity="warning" variant="outlined" onClose={() => setMessage('')}>{message}</Alert>}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
          {camera.devices.length > 1 && (
            <TextField select label="Camera" size="small" value={deviceId} onChange={e => { setDeviceId(e.target.value); if (on) startCamera(e.target.value) }}>
              <MenuItem value="">Default camera</MenuItem>
              {camera.devices.map((d, i) => <MenuItem key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</MenuItem>)}
            </TextField>
          )}
          <TextField select label="Resolution" size="small" value={resolution} onChange={e => { setResolution(e.target.value); if (on) startCamera(deviceId, e.target.value) }} helperText="The camera uses the closest size it supports.">
            {RESOLUTIONS.map(r => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
          </TextField>
          <TextField select label="Filter" size="small" value={filter} onChange={e => setFilter(e.target.value)}>
            {PHOTO_FILTERS.map(f => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
          </TextField>
          <TextField select label="Self-timer" size="small" value={delay} onChange={e => setDelay(Number(e.target.value))}>
            {TIMERS.map(t => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
          </TextField>
          <TextField select label="Save as" size="small" value={format} onChange={e => setFormat(e.target.value)}>
            {FORMATS.map(f => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
          </TextField>
          <FormControlLabel control={<Switch checked={mirror} onChange={e => setMirror(e.target.checked)} />} label="Mirror image (turn off to keep text readable)" />
        </Box>
      </Paper>

      {photos.length > 0 && (
        <Paper variant="outlined" sx={panelSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
            <Typography fontWeight={700}>{photos.length} photo{photos.length === 1 ? '' : 's'}</Typography>
            <Box sx={{ display: 'flex', gap: 1 }}>
              {photos.length > 1 && <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={downloadAll} sx={{ textTransform: 'none' }}>Download all (ZIP)</Button>}
              <Button size="small" color="inherit" onClick={() => { photos.forEach(p => URL.revokeObjectURL(p.url)); setPhotos([]) }} sx={{ textTransform: 'none' }}>Clear all</Button>
            </Box>
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
            {photos.map(p => (
              <Box key={p.id} sx={{ border: '1px solid #eee', borderRadius: 2, overflow: 'hidden', bgcolor: '#fff' }}>
                <Box component="img" src={p.url} alt={`Photo taken at ${p.taken.toLocaleTimeString()}`} sx={{ width: '100%', display: 'block', aspectRatio: `${p.width} / ${p.height}`, objectFit: 'cover' }} />
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.5 }}>
                  <Typography variant="caption" color="text.secondary">{p.width} × {p.height}</Typography>
                  <Box>
                    <Tooltip title="Download"><IconButton size="small" aria-label={`Download ${p.name}`} onClick={() => downloadData(p.blob, p.name, p.blob.type)}><DownloadIcon fontSize="small" /></IconButton></Tooltip>
                    <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete ${p.name}`} onClick={() => removePhoto(p.id)}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                  </Box>
                </Box>
              </Box>
            ))}
          </Box>
          <Typography variant="caption" color="text.secondary">Photos stay in this page until you download them; they are gone when you leave or reload.</Typography>
        </Paper>
      )}
    </Box>
  )
}
