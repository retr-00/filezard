// Folder Contents Viewer and Folder Size Analyzer: one component, two starting views.
//   props.mode  'overview' (default) opens on the summary and file list
//               'sizes' opens on the folder-size breakdown
// Logic (scanning, totals, tree, exports) is in src/specs/files/folder.js.
import React, { useMemo, useState } from 'react'
import { Paper, Box, Typography, Button, Alert, Tabs, Tab, TextField, Switch, FormControlLabel, Breadcrumbs, Link } from '@mui/material'
import FolderIcon from '@mui/icons-material/Folder'
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined'
import DownloadIcon from '@mui/icons-material/Download'
import FolderPicker from './FolderPicker.jsx'
import { StatGrid, ResultTable, CopyButton, downloadData, panelSx } from '../shells/common'
import { filterItems, summarize, largestFiles, buildTree, nodeAt, childrenBySize, fileListCsv, fileListJson, textTree } from '../../specs/files/folder.js'
import { formatBytes, formatCount, formatDateTime, isHiddenPath, naturalCompare } from '../../specs/files/files-util.js'

const ACCENT = '#2c3e50'
const MAX_ROWS = 500

const share = (part, whole) => (whole ? `${(part / whole * 100).toFixed(part / whole >= 0.1 ? 0 : 1)}%` : '0%')

function Bar({ value, total }) {
  const pct = total ? Math.max(0.5, (value / total) * 100) : 0
  return (
    <Box sx={{ height: 8, bgcolor: '#eef1f4', borderRadius: 4, overflow: 'hidden' }} aria-hidden="true">
      <Box sx={{ width: `${pct}%`, height: '100%', bgcolor: ACCENT, borderRadius: 4 }} />
    </Box>
  )
}

function SizeRow({ icon, label, onClick, bytes, total, detail }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 0.5, py: 1, borderBottom: '1px solid #f0f0f0' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
        {icon}
        {onClick ? (
          <Link component="button" type="button" onClick={onClick} underline="hover" sx={{ fontWeight: 600, textAlign: 'left', overflowWrap: 'anywhere', color: 'text.primary' }}>{label}</Link>
        ) : (
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{label}</Typography>
        )}
      </Box>
      <Typography variant="body2" fontWeight={600} sx={{ whiteSpace: 'nowrap' }}>{formatBytes(bytes)}</Typography>
      <Box sx={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: 1 }}><Bar value={bytes} total={total} /></Box>
        <Typography variant="caption" color="text.secondary" sx={{ minWidth: 92, textAlign: 'right' }}>{share(bytes, total)}{detail ? ` · ${detail}` : ''}</Typography>
      </Box>
    </Box>
  )
}

function FolderSizes({ tree, rootName, path, setPath }) {
  // The open folder can disappear (for example when hidden files are switched off).
  const found = nodeAt(tree, path)
  const node = found || tree
  const children = childrenBySize(node)
  const parts = found && path ? path.split('/') : []
  return (
    <Box>
      <Breadcrumbs aria-label="Folder path" sx={{ mb: 1.5, '& li': { overflowWrap: 'anywhere' } }}>
        {[rootName || 'All files', ...parts].map((part, i) => (i === parts.length ? (
          <Typography key={i} color="text.primary" fontWeight={600}>{part}</Typography>
        ) : (
          <Link key={i} component="button" type="button" underline="hover" onClick={() => setPath(parts.slice(0, i).join('/'))}>{part}</Link>
        )))}
      </Breadcrumbs>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {formatBytes(node.bytes)} in {formatCount(node.files)} file{node.files === 1 ? '' : 's'}. Select a folder to look inside it.
      </Typography>
      {children.slice(0, MAX_ROWS).map(child => (
        <SizeRow
          key={`${child.type}:${child.path}`}
          icon={child.type === 'folder' ? <FolderIcon fontSize="small" sx={{ color: '#f2b84b' }} /> : <InsertDriveFileOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />}
          label={child.type === 'folder' ? `${child.name}/` : child.name}
          onClick={child.type === 'folder' ? () => setPath(child.path) : undefined}
          bytes={child.bytes}
          total={node.bytes}
          detail={child.type === 'folder' ? `${formatCount(child.files)} file${child.files === 1 ? '' : 's'}` : ''}
        />
      ))}
      {children.length > MAX_ROWS && <Typography variant="caption" color="text.secondary">Showing the {formatCount(MAX_ROWS)} biggest of {formatCount(children.length)} items.</Typography>}
      {!children.length && <Typography variant="body2" color="text.secondary">This folder is empty.</Typography>}
    </Box>
  )
}

