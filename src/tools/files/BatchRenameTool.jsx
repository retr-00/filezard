// Batch Rename Files. In Chrome, Edge and Opera on a computer the files in a chosen
// folder are renamed where they are (File System Access API, with undo). Everywhere
// else, and for files that were dropped or picked one by one, the result is a ZIP of
// renamed copies and the originals are left alone.
// Rules, conflict handling and the two-phase renamer: src/specs/files/rename.js.
import React, { useEffect, useMemo, useState } from 'react'
import {
  Paper, Box, Typography, Button, Alert, LinearProgress, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions,
} from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import FolderIcon from '@mui/icons-material/Folder'
import UndoIcon from '@mui/icons-material/Undo'
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline'
import FolderPicker from './FolderPicker.jsx'
import { handleRenameAdapter, folderNotes, folderErrorMessage } from './folderAccess.js'
import { OptionsForm, defaultsFor, effectiveValues, ResultTable, downloadData, panelSx } from '../shells/common'
import { RENAME_OPTIONS, TEMP_PREFIX, planRenames, planCounts, executeRenames, undoRows, renamedCopiesZip } from '../../specs/files/rename.js'
import { scanDirectoryHandle, filterItems } from '../../specs/files/folder.js'
import { basename, dirname, extensionOf, formatCount } from '../../specs/files/files-util.js'

const MAX_ROWS = 300
const MAX_LISTED = 20
const STATUS = { same: 'No change', rename: 'Renamed', adjusted: 'Number added', error: 'Keeps its name' }

const inFolder = (row, name) => (row.dir ? `${row.dir}/${name}` : name)

/** One line per file that did not get its new name, for the list on the page and the download. */
function failureLine(f) {
  return `${f.message} ${f.restored ? 'It keeps its old name.' : `It is now called “${inFolder(f.row, f.temp)}”.`}`
}

/** A short list with "… and N more", plus a button that saves all of it as a text file. */
function ListWithDownload({ lines, filename }) {
  return (
    <>
      <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5, overflowWrap: 'anywhere' }}>
        {lines.slice(0, MAX_LISTED).map((line, i) => <li key={i}>{line}</li>)}
        {lines.length > MAX_LISTED && <li>… and {formatCount(lines.length - MAX_LISTED)} more</li>}
      </Box>
      {lines.length > MAX_LISTED && (
        <Button size="small" color="inherit" startIcon={<DownloadIcon />} onClick={() => downloadData(`${lines.join('\r\n')}\r\n`, filename, 'text/plain;charset=utf-8')} sx={{ mt: 1, textTransform: 'none' }}>
          Download the full list
        </Button>
      )}
    </>
  )
}

const filterOptions = hasSubfolders => [
  ...(hasSubfolders ? [{ key: 'subfolders', label: 'Include files in subfolders', type: 'toggle', default: false }] : []),
  { key: 'hidden', label: 'Include hidden and system files', type: 'toggle', default: false },
  { key: 'only', label: 'Only files with these extensions', type: 'text', default: '', placeholder: 'jpg, png', help: 'Leave empty to rename every file.' },
]

function extensionsFrom(text) {
  return new Set(String(text || '').split(/[\s,;]+/).map(e => e.replace(/^\*?\./, '').toLowerCase()).filter(Boolean))
}

export default function BatchRenameTool() {
  const [scan, setScan] = useState(null)
  if (!scan) {
    return (
      <FolderPicker
        writable
        pickerId="filezard-rename"
        title="Choose the folder with the files to rename"
        hint="In Chrome, Edge or Opera on a computer the files are renamed in place. Elsewhere, or with dropped files, you get renamed copies in a ZIP."
        onScanned={setScan}
      />
    )
  }
  return <RenameEditor scan={scan} setScan={setScan} />
}

