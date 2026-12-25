// Building blocks shared by the tool shells and by bespoke tools.
import React, { useEffect, useRef, useState } from 'react'
import {
  Box, TextField, MenuItem, Switch, FormControlLabel, Slider, Typography, Button, Tooltip, IconButton,
} from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import CheckIcon from '@mui/icons-material/Check'
import DownloadIcon from '@mui/icons-material/Download'
import PasswordField from '../../components/PasswordField.jsx'
import { optionDefaults, effectiveValues, numberOption } from '../../specs/util.js'

/**
 * Option schema used by every shell:
 * { key, label, type, default?, help?, placeholder?, wide?, show?(values) }
 *   label, help, unit and placeholder may also be functions of the current values,
 *   e.g. unit: values => values.units   (shown as 'mm', 'in' or 'pt')
 *   type 'select'   choices: [{ value, label }]
 *   type 'toggle'
 *   type 'number'   min?, max?, step?, unit?   (the shells clamp to min/max and turn a cleared field
 *                                               back into the default before calling the spec;
 *                                               CalcTool passes '' through instead)
 *   type 'range'    min, max, step?, unit?   (slider)
 *   type 'password' masked text with a show/hide button, no spell check or autofill
 *                   (autoComplete? to override 'off'); for secrets, keys and passwords
 *   secret: true    on a 'text' or 'textarea' option (a PEM key, say): visible, but no spell
 *                   check, autocorrect, autofill or grammar extensions
 *   type 'color'    any CSS colour; the spec only receives text the browser accepts as a colour
 *   type 'text' | 'textarea' | 'date' | 'time' | 'datetime'
 * Starting values: optionDefaults() in src/specs/util.js (DOM-free, usable in specs and tests).
 */
export const defaultsFor = optionDefaults
export { effectiveValues }

/** Option texts may depend on the other values. */
const textOf = (text, values) => (typeof text === 'function' ? text(values) : text)

const isCssColor = (text) => (typeof CSS !== 'undefined' && CSS.supports
  ? CSS.supports('color', text)
  : /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text))

let colorContext = null
/** '#rrggbb' for any CSS colour the browser can read (alpha dropped), or null. */
export function toHexColor(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const text = value.trim()
  const short = /^#([0-9a-f]{3,4})$/i.exec(text)
  if (short) return `#${short[1].slice(0, 3).split('').map(c => c + c).join('')}`.toLowerCase()
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(text)
  if (long) return `#${long[1]}`.toLowerCase()
  if (typeof document === 'undefined' || !isCssColor(text)) return null
  colorContext ||= document.createElement('canvas').getContext('2d')
  colorContext.fillStyle = '#000000'
  colorContext.fillStyle = text
  const out = String(colorContext.fillStyle)
  if (/^#[0-9a-f]{6}$/i.test(out)) return out.toLowerCase()
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(out)
  return rgb ? `#${rgb.slice(1, 4).map(n => Number(n).toString(16).padStart(2, '0')).join('')}` : null
}

/** Colour option: free text plus the native picker; half-typed text is not sent to the spec. */
function ColorField({ option, value, onChange, common }) {
  const [text, setText] = useState(value ?? '')
  const sent = useRef(value)
  useEffect(() => {
    // Shuffle, Reset or a preset changed the value from outside.
    if (value !== sent.current) { sent.current = value; setText(value ?? '') }
  }, [value])
  const send = (next) => { sent.current = next; onChange(next) }
  const trimmed = text.trim()
  const invalid = trimmed !== '' && !isCssColor(trimmed)
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
      <input
        type="color"
        value={toHexColor(value) || '#000000'}
        onChange={e => { setText(e.target.value); send(e.target.value) }}
        aria-label={`${common.label} (colour picker)`}
        style={{ width: 40, height: 36, marginTop: 2, flexShrink: 0, border: '1px solid #ddd', borderRadius: 6, padding: 2, background: '#fff', cursor: 'pointer' }}
      />
      <TextField
        {...common}
        value={text}
        error={invalid}
        helperText={invalid ? 'Not a colour yet: try #3b82f6, rgb(59 130 246) or a colour name.' : common.helperText}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          if (!next.trim() || isCssColor(next.trim())) send(next)
        }}
        slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'none' } }}
      />
    </Box>
  )
}

