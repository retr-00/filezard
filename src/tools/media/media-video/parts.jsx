// Shared pieces for the bespoke video tools (trim, crop, screenshot, recorders):
// object URLs, a time field that understands "1:23.5", a job runner with progress and
// Stop, and a result card with a preview and a download button.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, LinearProgress, Typography, TextField } from '@mui/material'
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined'
import DownloadIcon from '@mui/icons-material/Download'
import { StatGrid, downloadData, panelSx, nextPaint } from '../../shells/common'
import { formatBytes } from '../../../specs/util.js'
import { parseTime, formatTime } from '../../../specs/media/media-video-time.js'
import { friendlyError } from '../../../specs/media/media-video-engine.js'

export const primarySx = { textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }
export const quietSx = { textTransform: 'none' }

/** An object URL for a Blob or File, revoked when it changes or the page closes. */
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

/**
 * A text field for a time in seconds. People can type "1:23.5", "83.5" or "1m 23s";
 * the value is checked when they leave the field or press Enter.
 */
export function TimeField({ label, value, onCommit, min = 0, max = Infinity, disabled, helperText }) {
  const [text, setText] = useState(() => formatTime(value))
  const [error, setError] = useState('')
  const editing = useRef(false)
  useEffect(() => { if (!editing.current) setText(formatTime(value)) }, [value])
  const commit = () => {
    editing.current = false
    const parsed = parseTime(text)
    if (parsed === null) {
      setError('Type a time like 1:23.5 or 83.5')
      return
    }
    const clamped = Math.min(max, Math.max(min, parsed))
    setError(clamped !== parsed ? `Kept within ${formatTime(min)} and ${formatTime(max)}` : '')
    setText(formatTime(clamped))
    onCommit(clamped)
  }
  return (
    <TextField
      label={label}
      size="small"
      value={text}
      disabled={disabled}
      error={!!error && !error.startsWith('Kept')}
      helperText={error || helperText}
      onFocus={() => { editing.current = true }}
      onChange={e => { editing.current = true; setText(e.target.value) }}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit() } }}
      slotProps={{ htmlInput: { inputMode: 'decimal', spellCheck: false, 'aria-label': label } }}
      sx={{ minWidth: 0 }}
    />
  )
}

/** A whole-number field that applies its value when you leave it or press Enter, not on every key. */
export function CommitNumberField({ label, value, onCommit, disabled, unit, step = 1 }) {
  const [text, setText] = useState(String(Math.round(value)))
  const editing = useRef(false)
  useEffect(() => { if (!editing.current) setText(String(Math.round(value))) }, [value])
  const commit = () => {
    editing.current = false
    const n = Number(text)
    if (text.trim() !== '' && Number.isFinite(n)) onCommit(n)
    else setText(String(Math.round(value)))
  }
  return (
    <TextField
      label={label}
      size="small"
      type="number"
      value={text}
      disabled={disabled}
      onFocus={() => { editing.current = true }}
      onChange={e => { editing.current = true; setText(e.target.value) }}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit() } }}
      slotProps={{ htmlInput: { min: 0, step }, input: unit ? { endAdornment: <Typography variant="caption" color="text.secondary">{unit}</Typography> } : undefined }}
    />
  )
}

/**
 * Runs one long job at a time with progress and Stop. run(fn) calls
 * fn({ progress, signal }); whatever it resolves to becomes `result`.
 */
export function useJob() {
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [stopped, setStopped] = useState(false)
  const controller = useRef(null)

  useEffect(() => () => controller.current?.abort(), [])

  const run = useCallback(async (fn) => {
    controller.current?.abort()
    const ac = new AbortController()
    controller.current = ac
    setBusy(true)
    setError('')
    setResult(null)
    setStopped(false)
    setProgress(null)
    await nextPaint()
    try {
      const out = await fn({
        progress: (fraction, label) => { if (!ac.signal.aborted) setProgress({ fraction, label }) },
        signal: ac.signal,
      })
      if (!ac.signal.aborted) {
        if (out?.error) setError(out.error)
        else setResult(out || null)
      }
    } catch (e) {
      if (!ac.signal.aborted) setError(friendlyError(e))
    } finally {
      if (controller.current === ac) {
        setBusy(false)
        setProgress(null)
      }
    }
  }, [])

  const stop = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
    setProgress(null)
    setStopped(true)
  }, [])

  const reset = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
    setProgress(null)
    setResult(null)
    setError('')
    setStopped(false)
  }, [])

  return { busy, progress, result, error, stopped, run, stop, reset, setError }
}

