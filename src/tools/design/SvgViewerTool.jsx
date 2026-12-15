// SVG viewer: paste SVG code or open an .svg file and see it drawn, on a
// transparent, light or dark background, at any zoom. Export a PNG at any
// scale, or copy the SVG as a data URI.
//
// Safety: the SVG is shown only through <img> with a data: URL. Images never
// run scripts or load other files, and a data: URL (unlike a blob: URL) has no
// origin, so the SVG cannot reach this page even if opened on its own.
import React, { useDeferredValue, useMemo, useRef, useState } from 'react'
import { Paper, Box, TextField, Button, Typography, Alert, ToggleButton, ToggleButtonGroup, MenuItem } from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import DownloadIcon from '@mui/icons-material/Download'
import { CopyButton, downloadData, StatGrid, panelSx } from '../shells/common'
import { CHECKERBOARD } from './DesignParts'
import { parseSvg, svgSize, ensureSvgNamespaces, setSvgSize, base64Utf8, utf8Length, MAX_SVG_CHARS } from '../../specs/design/svg-tools.js'
import { inspectSvg } from '../../specs/design/svg-inspect.js'
import { svgDataUri } from '../../specs/design/shared.js'
import { formatBytes, formatNumber } from '../../specs/util.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.82rem' }
const MAX_PNG_SIDE = 8192

const BACKGROUNDS = {
  checker: { label: 'Transparent', css: CHECKERBOARD },
  light: { label: 'White', css: '#ffffff' },
  dark: { label: 'Dark', css: '#111827' },
}

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
  <defs>
    <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fde68a"/>
      <stop offset="1" stop-color="#f97316"/>
    </linearGradient>
  </defs>
  <circle cx="80" cy="70" r="44" fill="url(#sun)"/>
  <path d="M10 128 Q45 96 80 128 T150 128 V150 H10 Z" fill="#0ea5e9"/>
  <path d="M10 140 Q45 112 80 140 T150 140 V150 H10 Z" fill="#0369a1"/>