// Secret text (keys, tokens) must not reach cloud spell checkers, grammar extensions or autofill.
const SECRET_INPUT = { spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off', autoComplete: 'off', 'data-gramm': 'false', 'data-lt-active': 'false' }

function OptionField({ option, value, onChange }) {
  const common = { label: option.label, helperText: option.help, size: 'small', fullWidth: true }
  if (option.secret && (option.type === 'text' || option.type === 'textarea')) {
    common.slotProps = { htmlInput: SECRET_INPUT }
  }
  switch (option.type) {
    case 'select':
      return (
        <TextField select {...common} value={value ?? ''} onChange={e => onChange(e.target.value)}>
          {option.choices.map(choice => (
            <MenuItem key={String(choice.value)} value={choice.value}>{choice.label}</MenuItem>
          ))}
        </TextField>
      )
    case 'toggle':
      return (
        <Box>
          <FormControlLabel
            control={<Switch checked={!!value} onChange={e => onChange(e.target.checked)} />}
            label={<Typography variant="body2">{option.label}</Typography>}
          />
          {option.help && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: -0.5 }}>{option.help}</Typography>}
        </Box>
      )
    case 'range': {
      // Show the value the spec really gets (a limit may have moved, e.g. after a unit change).
      const shownValue = numberOption(value, option.min ?? 0, option.min ?? -Infinity, option.max ?? Infinity)
      return (
        <Box>
          <Typography variant="body2" color="text.secondary">
            {option.label}: <strong>{shownValue}{option.unit || ''}</strong>
          </Typography>
          <Slider
            value={shownValue}
            min={option.min}
            max={option.max}
            step={option.step ?? 1}
            onChange={(_, v) => onChange(v)}
            size="small"
            aria-label={option.label}
            getAriaValueText={v => `${v}${option.unit || ''}`}
          />
          {option.help && <Typography variant="caption" color="text.secondary">{option.help}</Typography>}
        </Box>
      )
    }
    case 'number':
      return (
        <TextField
          {...common}
          type="number"
          value={value ?? ''}
          onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          slotProps={{
            htmlInput: { min: option.min, max: option.max, step: option.step ?? 'any' },
            input: option.unit ? { endAdornment: <Typography variant="caption" color="text.secondary">{option.unit}</Typography> } : undefined,
          }}
        />
      )
    case 'textarea':
      return <TextField {...common} multiline minRows={option.rows || 3} value={value ?? ''} onChange={e => onChange(e.target.value)} placeholder={option.placeholder} />
    case 'password':
      return <PasswordField label={option.label} value={value ?? ''} onChange={onChange} helperText={option.help} autoComplete={option.autoComplete ?? 'off'} />
    case 'color':
      return <ColorField option={option} value={value} onChange={onChange} common={common} />
    case 'date':
    case 'time':
      return <TextField {...common} type={option.type} value={value ?? ''} onChange={e => onChange(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
    case 'datetime':
      return <TextField {...common} type="datetime-local" value={value ?? ''} onChange={e => onChange(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
    default:
      return <TextField {...common} value={value ?? ''} onChange={e => onChange(e.target.value)} placeholder={option.placeholder} />
  }
}

/**
 * Renders an option schema. Options with show(values) === false are hidden.
 * `fixed` (a preset's spec.fixed) is merged into the values that show() sees.
 */
export function OptionsForm({ options = [], values, onChange, columns = 2, fixed }) {
  const seen = fixed ? { ...values, ...fixed } : values
  const visible = options.filter(option => !option.show || option.show(seen))
  if (!visible.length) return null
  return (
    // minmax(0, 1fr): a long select value must shrink (with an ellipsis) instead of widening the page.
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: `repeat(${columns}, minmax(0, 1fr))` }, gap: 2, alignItems: 'start' }}>
      {visible.map((option) => {
        const shown = {
          ...option,
          label: textOf(option.label, seen),
          help: textOf(option.help, seen),
          unit: textOf(option.unit, seen),
          placeholder: textOf(option.placeholder, seen),
          min: textOf(option.min, seen),
          max: textOf(option.max, seen),
          step: textOf(option.step, seen),
        }
        return (
          <Box key={option.key} sx={{ minWidth: 0, gridColumn: option.type === 'textarea' || option.wide ? '1 / -1' : 'auto' }}>
            <OptionField option={shown} value={values[option.key]} onChange={v => onChange({ ...values, [option.key]: v })} />
          </Box>
        )
      })}
    </Box>
  )
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Fallback for browsers or contexts without the async clipboard API.
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  }
}

