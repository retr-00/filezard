// Extract ZIP and ZIP File Viewer: one component, two emphases.
//   props.mode  'extract' (default): extracting everything is the main action
//               'view': browsing and previewing come first
// Reading, path safety and ZIP bomb guards: src/specs/files/zip-read.js.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Typography, Button, Alert, LinearProgress, TextField, IconButton, Tooltip } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import VisibilityIcon from '@mui/icons-material/Visibility'
import CloseIcon from '@mui/icons-material/Close'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined'
import UploadZone from '../../components/UploadZone'
import { StatGrid, downloadData, panelSx } from '../shells/common'
import {
  openZip, readEntry, extractable, extractEntriesTo, imagePreview, formatZipDate, savedPercent, extractFolderName, MAX_ARCHIVE_BYTES, MAX_MEMORY_ENTRY_BYTES,
} from '../../specs/files/zip-read.js'
import { detectType, sniffText } from '../../specs/files/file-type.js'
import { formatBytes, formatCount, hexDump, basename, dirname, naturalCompare } from '../../specs/files/files-util.js'
import { supportsFolderPicker, pickFolder, freeName, folderErrorMessage } from './folderAccess.js'

const ACCEPT = '.zip,.jar,.apk,.epub,.docx,.xlsx,.pptx,.odt,.ods,.odp,.cbz,.xpi,.whl,.nupkg,.vsix,.kmz,.3mf,application/zip,application/x-zip-compressed'
const MAX_ROWS = 300
const MAX_LISTED = 20
const PREVIEW_LIMIT = 20 * 1024 * 1024
const TEXT_PREVIEW = 256 * 1024
const MAX_ONE_BY_ONE = 100
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const primarySx = { bgcolor: '#e5322d', textTransform: 'none', fontWeight: 600, '&:hover': { bgcolor: '#c0281f' } }

function writeErrorMessage(error, path) {
  // readEntry's own messages (damaged file, ZIP bomb) are plain already; a failed write keeps the browser's error as `cause`.
  if (!error?.cause && String(error?.message || '').startsWith('“')) return error.message
  const name = (error?.cause || error)?.name
  if (name === 'QuotaExceededError') return `“${path}” could not be saved: the disk is full.`
  if (name === 'TypeMismatchError') return `“${path}” could not be saved: a folder has the same name.`
  if (name === 'NotAllowedError' || name === 'SecurityError') return `“${path}” could not be saved: the browser did not allow it (some names, like shortcuts, are blocked).`
  return `“${path}” could not be saved.`
}