</svg>`

function baseName(name) {
  return (name || 'image').replace(/\.svg$/i, '').replace(/[\\/:*?"<>|]+/g, '-') || 'image'
}

export default function SvgViewerTool() {
  const [code, setCode] = useState('')
  const [fileName, setFileName] = useState('')
  const [background, setBackground] = useState('checker')
  const [zoom, setZoom] = useState('fit')
  const [scale, setScale] = useState(2)
  const [imageFailed, setImageFailed] = useState(false)
  const [message, setMessage] = useState('')
  const fileInput = useRef(null)
  const source = useDeferredValue(code)

  const parsed = useMemo(() => (source.trim() ? parseSvg(source) : null), [source])
  const ok = parsed && !parsed.error
  const display = useMemo(() => (ok ? ensureSvgNamespaces(source) : ''), [ok, source])
  const src = useMemo(() => (display ? svgDataUri(display, { compact: false }) : ''), [display])
  const size = useMemo(() => (ok ? svgSize(parsed.root.attrs) : null), [ok, parsed])
  const report = useMemo(() => (ok ? inspectSvg(source) : null), [ok, source])

  const load = async file => {
    if (!file) return
    setMessage('')
    if (file.size > MAX_SVG_CHARS) {
      setMessage('This file is too large to view here.')
      return
    }
    setFileName(file.name)
    setImageFailed(false)
    setCode(await file.text())
  }

  const exportPng = async () => {
    setMessage('')
    try {
      const width = Math.round(size.width * scale)
      const height = Math.round(size.height * scale)
      if (width > MAX_PNG_SIDE || height > MAX_PNG_SIDE) {
        setMessage(`That would be ${formatNumber(width)} × ${formatNumber(height)} pixels; browsers cannot make images over ${formatNumber(MAX_PNG_SIDE)} pixels on a side. Choose a smaller scale.`)
        return
      }
      const img = new Image()
      img.src = svgDataUri(setSvgSize(display, size.width, size.height), { compact: false })
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, width)
      canvas.height = Math.max(1, height)
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(blob => {
        if (blob) downloadData(blob, `${baseName(fileName)}.png`)
        else setMessage('The PNG could not be made in this browser.')
      }, 'image/png')
    } catch {
      setMessage('This SVG could not be turned into a PNG. SVGs that contain HTML (foreignObject) cannot be exported by some browsers.')
    }
  }

  const imageStyle = zoom === 'fit'
    ? { width: '100%', height: 'auto', maxHeight: 520, objectFit: 'contain' }
    : { width: size ? size.width * zoom : undefined, height: size ? size.height * zoom : undefined, maxWidth: 'none' }

  const hasScript = Boolean(report && (report.scripts || report.handlers.size || report.jsLinks))
  const hasLinks = Boolean(report && report.externalImages.length)
  const risks = [hasScript && 'script code', hasLinks && 'links to outside images'].filter(Boolean).join(' and ')

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper
        variant="outlined"
        sx={panelSx}
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); load(e.dataTransfer.files?.[0]) }}
      >
        <TextField
          label="SVG code"
          placeholder="Paste SVG code, drop an .svg file here or open one…"
          value={code}
          onChange={e => { setCode(e.target.value); setImageFailed(false) }}
          multiline
          minRows={6}
          maxRows={14}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <Button size="small" startIcon={<UploadFileIcon />} onClick={() => fileInput.current?.click()} sx={{ textTransform: 'none' }}>Open file</Button>
          <input ref={fileInput} type="file" hidden accept=".svg,image/svg+xml" onChange={e => { load(e.target.files?.[0]); e.target.value = '' }} />
          <Button size="small" onClick={() => { setCode(SAMPLE); setFileName('example.svg'); setImageFailed(false) }} sx={{ textTransform: 'none' }}>Try an example</Button>
          {code && <Button size="small" color="inherit" onClick={() => { setCode(''); setFileName(''); setMessage('') }} sx={{ textTransform: 'none' }}>Clear</Button>}
          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>{formatNumber(code.length)} characters</Typography>
        </Box>
      </Paper>

      {parsed?.error && <Alert severity="error" variant="outlined">{parsed.error}</Alert>}
      {message && !ok && <Alert severity="warning" variant="outlined">{message}</Alert>}

      {ok && (
        <Paper variant="outlined" sx={panelSx}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', justifyContent: 'space-between' }}>
            <ToggleButtonGroup size="small" exclusive value={background} onChange={(_, v) => v && setBackground(v)} aria-label="Background">
              {Object.entries(BACKGROUNDS).map(([key, b]) => <ToggleButton key={key} value={key} sx={{ textTransform: 'none', px: 1.5 }}>{b.label}</ToggleButton>)}
            </ToggleButtonGroup>
            <ToggleButtonGroup size="small" exclusive value={zoom} onChange={(_, v) => v && setZoom(v)} aria-label="Zoom">
              {['fit', 0.5, 1, 2, 4].map(z => <ToggleButton key={z} value={z} sx={{ textTransform: 'none', px: 1.25 }}>{z === 'fit' ? 'Fit' : `${z * 100}%`}</ToggleButton>)}
            </ToggleButtonGroup>
          </Box>
          <Box sx={{ background: BACKGROUNDS[background].css, borderRadius: 2, border: '1px solid #e5e7eb', minHeight: 240, maxHeight: 560, overflow: 'auto', display: 'flex', alignItems: zoom === 'fit' ? 'center' : 'flex-start', justifyContent: zoom === 'fit' ? 'center' : 'flex-start', p: 2 }}>
            {!imageFailed && (
              <img src={src} alt={fileName ? `Preview of ${fileName}` : 'SVG preview'} style={imageStyle} onError={() => setImageFailed(true)} onLoad={() => setImageFailed(false)} />
            )}
            {imageFailed && <Typography variant="body2" color="text.secondary">The browser could not draw this SVG. It may use features that images do not support.</Typography>}
          </Box>

          <StatGrid stats={[
            { label: 'Display size', value: `${formatNumber(size.width, 2)} × ${formatNumber(size.height, 2)}`, hint: `px, from ${size.source}` },
            { label: 'File size', value: formatBytes(utf8Length(source)) },
            { label: 'Elements', value: formatNumber(report.elements) },
            { label: 'viewBox', value: parsed.root.attrs.viewBox || 'none' },
          ]} />

          {risks && (
            <Alert severity="info" variant="outlined">
              This SVG contains {risks}. The preview is an image, so scripts do not run and outside files are not loaded.
            </Alert>
          )}

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <TextField select size="small" label="PNG size" value={scale} onChange={e => setScale(Number(e.target.value))} sx={{ minWidth: 190 }}>
              {[0.5, 1, 2, 3, 4, 8].map(s => (
                <MenuItem key={s} value={s}>{`${s}× (${formatNumber(Math.round(size.width * s))} × ${formatNumber(Math.round(size.height * s))})`}</MenuItem>
              ))}
            </TextField>
            <Button variant="contained" size="small" startIcon={<DownloadIcon />} onClick={exportPng} disabled={imageFailed} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>
              Download PNG
            </Button>
            <Button variant="outlined" size="small" startIcon={<DownloadIcon />} onClick={() => downloadData(source, `${baseName(fileName)}.svg`, 'image/svg+xml')} sx={{ textTransform: 'none' }}>
              Download SVG
            </Button>
            <CopyButton text={src} label="Copy data URI" />
            <CopyButton text={`data:image/svg+xml;base64,${base64Utf8(display)}`} label="Copy Base64" />
          </Box>
          {message && <Alert severity="warning" variant="outlined">{message}</Alert>}
        </Paper>
      )}
    </Box>
  )
}
