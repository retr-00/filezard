// Video Screenshot: play or scrub a video, step frame by frame, and save the frame on
// screen as a full-resolution PNG, JPEG or WebP image. Uses the browser's own video
// player and a canvas, so it needs no WebCodecs.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, Typography, TextField, MenuItem, IconButton, Tooltip, Link } from '@mui/material'
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera'
import SkipPreviousIcon from '@mui/icons-material/SkipPrevious'
import SkipNextIcon from '@mui/icons-material/SkipNext'
import DownloadIcon from '@mui/icons-material/Download'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { panelSx, SpecNotes, downloadData } from '../../shells/common'
import { VIDEO_ACCEPT, stemOf } from '../../../specs/media/media-video-names.js'
import { openInput, probe } from '../../../specs/media/media-video-engine.js'
import { formatTime, fileTimestamp } from '../../../specs/media/media-video-time.js'
import { sizeLabel } from '../../../specs/media/media-video-math.js'
import { useObjectUrl, TimeField, primarySx, quietSx } from './parts'

const FORMATS = [
  { value: 'image/png', label: 'PNG (lossless)', ext: 'png' },
  { value: 'image/jpeg', label: 'JPEG (smaller)', ext: 'jpg' },
  { value: 'image/webp', label: 'WebP (smallest)', ext: 'webp' },
]
const EXT_OF = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export default function VideoScreenshotTool() {
  const [file, setFile] = useState(null)
  const [fps, setFps] = useState(30)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [ready, setReady] = useState(false)
  const [playError, setPlayError] = useState(false)
  const [format, setFormat] = useState('image/png')
  const [shots, setShots] = useState([])
  const [message, setMessage] = useState('')
  const videoRef = useRef(null)
  const shotsRef = useRef(shots)
  shotsRef.current = shots
  const shotId = useRef(0)
  const loadId = useRef(0)
  const url = useObjectUrl(file)

  useEffect(() => () => shotsRef.current.forEach(s => URL.revokeObjectURL(s.url)), [])

  const choose = async (files) => {
    const next = files[0]
    if (!next) return
    const id = ++loadId.current
    setFile(next)
    setReady(false)
    setPlayError(false)
    setCurrent(0)
    setDuration(0)
    setMessage('')
    setFps(30)
    // The frame rate sets the size of a frame step. Reading it needs no decoding.
    let input = null
    try {
      input = await openInput(next)
      const facts = await probe(input, { fps: true })
      // A file chosen since then has its own frame rate.
      if (id === loadId.current && facts.video?.fps > 0) setFps(facts.video.fps)
    } catch {
      // Not readable by mediabunny; the player may still play it. Keep 30 fps steps.
    } finally {
      input?.dispose()
    }
  }

  const startOver = () => {
    loadId.current++
    setFile(null)
    setReady(false)
  }

  const step = (frames) => {
    const v = videoRef.current
    if (!v) return
    v.pause()
    const t = Math.min(v.duration || Infinity, Math.max(0, v.currentTime + frames / fps))
    v.currentTime = t
    setCurrent(t)
  }

  const goTo = (t) => {
    const v = videoRef.current
    if (!v) return
    v.pause()
    v.currentTime = t
    setCurrent(t)
  }

  const capture = () => {
    const v = videoRef.current
    setMessage('')
    if (!v || v.readyState < 2 || !v.videoWidth) {
      setMessage('The video is not ready yet. Wait a moment, or press play once, and try again.')
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
    const time = v.currentTime
    canvas.toBlob((blob) => {
      if (!blob) { setMessage('The frame could not be saved in this format. Try PNG.'); return }
      const ext = EXT_OF[blob.type] || 'png'
      if (blob.type !== format) setMessage(`This browser cannot save ${FORMATS.find(f => f.value === format)?.label.split(' ')[0]} images, so PNG was used.`)
      const shot = {
        id: ++shotId.current, blob, url: URL.createObjectURL(blob), time, width: canvas.width, height: canvas.height,
        name: `${stemOf(file.name)}-${fileTimestamp(time)}.${ext}`,
      }
      setShots(prev => [shot, ...prev])
    }, format, 0.92)
  }

  const remove = id => setShots((prev) => {
    const gone = prev.find(s => s.id === id)
    if (gone) URL.revokeObjectURL(gone.url)
    return prev.filter(s => s.id !== id)
  })

  const downloadAll = async () => {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    const used = new Set()
    for (const s of shots) {
      let name = s.name
      for (let n = 2; used.has(name); n++) name = s.name.replace(/(\.\w+)$/, ` (${n})$1`)
      used.add(name)
      zip.file(name, s.blob)
    }
    downloadData(await zip.generateAsync({ type: 'blob' }), `${stemOf(file.name)}-screenshots.zip`, 'application/zip')
  }

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept={VIDEO_ACCEPT} onFiles={choose} label="Drop a video to take screenshots from" />
        <SpecNotes notes="Uses your browser’s own video player, so it works with any video your browser can play. Your video never leaves this device." />
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <FilePreview file={file} onRemove={startOver} />
        {playError ? (
          <Alert severity="warning" variant="outlined">
            This browser cannot play this video, so it cannot take screenshots from it. Try <Link href="#/tool/video-frame-extractor">Video Frame Extractor</Link>, which decodes more formats, or another browser.
          </Alert>
        ) : (
          <video
            ref={videoRef}
            src={url}
            controls
            playsInline
            preload="auto"
            onLoadedData={() => { setReady(true); setDuration(videoRef.current?.duration || 0) }}
            onTimeUpdate={() => setCurrent(videoRef.current?.currentTime || 0)}
            onSeeked={() => setCurrent(videoRef.current?.currentTime || 0)}
            onError={() => setPlayError(true)}
            aria-label="Video to take screenshots from"
            style={{ display: 'block', width: '100%', maxHeight: 480, borderRadius: 8, background: '#000' }}
          />
        )}
        {!playError && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Tooltip title="Back one frame">
                <span><IconButton aria-label="Back one frame" onClick={() => step(-1)} disabled={!ready}><SkipPreviousIcon /></IconButton></span>
              </Tooltip>
              <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', minWidth: 96, textAlign: 'center' }}>
                {formatTime(current)}
              </Typography>
              <Tooltip title="Forward one frame">
                <span><IconButton aria-label="Forward one frame" onClick={() => step(1)} disabled={!ready}><SkipNextIcon /></IconButton></span>
              </Tooltip>
              <Button variant="contained" disableElevation startIcon={<PhotoCameraIcon />} onClick={capture} disabled={!ready} sx={{ ...primarySx, ml: { sm: 'auto' } }}>
                Capture this frame
              </Button>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <TimeField label="Go to time" value={current} max={duration || Infinity} onCommit={goTo} disabled={!ready} helperText={`One frame step is ${(1 / fps).toFixed(3)} s (${Math.round(fps * 1000) / 1000} fps)`} />
              <TextField select size="small" label="Save as" value={format} onChange={e => setFormat(e.target.value)}>
                {FORMATS.map(f => <MenuItem key={f.value} value={f.value}>{f.label}</MenuItem>)}
              </TextField>
            </Box>
          </>
        )}
        {message && <Alert severity="warning" variant="outlined" onClose={() => setMessage('')}>{message}</Alert>}
        <SpecNotes notes="Frames are saved at the video’s full resolution. Pause on the moment you want, use the frame buttons to fine-tune, then capture." />
      </Paper>

      {shots.length > 0 && (
        <Paper variant="outlined" sx={panelSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
            <Typography fontWeight={700}>{shots.length} screenshot{shots.length === 1 ? '' : 's'}</Typography>
            <Box sx={{ display: 'flex', gap: 1 }}>
              {shots.length > 1 && <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={downloadAll} sx={quietSx}>Download all (ZIP)</Button>}
              <Button size="small" color="inherit" onClick={() => { shots.forEach(s => URL.revokeObjectURL(s.url)); setShots([]) }} sx={quietSx}>Clear all</Button>
            </Box>
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
            {shots.map(s => (
              <Box key={s.id} sx={{ border: '1px solid #eee', borderRadius: 2, overflow: 'hidden', bgcolor: '#fff' }}>
                <Box component="img" src={s.url} alt={`Frame at ${formatTime(s.time)}`} sx={{ width: '100%', display: 'block', aspectRatio: `${s.width} / ${s.height}`, objectFit: 'contain', bgcolor: '#000' }} />
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.5, gap: 0.5 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="caption" sx={{ display: 'block', fontWeight: 600 }}>{formatTime(s.time)}</Typography>
                    <Typography variant="caption" color="text.secondary">{sizeLabel(s.width, s.height)}</Typography>
                  </Box>
                  <Box sx={{ flexShrink: 0 }}>
                    <Tooltip title="Download"><IconButton size="small" aria-label={`Download ${s.name}`} onClick={() => downloadData(s.blob, s.name, s.blob.type)}><DownloadIcon fontSize="small" /></IconButton></Tooltip>
                    <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete ${s.name}`} onClick={() => remove(s.id)}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
                  </Box>
                </Box>
              </Box>
            ))}
          </Box>
          <Typography variant="caption" color="text.secondary">Screenshots stay in this page until you download them; they are gone when you leave or reload.</Typography>
        </Paper>
      )}
    </Box>
  )
}
