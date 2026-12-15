// Shared pieces for the media-audio tools with their own pages (trimmer, waveform,
// spectrogram, recorder): opening a file, running a job that can be stopped,
// playing audio with Web Audio, measuring an element, and showing a saved result.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Box, Button, Paper, Typography, Alert, LinearProgress, CircularProgress } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { downloadData, panelSx, nextPaint, SpecNotes } from '../../shells/common'
import { decodeAudioFile, AUDIO_ACCEPT } from '../../../specs/media/media-audio-io.js'
import { formatDuration, formatRate, channelLabel } from '../../../specs/media/media-audio-common.js'
import { formatBytes } from '../../../specs/util.js'

export const primarySx = { textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }

/** A message to show for an error: our own plain-language errors as they are, else `fallback`. */
export function plainMessage(error, fallback) {
  return error?.name === 'AudioToolError' && error.message ? error.message : fallback
}

/** One audio file, opened and decoded: { file, audio, loading, error, open(file), clear() }. */
export function useAudioFile() {
  const [state, setState] = useState({ file: null, audio: null, loading: false, error: '' })
  const token = useRef(0)
  const open = useCallback(async (file) => {
    if (!file) return
    const id = ++token.current
    setState({ file, audio: null, loading: true, error: '' })
    await nextPaint()
    try {
      const audio = await decodeAudioFile(file)
      if (id === token.current) setState({ file, audio, loading: false, error: '' })
    } catch (error) {
      if (id === token.current) {
        setState({ file, audio: null, loading: false, error: plainMessage(error, 'This file could not be opened as audio. It may be damaged, or in a format this browser cannot play.') })
      }
    }
  }, [])
  const clear = useCallback(() => {
    token.current++
    setState({ file: null, audio: null, loading: false, error: '' })
  }, [])
  return { ...state, open, clear }
}

/**
 * The drop zone, then the chosen file with its details (or why it could not be opened).
 * Renders `children` once the audio is ready.
 */
export function AudioFilePanel({ state, label = 'Drop an audio file here', notes, children }) {
  if (!state.file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept={AUDIO_ACCEPT} multiple={false} onFiles={files => state.open(files[0])} label={label} />
        <SpecNotes notes={notes} />
      </Box>
    )
  }
  const { audio } = state
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <FilePreview file={state.file} onRemove={state.clear} />
        {state.loading && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, color: 'text.secondary' }}>
            <CircularProgress size={18} />
            <Typography variant="body2">Opening the audio…</Typography>
          </Box>
        )}
        {state.error && <Alert severity="error" variant="outlined">{state.error}</Alert>}
        {audio && (
          <Typography variant="body2" color="text.secondary">
            {formatDuration(audio.duration, 2)} · {formatRate(audio.sourceSampleRate || audio.sampleRate)} · {channelLabel(audio.channels.length).toLowerCase()}
          </Typography>
        )}
        {state.error && (
          <Button size="small" color="inherit" onClick={state.clear} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>Choose another file</Button>
        )}
      </Paper>
      {audio && children}
    </Box>
  )
}

/**
 * A job that reports progress and can be stopped (or replaced by the next one):
 * { busy, progress, label, error, run(task), stop(), setError }.
 * task({ signal, progress(fraction, label) }) may return a value; errors become plain messages.
 */
export function useJob() {
  const controller = useRef(null)
  const [state, setState] = useState({ busy: false, progress: null, label: '', error: '' })
  useEffect(() => () => controller.current?.abort(), [])
  const run = useCallback(async (task) => {
    controller.current?.abort()
    const ac = new AbortController()
    controller.current = ac
    setState({ busy: true, progress: null, label: '', error: '' })
    await nextPaint()
    if (ac.signal.aborted) return undefined // replaced or stopped before it began
    try {
      const value = await task({
        signal: ac.signal,
        progress: (fraction, label) => {
          if (!ac.signal.aborted) setState(s => ({ ...s, progress: fraction, label: label || s.label }))
        },
      })
      if (!ac.signal.aborted) setState({ busy: false, progress: null, label: '', error: '' })
      return ac.signal.aborted ? undefined : value
    } catch (error) {
      if (!ac.signal.aborted) {
        setState({ busy: false, progress: null, label: '', error: plainMessage(error, 'Something went wrong. Please try again.') })
      }
      return undefined
    }
  }, [])
  const stop = useCallback(() => {
    controller.current?.abort()
    setState({ busy: false, progress: null, label: '', error: '' })
  }, [])
  const setError = useCallback(error => setState(s => ({ ...s, error })), [])
  return { ...state, run, stop, setError }
}