export default function FolderTool({ mode = 'overview' }) {
  const [scan, setScan] = useState(null)
  if (!scan) {
    return (
      <FolderPicker
        pickerId={mode === 'sizes' ? 'filezard-sizes' : 'filezard-contents'}
        title={mode === 'sizes' ? 'Drop a folder to see what takes up space' : 'Drop a folder to see what is inside'}
        hint="Or choose a folder below. Choosing several files works too."
        onScanned={setScan}
      />
    )
  }
  return <FolderReport scan={scan} mode={mode} onReset={() => setScan(null)} />
}

/** Everything shown for a scanned folder (scan: see scanDirectoryHandle in folder.js). */
export function FolderReport({ scan, mode = 'overview', onReset, initialTab }) {
  const [includeHidden, setIncludeHidden] = useState(false)
  const [tab, setTab] = useState(initialTab || (mode === 'sizes' ? 'folders' : 'summary'))
  const [path, setPath] = useState('')
  const [filter, setFilter] = useState('')

  const items = useMemo(() => filterItems(scan.items, { includeHidden }), [scan, includeHidden])
  const folders = useMemo(() => scan.folders.filter(f => includeHidden || !isHiddenPath(f)), [scan, includeHidden])
  const summary = useMemo(() => summarize(items, folders), [items, folders])
  const tree = useMemo(() => buildTree(items, folders, scan.rootName || ''), [items, folders, scan])
  const listed = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return [...items].filter(item => !q || item.path.toLowerCase().includes(q)).sort((a, b) => naturalCompare(a.path, b.path))
  }, [items, filter])
  // The copy button needs the text up front; very large trees are download-only.
  const treeText = useMemo(() => (items.length <= 20000 ? textTree(items, { rootName: scan.rootName, folders }) : ''), [scan, items, folders])
  const hiddenCount = useMemo(() => scan.items.length - filterItems(scan.items).length, [scan])

  const rootName = scan.rootName || 'Selected files'
  const base = (scan.rootName || 'files').replace(/[\\/:*?"<>|]/g, '-')

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <FolderIcon sx={{ color: '#f2b84b' }} />
          <Typography variant="subtitle1" fontWeight={700} sx={{ overflowWrap: 'anywhere', flex: 1 }}>{rootName}</Typography>
          <Button size="small" color="inherit" onClick={onReset} sx={{ textTransform: 'none' }}>Choose another folder</Button>
        </Box>
        <FormControlLabel
          control={<Switch checked={includeHidden} onChange={e => setIncludeHidden(e.target.checked)} />}
          label={<Typography variant="body2">Include hidden and system files{hiddenCount ? ` (${formatCount(hiddenCount)})` : ''}</Typography>}
        />
        {scan.truncated && <Alert severity="warning" variant="outlined">This folder holds more files than the tool reads at once, so only the first {formatCount(scan.items.length)} are counted.</Alert>}
        {scan.skipped > 0 && <Alert severity="info" variant="outlined">{formatCount(scan.skipped)} item{scan.skipped === 1 ? '' : 's'} could not be read (in use, or not allowed) and {scan.skipped === 1 ? 'is' : 'are'} left out.</Alert>}
        {scan.source === 'input' && <Typography variant="caption" color="text.secondary">Empty folders are not visible to the browser with this way of choosing, so they are not counted.</Typography>}
      </Paper>

      <StatGrid
        color={ACCENT}
        stats={[
          { label: 'Total size', value: formatBytes(summary.totalBytes) },
          { label: 'Files', value: formatCount(summary.files) },
          { label: 'Folders', value: formatCount(summary.folders) },
          { label: 'Largest file', value: summary.largest ? formatBytes(summary.largest.size) : '—', hint: summary.largest?.name },
        ]}
      />

      <Paper variant="outlined" sx={{ ...panelSx, pt: 1 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile aria-label="Views of the folder" sx={{ borderBottom: '1px solid #eee' }}>
          <Tab value="summary" label="Summary" sx={{ textTransform: 'none' }} />
          <Tab value="folders" label="Folder sizes" sx={{ textTransform: 'none' }} />
          <Tab value="largest" label="Largest files" sx={{ textTransform: 'none' }} />
          <Tab value="types" label="File types" sx={{ textTransform: 'none' }} />
          <Tab value="list" label="File list" sx={{ textTransform: 'none' }} />
        </Tabs>

        {tab === 'summary' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            <StatGrid
              color={ACCENT}
              stats={[
                { label: 'Average file', value: formatBytes(Math.round(summary.averageBytes)) },
                { label: 'Median file', value: formatBytes(Math.round(summary.medianBytes)) },
                { label: 'Empty files', value: formatCount(summary.emptyFiles) },
                { label: 'Deepest level', value: formatCount(summary.depth) },
                { label: 'Newest change', value: summary.newest ? formatDateTime(summary.newest.lastModified) : '—', hint: summary.newest?.name },
                { label: 'Oldest change', value: summary.oldest ? formatDateTime(summary.oldest.lastModified) : '—', hint: summary.oldest?.name },
              ]}
            />
            <Box>
              <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 0.5 }}>What fills the space</Typography>
              {summary.kinds.map(k => (
                <SizeRow key={k.kind} label={k.kind} bytes={k.bytes} total={summary.totalBytes} detail={`${formatCount(k.count)} file${k.count === 1 ? '' : 's'}`} />
              ))}
            </Box>
            <Box>
              <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>Files by size</Typography>
              <ResultTable table={{ columns: ['Size', 'Files', 'Total'], rows: summary.buckets.filter(b => b.count).map(b => [b.label, formatCount(b.count), formatBytes(b.bytes)]) }} />
            </Box>
          </Box>
        )}

        {tab === 'folders' && <FolderSizes tree={tree} rootName={rootName} path={path} setPath={setPath} />}

        {tab === 'largest' && (
          <ResultTable
            maxHeight={640}
            table={{
              columns: ['File', 'Size', 'Share', 'Modified'],
              rows: largestFiles(items, 100).map(item => [item.path, formatBytes(item.size), share(item.size, summary.totalBytes), formatDateTime(item.lastModified)]),
            }}
          />
        )}

        {tab === 'types' && (
          <ResultTable
            maxHeight={640}
            table={{
              columns: ['Extension', 'Files', 'Size', 'Share'],
              rows: summary.extensions.map(e => [e.ext ? `.${e.ext}` : '(none)', formatCount(e.count), formatBytes(e.bytes), share(e.bytes, summary.totalBytes)]),
            }}
          />
        )}

        {tab === 'list' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <TextField size="small" label="Filter by name or folder" value={filter} onChange={e => setFilter(e.target.value)} fullWidth />
            <ResultTable maxHeight={640} table={{ columns: ['File', 'Size', 'Modified'], rows: listed.slice(0, MAX_ROWS * 2).map(item => [item.path, formatBytes(item.size), formatDateTime(item.lastModified)]) }} />
            <Typography variant="caption" color="text.secondary">
              {listed.length > MAX_ROWS * 2 ? `Showing ${formatCount(MAX_ROWS * 2)} of ${formatCount(listed.length)} files. The exports below include all of them.` : `${formatCount(listed.length)} file${listed.length === 1 ? '' : 's'}.`}
            </Typography>
          </Box>
        )}
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <Typography variant="subtitle2" fontWeight={700}>Export the file list</Typography>
        <Typography variant="body2" color="text.secondary">
          A spreadsheet (CSV), data (JSON) or a text tree of all {formatCount(items.length)} files, with sizes and dates.
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(fileListCsv(items), `${base}-files.csv`, 'text/csv;charset=utf-8')} sx={{ textTransform: 'none' }}>CSV</Button>
          <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(fileListJson(items, scan.rootName), `${base}-files.json`, 'application/json')} sx={{ textTransform: 'none' }}>JSON</Button>
          <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(textTree(items, { rootName: scan.rootName, folders }), `${base}-tree.txt`, 'text/plain;charset=utf-8')} sx={{ textTransform: 'none' }}>Text tree</Button>
          <CopyButton text={treeText} label="Copy the tree" />
        </Box>
      </Paper>
    </Box>
  )
}
