// Trim Video: play the video, mark where the part you want starts and ends, and save
// it. "Fast" copies the streams (no quality loss, cuts on key frames); "Exact"
// re-encodes the picture so the cut lands on the chosen frame.
import React, { useRef, useState } from 'react'
import { Paper, Box, Button, Alert, Typography, Slider, RadioGroup, FormControlLabel, Radio, FormLabel, FormControl } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import ContentCutIcon from '@mui/icons-material/ContentCut'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { panelSx, SpecNotes } from '../../shells/common'
import { VIDEO_ACCEPT, sameContainer } from '../../../specs/media/media-video-names.js'
import {
  openInput, probe, convertFile, canReencodeVideo, NO_VIDEO_CODECS, friendlyError, sizeResult, trimPlan, shownSpan, trimNote,
} from '../../../specs/media/media-video-engine.js'
import { formatTime, formatDuration } from '../../../specs/media/media-video-time.js'
import { useObjectUrl, TimeField, useJob, JobProgress, OutputCard, primarySx, quietSx, NoCodecsAlert } from './parts'

const MIN_LENGTH = 0.1

export default function TrimVideoTool() {
  const [file, setFile] = useState(null)
  const [info, setInfo] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [range, setRange] = useState([0, 0])
  const [mode, setMode] = useState('fast')
  const [current, setCurrent] = useState(0)
  const [playable, setPlayable] = useState(true)
  const videoRef = useRef(null)
  const stopAt = useRef(null)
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
    setLoadError('')
    setPlayable(true)
    setCurrent(0)
    let input = null
    try {
      input = await openInput(next)
      const facts = await probe(input, { fps: true })
      if (id !== loadId.current) return
      if (!facts.video) { setLoadError('This file has no video picture, only sound.'); return }
      if (!(facts.duration > 0)) { setLoadError('The length of this video could not be read.'); return }
      setInfo({ duration: facts.duration, fps: facts.video.fps || 30, container: sameContainer(facts.formatName) })
      setRange([0, facts.duration])
    } catch (e) {
      if (id === loadId.current) setLoadError(friendlyError(e))
    } finally {
      input?.dispose()
    }
  }

  const startOver = () => {
    loadId.current++
    job.reset()
    setFile(null)
    setInfo(null)
    setLoadError('')
  }

  const seek = (t) => {
    const v = videoRef.current
    if (v && Number.isFinite(t)) {
      stopAt.current = null
      v.currentTime = t
      setCurrent(t)
    }
  }

  const setStart = (t) => {
    const start = Math.min(Math.max(0, t), range[1] - MIN_LENGTH)
    setRange([Math.max(0, start), range[1]])
    seek(start)
  }
  const setEnd = (t) => {
    const end = Math.max(Math.min(info.duration, t), range[0] + MIN_LENGTH)
    setRange([range[0], Math.min(info.duration, end)])
    seek(end)
  }

  const playSelection = () => {
    const v = videoRef.current
    if (!v) return
    v.currentTime = range[0]
    stopAt.current = range[1]
    v.play().catch(() => {})
  }

  const onTime = () => {
    const v = videoRef.current
    if (!v) return
    setCurrent(v.currentTime)
    if (stopAt.current !== null && v.currentTime >= stopAt.current) {
      v.pause()
      stopAt.current = null
    }
  }

  const trim = () => job.run(async ({ progress, signal }) => {
    const [start, end] = range
    if (end - start < MIN_LENGTH) return { error: `Choose a part at least ${MIN_LENGTH} seconds long.` }
    if (start <= 0.001 && end >= info.duration - 0.001) return { error: 'The whole video is selected. Move the start or the end first.' }
    const exact = mode === 'exact'
    if (exact && !codecs) return { error: NO_VIDEO_CODECS }
    const out = await convertFile(file, trimPlan({ start, end, exact, container: info.container }), { progress, signal })
    if (!out) return null
    // A fast trim starts at the key frame before the start; WebM and MKV show those frames, so read the real length back.
    const span = await shownSpan(out.data)
    const length = span ? span.end - span.start : end - start
    return sizeResult(file, out, [
      { label: 'Kept', value: `${formatTime(start, 2)} – ${formatTime(end, 2)}` },
      { label: 'New length', value: formatDuration(length) },
    ], [trimNote({ exact, early: length - (end - start), container: out.container })])
  })

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept={VIDEO_ACCEPT} onFiles={choose} label="Drop a video to trim" />
        <SpecNotes notes={['Works with MP4, MOV, WebM, MKV and MPEG-TS videos. Your video is processed on this device and never uploaded.']} />
      </Box>
    )
  }

  const duration = info?.duration || 0
  const [start, end] = range
  const result = job.result

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <FilePreview file={file} onRemove={job.busy ? undefined : startOver} />
        {loadError && <Alert severity="error" variant="outlined">{loadError}</Alert>}
        {!loadError && !info && <Typography variant="body2" color="text.secondary">Reading the video…</Typography>}
        {info && (
          <>
            {playable ? (
              <video
                ref={videoRef}
                src={url}
                controls
                playsInline
                preload="metadata"
                onTimeUpdate={onTime}
                onSeeked={onTime}
                onError={() => setPlayable(false)}
                aria-label="Video preview"
                style={{ display: 'block', width: '100%', maxHeight: 420, borderRadius: 8, background: '#000' }}
              />
            ) : (
              <Alert severity="warning" variant="outlined">This browser cannot play this video, so there is no preview. You can still trim it by typing the start and end times.</Alert>
            )}

            <Box sx={{ px: 1 }}>
              <Slider
                value={range}
                min={0}
                max={duration}
                step={0.01}
                disableSwap
                onChange={(_, value, thumb) => {
                  let [s, e] = value
                  if (e - s < MIN_LENGTH) {
                    if (thumb === 0) s = Math.max(0, e - MIN_LENGTH)
                    else e = Math.min(duration, s + MIN_LENGTH)
                  }
                  setRange([s, e])
                  const v = videoRef.current
                  if (v) { stopAt.current = null; v.currentTime = thumb === 0 ? s : e }
                }}
                valueLabelDisplay="auto"
                valueLabelFormat={v => formatTime(v, 2)}
                getAriaLabel={i => (i === 0 ? 'Start of the part to keep' : 'End of the part to keep')}
                getAriaValueText={v => formatTime(v)}
                disabled={job.busy}
              />
              <Typography variant="caption" color="text.secondary">
                Keeping {formatTime(start)} to {formatTime(end)}: {formatDuration(end - start)} of {formatDuration(duration)}. Now at {formatTime(current)}.
              </Typography>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                <TimeField label="Start" value={start} max={Math.max(0, end - MIN_LENGTH)} onCommit={setStart} disabled={job.busy} />
                <Button size="small" variant="outlined" onClick={() => setStart(current)} disabled={job.busy || !playable} sx={{ ...quietSx, whiteSpace: 'nowrap', mt: 0.5 }}>Start here</Button>
              </Box>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                <TimeField label="End" value={end} min={start + MIN_LENGTH} max={duration} onCommit={setEnd} disabled={job.busy} />
                <Button size="small" variant="outlined" onClick={() => setEnd(current)} disabled={job.busy || !playable} sx={{ ...quietSx, whiteSpace: 'nowrap', mt: 0.5 }}>End here</Button>
              </Box>
            </Box>
            {playable && (
              <Button variant="outlined" startIcon={<PlayArrowIcon />} onClick={playSelection} disabled={job.busy} sx={{ ...quietSx, alignSelf: 'flex-start' }}>
                Play the part you keep
              </Button>
            )}

            <FormControl>
              <FormLabel id="trim-mode" sx={{ fontSize: '0.875rem' }}>How to cut</FormLabel>
              <RadioGroup aria-labelledby="trim-mode" value={mode} onChange={e => setMode(e.target.value)}>
                <FormControlLabel value="fast" disabled={job.busy} control={<Radio size="small" />} label={<Typography variant="body2">Fast: no re-encoding and no quality loss; the cut snaps to the nearest key frame</Typography>} />
                <FormControlLabel value="exact" disabled={job.busy} control={<Radio size="small" />} label={<Typography variant="body2">Exact: re-encodes the picture so the cut lands on the chosen frame (slower)</Typography>} />
              </RadioGroup>
            </FormControl>
            <NoCodecsAlert show={mode === 'exact' && !codecs}>{NO_VIDEO_CODECS} Fast trimming still works.</NoCodecsAlert>

            {job.busy && <JobProgress progress={job.progress} onStop={job.stop} />}
            <Button variant="contained" disableElevation startIcon={<ContentCutIcon />} onClick={trim} disabled={job.busy} sx={{ ...primarySx, py: 1.2 }}>
              {job.busy ? 'Trimming…' : 'Trim video'}
            </Button>
          </>
        )}
        <SpecNotes notes="The trimmed copy keeps the original format when it can (MP4, MOV, WebM or MKV), but not its tags, such as the title, recording date, location and camera model. Your video never leaves this device." />
      </Paper>

      {job.stopped && <Alert severity="info" variant="outlined">Stopped. Nothing was saved.</Alert>}
      {job.error && <Alert severity="error" variant="outlined">{job.error}</Alert>}
      {result?.outputs?.[0] && <OutputCard output={result.outputs[0]} stats={result.stats} note={result.note} title="Your trimmed video" />}
    </Box>
  )
}