/** Rules, preview and actions for a scanned folder or set of files. setScan(null) starts over. */
export function RenameEditor({ scan, setScan, initialRules }) {
  const [filters, setFilters] = useState(() => defaultsFor(filterOptions(true)))
  const [rules, setRules] = useState(() => ({ ...defaultsFor(RENAME_OPTIONS), ...initialRules }))
  const [busy, setBusy] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const [outcome, setOutcome] = useState(null)
  const [lastRenamed, setLastRenamed] = useState(null)
  const [message, setMessage] = useState('')

  const hasSubfolders = scan.items.some(item => item.path.includes('/'))
  const values = useMemo(() => effectiveValues(RENAME_OPTIONS, rules), [rules])

  const selected = useMemo(() => {
    const only = extensionsFrom(filters.only)
    return filterItems(scan.items, { includeHidden: filters.hidden })
      .filter(item => (filters.subfolders || !item.path.includes('/')) && (!only.size || only.has(extensionOf(item.name))))
  }, [scan, filters])

  // Names in each folder that must stay free: files left out of the rename, and subfolders.
  const occupied = useMemo(() => {
    const map = new Map()
    const add = (dir, name) => { if (!map.has(dir)) map.set(dir, []); map.get(dir).push(name) }
    const chosen = new Set(selected)
    for (const item of scan.items) if (!chosen.has(item)) add(dirname(item.path), item.name)
    for (const folder of scan.folders) add(dirname(folder), basename(folder))
    return map
  }, [scan, selected])

  const rows = useMemo(() => planRenames(selected, values, { occupied, rootName: scan.rootName || '' }), [selected, values, occupied, scan])
  const counts = planCounts(rows)
  const inPlace = scan.source === 'handle' && !!scan.handle
  const base = (scan.rootName || 'files').replace(/[\\/:*?"<>|]/g, '-')

  // Leaving the page while files have temporary names would leave them that way: ask first.
  const renaming = !!busy?.inPlace
  useEffect(() => {
    if (!renaming) return undefined
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [renaming])

  const rescan = async () => {
    try {
      const fresh = await scanDirectoryHandle(scan.handle)
      setScan({ ...fresh, source: 'handle', handle: scan.handle })
    } catch (e) {
      setMessage(folderErrorMessage(e))
    }
  }

  const run = async (plan, isUndo = false) => {
    setConfirm(false)
    setMessage('')
    setBusy({ fraction: 0, label: isUndo ? 'Putting the old names back' : 'Renaming', inPlace: true })
    try {
      const result = await executeRenames(plan, handleRenameAdapter, {
        progress: fraction => setBusy(b => ({ ...b, fraction })),
        // While files have temporary names, a note in the chosen folder lists every change.
        note: folderNotes(scan.handle),
      })
      setOutcome({ ...result, undo: isUndo })
      setLastRenamed(!isUndo && result.renamed.length ? result.renamed : null)
      await rescan()
    } catch {
      setMessage('The files could not be renamed. Choose the folder again and allow editing, or download renamed copies instead.')
    } finally {
      setBusy(null)
    }
  }

  const downloadZip = async () => {
    setMessage('')
    setBusy({ fraction: 0, label: 'Reading files' })
    try {
      const data = await renamedCopiesZip(rows, { progress: (fraction, label) => setBusy({ fraction, label }) })
      downloadData(data, `${base}-renamed.zip`, 'application/zip')
    } catch (e) {
      setMessage(e?.message?.startsWith('These files') ? e.message : 'The ZIP could not be made. Some files may no longer be readable.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <FolderIcon sx={{ color: '#f2b84b' }} />
          <Typography variant="subtitle1" fontWeight={700} sx={{ overflowWrap: 'anywhere', flex: 1 }}>{scan.rootName || 'Selected files'}</Typography>
          <Button size="small" color="inherit" disabled={!!busy} onClick={() => setScan(null)} sx={{ textTransform: 'none' }}>Choose other files</Button>
        </Box>
        <Typography variant="body2" color="text.secondary">
          {inPlace
            ? 'Files in this folder will be renamed where they are. You can undo it while this page stays open.'
            : 'Your original files stay as they are: you will get renamed copies in a ZIP.'}
        </Typography>
        {(scan.truncated || scan.skipped > 0) && (
          <Alert severity="warning" variant="outlined">
            {scan.truncated && `This folder holds more files than the tool reads at once, so only the first ${formatCount(scan.items.length)} are listed and renamed. `}
            {scan.skipped > 0 && `${formatCount(scan.skipped)} file${scan.skipped === 1 ? '' : 's'} could not be read and ${scan.skipped === 1 ? 'is' : 'are'} left out. `}
            {inPlace && 'The new names were planned without knowing those files, so before anything is renamed each new name is checked in the folder, and nothing is renamed if one is taken.'}
          </Alert>
        )}
        <OptionsForm options={filterOptions(hasSubfolders)} values={filters} onChange={setFilters} />
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Typography variant="subtitle2" fontWeight={700}>How to rename</Typography>
        <OptionsForm options={RENAME_OPTIONS} values={rules} onChange={setRules} />
        <Button size="small" color="inherit" onClick={() => setRules(defaultsFor(RENAME_OPTIONS))} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>Reset the rules</Button>
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Typography variant="subtitle2" fontWeight={700}>Preview</Typography>
        <Typography variant="body2" color="text.secondary" aria-live="polite">
          {!rows.length
            ? 'No files match the choices above.'
            : `${formatCount(counts.changing)} of ${formatCount(counts.total)} file${counts.total === 1 ? '' : 's'} will get a new name.${counts.adjusted ? ` ${formatCount(counts.adjusted)} got a number added so that no two files share a name.` : ''}${counts.errors ? ` ${formatCount(counts.errors)} keep their name because the new one would be empty.` : ''}`}
        </Typography>
        {rows.length > 0 && (
          <ResultTable
            maxHeight={520}
            table={{
              columns: ['Current name', 'New name', 'Result'],
              rows: rows.slice(0, MAX_ROWS).map(r => [r.dir ? `${r.dir}/${r.from}` : r.from, r.to, STATUS[r.status]]),
            }}
          />
        )}
        {rows.length > MAX_ROWS && <Typography variant="caption" color="text.secondary">Showing the first {formatCount(MAX_ROWS)} of {formatCount(rows.length)} files; all of them are renamed.</Typography>}

        {busy && (
          <Box>
            <Typography variant="caption" color="text.secondary">{busy.label}…</Typography>
            <LinearProgress variant="determinate" value={Math.round(busy.fraction * 100)} sx={{ height: 6, borderRadius: 3 }} />
          </Box>
        )}

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {inPlace && (
            <Button
              variant="contained" disableElevation startIcon={<DriveFileRenameOutlineIcon />} disabled={!!busy || !counts.changing} onClick={() => setConfirm(true)}
              sx={{ bgcolor: '#e5322d', textTransform: 'none', fontWeight: 600, '&:hover': { bgcolor: '#c0281f' } }}
            >
              Rename {formatCount(counts.changing)} file{counts.changing === 1 ? '' : 's'}
            </Button>
          )}
          <Button
            variant={inPlace ? 'outlined' : 'contained'} disableElevation startIcon={<DownloadIcon />} disabled={!!busy || !rows.length} onClick={downloadZip}
            sx={inPlace ? { textTransform: 'none' } : { bgcolor: '#e5322d', textTransform: 'none', fontWeight: 600, '&:hover': { bgcolor: '#c0281f' } }}
          >
            Download renamed copies (ZIP)
          </Button>
        </Box>
      </Paper>

      {message && <Alert severity="error" variant="outlined">{message}</Alert>}

      {outcome && (outcome.error ? (
        <Alert severity="error" variant="outlined">
          {outcome.error} No file was renamed.
          {outcome.stale ? ' The folder has been read again: check the new names in the preview, then try again.' : ' You can download renamed copies as a ZIP instead.'}
          {outcome.leftovers?.length > 0 && (
            <>
              {` These files could not get their old name back, because it is taken or the folder refused: each still has a temporary name, which is “${TEMP_PREFIX}”, a code and a dash, then the old name.`}
              <ListWithDownload lines={outcome.leftovers} filename={`${base}-temporary-names.txt`} />
            </>
          )}
          {outcome.note && ` A note listing every file's old, temporary and new name is in the folder: “${outcome.note}”.`}
        </Alert>
      ) : (
        <Alert
          severity={outcome.failed.length ? 'warning' : 'success'}
          variant="outlined"
          action={lastRenamed && !busy ? <Button color="inherit" size="small" startIcon={<UndoIcon />} onClick={() => run(undoRows(lastRenamed), true)} sx={{ textTransform: 'none' }}>Undo</Button> : undefined}
        >
          {outcome.undo ? `Put back the old name of ${formatCount(outcome.renamed.length)} file${outcome.renamed.length === 1 ? '' : 's'}.` : `Renamed ${formatCount(outcome.renamed.length)} file${outcome.renamed.length === 1 ? '' : 's'}.`}
          {outcome.failed.length > 0 && <ListWithDownload lines={outcome.failed.map(failureLine)} filename={`${base}-not-renamed.txt`} />}
          {outcome.failed.some(f => !f.restored) && (
            <Typography variant="body2" sx={{ mt: 1 }}>
              A file with a temporary name was not given its old name back because another file has it now. Its temporary name is “{TEMP_PREFIX}”, a code and a dash, then its old name: rename it by hand when the old name is free.
              {outcome.note && ` A note listing every file's old, temporary and new name is in the folder: “${outcome.note}”; delete it when you are done.`}
            </Typography>
          )}
        </Alert>
      ))}

      <Dialog open={confirm} onClose={() => setConfirm(false)} aria-labelledby="rename-confirm-title">
        <DialogTitle id="rename-confirm-title">Rename {formatCount(counts.changing)} file{counts.changing === 1 ? '' : 's'}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            The new names are written to the folder “{scan.rootName}” on your device. Each new name is checked just before its file is renamed. A file whose new name is taken goes back to its old name, or, if another file has taken that as well, keeps its temporary name and is listed. You can undo the change while this page stays open.
          </DialogContentText>
          <DialogContentText sx={{ mt: 1.5 }}>
            While this runs, each file briefly has a temporary name (“{TEMP_PREFIX}”, a code, then its old name), and a recovery note lists every change in the folder; both are gone when it finishes. Keep this page open until then: if it closes part way, the note explains how to get the old names back.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(false)} sx={{ textTransform: 'none' }}>Cancel</Button>
          <Button variant="contained" disableElevation onClick={() => run(rows)} sx={{ bgcolor: '#e5322d', textTransform: 'none', '&:hover': { bgcolor: '#c0281f' } }}>Rename</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