function Preview({ preview, onClose }) {
  const name = basename(preview.entry.path)
  return (
    <Box sx={{ border: '1px solid #e6e8eb', borderRadius: 2, p: 1.5, my: 1, bgcolor: '#fafbfc' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <Typography variant="body2" fontWeight={700} sx={{ flex: 1, overflowWrap: 'anywhere' }}>
          {name}{preview.typeName ? ` · ${preview.typeName}` : ''}
        </Typography>
        <IconButton size="small" aria-label="Close the preview" onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
      </Box>
      {preview.loading && <LinearProgress />}
      {preview.message && <Alert severity="info" variant="outlined">{preview.message}</Alert>}
      {preview.kind === 'image' && (
        <Box component="img" src={preview.url} alt={`Preview of ${name}`} sx={{ display: 'block', maxWidth: '100%', maxHeight: 480, mx: 'auto', objectFit: 'contain', bgcolor: '#fff' }} />
      )}
      {(preview.kind === 'text' || preview.kind === 'hex') && (
        <Box component="pre" sx={{ m: 0, maxHeight: 420, overflow: 'auto', fontFamily: MONO, fontSize: '0.78rem', whiteSpace: preview.kind === 'text' ? 'pre-wrap' : 'pre', wordBreak: 'break-word', bgcolor: '#fff', p: 1, borderRadius: 1 }}>
          {preview.kind === 'text' ? preview.text : preview.hex}
        </Box>
      )}
      {preview.truncated && <Typography variant="caption" color="text.secondary">Showing the first {formatBytes(TEXT_PREVIEW)}.</Typography>}
      {preview.kind === 'hex' && <Typography variant="caption" color="text.secondary">This file is not text or an image, so its first bytes are shown.</Typography>}
    </Box>
  )
}

export default function ZipTool({ mode = 'extract' }) {
  const [file, setFile] = useState(null)
  const [opened, setOpened] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!file) return undefined
    let live = true
    setLoading(true)
    setError('')
    ;(async () => {
      try {
        if (file.size > MAX_ARCHIVE_BYTES) throw new Error(`This file is ${formatBytes(file.size)}; ZIP files up to ${formatBytes(MAX_ARCHIVE_BYTES)} can be opened in the browser.`)
        const data = await file.arrayBuffer().catch(() => { throw new Error('The file could not be read. It may have been moved, or be too large for this device.') })
        const result = await openZip(data)
        if (live) setOpened(result)
      } catch (e) {
        if (live) setError(e?.message || 'This ZIP could not be read.')
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => { live = false }
  }, [file])

  const choose = next => { setOpened(null); setError(''); setFile(next) }

  if (!file) {
    return <UploadZone accept={ACCEPT} onFiles={files => files[0] && choose(files[0])} label={mode === 'view' ? 'Drop a ZIP file to look inside' : 'Drop a ZIP file to extract'} />
  }
  if (opened) return <ZipContents file={file} opened={opened} mode={mode} onReset={() => choose(null)} />
  return (
    <Paper variant="outlined" sx={{ ...panelSx, gap: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="subtitle1" fontWeight={700} sx={{ flex: 1, overflowWrap: 'anywhere' }}>{file.name}</Typography>
        <Button size="small" color="inherit" onClick={() => choose(null)} sx={{ textTransform: 'none' }}>Open another ZIP</Button>
      </Box>
      {loading && <LinearProgress aria-label="Reading the ZIP" />}
      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
    </Paper>
  )
}

/** An opened archive (see openZip in zip-read.js): stats, warnings, the file list, previews and extraction. */
export function ZipContents({ file, opened, mode = 'extract', onReset }) {
  const [actionError, setActionError] = useState('')
  const [filter, setFilter] = useState('')
  const [preview, setPreview] = useState(null)
  const [job, setJob] = useState(null)
  const [report, setReport] = useState(null)
  const cancel = useRef(false)
  const previewId = useRef(0)

  // Free the image behind a preview when it changes or the page closes.
  useEffect(() => () => { if (preview?.url?.startsWith('blob:')) URL.revokeObjectURL(preview.url) }, [preview])

  const entries = useMemo(() => (opened ? [...opened.entries].sort((a, b) => naturalCompare(a.path, b.path)) : []), [opened])
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return q ? entries.filter(e => e.path.toLowerCase().includes(q)) : entries
  }, [entries, filter])

  const showPreview = async entry => {
    const id = ++previewId.current
    if (entry.problem) { setPreview({ entry, message: entry.problem }); return }
    if (entry.size > PREVIEW_LIMIT) { setPreview({ entry, message: `This file is ${formatBytes(entry.size)}, too large to preview here. Save it to open it.` }); return }
    setPreview({ entry, loading: true })
    try {
      const bytes = await readEntry(opened.zip, entry)
      if (id !== previewId.current) return
      const head = bytes.subarray(0, 65536)
      const type = bytes.length ? detectType(head, { size: bytes.length, tail: bytes.length > 65536 ? bytes.subarray(bytes.length - 65536) : null }) : null
      // Raster images get a blob: URL; SVG (which can hold scripts) only a data: URL,
      // so opening the preview in a new tab never runs it as this site.
      const image = bytes.length ? imagePreview(type, bytes) : null
      if (!bytes.length) setPreview({ entry, message: 'This file is empty.' })
      else if (image?.via === 'blob') setPreview({ entry, kind: 'image', url: URL.createObjectURL(new Blob([bytes], { type: image.mime })), typeName: type.name })
      else if (image?.via === 'data') setPreview({ entry, kind: 'image', url: image.url, typeName: type.name })
      else if (image?.via === 'none') setPreview({ entry, message: `This SVG is ${formatBytes(bytes.length)}, too large to preview here. Save it to open it.`, typeName: type.name })
      else if (type?.text) {
        const sniff = sniffText(bytes.subarray(0, TEXT_PREVIEW), { complete: bytes.length <= TEXT_PREVIEW })
        setPreview({ entry, kind: 'text', text: sniff?.text ?? '', truncated: bytes.length > TEXT_PREVIEW, typeName: type.name })
      } else setPreview({ entry, kind: 'hex', hex: hexDump(bytes.subarray(0, 512)), typeName: type?.name || 'Format not recognised' })
    } catch (e) {
      if (id === previewId.current) setPreview({ entry, message: e?.message || 'This file could not be unpacked.' })
    }
  }

  const saveEntry = async entry => {
    setActionError('')
    try {
      const bytes = await readEntry(opened.zip, entry, { limit: MAX_MEMORY_ENTRY_BYTES })
      downloadData(bytes, basename(entry.outPath))
    } catch (e) {
      setActionError(e?.message || 'This file could not be unpacked.')
    }
  }

  const extractToFolder = async () => {
    setActionError('')
    setReport(null)
    let root
    try {
      root = await pickFolder({ mode: 'readwrite', id: 'filezard-unzip' })
    } catch (e) {
      setActionError(e.message)
      return
    }
    if (!root) return
    const list = extractable(opened.entries)
    let target
    let folderName
    try {
      folderName = await freeName(root, extractFolderName(file.name))
      target = await root.getDirectoryHandle(folderName, { create: true })
    } catch (e) {
      setActionError(folderErrorMessage(e))
      return
    }
    cancel.current = false
    setJob({ done: 0, total: list.length, label: '' })
    // Names the disk treats as the same (letter case, Unicode forms, short names) get a
    // number instead of replacing an earlier file; extractEntriesTo lists them.
    const result = await extractEntriesTo(opened.zip, opened.entries, target, {
      progress: (done, total, label) => setJob({ done, total, label }),
      stopped: () => cancel.current,
    })
    setJob(null)
    setReport({
      kind: 'folder', folderName, saved: result.saved, renamed: result.renamed, cancelled: result.stopped,
      failed: result.failed.map(f => writeErrorMessage(f.error, f.path)), skipped: opened.entries.length - list.length,
    })
  }

  const downloadEach = async () => {
    setActionError('')
    setReport(null)
    const list = extractable(opened.entries)
    cancel.current = false
    const failed = []
    let saved = 0
    for (let i = 0; i < list.length && !cancel.current; i++) {
      setJob({ done: i, total: list.length, label: list[i].outPath })
      try {
        const bytes = await readEntry(opened.zip, list[i], { limit: MAX_MEMORY_ENTRY_BYTES })
        downloadData(bytes, basename(list[i].outPath))
        saved++
        await new Promise(resolve => setTimeout(resolve, 400))
      } catch (e) {
        failed.push(e?.message || `“${list[i].outPath}” could not be unpacked.`)
      }
    }
    setJob(null)
    setReport({ kind: 'downloads', saved, failed, cancelled: cancel.current, skipped: opened.entries.length - list.length })
  }

  const canFolder = supportsFolderPicker()
  const count = extractable(opened.entries).length
  // No files at all (perhaps empty folders): the list says so, and there is nothing to extract.
  const empty = !opened.entries.length
  const busy = !!job

  const actions = (
    <Paper variant="outlined" sx={panelSx}>
      <Typography variant="subtitle2" fontWeight={700}>{mode === 'view' ? 'Extract everything' : 'Extract the files'}</Typography>
      {opened.blocked ? (
        <Alert severity="error" variant="outlined">{opened.blocked}</Alert>
      ) : !count ? (
        // Every file looks damaged or unsafe (the warning above says so).
        <Typography variant="body2" color="text.secondary">There is nothing to extract.</Typography>
      ) : canFolder ? (
        <>
          <Typography variant="body2" color="text.secondary">
            Pick a place on your device: the {formatCount(count)} file{count === 1 ? ' goes' : 's go'} into a new folder named after the ZIP, keeping its folders. Nothing that is already there is overwritten.
          </Typography>
          <Button variant={mode === 'view' ? 'outlined' : 'contained'} disableElevation startIcon={<FolderOpenIcon />} disabled={busy || !count} onClick={extractToFolder} sx={mode === 'view' ? { alignSelf: 'flex-start', textTransform: 'none' } : { ...primarySx, alignSelf: 'flex-start' }}>
            Extract all to a folder
          </Button>
        </>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary">
            This browser cannot write a whole folder at once (Chrome and Edge on a computer can). Save files one at a time with the buttons in the list{count <= MAX_ONE_BY_ONE ? ', or download them all one after another (they arrive in your downloads without their folders)' : ''}.
          </Typography>
          {count <= MAX_ONE_BY_ONE && (
            <Button variant="outlined" startIcon={<DownloadIcon />} disabled={busy || !count} onClick={downloadEach} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
              Download all {formatCount(count)} file{count === 1 ? '' : 's'}
            </Button>
          )}
        </>
      )}
      {job && (
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }} aria-live="polite">{formatCount(job.done)} of {formatCount(job.total)}: {job.label}</Typography>
          <LinearProgress variant="determinate" value={Math.round((job.done / Math.max(1, job.total)) * 100)} sx={{ height: 6, borderRadius: 3 }} />
          <Button size="small" color="inherit" onClick={() => { cancel.current = true }} sx={{ mt: 1, textTransform: 'none' }}>Stop</Button>
        </Box>
      )}
      {report && (
        <Alert severity={report.failed.length || report.cancelled ? 'warning' : 'success'} variant="outlined">
          {report.kind === 'folder'
            ? `Saved ${formatCount(report.saved)} file${report.saved === 1 ? '' : 's'} in the new folder “${report.folderName}”.`
            : `Downloaded ${formatCount(report.saved)} file${report.saved === 1 ? '' : 's'}.`}
          {report.cancelled && ' Stopped before the end.'}
          {report.skipped > 0 && ` ${formatCount(report.skipped)} unsafe or damaged file${report.skipped === 1 ? ' was' : 's were'} left out.`}
          {report.renamed?.length > 0 && (
            <>
              {` ${formatCount(report.renamed.length)} file${report.renamed.length === 1 ? ' was' : 's were'} saved under another name, because another file in the ZIP has a name your disk treats as the same (for example, differing only in upper and lower case):`}
              <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5, overflowWrap: 'anywhere' }}>
                {report.renamed.slice(0, MAX_LISTED).map((r, i) => <li key={i}>{r.path} → {r.savedAs}</li>)}
                {report.renamed.length > MAX_LISTED && <li>… and {formatCount(report.renamed.length - MAX_LISTED)} more</li>}
              </Box>
            </>
          )}
          {report.failed.length > 0 && (
            <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
              {report.failed.slice(0, MAX_LISTED).map((message, i) => <li key={i}>{message}</li>)}
              {report.failed.length > MAX_LISTED && <li>… and {formatCount(report.failed.length - MAX_LISTED)} more</li>}
            </Box>
          )}
        </Alert>
      )}
    </Paper>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ ...panelSx, gap: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="subtitle1" fontWeight={700} sx={{ flex: 1, overflowWrap: 'anywhere' }}>{file.name}</Typography>
          <Button size="small" color="inherit" disabled={busy} onClick={onReset} sx={{ textTransform: 'none' }}>Open another ZIP</Button>
        </Box>
      </Paper>

      <StatGrid
        color="#2c3e50"
        stats={[
          { label: 'Files', value: formatCount(opened.entries.length) },
          { label: 'Folders', value: formatCount(opened.folders) },
          { label: 'Unpacked size', value: formatBytes(opened.totalSize) },
          { label: 'ZIP size', value: formatBytes(opened.size) },
          { label: 'Space saved', value: savedPercent(opened.totalSize, opened.totalCompressed) },
        ]}
      />
      {opened.warnings.map(w => <Alert key={w} severity="warning" variant="outlined">{w}</Alert>)}
      {opened.comment && <Alert severity="info" variant="outlined" sx={{ overflowWrap: 'anywhere' }}>Note stored in the ZIP: {opened.comment}</Alert>}
      {actionError && <Alert severity="error" variant="outlined">{actionError}</Alert>}
      {mode !== 'view' && !empty && actions}

      <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
        <Typography variant="subtitle2" fontWeight={700}>Files in the ZIP</Typography>
        {entries.length > 8 && <TextField size="small" label="Filter by name or folder" value={filter} onChange={e => setFilter(e.target.value)} fullWidth />}
        {empty && <Typography variant="body2" color="text.secondary">{opened.folders ? 'This ZIP file holds only empty folders.' : 'This ZIP file is empty.'}</Typography>}
        <Box>
          {shown.slice(0, MAX_ROWS).map(entry => (
            <React.Fragment key={entry.key}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.75, borderBottom: '1px solid #f0f0f0' }}>
                <InsertDriveFileOutlinedIcon fontSize="small" sx={{ color: 'text.secondary', flexShrink: 0 }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>{basename(entry.path) || entry.name}</Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                    {dirname(entry.path) ? `${dirname(entry.path)}/ · ` : ''}{formatBytes(entry.size)} · {formatZipDate(entry.date)}
                    {entry.method === 'Deflate' && entry.size > 0 ? ` · ${savedPercent(entry.size, entry.compressedSize)} smaller` : ''}
                  </Typography>
                  {entry.problem && <Typography variant="caption" color="error" sx={{ display: 'block' }}>{entry.problem}</Typography>}
                </Box>
                <Tooltip title="Preview">
                  <span><IconButton size="small" aria-label={`Preview ${entry.path}`} disabled={!!entry.problem} onClick={() => showPreview(entry)}><VisibilityIcon fontSize="small" /></IconButton></span>
                </Tooltip>
                <Tooltip title="Save this file">
                  <span><IconButton size="small" aria-label={`Save ${entry.path}`} disabled={!!entry.problem || entry.size > MAX_MEMORY_ENTRY_BYTES} onClick={() => saveEntry(entry)}><DownloadIcon fontSize="small" /></IconButton></span>
                </Tooltip>
              </Box>
              {preview?.entry === entry && <Preview preview={preview} onClose={() => setPreview(null)} />}
            </React.Fragment>
          ))}
        </Box>
        {shown.length > MAX_ROWS && <Typography variant="caption" color="text.secondary">Showing {formatCount(MAX_ROWS)} of {formatCount(shown.length)} files. Use the filter to find others.</Typography>}
        {filter && !shown.length && <Typography variant="body2" color="text.secondary">No file name contains “{filter}”.</Typography>}
      </Paper>

      {mode === 'view' && !empty && actions}
    </Box>
  )
}
