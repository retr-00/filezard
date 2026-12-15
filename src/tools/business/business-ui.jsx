// Small pieces shared by the business document builder, résumé and cover letter tools.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Typography, Button, IconButton, Tooltip, Alert, TextField, MenuItem } from '@mui/material'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import SaveAltIcon from '@mui/icons-material/SaveAlt'
import FileOpenIcon from '@mui/icons-material/FileOpen'
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf'
import { panelSx } from '../shells/common'

export const BRAND = '#2b579a'
const MAX_SAVED_FILE = 8 * 1024 * 1024

/** A titled form panel. */
export function Section({ title, subtitle, children, action }) {
  return (
    <Paper variant="outlined" sx={{ ...panelSx, gap: 2 }} component="section" aria-label={title}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="subtitle1" component="h2" fontWeight={700}>{title}</Typography>
          {subtitle && <Typography variant="caption" color="text.secondary">{subtitle}</Typography>}
        </Box>
        {action}
      </Box>
      {children}
    </Paper>
  )
}

/** A responsive grid: one column on phones, `columns` from the small breakpoint up. */
export function Grid({ columns = 2, children }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: `repeat(${columns}, minmax(0, 1fr))` }, gap: 2, alignItems: 'start' }}>
      {children}
    </Box>
  )
}

/** A full-width cell inside Grid. */
export const Wide = ({ children }) => <Box sx={{ gridColumn: '1 / -1' }}>{children}</Box>

/** A small outlined text field bound to a value. */
export function Field({ label, value, onChange, multiline, rows = 3, type, placeholder, help, error, inputMode, ariaLabel, maxLength = 3000 }) {
  return (
    <TextField
      label={label}
      value={value ?? ''}
      onChange={e => onChange(e.target.value)}
      size="small"
      fullWidth
      multiline={multiline}
      minRows={multiline ? rows : undefined}
      maxRows={multiline ? 16 : undefined}
      type={type}
      placeholder={placeholder}
      helperText={error || help}
      error={!!error}
      slotProps={{
        htmlInput: { inputMode, maxLength, 'aria-label': ariaLabel },
        inputLabel: type === 'date' ? { shrink: true } : undefined,
      }}
    />
  )
}

