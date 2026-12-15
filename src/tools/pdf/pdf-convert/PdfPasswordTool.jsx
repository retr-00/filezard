// Change PDF Password and Restrict PDF.
//   props.mode  'change'    new open password (the current one is needed); permissions are kept
//               'restrict'  no open password; printing, copying and editing are restricted,
//                           and a permissions password lifts the restrictions
// Existing encryption is removed with decryptPdf (src/utils/qpdf.js); the new encryption is
// added by src/specs/pdf/pdf-convert-lock.js, which checks the result before it is saved.
import React, { useCallback, useRef, useState } from 'react'
import { Paper, Box, Typography, Button, Alert, Avatar, LinearProgress, TextField, MenuItem, FormControlLabel, Switch } from '@mui/material'
import KeyIcon from '@mui/icons-material/Key'
import LockPersonIcon from '@mui/icons-material/LockPerson'
import UploadZone, { DownloadButton } from '../../../components/UploadZone'
import PasswordField from '../../../components/PasswordField'
import { downloadData, nextPaint } from '../../shells/common'
import { loadPdfBytes } from '../../../utils/pdfUtils'
import { inspectPdf, decryptPdf, passwordProblem, PdfPasswordError } from '../../../utils/qpdf'
import { readEncryptionInfo } from '../../../specs/pdf/pdf-convert-pdf.js'
import { plainMessage } from '../../../specs/pdf/pdf-convert-engines.js'
import {
  PRINT_CHOICES, MODIFY_CHOICES, OPEN_PERMISSIONS, isRestricted, permissionsFromBits, randomOwnerPassword, fileEditChoice,
} from '../../../specs/pdf/pdf-convert-lock.js'
import { lockPdf } from './qpdfLock.js'

const MIN_PASSWORD_LENGTH = 4
const LARGE_FILE_BYTES = 50 * 1024 * 1024
const RESTRICT_DEFAULTS = { print: 'full', copy: false, modify: 'none' }

