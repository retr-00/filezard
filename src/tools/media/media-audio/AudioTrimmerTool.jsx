// Audio trimmer: choose part of a recording on its waveform (drag, handles, keyboard
// or typed times), listen to it, then save just that part or cut it out.
// The cutting and saving logic is in src/specs/media/media-audio-trim.js and -io.js.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Paper, Button, Typography, TextField, ToggleButtonGroup, ToggleButton, FormControlLabel, Switch, Alert, IconButton, Tooltip } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import ZoomInIcon from '@mui/icons-material/ZoomIn'
import ZoomOutIcon from '@mui/icons-material/ZoomOut'
import FitScreenIcon from '@mui/icons-material/FitScreen'
import ContentCutIcon from '@mui/icons-material/ContentCut'
import { OptionsForm, defaultsFor, effectiveValues, panelSx } from '../../shells/common'
import { AudioToolError, formatDuration, parseTime, outputName } from '../../../specs/media/media-audio-common.js'
import { OUTPUT_OPTIONS, encodeAudio, encoderProblem, describeOutput } from '../../../specs/media/media-audio-io.js'
import { buildPeakIndex, peaksForRange } from '../../../specs/media/media-audio-waveform.js'
import {
  clampSelection, timeToX, xToTime, zoomToSelection, zoomView, keyStep, trimAudio, trimmedFrames, MIN_SELECTION,
} from '../../../specs/media/media-audio-trim.js'
import { AudioFilePanel, useAudioFile, useJob, JobProgress, useAudioPlayer, useMeasuredWidth, SavedAudio, primarySx } from './AudioKit'

const WAVE_HEIGHT = 160
const NOTES = [
  'Opens MP3, WAV, M4A, AAC, OGG, Opus, FLAC and the sound of video files, as far as your browser can play them. Nothing is uploaded.',
  'Drag across the waveform to select, or drag the handles. With a handle focused, the arrow keys move it by 10 ms (100 ms with Shift).',
]

function Handle({ side, time, x, duration, onKey }) {
  return (
    <Box
      data-handle={side}
      role="slider"
      tabIndex={0}
      aria-label={side === 'start' ? 'Start of the selection' : 'End of the selection'}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration * 1000) / 1000}
      aria-valuenow={Math.round(time * 1000) / 1000}
      aria-valuetext={formatDuration(time, 3)}
      onKeyDown={onKey}
      sx={{
        position: 'absolute', top: 0, bottom: 0, left: x - 8, width: 16, cursor: 'ew-resize', zIndex: 2,
        display: 'flex', justifyContent: 'center', outline: 'none',
        '&::before': { content: '""', width: 2, height: '100%', bgcolor: '#e5322d' },
        '&::after': {
          content: '""', position: 'absolute', top: '50%', width: 10, height: 26, mt: '-13px', borderRadius: 1,
          bgcolor: '#e5322d', boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
        },
        '&:focus-visible::after': { outline: '2px solid #1d4ed8', outlineOffset: 2 },
      }}
    />
  )
}

