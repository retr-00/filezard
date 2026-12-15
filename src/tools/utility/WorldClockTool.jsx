// World clock: the time in cities around the world, with their date, UTC offset
// and difference from your time. Pick a time to compare (for planning a call).
// Uses only the browser's built-in time-zone data; the city list is saved in this browser.
import React, { useMemo, useState } from 'react'
import { Paper, Box, Typography, IconButton, Autocomplete, TextField, FormControlLabel, Switch, Button, Tooltip } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import WbSunnyIcon from '@mui/icons-material/WbSunny'
import DarkModeIcon from '@mui/icons-material/DarkMode'
import { panelSx } from '../shells/common'
import {
  CITIES, placeList, searchPlaces, placeKey, isValidZone, localZone, zoneLabel, zoneParts, zoneOffsetMinutes,
  formatOffset, formatDifference, formatClock, formatZoneDate, dayRelation, isNight,
} from '../../specs/utility/world-clock.js'
import { parseLocalDateTime, localDateFrom, toLocalInputValue } from '../../specs/utility/timing.js'
import { useNow, useStoredState } from './hooks'

const DEFAULT_KEYS = ['America/New_York|New York', 'Europe/London|London', 'Asia/Tokyo|Tokyo']

function ClockRow({ label, sublabel, instant, zone, here, hereParts, hereOffset, prefs, actions }) {
  const parts = zoneParts(instant, zone)
  const offset = zoneOffsetMinutes(zone, instant)
  const night = isNight(parts.hour)
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1, sm: 2 }, flexWrap: 'wrap', py: 1.5, px: { xs: 1.5, sm: 2.5 }, borderTop: '1px solid #f0f0f0', '&:first-of-type': { borderTop: 'none' } }}>
      <Tooltip title={night ? 'Night (18:00 to 06:00)' : 'Day (06:00 to 18:00)'}>
        {night ? <DarkModeIcon sx={{ color: '#6366f1' }} aria-label="Night" /> : <WbSunnyIcon sx={{ color: '#f39c12' }} aria-label="Day" />}
      </Tooltip>
      <Box sx={{ flex: '1 1 140px', minWidth: 0 }}>
        <Typography fontWeight={700} noWrap>{label}</Typography>
        <Typography variant="caption" color="text.secondary" component="div" noWrap>{sublabel} · {formatOffset(offset)}</Typography>
      </Box>
      <Box sx={{ textAlign: 'right', flex: '0 0 auto', ml: 'auto' }}>
        <Typography sx={{ fontSize: { xs: '1.5rem', sm: '1.9rem' }, fontWeight: 700, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>
          {formatClock(parts, prefs)}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div">
          {zone === here ? formatZoneDate(instant, zone) : `${dayRelation(parts, hereParts)}, ${formatZoneDate(instant, zone)} · ${formatDifference(offset - hereOffset)}`}
        </Typography>
      </Box>
      {actions && <Box sx={{ display: 'flex', flex: '0 0 auto' }}>{actions}</Box>}
    </Box>
  )
}

