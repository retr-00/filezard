// CSV viewer and editor.
//   mode 'viewer'  sortable, searchable, paged table; keeps the first 100,000 rows
//                  in memory and counts the rest
//   mode 'editor'  the same table plus cell editing, row and column operations,
//                  find and replace and undo, for files of up to 50,000 rows
// Table logic (sorting, searching, edits, export) is in src/specs/data/csv-table.js.
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  Paper, Box, Button, Typography, Alert, LinearProgress, TextField, MenuItem, IconButton, Tooltip, Menu, FormControlLabel, Switch,
} from '@mui/material'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import UndoIcon from '@mui/icons-material/Undo'
import RedoIcon from '@mui/icons-material/Redo'
import AddIcon from '@mui/icons-material/Add'
import FindReplaceIcon from '@mui/icons-material/FindReplace'
import DownloadIcon from '@mui/icons-material/Download'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import CsvSource from './CsvSource.jsx'
import { loadCsv } from './load-csv.js'
import { OptionsForm, defaultsFor, downloadData, StatGrid, panelSx } from '../shells/common'
import { delimiterOption, headerOption, delimiterName, formatBytes } from '../../specs/data/csv-core.js'
import {
  sortedOrder, matchingRows, columnKinds, setCell, insertRow, deleteRows, renameColumn, insertColumn, deleteColumn, moveColumn,
  sortTable, replaceAll, exportTable, exportFileName, VIEW_LIMIT, EDIT_LIMIT,
} from '../../specs/data/csv-table.js'

const SAMPLE = `id,name,city,joined,plan,score
1,Ada Lovelace,London,2024-01-05,pro,98.5
2,Grace Hopper,New York,2023-11-20,team,91
3,Alan Turing,Manchester,2024-03-14,free,87.25
4,Katherine Johnson,Hampton,2022-08-01,pro,99
5,Tim Berners-Lee,Geneva,2024-02-29,team,
6,Margaret Hamilton,Boston,2023-05-17,pro,95.75
7,"Hedy Lamarr, inventor",Vienna,2021-12-09,free,88
8,Linus Torvalds,Helsinki,2024-04-01,free,90.5`

const SETTINGS = [delimiterOption, headerOption]
const PAGE_SIZES = [25, 50, 100, 250]
const EMPTY_HISTORY = { past: [], future: [] }
const count = n => n.toLocaleString('en-US')

const cellSx = {
  px: 1.25, py: 0.6, borderBottom: '1px solid #f0f0f0', borderRight: '1px solid #f5f5f5', textAlign: 'left', verticalAlign: 'top',
  maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
}
const editSx = { width: '100%', minWidth: 120, font: 'inherit', fontSize: '0.82rem', padding: '2px 4px', border: '1px solid #0e7490', borderRadius: 4, outline: 'none', boxSizing: 'border-box' }