/** Progress bar with a Stop button, for a running job. */
export function JobProgress({ job }) {
  if (!job.busy) return null
  const value = typeof job.progress === 'number' ? Math.round(Math.min(1, Math.max(0, job.progress)) * 100) : undefined
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary">{job.label || 'Working…'}</Typography>
        <LinearProgress variant={value === undefined ? 'indeterminate' : 'determinate'} value={value} sx={{ height: 6, borderRadius: 3 }} />
      </Box>
      <Button size="small" variant="outlined" color="inherit" startIcon={<StopCircleOutlinedIcon />} onClick={job.stop} sx={{ textTransform: 'none', flexShrink: 0 }}>
        Stop
      </Button>
    </Box>
  )
}

/** The width of an element (CSS pixels), kept up to date. Use: const [ref, width] = useMeasuredWidth(). */
export function useMeasuredWidth() {
  const [node, setNode] = useState(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!node) return undefined
    const update = () => setWidth(node.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return [setNode, width]
}

function makeBuffer(context, audio) {
  const buffer = context.createBuffer(audio.channels.length, audio.channels[0].length, audio.sampleRate)
  audio.channels.forEach((channel, c) => buffer.copyToChannel(channel, c))
  return buffer
}

/**
 * Plays decoded audio through Web Audio: { playing, position, play(from, to), stop() }.
 * `position` follows the playhead (seconds) while playing. The AudioContext is made on
 * the first play (browsers only allow sound after a click) and closed when the page goes.
 */
export function useAudioPlayer(audio) {
  const contextRef = useRef(null)
  const sourceRef = useRef(null)
  const bufferRef = useRef(null)
  const started = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [error, setError] = useState('')

  const stopSource = () => {
    const source = sourceRef.current
    sourceRef.current = null
    if (source) {
      source.onended = null
      try { source.stop() } catch { /* already stopped */ }
      source.disconnect()
    }
  }

  useEffect(() => {
    stopSource()
    bufferRef.current = null
    setPlaying(false)
    setPosition(0)
  }, [audio])

  useEffect(() => () => {
    stopSource()
    contextRef.current?.close().catch(() => {})
    contextRef.current = null
  }, [])

  useEffect(() => {
    if (!playing) return undefined
    let id = requestAnimationFrame(function tick() {
      const s = started.current
      const context = contextRef.current
      if (s && context) setPosition(Math.min(s.to, s.from + (context.currentTime - s.at)))
      id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [playing])

  const play = useCallback((from = 0, to) => {
    if (!audio) return
    setError('')
    try {
      if (!contextRef.current) {
        const Context = window.AudioContext || window.webkitAudioContext
        if (!Context) throw new Error('no Web Audio')
        contextRef.current = new Context()
      }
      const context = contextRef.current
      if (context.state === 'suspended') context.resume().catch(() => {})
      // Always play a copy: browsers may detach the arrays that getChannelData() returned
      // once a buffer starts playing (Web Audio "acquire the content"), and the tool still
      // needs audio.channels for drawing and cutting.
      if (!bufferRef.current) bufferRef.current = makeBuffer(context, audio)
      stopSource()
      const buffer = bufferRef.current
      const start = Math.max(0, Math.min(buffer.duration, from))
      const end = Math.max(start, Math.min(buffer.duration, to ?? buffer.duration))
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      source.onended = () => {
        if (sourceRef.current === source) {
          sourceRef.current = null
          setPlaying(false)
        }
      }
      source.start(0, start, Math.max(0.001, end - start))
      sourceRef.current = source
      started.current = { at: context.currentTime, from: start, to: end }
      setPosition(start)
      setPlaying(true)
    } catch {
      setError('This browser cannot play the audio here.')
      setPlaying(false)
    }
  }, [audio])

  const stop = useCallback(() => {
    stopSource()
    setPlaying(false)
  }, [])

  return { playing, position, play, stop, error }
}

/** An object URL for a Blob, revoked when it changes or the component goes. */
export function useObjectUrl(blob) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!blob) { setUrl(null); return undefined }
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url
}

/** A saved audio file: name, size, a player and a Download button. result: { name, blob, description, note }. */
export function SavedAudio({ result }) {
  const url = useObjectUrl(result?.blob)
  if (!result) return null
  return (
    <Paper variant="outlined" sx={panelSx}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" fontWeight={600} noWrap title={result.name}>{result.name}</Typography>
          <Typography variant="caption" color="text.secondary">
            {formatBytes(result.blob.size)}{result.description ? ` · ${result.description}` : ''}
          </Typography>
        </Box>
        <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(result.blob, result.name, result.blob.type)} sx={{ textTransform: 'none', flexShrink: 0 }}>
          Download
        </Button>
      </Box>
      {url && <audio controls preload="metadata" src={url} style={{ width: '100%' }} aria-label={`Play ${result.name}`} />}
      {result.note && <Alert severity="info" variant="outlined">{result.note}</Alert>}
    </Paper>
  )
}
