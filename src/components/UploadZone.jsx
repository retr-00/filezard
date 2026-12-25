import React, { useCallback, useState, useRef } from 'react'
import {
  Box, Paper, Typography, Button, IconButton, Avatar, LinearProgress,
  Slider as MuiSlider, TextField, Select as MuiSelect, MenuItem, FormControl,
  InputLabel, Switch, FormControlLabel, ToggleButtonGroup, ToggleButton, Chip, InputAdornment
} from '@mui/material'
import { Upload, FolderOpen } from 'lucide-react'
import CloseIcon from '@mui/icons-material/Close'
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile'
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf'
import ImageIcon from '@mui/icons-material/Image'
import DownloadIcon from '@mui/icons-material/Download'
import AudioFileIcon from '@mui/icons-material/AudioFile'
import VideoFileIcon from '@mui/icons-material/VideoFile'
import { formatBytes } from '../specs/util.js'
import { previewUrl } from '../utils/imagePreview.js'

const WILDCARD_NAMES = { 'image/*': 'Images', 'video/*': 'Videos', 'audio/*': 'Audio', 'text/*': 'Text files' }

/** "Supported: PDF, DOCX" from an accept string like ".pdf,application/pdf,.docx". */
export function acceptLabel(accept) {
  const parts = String(accept || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!parts.length || parts.some(p => p === '*/*' || p === '*')) return 'All file types'
  const hasExtensions = parts.some(p => p.startsWith('.'))
  const names = []
  for (const p of parts) {
    if (WILDCARD_NAMES[p]) names.push(WILDCARD_NAMES[p])
    else if (p.startsWith('.')) names.push(p.slice(1).toUpperCase())
    else if (!hasExtensions && p.includes('/')) {
      const sub = p.split('/')[1].replace(/^x-/, '')
      if (/^[a-z0-9]{2,5}$/.test(sub)) names.push(sub.toUpperCase())
    }
  }
  return names.length ? `Supported: ${[...new Set(names)].join(', ')}` : 'All file types'
}

/** Whether a file matches an accept string such as '.pdf,application/pdf', 'image/*' or '*\/*'. */
export function matchesAccept(file, accept) {
  const parts = String(accept || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!parts.length || parts.includes('*/*') || parts.includes('*')) return true
  const name = String(file?.name || '').toLowerCase()
  const type = String(file?.type || '').toLowerCase()
  return parts.some(p => (p.startsWith('.') ? name.endsWith(p) : p.endsWith('/*') ? type.startsWith(p.slice(0, -1)) : type === p))
}

export default function UploadZone({ accept, multiple, onFiles, maxFiles, children, label }) {
  const [dragOver, setDragOver] = useState(false)
  const [rejected, setRejected] = useState('')
  const inputRef = useRef(null)

  const [opening, setOpening] = useState(false)
  const handleFiles = useCallback(async (fileList) => {
    const files = Array.from(fileList)
    if (opening || !files.length) return
    const usable = files.filter(file => matchesAccept(file, accept))
    if (!usable.length) {
      setRejected('Choose a supported file. ' + acceptLabel(accept))
      return
    }
    const limit = multiple ? maxFiles || usable.length : 1
    const selected = usable.slice(0, limit)
    setRejected(selected.length < files.length ? 'Some files were skipped. ' + acceptLabel(accept) : '')
    setOpening(true)
    try {
      await onFiles(selected)
    } catch (error) {
      setRejected(error?.message || 'Could not open this file. Check that it is a valid file and try again.')
    } finally {
      setOpening(false)
    }
  }, [accept, maxFiles, multiple, onFiles, opening])

  if (children) return children

  return (
    <div
      className={'upload-zone' + (dragOver ? ' dragging' : '')}
      onClick={() => { if (!opening) inputRef.current?.click() }}
      onDrop={e => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files) }}
      onDragOver={e => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false) }}
    >
      <input
        ref={inputRef} type="file" hidden accept={accept} multiple={multiple}
        onClick={e => e.stopPropagation()}
        onChange={e => { handleFiles(e.target.files); e.target.value = '' }}
      />
      <span className="upload-icon"><Upload size={27} /></span>
      <strong>{label || (multiple ? 'Drop files here' : 'Drop a file here')}</strong>
      <p>{acceptLabel(accept)}{multiple && ' · Multiple files allowed'}</p>
      {rejected && <p role="alert">{rejected}</p>}
      <button type="button" disabled={opening}>
        <FolderOpen size={19} />{opening ? 'Opening…' : multiple ? 'Choose files' : 'Choose file'}
      </button>
    </div>
  )
}

