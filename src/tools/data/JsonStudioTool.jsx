// JSON editor and viewer.
//   mode 'editor'  text box with format, minify and sort-keys actions (printed from
//                  the parsed text itself, so numbers and escapes never change),
//                  error location with the spot marked, and the tree view
//   mode 'viewer'  the tree view with search and path copying
// Parsing and printing: src/specs/data/json-core.js.
import React, { useDeferredValue, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, Alert, TextField, MenuItem, FormControlLabel, Switch } from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import UndoIcon from '@mui/icons-material/Undo'
import { CopyButton, DownloadTextButton, panelSx } from '../shells/common'
import JsonTree, { pathKey } from './JsonTree.jsx'
import {
  parseJson, parseJsonAst, printJson, keyComparer, JsonError, codeFrame, unsafeNote, INDENT_CHOICES, indentUnit, jsonType,
} from '../../specs/data/json-core.js'
import { displayPath, jsonPointer } from '../../specs/data/json-diff.js'
import { formatBytes } from '../../specs/util.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }
const SAMPLE = `{
  "store": "Corner Supplies",
  "open": true,
  "rating": 4.6,
  "orderId": 12345678901234567890,
  "address": { "street": "12 Mill Lane", "city": "Leeds", "postcode": "LS1 4AP" },
  "tags": ["stationery", "office", "gifts"],
  "products": [
    { "sku": "NB-01", "name": "Notebook", "price": 4.5, "stock": 120 },
    { "sku": "DL-02", "name": "Desk lamp", "price": 24.99, "stock": 8, "colors": ["black", "white"] },
    { "sku": "PS-03", "name": "Pencil set", "price": 6, "stock": 0, "discontinued": null }
  ]
}`
const MAX_MATCHES = 200

/** Paths whose name or plain value contains the text (case-insensitive), without recursion. */
function findMatches(value, query) {
  const needle = query.toLocaleLowerCase()
  const out = []
  const stack = [{ value, path: [] }]
  while (stack.length && out.length < MAX_MATCHES) {
    const { value: v, path } = stack.pop()
    const name = path.length ? String(path[path.length - 1]) : ''
    const isContainer = v !== null && typeof v === 'object'
    if ((name && name.toLocaleLowerCase().includes(needle)) || (!isContainer && String(v).toLocaleLowerCase().includes(needle))) out.push({ path, value: v })
    if (isContainer) {
      const keys = Array.isArray(v) ? v.map((_, i) => i) : Object.keys(v)
      for (let i = keys.length - 1; i >= 0; i--) stack.push({ value: v[keys[i]], path: [...path, keys[i]] })
    }
  }
  return out
}

