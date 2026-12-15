// Pomodoro timer: focus sessions and short breaks, with a long break after every
// few sessions. Phases are timed from timestamps; when one ends late (a sleeping
// background tab), the next one is started from the moment the last one really
// ended, and each end alarm is scheduled ahead on the audio clock.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, TextField, Typography, LinearProgress, Chip, Alert, FormControlLabel, Switch } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import PauseIcon from '@mui/icons-material/Pause'
import SkipNextIcon from '@mui/icons-material/SkipNext'
import ReplayIcon from '@mui/icons-material/Replay'
import { panelSx } from '../shells/common'
import {
  createTimer, startTimer, pauseTimer, remainingAt, progressOf, formatCountdown,
  POMODORO_DEFAULTS, PHASE_LABELS, pomodoroSettings, phaseMs, nextPhase, sessionLabel,
} from '../../specs/utility/timing.js'
import { useNow, useDocumentTitle, useWakeLock, useAudioContext, useStoredState, scheduleAlarm, notify, askNotificationPermission } from './hooks'

const PHASE_COLORS = { focus: '#e5322d', short: '#15803d', long: '#2563eb' }
const DEFAULT_PREFS = { ...POMODORO_DEFAULTS, autoBreaks: true, autoFocus: false, sound: true }

export default function PomodoroTool() {
  const [stored, setPrefs] = useStoredState('filezard:pomodoro', DEFAULT_PREFS)
  const prefs = { ...DEFAULT_PREFS, ...(stored && typeof stored === 'object' ? stored : {}) }
  const [draft, setDraft] = useState(() => ({ focus: prefs.focus, short: prefs.short, long: prefs.long, longEvery: prefs.longEvery }))
  const settings = pomodoroSettings(prefs).error ? POMODORO_DEFAULTS : pomodoroSettings(prefs)
  const [phase, setPhase] = useState('focus')
  const [completed, setCompleted] = useState(0)
  const [timer, setTimer] = useState(() => createTimer(phaseMs('focus', settings)))
  const [stats, setStats] = useState({ sessions: 0, focusMs: 0 })
  const [notifyOn, setNotifyOn] = useState(false)
  const [message, setMessage] = useState('')
  const getAudio = useAudioContext()
  const alarm = useRef(null)

  const running = timer.status === 'running'
  const now = useNow(running, 250)
  const remaining = remainingAt(timer, now)
  const color = PHASE_COLORS[phase]
  useWakeLock(running)
  useDocumentTitle(running || timer.status === 'paused' ? `${formatCountdown(remaining)} · ${PHASE_LABELS[phase]}` : null)

  const cancelAlarm = () => { alarm.current?.stop(); alarm.current = null }
  const armAlarm = (t, at, soundOn = prefs.sound) => {
    cancelAlarm()
    if (!soundOn || t.status !== 'running') return
    try {
      const ctx = getAudio()
      alarm.current = scheduleAlarm(ctx, ctx.currentTime + (t.endsAt - at) / 1000, { groups: 2 })
    } catch (e) {
      setMessage(e?.message || 'Sound could not be played in this browser.')
    }
  }

  // Moves to the next phase; `endedAt` is when the previous one really finished.
  const advance = (finished, endedAt) => {
    const next = nextPhase(phase, completed, settings)
    if (finished && phase === 'focus') setStats(s => ({ sessions: s.sessions + 1, focusMs: s.focusMs + timer.durationMs }))
    setPhase(next.phase)
    setCompleted(next.completedFocus)
    const fresh = createTimer(phaseMs(next.phase, settings))
    const autoStart = finished && (next.phase === 'focus' ? prefs.autoFocus : prefs.autoBreaks)
    if (autoStart) {
      const started = startTimer(fresh, endedAt)
      setTimer(started)
      armAlarm(started, Date.now())
    } else {
      cancelAlarm()
      setTimer(fresh)
    }
  }

  useEffect(() => {
    if (timer.status !== 'running' || now < timer.endsAt) return
    const endedAt = timer.endsAt
    if (prefs.sound) {
      try {
        const ctx = getAudio()
        // The device may have slept: if the scheduled alarm has not started, ring now.
        if (!alarm.current || ctx.currentTime < alarm.current.startsAt - 0.3) {
          cancelAlarm()
          alarm.current = scheduleAlarm(ctx, ctx.currentTime, { groups: 2 })
        }
      } catch { /* reported when the phase started */ }
    }
    const next = nextPhase(phase, completed, settings).phase
    if (notifyOn) notify(phase === 'focus' ? 'Focus session done' : 'Break over', `Next: ${PHASE_LABELS[next]}.`)
    alarm.current = null // let it finish ringing; the next phase schedules its own
    advance(true, endedAt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, timer])

  useEffect(() => () => cancelAlarm(), [])

  const start = () => {
    setMessage('')
    const at = Date.now()
    const started = startTimer(timer, at)
    setTimer(started)
    armAlarm(started, at)
  }
  const pause = () => { cancelAlarm(); setTimer(pauseTimer(timer, Date.now())) }
  const skip = () => advance(false, Date.now())
  const reset = () => {
    cancelAlarm()
    setPhase('focus')
    setCompleted(0)
    setTimer(createTimer(phaseMs('focus', settings)))
  }

  const applySettings = () => {
    const checked = pomodoroSettings(draft)
    if (checked.error) { setMessage(checked.error); return }
    setMessage('')
    setPrefs(p => ({ ...p, ...checked }))
    // A phase that has not started yet takes the new length straight away.
    if (timer.status === 'idle') setTimer(createTimer(phaseMs(phase, checked)))
  }

  const toggleNotify = async on => {
    if (!on) { setNotifyOn(false); return }
    const allowed = await askNotificationPermission()
    setNotifyOn(allowed)
    if (!allowed) setMessage('Notifications are blocked or not available for this site, so only the sound will play.')
  }

  const minutesField = (key, label, max) => (
    <TextField
      key={key}
      label={label}
      type="number"
      size="small"
      value={draft[key]}
      onChange={e => setDraft(d => ({ ...d, [key]: e.target.value === '' ? '' : Number(e.target.value) }))}
      slotProps={{ htmlInput: { min: 1, max, step: 1, inputMode: 'numeric' } }}
    />
  )

  const draftChanged = ['focus', 'short', 'long', 'longEvery'].some(k => Number(draft[k]) !== prefs[k])
  const focusMinutes = Math.round(stats.focusMs / 60000)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ ...panelSx, alignItems: 'center', textAlign: 'center', borderTop: `4px solid ${color}` }}>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }} role="group" aria-label="Current phase">
          {['focus', 'short', 'long'].map(p => (
            <Chip key={p} label={PHASE_LABELS[p]} sx={p === phase ? { bgcolor: PHASE_COLORS[p], color: '#fff', fontWeight: 700 } : {}} variant={p === phase ? 'filled' : 'outlined'} />
          ))}
        </Box>
        <Typography component="div" aria-label={`${PHASE_LABELS[phase]}: ${formatCountdown(remaining)} left`} sx={{ fontSize: { xs: '3.5rem', sm: '5.5rem' }, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', color }}>
          {formatCountdown(remaining)}
        </Typography>
        <LinearProgress variant="determinate" value={progressOf(timer, now) * 100} aria-label="Phase progress" sx={{ width: '100%', height: 8, borderRadius: 4, bgcolor: `${color}22`, '& .MuiLinearProgress-bar': { bgcolor: color } }} />
        <Typography variant="body2" color="text.secondary">{sessionLabel(phase, completed, settings)}</Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
          {running
            ? <Button variant="contained" startIcon={<PauseIcon />} onClick={pause} sx={{ textTransform: 'none', bgcolor: color, '&:hover': { bgcolor: color, filter: 'brightness(0.9)' } }}>Pause</Button>
            : <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={start} sx={{ textTransform: 'none', bgcolor: color, '&:hover': { bgcolor: color, filter: 'brightness(0.9)' } }}>{timer.status === 'paused' ? 'Resume' : `Start ${PHASE_LABELS[phase].toLowerCase()}`}</Button>}
          <Button variant="outlined" startIcon={<SkipNextIcon />} onClick={skip} sx={{ textTransform: 'none' }}>Skip</Button>
          <Button variant="outlined" startIcon={<ReplayIcon />} onClick={reset} sx={{ textTransform: 'none' }}>Reset</Button>
        </Box>
        <Typography variant="caption" color="text.secondary">
          This visit: {stats.sessions} focus session{stats.sessions === 1 ? '' : 's'} done, {focusMinutes} minute{focusMinutes === 1 ? '' : 's'} of focus.
        </Typography>
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Typography variant="subtitle2" fontWeight={700}>Settings</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, minmax(0, 1fr))' }, gap: 2 }}>
          {minutesField('focus', 'Focus (minutes)', 180)}
          {minutesField('short', 'Short break (minutes)', 60)}
          {minutesField('long', 'Long break (minutes)', 120)}
          {minutesField('longEvery', 'Long break after (sessions)', 12)}
        </Box>
        {draftChanged && (
          <Button variant="outlined" size="small" onClick={applySettings} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
            Save settings{timer.status === 'idle' ? '' : ' (from the next phase)'}
          </Button>
        )}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3 }}>
          <FormControlLabel control={<Switch checked={prefs.autoBreaks} onChange={e => setPrefs(p => ({ ...p, autoBreaks: e.target.checked }))} />} label="Start breaks automatically" />
          <FormControlLabel control={<Switch checked={prefs.autoFocus} onChange={e => setPrefs(p => ({ ...p, autoFocus: e.target.checked }))} />} label="Start focus sessions automatically" />
          <FormControlLabel
            control={<Switch checked={prefs.sound} onChange={e => { const on = e.target.checked; setPrefs(p => ({ ...p, sound: on })); if (on) armAlarm(timer, Date.now(), true); else cancelAlarm() }} />}
            label="Sound at the end of each phase"
          />
          <FormControlLabel control={<Switch checked={notifyOn} onChange={e => toggleNotify(e.target.checked)} />} label="Show notifications" />
        </Box>
        {message && <Alert severity="warning" variant="outlined" onClose={() => setMessage('')}>{message}</Alert>}
        <Typography variant="caption" color="text.secondary">
          Settings are saved in this browser only. Sounds and notifications need this page to stay open; the screen is kept on while a phase runs, where the browser allows it.
        </Typography>
      </Paper>
    </Box>
  )
}