/** A select bound to a value. options: [{ value, label }] */
export function Choice({ label, value, onChange, options, help }) {
  return (
    <TextField select label={label} value={value} onChange={e => onChange(e.target.value)} size="small" fullWidth helperText={help}>
      {options.map(o => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  )
}

/** A colour picker with its hex value. */
export function ColorField({ label, value, onChange }) {
  const valid = /^#[0-9a-f]{6}$/i.test(value)
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
      <input
        type="color"
        value={valid ? value : BRAND}
        onChange={e => onChange(e.target.value)}
        aria-label={label}
        style={{ width: 42, height: 40, border: '1px solid #ddd', borderRadius: 6, padding: 2, background: '#fff', cursor: 'pointer', flexShrink: 0 }}
      />
      <Field label={label} value={value} onChange={onChange} error={valid ? '' : 'Use a colour like #2b579a'} maxLength={7} />
    </Box>
  )
}

/**
 * Move up, move down and remove buttons for one entry of a list. Pass `last` (is this the
 * final entry?) or `count` (the length of the list).
 */
export function RowActions({ index, count, last = index === count - 1, name, onMove, onRemove, removeLabel }) {
  return (
    <Box sx={{ display: 'flex', gap: 0.25, flexShrink: 0 }}>
      <Tooltip title="Move up">
        <span><IconButton size="small" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(index, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton></span>
      </Tooltip>
      <Tooltip title="Move down">
        <span><IconButton size="small" aria-label={`Move ${name} down`} disabled={last} onClick={() => onMove(index, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton></span>
      </Tooltip>
      <Tooltip title={removeLabel || 'Remove'}>
        <IconButton size="small" aria-label={`Remove ${name}`} onClick={() => onRemove(index)}><DeleteOutlineIcon fontSize="small" /></IconButton>
      </Tooltip>
    </Box>
  )
}

/** Immutable list helpers. */
export const listOps = {
  set: (list, index, value) => list.map((item, i) => (i === index ? value : item)),
  patch: (list, index, patch) => list.map((item, i) => (i === index ? { ...item, ...patch } : item)),
  move: (list, index, step) => {
    const j = index + step
    if (j < 0 || j >= list.length) return list
    const next = [...list]
    ;[next[index], next[j]] = [next[j], next[index]]
    return next
  },
  remove: (list, index) => list.filter((_, i) => i !== index),
}

/**
 * Builds a PDF from `value` after it stops changing for `delay` ms.
 * build(value) resolves to { bytes, pageCount, replaced, warnings } or { error }.
 */
export function usePdfBuild(build, value, delay = 400) {
  const [state, setState] = useState({ bytes: null, pageCount: 0, replaced: [], warnings: [], error: '', busy: true })
  const runId = useRef(0)
  useEffect(() => {
    const id = ++runId.current
    setState(s => (s.busy ? s : { ...s, busy: true }))
    const timer = setTimeout(async () => {
      try {
        const out = await build(value)
        if (id !== runId.current) return
        if (out.error) setState({ bytes: null, pageCount: 0, replaced: [], warnings: [], error: out.error, busy: false })
        else setState({ bytes: out.bytes, pageCount: out.pageCount, replaced: out.replaced || [], warnings: out.warnings || [], error: '', busy: false })
      } catch {
        if (id === runId.current) setState({ bytes: null, pageCount: 0, replaced: [], warnings: [], error: 'The PDF could not be created from these details. Try removing unusual characters or the logo.', busy: false })
      }
    }, delay)
    return () => clearTimeout(timer)
  }, [build, value, delay])
  return state
}

/**
 * Replacing the whole form (example, clear, open file) with a way back:
 * replace(next, text) swaps the value and shows a notice with an Undo button.
 */
export function useUndoableReplace(value, setValue) {
  const [notice, setNotice] = useState(null)
  const replace = (next, text, severity = 'success') => {
    setNotice({ text, severity, previous: value })
    setValue(next)
  }
  const show = (text, severity = 'error') => setNotice({ text, severity, previous: null })
  const element = notice && (
    <Alert
      severity={notice.severity}
      variant="outlined"
      onClose={() => setNotice(null)}
      action={notice.previous ? (
        <Button color="inherit" size="small" onClick={() => { setValue(notice.previous); setNotice(null) }} sx={{ textTransform: 'none' }}>Undo</Button>
      ) : undefined}
      sx={{ '& .MuiAlert-action': { alignItems: 'center' } }}
    >
      {notice.text}
    </Alert>
  )
  return { replace, show, element }
}

/** Opens a saved .json file and hands its text to onText. */
export function useJsonFile(onText, onError) {
  const input = useRef(null)
  const onChange = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_SAVED_FILE) {
      onError('This file is too large to be a saved form.')
      return
    }
    try {
      onText(await file.text())
    } catch {
      onError('This file could not be read.')
    }
  }
  const element = <input ref={input} type="file" hidden accept=".json,application/json" onChange={onChange} />
  return { open: () => input.current?.click(), element }
}

/** Download, save, open, example and clear buttons. */
export function FileActions({ onDownload, downloading, downloadDisabled, onSave, onOpen, onExample, onClear, saveHint }) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
      <Button
        variant="contained"
        startIcon={<PictureAsPdfIcon />}
        onClick={onDownload}
        disabled={downloading || downloadDisabled}
        sx={{ textTransform: 'none', bgcolor: BRAND, '&:hover': { bgcolor: '#1e3f73' } }}
      >
        {downloading ? 'Preparing…' : 'Download PDF'}
      </Button>
      <Tooltip title={saveHint || 'Keep your details in a file on your device and open it here later'}>
        <Button variant="outlined" startIcon={<SaveAltIcon />} onClick={onSave} sx={{ textTransform: 'none' }}>Save as file</Button>
      </Tooltip>
      <Button variant="outlined" startIcon={<FileOpenIcon />} onClick={onOpen} sx={{ textTransform: 'none' }}>Open saved file</Button>
      <Button startIcon={<AutoAwesomeIcon />} onClick={onExample} sx={{ textTransform: 'none' }}>Fill with example</Button>
      <Button color="inherit" startIcon={<RestartAltIcon />} onClick={onClear} sx={{ textTransform: 'none' }}>Clear</Button>
    </Box>
  )
}

/** Explains characters the PDF fonts could not print. */
export function ReplacedNotice({ chars }) {
  if (!chars?.length) return null
  const shown = chars.slice(0, 24).join(' ')
  return (
    <Alert severity="info" variant="outlined">
      The PDF uses the standard fonts every PDF reader has, which cannot show these characters: <strong>{shown}</strong>
      {chars.length > 24 ? ' and more' : ''}. Letters lose their accents (ł → l) and other symbols print as “?”. Currency symbols the fonts lack are written as codes, such as INR.
    </Alert>
  )
}

/** Plain-language warnings from a PDF build. */
export function Warnings({ list }) {
  if (!list?.length) return null
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {list.map(text => <Alert key={text} severity="warning" variant="outlined">{text}</Alert>)}
    </Box>
  )
}
