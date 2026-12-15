// White, pink and brown noise: a 10-second loop made in the browser (noise.js),
// crossfaded so the seam cannot be heard, played through Web Audio. Optional sleep
// timer that fades out on the audio clock, so it works with the screen off.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, Slider, Alert, TextField, MenuItem, ButtonBase } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { panelSx } from '../shells/common'
import { NOISE_TYPES, SLEEP_TIMERS, makeNoise } from '../../specs/utility/noise.js'
import { volumeToGain } from '../../specs/utility/tone.js'
import { formatCountdown } from '../../specs/utility/timing.js'
import { useNow, useAudioContext, useDocumentTitle } from './hooks'

const COLORS = { white: '#9ca3af', pink: '#f472b6', brown: '#92400e' }
const LOOP_SECONDS = 10
const FADE_OUT_SECONDS = 30

export default function NoiseGeneratorTool() {
  const [type, setType] = useState('pink')
  const [volume, setVolume] = useState(40)
  const [sleepMinutes, setSleepMinutes] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [endsAt, setEndsAt] = useState(null)
  const [error, setError] = useState('')
  const getAudio = useAudioContext()
  const buffers = useRef(new Map())
  const nodes = useRef({ volume: null, sleep: null, source: null, sourceGain: null })

  const now = useNow(playing && !!endsAt, 500)
  const left = endsAt ? Math.max(0, endsAt - now) : 0
  useDocumentTitle(playing ? `${NOISE_TYPES.find(t => t.value === type).label} noise${endsAt ? ` · ${formatCountdown(left)}` : ''}` : null)

  const bufferFor = (ctx, kind) => {
    if (!buffers.current.has(kind)) {
      const data = makeNoise(kind, LOOP_SECONDS, ctx.sampleRate)
      const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate)
      buffer.copyToChannel(data, 0)
      buffers.current.set(kind, buffer)
    }
    return buffers.current.get(kind)
  }

  // volume gain → sleep gain → speakers; each source has its own gain for fades.
  const ensureChain = ctx => {
    const n = nodes.current
    if (!n.volume) {
      n.volume = ctx.createGain()
      n.sleep = ctx.createGain()
      n.volume.connect(n.sleep).connect(ctx.destination)
    }
    n.volume.gain.setTargetAtTime(volumeToGain(volume, { max: 1 }), ctx.currentTime, 0.05)
    return n
  }

  const fadeOutSource = (ctx, seconds) => {
    const n = nodes.current
    if (!n.source) return
    const t = ctx.currentTime
    n.sourceGain.gain.cancelScheduledValues(t)
    n.sourceGain.gain.setValueAtTime(n.sourceGain.gain.value, t)
    n.sourceGain.gain.linearRampToValueAtTime(0, t + seconds)
    try { n.source.stop(t + seconds + 0.05) } catch { /* already stopped */ }
    n.source = null
    n.sourceGain = null
  }

  const startSource = (ctx, kind, fadeIn) => {
    const n = ensureChain(ctx)
    const source = ctx.createBufferSource()
    source.buffer = bufferFor(ctx, kind)
    source.loop = true
    const gain = ctx.createGain()
    const t = ctx.currentTime
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(1, t + fadeIn)
    source.connect(gain).connect(n.volume)
    // Start at a random point of the loop so each play sounds fresh.
    source.start(t, Math.random() * LOOP_SECONDS)
    n.source = source
    n.sourceGain = gain
  }

  const armSleep = (ctx, minutes) => {
    const g = nodes.current.sleep.gain
    const t = ctx.currentTime
    g.cancelScheduledValues(t)
    g.setValueAtTime(1, t)
    if (!minutes) { setEndsAt(null); return }
    const total = minutes * 60
    g.setValueAtTime(1, t + total - FADE_OUT_SECONDS)
    g.linearRampToValueAtTime(0, t + total)
    setEndsAt(Date.now() + total * 1000)
  }

  const play = () => {
    setError('')
    let ctx
    try { ctx = getAudio() } catch (e) { setError(e?.message || 'This browser cannot play generated sound.'); return }
    startSource(ctx, type, 1.5)
    armSleep(ctx, sleepMinutes)
    setPlaying(true)
  }

  const stop = () => {
    try { fadeOutSource(getAudio(), 0.4) } catch { /* nothing playing */ }
    setPlaying(false)
    setEndsAt(null)
  }

  const chooseType = kind => {
    setType(kind)
    if (!playing) return
    const ctx = getAudio()
    fadeOutSource(ctx, 0.8)
    startSource(ctx, kind, 0.8)
  }

  const chooseSleep = minutes => {
    setSleepMinutes(minutes)
    if (playing) armSleep(getAudio(), minutes)
  }

  useEffect(() => {
    if (playing) ensureChain(getAudio())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume])

  // The sleep timer has run out: the sound has already faded on the audio clock; tidy up.
  useEffect(() => {
    if (playing && endsAt && now >= endsAt) stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now])

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }} role="radiogroup" aria-label="Noise colour">
          {NOISE_TYPES.map(t => {
            const selected = t.value === type
            return (
              <ButtonBase
                key={t.value}
                role="radio"
                aria-checked={selected}
                onClick={() => chooseType(t.value)}
                sx={{ display: 'block', textAlign: 'left', borderRadius: 2, p: 1.5, border: '2px solid', borderColor: selected ? COLORS[t.value] : '#e5e7eb', bgcolor: selected ? `${COLORS[t.value]}14` : '#fff' }}
              >
                <Typography fontWeight={700} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box component="span" sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: COLORS[t.value], display: 'inline-block' }} />
                  {t.label} noise
                </Typography>
                <Typography variant="caption" color="text.secondary">{t.help}</Typography>
              </ButtonBase>
            )
          })}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          {playing
            ? <Button variant="contained" startIcon={<StopIcon />} onClick={stop} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' }, minWidth: 120 }}>Stop</Button>
            : <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={play} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' }, minWidth: 120 }}>Play</Button>}
          {playing && endsAt && <Typography variant="body2" color="text.secondary">Fades out and stops in {formatCountdown(left)}</Typography>}
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3, alignItems: 'center' }}>
          <Box>
            <Typography variant="body2" color="text.secondary" id="noise-volume-label">Volume: <strong>{volume}%</strong></Typography>
            <Slider value={volume} min={0} max={100} onChange={(_, v) => setVolume(v)} aria-labelledby="noise-volume-label" size="small" />
          </Box>
          <TextField select label="Sleep timer" size="small" value={sleepMinutes} onChange={e => chooseSleep(Number(e.target.value))}>
            {SLEEP_TIMERS.map(s => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
          </TextField>
        </Box>
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        <Typography variant="caption" color="text.secondary">
          Keep the volume comfortable, especially with headphones or when sleeping. The sound is made on your device and loops seamlessly; on phones it may stop when the screen locks, depending on the browser.
        </Typography>
      </Paper>
    </Box>
  )
}
