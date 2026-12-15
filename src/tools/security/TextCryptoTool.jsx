// Encrypt Text and Decrypt Text pages.
//   props.mode  'encrypt' | 'decrypt'
// Both use the one format in src/specs/security/encryption.js (AES-256-GCM,
// PBKDF2-SHA-256 with 600,000 rounds, random salt and IV). A password field
// is used instead of the text shell because the option schema has no masked input.
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, TextField, Typography, Switch, FormControlLabel, LinearProgress, Link } from '@mui/material'
import { CopyButton, DownloadTextButton, panelSx } from '../shells/common'
import PasswordInputs from './PasswordInputs'
import { encryptText, decryptText, passwordProblem, CryptoError } from '../../specs/security/encryption.js'

const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.8rem' }

export default function TextCryptoTool({ mode = 'encrypt' }) {
  const encrypting = mode !== 'decrypt'
  const [text, setText] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [armor, setArmor] = useState(true)
  const [output, setOutput] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const runId = useRef(0)

  // Any change makes an earlier result out of date.
  useEffect(() => {
    runId.current++
    setOutput(null)
    setError('')
    setBusy(false)
  }, [text, password, confirm, armor])

  const run = async () => {
    if (!text.trim()) { setError(encrypting ? 'Type or paste the text to encrypt.' : 'Paste the encrypted text to decrypt.'); return }
    const problem = encrypting ? passwordProblem(password, confirm) : (password ? '' : 'Enter the password.')
    if (problem) { setError(problem); return }
    const id = ++runId.current
    setBusy(true)
    setError('')
    try {
      const result = encrypting ? await encryptText(text, password, { armor }) : await decryptText(text, password)
      if (id === runId.current) setOutput(result)
    } catch (e) {
      if (id === runId.current) setError(e instanceof CryptoError ? e.message : 'Something went wrong. Please try again.')
    } finally {
      if (id === runId.current) setBusy(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label={encrypting ? 'Text to encrypt' : 'Encrypted text'}
          placeholder={encrypting ? 'Type or paste the message…' : 'Paste everything from -----BEGIN to END-----…'}
          value={text}
          onChange={e => setText(e.target.value)}
          multiline
          minRows={encrypting ? 6 : 5}
          maxRows={20}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off', style: encrypting ? undefined : mono } }}
        />
        <PasswordInputs encrypting={encrypting} password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} onEnter={run} />
        {encrypting && (
          <FormControlLabel
            control={<Switch checked={armor} onChange={e => setArmor(e.target.checked)} />}
            label={<Typography variant="body2">Add BEGIN and END lines (easier to copy from emails and chats)</Typography>}
          />
        )}
        <Button
          variant="contained"
          onClick={run}
          disabled={busy}
          sx={{ alignSelf: 'flex-start', textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}
        >
          {busy ? (encrypting ? 'Encrypting…' : 'Decrypting…') : encrypting ? 'Encrypt' : 'Decrypt'}
        </Button>
        {busy && <LinearProgress sx={{ height: 6, borderRadius: 3 }} aria-label="Working" />}
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}

      {output !== null && (
        <Paper variant="outlined" sx={panelSx}>
          {!encrypting && (
            <Alert severity="success" variant="outlined">The password is right and the text has not been changed since it was encrypted.</Alert>
          )}
          <TextField
            label={encrypting ? 'Encrypted text' : 'Decrypted text'}
            value={output}
            multiline
            minRows={encrypting ? 4 : 6}
            maxRows={20}
            fullWidth
            slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: encrypting ? mono : undefined } }}
          />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <CopyButton text={output} />
            <DownloadTextButton text={output} filename={encrypting ? 'encrypted.txt' : 'decrypted.txt'} />
          </Box>
          {encrypting && (
            <Typography variant="caption" color="text.secondary">
              Send this text any way you like. The recipient opens it with <Link href="#/tool/decrypt-text">Decrypt Text</Link> and the same password, which you should share another way.
            </Typography>
          )}
        </Paper>
      )}

      <Typography variant="caption" color="text.secondary">
        Encrypted in your browser with AES-256-GCM. The key is made from your password with PBKDF2-SHA-256 (600,000 rounds) and a random salt,
        so the same text encrypts differently each time. Nothing is sent or stored, and without the password the text cannot be recovered.
        {!encrypting && <> Text encrypted elsewhere (for example with GPG) cannot be opened here: only <Link href="#/tool/encrypt-text">Encrypt Text</Link> output.</>}
      </Typography>
    </Box>
  )
}
