// Duplicate File Finder: scan a folder (or a set of files), group by size, confirm
// with SHA-256, list the identical files. Nothing is deleted or changed.
// Logic: src/specs/files/duplicates.js and src/specs/files/folder.js.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Typography, Button, Alert, LinearProgress, Chip } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import FolderIcon from '@mui/icons-material/Folder'
import FolderPicker from './FolderPicker.jsx'
import { OptionsForm, defaultsFor, StatGrid, CopyButton, downloadData, panelSx } from '../shells/common'
import { findDuplicates, duplicatesCsv, extraCopiesJson } from '../../specs/files/duplicates.js'
import { filterItems } from '../../specs/files/folder.js'
import { formatBytes, formatCount, formatDateTime } from '../../specs/files/files-util.js'

const ACCENT = '#2c3e50'
const MAX_GROUPS = 200

const OPTIONS = [
  {
    key: 'minSize', label: 'Files to compare', type: 'select', default: 1,
    choices: [
      { value: 1, label: 'All files except empty ones' },
      { value: 0, label: 'All files, including empty ones' },
      { value: 1024, label: 'Files of 1 KB or more' },
      { value: 100 * 1024, label: 'Files of 100 KB or more' },
      { value: 1024 * 1024, label: 'Files of 1 MB or more' },
    ],
    help: 'Empty files all match each other, so they are skipped unless you include them.',
  },
  { key: 'includeHidden', label: 'Include hidden and system files', type: 'toggle', default: false },
]

export default function DuplicateFinderTool() {
  const [scan, setScan] = useState(null)
  const [options, setOptions] = useState(() => defaultsFor(OPTIONS))
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const controller = useRef(null)

  const items = useMemo(() => (scan ? filterItems(scan.items, { includeHidden: options.includeHidden }) : []), [scan, options.includeHidden])

  useEffect(() => {
    if (!scan) return undefined
    const abort = new AbortController()
    controller.current = abort
    setResult(null)
    setError('')
    setProgress({ fraction: 0, label: 'Grouping files by size' })
    findDuplicates(items, {
      minSize: Number(options.minSize),
      signal: abort.signal,
      progress: (fraction, label) => { if (!abort.signal.aborted) setProgress({ fraction, label }) },
    }).then(found => {
      if (controller.current === abort && !abort.signal.aborted) setResult(found)
    }, e => {
      if (controller.current !== abort) return // a newer run replaced this one
      setError(e?.name === 'AbortError' ? 'Stopped. Change an option or choose the folder again to start over.' : 'The files could not be compared.')
    }).finally(() => {
      if (controller.current === abort) { setProgress(null); controller.current = null }
    })
    return () => abort.abort()
  }, [scan, items, options.minSize])

  if (!scan) {
    return (
      <FolderPicker
        pickerId="filezard-duplicates"
        title="Drop a folder to look for duplicate files"
        hint="Or choose a folder below. Subfolders are included. Choosing several files works too."
        onScanned={found => setScan(found)}
      />
    )
  }

  const base = (scan.rootName || 'files').replace(/[\\/:*?"<>|]/g, '-')

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <FolderIcon sx={{ color: '#f2b84b' }} />
          <Typography variant="subtitle1" fontWeight={700} sx={{ overflowWrap: 'anywhere', flex: 1 }}>{scan.rootName || 'Selected files'}</Typography>
          <Button size="small" color="inherit" onClick={() => { controller.current?.abort(); setScan(null) }} sx={{ textTransform: 'none' }}>Choose another folder</Button>
        </Box>
        <OptionsForm options={OPTIONS} values={options} onChange={setOptions} />
        {scan.truncated && <Alert severity="warning" variant="outlined">This folder holds more files than the tool reads at once, so only the first {formatCount(scan.items.length)} were checked.</Alert>}
        {progress && (
          <Box>
            <Typography variant="caption" color="text.secondary" aria-live="polite">{progress.label}…</Typography>
            <LinearProgress variant="determinate" value={Math.round(progress.fraction * 100)} sx={{ height: 6, borderRadius: 3 }} />
            <Button size="small" color="inherit" onClick={() => controller.current?.abort()} sx={{ mt: 1, textTransform: 'none' }}>Stop</Button>
          </Box>
        )}
      </Paper>

      {error && <Alert severity="warning" variant="outlined">{error}</Alert>}

      {result && <DuplicateReport result={result} checked={items.length} base={base} />}
    </Box>
  )
}

/** The results of findDuplicates (src/specs/files/duplicates.js) with reports to download. */
export function DuplicateReport({ result, checked, base = 'files' }) {
  const groups = result.groups
  // A JSON list: one quoted path per line, so a name holding a line break cannot read as two files.
  const extraList = useMemo(() => extraCopiesJson(groups), [groups])
  return (
    <>
      <StatGrid
        color={ACCENT}
        stats={[
          { label: 'Files checked', value: formatCount(checked) },
          { label: 'Sets of duplicates', value: formatCount(groups.length) },
          { label: 'Extra copies', value: formatCount(result.extraCopies) },
          { label: 'Space you could free', value: formatBytes(result.wastedBytes) },
        ]}
      />
      {result.errors.length > 0 && (
        <Alert severity="info" variant="outlined">
          {formatCount(result.errors.length)} file{result.errors.length === 1 ? '' : 's'} could not be read and {result.errors.length === 1 ? 'was' : 'were'} skipped: {result.errors.slice(0, 5).map(e => e.path).join(', ')}{result.errors.length > 5 ? '…' : ''}
        </Alert>
      )}
      {!groups.length ? (
        <Alert severity="success" variant="outlined">No duplicate files found: no two files have the same content.</Alert>
      ) : (
        <>
          <Alert severity="info" variant="outlined">
            Files count as duplicates only when every byte is the same (checked with SHA-256). Nothing is deleted: use the list to remove the extra copies yourself. The oldest copy is suggested as the one to keep.
          </Alert>
          <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
            <Typography variant="subtitle2" fontWeight={700}>Reports</Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(duplicatesCsv(groups), `${base}-duplicates.csv`, 'text/csv;charset=utf-8')} sx={{ textTransform: 'none' }}>Full report (CSV)</Button>
              <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(extraList, `${base}-extra-copies.json`, 'application/json')} sx={{ textTransform: 'none' }}>List of extra copies (JSON)</Button>
              <CopyButton text={extraList} label="Copy the list of extra copies (JSON)" />
            </Box>
            <Typography variant="caption" color="text.secondary">
              The list of extra copies is JSON: each path is one quoted string, and line breaks or invisible characters in a name are written as escapes, so no line can name a different file.
            </Typography>
          </Paper>
          {groups.slice(0, MAX_GROUPS).map((group, i) => (
            <Paper key={`${group.hash}-${i}`} variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 3 }}>
              <Typography variant="body2" fontWeight={700} sx={{ mb: 1 }}>
                {formatCount(group.items.length)} identical files · {formatBytes(group.size)} each · {formatBytes(group.size * (group.items.length - 1))} to free
              </Typography>
              {group.items.map(item => (
                <Box key={item.path} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5, borderTop: '1px solid #f3f3f3', flexWrap: 'wrap' }}>
                  <Typography variant="body2" sx={{ flex: '1 1 220px', overflowWrap: 'anywhere' }}>{item.path}</Typography>
                  <Typography variant="caption" color="text.secondary">{formatDateTime(item.lastModified)}</Typography>
                  {item === group.keep
                    ? <Chip size="small" label="Suggested keep" color="success" variant="outlined" />
                    : <Chip size="small" label="Extra copy" variant="outlined" />}
                </Box>
              ))}
            </Paper>
          ))}
          {groups.length > MAX_GROUPS && <Typography variant="caption" color="text.secondary">Showing the {formatCount(MAX_GROUPS)} sets that waste the most space; the reports include all {formatCount(groups.length)}.</Typography>}
        </>
      )}
    </>
  )
}