export function CopyButton({ text, label = 'Copy', size = 'small', variant = 'outlined', disabled }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return undefined
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <Button
      size={size}
      variant={variant}
      disabled={disabled || !text}
      startIcon={copied ? <CheckIcon /> : <ContentCopyIcon />}
      onClick={async () => setCopied(await copyText(text))}
      sx={{ textTransform: 'none' }}
    >
      {copied ? 'Copied' : label}
    </Button>
  )
}

export function CopyIconButton({ text, title = 'Copy' }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return undefined
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <Tooltip title={copied ? 'Copied' : title}>
      <span>
        <IconButton size="small" aria-label={title} disabled={!text} onClick={async () => setCopied(await copyText(text))}>
          {copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
        </IconButton>
      </span>
    </Tooltip>
  )
}

/** Saves bytes, a Blob or a string as a file. */
export function downloadData(data, filename, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DownloadTextButton({ text, filename, type = 'text/plain', label = 'Download' }) {
  return (
    <Button
      size="small"
      variant="outlined"
      disabled={!text}
      startIcon={<DownloadIcon />}
      onClick={() => downloadData(text, filename, `${type};charset=utf-8`)}
      sx={{ textTransform: 'none' }}
    >
      {label}
    </Button>
  )
}

/** A grid of label/value tiles. stats: [{ label, value, hint? }] */
export function StatGrid({ stats = [], color = 'primary.main' }) {
  if (!stats.length) return null
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(auto-fill, minmax(150px, 1fr))' }, gap: 1.5 }}>
      {stats.map((stat, i) => (
        <Box key={i} sx={{ border: '1px solid #eee', borderRadius: 2, px: 1.5, py: 1.25, bgcolor: '#fff', minWidth: 0 }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{stat.label}</Typography>
          <Typography variant="h6" fontWeight={700} sx={{ color, wordBreak: 'break-word', fontSize: '1.15rem' }}>{stat.value}</Typography>
          {stat.hint && <Typography variant="caption" color="text.secondary">{stat.hint}</Typography>}
        </Box>
      ))}
    </Box>
  )
}

/** A simple table. table: { columns: string[], rows: (string|number)[][] } */
export function ResultTable({ table, maxHeight = 420 }) {
  if (!table?.rows?.length) return null
  return (
    <Box sx={{ overflow: 'auto', maxHeight, border: '1px solid #eee', borderRadius: 2, bgcolor: '#fff' }}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', '& th, & td': { px: 1.5, py: 0.75, borderBottom: '1px solid #f0f0f0', textAlign: 'left', verticalAlign: 'top' }, '& td': { whiteSpace: 'pre-line' }, '& th': { bgcolor: '#f9fafb', fontWeight: 700, position: 'sticky', top: 0 } }}>
        <thead>
          <tr>{table.columns.map((c, i) => <th key={i}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </Box>
    </Box>
  )
}

/** spec.notes: one sentence or a list of them, always shown (limits, assumptions, privacy). */
export function SpecNotes({ notes }) {
  const list = (Array.isArray(notes) ? notes : [notes]).filter(note => typeof note === 'string' && note.trim())
  if (!list.length) return null
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {list.map((note, i) => (
        <Typography key={i} variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.5 }}>{note}</Typography>
      ))}
    </Box>
  )
}

/**
 * Makes file names unique for a ZIP, ignoring case (Windows and macOS would clash on
 * "a.png" and "A.png"): the second "photo.png" becomes "photo (2).png".
 */
export function uniqueFileNames(names) {
  const used = new Set()
  return names.map((name) => {
    let candidate = name
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`
    used.add(candidate.toLowerCase())
    return candidate
  })
}

export const monoStyle = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }

/**
 * Resolves once the browser has had a chance to paint (so "Working…" shows before heavy
 * work starts). Falls back to a timer because hidden tabs never fire animation frames.
 */
export function nextPaint() {
  return new Promise((resolve) => {
    let done = false
    const finish = () => { if (!done) { done = true; resolve() } }
    requestAnimationFrame(() => setTimeout(finish, 0))
    setTimeout(finish, 100)
  })
}

/** Calls fn(value) after the value has stopped changing for `delay` ms. */
export function useDebouncedEffect(fn, deps, delay = 150) {
  useEffect(() => {
    const t = setTimeout(fn, delay)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, delay])
}

export const panelSx = { p: { xs: 2, sm: 3 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }
