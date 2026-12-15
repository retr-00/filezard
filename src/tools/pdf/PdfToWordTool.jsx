import React, { useState, useCallback } from 'react'
import { Paper, Box, Typography, Button, Alert } from '@mui/material'
import UploadZone, { DownloadButton, ProgressBar, TabGroup } from '../../components/UploadZone'
import { pdfToDocx } from '../../utils/docConvert'
import { convertServer, serverName } from '../../specs/pdf/pdf-pages-convert-server.js'

// Optional conversion server (see /server), set at build time. When unset (the default), only the
// private in-browser mode is offered and nothing is ever uploaded.
const SERVER = convertServer(import.meta.env?.VITE_CONVERT_API_URL)
const API_URL = SERVER?.url || ''

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

async function convertOnServer(file, onProgress) {
  onProgress(15)
  const form = new FormData()
  form.append('file', file)
  let res
  try {
    res = await fetch(`${API_URL}/convert/pdf-to-docx`, { method: 'POST', body: form })
  } catch {
    throw new Error(`Could not reach the conversion server at ${SERVER.host}. Try the Private mode instead.`)
  }
  onProgress(85)
  if (!res.ok) {
    let msg = `Conversion failed (${res.status}).`
    try { msg = (await res.json()).detail || msg } catch { /* not JSON */ }
    throw new Error(msg)
  }
  const blob = await res.blob()
  onProgress(100)
  return blob
}

export default function PdfToWordTool() {
  const [file, setFile] = useState(null)
  const [mode, setMode] = useState('private')
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')

  const handleFile = useCallback((files) => {
    const f = files[0]
    if (!f) return
    setError('')
    setFile(f)
  }, [])

  const convert = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    setError('')
    setProgress(0)
    try {
      const blob = mode === 'server' && API_URL ? await convertOnServer(file, setProgress) : await pdfToDocx(file, setProgress)
      downloadBlob(blob, file.name.replace(/\.pdf$/i, '') + '.docx')
    } catch (e) {
      console.error(e)
      setError(
        e.name === 'PasswordException'
          ? 'This PDF is password-protected. Unlock it first with the Unlock PDF tool.'
          : e.message || 'Conversion failed. The file may be damaged.'
      )
    } finally {
      setProcessing(false)
    }
  }, [file, mode])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to convert to Word" />
  }

  return (
    <Box className="max-w-2xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(file.size / 1024).toFixed(1)} KB</Typography>
          </Box>
          <Button variant="text" color="inherit" size="small" onClick={() => setFile(null)} disabled={processing}>
            Change
          </Button>
        </Box>

        {API_URL && (
          <Box>
            <TabGroup
              tabs={[
                { value: 'private', label: 'Private (in your browser)' },
                { value: 'server', label: `Server (uploads to ${SERVER.host})` },
              ]}
              activeTab={mode}
              onTabChange={setMode}
            />
          </Box>
        )}

        {mode === 'server' && API_URL ? (
          <Alert severity="warning" variant="outlined">
            Server mode uploads your PDF to {serverName(SERVER)} and converts it there, so the file leaves this browser.
            That server was chosen by whoever built this copy of Filezard, and it decides what happens to your file.
            Use Private mode if the file must not leave your device.
          </Alert>
        ) : (
          <Typography variant="caption" color="text.secondary">
            Keeps fonts, sizes, bold/italic, colours, alignment, indents, spacing, images and simple tables, and uses the
            same page size and margins so lines wrap like the original. Your file never leaves your device. Scanned PDFs
            (no selectable text) can't be converted.
          </Typography>
        )}

        {processing && <ProgressBar progress={progress} label={mode === 'server' ? 'Uploading & converting…' : 'Converting…'} />}
        {error && <Alert severity="error">{error}</Alert>}

        <DownloadButton
          onClick={convert}
          label={processing ? 'Converting…' : mode === 'server' && API_URL ? `Upload to ${SERVER.host} & convert` : 'Convert to Word'}
          disabled={processing}
        />
      </Paper>
    </Box>
  )
}
