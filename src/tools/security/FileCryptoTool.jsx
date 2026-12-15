// Encrypt File and Decrypt File pages.
//   props.mode  'encrypt' | 'decrypt'
// Uses the same format as the text pages (src/specs/security/encryption.js),
// read and written in 1 MiB chunks with progress. The result is built in memory
// before it is saved, which is what limits very large files.
import React, { useCallback, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, Typography, LinearProgress, Link } from '@mui/material'
import UploadZone, { DownloadButton, FilePreview } from '../../components/UploadZone'
import { downloadData, panelSx } from '../shells/common'
import PasswordInputs from './PasswordInputs'
import { encryptFile, decryptFile, looksEncrypted, passwordProblem, CryptoError, ENCRYPTED_EXTENSION } from '../../specs/security/encryption.js'
import { formatBytes } from '../../specs/util.js'

export default function FileCryptoTool({ mode = 'encrypt' }) {
  const encrypting = mode !== 'decrypt'
  const [file, setFile] = useState(null)
  const [ours, setOurs] = useState(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)
  const runId = useRef(0)

  const choose = useCallback(async (files) => {
    const next = files[0]
    if (!next) return
    const id = ++runId.current
    setFile(next)
    setDone(null)
    setError('')
    setBusy(false)
    setOurs(null)
    if (!encrypting) {
      try {
        const result = await looksEncrypted(next)
        if (id === runId.current) setOurs(result)
      } catch {
        if (id === runId.current) setError('This file could not be read.')
      }
    }
  }, [encrypting])

  const reset = () => {
    runId.current++
    setFile(null)
    setOurs(null)
    setPassword('')
    setConfirm('')
    setDone(null)
    setError('')
    setBusy(false)
    setProgress(null)
  }

  const run = async () => {
    if (!file || busy) return
    const problem = encrypting ? passwordProblem(password, confirm) : (password ? '' : 'Enter the password.')
    if (problem) { setError(problem); return }
    const id = ++runId.current
    setBusy(true)
    setError('')
    setDone(null)
    setProgress({ fraction: 0, label: 'Starting…' })
    try {
      const work = encrypting ? encryptFile : decryptFile
      const out = await work(file, password, { progress: (fraction, label) => { if (id === runId.current) setProgress({ fraction, label }) } })
      if (id !== runId.current) return
      setDone(out)
      downloadData(out.data, out.name, out.type)
    } catch (e) {
      if (id === runId.current) setError(e instanceof CryptoError ? e.message : 'The file could not be read. It may have been moved, or be too large for this device’s memory.')
    } finally {
      if (id === runId.current) { setBusy(false); setProgress(null) }
    }
  }

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept="*/*" onFiles={choose} label={encrypting ? 'Drop a file to encrypt' : `Drop an encrypted ${ENCRYPTED_EXTENSION} file`} />
        <Typography variant="caption" color="text.secondary">
          {encrypting
            ? 'Any file type works. The file is read and encrypted in your browser; it is never uploaded.'
            : <>Files made with <Link href="#/tool/encrypt-file">Encrypt File</Link> can be decrypted here, even if they were renamed.</>}
        </Typography>
      </Box>
    )
  }

  const notOurs = !encrypting && ours === false

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <FilePreview file={file} onRemove={busy ? undefined : reset} />
        {notOurs && (
          <Alert severity="warning" variant="outlined">
            This file was not made with Filezard’s Encrypt File, so it cannot be decrypted here. Choose the encrypted {ENCRYPTED_EXTENSION} file.
          </Alert>
        )}
        {!notOurs && (
          <PasswordInputs encrypting={encrypting} password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} onEnter={run} />
        )}
        {busy && progress && (
          <Box>
            <Typography variant="caption" color="text.secondary">{progress.label}</Typography>
            <LinearProgress
              variant={progress.fraction > 0 ? 'determinate' : 'indeterminate'}
              value={Math.round(progress.fraction * 100)}
              sx={{ height: 6, borderRadius: 3 }}
              aria-label={progress.label}
            />
          </Box>
        )}
        <DownloadButton
          onClick={run}
          disabled={busy || notOurs || (!encrypting && ours === null)}
          label={busy ? (encrypting ? 'Encrypting…' : 'Decrypting…') : encrypting ? 'Encrypt and download' : 'Decrypt and download'}
        />
        <Button size="small" color="inherit" disabled={busy} onClick={reset} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          Choose another file
        </Button>
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}

      {done && (
        <Alert
          severity="success"
          variant="outlined"
          action={<Button color="inherit" size="small" onClick={() => downloadData(done.data, done.name, done.type)} sx={{ textTransform: 'none' }}>Download again</Button>}
        >
          {encrypting
            ? `Saved ${done.name} (${formatBytes(done.size)}). Keep the password safe: without it the file cannot be opened. Share the password another way than the file.`
            : `Saved ${done.name} (${formatBytes(done.size)}). The password is right and the file has not been changed since it was encrypted.`}
        </Alert>
      )}

      <Typography variant="caption" color="text.secondary">
        Encrypted in your browser with AES-256-GCM, using a key made from your password with PBKDF2-SHA-256 (600,000 rounds) and a random salt.
        Every part of the file is checked when it is decrypted, so a changed or cut-off file is refused. The result is built in your browser’s memory
        before it is saved, so files of several gigabytes may not work on devices with little memory.
      </Typography>
    </Box>
  )
}