export default function WorldClockTool() {
  const [saved, setSaved] = useStoredState('filezard:world-clock', DEFAULT_KEYS)
  const [prefs, setPrefs] = useStoredState('filezard:world-clock-options', { hour12: false, seconds: true })
  const [custom, setCustom] = useState('')
  const [picker, setPicker] = useState(null)

  const places = useMemo(() => {
    const valid = new Set(CITIES.filter(c => isValidZone(c.zone)).map(c => c.zone))
    return placeList().filter(p => valid.has(p.zone) || !CITIES.some(c => c.zone === p.zone))
  }, [])
  const byKey = useMemo(() => new Map(places.map(p => [placeKey(p), p])), [places])
  const keys = Array.isArray(saved) ? saved : DEFAULT_KEYS
  const list = keys.map(key => byKey.get(key)).filter(Boolean)

  const customParts = parseLocalDateTime(custom)
  const live = !customParts
  const now = useNow(live, 250)
  const instant = live ? new Date(now) : localDateFrom({ ...customParts, second: 0 })
  const here = localZone()
  const hereParts = zoneParts(instant, here)
  const hereOffset = zoneOffsetMinutes(here, instant)
  const clockPrefs = { hour12: !!prefs?.hour12, seconds: live && !!prefs?.seconds }

  const add = place => {
    if (!place) return
    const key = placeKey(place)
    setSaved(prev => (Array.isArray(prev) && prev.includes(key) ? prev : [...(Array.isArray(prev) ? prev : []), key]))
    setPicker(null)
  }
  const savedList = prev => (Array.isArray(prev) ? prev : DEFAULT_KEYS)
  const remove = key => setSaved(prev => savedList(prev).filter(k => k !== key))
  // Swaps by key, not by position: the saved list can hold places this browser cannot show
  // (an unknown time zone), and those are not in the visible list.
  const move = (index, delta) => {
    const a = list[index]
    const b = list[index + delta]
    if (!a || !b) return
    setSaved(prev => {
      const next = [...savedList(prev)]
      const i = next.indexOf(placeKey(a))
      const j = next.indexOf(placeKey(b))
      if (i < 0 || j < 0) return prev
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }

  const hereLabel = zoneLabel(here)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }} aria-live="off">
        <Box sx={{ bgcolor: '#fff8ec' }}>
          <ClockRow label={`Your time · ${hereLabel.city}`} sublabel={here} instant={instant} zone={here} here={here} hereParts={hereParts} hereOffset={hereOffset} prefs={clockPrefs} />
        </Box>
        {list.map((place, i) => {
          const key = placeKey(place)
          return (
            <ClockRow
              key={key}
              label={place.city}
              sublabel={place.country}
              instant={instant}
              zone={place.zone}
              here={here}
              hereParts={hereParts}
              hereOffset={hereOffset}
              prefs={clockPrefs}
              actions={(
                <>
                  <IconButton size="small" aria-label={`Move ${place.city} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
                  <IconButton size="small" aria-label={`Move ${place.city} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
                  <IconButton size="small" aria-label={`Remove ${place.city}`} onClick={() => remove(key)}><CloseIcon fontSize="small" /></IconButton>
                </>
              )}
            />
          )
        })}
        {!list.length && <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 2 }}>Add a city below to compare times.</Typography>}
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Autocomplete
          options={places}
          value={picker}
          onChange={(_, place) => add(place)}
          filterOptions={(options, state) => searchPlaces(state.inputValue, options, 60)}
          getOptionLabel={p => `${p.city}, ${p.country}`}
          getOptionKey={p => placeKey(p)}
          isOptionEqualToValue={(a, b) => placeKey(a) === placeKey(b)}
          renderOption={(props, p) => {
            const { key, ...rest } = props
            return (
              <li key={key} {...rest}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 1 }}>
                  <span>{p.city}, <Typography component="span" variant="body2" color="text.secondary">{p.country}</Typography></span>
                  <Typography component="span" variant="caption" color="text.secondary">{formatOffset(zoneOffsetMinutes(p.zone, instant))}</Typography>
                </Box>
              </li>
            )
          }}
          renderInput={params => <TextField {...params} label="Add a city or time zone" placeholder="Search, e.g. Paris, India, UTC" size="small" />}
          blurOnSelect
          clearOnBlur
          noOptionsText="No matching city or time zone"
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
          <TextField
            label="Compare at your time"
            type="datetime-local"
            size="small"
            value={custom || toLocalInputValue(instant)}
            onChange={e => setCustom(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            helperText={live ? 'Pick a date and time to see it in every city.' : 'Showing the chosen time, not the live time.'}
          />
          {!live && <Button variant="outlined" size="small" onClick={() => setCustom('')} sx={{ textTransform: 'none' }}>Back to live time</Button>}
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3 }}>
          <FormControlLabel control={<Switch checked={!!prefs?.hour12} onChange={e => setPrefs(p => ({ ...p, hour12: e.target.checked }))} />} label="12-hour clock (AM/PM)" />
          <FormControlLabel control={<Switch checked={!!prefs?.seconds} onChange={e => setPrefs(p => ({ ...p, seconds: e.target.checked }))} />} label="Show seconds" />
        </Box>
        <Typography variant="caption" color="text.secondary">
          Times come from your browser's time-zone data, including daylight saving changes. Your list of cities is saved in this browser only.
        </Typography>
      </Paper>
    </Box>
  )
}