export default function JsonStudioTool({ mode = 'editor' }) {
  const viewer = mode === 'viewer'
  const [text, setText] = useState('')
  const [indent, setIndent] = useState('2')
  const [lenient, setLenient] = useState(false)
  const [previous, setPrevious] = useState(null)
  const [actionError, setActionError] = useState('')
  const [selected, setSelected] = useState(null)
  const [query, setQuery] = useState('')
  const [tree, setTree] = useState({ depth: viewer ? 2 : 1, opened: new Set(), closed: new Set(), limits: {}, focusKey: null })
  const fileInput = useRef(null)
  const source = useDeferredValue(text)
  const search = useDeferredValue(query)

  const parsed = useMemo(() => {
    if (!source.trim()) return null
    const result = parseJson(source, { comments: lenient })
    if (result.error && result.offset !== undefined) return { ...result, frame: codeFrame(source, result.offset) }
    return result
  }, [source, lenient])
  const value = parsed && !parsed.error ? parsed.value : undefined
  const matches = useMemo(() => (value !== undefined && search.trim() ? findMatches(value, search.trim()) : []), [value, search])

  const transform = how => {
    setActionError('')
    try {
      const { ast } = parseJsonAst(text, { comments: lenient, trailingCommas: lenient })
      const unit = how === 'minify' ? '' : indentUnit(indent)
      const output = printJson(ast, text, { indent: unit, sortKeys: how === 'sort' ? keyComparer('alpha') : null })
      if (output !== text) {
        setPrevious(text)
        setText(output)
      }
    } catch (e) {
      if (e instanceof JsonError) setActionError(`Fix this first. ${e.describe()}`)
      else throw e
    }
  }

  const open = async e => {
    const chosen = e.target.files?.[0]
    e.target.value = ''
    if (chosen) {
      setPrevious(null)
      setSelected(null)
      setText(await chosen.text())
    }
  }

  const view = {
    selectedKey: selected ? pathKey(selected.path) : null,
    focusKey: tree.focusKey,
    limits: tree.limits,
    isOpen: (key, depth) => tree.opened.has(key) || (depth < tree.depth && !tree.closed.has(key)),
    toggle: (key, depth) => setTree(t => {
      const isOpen = t.opened.has(key) || (depth < t.depth && !t.closed.has(key))
      const opened = new Set(t.opened)
      const closed = new Set(t.closed)
      if (isOpen) { opened.delete(key); closed.add(key) } else { closed.delete(key); opened.add(key) }
      return { ...t, opened, closed, focusKey: null }
    }),
    select: (path, v) => setSelected({ path, value: v }),
    showMore: (key, n) => setTree(t => ({ ...t, limits: { ...t.limits, [key]: n } })),
  }

  const reveal = match => {
    setTree(t => {
      const opened = new Set(t.opened)
      const closed = new Set(t.closed)
      const limits = { ...t.limits }
      for (let k = 0; k < match.path.length; k++) {
        const ancestor = match.path.slice(0, k)
        const key = pathKey(ancestor)
        opened.add(key)
        closed.delete(key)
        // Make sure the child is inside the part of the list that is shown.
        const child = match.path[k]
        let parent = value
        for (const step of ancestor) parent = parent[step]
        const position = Array.isArray(parent) ? child : Object.keys(parent).indexOf(child)
        if (position >= (limits[key] || 100)) limits[key] = Math.ceil((position + 1) / 100) * 100
      }
      return { ...t, opened, closed, limits, focusKey: pathKey(match.path) }
    })
    setSelected(match)
  }

  const selectedText = selected ? (JSON.stringify(selected.value, null, 2) ?? 'null') : ''
  const topLevel = value === undefined ? '' : Array.isArray(value) ? `list of ${value.length.toLocaleString('en-US')} item${value.length === 1 ? '' : 's'}`
    : value !== null && typeof value === 'object' ? `object with ${Object.keys(value).length.toLocaleString('en-US')} key${Object.keys(value).length === 1 ? '' : 's'}` : jsonType(value)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="JSON"
          placeholder="Paste JSON or open a .json file…"
          value={text}
          onChange={e => { setText(e.target.value); setActionError('') }}
          multiline
          minRows={viewer ? 6 : 14}
          maxRows={viewer ? 12 : 28}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <Button size="small" startIcon={<UploadFileIcon />} onClick={() => fileInput.current?.click()} sx={{ textTransform: 'none' }}>Open file</Button>
          <input ref={fileInput} type="file" hidden accept=".json,.jsonc,.geojson,.txt,application/json" onChange={open} aria-label="Open a JSON file" />
          <Button size="small" onClick={() => { setText(SAMPLE); setPrevious(null); setSelected(null) }} sx={{ textTransform: 'none' }}>Try an example</Button>
          {text && <Button size="small" color="inherit" onClick={() => { setText(''); setPrevious(null); setSelected(null) }} sx={{ textTransform: 'none' }}>Clear</Button>}
          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>{formatBytes(new Blob([text]).size)}</Typography>
        </Box>

        {!viewer && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <TextField select size="small" label="Indentation" value={indent} onChange={e => setIndent(e.target.value)} sx={{ width: 160 }}>
              {INDENT_CHOICES.filter(c => c.value !== 'none').map(c => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
            </TextField>
            <Button variant="contained" onClick={() => transform('format')} disabled={!text.trim()} sx={{ textTransform: 'none', bgcolor: '#0e7490', '&:hover': { bgcolor: '#0b5e74' } }}>Format</Button>
            <Button variant="outlined" onClick={() => transform('minify')} disabled={!text.trim()} sx={{ textTransform: 'none' }}>Minify</Button>
            <Button variant="outlined" onClick={() => transform('sort')} disabled={!text.trim()} sx={{ textTransform: 'none' }}>Sort keys</Button>
            <Button startIcon={<UndoIcon />} onClick={() => { setText(previous); setPrevious(null) }} disabled={previous === null} sx={{ textTransform: 'none' }}>Undo</Button>
            <FormControlLabel control={<Switch checked={lenient} onChange={e => setLenient(e.target.checked)} />} label={<Typography variant="body2">Accept comments and trailing commas</Typography>} />
          </Box>
        )}
        {!viewer && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <CopyButton text={text} />
            <DownloadTextButton text={text} filename="data.json" type="application/json" />
          </Box>
        )}
      </Paper>

      {actionError && <Alert severity="error" variant="outlined">{actionError}</Alert>}
      {parsed?.error && (
        <Alert severity="error" variant="outlined">
          <Typography variant="body2" sx={{ mb: parsed.frame ? 1 : 0 }}>{parsed.error}</Typography>
          {parsed.frame && <Box component="pre" sx={{ m: 0, ...MONO, fontSize: '0.78rem', whiteSpace: 'pre', overflowX: 'auto' }}>{parsed.frame}</Box>}
        </Alert>
      )}
      {value !== undefined && (
        <Alert severity="success" variant="outlined">
          Valid JSON: {topLevel}.{parsed.unsafe?.count ? ` ${unsafeNote(parsed.unsafe)} Format, Minify and Sort keep the digits as written; only the tree shows rounded values.` : ''}
        </Alert>
      )}

      {value !== undefined && (
        <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <TextField size="small" label="Search names and values" value={query} onChange={e => setQuery(e.target.value)} sx={{ flex: '1 1 220px' }} />
            <Button size="small" onClick={() => setTree(t => ({ ...t, depth: 6, opened: new Set(), closed: new Set(), focusKey: null }))} sx={{ textTransform: 'none' }}>Expand</Button>
            <Button size="small" onClick={() => setTree(t => ({ ...t, depth: 1, opened: new Set(), closed: new Set(), focusKey: null }))} sx={{ textTransform: 'none' }}>Collapse</Button>
          </Box>
          {search.trim() && (
            <Box sx={{ maxHeight: 180, overflow: 'auto', border: '1px solid #eee', borderRadius: 2, p: 0.5 }}>
              {matches.length ? matches.map((m, i) => (
                <Box key={i} component="button" type="button" onClick={() => reveal(m)}
                  sx={{ all: 'unset', display: 'block', width: '100%', boxSizing: 'border-box', cursor: 'pointer', px: 1, py: 0.25, borderRadius: 1, ...MONO, fontSize: '0.78rem', '&:hover': { bgcolor: '#f3f4f6' }, '&:focus-visible': { outline: '2px solid #0e7490' } }}>
                  {displayPath(m.path)}
                </Box>
              )) : <Typography variant="body2" color="text.secondary" sx={{ px: 1 }}>No names or values contain “{search.trim()}”.</Typography>}
              {matches.length >= MAX_MATCHES && <Typography variant="caption" color="text.secondary" sx={{ px: 1 }}>Showing the first {MAX_MATCHES} matches.</Typography>}
            </Box>
          )}
          <JsonTree value={value} view={view} />
          {selected && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography variant="subtitle2" fontWeight={700}>Selected</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'auto minmax(0, 1fr) auto' }, gap: 1, alignItems: 'center' }}>
                <Typography variant="caption" color="text.secondary">JSONPath</Typography>
                <Box sx={{ ...MONO, fontSize: '0.8rem', wordBreak: 'break-all' }}>{displayPath(selected.path)}</Box>
                <CopyButton text={displayPath(selected.path)} label="Copy path" />
                <Typography variant="caption" color="text.secondary">JSON Pointer</Typography>
                <Box sx={{ ...MONO, fontSize: '0.8rem', wordBreak: 'break-all' }}>{jsonPointer(selected.path) || '(the whole document)'}</Box>
                <CopyButton text={jsonPointer(selected.path)} label="Copy pointer" />
              </Box>
              <TextField label="Value" value={selectedText.length > 50000 ? `${selectedText.slice(0, 50000)}\n…` : selectedText} multiline minRows={3} maxRows={14} fullWidth
                slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: MONO } }} />
              <CopyButton text={selectedText} label="Copy value" />
            </Box>
          )}
        </Paper>
      )}
    </Box>
  )
}
