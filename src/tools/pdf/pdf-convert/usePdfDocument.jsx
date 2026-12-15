// Opening a PDF with pdf.js in the pdf-convert tools, including PDFs that need a password
// (the password only unlocks the file in this page; nothing is saved or sent).
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Box, Button, Typography, Alert } from '@mui/material'
import PasswordField from '../../../components/PasswordField'
import { openWithPdfjs, plainMessage } from '../../../specs/pdf/pdf-convert-engines.js'

/**
 * { file, doc, bytes, password, error, needsPassword, loading, open(file), unlock(password), close() }
 * `password` is the one that opened the file (kept in memory only, for tools that must decrypt it).
 * The pdf.js document is destroyed when another file is opened or the component goes away.
 */
export function usePdfDocument() {
  const [state, setState] = useState({ file: null, doc: null, bytes: null, password: undefined, error: '', needsPassword: false, loading: false })
  const current = useRef(null)
  const loadId = useRef(0)

  const release = () => {
    const doc = current.current
    current.current = null
    if (doc) doc.destroy().catch(() => {})
  }

  useEffect(() => () => { loadId.current++; release() }, [])

  const load = useCallback(async (file, bytes, password) => {
    const id = ++loadId.current
    release()
    setState({ file, doc: null, bytes, password: undefined, error: '', needsPassword: false, loading: true })
    try {
      const doc = await openWithPdfjs(bytes, { password })
      if (id !== loadId.current) { doc.destroy().catch(() => {}); return }
      current.current = doc
      setState({ file, doc, bytes, password, error: '', needsPassword: false, loading: false })
    } catch (error) {
      if (id !== loadId.current) return
      const needsPassword = error?.reason === 'password' || error?.reason === 'wrong-password'
      setState({ file, doc: null, bytes, password: undefined, error: error?.reason === 'password' ? '' : plainMessage(error, 'This PDF could not be opened.'), needsPassword, loading: false })
    }
  }, [])

  const open = useCallback(async (file) => {
    if (!file) return
    const bytes = new Uint8Array(await file.arrayBuffer())
    await load(file, bytes)
  }, [load])

  const unlock = useCallback(password => {
    if (state.file && state.bytes) load(state.file, state.bytes, password)
  }, [load, state.file, state.bytes])

  const close = useCallback(() => {
    loadId.current++
    release()
    setState({ file: null, doc: null, bytes: null, password: undefined, error: '', needsPassword: false, loading: false })
  }, [])

  return { ...state, open, unlock, close }
}

/** Asks for the password of a protected PDF. */
export function PasswordPrompt({ fileName, error, onUnlock, onCancel, busy }) {
  const [password, setPassword] = useState('')
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 440 }}>
      <Typography variant="body2">
        <strong>{fileName}</strong> is protected. Enter its password to open it here. The password is not saved or sent anywhere.
      </Typography>
      <PasswordField label="PDF password" value={password} onChange={setPassword} onEnter={() => password && onUnlock(password)} autoFocus autoComplete="current-password" />
      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button variant="contained" disableElevation disabled={!password || busy} onClick={() => onUnlock(password)} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c0281f' } }}>
          {busy ? 'Opening…' : 'Open'}
        </Button>
        <Button color="inherit" onClick={onCancel} sx={{ textTransform: 'none' }}>Choose another file</Button>
      </Box>
    </Box>
  )
}
