// Crop Video: drag a box over a frame of the video (or type its position and size),
// optionally locked to a shape such as 9:16 or 1:1, and save the cropped video.
// Cropping changes every pixel, so the video is re-encoded with WebCodecs.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, Typography, TextField, MenuItem, Slider } from '@mui/material'
import CropIcon from '@mui/icons-material/Crop'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { panelSx, SpecNotes } from '../../shells/common'
import { VIDEO_ACCEPT } from '../../../specs/media/media-video-names.js'
import { openInput, probe, convertFile, canReencodeVideo, NO_VIDEO_CODECS, friendlyError, sizeResult, Quality } from '../../../specs/media/media-video-engine.js'
import { CROP_RATIOS, clampCrop, centredCrop, dragCrop, sizeLabel, aspectLabel } from '../../../specs/media/media-video-math.js'
import { formatTime } from '../../../specs/media/media-video-time.js'
import { useObjectUrl, useJob, JobProgress, OutputCard, CommitNumberField, primarySx, NoCodecsAlert } from './parts'

const HANDLES = [
  { id: 'nw', sx: { left: -7, top: -7, cursor: 'nwse-resize' } },
  { id: 'n', sx: { left: 'calc(50% - 7px)', top: -7, cursor: 'ns-resize' } },
  { id: 'ne', sx: { right: -7, top: -7, cursor: 'nesw-resize' } },
  { id: 'e', sx: { right: -7, top: 'calc(50% - 7px)', cursor: 'ew-resize' } },
  { id: 'se', sx: { right: -7, bottom: -7, cursor: 'nwse-resize' } },
  { id: 's', sx: { left: 'calc(50% - 7px)', bottom: -7, cursor: 'ns-resize' } },
  { id: 'sw', sx: { left: -7, bottom: -7, cursor: 'nesw-resize' } },
  { id: 'w', sx: { left: -7, top: 'calc(50% - 7px)', cursor: 'ew-resize' } },
]

