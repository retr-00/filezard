// Metronome. Clicks are scheduled ahead on the Web Audio clock from a fixed anchor
// (metronome.js), the way music software does it, so they stay steady even when the
// page is busy. A short JavaScript timer tops up the queue; in a background tab the
// look-ahead grows so throttled timers never leave a gap.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, Slider, IconButton, TextField, MenuItem, FormControlLabel, Switch, Alert } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import RemoveIcon from '@mui/icons-material/Remove'
import AddIcon from '@mui/icons-material/Add'
import TouchAppIcon from '@mui/icons-material/TouchApp'
import { panelSx } from '../shells/common'
import {
  MIN_BPM, MAX_BPM, SUBDIVISIONS, clampBpm, clickInterval, tempoMarking, createSchedule, nextClickTime, dueClicks, retime, clickPosition, tapTempo,
} from '../../specs/utility/metronome.js'
import { volumeToGain } from '../../specs/utility/tone.js'
import { useAudioContext, useWakeLock } from './hooks'

const SOUNDS = [{ value: 'click', label: 'Click' }, { value: 'beep', label: 'Beep' }, { value: 'wood', label: 'Wood block' }]

// One short synthesised click on the audio clock.
function playClick(ctx, out, time, { downbeat, onBeat, accent, sound }) {
  const strong = downbeat && accent
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  const pitch = { click: [1760, 1320, 990], beep: [1000, 800, 600], wood: [1250, 900, 700] }[sound] || [1760, 1320, 990]
  osc.type = sound === 'beep' ? 'square' : sound === 'wood' ? 'triangle' : 'sine'
  osc.frequency.setValueAtTime(strong ? pitch[0] : onBeat ? pitch[1] : pitch[2], time)
  const peak = strong ? 1 : onBeat ? 0.65 : 0.3
  const length = sound === 'beep' ? 0.07 : sound === 'wood' ? 0.05 : 0.03
  gain.gain.setValueAtTime(0.0001, time)
  gain.gain.exponentialRampToValueAtTime(peak, time + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length)
  osc.connect(gain).connect(out)
  osc.start(time)
  osc.stop(time + length + 0.02)
}

const isTyping = target => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(target.tagName))

