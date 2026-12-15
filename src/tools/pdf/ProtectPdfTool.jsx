import React, { useState, useCallback, useRef } from 'react'
import UploadZone, { DownloadButton, Toggle } from '../../components/UploadZone'
import PasswordField from '../../components/PasswordField'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { inspectPdf, encryptPdf, passwordProblem, PdfPasswordError } from '../../utils/qpdf'
import { Paper, Box, Typography, Button, Alert, Avatar, LinearProgress } from '@mui/material'
import LockIcon from '@mui/icons-material/Lock'
// Lets the "working" state paint before the engine blocks the main thread (also in hidden tabs,
// which never fire animation frames: it falls back to a timer).
import { nextPaint } from '../shells/common'

const MIN_PASSWORD_LENGTH = 4

const LARGE_FILE_BYTES = 50 * 1024 * 1024

// Restrictions only hold if the owner password differs from the open password.
// Nobody needs to know it, so a random one is used.
function randomOwnerPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

export default function ProtectPdfTool() {
  const [file, setFile] = useState(null)
  const [source, setSource] = useState(null) // { bytes, encrypted, needsPassword }
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [allowPrinting, setAllowPrinting] = useState(true)
  const [allowCopying, setAllowCopying] = useState(true)
  const [allowEditing, setAllowEditing] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const loadId = useRef(0)

  const reset = useCallback(() => {
    loadId.current++
    setFile(null)
    setSource(null)
    setCurrentPassword('')
    setPassword('')
    setConfirmPassword('')
    setAllowPrinting(true)
    setAllowCopying(true)
    setAllowEditing(true)
    setError('')
    setSuccess(false)
  }, [])

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    const id = ++loadId.current
    setFile(f)
    setSource(null)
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

  const protect = useCallback(async () => {
    if (!source || processing) return
    setSuccess(false)
    const problem = passwordProblem(password)
    if (problem) { setError(problem); return }
    if (password.length < MIN_PASSWORD_LENGTH) { setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`); return }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return }
    if (source.needsPassword && !currentPassword) { setError('Enter the current password of this PDF.'); return }

    setError('')
    setProcessing(true)
    await nextPaint()
    try {
      const restricted = !(allowPrinting && allowCopying && allowEditing)
      const result = await encryptPdf(source.bytes, {
        userPassword: password,
        ownerPassword: restricted ? randomOwnerPassword() : password,
        currentPassword: source.needsPassword ? currentPassword : undefined,
        allowPrinting,
        allowCopying,
        allowEditing,
      })
      downloadPdfBytes(result, `protected_${file.name}`)
      setSuccess(true)
    } catch (e) {
      if (e instanceof PdfPasswordError) setError('The current password is incorrect.')
      else setError(e.message || 'This PDF could not be encrypted.')
    } finally {
      setProcessing(false)
    }
  }, [source, processing, file, password, confirmPassword, currentPassword, allowPrinting, allowCopying, allowEditing])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to add password protection" />
  }

  const checking = !source && !error

  return (
    <Box className="max-w-lg mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Avatar sx={{ width: 40, height: 40, bgcolor: 'primary.light' }}>
            <LockIcon sx={{ color: 'primary.main' }} />
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" fontWeight={600} noWrap>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(file.size / 1024).toFixed(1)} KB</Typography>
          </Box>
        </Box>

        {checking && <Typography variant="body2" color="text.secondary">Checking file…</Typography>}

        {source && (
          <>
            {source.needsPassword && (
              <>
                <Alert severity="info" variant="outlined">
                  This PDF is already password-protected. Enter its current password to set a new one. Its
                  current printing, copying and editing permissions are replaced by the ones you choose below
                  (to keep them, use Change PDF Password instead).
                </Alert>
                <PasswordField label="Current password" value={currentPassword} onChange={setCurrentPassword} />
              </>
            )}
            {source.encrypted && !source.needsPassword && (
              <Alert severity="info" variant="outlined">
                This PDF already has restrictions but no password to open it. Protecting it replaces them.
              </Alert>
            )}

            <PasswordField
              label="Password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              helperText="Needed to open the PDF. It cannot be recovered if you forget it."
            />
            <PasswordField
              label="Confirm password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              onEnter={protect}
              autoComplete="new-password"
            />

            <Box>
              <Typography variant="caption" fontWeight={600} color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                Permissions
              </Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                <Toggle label="Allow printing" checked={allowPrinting} onChange={setAllowPrinting} />
                <Toggle label="Allow copying text and images" checked={allowCopying} onChange={setAllowCopying} />
                <Toggle label="Allow editing" checked={allowEditing} onChange={setAllowEditing} />
              </Box>
              <Typography variant="caption" color="text.secondary">
                PDF readers are asked to enforce these. Someone who knows the password can still remove them.
              </Typography>
            </Box>
          </>
        )}

        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        {success && (
          <Alert severity="success" variant="outlined">
            Encrypted with AES-256 and downloaded. The file now needs your password to open.
          </Alert>
        )}

        {processing && (
          <Box>
            <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
              Encrypting…{file.size > LARGE_FILE_BYTES ? ' Large files take a few seconds, and the page will not respond until it finishes.' : ''}
            </Typography>
            <LinearProgress sx={{ height: 6, borderRadius: 3, bgcolor: '#e5e7eb', '& .MuiLinearProgress-bar': { bgcolor: '#e5322d' } }} />
          </Box>
        )}

        {source && <DownloadButton onClick={protect} label="Protect & Download" disabled={processing || !password} />}
        <Button variant="text" color="inherit" size="small" fullWidth onClick={reset} disabled={processing}>
          Change File
        </Button>
      </Paper>
    </Box>
  )
}
