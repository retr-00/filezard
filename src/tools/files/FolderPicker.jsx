// Shared "choose a folder" panel for the folder tools: a drop zone, a folder button
// (File System Access API where available, a folder input elsewhere) and an
// optional "choose files" button. Scans with src/specs/files/folder.js and hands
// the result to onScanned({ rootName, items, folders, truncated, skipped, source, handle }).
import React, { useRef, useState } from 'react'
import { Paper, Box, Typography, Button, Alert, LinearProgress, Avatar } from '@mui/material'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import { scanDirectoryHandle, scanEntries, fromFileList, MAX_SCAN_FILES } from '../../specs/files/folder.js'
import { formatCount } from '../../specs/files/files-util.js'
import { supportsFolderPicker, pickFolder, droppedEntries, folderErrorMessage } from './folderAccess.js'

const ACCENT = '#2c3e50'

export default function FolderPicker({ onScanned, writable = false, title = 'Drop a folder here', hint, allowFiles = true, pickerId = 'filezard-folder' }) {
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const folderInput = useRef(null)
  const filesInput = useRef(null)
  const controller = useRef(null)
  const canPick = supportsFolderPicker()

  const run = async (scanner, source, handle = null) => {
    const abort = new AbortController()
    controller.current = abort
    setError('')
    setBusy({ files: 0 })
    try {
      const scan = await scanner({ signal: abort.signal, onProgress: p => setBusy({ files: p.files }) })
      if (!scan.items.length && scan.skipped) setError('Nothing in that folder could be read: the browser was not allowed to open it, or its files are in use. Web pages cannot open system folders; try a folder of your own.')
      else if (!scan.items.length) setError(scan.folders.length ? 'There are no files in that folder, only empty folders.' : 'That folder is empty.')
      else onScanned({ ...scan, source, handle })
    } catch (e) {
      setError(e?.name === 'AbortError' ? 'Stopped. Choose the folder again to start over.' : folderErrorMessage(e))
    } finally {
      controller.current = null
      setBusy(null)
    }
  }

  const chooseFolder = async () => {
    if (!canPick) {
      folderInput.current?.click()
      return
    }
    try {
      const handle = await pickFolder({ mode: writable ? 'readwrite' : 'read', id: pickerId })
      if (handle) await run(options => scanDirectoryHandle(handle, options), 'handle', handle)
    } catch (e) {
      setError(e.message)
    }
  }

  const fromInput = e => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length) run(async () => fromFileList(files), 'input')
  }

  const onDrop = e => {
    e.preventDefault()
    setDragOver(false)
    if (busy) return
    // Read the drop data now: the browser clears it when the event ends.
    const entries = droppedEntries(e.dataTransfer)
    const files = Array.from(e.dataTransfer?.files || [])
    if (entries.length) run(options => scanEntries(entries, options), 'drop')
    else if (files.length) run(async () => fromFileList(files), 'input')
  }

  return (
    <Paper
      elevation={0}
      onDragOver={e => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      sx={{
        border: '2px dashed', borderColor: dragOver ? ACCENT : '#d0d5dd', bgcolor: dragOver ? '#f1f4f7' : '#fafbfc',
        borderRadius: 4, p: { xs: 3, md: 6 }, textAlign: 'center', transition: 'all 0.2s ease',
      }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        <Avatar sx={{ width: 64, height: 64, bgcolor: '#e8ecf0' }}>
          <FolderOpenIcon sx={{ fontSize: 30, color: ACCENT }} />
        </Avatar>
        <Box>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>{title}</Typography>
          {hint && <Typography variant="body2" color="text.secondary">{hint}</Typography>}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button
            variant="contained" disableElevation startIcon={<FolderOpenIcon />} onClick={chooseFolder} disabled={!!busy}
            sx={{ bgcolor: '#e5322d', textTransform: 'none', fontWeight: 600, '&:hover': { bgcolor: '#c0281f' } }}
          >
            Choose a folder
          </Button>
          {allowFiles && (
            <Button variant="outlined" startIcon={<UploadFileIcon />} onClick={() => filesInput.current?.click()} disabled={!!busy} sx={{ textTransform: 'none' }}>
              Choose files
            </Button>
          )}
        </Box>
        <input ref={folderInput} type="file" hidden multiple webkitdirectory="" directory="" onChange={fromInput} aria-label="Choose a folder" />
        <input ref={filesInput} type="file" hidden multiple onChange={fromInput} aria-label="Choose files" />
        <Typography variant="caption" color="text.secondary">
          Files are read on your device and never uploaded. Up to {formatCount(MAX_SCAN_FILES)} files are read.
        </Typography>
        {busy && (
          <Box sx={{ width: '100%', maxWidth: 420 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }} aria-live="polite">
              Reading the folder… {formatCount(busy.files)} file{busy.files === 1 ? '' : 's'} so far
            </Typography>
            <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
            <Button size="small" color="inherit" onClick={() => controller.current?.abort()} sx={{ mt: 1, textTransform: 'none' }}>Stop</Button>
          </Box>
        )}
        {error && <Alert severity="warning" variant="outlined" sx={{ textAlign: 'left' }}>{error}</Alert>}
      </Box>
    </Paper>
  )
}
