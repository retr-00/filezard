// Unix Timestamp Converter: the current Unix time, and conversion of timestamps
// (seconds, milliseconds, microseconds or nanoseconds) and dates in both
// directions, in any time zone the browser knows. One value per line converts a list.
// The logic is in src/specs/dev/dev-encode-timestamp.js.
import React, { useEffect, useMemo, useState } from 'react'
import { Paper, Box, TextField, Typography, Alert, Button, MenuItem, Autocomplete, createFilterOptions } from '@mui/material'
import { CopyIconButton, ResultTable, panelSx } from '../../shells/common'
import {
  convertInput, convertLines, timeZones, localTimeZone, formatOffset, zoneOffset, isoInZone, zoneSearchText,
} from '../../../specs/dev/dev-encode-timestamp.js'

// "Kolkata" finds Asia/Calcutta and "new york" finds America/New_York.
const filterZones = createFilterOptions({ stringify: zoneSearchText })

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }
const UNITS = [
  { value: 'auto', label: 'Detect from the number of digits' },
  { value: 's', label: 'Seconds' },
  { value: 'ms', label: 'Milliseconds' },
  { value: 'us', label: 'Microseconds' },
  { value: 'ns', label: 'Nanoseconds' },
]

function useNow(interval = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(timer)
  }, [interval])
  return now
}

// This row follows the clock (every second for a recent time). The results panel is a
// polite live region so screen readers hear a new result; aria-live="off" on this row
// keeps them from announcing it every second.
const TICKING_ROW = 'Relative to now'

function ValueRow({ label, value, ticking = false }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.75, borderBottom: '1px dashed #eee', minWidth: 0 }} aria-live={ticking ? 'off' : undefined}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" component="div">{label}</Typography>
        <Typography variant="body2" sx={{ ...MONO, wordBreak: 'break-word' }}>{value}</Typography>
      </Box>
      <CopyIconButton text={value} title={`Copy ${label.toLowerCase()}`} />
    </Box>
  )
}

export default function TimestampTool() {
  const now = useNow()
  const local = useMemo(() => localTimeZone(), [])
  const zones = useMemo(() => {
    const list = timeZones()
    return list.includes(local) ? list : [local, ...list]
  }, [local])
  const [zone, setZone] = useState(local)
  const [unit, setUnit] = useState('auto')
  const [input, setInput] = useState('')
  const [picked, setPicked] = useState('')

  const lines = useMemo(() => input.split(/\r\n|\r|\n/).filter(line => line.trim()), [input])
  const many = lines.length > 1

  let single = null
  let error = ''
  if (lines.length === 1) {
    try {
      single = convertInput(lines[0], { unit, timeZone: zone, now })
    } catch (e) {
      error = e.message
    }
  }
  const table = useMemo(() => (many ? convertLines(lines, { unit, timeZone: zone }) : null), [many, lines, unit, zone])

  const nowSeconds = String(Math.floor(now / 1000))
  let offset = ''
  try {
    offset = `UTC${formatOffset(zoneOffset(now, zone))}`
  } catch {
    offset = ''
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ ...panelSx, bgcolor: '#fcfcfd' }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: { xs: 2, sm: 4 }, alignItems: 'flex-end' }}>
          <Box>
            <Typography variant="caption" color="text.secondary">Current Unix time (seconds)</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Typography variant="h4" fontWeight={800} sx={{ ...MONO, fontSize: { xs: '1.6rem', sm: '2rem' } }}>{nowSeconds}</Typography>
              <CopyIconButton text={nowSeconds} title="Copy the current Unix time" />
            </Box>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary">Milliseconds</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Typography variant="h6" sx={MONO}>{String(now)}</Typography>
              <CopyIconButton text={String(now)} title="Copy the current time in milliseconds" />
            </Box>
          </Box>
        </Box>
        <Typography variant="caption" color="text.secondary" sx={MONO}>{isoInZone(now - (now % 1000), zone)} in {zone}</Typography>
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="Timestamp or date"
          placeholder="1700000000, 1700000000000, 2025-01-31T14:30:00Z or one value per line"
          value={input}
          onChange={e => setInput(e.target.value)}
          multiline
          minRows={1}
          maxRows={10}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" variant="outlined" onClick={() => setInput(String(Math.floor(Date.now() / 1000)))} sx={{ textTransform: 'none' }}>Now</Button>
          <Button size="small" onClick={() => setInput('1700000000\n1700000000000\n2025-01-31T14:30:00Z\nTue, 14 Nov 2023 22:13:20 GMT')} sx={{ textTransform: 'none' }}>Try a list</Button>
          {input && <Button size="small" color="inherit" onClick={() => { setInput(''); setPicked('') }} sx={{ textTransform: 'none' }}>Clear</Button>}
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 2 }}>
          <Autocomplete
            options={zones}
            filterOptions={filterZones}
            value={zone}
            onChange={(_, value) => value && setZone(value)}
            disableClearable
            autoHighlight
            renderInput={params => <TextField {...params} label="Time zone" size="small" helperText={offset} />}
          />
          <TextField select size="small" label="Numbers are in" value={unit} onChange={e => setUnit(e.target.value)}>
            {UNITS.map(u => <MenuItem key={u.value} value={u.value}>{u.label}</MenuItem>)}
          </TextField>
          <TextField
            size="small"
            type="datetime-local"
            label="Or pick a date and time"
            value={picked}
            onChange={e => { setPicked(e.target.value); if (e.target.value) setInput(e.target.value) }}
            helperText={`Read in ${zone}`}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { step: 1 } }}
          />
        </Box>
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {single?.note && <Alert severity="info" variant="outlined">{single.note}</Alert>}

      {single && (
        <Paper variant="outlined" sx={{ ...panelSx, gap: 0 }} aria-live="polite">
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, columnGap: 3 }}>
            {single.rows.map((row, i) => <ValueRow key={i} label={row.label} value={row.value} ticking={row.label === TICKING_ROW} />)}
          </Box>
        </Paper>
      )}

      {table && (
        <Box>
          <ResultTable table={table} />
          {lines.length > table.rows.length && (
            <Typography variant="caption" color="text.secondary">The table shows the first {table.rows.length.toLocaleString()} lines.</Typography>
          )}
        </Box>
      )}

      {!input && (
        <Typography variant="body2" color="text.secondary">
          Type a Unix timestamp to see the date, or a date to see the timestamp. Numbers with up to 11 digits are read as seconds,
          longer ones as milliseconds, microseconds or nanoseconds; choose the unit if the guess is wrong.
        </Typography>
      )}
    </Box>
  )
}
