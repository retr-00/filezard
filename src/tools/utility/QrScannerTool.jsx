// QR code scanner: read QR codes from the camera or from a photo or screenshot.
// Uses the browser's built-in BarcodeDetector where it reads QR codes, and the jsQR
// decoder everywhere else (or if the built-in one fails). Scanned text is treated as
// untrusted: it is shown as text, and only http(s) links get an "Open link" button.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, TextField, MenuItem, Alert, ToggleButtonGroup, ToggleButton, IconButton, Tooltip, FormControlLabel, Switch } from '@mui/material'
import VideocamIcon from '@mui/icons-material/Videocam'
import VideocamOffIcon from '@mui/icons-material/VideocamOff'
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'
import UploadZone from '../../components/UploadZone'
import { panelSx, CopyButton, CopyIconButton } from '../shells/common'
import { parseScan, scanSizes } from '../../specs/utility/qr-scan.js'
import { videoConstraints } from '../../specs/utility/camera.js'
import { useCameraStream, useVideoStream, useAudioContext, scheduleBeep } from './hooks'

// jsqr is CommonJS; the bundler and Node expose its default export differently.
let jsqrLoad = null
function loadJsQR() {
  jsqrLoad ||= import('jsqr').then(m => (typeof m.default === 'function' ? m.default : m.default?.default || m.jsQR))
  return jsqrLoad
}

/** The built-in detector if this browser has one that reads QR codes, else null. */
async function nativeDetector() {
  try {
    if (typeof window.BarcodeDetector !== 'function') return null
    const formats = await window.BarcodeDetector.getSupportedFormats()
    return formats.includes('qr_code') ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null
  } catch {
    return null
  }
}

/** A drawable image (ImageBitmap or <img>) with its size, from a file. */
async function loadImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close?.() }
    } catch { /* fall back to <img> (some formats, older Safari) */ }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('unreadable'))
      el.src = url
    })
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) }
  } catch {
    URL.revokeObjectURL(url)
    return null
  }
}

function SecretValue({ value }) {
  const [shown, setShown] = useState(false)
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
      <span style={{ fontFamily: 'ui-monospace, Menlo, Consolas, monospace' }}>{shown ? value : '•'.repeat(Math.min(12, value.length))}</span>
      <Tooltip title={shown ? 'Hide' : 'Show'}>
        <IconButton size="small" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(s => !s)}>
          {shown ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
        </IconButton>
      </Tooltip>
    </Box>
  )
}

