import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone, { DownloadButton, ProgressBar } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { Paper, Box, Typography, Button, Alert, Avatar } from '@mui/material'
import LockOpenIcon from '@mui/icons-material/LockOpen'

export default function UnlockPdfTool() {
  const [file, setFile] = useState(null)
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
  }, [file])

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

        <Alert severity="info" variant="outlined">
          <strong>Note:</strong> This tool attempts to re-save the PDF without encryption flags. It works for PDFs with owner-password restrictions (e.g., print/copy disabled) but cannot decrypt PDFs that require a user password to open. For those, use a desktop tool like qpdf.
        </Alert>

        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        {success && <Alert severity="success" variant="outlined">PDF unlocked and downloaded successfully!</Alert>}

        {processing && <ProgressBar progress={50} label="Unlocking..." />}

        <DownloadButton onClick={unlock} label="Unlock & Download" disabled={processing} />
        <Button variant="text" color="inherit" size="small" fullWidth onClick={() => { setFile(null); setSuccess(false) }}>
          Change File
        </Button>
      </Paper>
    </Box>
  )
}
