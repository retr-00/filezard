import React, { useState, useCallback, useRef } from 'react'
import UploadZone, { DownloadButton } from '../../components/UploadZone'
import PasswordField from '../../components/PasswordField'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { inspectPdf, decryptPdf, PdfPasswordError, PdfNotEncryptedError } from '../../utils/qpdf'
import { Paper, Box, Typography, Button, Alert, Avatar, LinearProgress } from '@mui/material'
import LockOpenIcon from '@mui/icons-material/LockOpen'
// Lets the "working" state paint before the engine blocks the main thread (also in hidden tabs).
import { nextPaint } from '../shells/common'

const LARGE_FILE_BYTES = 50 * 1024 * 1024

export default function UnlockPdfTool() {
  const [file, setFile] = useState(null)
  const [source, setSource] = useState(null) // { bytes, encrypted, needsPassword }
  const [password, setPassword] = useState('')
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const loadId = useRef(0)

  const reset = useCallback(() => {
    loadId.current++
    setFile(null)
    setSource(null)
    setPassword('')
    setError('')
    setSuccess(false)
  }, [])

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    const id = ++loadId.current
    setFile(f)
    setSource(null)
    setPassword('')
    setError('')
    setSuccess(false)
    try {
      const bytes = await loadPdfBytes(f)
      const info = await inspectPdf(bytes)
      if (id === loadId.current) setSource({ bytes, ...info })
    } catch (e) {
      if (id === loadId.current) setError(e.message || 'This file could not be read as a PDF.')
    }
  }, [])

  const unlock = useCallback(async () => {
    if (!source || !source.encrypted || processing) return
    setSuccess(false)
    if (source.needsPassword && !password) { setError('Enter the password that opens this PDF.'); return }

    setError('')
    setProcessing(true)
    await nextPaint()
    try {
      const result = await decryptPdf(source.bytes, source.needsPassword ? password : undefined)
      downloadPdfBytes(result, `unlocked_${file.name}`)
      setSuccess(true)
    } catch (e) {
      if (e instanceof PdfPasswordError) setError('Incorrect password. Check it and try again.')
      else if (e instanceof PdfNotEncryptedError) setError('This PDF is not password-protected.')
      else setError(e.message || 'This PDF could not be unlocked.')
    } finally {
      setProcessing(false)
    }
  }, [source, processing, file, password])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a password-protected PDF to unlock" />
  }

  const checking = !source && !error

  return (
    <Box className="max-w-lg mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Avatar sx={{ width: 40, height: 40, bgcolor: 'primary.light' }}>
            <LockOpenIcon sx={{ color: 'primary.main' }} />
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" fontWeight={600} noWrap>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(file.size / 1024).toFixed(1)} KB</Typography>
          </Box>
        </Box>

        {checking && <Typography variant="body2" color="text.secondary">Checking file…</Typography>}

        {source && !source.encrypted && (
          <Alert severity="info" variant="outlined">
            This PDF is not password-protected, so there is nothing to unlock.
          </Alert>
        )}

        {source && source.encrypted && !source.needsPassword && (
          <Alert severity="info" variant="outlined">
            This PDF opens without a password but restricts printing, copying or editing. Unlocking removes those restrictions.
          </Alert>
        )}

        {source && source.needsPassword && (
          <PasswordField
            label="PDF password"
            value={password}
            onChange={setPassword}
            onEnter={unlock}
            autoFocus
            helperText="Enter the password that opens this PDF. A forgotten password cannot be recovered."
          />
        )}

        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        {success && <Alert severity="success" variant="outlined">Unlocked and downloaded. The new file has no password or restrictions.</Alert>}

        {processing && (
          <Box>
            <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
              Unlocking…{file.size > LARGE_FILE_BYTES ? ' Large files take a few seconds, and the page will not respond until it finishes.' : ''}
            </Typography>
            <LinearProgress sx={{ height: 6, borderRadius: 3, bgcolor: '#e5e7eb', '& .MuiLinearProgress-bar': { bgcolor: '#e5322d' } }} />
          </Box>
        )}

        {source && source.encrypted && (
          <DownloadButton onClick={unlock} label="Unlock & Download" disabled={processing || (source.needsPassword && !password)} />
        )}
        <Button variant="text" color="inherit" size="small" fullWidth onClick={reset} disabled={processing}>
          Change File
        </Button>
      </Paper>
    </Box>
  )
}
