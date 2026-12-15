// Audio waveform image: draws a recording's waveform as bars or a classic outline, in
// your colours and size, and saves it as PNG or SVG. The shapes come from
// src/specs/media/media-audio-waveform.js; this file only draws them on a canvas.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Paper, Button, Typography, Alert } from '@mui/material'
import ImageIcon from '@mui/icons-material/Image'
import CodeIcon from '@mui/icons-material/Code'
import { OptionsForm, defaultsFor, effectiveValues, downloadData, panelSx } from '../../shells/common'
import { fileStem } from '../../../specs/media/media-audio-common.js'
import {
  WAVEFORM_OPTIONS, buildPeakIndex, peaksForRange, barLevels, barLayout, waveformShapes, waveformSvg, pickChannels,
} from '../../../specs/media/media-audio-waveform.js'
import { AudioFilePanel, useAudioFile, primarySx } from './AudioKit'

const NOTES = [
  'Opens MP3, WAV, M4A, AAC, OGG, Opus, FLAC and the sound of video files, as far as your browser can play them. Nothing is uploaded.',
  'PNG is a picture at exactly the size you set; SVG stays sharp at any size and can be edited in design apps.',
]

const defaultOf = key => WAVEFORM_OPTIONS.find(option => option.key === key)?.default

/** True when the browser understands a CSS colour (the colour fields also take typed text). */
function isUsableColor(value) {
  if (!value) return false
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return true
  return CSS.supports('color', value)
}

/** The typed colour, or the option's default while it is not a colour (half typed, misspelt). */
const usableColor = (value, key) => (isUsableColor(value) ? value : defaultOf(key))

const checkerboard = {
  bgcolor: '#f3f4f6',
  backgroundImage: 'linear-gradient(45deg,#e5e7eb 25%,transparent 25%),linear-gradient(-45deg,#e5e7eb 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e7eb 75%),linear-gradient(-45deg,transparent 75%,#e5e7eb 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0,0 8px,8px -8px,-8px 0',
}

export function WaveformDesigner({ state }) {
  const { audio, file } = state
  const [options, setOptions] = useState(() => defaultsFor(WAVEFORM_OPTIONS))
  const values = useMemo(() => effectiveValues(WAVEFORM_OPTIONS, options), [options])
  const canvasRef = useRef(null)
  const [message, setMessage] = useState('')

  const channels = useMemo(() => pickChannels(audio.channels, values.channel), [audio, values.channel])
  const index = useMemo(() => buildPeakIndex(channels), [channels])

  const { style, barWidth, gap, rounded, measure, normalise } = values
  const width = Math.round(values.width)
  const height = Math.round(values.height)
  const shapes = useMemo(() => {
    if (style === 'classic') {
      const peaks = peaksForRange(index, channels, 0, index.length, width)
      let top = 0
      for (const v of peaks) top = Math.max(top, Math.abs(v))
      return waveformShapes({ style, width, height, peaks, scale: normalise && top > 0 ? 1 / top : 1 })
    }
    const { count } = barLayout(width, barWidth, gap)
    const levels = barLevels(index, channels, count, { measure, normalise })
    return waveformShapes({ style, width, height, barWidth, gap, rounded, levels })
  }, [index, channels, style, width, height, barWidth, gap, rounded, measure, normalise])

  const fill = usableColor(values.color, 'color')
  const fill2 = values.gradient ? usableColor(values.color2, 'color2') : null
  const background = values.background === 'color' ? usableColor(values.backgroundColor, 'backgroundColor') : null
  const unknownColor = [values.color, values.gradient && values.color2, values.background === 'color' && values.backgroundColor]
    .some(value => value !== false && !isUsableColor(value))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, width, height)
    if (background) {
      ctx.fillStyle = background
      ctx.fillRect(0, 0, width, height)
    }
    ctx.fillStyle = fill
    if (fill2) {
      // addColorStop throws on a colour the canvas cannot read; keep the plain fill then.
      try {
        const gradient = ctx.createLinearGradient(0, 0, width, 0)
        gradient.addColorStop(0, fill)
        gradient.addColorStop(1, fill2)
        ctx.fillStyle = gradient
      } catch { /* plain fill */ }
    }
    if (shapes.path) {
      ctx.fill(new Path2D(shapes.path))
      return
    }
    for (const r of shapes.rects) {
      ctx.beginPath()
      if (r.r > 0 && typeof ctx.roundRect === 'function') ctx.roundRect(r.x, r.y, r.w, r.h, r.r)
      else ctx.rect(r.x, r.y, r.w, r.h)
      ctx.fill()
    }
  }, [shapes, width, height, background, fill, fill2])

  const name = `${fileStem(file.name)}-waveform`
  const savePng = () => {
    setMessage('')
    const canvas = canvasRef.current
    if (!canvas?.toBlob) { setMessage('This browser cannot save the picture. Try the SVG download instead.'); return }
    canvas.toBlob((blob) => {
      if (blob) downloadData(blob, `${name}.png`, 'image/png')
      else setMessage('The picture could not be made. Try a smaller size, or the SVG download.')
    }, 'image/png')
  }
  const saveSvg = () => {
    const svg = waveformSvg({ width, height, shapes, color: fill, color2: fill2, background })
    downloadData(svg, `${name}.svg`, 'image/svg+xml')
  }

  return (
    <Paper variant="outlined" sx={panelSx}>
      <OptionsForm options={WAVEFORM_OPTIONS} values={options} onChange={setOptions} />
      {unknownColor && (
        <Typography variant="caption" color="text.secondary" role="status">
          A colour is not recognised yet, so its default is shown. Use a colour name or a code such as #1d4ed8.
        </Typography>
      )}
      <Box sx={{ ...checkerboard, borderRadius: 2, border: '1px solid #e5e7eb', p: 1, overflow: 'hidden' }}>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Waveform image, ${width} by ${height} pixels`}
          style={{ display: 'block', width: '100%', height: 'auto', maxWidth: width }}
        />
      </Box>
      <Typography variant="caption" color="text.secondary">{width} × {height} px</Typography>
      {message && <Alert severity="warning" variant="outlined">{message}</Alert>}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button variant="contained" startIcon={<ImageIcon />} onClick={savePng} sx={primarySx}>Download PNG</Button>
        <Button variant="outlined" startIcon={<CodeIcon />} onClick={saveSvg} sx={{ textTransform: 'none' }}>Download SVG</Button>
      </Box>
    </Paper>
  )
}

export default function AudioWaveformTool() {
  const state = useAudioFile()
  return (
    <AudioFilePanel state={state} label="Drop an audio file to draw its waveform" notes={NOTES}>
      <WaveformDesigner state={state} />
    </AudioFilePanel>
  )
}
