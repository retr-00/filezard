// Countdown to a date: days, hours, minutes and seconds until an event in your
// local time, or the time since it once it has passed. The event is saved in this
// browser only. Full screen view for showing it on a big screen.
import React, { useRef, useState } from 'react'
import { Paper, Box, Button, TextField, Typography, Chip } from '@mui/material'
import FullscreenIcon from '@mui/icons-material/Fullscreen'
import { panelSx } from '../shells/common'
import { parseLocalDateTime, localDateFrom, toLocalInputValue, nextAnnual, timeUntil, spanTotals } from '../../specs/utility/timing.js'
import { useNow, useDocumentTitle, useStoredState } from './hooks'

const pad = n => String(n).padStart(2, '0')

function presets(now) {
  const inWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 9, 0)
  return [
    { label: 'New Year', title: 'New Year', date: nextAnnual(1, 1, now) },
    { label: 'Christmas', title: 'Christmas', date: nextAnnual(12, 25, now) },
    { label: 'Halloween', title: 'Halloween', date: nextAnnual(10, 31, now) },
    { label: 'In one week', title: 'One week from today', date: inWeek },
  ]
}

const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function DateCountdownTool() {
  const [event, setEvent] = useStoredState('filezard:date-countdown', null)
  const initial = event && typeof event === 'object' && parseLocalDateTime(event.target) ? event : null
  const [title, setTitle] = useState(initial?.title ?? 'New Year')
  const [target, setTarget] = useState(initial?.target ?? toLocalInputValue(nextAnnual(1, 1, new Date())))
  const stage = useRef(null)

  const parts = parseLocalDateTime(target)
  const targetDate = parts ? localDateFrom(parts) : null
  const now = useNow(!!targetDate, 250)
  const left = targetDate ? timeUntil(targetDate.getTime(), now) : null
  const totals = left ? spanTotals(left.totalMs) : null
  const name = title.trim() || 'the event'

  useDocumentTitle(left && !left.past ? `${left.days}d ${pad(left.hours)}:${pad(left.minutes)}:${pad(left.seconds)} · ${title.trim() || 'Countdown'}` : null)

  const save = (nextTitle, nextTarget) => {
    setTitle(nextTitle)
    setTarget(nextTarget)
    setEvent({ title: nextTitle, target: nextTarget })
  }

  const fullScreen = () => {
    const el = stage.current
    if (!el) return
    if (document.fullscreenElement) document.exitFullscreen?.()
    else el.requestFullscreen?.().catch(() => {})
  }

  const units = left ? [['Days', left.days], ['Hours', left.hours], ['Minutes', left.minutes], ['Seconds', left.seconds]] : []

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper
        ref={stage}
        variant="outlined"
        sx={{
          ...panelSx, alignItems: 'center', textAlign: 'center',
          '&:fullscreen': { justifyContent: 'center', bgcolor: '#111827', color: '#fff', borderRadius: 0, '& .fz-unit': { bgcolor: '#1f2937', borderColor: '#374151' }, '& .fz-sub': { color: '#d1d5db' } },
        }}
      >
        {targetDate ? (
          <>
            <Typography variant="h6" component="h2" fontWeight={700}>
              {left.past ? `Since ${name}` : `Until ${name}`}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: { xs: 1, sm: 2 }, width: '100%', maxWidth: 640 }} aria-label={`${left.days} days, ${left.hours} hours, ${left.minutes} minutes and ${left.seconds} seconds ${left.past ? 'since' : 'until'} ${name}`}>
              {units.map(([label, value]) => (
                <Box key={label} className="fz-unit" sx={{ border: '1px solid #eee', borderRadius: 2, py: { xs: 1.5, sm: 2.5 }, bgcolor: '#fff' }}>
                  <Typography sx={{ fontSize: { xs: '1.9rem', sm: '3.2rem' }, fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', color: '#e5322d' }}>
                    {label === 'Days' ? value.toLocaleString('en-US') : pad(value)}
                  </Typography>
                  <Typography variant="caption" className="fz-sub" color="text.secondary">{label}</Typography>
                </Box>
              ))}
            </Box>
            {left.past && left.totalMs < 60000 && <Typography role="alert" fontWeight={700} sx={{ color: '#e5322d' }}>It is time!</Typography>}
            <Typography variant="body2" className="fz-sub" color="text.secondary">
              {longDate.format(targetDate)} (your local time) · {totals.weeksText}, or {totals.hours.toLocaleString('en-US')} hours
            </Typography>
            <Button size="small" startIcon={<FullscreenIcon />} onClick={fullScreen} sx={{ textTransform: 'none' }}>Full screen</Button>
          </>
        ) : (
          <Typography color="text.secondary">Choose a date and time below.</Typography>
        )}
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
          <TextField label="Event name" size="small" value={title} onChange={e => save(e.target.value, target)} placeholder="Birthday, launch, holiday…" />
          <TextField
            label="Date and time"
            type="datetime-local"
            size="small"
            value={target}
            onChange={e => save(title, e.target.value)}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 60 } }}
            error={!parts && target !== ''}
            helperText={!parts && target !== '' ? 'Enter a complete date and time.' : 'Uses the time zone of this device.'}
          />
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }} role="group" aria-label="Quick dates">
          {presets(new Date()).map(p => (
            <Chip key={p.label} label={p.label} variant="outlined" onClick={() => save(p.title, toLocalInputValue(p.date))} />
          ))}
        </Box>
        <Typography variant="caption" color="text.secondary">The event is saved in this browser only, so the countdown is still here when you come back.</Typography>
      </Paper>
    </Box>
  )
}