export function FilePreview({ file, onRemove }) {
  const isImage = file.type.startsWith('image/')
  const isPdf = file.type === 'application/pdf'
  const [preview, setPreview] = useState(null)

  React.useEffect(() => {
    if (!isImage) return undefined
    // SVGs get a data: URL so their scripts can never run as this site (see utils/imagePreview.js).
    let cancelled = false
    let revoke = () => {}
    previewUrl(file).then((p) => {
      if (cancelled) p.revoke()
      else { revoke = p.revoke; setPreview(p.url) }
    }).catch(() => {})
    return () => { cancelled = true; revoke() }
  }, [file, isImage])

  return (
    <Paper
      elevation={0}
      sx={{
        display: 'flex', alignItems: 'center', gap: 2, p: 1.5, borderRadius: 2.5,
        border: '1px solid', borderColor: 'grey.200', bgcolor: '#fff',
        transition: 'all 0.2s',
        '&:hover': { borderColor: 'grey.300', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' },
      }}
    >
      {preview ? (
        <Avatar
          src={preview}
          variant="rounded"
          sx={{ width: 44, height: 44, border: '1px solid', borderColor: 'grey.200' }}
        />
      ) : (
        <Avatar variant="rounded" sx={{ width: 44, height: 44, bgcolor: isPdf ? '#fde8e8' : '#e8f0fd' }}>
          {isPdf
            ? <PictureAsPdfIcon sx={{ color: '#e5322d', fontSize: 20 }} />
            : isImage
              ? <ImageIcon sx={{ color: '#4a90d9', fontSize: 20 }} />
              : file.type.startsWith('audio/')
                ? <AudioFileIcon sx={{ color: '#4a90d9', fontSize: 20 }} />
                : file.type.startsWith('video/')
                  ? <VideoFileIcon sx={{ color: '#4a90d9', fontSize: 20 }} />
                  : <InsertDriveFileIcon sx={{ color: '#4a90d9', fontSize: 20 }} />}
        </Avatar>
      )}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" fontWeight={500} noWrap color="text.primary" title={file.name}>
          {file.name}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {formatBytes(file.size)}
        </Typography>
      </Box>
      {onRemove && (
        <IconButton size="small" onClick={onRemove} aria-label={`Remove ${file.name}`} sx={{ color: 'grey.400', '&:hover': { color: '#087e63', bgcolor: '#e3f8ef' } }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      )}
    </Paper>
  )
}

export function DownloadButton({ onClick, label, disabled }) {
  return (
    <Button
      onClick={onClick}
      disabled={disabled}
      variant="contained"
      fullWidth
      disableElevation
      startIcon={<DownloadIcon />}
      sx={{
        bgcolor: '#087e63',
        textTransform: 'none',
        fontWeight: 600,
        py: 1.3,
        borderRadius: 2,
        fontSize: '0.9rem',
        '&:hover': { bgcolor: '#06614c' },
        '&.Mui-disabled': { bgcolor: '#e0e0e0', color: '#aaa' },
      }}
    >
      {label || 'Download'}
    </Button>
  )
}

export function ProgressBar({ progress, label }) {
  return (
    <Box sx={{ width: '100%' }}>
      {label && (
        <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
          {label}
        </Typography>
      )}
      <LinearProgress
        variant="determinate"
        value={progress}
        sx={{
          height: 6, borderRadius: 3, bgcolor: '#e5e7eb',
          '& .MuiLinearProgress-bar': { bgcolor: '#087e63', borderRadius: 3 },
        }}
      />
      {progress > 0 && (
        <Typography variant="caption" fontWeight={600} color="#087e63" sx={{ display: 'block', textAlign: 'right', mt: 0.5 }}>
          {Math.round(progress)}%
        </Typography>
      )}
    </Box>
  )
}

export function Slider({ label, value, onChange, min, max, step, suffix }) {
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="body2" fontWeight={500} color="text.secondary">{label}</Typography>
        <Chip
          label={`${value}${suffix || ''}`}
          size="small"
          sx={{ bgcolor: '#e3f8ef', color: '#087e63', fontWeight: 600, fontSize: '0.75rem', height: 24 }}
        />
      </Box>
      <MuiSlider
        aria-label={label}
        value={value}
        onChange={(_, v) => onChange(v)}
        min={min}
        max={max}
        step={step || 1}
        size="small"
        sx={{
          color: '#087e63',
          '& .MuiSlider-thumb': {
            width: 16, height: 16,
            '&:hover, &.Mui-focusVisible': { boxShadow: '0 0 0 6px rgba(8,126,99,0.15)' },
          },
        }}
      />
    </Box>
  )
}

export function Select({ label, value, onChange, options }) {
  const labelId = React.useId()
  return (
    <FormControl fullWidth size="small">
      {label && <InputLabel id={labelId} sx={{ '&.Mui-focused': { color: '#087e63' } }}>{label}</InputLabel>}
      <MuiSelect
        labelId={label ? labelId : undefined}
        value={value}
        onChange={e => onChange(e.target.value)}
        label={label}
        sx={{
          borderRadius: 2,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#ddd' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#bbb' },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#087e63' },
        }}
      >
        {options.map(opt => (
          <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
        ))}
      </MuiSelect>
    </FormControl>
  )
}

export function Toggle({ label, checked, onChange }) {
  return (
    <FormControlLabel
      control={
        <Switch
          checked={checked}
          onChange={e => onChange(e.target.checked)}
          sx={{
            '& .MuiSwitch-switchBase.Mui-checked': { color: '#087e63' },
            '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { bgcolor: '#087e63' },
          }}
        />
      }
      label={<Typography variant="body2" fontWeight={500} color="text.secondary">{label}</Typography>}
    />
  )
}

export function NumberInput({ label, value, onChange, min, max, suffix }) {
  return (
    <TextField
      label={label}
      type="number"
      value={value}
      onChange={e => onChange(Number(e.target.value))}
      size="small"
      fullWidth
      slotProps={{
        htmlInput: { min, max },
        input: suffix ? { endAdornment: <InputAdornment position="end">{suffix}</InputAdornment> } : undefined,
      }}
      sx={{
        '& .MuiOutlinedInput-root': {
          borderRadius: 2,
          '& fieldset': { borderColor: '#ddd' },
          '&:hover fieldset': { borderColor: '#bbb' },
          '&.Mui-focused fieldset': { borderColor: '#087e63' },
        },
        '& .MuiInputLabel-root.Mui-focused': { color: '#087e63' },
      }}
    />
  )
}

export function TabGroup({ tabs, activeTab, onTabChange }) {
  return (
    <Paper elevation={0} sx={{ bgcolor: '#f5f5f5', borderRadius: 2, p: 0.5, display: 'inline-flex' }}>
      <ToggleButtonGroup
        value={activeTab}
        exclusive
        onChange={(_, v) => { if (v !== null) onTabChange(v) }}
        size="small"
        sx={{
          '& .MuiToggleButton-root': {
            border: 'none',
            borderRadius: '8px !important',
            textTransform: 'none',
            fontWeight: 600,
            fontSize: '0.8rem',
            px: 2, py: 0.8,
            color: '#888',
            '&.Mui-selected': {
              bgcolor: '#fff',
              color: '#087e63',
              boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
              '&:hover': { bgcolor: '#fff' },
            },
          },
        }}
      >
        {tabs.map(tab => (
          <ToggleButton key={tab.value} value={tab.value}>
            {tab.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </Paper>
  )
}