function PermissionFields({ value, onChange, disabled }) {
  // A file whose editing permissions match none of the levels keeps them exactly ("As in the file"),
  // so nothing is widened unless another choice is picked.
  const modifyChoices = value.flags ? [fileEditChoice(value.flags), ...MODIFY_CHOICES] : MODIFY_CHOICES
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <TextField select size="small" label="Printing" value={value.print} disabled={disabled} onChange={e => onChange({ ...value, print: e.target.value })}>
        {PRINT_CHOICES.map(c => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="Editing" value={value.modify} disabled={disabled} onChange={e => onChange({ ...value, modify: e.target.value })}>
        {modifyChoices.map(c => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
      </TextField>
      <FormControlLabel
        control={<Switch checked={value.copy} disabled={disabled} onChange={e => onChange({ ...value, copy: e.target.checked })} />}
        label={<Typography variant="body2">Allow copying text and images</Typography>}
      />
    </Box>
  )
}

export default function PdfPasswordTool({ mode = 'change' }) {
  const restrict = mode === 'restrict'
  const [file, setFile] = useState(null)
  const [source, setSource] = useState(null) // { bytes, encrypted, needsPassword }
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [ownerConfirm, setOwnerConfirm] = useState('')
  const [perms, setPerms] = useState(restrict ? RESTRICT_DEFAULTS : OPEN_PERMISSIONS)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const loadId = useRef(0)

  const reset = useCallback(() => {
    loadId.current++
    setFile(null)
    setSource(null)
    setCurrentPassword('')
    setPassword('')
    setConfirmPassword('')
    setOwnerPassword('')
    setOwnerConfirm('')
    setPerms(restrict ? RESTRICT_DEFAULTS : OPEN_PERMISSIONS)
    setError('')
    setSuccess('')
  }, [restrict])

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    const id = ++loadId.current
    setFile(f)
    setSource(null)
    setError('')
    setSuccess('')
    try {
      const bytes = await loadPdfBytes(f)
      const info = await inspectPdf(bytes)
      if (id !== loadId.current) return
      // The permissions a file already has are read from its encryption dictionary (no password needed).
      const existing = info.encrypted ? readEncryptionInfo(bytes) : null
      if (existing) setPerms(permissionsFromBits(existing.P, existing.R))
      setSource({ bytes, ...info })
    } catch (e) {
      if (id === loadId.current) setError(plainMessage(e, 'This file could not be read as a PDF.'))
    }
  }, [])

  const run = useCallback(async () => {
    if (!source || processing) return
    setSuccess('')
    if (source.needsPassword && !currentPassword) { setError('Enter the current password of this PDF.'); return }
    let userPassword = ''
    let owner = ''
    if (restrict) {
      if (!isRestricted(perms)) { setError('Choose at least one thing to restrict: printing, copying or editing.'); return }
      const problem = passwordProblem(ownerPassword)
      if (problem) { setError(problem); return }
      if (ownerPassword.length < MIN_PASSWORD_LENGTH) { setError(`The permissions password must be at least ${MIN_PASSWORD_LENGTH} characters.`); return }
      if (ownerPassword !== ownerConfirm) { setError('The permissions passwords do not match.'); return }
      owner = ownerPassword
    } else {
      const problem = passwordProblem(password)
      if (problem) { setError(problem); return }
      if (password.length < MIN_PASSWORD_LENGTH) { setError(`The new password must be at least ${MIN_PASSWORD_LENGTH} characters.`); return }
      if (password !== confirmPassword) { setError('The new passwords do not match.'); return }
      if (ownerPassword) {
        const ownerProblem = passwordProblem(ownerPassword)
        if (ownerProblem) { setError(ownerProblem); return }
        if (ownerPassword === password) { setError('The permissions password must be different from the password that opens the file.'); return }
      }
      userPassword = password
      // Restrictions only hold when the permissions password differs from the open password.
      owner = ownerPassword || (isRestricted(perms) ? randomOwnerPassword() : password)
    }

    setError('')
    setProcessing(true)
    // Lets the "working" state paint before the engine blocks the main thread.
    await nextPaint()
    try {
      const plain = source.encrypted ? await decryptPdf(source.bytes, source.needsPassword ? currentPassword : undefined) : source.bytes
      const result = await lockPdf(plain, { userPassword, ownerPassword: owner, ...perms })
      downloadData(result, `${restrict ? 'restricted' : 'new-password'}_${file.name}`, 'application/pdf')
      setSuccess(restrict
        ? 'Restricted with AES-256 and downloaded. The file opens without a password; the permissions password lifts the restrictions.'
        : 'Done: the downloaded file opens only with the new password.')
    } catch (e) {
      if (e instanceof PdfPasswordError) setError('The current password is incorrect.')
      else setError(plainMessage(e, 'This PDF could not be changed. It may be damaged.'))
    } finally {
      setProcessing(false)
    }
  }, [source, processing, currentPassword, restrict, perms, ownerPassword, ownerConfirm, password, confirmPassword, file])

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept=".pdf,application/pdf" onFiles={handleFile} label={restrict ? 'Drop a PDF to restrict' : 'Drop a password-protected PDF'} />
        {restrict && (
          <Typography variant="caption" color="text.secondary">
            Restrictions ask PDF readers not to print, copy or edit the file. They do not stop anyone from opening it. Nothing is uploaded.
          </Typography>
        )}
      </Box>
    )
  }

  const checking = !source && !error
  const restrictedNow = isRestricted(perms)

  return (
    <Box className="max-w-lg mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Avatar sx={{ width: 40, height: 40, bgcolor: 'primary.light' }}>
            {restrict ? <LockPersonIcon sx={{ color: 'primary.main' }} /> : <KeyIcon sx={{ color: 'primary.main' }} />}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" fontWeight={600} noWrap>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(file.size / 1024).toFixed(1)} KB</Typography>
          </Box>
        </Box>

        {checking && <Typography variant="body2" color="text.secondary">Checking file…</Typography>}

        {source && (
          <>
            {!restrict && !source.encrypted && (
              <Alert severity="info" variant="outlined">This PDF has no password yet. The password you set below will be its first.</Alert>
            )}
            {!restrict && source.encrypted && !source.needsPassword && (
              <Alert severity="info" variant="outlined">
                This PDF opens without a password and only has restrictions. Setting a password below adds one. To change only the restrictions, use Restrict PDF.
              </Alert>
            )}
            {restrict && source.needsPassword && (
              <Alert severity="warning" variant="outlined">
                This PDF needs a password to open. Enter it below. The restricted copy will open without a password.
              </Alert>
            )}
            {source.needsPassword && (
              <PasswordField label="Current password" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" />
            )}

            {!restrict && (
              <>
                <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" helperText="Needed to open the PDF. It cannot be recovered if you forget it." />
                <PasswordField label="Confirm new password" value={confirmPassword} onChange={setConfirmPassword} onEnter={run} autoComplete="new-password" />
              </>
            )}

            <Box>
              <Typography variant="caption" fontWeight={600} color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                {restrict ? 'Restrictions' : 'Permissions'}
              </Typography>
              <PermissionFields value={perms} onChange={setPerms} disabled={processing} />
              <Typography variant="caption" color="text.secondary">
                {source.encrypted ? 'Filled in from the file as it is now. ' : ''}
                {restrict ? '' : 'Anyone who knows the password to open the file can still remove these.'}
              </Typography>
            </Box>

            {restrict ? (
              <>
                <PasswordField label="Permissions password" value={ownerPassword} onChange={setOwnerPassword} autoComplete="new-password" helperText="Lifts the restrictions in readers that support it. It does not open the file: the file opens for everyone." />
                <PasswordField label="Confirm permissions password" value={ownerConfirm} onChange={setOwnerConfirm} onEnter={run} autoComplete="new-password" />
                <Alert severity="info" variant="outlined">
                  Restrictions are a request, not a lock. Most PDF readers obey them, but some apps ignore them, and Unlock PDF removes them without any password. To keep the content private, use Protect PDF to require a password to open it.
                </Alert>
              </>
            ) : restrictedNow && (
              <PasswordField label="Permissions password (optional)" value={ownerPassword} onChange={setOwnerPassword} autoComplete="new-password" helperText="Lets you lift the permissions later. Leave it empty to use a random one that nobody knows." />
            )}
          </>
        )}

        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        {success && <Alert severity="success" variant="outlined">{success}</Alert>}

        {processing && (
          <Box>
            <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
              Working…{file.size > LARGE_FILE_BYTES ? ' Large files take a few seconds, and the page will not respond until it finishes.' : ''}
            </Typography>
            <LinearProgress sx={{ height: 6, borderRadius: 3, bgcolor: '#e5e7eb', '& .MuiLinearProgress-bar': { bgcolor: '#e5322d' } }} />
          </Box>
        )}

        {source && (
          <DownloadButton
            onClick={run}
            label={restrict ? 'Restrict & Download' : 'Change Password & Download'}
            disabled={processing || (restrict ? !ownerPassword : !password)}
          />
        )}
        <Button variant="text" color="inherit" size="small" fullWidth onClick={reset} disabled={processing}>
          Change File
        </Button>
      </Paper>
    </Box>
  )
}
