import React, { useCallback, useState, useRef } from 'react'
import {
  Box, Paper, Typography, Button, IconButton, Avatar, LinearProgress,
  Slider as MuiSlider, TextField, Select as MuiSelect, MenuItem, FormControl,
  InputLabel, Switch, FormControlLabel, ToggleButtonGroup, ToggleButton, Chip, InputAdornment
} from '@mui/material'
import CloudUploadIcon from '@mui/icons-material/CloudUpload'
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

  const handleFiles = useCallback((fileList) => {
    const files = Array.from(fileList)
    if (maxFiles && files.length > maxFiles) {
      onFiles(files.slice(0, maxFiles))
    } else {
      onFiles(files)
    }
  }, [onFiles, maxFiles])

  const onDrop = useCallback((e) => {
    e.preventDefault()
    setDragOver(false)
    const dropped = Array.from(e.dataTransfer.files || [])
    if (!dropped.length) return
    // The file picker only offers matching files; a drop can bring anything.
    const usable = dropped.filter(file => matchesAccept(file, accept))
    const left = dropped.length - usable.length
    setRejected(left ? `${left === 1 ? 'That file is' : `${left} of those files are`} not a type this tool opens (${acceptLabel(accept).replace(/^Supported: /, '')}).` : '')
    if (usable.length) handleFiles(usable)
  }, [handleFiles, accept])

  const onDragOver = useCallback((e) => {
    e.preventDefault()
    setDragOver(true)
  }, [])

  const onDragLeave = useCallback(() => setDragOver(false), [])

  if (children) return children

  return (
    <Paper
      elevation={0}
      onClick={() => inputRef.current?.click()}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      sx={{
        border: '2px dashed',
        borderColor: dragOver ? '#e5322d' : '#d0d5dd',
        bgcolor: dragOver ? '#fef2f2' : '#fafbfc',
        borderRadius: 4,
        p: { xs: 5, md: 8 },
        textAlign: 'center',
        cursor: 'pointer',
        transition: 'all 0.25s ease',
        '&:hover': {
          borderColor: '#e5322d',
          bgcolor: '#fef8f8',
          transform: 'translateY(-2px)',
          boxShadow: '0 8px 24px rgba(229,50,45,0.08)',
        },
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        style={{ display: 'none' }}
        onChange={e => { if (e.target.files.length) handleFiles(e.target.files); e.target.value = '' }}
      />
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2.5 }}>
        <Avatar
          sx={{
            width: 72, height: 72, bgcolor: '#fde8e8',
            transition: 'transform 0.2s',
            '&:hover': { transform: 'scale(1.05)' },
          }}
        >
          <CloudUploadIcon sx={{ fontSize: 32, color: '#e5322d' }} />
        </Avatar>
        <Box>
          <Typography variant="subtitle1" fontWeight={600} color="text.primary" gutterBottom>
            {label || 'Drop files here or click to browse'}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {acceptLabel(accept)}
            {multiple ? ' \u2022 Multiple files allowed' : ''}
          </Typography>
          {rejected && (
            <Typography variant="body2" role="alert" sx={{ color: '#b42318', mt: 1 }}>{rejected}</Typography>
          )}
        </Box>
        <Button
          variant="contained"
          disableElevation
          sx={{
            bgcolor: '#e5322d',
            textTransform: 'none',
            fontWeight: 600,
            px: 4, py: 1.2,
            borderRadius: 2,
            fontSize: '0.9rem',
            '&:hover': { bgcolor: '#c0281f' },
          }}
        >
          Select Files
        </Button>
      </Box>
    </Paper>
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
        <IconButton size="small" onClick={onRemove} aria-label={`Remove ${file.name}`} sx={{ color: 'grey.400', '&:hover': { color: '#e5322d', bgcolor: '#fef2f2' } }}>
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
        bgcolor: '#e5322d',
        textTransform: 'none',
        fontWeight: 600,
        py: 1.3,
        borderRadius: 2,
        fontSize: '0.9rem',
        '&:hover': { bgcolor: '#c0281f' },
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
          '& .MuiLinearProgress-bar': { bgcolor: '#e5322d', borderRadius: 3 },
        }}
      />
      {progress > 0 && (
        <Typography variant="caption" fontWeight={600} color="#e5322d" sx={{ display: 'block', textAlign: 'right', mt: 0.5 }}>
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
          sx={{ bgcolor: '#fef2f2', color: '#e5322d', fontWeight: 600, fontSize: '0.75rem', height: 24 }}
        />
      </Box>
      <MuiSlider
        value={value}
        onChange={(_, v) => onChange(v)}
        min={min}
        max={max}
        step={step || 1}
        size="small"
        sx={{
          color: '#e5322d',
          '& .MuiSlider-thumb': {
            width: 16, height: 16,
            '&:hover, &.Mui-focusVisible': { boxShadow: '0 0 0 6px rgba(229,50,45,0.15)' },
          },
        }}
      />
    </Box>
  )
}

export function Select({ label, value, onChange, options }) {
  return (
    <FormControl fullWidth size="small">
      {label && <InputLabel sx={{ '&.Mui-focused': { color: '#e5322d' } }}>{label}</InputLabel>}
      <MuiSelect
        value={value}
        onChange={e => onChange(e.target.value)}
        label={label}
        sx={{
          borderRadius: 2,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#ddd' },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#bbb' },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#e5322d' },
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
            '& .MuiSwitch-switchBase.Mui-checked': { color: '#e5322d' },
            '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { bgcolor: '#e5322d' },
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
          '&.Mui-focused fieldset': { borderColor: '#e5322d' },
        },
        '& .MuiInputLabel-root.Mui-focused': { color: '#e5322d' },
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
              color: '#e5322d',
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
