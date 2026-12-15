// Stopwatch with laps. Elapsed time is computed from performance.now() timestamps
// (timing.js), so it stays exact however often the screen is redrawn.
// Keyboard: Space starts and stops, L records a lap, R resets (when no field has focus).
import React, { useEffect, useState } from 'react'
import { Paper, Box, Button, Typography } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import FlagIcon from '@mui/icons-material/Flag'
import ReplayIcon from '@mui/icons-material/Replay'
import { panelSx, CopyButton, DownloadTextButton } from '../shells/common'
import { createStopwatch, startStopwatch, stopStopwatch, addLap, elapsedAt, lapRows, lapsCsv, formatStopwatch } from '../../specs/utility/timing.js'
import { useNow, useDocumentTitle } from './hooks'

const clock = () => performance.now()
const primarySx = { textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' }, minWidth: 120 }

// Fields keep every key. A focused button or link keeps only Space, which presses it; L and R
// still work after a click on Start, Stop or Lap.
const isTyping = target => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
const isControl = target => target instanceof HTMLElement && /^(BUTTON|A)$/.test(target.tagName)

export default function StopwatchTool() {
  const [watch, setWatch] = useState(createStopwatch)
  const now = useNow(watch.running, 'frame', clock)
  const elapsed = elapsedAt(watch, watch.running ? Math.max(now, watch.startedAt) : 0)
  const rows = lapRows(watch.laps)
  const shown = formatStopwatch(elapsed)

  useDocumentTitle(watch.running || elapsed > 0 ? `${shown.slice(0, -3)} · Stopwatch` : null)

  const toggle = () => setWatch(w => (w.running ? stopStopwatch(w, clock()) : startStopwatch(w, clock())))
  const lap = () => setWatch(w => (w.running ? addLap(w, clock()) : w))
  const reset = () => setWatch(createStopwatch())

  useEffect(() => {
    const onKey = e => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      if (e.code === 'Space') {
        if (isControl(e.target)) return
        e.preventDefault()
        toggle()
      } else if (e.key === 'l' || e.key === 'L') lap()
      else if (e.key === 'r' || e.key === 'R') setWatch(w => (w.running ? w : createStopwatch()))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const csv = rows.length ? lapsCsv(watch.laps) : ''
  // Show the lap in progress on top while running, then recorded laps newest first.
  const current = watch.running && rows.length ? elapsed - watch.laps[watch.laps.length - 1] : null

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ ...panelSx, alignItems: 'center', textAlign: 'center' }}>
        <Typography component="div" aria-label={`Elapsed time ${shown}`} sx={{ fontSize: { xs: '2.6rem', sm: '5rem' }, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
          {shown}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button variant="contained" startIcon={watch.running ? <StopIcon /> : <PlayArrowIcon />} onClick={toggle} sx={primarySx}>
            {watch.running ? 'Stop' : elapsed > 0 ? 'Resume' : 'Start'}
          </Button>
          {watch.running
            ? <Button variant="outlined" startIcon={<FlagIcon />} onClick={lap} sx={{ textTransform: 'none', minWidth: 120 }}>Lap</Button>
            : <Button variant="outlined" startIcon={<ReplayIcon />} onClick={reset} disabled={elapsed === 0} sx={{ textTransform: 'none', minWidth: 120 }}>Reset</Button>}
        </Box>
        <Typography variant="caption" color="text.secondary">Keyboard: Space to start or stop, L for a lap, R to reset.</Typography>
      </Paper>

      {rows.length > 0 && (
        <Paper variant="outlined" sx={panelSx}>
          <Box sx={{ overflow: 'auto', maxHeight: 420 }}>
            <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums', '& th, & td': { px: 1.5, py: 0.75, borderBottom: '1px solid #f0f0f0', textAlign: 'right' }, '& th:first-of-type, & td:first-of-type': { textAlign: 'left' }, '& th': { bgcolor: '#f9fafb', fontWeight: 700, position: 'sticky', top: 0 } }}>
              <thead>
                <tr><th>Lap</th><th>Lap time</th><th>Total time</th></tr>
              </thead>
              <tbody>
                {current !== null && (
                  <tr style={{ color: '#6b7280' }}><td>{rows.length + 1}</td><td>{formatStopwatch(current)}</td><td>{shown}</td></tr>
                )}
                {[...rows].reverse().map(r => (
                  <tr key={r.lap} style={{ color: r.fastest ? '#15803d' : r.slowest ? '#b91c1c' : undefined }}>
                    <td>{r.lap}{r.fastest ? ' (fastest)' : r.slowest ? ' (slowest)' : ''}</td>
                    <td>{formatStopwatch(r.splitMs)}</td>
                    <td>{formatStopwatch(r.totalMs)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <CopyButton text={csv} label="Copy laps" />
            <DownloadTextButton text={csv} filename="laps.csv" type="text/csv" label="Download CSV" />
          </Box>
        </Paper>
      )}
    </Box>
  )
}