function WaveformEditor({ audio, index, view, selection, setSelection, playhead }) {
  const [boxRef, width] = useMeasuredWidth()
  const box = useRef(null)
  const canvasRef = useRef(null)
  const drag = useRef(null)
  const setBox = useCallback((node) => { box.current = node; boxRef(node) }, [boxRef])
  const duration = audio.duration
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1
  const columns = Math.max(1, Math.round(width * dpr))

  const peaks = useMemo(
    () => (width ? peaksForRange(index, audio.channels, view.start * audio.sampleRate, view.end * audio.sampleRate, columns) : null),
    [index, audio, view, columns, width],
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !peaks) return
    canvas.width = columns
    canvas.height = Math.round(WAVE_HEIGHT * dpr)
    const ctx = canvas.getContext('2d')
    const h = canvas.height
    const mid = h / 2
    ctx.clearRect(0, 0, columns, h)
    const x1 = timeToX(selection.start, view, columns)
    const x2 = timeToX(selection.end, view, columns)
    for (let x = 0; x < columns; x++) {
      const lo = Math.max(-1, peaks[2 * x])
      const hi = Math.min(1, peaks[2 * x + 1])
      const top = Math.min(mid - 0.5, mid - hi * mid * 0.95)
      const bottom = Math.max(mid + 0.5, mid - lo * mid * 0.95)
      ctx.fillStyle = x >= x1 && x <= x2 ? '#c62828' : '#9ca3af'
      ctx.fillRect(x, top, 1, bottom - top)
    }
  }, [peaks, selection, view, columns, dpr])

  const timeAt = (clientX) => {
    const rect = box.current.getBoundingClientRect()
    return xToTime(clientX - rect.left, view, rect.width)
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const handle = e.target?.dataset?.handle
    drag.current = { kind: handle || 'new', anchor: timeAt(e.clientX), x0: e.clientX, moved: !!handle }
    try { box.current.setPointerCapture(e.pointerId) } catch { /* not supported */ }
    if (handle) e.target.focus()
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.abs(e.clientX - d.x0) < 4) return
    d.moved = true
    const t = timeAt(e.clientX)
    if (d.kind === 'start') setSelection(s => clampSelection({ start: Math.min(t, s.end - MIN_SELECTION), end: s.end }, duration))
    else if (d.kind === 'end') setSelection(s => clampSelection({ start: s.start, end: Math.max(t, s.start + MIN_SELECTION) }, duration))
    else setSelection(clampSelection({ start: Math.min(d.anchor, t), end: Math.max(d.anchor, t) }, duration))
  }

  const onPointerUp = (e) => {
    drag.current = null
    try { box.current.releasePointerCapture(e.pointerId) } catch { /* already released */ }
  }

  const keyFor = side => (e) => {
    const value = side === 'start' ? selection.start : selection.end
    const limits = side === 'start' ? { min: 0, max: selection.end - MIN_SELECTION } : { min: selection.start + MIN_SELECTION, max: duration }
    const next = keyStep(e.key, e.shiftKey, value, limits)
    if (next === null) return
    e.preventDefault()
    setSelection(s => clampSelection(side === 'start' ? { start: next, end: s.end } : { start: s.start, end: next }, duration))
  }

  const x1 = width ? timeToX(selection.start, view, width) : 0
  const x2 = width ? timeToX(selection.end, view, width) : 0
  const visible = x => x >= -1 && x <= width + 1
  const playX = playhead === null ? null : timeToX(playhead, view, width)

  return (
    <Box>
      <Box
        ref={setBox}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        sx={{ position: 'relative', height: WAVE_HEIGHT, bgcolor: '#f8fafc', border: '1px solid #e5e7eb', borderRadius: 2, overflow: 'hidden', touchAction: 'pan-y', userSelect: 'none', cursor: 'crosshair' }}
      >
        <canvas ref={canvasRef} aria-label="Waveform of the audio" role="img" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
        {width > 0 && (
          <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: Math.max(0, x1), width: Math.max(0, Math.min(width, x2) - Math.max(0, x1)), bgcolor: 'rgba(229,50,45,0.10)', pointerEvents: 'none' }} />
        )}
        {width > 0 && visible(x1) && <Handle side="start" time={selection.start} x={x1} duration={duration} onKey={keyFor('start')} />}
        {width > 0 && visible(x2) && <Handle side="end" time={selection.end} x={x2} duration={duration} onKey={keyFor('end')} />}
        {playX !== null && visible(playX) && (
          <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: playX, width: 2, bgcolor: '#1d4ed8', pointerEvents: 'none' }} />
        )}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
        <Typography variant="caption" color="text.secondary">{formatDuration(view.start, 2)}</Typography>
        <Typography variant="caption" color="text.secondary">{formatDuration(view.end, 2)}</Typography>
      </Box>
    </Box>
  )
}

function TimeField({ label, value, onCommit }) {
  const [text, setText] = useState(formatDuration(value, 3))
  useEffect(() => setText(formatDuration(value, 3)), [value])
  const commit = () => {
    const t = parseTime(text)
    // Show the current time again; a new one replaces it through the effect above. Without this,
    // a time that is kept back to the current one (past the end, say) would stay as typed.
    setText(formatDuration(value, 3))
    if (t !== null) onCommit(t)
  }
  return (
    <TextField
      label={label}
      size="small"
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }}
      helperText="m:ss.000 or seconds"
      slotProps={{ htmlInput: { inputMode: 'decimal', spellCheck: false } }}
    />
  )
}

