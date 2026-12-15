// Countdown timer: set hours, minutes and seconds, start, pause, add time; an alarm
// plays at the end. Remaining time is always end time − now (timing.js), and the
// alarm is scheduled ahead on the audio clock, so it rings on time even when the
// browser slows down timers in a background tab.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, TextField, Typography, LinearProgress, Chip, Alert, FormControlLabel, Switch } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import PauseIcon from '@mui/icons-material/Pause'
import ReplayIcon from '@mui/icons-material/Replay'
import AddIcon from '@mui/icons-material/Add'
import VolumeOffIcon from '@mui/icons-material/VolumeOff'
import { panelSx } from '../shells/common'
import {
  createTimer, startTimer, pauseTimer, remainingAt, tickTimer, addTime, progressOf, durationFromParts, partsFromDuration, formatCountdown,
} from '../../specs/utility/timing.js'
import { useNow, useDocumentTitle, useWakeLock, useAudioContext, scheduleAlarm, scheduleBeep, notify, askNotificationPermission } from './hooks'

const PRESETS = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60]
const primarySx = { textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }

export default function CountdownTimerTool() {
  const [fields, setFields] = useState({ hours: 0, minutes: 5, seconds: 0 })
  const [timer, setTimer] = useState(() => createTimer(5 * 60000))
  const [sound, setSound] = useState(true)
  const [notifyOn, setNotifyOn] = useState(false)
  const [keepAwake, setKeepAwake] = useState(true)
  const [ringing, setRinging] = useState(false)
  const [error, setError] = useState('')
  const getAudio = useAudioContext()
  const alarm = useRef(null)

  const running = timer.status === 'running'
  const now = useNow(running || ringing, 200)
  const remaining = remainingAt(timer, now)
  const wakeSupported = useWakeLock(running && keepAwake)

  useDocumentTitle(
    timer.status === 'running' || timer.status === 'paused' ? `${formatCountdown(remaining)} · Timer`
      : timer.status === 'done' ? 'Time is up! · Timer' : null,
  )

  const cancelAlarm = () => {
    alarm.current?.stop()
    alarm.current = null
  }

  // Schedules the alarm for the end of a running timer on the audio clock.
  const armAlarm = (next, at) => {
    cancelAlarm()
    if (!sound || next.status !== 'running') return
    try {
      const ctx = getAudio()
      alarm.current = scheduleAlarm(ctx, ctx.currentTime + (next.endsAt - at) / 1000)
    } catch (e) {
      setError(e?.message || 'Sound could not be played in this browser.')
    }
  }

  // Finish: mark done, make sure the alarm is sounding (the device may have slept), notify.
  useEffect(() => {
    if (timer.status !== 'running' || now < timer.endsAt) return
    setTimer(tickTimer(timer, now))
    setRinging(sound)
    if (sound) {
      try {
        const ctx = getAudio()
        if (!alarm.current || ctx.currentTime < alarm.current.startsAt - 0.3) {
          cancelAlarm()
          alarm.current = scheduleAlarm(ctx, ctx.currentTime)
        }
      } catch {
        // The error was shown when the timer started.
      }
    }
    if (notifyOn) notify('Time is up', `Your ${formatCountdown(timer.durationMs)} timer has finished.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, timer])

  // Stop showing "Stop sound" once the alarm pattern has finished.
  useEffect(() => {
    if (!ringing || !alarm.current) return
    try {
      if (getAudio().currentTime > alarm.current.endsAt) { setRinging(false); alarm.current = null }
    } catch { setRinging(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, ringing])

  useEffect(() => () => cancelAlarm(), [])

  // Editing the fields sets a new duration; an invalid one (such as 0:00) is reported on Start.
  const setDuration = next => {
    setFields(next)
    setError('')
    setRinging(false)
    cancelAlarm()
    const d = durationFromParts(next)
    if (!d.error) setTimer(createTimer(d.ms))
  }

  const start = () => {
    setError('')
    setRinging(false)
    let base = timer
    if (timer.status === 'idle' || timer.status === 'done') {
      const d = durationFromParts(fields)
      if (d.error) { setError(d.error); return }
      base = createTimer(d.ms)
    }
    const at = Date.now()
    const next = startTimer(base, at)
    setTimer(next)
    armAlarm(next, at)
  }

  const pause = () => {
    cancelAlarm()
    setTimer(pauseTimer(timer, Date.now()))
  }

  const reset = () => {
    cancelAlarm()
    setRinging(false)
    const d = durationFromParts(fields)
    setTimer(createTimer(d.ms || timer.durationMs))
  }

  const addMinute = () => {
    const at = Date.now()
    const next = addTime(timer, 60000, at)
    setTimer(next)
    setRinging(false)
    if (next.status === 'running') armAlarm(next, at)
    else cancelAlarm()
    if (timer.status === 'idle') setFields(partsFromDuration(next.durationMs))
  }

  const choosePreset = minutes => {
    cancelAlarm()
    setRinging(false)
    setError('')
    setFields({ hours: Math.floor(minutes / 60), minutes: minutes % 60, seconds: 0 })
    setTimer(createTimer(minutes * 60000))
  }

  const toggleSound = on => {
    setSound(on)
    if (!on) { cancelAlarm(); setRinging(false) } else if (running) {
      try {
        const ctx = getAudio()
        alarm.current = scheduleAlarm(ctx, ctx.currentTime + (timer.endsAt - Date.now()) / 1000)
      } catch (e) { setError(e?.message || 'Sound could not be played in this browser.') }
    }
  }

  const toggleNotify = async on => {
    if (!on) { setNotifyOn(false); return }
    const allowed = await askNotificationPermission()
    setNotifyOn(allowed)
    if (!allowed) setError('Notifications are blocked or not available for this site, so only the sound will play.')
  }

  const testSound = () => {
    try {
      const ctx = getAudio()
      for (let i = 0; i < 4; i++) scheduleBeep(ctx, ctx.currentTime + 0.05 + i * 0.2, { duration: 0.12, volume: 0.35 })
    } catch (e) { setError(e?.message || 'Sound could not be played in this browser.') }
  }

  const editable = timer.status === 'idle' || timer.status === 'done'
  const done = timer.status === 'done'
  const field = (key, label, max) => (
    <TextField
      label={label}
      type="number"
      size="small"
      value={fields[key]}
      disabled={!editable}
      onChange={e => setDuration({ ...fields, [key]: e.target.value === '' ? '' : Math.max(0, Math.min(max, Math.floor(Number(e.target.value)))) })}
      slotProps={{ htmlInput: { min: 0, max, step: 1, inputMode: 'numeric' } }}
      sx={{ width: { xs: '100%', sm: 110 } }}
    />
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ ...panelSx, alignItems: 'center', textAlign: 'center' }}>
        <Typography
          component="div"
          aria-label={`Time left: ${formatCountdown(remaining)}`}
          sx={{
            fontSize: { xs: '3.5rem', sm: '5.5rem' }, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums',
            color: done ? '#e5322d' : timer.status === 'paused' ? 'text.secondary' : 'text.primary',
          }}
        >
          {formatCountdown(remaining)}
        </Typography>
        <LinearProgress
          variant="determinate"
          value={progressOf(timer, now) * 100}
          aria-label="Time used"
          sx={{ width: '100%', height: 8, borderRadius: 4, '& .MuiLinearProgress-bar': { bgcolor: '#e5322d' }, bgcolor: '#fde8e8' }}
        />
        <Typography variant="body2" color="text.secondary" role={done ? 'alert' : undefined}>
          {done ? 'Time is up!' : timer.status === 'paused' ? 'Paused' : running ? 'Counting down…' : 'Set a time, then press Start.'}
        </Typography>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
          {running
            ? <Button variant="contained" startIcon={<PauseIcon />} onClick={pause} sx={primarySx}>Pause</Button>
            : <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={start} sx={primarySx}>{timer.status === 'paused' ? 'Resume' : done ? 'Start again' : 'Start'}</Button>}
          <Button variant="outlined" startIcon={<ReplayIcon />} onClick={reset} disabled={timer.status === 'idle'} sx={{ textTransform: 'none' }}>Reset</Button>
          <Button variant="outlined" startIcon={<AddIcon />} onClick={addMinute} sx={{ textTransform: 'none' }}>1 minute</Button>
          {ringing && <Button variant="outlined" color="error" startIcon={<VolumeOffIcon />} onClick={() => { cancelAlarm(); setRinging(false) }} sx={{ textTransform: 'none' }}>Stop sound</Button>}
        </Box>
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
          {field('hours', 'Hours', 99)}
          {field('minutes', 'Minutes', 59)}
          {field('seconds', 'Seconds', 59)}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }} role="group" aria-label="Quick times">
          {PRESETS.map(m => (
            <Chip key={m} label={m < 60 ? `${m} min` : `${m / 60} hour`} onClick={() => choosePreset(m)} disabled={!editable && timer.status !== 'paused'} variant="outlined" />
          ))}
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3 }}>
          <FormControlLabel control={<Switch checked={sound} onChange={e => toggleSound(e.target.checked)} />} label="Play an alarm" />
          <FormControlLabel control={<Switch checked={notifyOn} onChange={e => toggleNotify(e.target.checked)} />} label="Show a notification" />
          {wakeSupported && <FormControlLabel control={<Switch checked={keepAwake} onChange={e => setKeepAwake(e.target.checked)} />} label="Keep the screen on while running" />}
          <Button size="small" onClick={testSound} sx={{ textTransform: 'none', alignSelf: 'center' }}>Test sound</Button>
        </Box>
        {error && <Alert severity="warning" variant="outlined" onClose={() => setError('')}>{error}</Alert>}
        <Typography variant="caption" color="text.secondary">
          The alarm only sounds while this page is open and your device is awake, so keep the tab open and the volume up.
        </Typography>
      </Paper>
    </Box>
  )
}
