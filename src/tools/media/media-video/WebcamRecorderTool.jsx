// Webcam Recorder: record video (and microphone sound) from a camera with
// getUserMedia and MediaRecorder. The camera preview can be mirrored; the recording
// itself is not, so text and gestures read the right way round.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, Typography, TextField, MenuItem, FormControlLabel, Switch } from '@mui/material'
import VideocamIcon from '@mui/icons-material/Videocam'
import VideocamOffIcon from '@mui/icons-material/VideocamOff'
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord'
import StopIcon from '@mui/icons-material/Stop'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import ReplayIcon from '@mui/icons-material/Replay'
import { panelSx, SpecNotes } from '../../shells/common'
import { formatBytes } from '../../../specs/util.js'
import { RESOLUTIONS, videoConstraints } from '../../../specs/utility/camera.js'
import { captureErrorMessage, cameraRecordingUnavailableReason, clockLabel, recordingBaseName } from '../../../specs/media/media-video-recorder.js'
import { useVideoStream, useWakeLock, useCaptureGate } from '../../utility/hooks'
import { useRecorder, BITRATES, QUALITY_CHOICES, FORMAT_CHOICES } from './recording'
import { OutputCard, primarySx, quietSx } from './parts'

export default function WebcamRecorderTool() {
  const rec = useRecorder()
  const [stream, setStream] = useState(null)
  const [devices, setDevices] = useState([])
  const [deviceId, setDeviceId] = useState('')
  const [resolution, setResolution] = useState('1280x720')
  const [withMic, setWithMic] = useState(true)
  const [mirror, setMirror] = useState(true)
  const [quality, setQuality] = useState('high')
  const [format, setFormat] = useState('mp4')
  const [starting, setStarting] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  // Only the newest camera request counts, and none once the tool has closed.
  const gate = useCaptureGate()
  useVideoStream(videoRef, stream)
  const active = rec.phase === 'recording' || rec.phase === 'paused'
  useWakeLock(active)

  const env = typeof window === 'undefined' ? {} : {
    secure: window.isSecureContext !== false,
    hasUserMedia: !!navigator.mediaDevices?.getUserMedia,
    hasRecorder: typeof MediaRecorder !== 'undefined',
  }
  const unavailable = cameraRecordingUnavailableReason(env)

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
  }
  useEffect(() => () => stopTracks(), [])

  const openCamera = async (id = deviceId, res = resolution, mic = withMic) => {
    setCameraError('')
    setStarting(true)
    stopTracks()
    setStream(null)
    const request = gate.begin()
    try {
      // The permission prompt can be answered after this page was left, or after a newer request:
      // keep() then switches that camera off again instead of leaving it running.
      const next = gate.keep(request, await navigator.mediaDevices.getUserMedia({
        video: videoConstraints({ deviceId: id, resolution: res }),
        audio: mic ? { echoCancellation: true, noiseSuppression: true } : false,
      }))
      if (!next) return
      streamRef.current = next
      setStream(next)
      try {
        // Camera names are only available after permission is given.
        const all = await navigator.mediaDevices.enumerateDevices()
        if (gate.isCurrent(request)) setDevices(all.filter(d => d.kind === 'videoinput'))
      } catch { /* the list is optional */ }
    } catch (e) {
      if (gate.isCurrent(request)) setCameraError(captureErrorMessage(e, mic ? 'camera and microphone' : 'camera'))
    } finally {
      if (gate.isCurrent(request)) setStarting(false)
    }
  }

  const closeCamera = () => {
    gate.cancel()
    stopTracks()
    setStream(null)
    setStarting(false)
  }

  const record = () => {
    if (!stream) return
    rec.start(stream, {
      preference: format,
      videoBitsPerSecond: BITRATES[quality],
      name: recordingBaseName('webcam-recording', new Date()),
    })
  }

  const busy = active || rec.phase === 'saving'
  const settingsLocked = busy || starting

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        {unavailable && <Alert severity="warning" variant="outlined">{unavailable}</Alert>}
        <Box sx={{ position: 'relative', borderRadius: 2, overflow: 'hidden', bgcolor: '#111827', aspectRatio: '16 / 9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            aria-label="Camera preview"
            style={{ width: '100%', height: '100%', objectFit: 'contain', transform: mirror ? 'scaleX(-1)' : 'none', display: stream ? 'block' : 'none' }}
          />
          {!stream && (
            <Box sx={{ textAlign: 'center', color: '#e5e7eb', p: 2 }}>
              <VideocamIcon sx={{ fontSize: 48, opacity: 0.7 }} />
              <Typography variant="body2">The camera is off. Press Start camera and allow access when your browser asks.</Typography>
            </Box>
          )}
          {active && (
            <Box role="status" sx={{ position: 'absolute', top: 10, left: 10, display: 'flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.5, borderRadius: 5, bgcolor: 'rgba(0,0,0,0.6)', color: '#fff' }}>
              <FiberManualRecordIcon sx={{ fontSize: 14, color: rec.phase === 'paused' ? '#f59e0b' : '#ef4444' }} />
              <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {rec.phase === 'paused' ? 'Paused' : 'Recording'} {clockLabel(rec.elapsed)} · {formatBytes(rec.bytes)}
              </Typography>
            </Box>
          )}
        </Box>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {!stream && (
            <Button variant="contained" disableElevation startIcon={<VideocamIcon />} onClick={() => openCamera()} disabled={!!unavailable || starting} sx={primarySx}>
              {starting ? 'Starting…' : 'Start camera'}
            </Button>
          )}
          {stream && !active && (
            <>
              <Button variant="contained" disableElevation startIcon={<FiberManualRecordIcon />} onClick={record} disabled={busy} sx={primarySx}>Start recording</Button>
              <Button variant="outlined" startIcon={<VideocamOffIcon />} onClick={closeCamera} disabled={busy} sx={quietSx}>Stop camera</Button>
            </>
          )}
          {active && (
            <>
              <Button variant="contained" disableElevation startIcon={<StopIcon />} onClick={rec.stop} sx={primarySx}>Stop and save</Button>
              {rec.phase === 'recording'
                ? <Button variant="outlined" startIcon={<PauseIcon />} onClick={rec.pause} sx={quietSx}>Pause</Button>
                : <Button variant="outlined" startIcon={<PlayArrowIcon />} onClick={rec.resume} sx={quietSx}>Resume</Button>}
            </>
          )}
        </Box>
        {rec.phase === 'saving' && <Typography variant="body2" color="text.secondary">Saving the recording…</Typography>}
        {cameraError && <Alert severity="error" variant="outlined">{cameraError}</Alert>}
        {rec.error && <Alert severity="error" variant="outlined">{rec.error}</Alert>}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
          {/* The default camera's value is '': displayEmpty shows its name instead of an empty field. */}
          {devices.length > 1 && (
            <TextField
              select
              size="small"
              label="Camera"
              value={deviceId}
              disabled={settingsLocked}
              onChange={(e) => { setDeviceId(e.target.value); if (stream) openCamera(e.target.value) }}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">Default camera</MenuItem>
              {devices.map((d, i) => <MenuItem key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</MenuItem>)}
            </TextField>
          )}
          <TextField select size="small" label="Resolution" value={resolution} disabled={settingsLocked} onChange={(e) => { setResolution(e.target.value); if (stream) openCamera(deviceId, e.target.value) }} helperText="The camera uses the closest size it supports.">
            {RESOLUTIONS.map(r => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Quality" value={quality} onChange={e => setQuality(e.target.value)} disabled={settingsLocked}>
            {QUALITY_CHOICES.map(q => <MenuItem key={q.value} value={q.value}>{q.label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Save as" value={format} onChange={e => setFormat(e.target.value)} disabled={settingsLocked}>
            {FORMAT_CHOICES.map(f => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
          </TextField>
          <FormControlLabel
            control={<Switch checked={withMic} disabled={settingsLocked} onChange={(e) => { setWithMic(e.target.checked); if (stream) openCamera(deviceId, resolution, e.target.checked) }} />}
            label={<Typography variant="body2">Record sound from the microphone</Typography>}
          />
          <FormControlLabel control={<Switch checked={mirror} onChange={e => setMirror(e.target.checked)} />} label={<Typography variant="body2">Mirror the preview</Typography>} />
        </Box>
        <SpecNotes notes={[
          'Mirroring changes only the preview; the recording shows you as others see you.',
          'The recording is kept in this page’s memory until you save it, and is never uploaded. The screen is kept awake while recording where the browser allows it.',
        ]} />
      </Paper>

      {rec.result && (
        <>
          <OutputCard
            output={rec.result}
            title="Your recording"
            stats={[{ label: 'Length', value: clockLabel(rec.elapsed) }]}
            note={rec.result.tidied ? undefined : 'The recording is saved as the browser made it. It plays normally, but some players may not show its length or let you skip ahead.'}
          />
          <Button variant="outlined" startIcon={<ReplayIcon />} onClick={rec.discard} sx={{ ...quietSx, alignSelf: 'flex-start' }}>Record another</Button>
        </>
      )}
    </Box>
  )
}