export function Trimmer({ state }) {
  const { audio, file } = state
  const duration = audio.duration
  const index = useMemo(() => buildPeakIndex(audio.channels), [audio])
  const [selection, setSelection] = useState({ start: 0, end: duration })
  const [view, setView] = useState({ start: 0, end: duration })
  const [mode, setMode] = useState('keep')
  const [fades, setFades] = useState(true)
  const [options, setOptions] = useState(() => defaultsFor(OUTPUT_OPTIONS))
  const values = useMemo(() => effectiveValues(OUTPUT_OPTIONS, options), [options])
  const [result, setResult] = useState(null)
  const job = useJob()
  const player = useAudioPlayer(audio)

  useEffect(() => {
    setSelection({ start: 0, end: duration })
    setView({ start: 0, end: duration })
    setResult(null)
  }, [audio, duration])

  const keptLength = trimmedFrames(audio.channels[0].length, audio.sampleRate, { start: selection.start, end: selection.end, mode, fadeMs: fades ? 10 : 0 }) / audio.sampleRate
  const centre = (selection.start + selection.end) / 2
  const zoomCentre = centre >= view.start && centre <= view.end ? centre : (view.start + view.end) / 2

  const save = () => job.run(async ({ signal, progress }) => {
    setResult(null)
    player.stop()
    const problem = await encoderProblem(values)
    if (problem) throw new AudioToolError(problem)
    if (mode === 'remove' && selection.start <= 0 && selection.end >= duration) throw new AudioToolError('The selection covers the whole file, so nothing would be left. Select less, or choose “Keep the selection”.')
    progress(0, 'Cutting')
    const channels = trimAudio(audio.channels, audio.sampleRate, { start: selection.start, end: selection.end, mode, fadeMs: fades ? 10 : 0 })
    const encoded = await encodeAudio({ sampleRate: audio.sampleRate, channels }, values, { signal, progress: f => progress(f, 'Saving'), source: audio })
    const clippedNote = encoded.clipped ? `${encoded.clipped.toLocaleString('en-US')} samples were above full scale and had to be clipped.` : ''
    setResult({
      name: outputName(file.name, mode === 'keep' ? 'trimmed' : 'cut', encoded.ext),
      blob: new Blob([encoded.data], { type: encoded.type }),
      description: `${formatDuration(channels[0].length / audio.sampleRate, 2)} · ${describeOutput(encoded)}`,
      note: [encoded.note, clippedNote].filter(Boolean).join(' '),
    })
  })

  return (
    <>
      <Paper variant="outlined" sx={panelSx}>
        <WaveformEditor audio={audio} index={index} view={view} selection={selection} setSelection={setSelection} playhead={player.playing ? player.position : null} />

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          {player.playing ? (
            <Button variant="contained" startIcon={<StopIcon />} onClick={player.stop} sx={primarySx}>Stop</Button>
          ) : (
            <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={() => player.play(selection.start, selection.end)} sx={primarySx}>Play selection</Button>
          )}
          <Button variant="outlined" color="inherit" onClick={() => (player.playing ? player.stop() : player.play(0))} sx={{ textTransform: 'none' }}>
            {player.playing ? 'Stop' : 'Play all'}
          </Button>
          <Box sx={{ flex: 1 }} />
          <Tooltip title="Zoom in"><IconButton aria-label="Zoom in" onClick={() => setView(v => zoomView(v, 0.5, zoomCentre, duration))}><ZoomInIcon /></IconButton></Tooltip>
          <Tooltip title="Zoom out"><IconButton aria-label="Zoom out" onClick={() => setView(v => zoomView(v, 2, zoomCentre, duration))}><ZoomOutIcon /></IconButton></Tooltip>
          <Tooltip title="Zoom to the selection"><IconButton aria-label="Zoom to the selection" onClick={() => setView(zoomToSelection(selection, duration))}><ContentCutIcon /></IconButton></Tooltip>
          <Tooltip title="Show the whole file"><IconButton aria-label="Show the whole file" onClick={() => setView({ start: 0, end: duration })}><FitScreenIcon /></IconButton></Tooltip>
        </Box>
        {player.error && <Alert severity="warning" variant="outlined">{player.error}</Alert>}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: '1fr 1fr 1fr' }, gap: 2, alignItems: 'start' }}>
          <TimeField label="Start" value={selection.start} onCommit={t => setSelection(s => clampSelection({ start: Math.min(t, s.end - MIN_SELECTION), end: s.end }, duration))} />
          <TimeField label="End" value={selection.end} onCommit={t => setSelection(s => clampSelection({ start: s.start, end: Math.max(t, s.start + MIN_SELECTION) }, duration))} />
          <Box sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' }, pt: { sm: 1 } }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Selected</Typography>
            <Typography variant="body2" fontWeight={600}>{formatDuration(selection.end - selection.start, 3)}</Typography>
          </Box>
        </Box>

        <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, v) => v && setMode(v)} aria-label="What to do with the selection" sx={{ flexWrap: 'wrap' }}>
          <ToggleButton value="keep" sx={{ textTransform: 'none' }}>Keep the selection</ToggleButton>
          <ToggleButton value="remove" sx={{ textTransform: 'none' }}>Cut the selection out</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="body2" color="text.secondary">
          The new file will be {formatDuration(Math.max(0, keptLength), 2)} long.
        </Typography>
        <FormControlLabel
          control={<Switch checked={fades} onChange={e => setFades(e.target.checked)} />}
          label={<Typography variant="body2">Smooth the cuts (10 ms fades, so they do not click)</Typography>}
        />
        <OptionsForm options={OUTPUT_OPTIONS} values={options} onChange={setOptions} />
        <JobProgress job={job} />
        {job.error && <Alert severity="error" variant="outlined">{job.error}</Alert>}
        <Button variant="contained" size="large" disabled={job.busy} onClick={save} sx={{ ...primarySx, fontWeight: 600 }}>
          {mode === 'keep' ? 'Save the selection' : 'Cut out and save'}
        </Button>
      </Paper>
      <SavedAudio result={result} />
    </>
  )
}

export default function AudioTrimmerTool() {
  const state = useAudioFile()
  return (
    <AudioFilePanel state={state} label="Drop an audio file to trim" notes={NOTES}>
      <Trimmer state={state} />
    </AudioFilePanel>
  )
}
