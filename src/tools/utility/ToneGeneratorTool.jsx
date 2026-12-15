// Tone generator: a steady tone or a frequency sweep from 20 Hz to 20 kHz, with
// waveform, volume and left/right balance. Web Audio OscillatorNode; changes glide
// smoothly so there are no clicks. The note name and tuning come from tone.js.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, TextField, Typography, Slider, Chip, Alert, ToggleButtonGroup, ToggleButton, MenuItem } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import { panelSx } from '../shells/common'
import {
  MIN_FREQ, MAX_FREQ, SLIDER_STEPS, WAVEFORMS, TONE_PRESETS, clampFrequency, sliderToFrequency, frequencyToSlider,
  formatFrequency, describeNote, volumeToGain, sweep,
} from '../../specs/utility/tone.js'
import { useNow, useAudioContext } from './hooks'

const primarySx = { textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' }, minWidth: 130 }
// Slider positions snap to whole hertz above 100 Hz; typed values, presets and buttons keep 0.01 Hz.
const round = f => (f >= 100 ? Math.round(f) : Math.round(f * 100) / 100)

export default function ToneGeneratorTool() {
  const [freq, setFreq] = useState(440)
  const [freqText, setFreqText] = useState('440')
  const [wave, setWave] = useState('sine')
  const [volume, setVolume] = useState(20)
  const [balance, setBalance] = useState(0)
  const [mode, setMode] = useState('steady')
  const [sweepFrom, setSweepFrom] = useState(20)
  const [sweepTo, setSweepTo] = useState(20000)
  const [sweepSeconds, setSweepSeconds] = useState(10)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const getAudio = useAudioContext()
  const graph = useRef(null)

  const sweepPlan = sweep(sweepFrom, sweepTo, sweepSeconds)
  const audioNow = () => (graph.current ? graph.current.ctx.currentTime : 0)
  const now = useNow(playing && mode === 'sweep', 100, audioNow)
  const sweepElapsed = playing && graph.current?.sweep ? Math.max(0, now - graph.current.startedAt) : 0
  const shownFreq = playing && graph.current?.sweep ? graph.current.sweep.frequencyAt(sweepElapsed) : freq

  const setFrequency = f => {
    const next = Math.round(clampFrequency(f) * 100) / 100
    setFreq(next)
    setFreqText(String(next))
  }

  const stop = () => {
    const g = graph.current
    if (!g) return
    graph.current = null
    const t = g.ctx.currentTime
    g.gain.gain.cancelScheduledValues(t)
    g.gain.gain.setValueAtTime(g.gain.gain.value, t)
    g.gain.gain.linearRampToValueAtTime(0, t + 0.05)
    try { g.osc.stop(t + 0.06) } catch { /* already stopping */ }
    setPlaying(false)
  }

  const start = () => {
    setError('')
    let ctx
    try { ctx = getAudio() } catch (e) { setError(e?.message || 'This browser cannot play generated sound.'); return }
    stop()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null
    osc.type = wave
    osc.connect(gain)
    if (pan) {
      pan.pan.value = balance / 100
      gain.connect(pan).connect(ctx.destination)
    } else gain.connect(ctx.destination)
    const t = ctx.currentTime + 0.02
    const level = volumeToGain(volume, { waveform: wave })
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(level, t + 0.05)
    // start() must come before stop(): browsers throw if a source is stopped before it is started.
    osc.start(t)
    const entry = { ctx, osc, gain, pan, startedAt: t, sweep: null }
    if (mode === 'sweep') {
      entry.sweep = sweepPlan
      osc.frequency.setValueAtTime(sweepPlan.from, t)
      osc.frequency.exponentialRampToValueAtTime(sweepPlan.to, t + sweepPlan.seconds)
      gain.gain.setValueAtTime(level, t + sweepPlan.seconds - 0.05)
      gain.gain.linearRampToValueAtTime(0, t + sweepPlan.seconds)
      osc.stop(t + sweepPlan.seconds + 0.02)
      osc.onended = () => {
        if (graph.current?.osc === osc) { graph.current = null; setPlaying(false) }
      }
    } else {
      osc.frequency.setValueAtTime(freq, t)
    }
    graph.current = entry
    setPlaying(true)
  }

  // Live changes glide to the new value over a few milliseconds.
  useEffect(() => {
    const g = graph.current
    if (g && !g.sweep) g.osc.frequency.setTargetAtTime(freq, g.ctx.currentTime, 0.01)
  }, [freq])
  useEffect(() => {
    const g = graph.current
    if (!g) return
    g.osc.type = wave
    const level = volumeToGain(volume, { waveform: wave })
    const t = g.ctx.currentTime
    if (g.sweep) {
      // A sweep has its fade-out planned at the old level: plan it again at the new one,
      // or the sound would jump back to the old volume just before the end.
      const end = g.startedAt + g.sweep.seconds
      g.gain.gain.cancelScheduledValues(t)
      g.gain.gain.setValueAtTime(g.gain.gain.value, t)
      if (t < end - 0.05) {
        g.gain.gain.linearRampToValueAtTime(level, Math.min(t + 0.05, end - 0.05))
        g.gain.gain.setValueAtTime(level, end - 0.05)
      }
      g.gain.gain.linearRampToValueAtTime(0, end)
    } else g.gain.gain.setTargetAtTime(level, t, 0.02)
  }, [wave, volume])
  useEffect(() => {
    const g = graph.current
    if (g?.pan) g.pan.pan.setTargetAtTime(balance / 100, g.ctx.currentTime, 0.02)
  }, [balance])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => stop(), [])

  const commitText = () => {
    const n = Number(freqText)
    if (Number.isFinite(n) && n > 0) setFrequency(n)
    else setFreqText(String(freq))
  }

  const numberField = (label, value, set, min, max, unit) => (
    <TextField
      label={label}
      type="number"
      size="small"
      value={value}
      disabled={playing}
      onChange={e => set(e.target.value === '' ? '' : Number(e.target.value))}
      onBlur={() => set(Math.min(max, Math.max(min, Number(value) || min)))}
      slotProps={{ htmlInput: { min, max, step: 'any' }, input: { endAdornment: <Typography variant="caption" color="text.secondary">{unit}</Typography> } }}
    />
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Alert severity="warning" variant="outlined">
        Start with the volume low. Loud or high-pitched tones can damage your hearing and your speakers, especially with headphones.
      </Alert>

      <Paper variant="outlined" sx={{ ...panelSx, alignItems: 'center', textAlign: 'center' }}>
        <Typography component="div" sx={{ fontSize: { xs: '2.6rem', sm: '3.6rem' }, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
          {formatFrequency(shownFreq)}
        </Typography>
        <Typography variant="body2" color="text.secondary">{describeNote(shownFreq)}</Typography>
        {playing
          ? <Button variant="contained" startIcon={<StopIcon />} onClick={stop} sx={primarySx}>Stop</Button>
          : <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={start} sx={primarySx}>{mode === 'sweep' ? 'Play sweep' : 'Play tone'}</Button>}
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <ToggleButtonGroup value={mode} exclusive size="small" onChange={(_, v) => { if (v) { stop(); setMode(v) } }} aria-label="Tone or sweep" sx={{ alignSelf: 'flex-start' }}>
          <ToggleButton value="steady" sx={{ textTransform: 'none' }}>Steady tone</ToggleButton>
          <ToggleButton value="sweep" sx={{ textTransform: 'none' }}>Sweep</ToggleButton>
        </ToggleButtonGroup>

        {mode === 'steady' ? (
          <>
            <Box>
              <Typography variant="body2" color="text.secondary" id="tone-frequency-label">Frequency</Typography>
              <Slider
                value={frequencyToSlider(freq)}
                min={0}
                max={SLIDER_STEPS}
                step={1}
                onChange={(_, v) => setFrequency(round(sliderToFrequency(v)))}
                aria-labelledby="tone-frequency-label"
                getAriaValueText={() => formatFrequency(freq)}
                valueLabelDisplay="auto"
                valueLabelFormat={() => formatFrequency(freq)}
              />
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">{formatFrequency(MIN_FREQ)}</Typography>
                <Typography variant="caption" color="text.secondary">{formatFrequency(MAX_FREQ)}</Typography>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              <TextField
                label="Exact frequency"
                type="number"
                size="small"
                value={freqText}
                onChange={e => setFreqText(e.target.value)}
                onBlur={commitText}
                onKeyDown={e => { if (e.key === 'Enter') commitText() }}
                slotProps={{ htmlInput: { min: MIN_FREQ, max: MAX_FREQ, step: 'any' }, input: { endAdornment: <Typography variant="caption" color="text.secondary">Hz</Typography> } }}
                sx={{ width: 170 }}
              />
              <Button size="small" variant="outlined" onClick={() => setFrequency(freq - 1)} sx={{ textTransform: 'none' }} aria-label="Down 1 hertz">−1 Hz</Button>
              <Button size="small" variant="outlined" onClick={() => setFrequency(freq + 1)} sx={{ textTransform: 'none' }} aria-label="Up 1 hertz">+1 Hz</Button>
              <Button size="small" variant="outlined" onClick={() => setFrequency(freq / 2)} sx={{ textTransform: 'none' }}>Octave down</Button>
              <Button size="small" variant="outlined" onClick={() => setFrequency(freq * 2)} sx={{ textTransform: 'none' }}>Octave up</Button>
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }} role="group" aria-label="Preset frequencies">
              {TONE_PRESETS.map(p => <Chip key={p.label} label={p.label} variant="outlined" onClick={() => setFrequency(p.freq)} />)}
            </Box>
          </>
        ) : (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 2 }}>
            {numberField('From', sweepFrom, setSweepFrom, MIN_FREQ, MAX_FREQ, 'Hz')}
            {numberField('To', sweepTo, setSweepTo, MIN_FREQ, MAX_FREQ, 'Hz')}
            {numberField('Length', sweepSeconds, setSweepSeconds, 1, 120, 's')}
          </Box>
        )}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3 }}>
          <TextField select label="Waveform" size="small" value={wave} onChange={e => setWave(e.target.value)}>
            {WAVEFORMS.map(w => <MenuItem key={w.value} value={w.value}>{w.label}</MenuItem>)}
          </TextField>
          <Box>
            <Typography variant="body2" color="text.secondary" id="tone-volume-label">Volume: <strong>{volume}%</strong></Typography>
            <Slider value={volume} min={0} max={100} onChange={(_, v) => setVolume(v)} aria-labelledby="tone-volume-label" size="small" />
          </Box>
          <Box>
            <Typography variant="body2" color="text.secondary" id="tone-balance-label">
              Balance: <strong>{balance === 0 ? 'centre' : balance < 0 ? `${-balance}% left` : `${balance}% right`}</strong>
            </Typography>
            <Slider value={balance} min={-100} max={100} onChange={(_, v) => setBalance(v)} aria-labelledby="tone-balance-label" size="small" marks={[{ value: 0 }]} />
          </Box>
        </Box>
        <Typography variant="caption" color="text.secondary">
          Most speakers and ears cannot reproduce the very lowest and highest frequencies, so silence at the ends of the range is normal.
        </Typography>
      </Paper>
    </Box>
  )
}