export default function CsvTableTool({ mode = 'viewer' }) {
  const editor = mode === 'editor'
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const [settings, setSettings] = useState(() => defaultsFor(SETTINGS))
  const [loaded, setLoaded] = useState(null)
  const [table, setTable] = useState(null)
  const [history, setHistory] = useState(EMPTY_HISTORY)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [sort, setSort] = useState({ column: -1, descending: false })
  const [query, setQuery] = useState('')
  const search = useDeferredValue(query)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(50)
  const [editing, setEditing] = useState(null)
  const [menu, setMenu] = useState(null)
  const [finder, setFinder] = useState({ open: false, find: '', replace: '', matchCase: false, message: '' })
  const request = useRef(0)
  // Refs hold the latest values so an edit is applied exactly once, to the current table,
  // even when blur and click handlers from an older render fire.
  const tableRef = useRef(null)
  const historyRef = useRef(EMPTY_HISTORY)
  const editingRef = useRef(null)

  const showTable = next => { tableRef.current = next; setTable(next) }
  const showHistory = next => { historyRef.current = next; setHistory(next) }
  const showEditing = next => { editingRef.current = next; setEditing(next) }

  // Read the pasted text or the file whenever it or the settings change.
  useEffect(() => {
    const id = ++request.current
    const source = file || text
    if (!source) {
      setLoaded(null); showTable(null); showHistory(EMPTY_HISTORY); setError(''); setProgress(null)
      return undefined
    }
    const timer = setTimeout(async () => {
      setProgress(0)
      setError('')
      try {
        const result = await loadCsv(source, {
          delimiter: settings.delimiter,
          header: settings.header,
          limit: editor ? EDIT_LIMIT : VIEW_LIMIT,
          stopAtLimit: editor,
          onProgress: f => { if (id === request.current) setProgress(f) },
          isCancelled: () => id !== request.current,
        })
        if (result.cancelled || id !== request.current) return
        if (editor && result.truncated) {
          setLoaded(null)
          showTable(null)
          setError(`This file has more than ${count(EDIT_LIMIT)} rows. The editor keeps every change undoable, so it works on files up to that size. Open the file in the CSV Viewer, or cut it down with Sort and Filter CSV first.`)
          return
        }
        setLoaded(result)
        showTable({ header: result.header, rows: result.rows })
        showHistory(EMPTY_HISTORY)
        showEditing(null)
        setSort({ column: -1, descending: false })
        setPage(0)
      } catch (e) {
        if (id === request.current) setError(e?.message ? `This data could not be read: ${e.message}` : 'This data could not be read.')
      } finally {
        if (id === request.current) setProgress(null)
      }
    }, file ? 0 : 300)
    return () => clearTimeout(timer)
  }, [text, file, settings, editor])

  const width = useMemo(() => (table ? Math.max(table.header.length, ...table.rows.slice(0, 5000).map(r => r.length)) : 0), [table])
  const kinds = useMemo(() => (table ? columnKinds(table.rows, width) : []), [table, width])
  const order = useMemo(() => {
    if (!table) return []
    const found = matchingRows(table.rows, search)
    return sort.column >= 0 ? sortedOrder(table.rows, sort.column, { descending: sort.descending }, found) : found
  }, [table, search, sort])
  const pages = Math.max(1, Math.ceil(order.length / pageSize))
  const current = Math.min(page, pages - 1)
  const visible = order.slice(current * pageSize, (current + 1) * pageSize)

  /** Applies a change to the latest table and records the old one for undo. */
  const commit = change => {
    const previous = tableRef.current
    if (!previous) return
    const next = change(previous)
    if (next === previous) return
    showHistory({ past: [...historyRef.current.past.slice(-49), previous], future: [] })
    showTable(next)
  }
  const undo = () => {
    const { past, future } = historyRef.current
    if (!past.length) return
    showHistory({ past: past.slice(0, -1), future: [tableRef.current, ...future] })
    showTable(past[past.length - 1])
  }
  const redo = () => {
    const { past, future } = historyRef.current
    if (!future.length) return
    showHistory({ past: [...past, tableRef.current], future: future.slice(1) })
    showTable(future[0])
  }

  const saveEdit = () => {
    const edit = editingRef.current
    if (!edit) return
    showEditing(null)
    if (edit.header !== undefined) commit(t => (edit.value === (t.header[edit.header] ?? '') ? t : renameColumn(t, edit.header, edit.value)))
    else commit(t => (edit.value === (t.rows[edit.r]?.[edit.c] ?? '') ? t : setCell(t, edit.r, edit.c, edit.value)))
  }
  const editKeys = e => {
    if (e.key === 'Enter') { e.preventDefault(); saveEdit() }
    if (e.key === 'Escape') { e.preventDefault(); showEditing(null) }
  }

  const toggleSort = c => setSort(s => (s.column !== c ? { column: c, descending: false } : s.descending ? { column: -1, descending: false } : { column: c, descending: true }))

  const download = format => {
    const current = tableRef.current
    const content = exportTable(current, format)
    const type = format === 'json' ? 'application/json' : format === 'tsv' ? 'text/tab-separated-values' : 'text/csv'
    // A viewer download of a cut-off file says so in its name, as the button does.
    const firstRows = !editor && loaded?.truncated ? current.rows.length : 0
    downloadData(content, exportFileName(file?.name, format, { edited: editor, firstRows }), `${type};charset=utf-8`)
  }

  const runReplace = () => {
    const result = replaceAll(tableRef.current, finder.find, finder.replace, { matchCase: finder.matchCase })
    if (result.count) commit(() => result.table)
    setFinder(f => ({ ...f, message: result.count ? `Replaced ${count(result.count)} ${result.count === 1 ? 'match' : 'matches'}.` : 'No matches found.' }))
  }

  const columnAction = action => {
    const c = menu.column
    setMenu(null)
    // Open the name box once the menu has closed: while it is open, the menu's focus trap
    // pulls focus back from a newly focused input, which blurred and cancelled the rename.
    if (action === 'rename') setTimeout(() => showEditing({ header: c, value: tableRef.current?.header[c] ?? '' }), 0)
    if (action === 'left') commit(t => insertColumn(t, c))
    if (action === 'right') commit(t => insertColumn(t, c + 1))
    if (action === 'moveLeft') commit(t => moveColumn(t, c, -1))
    if (action === 'moveRight') commit(t => moveColumn(t, c, 1))
    if (action === 'delete') { commit(t => deleteColumn(t, c)); setSort({ column: -1, descending: false }) }
    if (action === 'sortAsc' || action === 'sortDesc') { commit(t => sortTable(t, c, action === 'sortDesc')); setSort({ column: -1, descending: false }) }
  }
  const rowAction = action => {
    const r = menu.row
    setMenu(null)
    if (action === 'above') commit(t => insertRow(t, r))
    if (action === 'below') commit(t => insertRow(t, r + 1))
    if (action === 'delete') commit(t => deleteRows(t, [r]))
  }
  const addRow = () => {
    commit(t => insertRow(t))
    setQuery('')
    setSort({ column: -1, descending: false })
    setPage(Math.ceil((tableRef.current.rows.length) / pageSize) - 1)
  }

  const size = file ? file.size : new Blob([text]).size
  const stats = loaded && table ? [
    { label: 'Rows', value: count(editor ? table.rows.length : loaded.total) },
    { label: 'Columns', value: count(width) },
    { label: 'Delimiter', value: delimiterName(loaded.info.delimiter) },
    { label: 'Size', value: formatBytes(size) },
  ] : []

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <CsvSource text={text} file={file} onText={setText} onFile={setFile} sample={SAMPLE} />
        <OptionsForm options={SETTINGS} values={settings} onChange={setSettings} />
        {editor && table && history.past.length > 0 && (
          <Typography variant="caption" color="text.secondary">Changing the data above or these settings reloads the table and discards your edits.</Typography>
        )}
        {progress !== null && (
          <Box>
            <Typography variant="caption" color="text.secondary">Reading… {Math.round(progress * 100)}%</Typography>
            <LinearProgress variant="determinate" value={Math.round(progress * 100)} sx={{ height: 6, borderRadius: 3 }} />
          </Box>
        )}
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {loaded?.notes.length > 0 && <Alert severity="info" variant="outlined">{loaded.notes.join(' ')}</Alert>}
      {loaded?.truncated && !editor && table && (
        <Alert severity="info" variant="outlined">
          Showing the first {count(table.rows.length)} of {count(loaded.total)} rows. Sorting, searching and downloads use those rows; the counts above cover the whole file.
        </Alert>
      )}
      {stats.length > 0 && <StatGrid stats={stats} color="#0e7490" />}

      {table && (
        <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <TextField size="small" label="Search all columns" value={query} onChange={e => { setQuery(e.target.value); setPage(0) }} sx={{ minWidth: 200, flex: '1 1 200px' }} />
            {editor && (
              <>
                <Tooltip title="Undo"><span><IconButton aria-label="Undo" onClick={undo} disabled={!history.past.length}><UndoIcon /></IconButton></span></Tooltip>
                <Tooltip title="Redo"><span><IconButton aria-label="Redo" onClick={redo} disabled={!history.future.length}><RedoIcon /></IconButton></span></Tooltip>
                <Button size="small" startIcon={<AddIcon />} onClick={addRow} sx={{ textTransform: 'none' }}>Row</Button>
                <Button size="small" startIcon={<AddIcon />} onClick={() => commit(t => insertColumn(t))} sx={{ textTransform: 'none' }}>Column</Button>
                <Button size="small" startIcon={<FindReplaceIcon />} onClick={() => setFinder(f => ({ ...f, open: !f.open, message: '' }))} sx={{ textTransform: 'none' }}>Find and replace</Button>
              </>
            )}
          </Box>

          {editor && finder.open && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
              <TextField size="small" label="Find" value={finder.find} onChange={e => setFinder(f => ({ ...f, find: e.target.value, message: '' }))} />
              <TextField size="small" label="Replace with" value={finder.replace} onChange={e => setFinder(f => ({ ...f, replace: e.target.value, message: '' }))} />
              <FormControlLabel control={<Switch checked={finder.matchCase} onChange={e => setFinder(f => ({ ...f, matchCase: e.target.checked }))} />} label={<Typography variant="body2">Match case</Typography>} />
              <Button size="small" variant="outlined" onClick={runReplace} disabled={!finder.find} sx={{ textTransform: 'none' }}>Replace all</Button>
              {finder.message && <Typography variant="caption" color="text.secondary" role="status">{finder.message}</Typography>}
            </Box>
          )}

          <Box sx={{ overflow: 'auto', maxHeight: 560, border: '1px solid #eee', borderRadius: 2, bgcolor: '#fff' }}>
            <Box component="table" sx={{ borderCollapse: 'collapse', fontSize: '0.82rem', minWidth: '100%' }}>
              <thead>
                <tr>
                  <Box component="th" scope="col" sx={{ ...cellSx, position: 'sticky', top: 0, left: 0, zIndex: 3, bgcolor: '#f3f4f6', color: 'text.secondary', width: 56 }}>#</Box>
                  {Array.from({ length: width }, (_, c) => (
                    <Box component="th" key={c} scope="col" sx={{ ...cellSx, position: 'sticky', top: 0, zIndex: 2, bgcolor: '#f9fafb', fontWeight: 700, maxWidth: 320 }}>
                      {editing?.header === c ? (
                        <input autoFocus aria-label={`Name of column ${c + 1}`} value={editing.value} onChange={e => showEditing({ header: c, value: e.target.value })} onKeyDown={editKeys} onBlur={saveEdit} style={editSx} />
                      ) : (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
                          <Box component="button" type="button" onClick={() => toggleSort(c)} title="Sort by this column"
                            sx={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, '&:focus-visible': { outline: '2px solid #0e7490' } }}>
                            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{table.header[c] ?? `Column ${c + 1}`}</Box>
                            {sort.column === c ? (sort.descending ? <ArrowDownwardIcon sx={{ fontSize: 14 }} /> : <ArrowUpwardIcon sx={{ fontSize: 14 }} />) : <UnfoldMoreIcon sx={{ fontSize: 14, color: 'text.disabled' }} />}
                          </Box>
                          <Typography component="span" variant="caption" color="text.secondary" sx={{ fontWeight: 400, ml: 0.5 }}>{kinds[c]}</Typography>
                          {editor && (
                            <IconButton size="small" aria-label={`Actions for column ${table.header[c] ?? c + 1}`} onClick={e => setMenu({ anchor: e.currentTarget, column: c })} sx={{ ml: 'auto', p: 0.25 }}>
                              <MoreVertIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                          )}
                        </Box>
                      )}
                    </Box>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map(r => (
                  <tr key={r}>
                    <Box component="td" sx={{ ...cellSx, position: 'sticky', left: 0, bgcolor: '#fafafa', color: 'text.secondary', zIndex: 1 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
                        {r + 1}
                        {editor && (
                          <IconButton size="small" aria-label={`Actions for row ${r + 1}`} onClick={e => setMenu({ anchor: e.currentTarget, row: r })} sx={{ p: 0.25 }}>
                            <MoreVertIcon sx={{ fontSize: 14 }} />
                          </IconButton>
                        )}
                      </Box>
                    </Box>
                    {Array.from({ length: width }, (_, c) => {
                      const value = table.rows[r][c] ?? ''
                      const isEditing = editing && editing.header === undefined && editing.r === r && editing.c === c
                      return (
                        <Box component="td" key={c} title={value.length > 30 ? value : undefined}
                          onClick={editor && !isEditing ? () => showEditing({ r, c, value }) : undefined}
                          sx={{ ...cellSx, cursor: editor ? 'text' : 'default', '&:hover': editor ? { bgcolor: '#f0fdfa' } : undefined }}>
                          {isEditing ? (
                            <input autoFocus aria-label={`${table.header[c] ?? `Column ${c + 1}`}, row ${r + 1}`} value={editing.value}
                              onChange={e => showEditing({ ...editing, value: e.target.value })} onKeyDown={editKeys} onBlur={saveEdit} style={editSx} />
                          ) : value}
                        </Box>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </Box>
            {!visible.length && <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>{search ? 'No rows match the search.' : 'The table has no rows.'}</Typography>}
          </Box>

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <IconButton aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeftIcon /></IconButton>
            <Typography variant="body2">Page {count(current + 1)} of {count(pages)}</Typography>
            <IconButton aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRightIcon /></IconButton>
            <TextField select size="small" label="Rows per page" value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(0) }} sx={{ width: 140 }}>
              {PAGE_SIZES.map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}
            </TextField>
            <Typography variant="caption" color="text.secondary">
              {search ? `${count(order.length)} matching rows` : `${count(order.length)} rows`}{editor ? ' · click a cell to edit it' : ''}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {['csv', 'tsv', 'json'].map(format => (
              <Button key={format} size="small" variant={format === 'csv' ? 'contained' : 'outlined'} startIcon={<DownloadIcon />} onClick={() => download(format)}
                sx={{ textTransform: 'none', ...(format === 'csv' ? { bgcolor: '#0e7490', '&:hover': { bgcolor: '#0b5e74' } } : {}) }}>
                Download {format.toUpperCase()}{!editor && loaded?.truncated ? ` (first ${count(table.rows.length)} rows)` : ''}
              </Button>
            ))}
          </Box>
        </Paper>
      )}

      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}>
        {menu?.column !== undefined && [
          <MenuItem key="rename" onClick={() => columnAction('rename')}>Rename column</MenuItem>,
          <MenuItem key="sortAsc" onClick={() => columnAction('sortAsc')}>Sort rows A to Z (changes the file order)</MenuItem>,
          <MenuItem key="sortDesc" onClick={() => columnAction('sortDesc')}>Sort rows Z to A (changes the file order)</MenuItem>,
          <MenuItem key="left" onClick={() => columnAction('left')}>Insert column to the left</MenuItem>,
          <MenuItem key="right" onClick={() => columnAction('right')}>Insert column to the right</MenuItem>,
          <MenuItem key="moveLeft" disabled={menu.column === 0} onClick={() => columnAction('moveLeft')}>Move left</MenuItem>,
          <MenuItem key="moveRight" disabled={menu.column >= width - 1} onClick={() => columnAction('moveRight')}>Move right</MenuItem>,
          <MenuItem key="delete" onClick={() => columnAction('delete')} sx={{ color: 'error.main' }}>Delete column</MenuItem>,
        ]}
        {menu?.row !== undefined && [
          <MenuItem key="above" onClick={() => rowAction('above')}>Insert row above</MenuItem>,
          <MenuItem key="below" onClick={() => rowAction('below')}>Insert row below</MenuItem>,
          <MenuItem key="delete" onClick={() => rowAction('delete')} sx={{ color: 'error.main' }}>Delete row</MenuItem>,
        ]}
      </Menu>
    </Box>
  )
}
