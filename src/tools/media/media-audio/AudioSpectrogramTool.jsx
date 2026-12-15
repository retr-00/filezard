// Audio spectrogram: shows which frequencies sound when, as a colour picture with time
// and frequency axes, a hover read-out and a PNG download. The analysis and the pixels
// come from src/specs/media/media-audio-spectrum.js; this file draws and labels them.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Paper, Button, Typography, Alert } from '@mui/material'
import ImageIcon from '@mui/icons-material/Image'
import RefreshIcon from '@mui/icons-material/Refresh'
import { OptionsForm, defaultsFor, effectiveValues, downloadData, panelSx } from '../../shells/common'
import { fileStem, formatDuration } from '../../../specs/media/media-audio-common.js'
import { pickChannels } from '../../../specs/media/media-audio-waveform.js'
import {
  SPECTROGRAM_OPTIONS, computeSpectrogram, renderSpectrogram, axisRange, frequencyTicks, yForFrequency, frequencyAt,
  formatHzShort, timeTicks, levelAt, colorMapCss,
} from '../../../specs/media/media-audio-spectrum.js'
import { AudioFilePanel, useAudioFile, useJob, JobProgress, useMeasuredWidth, primarySx } from './AudioKit'

const COLUMNS = 1200
const ROWS = 400
const PLOT_HEIGHT = 320
const MARGIN = { left: 48, right: 10, top: 10, bottom: 28 }
const NOTES = [
  'Opens MP3, WAV, M4A, AAC, OGG, Opus, FLAC and the sound of video files, as far as your browser can play them. Nothing is uploaded.',
  'The picture has 1,200 columns. Each column averages up to 8 slices of its stretch of time, so recordings longer than a few minutes are sampled rather than analysed sample by sample.',
]

function decimalsFor(ticks) {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1
  return step < 0.1 ? 2 : step < 1 ? 1 : 0
}