const QUALITIES = [
  { value: 'very-high', label: 'Very high (larger file)' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium (smaller file)' },
]

export default function CropVideoTool() {
  const [file, setFile] = useState(null)
  const [info, setInfo] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [rect, setRect] = useState(null)
  const [ratio, setRatio] = useState('free')
  const [quality, setQuality] = useState('high')
  const [time, setTime] = useState(0)
  const [playable, setPlayable] = useState(true)
  const stageRef = useRef(null)
  const videoRef = useRef(null)
  const drag = useRef(null)
  const loadId = useRef(0)
  const url = useObjectUrl(file)
  const job = useJob()
  const codecs = canReencodeVideo()

  const choose = async (files) => {
    const next = files[0]
    if (!next) return
    const id = ++loadId.current
    job.reset()
    setFile(next)
    setInfo(null)
    setRect(null)
    setLoadError('')
    setPlayable(true)
    setRatio('free')
    let input = null
    try {
      input = await openInput(next)
      const facts = await probe(input)
      if (id !== loadId.current) return
      if (!facts.video) { setLoadError('This file has no video picture.'); return }
      const { width, height } = facts.video
      setInfo({ width, height, duration: facts.duration })
      setRect(centredCrop(width, height, 0))
      setTime(Math.min(1, facts.duration / 2))
    } catch (e) {
      if (id === loadId.current) setLoadError(friendlyError(e))
    } finally {
      input?.dispose()
    }
  }

  // Show a frame a little way in, so the first (often black) frame is not what you crop on.
  useEffect(() => {
    const v = videoRef.current
    if (v && info && Number.isFinite(time)) v.currentTime = time
  }, [time, info])

  const startOver = () => {
    loadId.current++
    job.reset()
    setFile(null)
    setInfo(null)
    setRect(null)
  }

  const ratioValue = CROP_RATIOS.find(r => r.value === ratio)?.ratio || 0

  const startDrag = handle => (e) => {
    if (job.busy || !stageRef.current) return
    e.preventDefault()
    e.stopPropagation()
    const box = stageRef.current.getBoundingClientRect()
    drag.current = { handle, x: e.clientX, y: e.clientY, rect, scale: info.width / box.width }
    stageRef.current.setPointerCapture?.(e.pointerId)
  }
  const onMove = (e) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x) * d.scale
    const dy = (e.clientY - d.y) * d.scale
    setRect(dragCrop(d.rect, d.handle, dx, dy, info.width, info.height, ratioValue))
  }
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    setRect(r => clampCrop(r, info.width, info.height))
  }

  const pickRatio = (value) => {
    setRatio(value)
    const r = CROP_RATIOS.find(x => x.value === value)?.ratio || 0
    if (r) setRect(centredCrop(info.width, info.height, r))
  }

  const setField = (key, raw) => {
    const n = Number(raw)
    if (!Number.isFinite(n)) return
    const next = { ...rect, [key]: n }
    if (ratioValue && key === 'width') next.height = n / ratioValue
    if (ratioValue && key === 'height') next.width = n * ratioValue
    setRect(clampCrop(next, info.width, info.height))
  }

  const crop = () => job.run(async ({ progress, signal }) => {
    if (!codecs) return { error: NO_VIDEO_CODECS }
    const area = clampCrop(rect, info.width, info.height)
    if (area.width >= info.width - 1 && area.height >= info.height - 1) return { error: 'The box covers the whole picture. Make it smaller first.' }
    const out = await convertFile(file, {
      container: 'same',
      video: { crop: area, quality: new Quality(quality) },
      requireVideo: true,
      suffix: 'cropped',
      label: 'Cropping',
    }, { progress, signal })
    if (!out) return null
    return sizeResult(file, out, [{ label: 'Picture', value: `${sizeLabel(info.width, info.height)} → ${sizeLabel(area.width, area.height)}` }])
  })

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept={VIDEO_ACCEPT} onFiles={choose} label="Drop a video to crop" />
        <NoCodecsAlert show={!codecs}>{NO_VIDEO_CODECS}</NoCodecsAlert>
        <SpecNotes notes="Works with MP4, MOV, WebM, MKV and MPEG-TS videos. Your video is processed on this device and never uploaded." />
      </Box>
    )
  }

  const pct = (v, total) => `${(v / total) * 100}%`
  const result = job.result

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <FilePreview file={file} onRemove={job.busy ? undefined : startOver} />
        {loadError && <Alert severity="error" variant="outlined">{loadError}</Alert>}
        {!loadError && !info && <Typography variant="body2" color="text.secondary">Reading the video…</Typography>}
        {info && rect && (
          <>
            {!playable && <Alert severity="warning" variant="outlined">This browser cannot show this video, so there is no picture to crop on. You can still type the area below.</Alert>}
            <Box
              ref={stageRef}
              onPointerMove={onMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              sx={{
                position: 'relative', width: '100%', maxWidth: `calc(60vh * ${info.width / info.height})`, mx: 'auto',
                aspectRatio: `${info.width} / ${info.height}`, overflow: 'hidden', borderRadius: 1, bgcolor: '#111827',
                touchAction: 'none', userSelect: 'none',
              }}
            >
              {playable && (
                <video
                  ref={videoRef}
                  src={url}
                  muted
                  playsInline
                  preload="auto"
                  onLoadedMetadata={() => { if (videoRef.current) videoRef.current.currentTime = time }}
                  onError={() => setPlayable(false)}
                  aria-label="Frame of the video to crop"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', pointerEvents: 'none' }}
                />
              )}
              <Box
                role="group"
                aria-label={`Crop area, ${sizeLabel(rect.width, rect.height)} pixels`}
                onPointerDown={startDrag('move')}
                sx={{
                  position: 'absolute', left: pct(rect.left, info.width), top: pct(rect.top, info.height),
                  width: pct(rect.width, info.width), height: pct(rect.height, info.height),
                  outline: '2px solid #fff', boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)', cursor: job.busy ? 'default' : 'move',
                  backgroundImage: 'linear-gradient(to right, transparent 33%, rgba(255,255,255,0.35) 33%, rgba(255,255,255,0.35) calc(33% + 1px), transparent calc(33% + 1px), transparent 66%, rgba(255,255,255,0.35) 66%, rgba(255,255,255,0.35) calc(66% + 1px), transparent calc(66% + 1px)), linear-gradient(to bottom, transparent 33%, rgba(255,255,255,0.35) 33%, rgba(255,255,255,0.35) calc(33% + 1px), transparent calc(33% + 1px), transparent 66%, rgba(255,255,255,0.35) 66%, rgba(255,255,255,0.35) calc(66% + 1px), transparent calc(66% + 1px))',
                }}
              >
                {HANDLES.map(h => (
                  <Box
                    key={h.id}
                    onPointerDown={startDrag(h.id)}
                    aria-hidden
                    sx={{
                      position: 'absolute', width: 14, height: 14, bgcolor: '#fff', border: '1px solid #374151', borderRadius: '3px', ...h.sx,
                      // A fingertip needs more than 14 px (half of it at the frame's edge): a larger, invisible touch area.
                      '@media (pointer: coarse)': { '&::before': { content: '""', position: 'absolute', inset: -12 } },
                    }}
                  />
                ))}
              </Box>
            </Box>
            {playable && info.duration > 0 && (
              <Box sx={{ px: 1 }}>
                <Typography variant="caption" color="text.secondary">Frame shown: {formatTime(time)}</Typography>
                <Slider size="small" value={time} min={0} max={info.duration} step={0.01} onChange={(_, v) => setTime(v)} aria-label="Frame shown" disabled={job.busy} />
              </Box>
            )}

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5 }}>
              {[['left', 'Left (x)'], ['top', 'Top (y)'], ['width', 'Width'], ['height', 'Height']].map(([key, label]) => (
                <CommitNumberField
                  key={key}
                  label={label}
                  value={rect[key]}
                  unit="px"
                  step={key === 'width' || key === 'height' ? 2 : 1}
                  disabled={job.busy}
                  onCommit={n => setField(key, n)}
                />
              ))}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <TextField select size="small" label="Shape" value={ratio} onChange={e => pickRatio(e.target.value)} disabled={job.busy}>
                {CROP_RATIOS.map(r => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Quality" value={quality} onChange={e => setQuality(e.target.value)} disabled={job.busy}>
                {QUALITIES.map(q => <MenuItem key={q.value} value={q.value}>{q.label}</MenuItem>)}
              </TextField>
            </Box>
            <Typography variant="caption" color="text.secondary">
              The video is {sizeLabel(info.width, info.height)}. Keeping {sizeLabel(Math.round(rect.width), Math.round(rect.height))} ({aspectLabel(rect.width, rect.height)}). Sizes are rounded to even numbers, which video encoders need.
            </Typography>
            <NoCodecsAlert show={!codecs}>{NO_VIDEO_CODECS}</NoCodecsAlert>
            {job.busy && <JobProgress progress={job.progress} onStop={job.stop} />}
            <Button variant="contained" disableElevation startIcon={<CropIcon />} onClick={crop} disabled={job.busy || !codecs} sx={{ ...primarySx, py: 1.2 }}>
              {job.busy ? 'Cropping…' : 'Crop video'}
            </Button>
          </>
        )}
        <SpecNotes notes="Cropping re-encodes the video, which can take a few minutes for long or high-resolution videos; keep this tab open. The sound is copied unchanged when it can be. The new file leaves out the original’s tags, such as the title, recording date, location and camera model. Your video never leaves this device." />
      </Paper>

      {job.stopped && <Alert severity="info" variant="outlined">Stopped. Nothing was saved.</Alert>}
      {job.error && <Alert severity="error" variant="outlined">{job.error}</Alert>}
      {result?.outputs?.[0] && <OutputCard output={result.outputs[0]} stats={result.stats} note={result.note} title="Your cropped video" />}
    </Box>
  )
}