export default function MetronomeTool() {
  const [bpm, setBpm] = useState(100)
  const [beats, setBeats] = useState(4)
  const [subdivision, setSubdivision] = useState(1)
  const [accent, setAccent] = useState(true)
  const [sound, setSound] = useState('click')
  const [volume, setVolume] = useState(70)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(null)
  const [error, setError] = useState('')
  const getAudio = useAudioContext()
  const engine = useRef(null)
  const taps = useRef([])
  const settings = useRef({ beats, subdivision, accent, sound })
  settings.current = { beats, subdivision, accent, sound }
  useWakeLock(playing)

  const stop = () => {
    const e = engine.current
    if (!e) return
    clearInterval(e.timer)
    cancelAnimationFrame(e.frame)
    document.removeEventListener('visibilitychange', e.pump)
    const t = e.ctx.currentTime
    // Mutes clicks already queued on the audio clock, then lets the nodes go.
    e.out.gain.setTargetAtTime(0, t, 0.01)
    setTimeout(() => e.out.disconnect(), 2000)
    engine.current = null
    setPlaying(false)
    setCurrent(null)
  }

  const start = () => {
    setError('')
    let ctx
    try { ctx = getAudio() } catch (err) { setError(err?.message || 'This browser cannot play generated sound.'); return }
    stop()
    const out = ctx.createGain()
    out.gain.value = volumeToGain(volume, { max: 0.9 })
    out.connect(ctx.destination)
    const e = { ctx, out, schedule: createSchedule(ctx.currentTime + 0.08, clickInterval(bpm, subdivision)), queue: [], timer: 0, frame: 0, shown: -1, pump: null }
    const pump = () => {
      const s = settings.current
      const horizon = ctx.currentTime + (document.hidden ? 1.5 : 0.12)
      const { clicks, schedule } = dueClicks(e.schedule, horizon)
      e.schedule = schedule
      for (const { index, time } of clicks) {
        // After a stall (busy page, throttled timer) clicks already in the past are skipped,
        // not played all at once; the beat carries on from the next one.
        if (time < ctx.currentTime - 0.005) continue
        const pos = clickPosition(index, s.subdivision, s.beats)
        playClick(ctx, out, time, { ...pos, accent: s.accent, sound: s.sound })
        e.queue.push({ time, index, beat: pos.beat, onBeat: pos.onBeat })
      }
      // Animation frames pause in background tabs; keep only the clicks the display could still need.
      if (e.queue.length > 64) e.queue.splice(0, e.queue.length - 64)
    }
    const draw = () => {
      let latest = null
      while (e.queue.length && e.queue[0].time <= ctx.currentTime) latest = e.queue.shift()
      if (latest && latest.index !== e.shown) {
        e.shown = latest.index
        setCurrent({ beat: latest.beat, onBeat: latest.onBeat })
      }
      e.frame = requestAnimationFrame(draw)
    }
    e.pump = pump
    pump()
    e.timer = setInterval(pump, 25)
    e.frame = requestAnimationFrame(draw)
    // Hiding the tab slows timers down: top the queue up straight away with the longer look-ahead.
    document.addEventListener('visibilitychange', pump)
    engine.current = e
    setPlaying(true)
  }

  // Tempo changes keep the next click where it is; rhythm changes start a new bar at the next click.
  useEffect(() => {
    const e = engine.current
    if (e) e.schedule = retime(e.schedule, clickInterval(bpm, subdivision))
  }, [bpm])
  useEffect(() => {
    const e = engine.current
    if (!e) return
    e.schedule = createSchedule(nextClickTime(e.schedule), clickInterval(bpm, subdivision))
    e.queue = []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beats, subdivision])
  useEffect(() => {
    const e = engine.current
    if (e) e.out.gain.setTargetAtTime(volumeToGain(volume, { max: 0.9 }), e.ctx.currentTime, 0.02)
  }, [volume])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => stop(), [])

  useEffect(() => {
    const onKey = ev => {
      if (ev.code !== 'Space' || ev.ctrlKey || ev.metaKey || ev.altKey || isTyping(ev.target)) return
      ev.preventDefault()
      if (engine.current) stop()
      else start()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const tap = () => {
    const out = tapTempo([...taps.current, performance.now()])
    taps.current = out.taps
    if (out.bpm) setBpm(out.bpm)
  }

  const nudge = delta => setBpm(b => clampBpm(b + delta))

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ ...panelSx, alignItems: 'center', textAlign: 'center' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.5, sm: 1.5 } }}>
          <IconButton aria-label="Slower by 5" onClick={() => nudge(-5)}><RemoveIcon /><Typography variant="caption">5</Typography></IconButton>
          <IconButton aria-label="Slower by 1" onClick={() => nudge(-1)}><RemoveIcon /></IconButton>
          <Box sx={{ minWidth: { xs: 110, sm: 150 } }}>
            <Typography component="div" sx={{ fontSize: { xs: '3rem', sm: '4.2rem' }, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{bpm}</Typography>
            <Typography variant="caption" color="text.secondary">BPM · {tempoMarking(bpm)}</Typography>
          </Box>
          <IconButton aria-label="Faster by 1" onClick={() => nudge(1)}><AddIcon /></IconButton>
          <IconButton aria-label="Faster by 5" onClick={() => nudge(5)}><AddIcon /><Typography variant="caption">5</Typography></IconButton>
        </Box>
        <Slider value={bpm} min={MIN_BPM} max={MAX_BPM} onChange={(_, v) => setBpm(clampBpm(v))} aria-label="Tempo in beats per minute" sx={{ maxWidth: 520 }} />

        <Box sx={{ display: 'flex', gap: { xs: 1, sm: 1.5 }, flexWrap: 'wrap', justifyContent: 'center' }} aria-hidden="true">
          {Array.from({ length: beats }, (_, i) => {
            const active = current && current.beat === i
            const first = i === 0 && accent
            return (
              <Box
                key={i}
                sx={{
                  width: { xs: 22, sm: 30 }, height: { xs: 22, sm: 30 }, borderRadius: '50%',
                  border: '2px solid', borderColor: first ? '#e5322d' : '#9ca3af',
                  bgcolor: active ? (first ? '#e5322d' : '#4b5563') : 'transparent',
                  opacity: active && !current.onBeat ? 0.55 : 1,
                  transition: 'background-color 40ms',
                }}
              />
            )
          })}
        </Box>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
          {playing
            ? <Button variant="contained" startIcon={<StopIcon />} onClick={stop} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' }, minWidth: 120 }}>Stop</Button>
            : <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={start} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' }, minWidth: 120 }}>Start</Button>}
          <Button variant="outlined" startIcon={<TouchAppIcon />} onClick={tap} sx={{ textTransform: 'none', minWidth: 120 }}>Tap tempo</Button>
        </Box>
        <Typography variant="caption" color="text.secondary">Press Space to start or stop. Tap the tempo button in time with the music to match its speed.</Typography>
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 2 }}>
          <TextField select label="Beats per bar" size="small" value={beats} onChange={e => setBeats(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}
          </TextField>
          <TextField select label="Clicks per beat" size="small" value={subdivision} onChange={e => setSubdivision(Number(e.target.value))}>
            {SUBDIVISIONS.map(s => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
          </TextField>
          <TextField select label="Sound" size="small" value={sound} onChange={e => setSound(e.target.value)}>
            {SOUNDS.map(s => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
          </TextField>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3, alignItems: 'center' }}>
          <FormControlLabel control={<Switch checked={accent} onChange={e => setAccent(e.target.checked)} />} label="Accent the first beat of each bar" />
          <Box>
            <Typography variant="body2" color="text.secondary" id="metronome-volume-label">Volume: <strong>{volume}%</strong></Typography>
            <Slider value={volume} min={0} max={100} onChange={(_, v) => setVolume(v)} aria-labelledby="metronome-volume-label" size="small" />
          </Box>
        </Box>
        <Typography variant="caption" color="text.secondary">
          Clicks are timed by your device's audio clock, so they stay even. Bluetooth headphones add a delay, so wired speakers or headphones are best for practice.
        </Typography>
      </Paper>
    </Box>
  )
}