export default function QrScannerTool() {
  const camera = useCameraStream()
  const getAudio = useAudioContext()
  const videoRef = useRef(null)
  const detector = useRef(undefined)
  const [engine, setEngine] = useState('')
  const [mode, setMode] = useState('camera')
  const [deviceId, setDeviceId] = useState('')
  const [scanning, setScanning] = useState(false)
  const [beep, setBeep] = useState(true)
  const beepRef = useRef(beep)
  beepRef.current = beep
  const [result, setResult] = useState(null)
  const [history, setHistory] = useState([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(null)

  useVideoStream(videoRef, camera.stream)

  // Find out once which decoder this browser will use.
  useEffect(() => {
    let alive = true
    nativeDetector().then(d => {
      if (!alive) return
      detector.current = d
      setEngine(d ? 'native' : 'jsqr')
    })
    return () => { alive = false }
  }, [])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const found = (text, source) => {
    const parsed = parseScan(text)
    const entry = { text, parsed, source, at: new Date() }
    setResult(entry)
    setHistory(prev => [entry, ...prev.filter(h => h.text !== text)].slice(0, 10))
    if (beepRef.current) {
      try { const ctx = getAudio(); scheduleBeep(ctx, ctx.currentTime, { frequency: 1200, duration: 0.09, volume: 0.25 }) } catch { /* no sound */ }
    }
    // Vibration needs an earlier tap or click on the page (dropping a file is not one); Chrome logs an error otherwise.
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(60)
  }

  // Camera loop: one frame every ~150 ms until a code is found.
  useEffect(() => {
    if (mode !== 'camera' || !camera.stream || !scanning) return undefined
    let stopped = false
    let timer = 0
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const tick = async () => {
      if (stopped) return
      const video = videoRef.current
      let text = null
      if (video && video.readyState >= 2 && video.videoWidth) {
        if (detector.current) {
          try {
            const codes = await detector.current.detect(video)
            text = codes[0]?.rawValue ?? null
          } catch {
            detector.current = null
            setEngine('jsqr')
          }
        }
        if (text === null && !detector.current) {
          const jsQR = await loadJsQR()
          const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const frame = ctx.getImageData(0, 0, canvas.width, canvas.height)
          text = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' })?.data ?? null
        }
      }
      if (stopped) return
      if (text) {
        setScanning(false)
        found(text, 'camera')
        return
      }
      timer = setTimeout(tick, 150)
    }
    tick()
    return () => { stopped = true; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, camera.stream, scanning])

  const startCamera = async (id = deviceId) => {
    setMessage('')
    try { getAudio() } catch { /* sound is optional */ }
    const stream = await camera.start(videoConstraints({ deviceId: id, resolution: '1280x720', facingMode: 'environment' }))
    if (stream) setScanning(true)
  }

  const stopCamera = () => { setScanning(false); camera.stop() }

  const chooseMode = next => {
    if (!next || next === mode) return
    if (next === 'image') stopCamera()
    setMode(next)
    setMessage('')
  }

  const scanFile = async file => {
    if (!file) return
    if (!file.type.startsWith('image/')) { setMessage('That file is not an image. Choose a photo or screenshot of the QR code.'); return }
    setBusy(true)
    setMessage('')
    setPreview(URL.createObjectURL(file))
    const image = await loadImage(file)
    if (!image) { setBusy(false); setMessage('This image could not be opened. Try a PNG or JPEG file.'); return }
    try {
      let text = null
      if (detector.current) {
        try { text = (await detector.current.detect(image.source))[0]?.rawValue ?? null } catch { /* try jsQR */ }
      }
      if (!text) {
        const jsQR = await loadJsQR()
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        for (const size of scanSizes(image.width, image.height)) {
          canvas.width = size.width
          canvas.height = size.height
          ctx.drawImage(image.source, 0, 0, size.width, size.height)
          const pixels = ctx.getImageData(0, 0, size.width, size.height)
          text = jsQR(pixels.data, size.width, size.height, { inversionAttempts: 'attemptBoth' })?.data || null
          if (text) break
        }
      }
      if (text) found(text, 'image')
      else setMessage('No QR code was found in this image. Use a sharp, well-lit picture where the whole code is visible, including its blank border.')
    } finally {
      image.done()
      setBusy(false)
    }
  }

  // Paste a screenshot with Ctrl+V / Cmd+V on the image tab.
  useEffect(() => {
    if (mode !== 'image') return undefined
    const onPaste = e => {
      const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'))
      if (file) { e.preventDefault(); scanFile(file) }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  const on = !!camera.stream
  const link = result?.parsed.link
  let host = ''
  try { host = link ? new URL(link).host : '' } catch { host = '' }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <ToggleButtonGroup value={mode} exclusive size="small" onChange={(_, v) => chooseMode(v)} aria-label="Scan with" sx={{ alignSelf: 'flex-start' }}>
          <ToggleButton value="camera" sx={{ textTransform: 'none' }}>Camera</ToggleButton>
          <ToggleButton value="image" sx={{ textTransform: 'none' }}>Photo or screenshot</ToggleButton>
        </ToggleButtonGroup>

        {mode === 'camera' ? (
          <>
            <Box sx={{ position: 'relative', borderRadius: 2, overflow: 'hidden', bgcolor: '#111827', aspectRatio: '4 / 3', maxHeight: 480, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <video ref={videoRef} autoPlay playsInline muted aria-label="Camera preview" style={{ width: '100%', height: '100%', objectFit: 'cover', display: on ? 'block' : 'none' }} />
              {on && scanning && (
                <Box aria-hidden="true" sx={{ position: 'absolute', width: '60%', aspectRatio: '1', border: '3px solid rgba(255,255,255,0.85)', borderRadius: 3, boxShadow: '0 0 0 9999px rgba(0,0,0,0.25)' }} />
              )}
              {!on && (
                <Box sx={{ textAlign: 'center', color: '#e5e7eb', p: 2 }}>
                  <QrCodeScannerIcon sx={{ fontSize: 48, opacity: 0.7 }} />
                  <Typography variant="body2">Press Start camera, allow access, and point the camera at a QR code.</Typography>
                </Box>
              )}
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              {on ? (
                <>
                  {!scanning && <Button variant="contained" startIcon={<QrCodeScannerIcon />} onClick={() => setScanning(true)} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>Scan again</Button>}
                  <Button variant="outlined" startIcon={<VideocamOffIcon />} onClick={stopCamera} sx={{ textTransform: 'none' }}>Stop camera</Button>
                  {scanning && <Typography variant="body2" color="text.secondary" role="status">Looking for a QR code…</Typography>}
                </>
              ) : (
                <Button variant="contained" startIcon={<VideocamIcon />} onClick={() => startCamera()} disabled={camera.starting} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>
                  {camera.starting ? 'Starting…' : 'Start camera'}
                </Button>
              )}
            </Box>
            {camera.devices.length > 1 && (
              <TextField select label="Camera" size="small" value={deviceId} onChange={e => { setDeviceId(e.target.value); if (on) startCamera(e.target.value) }} sx={{ maxWidth: 360 }}>
                <MenuItem value="">Rear camera (default)</MenuItem>
                {camera.devices.map((d, i) => <MenuItem key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</MenuItem>)}
              </TextField>
            )}
            {camera.error && <Alert severity="error" variant="outlined">{camera.error}</Alert>}
          </>
        ) : (
          <>
            <UploadZone accept="image/*" onFiles={files => scanFile(files[0])} label="Drop a photo or screenshot of a QR code, or click to choose" />
            <Typography variant="caption" color="text.secondary">You can also paste a screenshot here with Ctrl+V (Cmd+V on a Mac).</Typography>
            {busy && <Typography variant="body2" color="text.secondary" role="status">Reading the image…</Typography>}
            {preview && <Box component="img" src={preview} alt="The image being scanned" sx={{ maxWidth: '100%', maxHeight: 240, objectFit: 'contain', alignSelf: 'flex-start', borderRadius: 1, border: '1px solid #eee' }} />}
          </>
        )}
        {message && <Alert severity="warning" variant="outlined">{message}</Alert>}
        <FormControlLabel control={<Switch checked={beep} onChange={e => setBeep(e.target.checked)} />} label="Beep when a code is found" />
        <Typography variant="caption" color="text.secondary">
          {engine === 'native' ? 'Reading with your browser’s built-in QR detector.' : engine === 'jsqr' ? 'Reading with the jsQR decoder in this page.' : ''} Images and camera frames never leave your device.
        </Typography>
      </Paper>

      {result && (
        <Paper variant="outlined" sx={panelSx} aria-live="polite">
          <Typography variant="h6" component="h2" fontWeight={700}>{result.parsed.title}</Typography>
          {result.parsed.fields.length > 0 && (
            <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'max-content 1fr' }, columnGap: 2, rowGap: 0.5, alignItems: 'center' }}>
              {result.parsed.fields.map((f, i) => (
                <React.Fragment key={`${f.label}-${i}`}>
                  <Typography component="dt" variant="body2" color="text.secondary">{f.label}</Typography>
                  <Box component="dd" sx={{ m: 0, display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, wordBreak: 'break-word' }}>
                    {f.secret ? <SecretValue value={f.value} /> : <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{f.value}</Typography>}
                    <CopyIconButton text={f.value} title={`Copy ${f.label.toLowerCase()}`} />
                  </Box>
                </React.Fragment>
              ))}
            </Box>
          )}
          {link && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <Button component="a" href={link} target="_blank" rel="noopener noreferrer" variant="contained" startIcon={<OpenInNewIcon />} sx={{ alignSelf: 'flex-start', textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>
                Open {host}
              </Button>
              <Typography variant="caption" color="text.secondary">Check the address before you open it: QR codes can lead to fake or harmful websites.</Typography>
            </Box>
          )}
          <TextField label="Full text in the code" value={result.text} multiline minRows={2} maxRows={10} fullWidth slotProps={{ htmlInput: { readOnly: true, spellCheck: false } }} />
          <CopyButton text={result.text} label="Copy text" />
        </Paper>
      )}

      {history.length > 1 && (
        <Paper variant="outlined" sx={panelSx}>
          <Typography variant="subtitle2" fontWeight={700}>Scanned this visit</Typography>
          {history.map((h, i) => (
            <Button key={`${h.at.getTime()}-${i}`} onClick={() => setResult(h)} color="inherit" sx={{ justifyContent: 'flex-start', textTransform: 'none', textAlign: 'left' }}>
              <Typography variant="body2" noWrap sx={{ minWidth: 0 }}>
                <strong>{h.parsed.title}</strong> · {h.at.toLocaleTimeString()} · {h.text.slice(0, 60)}
              </Typography>
            </Button>
          ))}
        </Paper>
      )}
    </Box>
  )
}
