// Screen Recorder: record a screen, window or browser tab, with its sound and/or your
// microphone, using the browser's screen sharing (getDisplayMedia) and MediaRecorder.
// The recording stays in this page until you save it.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, Typography, TextField, MenuItem, FormControlLabel, Switch } from '@mui/material'
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord'
import StopIcon from '@mui/icons-material/Stop'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import ReplayIcon from '@mui/icons-material/Replay'
import { panelSx, SpecNotes } from '../../shells/common'
import { formatBytes } from '../../../specs/util.js'
import { captureErrorMessage, clockLabel, recordingBaseName, screenUnavailableReason } from '../../../specs/media/media-video-recorder.js'
import { useVideoStream } from '../../utility/hooks'
import { useRecorder, BITRATES, QUALITY_CHOICES, FORMAT_CHOICES } from './recording'
import { OutputCard, primarySx, quietSx } from './parts'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export default function ScreenRecorderTool() {
  const rec = useRecorder()
  const [tabAudio, setTabAudio] = useState(true)
  const [mic, setMic] = useState(false)
  const [quality, setQuality] = useState('high')
  const [fps, setFps] = useState(30)
  const [format, setFormat] = useState('mp4')
  const [useCountdown, setUseCountdown] = useState(true)
  const [countdown, setCountdown] = useState(null)
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState(null)
  const previewRef = useRef(null)
  const cancelled = useRef(false)
  useVideoStream(previewRef, preview)

  const env = typeof window === 'undefined' ? {} : {
    secure: window.isSecureContext !== false,
    hasDisplayMedia: !!navigator.mediaDevices?.getDisplayMedia,
    hasRecorder: typeof MediaRecorder !== 'undefined',
  }
  const unavailable = screenUnavailableReason(env)

  useEffect(() => () => { cancelled.current = true }, [])

  const begin = async () => {
    rec.setError('')
    setNotice('')
    setStarting(true)
    cancelled.current = false
    let display = null
    let micStream = null
    let audioContext = null
    const stopAll = () => {
      display?.getTracks().forEach(t => t.stop())
      micStream?.getTracks().forEach(t => t.stop())
      audioContext?.close().catch(() => {})
      setPreview(null)
    }
    try {
      try {
        display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: fps } }, audio: tabAudio })
      } catch (e) {
        rec.setError(captureErrorMessage(e, 'screen'))
        return
      }
      // The browser's picker can stay open after this page is left; do not keep sharing then.
      if (cancelled.current) { stopAll(); return }
      if (mic) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        } catch (e) {
          stopAll()
          rec.setError(captureErrorMessage(e, 'microphone'))
          return
        }
        if (cancelled.current) { stopAll(); return }
      }
      const screenTrack = display.getVideoTracks()[0]
      const sounds = [...display.getAudioTracks(), ...(micStream?.getAudioTracks() || [])]
      const tracks = [screenTrack]
      if (sounds.length > 1) {
        // MediaRecorder records one sound track, so screen sound and microphone are mixed.
        audioContext = new (window.AudioContext || window.webkitAudioContext)()
        // Created after awaits, so the browser may start it suspended; a suspended mix records silence.
        audioContext.resume().catch(() => {})
        const mix = audioContext.createMediaStreamDestination()
        for (const track of sounds) audioContext.createMediaStreamSource(new MediaStream([track])).connect(mix)
        tracks.push(...mix.stream.getAudioTracks())
      } else {
        tracks.push(...sounds)
      }
      if (tabAudio && !display.getAudioTracks().length) {
        setNotice('No sound came with the screen. To include it, choose a browser tab and tick “Share tab audio” (or “Share system audio” on Windows) when your browser asks.')
      }
      setPreview(display)
      if (useCountdown) {
        for (let n = 3; n > 0; n--) {
          setCountdown(n)
          await sleep(1000)
          if (cancelled.current || screenTrack.readyState === 'ended') {
            setCountdown(null)
            stopAll()
            return
          }
        }
        setCountdown(null)
      }
      // Stopping from the browser's own "Stop sharing" bar ends the recording too.
      screenTrack.addEventListener('ended', () => rec.stop())
      // On failure start() shows the error and calls stopAll itself.
      rec.start(new MediaStream(tracks), {
        preference: format,
        videoBitsPerSecond: BITRATES[quality],
        name: recordingBaseName('screen-recording', new Date()),
        onCleanup: stopAll,
      })
    } catch {
      stopAll()
      rec.setError('Recording could not start in this browser. Try an up-to-date Chrome, Edge or Firefox on a computer.')
    } finally {
      setStarting(false)
    }
  }

  const active = rec.phase === 'recording' || rec.phase === 'paused'
  const busy = active || starting || countdown !== null || rec.phase === 'saving'

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        {unavailable && <Alert severity="warning" variant="outlined">{unavailable}</Alert>}
        <Box sx={{ position: 'relative', borderRadius: 2, overflow: 'hidden', bgcolor: '#111827', aspectRatio: '16 / 9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <video ref={previewRef} autoPlay playsInline muted aria-label="What is being recorded" style={{ width: '100%', height: '100%', objectFit: 'contain', display: preview ? 'block' : 'none' }} />
          {!preview && (
            <Typography variant="body2" sx={{ color: '#e5e7eb', textAlign: 'center', p: 2 }}>
              Press Start recording, then choose the screen, window or tab to record.
            </Typography>
          )}
          {countdown !== null && (
            <Typography role="status" sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: { xs: '5rem', sm: '8rem' }, fontWeight: 800, color: '#fff', textShadow: '0 2px 12px rgba(0,0,0,0.6)', bgcolor: 'rgba(0,0,0,0.35)' }}>
              {countdown}
            </Typography>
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
          {!active && (
            <Button variant="contained" disableElevation startIcon={<FiberManualRecordIcon />} onClick={begin} disabled={!!unavailable || busy} sx={primarySx}>
              {starting || countdown !== null ? 'Starting…' : 'Start recording'}
            </Button>
          )}
          {active && (
            <>
              <Button variant="contained" disableElevation startIcon={<StopIcon />} onClick={rec.stop} sx={primarySx}>Stop and save</Button>
              {rec.phase === 'recording'
                ? <Button variant="outlined" startIcon={<PauseIcon />} onClick={rec.pause} sx={quietSx}>Pause</Button>
                : <Button variant="outlined" startIcon={<PlayArrowIcon />} onClick={rec.resume} sx={quietSx}>Resume</Button>}
            </>
          )}
          {countdown !== null && <Button variant="outlined" onClick={() => { cancelled.current = true }} sx={quietSx}>Cancel</Button>}
        </Box>
        {rec.phase === 'saving' && <Typography variant="body2" color="text.secondary">Saving the recording…</Typography>}
        {rec.error && <Alert severity="error" variant="outlined">{rec.error}</Alert>}
        {notice && <Alert severity="info" variant="outlined" onClose={() => setNotice('')}>{notice}</Alert>}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
          <FormControlLabel control={<Switch checked={tabAudio} onChange={e => setTabAudio(e.target.checked)} disabled={busy} />} label={<Typography variant="body2">Record the sound of the tab or screen</Typography>} />
          <FormControlLabel control={<Switch checked={mic} onChange={e => setMic(e.target.checked)} disabled={busy} />} label={<Typography variant="body2">Record my microphone</Typography>} />
          <TextField select size="small" label="Quality" value={quality} onChange={e => setQuality(e.target.value)} disabled={busy}>
            {QUALITY_CHOICES.map(q => <MenuItem key={q.value} value={q.value}>{q.label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Frames per second" value={fps} onChange={e => setFps(Number(e.target.value))} disabled={busy}>
            <MenuItem value={30}>30 (most recordings)</MenuItem>
            <MenuItem value={60}>60 (games, fast motion)</MenuItem>
          </TextField>
          <TextField select size="small" label="Save as" value={format} onChange={e => setFormat(e.target.value)} disabled={busy}>
            {FORMAT_CHOICES.map(f => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
          </TextField>
          <FormControlLabel control={<Switch checked={useCountdown} onChange={e => setUseCountdown(e.target.checked)} disabled={busy} />} label={<Typography variant="body2">Count down 3 seconds before recording</Typography>} />
        </Box>
        <SpecNotes notes={[
          'Your browser asks which screen, window or tab to share; nothing is recorded before you choose. Sharing a tab is the most reliable way to include its sound.',
          'The recording is kept in this page’s memory until you save it, and is never uploaded. Very long recordings use a lot of memory.',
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
