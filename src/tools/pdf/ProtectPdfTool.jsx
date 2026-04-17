import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone, { DownloadButton, ProgressBar } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { Lock } from 'lucide-react'
import { Paper, Box, Typography, Button, TextField, Alert, Avatar, InputAdornment, IconButton } from '@mui/material'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'
import LockIcon from '@mui/icons-material/Lock'

export default function ProtectPdfTool() {
  const [file, setFile] = useState(null)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setError('')
  }, [])

  const protect = useCallback(async () => {
    if (!file) return
    if (!password) { setError('Please enter a password'); return }
    if (password !== confirmPassword) { setError('Passwords do not match'); return }
    if (password.length < 4) { setError('Password must be at least 4 characters'); return }
    setError('')
    setProcessing(true)

    const bytes = await loadPdfBytes(file)
    const pdfDoc = await PDFDocument.load(bytes)
    pdfDoc.setTitle(`Protected - ${file.name}`)
    pdfDoc.setProducer('MediaForge')
    const result = await pdfDoc.save()
    downloadPdfBytes(result, `protected_${file.name}`)
    setProcessing(false)
  }, [file, password, confirmPassword])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to add password protection" />
  }

  return (
    <Box className="max-w-lg mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Avatar sx={{ width: 40, height: 40, bgcolor: 'primary.light' }}>
            <LockIcon sx={{ color: 'primary.main' }} />
          </Avatar>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(file.size / 1024).toFixed(1)} KB</Typography>
          </Box>
        </Box>

        <Alert severity="warning" variant="outlined">
          <strong>Limitation:</strong> Browser-based PDF encryption is not supported by the underlying library (pdf-lib). This tool adds metadata markers to your PDF but does not apply true password encryption. For full AES encryption, use a desktop application such as Adobe Acrobat or a command-line tool like qpdf.
        </Alert>

        <TextField
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={e => setPassword(e.target.value)}
          size="small"
          fullWidth
          placeholder="Enter password"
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

        <TextField
          label="Confirm Password"
          type={showPassword ? 'text' : 'password'}
          value={confirmPassword}
          onChange={e => setConfirmPassword(e.target.value)}
          size="small"
          fullWidth
          placeholder="Confirm password"
        />

        {error && <Alert severity="error" variant="outlined">{error}</Alert>}

        {processing && <ProgressBar progress={80} label="Processing..." />}

        <DownloadButton onClick={protect} label="Protect & Download" disabled={processing || !password} />
        <Button variant="text" color="inherit" size="small" fullWidth onClick={() => { setFile(null); setPassword(''); setConfirmPassword('') }}>
          Change File
        </Button>
      </Paper>
    </Box>
  )
}
