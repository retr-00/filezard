// Voice recorder: records the microphone with MediaRecorder, shows a live level meter
// and timer, and keeps the recordings on this page to play, download as recorded, or
// save as WAV. Nothing is uploaded; recordings are lost when the page closes unless
// downloaded. Format choice, names, the meter scale and error wording are in
// src/specs/media/media-audio-record.js.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { keyframes } from '@emotion/react'
import { Box, Paper, Button, Typography, Alert, TextField, MenuItem, FormControlLabel, Switch, IconButton, Tooltip } from '@mui/material'
import MicIcon from '@mui/icons-material/Mic'
import StopIcon from '@mui/icons-material/Stop'
import PauseIcon from '@mui/icons-material/Pause'
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import DownloadIcon from '@mui/icons-material/Download'
import { panelSx, downloadData, SpecNotes } from '../../shells/common'
import { formatBytes } from '../../../specs/util.js'
import { fileStem } from '../../../specs/media/media-audio-common.js'
import {
  pickRecordingType, extensionFor, describeRecordingType, recordingName, clock, levelPercent, blockLevels,
  recordingProblem, microphoneErrorMessage, remuxRecording,
} from '../../../specs/media/media-audio-record.js'
import { decodeAudioFile, encodeAudio } from '../../../specs/media/media-audio-io.js'
import { useWakeLock, useDocumentTitle, useCaptureGate } from '../../utility/hooks'
import { useObjectUrl, primarySx, plainMessage } from './AudioKit'

const NOTES = [
  'Recordings are kept only while this tool is open and are never uploaded. Download the ones you want to keep before you close the page or open another tool.',
  'The format depends on your browser: usually Opus in a WebM file, or AAC in an M4A file in some versions of Safari. Each recording shows its own format. Save as WAV for a file that opens anywhere.',
]

const now = () => performance.now()
const pulse = keyframes`50% { opacity: 0.35; }`

function Meter({ level, peak }) {
  const color = peak > 95 ? '#dc2626' : peak > 80 ? '#f59e0b' : '#16a34a'
  return (
    <Box role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level}
      sx={{ position: 'relative', height: 12, borderRadius: 6, bgcolor: '#e5e7eb', overflow: 'hidden' }}>
      <Box sx={{ position: 'absolute', inset: 0, width: `${level}%`, bgcolor: color, transition: 'width 60ms linear' }} />
      <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: `${peak}%`, width: 2, bgcolor: '#111827', opacity: peak ? 0.6 : 0 }} />
    </Box>
  )
}