/** Progress bar with a label and a Stop button. */
export function JobProgress({ progress, onStop }) {
  const fraction = progress ? Math.min(1, Math.max(0, progress.fraction)) : null
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary">
          {progress?.label || 'Working…'}{fraction !== null && fraction > 0 ? ` (${Math.round(fraction * 100)}%)` : ''}
        </Typography>
        <LinearProgress
          variant={fraction ? 'determinate' : 'indeterminate'}
          value={fraction ? Math.round(fraction * 100) : undefined}
          sx={{ height: 6, borderRadius: 3 }}
          aria-label={progress?.label || 'Working'}
        />
      </Box>
      {onStop && (
        <Button size="small" variant="outlined" color="inherit" startIcon={<StopCircleOutlinedIcon />} onClick={onStop} sx={{ ...quietSx, flexShrink: 0 }}>
          Stop
        </Button>
      )}
    </Box>
  )
}

/** The finished file: a playable preview, its name and size, a download button and stats. */
export function OutputCard({ output, stats, note, title = 'Your new file' }) {
  // One Blob per result: a new one on every render would reload the preview each time.
  const blob = useMemo(() => (output.data instanceof Blob ? output.data : new Blob([output.data], { type: output.type })), [output.data, output.type])
  const url = useObjectUrl(blob)
  // Some results play nowhere in a browser (MPEG-TS in Chrome): drop the broken player instead.
  const [unplayable, setUnplayable] = useState(false)
  useEffect(() => setUnplayable(false), [url])
  const kind = /^video\//.test(output.type) ? 'video' : /^audio\//.test(output.type) ? 'audio' : /^image\//.test(output.type) ? 'image' : null
  return (
    <Paper variant="outlined" sx={panelSx}>
      <Typography fontWeight={700}>{title}</Typography>
      {url && kind === 'video' && !unplayable && (
        <video key={url} controls playsInline preload="metadata" src={url} onError={() => setUnplayable(true)} aria-label={`Play ${output.name}`} style={{ display: 'block', width: '100%', maxHeight: 420, borderRadius: 8, background: '#000' }} />
      )}
      {url && kind === 'audio' && !unplayable && <audio key={url} controls preload="metadata" src={url} onError={() => setUnplayable(true)} aria-label={`Play ${output.name}`} style={{ width: '100%' }} />}
      {unplayable && <Typography variant="caption" color="text.secondary">This browser cannot preview this file, but it downloads as usual.</Typography>}
      {url && kind === 'image' && <Box component="img" src={url} alt={`Preview of ${output.name}`} sx={{ maxWidth: '100%', maxHeight: 420, borderRadius: 1, alignSelf: 'flex-start' }} />}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" fontWeight={600} noWrap title={output.name}>{output.name}</Typography>
          <Typography variant="caption" color="text.secondary">{formatBytes(blob.size)}</Typography>
        </Box>
        <Button variant="contained" disableElevation startIcon={<DownloadIcon />} onClick={() => downloadData(blob, output.name, output.type)} sx={primarySx}>
          Download
        </Button>
      </Box>
      {stats?.length > 0 && <StatGrid stats={stats} />}
      {note && <Alert severity="info" variant="outlined">{note}</Alert>}
    </Paper>
  )
}

/** A clear message before work starts in browsers without WebCodecs. */
export function NoCodecsAlert({ show, children }) {
  if (!show) return null
  return <Alert severity="warning" variant="outlined">{children}</Alert>
}
