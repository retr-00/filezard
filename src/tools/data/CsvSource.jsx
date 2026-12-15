// Input panel for the CSV pages: paste text, or open a file. Opened files stay
// File objects and are read in chunks by the caller, so a 50 MB file never goes
// into a text box.
import React, { useRef } from 'react'
import { Box, Button, TextField, Typography, Chip } from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import { formatBytes } from '../../specs/util.js'
import { CSV_ACCEPT } from '../../specs/data/csv-core.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }

export default function CsvSource({ text, file, onText, onFile, sample, label = 'CSV data', rows = 6 }) {
  const input = useRef(null)
  const open = e => {
    const chosen = e.target.files?.[0]
    e.target.value = ''
    if (chosen) onFile(chosen)
  }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {file ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Chip label={`${file.name} · ${formatBytes(file.size)}`} onDelete={() => onFile(null)} sx={{ maxWidth: '100%' }} />
          <Typography variant="caption" color="text.secondary">Read from your device; nothing is uploaded.</Typography>
        </Box>
      ) : (
        <TextField
          label={label}
          placeholder="Paste CSV or TSV here, or open a file…"
          value={text}
          onChange={e => onText(e.target.value)}
          multiline
          minRows={rows}
          maxRows={14}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <Button size="small" startIcon={<UploadFileIcon />} onClick={() => input.current?.click()} sx={{ textTransform: 'none' }}>
          Open file
        </Button>
        <input ref={input} type="file" hidden accept={CSV_ACCEPT} onChange={open} aria-label="Open a CSV or TSV file" />
        {sample && !file && (
          <Button size="small" onClick={() => onText(sample)} sx={{ textTransform: 'none' }}>Try an example</Button>
        )}
        {(text || file) && (
          <Button size="small" color="inherit" onClick={() => { onFile(null); onText('') }} sx={{ textTransform: 'none' }}>Clear</Button>
        )}
        {!file && (
          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
            {text.length.toLocaleString('en-US')} characters
          </Typography>
        )}
      </Box>
    </Box>
  )
}