export function SpectrogramView({ state }) {
  const { audio, file } = state
  const [options, setOptions] = useState(() => defaultsFor(SPECTROGRAM_OPTIONS))
  const values = useMemo(() => effectiveValues(SPECTROGRAM_OPTIONS, options), [options])
  const job = useJob()
  const runJob = job.run
  const [spec, setSpec] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [imageVersion, setImageVersion] = useState(0)
  const [hover, setHover] = useState(null)
  const [message, setMessage] = useState('')
  const [boxRef, width] = useMeasuredWidth()
  const canvasRef = useRef(null)
  const imageRef = useRef(null)

  // Analyse when the file, the frequency detail or the channels change.
  useEffect(() => {
    setSpec(null)
    let current = true
    runJob(async ({ signal, progress }) => {
      const channels = pickChannels(audio.channels, values.channel)
      const result = await computeSpectrogram(channels, audio.sampleRate, {
        fftSize: Number(values.fftSize), columns: COLUMNS, signal, progress: f => progress(f, 'Analysing frequencies'),
      })
      if (current) setSpec(result)
    })
    return () => { current = false }
  }, [audio, values.fftSize, values.channel, attempt, runJob])

  const axis = useMemo(() => {
    if (!spec) return null
    return { scale: values.scale, ...axisRange(values.scale, spec.sampleRate, spec.fftSize, values.maxFreq === 'all' ? null : Number(values.maxFreq)) }
  }, [spec, values.scale, values.maxFreq])

  // Turn the analysis into pixels when it or the look changes.
  useEffect(() => {
    if (!spec || !axis) return
    const { width: w, height: h, pixels } = renderSpectrogram(spec, { height: ROWS, ...axis, rangeDb: Number(values.range), colorMap: values.colors })
    const image = imageRef.current || (imageRef.current = document.createElement('canvas'))
    image.width = w
    image.height = h
    image.getContext('2d').putImageData(new ImageData(pixels, w, h), 0, 0)
    setImageVersion(v => v + 1)
  }, [spec, axis, values.range, values.colors])

  // Draw the picture with its axes at the size of the page.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !width || !spec || !axis || !imageRef.current) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const height = MARGIN.top + PLOT_HEIGHT + MARGIN.bottom
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    const plotWidth = Math.max(10, width - MARGIN.left - MARGIN.right)
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(imageRef.current, MARGIN.left, MARGIN.top, plotWidth, PLOT_HEIGHT)
    ctx.fillStyle = '#374151'
    ctx.font = '11px system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    for (const f of frequencyTicks(axis.minFreq, axis.maxFreq, axis.scale)) {
      const y = MARGIN.top + yForFrequency(f, PLOT_HEIGHT, axis)
      if (y < MARGIN.top - 1 || y > MARGIN.top + PLOT_HEIGHT + 1) continue
      ctx.fillText(formatHzShort(f), MARGIN.left - 6, Math.min(Math.max(y, MARGIN.top + 5), MARGIN.top + PLOT_HEIGHT - 5))
      ctx.fillRect(MARGIN.left - 3, Math.round(y), 3, 1)
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const ticks = timeTicks(spec.duration, Math.max(2, Math.floor(plotWidth / 90)))
    const decimals = decimalsFor(ticks)
    for (const t of ticks) {
      const x = MARGIN.left + (t / spec.duration) * plotWidth
      ctx.fillRect(Math.round(x), MARGIN.top + PLOT_HEIGHT, 1, 4)
      ctx.fillText(formatDuration(t, decimals), Math.min(Math.max(x, MARGIN.left + 14), MARGIN.left + plotWidth - 14), MARGIN.top + PLOT_HEIGHT + 7)
    }
    ctx.save()
    ctx.translate(11, MARGIN.top + PLOT_HEIGHT / 2)
    ctx.rotate(-Math.PI / 2)
    ctx.textBaseline = 'middle'
    ctx.fillText('Hz', 0, 0)
    ctx.restore()
  }, [width, spec, axis, imageVersion])

  const onPointerMove = (e) => {
    if (!spec || !axis || !width) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - rect.left - MARGIN.left
    const y = e.clientY - rect.top - MARGIN.top
    const plotWidth = width - MARGIN.left - MARGIN.right
    if (x < 0 || y < 0 || x > plotWidth || y > PLOT_HEIGHT) { setHover(null); return }
    const time = (x / plotWidth) * spec.duration
    const freq = frequencyAt(y - 0.5, PLOT_HEIGHT, axis)
    const level = levelAt(spec, Math.min(spec.columns - 1, Math.floor((x / plotWidth) * spec.columns)), freq)
    setHover({ time, freq, level })
  }

  const savePng = () => {
    setMessage('')
    const canvas = canvasRef.current
    if (!canvas?.toBlob) { setMessage('This browser cannot save the picture.'); return }
    canvas.toBlob((blob) => {
      if (blob) downloadData(blob, `${fileStem(file.name)}-spectrogram.png`, 'image/png')
      else setMessage('The picture could not be made.')
    }, 'image/png')
  }

  const range = Number(values.range)
  return (
    <Paper variant="outlined" sx={panelSx}>
      <OptionsForm options={SPECTROGRAM_OPTIONS} values={options} onChange={setOptions} />
      <JobProgress job={job} />
      {job.error && <Alert severity="error" variant="outlined">{job.error}</Alert>}
      {!job.busy && !spec && (
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => setAttempt(a => a + 1)} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          Analyse again
        </Button>
      )}
      {/* The border is on this box, not the canvas, so the canvas is exactly as wide and tall as it is drawn (sharp text). */}
      <Box ref={boxRef} sx={{ width: '100%', ...(spec && { border: '1px solid #e5e7eb', borderRadius: '8px', overflow: 'hidden' }) }}>
        {spec && (
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="Spectrogram: time from left to right, frequency from bottom to top, louder sounds in brighter colours"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(null)}
            style={{ display: 'block', width: '100%', height: MARGIN.top + PLOT_HEIGHT + MARGIN.bottom, touchAction: 'pan-y' }}
          />
        )}
      </Box>
      {spec && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.secondary">−{range} dB</Typography>
          <Box aria-hidden sx={{ flex: '1 1 120px', maxWidth: 240, height: 10, borderRadius: 1, background: colorMapCss(values.colors) }} />
          <Typography variant="caption" color="text.secondary">0 dB</Typography>
          <Box sx={{ flex: 1 }} />
          <Typography variant="caption" color="text.secondary" aria-live="polite" sx={{ minHeight: 18 }}>
            {hover
              ? `${formatDuration(hover.time, 2)} · ${formatHzShort(hover.freq)} Hz · ${hover.level === null || hover.level < -150 ? 'silent' : `${hover.level.toFixed(0)} dB`}`
              : 'Point at the picture to read time, frequency and level.'}
          </Typography>
        </Box>
      )}
      {message && <Alert severity="warning" variant="outlined">{message}</Alert>}
      {spec && (
        <Button variant="contained" startIcon={<ImageIcon />} onClick={savePng} sx={{ ...primarySx, alignSelf: 'flex-start' }}>Download PNG</Button>
      )}
    </Paper>
  )
}

export default function AudioSpectrogramTool() {
  const state = useAudioFile()
  return (
    <AudioFilePanel state={state} label="Drop an audio file to see its spectrogram" notes={NOTES}>
      <SpectrogramView state={state} />
    </AudioFilePanel>
  )
}
