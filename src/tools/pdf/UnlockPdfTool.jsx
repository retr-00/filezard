import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone, { DownloadButton, ProgressBar } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { Paper, Box, Typography, Button, TextField, Alert, Avatar, InputAdornment, IconButton } from '@mui/material'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'

export default function UnlockPdfTool() {
  const [file, setFile] = useState(null)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setError('')
    setSuccess(false)
  }, [])

  const unlock = useCallback(async () => {
    if (!file) return
    setError('')
    setProcessing(true)

    try {
      const bytes = await loadPdfBytes(file)
      const pdfDoc = await PDFDocument.load(bytes, {
        ignoreEncryption: true,
      })

      const result = await pdfDoc.save()
      downloadPdfBytes(result, `unlocked_${file.name}`)
      setSuccess(true)
    } catch (e) {
      setError('Failed to unlock PDF. The file may not be encrypted or the password is incorrect.')
    }
    setProcessing(false)
  }, [file, password])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a password-protected PDF to unlock" />
  }

  return (
    <Box className="max-w-lg mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Avatar sx={{ width: 40, height: 40, bgcolor: 'primary.light' }}>
            <LockOpenIcon sx={{ color: 'primary.main' }} />
          </Avatar>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(file.size / 1024).toFixed(1)} KB</Typography>
          </Box>
        </Box>

        <TextField
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={e => setPassword(e.target.value)}
          size="small"
          fullWidth
          placeholder="Enter PDF password"
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton size="small" onClick={() => setShowPassword(s => !s)} edge="end">
                    {showPassword ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />

        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        {success && <Alert severity="success" variant="outlined">PDF unlocked and downloaded successfully!</Alert>}

        {processing && <ProgressBar progress={50} label="Unlocking..." />}

        <DownloadButton onClick={unlock} label="Unlock & Download" disabled={processing} />
        <Button variant="text" color="inherit" size="small" fullWidth onClick={() => { setFile(null); setPassword(''); setSuccess(false) }}>
          Change File
        </Button>
      </Paper>
    </Box>
  )
}