export function RecordingCard({ recording, onDelete }) {
  const url = useObjectUrl(recording.blob)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saveWav = async () => {
    setBusy(true)
    setError('')
    try {
      const file = new File([recording.blob], recording.name, { type: recording.blob.type })
      const audio = await decodeAudioFile(file)
      const encoded = await encodeAudio(audio, { format: 'wav', bitDepth: '16' })
      downloadData(new Blob([encoded.data], { type: 'audio/wav' }), `${fileStem(recording.name)}.wav`, 'audio/wav')
    } catch (e) {
      setError(plainMessage(e, 'This recording could not be converted to WAV in this browser. Download it as recorded instead.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" fontWeight={600} noWrap title={recording.name}>{recording.name}</Typography>
          <Typography variant="caption" color="text.secondary">
            {clock(recording.duration)} · {formatBytes(recording.blob.size)} · {describeRecordingType(recording.blob.type)}
          </Typography>
        </Box>
        <Tooltip title="Delete this recording">
          <IconButton aria-label={`Delete ${recording.name}`} onClick={onDelete}><DeleteIcon /></IconButton>
        </Tooltip>
      </Box>
      {url && <audio controls preload="metadata" src={url} style={{ width: '100%' }} aria-label={`Play ${recording.name}`} />}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(recording.blob, recording.name, recording.blob.type)} sx={{ textTransform: 'none' }}>
          Download ({extensionFor(recording.blob.type).toUpperCase()})
        </Button>
        <Button size="small" variant="outlined" startIcon={<DownloadIcon />} disabled={busy} onClick={saveWav} sx={{ textTransform: 'none' }}>
          {busy ? 'Converting…' : 'Download as WAV'}
        </Button>
      </Box>
      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
    </Paper>
  )
}

export default function VoiceRecorderTool() {
  const [status, setStatus] = useState('idle') // idle | starting | recording | paused
  const [error, setError] = useState('')
  const [devices, setDevices] = useState([])
  const [deviceId, setDeviceId] = useState('')
  const [cleanUp, setCleanUp] = useState(true)
  const [elapsed, setElapsed] = useState(0)
  const [meter, setMeter] = useState({ level: 0, peak: 0 })
  const [recordings, setRecordings] = useState([])
  const stream = useRef(null)
  const recorder = useRef(null)
  const chunks = useRef([])
  const audioContext = useRef(null)
  const frame = useRef(0)
  const timing = useRef({ started: 0, pausedTotal: 0, pausedAt: null })
  const counter = useRef(0)
  const stopFallback = useRef(0)
  // Closed when the tool closes: a microphone granted after that is switched off at once.
  const gate = useCaptureGate()
  const active = status === 'recording' || status === 'paused'

  useWakeLock(status === 'recording')
  useDocumentTitle(active ? `${status === 'paused' ? 'Paused' : 'Recording'} ${clock(elapsed)}` : null)

  const elapsedNow = () => {
    const t = timing.current
    const pausedFor = t.pausedTotal + (t.pausedAt !== null ? now() - t.pausedAt : 0)
    return Math.max(0, (now() - t.started - pausedFor) / 1000)
  }

  const stopMeter = () => {
    cancelAnimationFrame(frame.current)
    audioContext.current?.close().catch(() => {})
    audioContext.current = null
    setMeter({ level: 0, peak: 0 })
  }

  const releaseMicrophone = useCallback(() => {
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
  }, [])

  // Stop everything if the page closes mid-recording.
  useEffect(() => () => {
    cancelAnimationFrame(frame.current)
    audioContext.current?.close().catch(() => {})
    clearTimeout(stopFallback.current)
    const r = recorder.current
    if (r && r.state !== 'inactive') { r.onstop = null; try { r.stop() } catch { /* already stopped */ } }
    stream.current?.getTracks().forEach(track => track.stop())
  }, [])

  // The clock and the tab title tick on a timer: it keeps going in a background tab, where
  // animation frames (which drive the meter) stop, and works when there is no meter at all.
  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => setElapsed(elapsedNow()), 250)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // Warn before leaving while recording.
  useEffect(() => {
    if (!active) return undefined
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active])

  const startMeter = (mediaStream) => {
    try {
      const Context = window.AudioContext || window.webkitAudioContext
      if (!Context) return
      const context = new Context()
      audioContext.current = context
      // Made after the microphone prompt, so some browsers start it suspended; the meter needs it running.
      if (context.state === 'suspended') context.resume().catch(() => {})
      const analyser = context.createAnalyser()
      analyser.fftSize = 2048
      context.createMediaStreamSource(mediaStream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      let held = 0
      let heldAt = 0
      const tick = () => {
        analyser.getFloatTimeDomainData(samples)
        const { rms, peak } = blockLevels(samples)
        const peakPercent = levelPercent(peak)
        const t = now()
        if (peakPercent >= held || t - heldAt > 1500) { held = peakPercent; heldAt = t }
        setMeter({ level: levelPercent(rms * Math.SQRT2), peak: held })
        frame.current = requestAnimationFrame(tick)
      }
      frame.current = requestAnimationFrame(tick)
    } catch {
      // The meter is a nice-to-have; recording works without it.
    }
  }

  const finish = (mediaRecorder) => {
    // Once per recording: the stop event and the fallback timer in stop() can both get here.
    if (recorder.current !== mediaRecorder) return
    clearTimeout(stopFallback.current)
    stopFallback.current = 0
    const type = mediaRecorder.mimeType || chunks.current[0]?.type || 'audio/webm'
    const blob = new Blob(chunks.current, { type })
    chunks.current = []
    const duration = elapsedNow()
    stopMeter()
    releaseMicrophone()
    recorder.current = null
    setStatus('idle')
    setElapsed(duration)
    if (!blob.size) {
      setError('Nothing was recorded. Check that the microphone works and is not muted, then try again.')
      return
    }
    const id = ++counter.current
    const recording = { id, name: recordingName(new Date(), extensionFor(type)), blob, duration }
    setRecordings(list => [recording, ...list])
    // Chrome's WebM recordings have no duration; rewrite them so players can show it and seek.
    if (extensionFor(type) === 'webm') {
      remuxRecording(blob, duration).then((fixed) => {
        if (fixed) setRecordings(list => list.map(r => (r.id === id ? { ...r, blob: fixed } : r)))
      })
    }
  }

  const start = async () => {
    setError('')
    const problem = recordingProblem({
      secure: window.isSecureContext !== false,
      hasGetUserMedia: !!navigator.mediaDevices?.getUserMedia,
      hasRecorder: typeof window.MediaRecorder === 'function',
    })
    if (problem) { setError(problem); return }
    setStatus('starting')
    const request = gate.begin()
    try {
      const mediaStream = gate.keep(request, await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: cleanUp,
          noiseSuppression: cleanUp,
          autoGainControl: cleanUp,
        },
      }))
      // The permission prompt can be answered after this tool was closed: keep() has already
      // switched that microphone off, so do not start a recording nobody can stop.
      if (!mediaStream) return
      stream.current = mediaStream
      navigator.mediaDevices.enumerateDevices()
        .then(list => setDevices(list.filter(d => d.kind === 'audioinput' && d.deviceId)))
        .catch(() => {})
      const type = pickRecordingType(t => window.MediaRecorder.isTypeSupported?.(t))
      const mediaRecorder = type ? new window.MediaRecorder(mediaStream, { mimeType: type }) : new window.MediaRecorder(mediaStream)
      chunks.current = []
      mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.current.push(e.data) }
      mediaRecorder.onstop = () => finish(mediaRecorder)
      mediaRecorder.onerror = () => setError('The recording stopped because of an error. Whatever was recorded so far has been kept.')
      recorder.current = mediaRecorder
      timing.current = { started: now(), pausedTotal: 0, pausedAt: null }
      setElapsed(0)
      mediaRecorder.start(1000)
      startMeter(mediaStream)
      setStatus('recording')
    } catch (e) {
      stopMeter()
      releaseMicrophone()
      recorder.current = null
      if (!gate.isCurrent(request)) return
      setStatus('idle')
      setError(microphoneErrorMessage(e))
    }
  }

  const stop = () => {
    const r = recorder.current
    if (!r) return
    if (timing.current.pausedAt !== null) {
      timing.current.pausedTotal += now() - timing.current.pausedAt
      timing.current.pausedAt = null
    }
    if (r.state !== 'inactive') { r.stop(); return }
    // Already stopped: Stop was pressed again, or the microphone went away. The recorder
    // hands over its last piece of audio and its stop event in a later task, and finish()
    // runs then; finishing here would save the recording without that last piece and
    // then save the piece as a second, broken recording. The timer is only for a browser
    // that never sends the event.
    if (!stopFallback.current) stopFallback.current = setTimeout(() => finish(r), 3000)
  }

  const canPause = typeof window !== 'undefined' && typeof window.MediaRecorder === 'function' && typeof window.MediaRecorder.prototype.pause === 'function'
  const togglePause = () => {
    const r = recorder.current
    // Nothing to pause once Stop was pressed (pause() throws on a stopped recorder).
    if (!r || r.state === 'inactive') return
    if (status === 'recording') {
      r.pause()
      timing.current.pausedAt = now()
      setStatus('paused')
    } else if (status === 'paused') {
      r.resume()
      timing.current.pausedTotal += now() - timing.current.pausedAt
      timing.current.pausedAt = null
      setStatus('recording')
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <FiberManualRecordIcon aria-hidden sx={{ color: status === 'recording' ? '#dc2626' : '#9ca3af', animation: status === 'recording' ? `${pulse} 1.2s ease-in-out infinite` : 'none' }} />
          <Typography variant="h4" component="p" fontWeight={700} sx={{ fontVariantNumeric: 'tabular-nums' }} aria-live="off">
            {clock(active ? elapsed : 0)}
          </Typography>
          <Typography variant="body2" color="text.secondary" aria-live="polite">
            {status === 'recording' ? 'Recording' : status === 'paused' ? 'Paused' : status === 'starting' ? 'Waiting for the microphone…' : 'Ready'}
          </Typography>
        </Box>
        <Meter level={active ? meter.level : 0} peak={active ? meter.peak : 0} />

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {!active ? (
            <Button variant="contained" size="large" startIcon={<MicIcon />} onClick={start} disabled={status === 'starting'} sx={{ ...primarySx, fontWeight: 600 }}>
              Start recording
            </Button>
          ) : (
            <>
              <Button variant="contained" size="large" startIcon={<StopIcon />} onClick={stop} sx={{ ...primarySx, fontWeight: 600 }}>Stop</Button>
              {canPause && (
                <Button variant="outlined" size="large" startIcon={status === 'paused' ? <MicIcon /> : <PauseIcon />} onClick={togglePause} sx={{ textTransform: 'none' }}>
                  {status === 'paused' ? 'Resume' : 'Pause'}
                </Button>
              )}
            </>
          )}
        </Box>

        {error && <Alert severity="error" variant="outlined" onClose={() => setError('')}>{error}</Alert>}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2, alignItems: 'start' }}>
          <TextField
            select size="small" fullWidth label="Microphone" value={deviceId} disabled={active}
            onChange={e => setDeviceId(e.target.value)}
            helperText={devices.length ? 'Used from the next recording.' : 'The list appears after you allow the microphone.'}
          >
            <MenuItem value="">Default microphone</MenuItem>
            {devices.map((d, i) => <MenuItem key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</MenuItem>)}
          </TextField>
          <Box>
            <FormControlLabel
              control={<Switch checked={cleanUp} disabled={active} onChange={e => setCleanUp(e.target.checked)} />}
              label={<Typography variant="body2">Voice clean-up</Typography>}
            />
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: -0.5 }}>
              Noise suppression, echo cancellation and automatic level. Turn it off to record music or sounds as they are.
            </Typography>
          </Box>
        </Box>
        <SpecNotes notes={NOTES} />
      </Paper>

      {recordings.length > 0 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography variant="subtitle2" fontWeight={700}>Recordings ({recordings.length})</Typography>
          {recordings.map(r => (
            <RecordingCard key={r.id} recording={r} onDelete={() => setRecordings(list => list.filter(x => x.id !== r.id))} />
          ))}
        </Box>
      )}
    </Box>
  )
}
