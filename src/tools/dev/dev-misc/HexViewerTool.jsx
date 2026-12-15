// Hex viewer: open any file (read a page at a time with File.slice, so its size
// does not matter) or type text in a chosen encoding, and see offsets, hex bytes
// and printable characters. Click a byte, or move with the arrow keys, to see it
// read as numbers and text; search for text or hex bytes; jump to an offset.
// The logic and its tests are in src/specs/dev/dev-misc-hex.js.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Paper, Box, Tabs, Tab, TextField, MenuItem, Button, IconButton, Typography, Alert, Switch, FormControlLabel, LinearProgress, Tooltip,
  useMediaQuery,
} from '@mui/material'
import FirstPageIcon from '@mui/icons-material/FirstPage'
import LastPageIcon from '@mui/icons-material/LastPage'
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore'
import NavigateNextIcon from '@mui/icons-material/NavigateNext'
import DownloadIcon from '@mui/icons-material/Download'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { CopyButton, downloadData, StatGrid, ResultTable, panelSx } from '../../shells/common'
import { formatBytes } from '../../../specs/util.js'
import {
  HexError, ENCODINGS, hexRows, hexDumpText, hexColumnWidth, parseHexBytes, encodeText, searchSource, parseOffset, inspectBytes, detectSignature,
  textShare,
} from '../../../specs/dev/dev-misc-hex.js'

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'
const ROWS_PER_PAGE = 64
const DUMP_LIMIT = 1024 * 1024
const SAMPLE_TEXT = 'Hello, hex! Café ☕\nA tab:\tthen the end.'

const hexLabel = n => `0x${n.toString(16).toUpperCase()}`

function fileSource(file) {
  return { kind: 'file', name: file.name, size: file.size, read: async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()) }
}

function bytesSource(bytes) {
  return { kind: 'text', name: 'text', size: bytes.length, read: async (start, end) => bytes.subarray(start, end) }
}

export default function HexViewerTool() {
  const narrow = useMediaQuery('(max-width:600px)', { noSsr: true })
  const [mode, setMode] = useState('file')
  const [file, setFile] = useState(null)
  const [text, setText] = useState(SAMPLE_TEXT)
  const [encoding, setEncoding] = useState('utf8')
  const [bytesPerRow, setBytesPerRow] = useState(() => (narrow ? 8 : 16))
  const [uppercase, setUppercase] = useState(true)
  const [decimalOffsets, setDecimalOffsets] = useState(false)
  const [start, setStart] = useState(0)
  const [page, setPage] = useState(() => new Uint8Array(0))
  const [selected, setSelected] = useState(null)
  const [inspected, setInspected] = useState(null)
  const [signature, setSignature] = useState(null)
  const [gotoText, setGotoText] = useState('')
  const [query, setQuery] = useState('')
  const [queryKind, setQueryKind] = useState('text')
  const [match, setMatch] = useState(null)
  const [progress, setProgress] = useState(null)
  const [message, setMessage] = useState(null)
  const searchId = useRef(0)

  const encoded = useMemo(() => {
    try {
      return { bytes: encodeText(text, encoding), error: '' }
    } catch (e) {
      return { bytes: new Uint8Array(0), error: e instanceof HexError ? e.message : 'This text could not be encoded.' }
    }
  }, [text, encoding])
  const source = useMemo(() => (mode === 'file' ? (file ? fileSource(file) : null) : bytesSource(encoded.bytes)), [mode, file, encoded])
  const size = source ? source.size : 0
  const pageSize = bytesPerRow * ROWS_PER_PAGE
  const lastPageStart = size ? Math.floor((size - 1) / pageSize) * pageSize : 0
  const viewOptions = { bytesPerRow, uppercase, offsetBase: decimalOffsets ? 'dec' : 'hex', total: size }

  // A new file or new text starts at the top with nothing selected.
  useEffect(() => {
    searchId.current++
    setStart(0)
    setSelected(null)
    setMatch(null)
    setMessage(null)
    setProgress(null)
  }, [source])

  // Pages start on a page boundary, also after the row width changes.
  useEffect(() => {
    setStart(s => Math.floor(s / pageSize) * pageSize)
  }, [pageSize])

  useEffect(() => {
    if (!source || !size) {
      setPage(new Uint8Array(0))
      return undefined
    }
    let live = true
    source.read(start, Math.min(size, start + pageSize))
      .then(bytes => { if (live) setPage(bytes) })
      .catch(() => { if (live) setMessage({ severity: 'error', text: 'This file could not be read. It may have been moved or changed since you opened it.' }) })
    return () => { live = false }
  }, [source, size, start, pageSize])

  useEffect(() => {
    if (!source || source.kind !== 'file' || !size) {
      setSignature(null)
      return undefined
    }
    let live = true
    source.read(0, Math.min(size, 4096)).then(bytes => {
      if (live) setSignature(detectSignature(bytes) || (textShare(bytes) > 0.95 ? 'Looks like plain text' : 'Not recognised'))
    }).catch(() => {})
    return () => { live = false }
  }, [source, size])

  useEffect(() => {
    if (selected === null || !source) {
      setInspected(null)
      return undefined
    }
    let live = true
    source.read(selected, Math.min(size, selected + 8))
      .then(bytes => { if (live) setInspected({ offset: selected, rows: inspectBytes(bytes, 0) }) })
      .catch(() => {})
    return () => { live = false }
  }, [selected, source, size])

  const rows = useMemo(
    () => hexRows(page, start, viewOptions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, start, bytesPerRow, uppercase, decimalOffsets, size],
  )
  const fullWidth = hexColumnWidth(bytesPerRow)

  const select = offset => {
    if (!size) return
    const clamped = Math.max(0, Math.min(size - 1, offset))
    setSelected(clamped)
    setStart(Math.floor(clamped / pageSize) * pageSize)
  }

  const onKeyDown = e => {
    const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: bytesPerRow, ArrowUp: -bytesPerRow, PageDown: pageSize, PageUp: -pageSize }
    if (Object.hasOwn(moves, e.key)) {
      e.preventDefault()
      select(selected === null ? start : selected + moves[e.key])
    } else if (e.key === 'Home') {
      e.preventDefault()
      select(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      select(size - 1)
    }
  }

  const onClick = e => {
    const cell = e.target.closest ? e.target.closest('[data-offset]') : null
    if (cell) select(Number(cell.getAttribute('data-offset')))
  }

  const goTo = () => {
    try {
      const offset = parseOffset(gotoText)
      if (offset >= size) {
        setMessage({ severity: 'warning', text: `There are only ${size.toLocaleString('en-US')} bytes; the last offset is ${hexLabel(Math.max(0, size - 1))}.` })
        return
      }
      setMessage(null)
      select(offset)
    } catch (e) {
      setMessage({ severity: 'warning', text: e instanceof HexError ? e.message : 'That offset could not be read.' })
    }
  }

  const find = async direction => {
    if (!source || !size) return
    let needle
    try {
      needle = queryKind === 'hex' ? parseHexBytes(query) : encodeText(query, mode === 'text' ? encoding : 'utf8')
    } catch (e) {
      setMessage({ severity: 'warning', text: e instanceof HexError ? e.message : 'That search could not be read.' })
      return
    }
    if (!needle.length) {
      setMessage({ severity: 'warning', text: 'Type what to find first.' })
      return
    }
    const id = ++searchId.current
    setMessage(null)
    setProgress(0)
    const from = selected === null ? (direction > 0 ? 0 : size) : selected + (direction > 0 ? 1 : 0)
    let result = null
    try {
      result = await searchSource(source, needle, from, direction, {
        onProgress: p => { if (id === searchId.current) setProgress(p) },
        isCancelled: () => id !== searchId.current,
      })
    } catch {
      if (id === searchId.current) {
        setProgress(null)
        setMessage({ severity: 'error', text: 'The search stopped because the file could not be read.' })
      }
      return
    }
    if (id !== searchId.current) return
    setProgress(null)
    if (!result) {
      setMatch(null)
      setMessage({ severity: 'info', text: 'No match found.' })
      return
    }
    setMatch({ offset: result.offset, length: needle.length })
    select(result.offset)
    if (result.wrapped) setMessage({ severity: 'info', text: direction > 0 ? 'Reached the end and carried on from the start.' : 'Reached the start and carried on from the end.' })
  }

  const cancelSearch = () => {
    searchId.current++
    setProgress(null)
  }

  const downloadDump = async () => {
    if (!source) return
    try {
      const bytes = await source.read(0, Math.min(size, DUMP_LIMIT))
      const base = source.kind === 'file' ? source.name : 'text'
      downloadData(hexDumpText(bytes, 0, viewOptions), `${base}.hex.txt`, 'text/plain;charset=utf-8')
    } catch {
      setMessage({ severity: 'error', text: 'The dump could not be made because the file could not be read.' })
    }
  }

  const cellStyle = (offset, isText) => {
    if (offset === selected) return { background: '#34495e', color: '#ffffff', borderRadius: 2 }
    if (match && offset >= match.offset && offset < match.offset + match.length) return { background: '#fde68a' }
    if (isText) {
      const b = page[offset - start]
      if (!(b >= 0x20 && b <= 0x7e)) return { color: '#a3a3a3' }
    }
    return undefined
  }

  const pageCount = size ? Math.floor((size - 1) / pageSize) + 1 : 0
  const pageNumber = Math.floor(start / pageSize) + 1
  const pageEnd = Math.min(size, start + pageSize)
  const stats = [
    { label: 'Size', value: formatBytes(size), hint: `${size.toLocaleString('en-US')} bytes` },
    ...(source?.kind === 'file' ? [{ label: 'File type (from its first bytes)', value: signature || '…' }] : []),
    { label: 'This page', value: size ? `${hexLabel(start)} – ${hexLabel(pageEnd - 1)}` : '—' },
    { label: 'Selected byte', value: selected === null ? 'none' : `${hexLabel(selected)} (${selected.toLocaleString('en-US')})` },
  ]

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Tabs value={mode} onChange={(_, value) => setMode(value)} aria-label="What to look at">
          <Tab value="file" label="Open a file" sx={{ textTransform: 'none' }} />
          <Tab value="text" label="Type text" sx={{ textTransform: 'none' }} />
        </Tabs>

        {mode === 'file' && !file && <UploadZone onFiles={files => files[0] && setFile(files[0])} label="Drop any file here or click to browse" />}
        {mode === 'file' && file && <FilePreview file={file} onRemove={() => setFile(null)} />}
        {mode === 'text' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <TextField
              label="Text"
              value={text}
              onChange={e => setText(e.target.value)}
              multiline
              minRows={3}
              maxRows={10}
              fullWidth
              slotProps={{ htmlInput: { spellCheck: false } }}
            />
            <TextField select size="small" label="Encoding" value={encoding} onChange={e => setEncoding(e.target.value)} sx={{ maxWidth: 280 }}>
              {ENCODINGS.map(enc => <MenuItem key={enc.value} value={enc.value}>{enc.label}</MenuItem>)}
            </TextField>
            {encoded.error && <Alert severity="warning" variant="outlined">{encoded.error}</Alert>}
          </Box>
        )}

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
          <TextField select size="small" label="Bytes per row" value={bytesPerRow} onChange={e => setBytesPerRow(Number(e.target.value))} sx={{ minWidth: 140 }}>
            {[8, 16, 32].map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}
          </TextField>
          <FormControlLabel control={<Switch checked={uppercase} onChange={e => setUppercase(e.target.checked)} />} label={<Typography variant="body2">Capital hex letters</Typography>} />
          <FormControlLabel control={<Switch checked={decimalOffsets} onChange={e => setDecimalOffsets(e.target.checked)} />} label={<Typography variant="body2">Decimal offsets</Typography>} />
        </Box>
      </Paper>

      {message && <Alert severity={message.severity} variant="outlined" onClose={() => setMessage(null)}>{message.text}</Alert>}

      {/* While the text cannot be encoded, the warning above says why there are no bytes. */}
      {source && size === 0 && !(mode === 'text' && encoded.error) && (
        <Typography variant="body2" color="text.secondary">{mode === 'file' ? 'This file is empty: it has 0 bytes.' : 'Type some text to see its bytes.'}</Typography>
      )}

      {source && size > 0 && (
        <>
          <StatGrid stats={stats} color="#34495e" />

          <Paper variant="outlined" sx={panelSx}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
              <Tooltip title="First page"><span><IconButton aria-label="First page" disabled={start === 0} onClick={() => setStart(0)}><FirstPageIcon /></IconButton></span></Tooltip>
              <Tooltip title="Previous page"><span><IconButton aria-label="Previous page" disabled={start === 0} onClick={() => setStart(s => Math.max(0, s - pageSize))}><NavigateBeforeIcon /></IconButton></span></Tooltip>
              <Typography variant="body2" sx={{ minWidth: 110, textAlign: 'center' }}>Page {pageNumber.toLocaleString('en-US')} of {pageCount.toLocaleString('en-US')}</Typography>
              <Tooltip title="Next page"><span><IconButton aria-label="Next page" disabled={start >= lastPageStart} onClick={() => setStart(s => Math.min(lastPageStart, s + pageSize))}><NavigateNextIcon /></IconButton></span></Tooltip>
              <Tooltip title="Last page"><span><IconButton aria-label="Last page" disabled={start >= lastPageStart} onClick={() => setStart(lastPageStart)}><LastPageIcon /></IconButton></span></Tooltip>
              <Box sx={{ display: 'flex', gap: 1, ml: { sm: 'auto' } }}>
                <TextField
                  size="small"
                  label="Go to offset"
                  placeholder="0x1000 or 4096"
                  value={gotoText}
                  onChange={e => setGotoText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') goTo() }}
                  sx={{ width: 170 }}
                />
                <Button variant="outlined" size="small" onClick={goTo} sx={{ textTransform: 'none' }}>Go</Button>
              </Box>
            </Box>

            <Box
              role="region"
              tabIndex={0}
              aria-label="Bytes. Click a byte, or use the arrow keys, Page Up and Page Down to move the selection."
              onKeyDown={onKeyDown}
              onClick={onClick}
              sx={{
                fontFamily: MONO, fontSize: { xs: '0.72rem', sm: '0.8rem' }, lineHeight: 1.7, overflowX: 'auto', p: 1.5, borderRadius: 2,
                border: '1px solid #e5e7eb', bgcolor: '#fafafa', cursor: 'default', userSelect: 'text', outline: 'none',
                '&:focus-visible': { boxShadow: '0 0 0 2px #34495e' },
              }}
            >
              {rows.map(row => (
                <div key={row.offset} style={{ whiteSpace: 'pre' }}>
                  <span style={{ color: '#94a3b8' }}>{row.offsetText}</span>
                  {'  '}
                  {row.hex.map((h, i) => (
                    <React.Fragment key={i}>
                      {i > 0 ? (i % 8 === 0 ? '  ' : ' ') : null}
                      <span data-offset={row.offset + i} style={cellStyle(row.offset + i, false)}>{h}</span>
                    </React.Fragment>
                  ))}
                  {' '.repeat(fullWidth - hexColumnWidth(row.hex.length))}
                  {'  '}
                  <span style={{ color: '#cbd5e1' }}>|</span>
                  {Array.from(row.ascii).map((ch, i) => (
                    <span key={i} data-offset={row.offset + i} style={cellStyle(row.offset + i, true)}>{ch}</span>
                  ))}
                  <span style={{ color: '#cbd5e1' }}>|</span>
                </div>
              ))}
            </Box>

            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              <CopyButton text={hexDumpText(page, start, viewOptions)} label="Copy this page" />
              <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={downloadDump} sx={{ textTransform: 'none' }}>
                {size > DUMP_LIMIT ? 'Download dump (first 1 MB)' : 'Download dump'}
              </Button>
            </Box>
          </Paper>

          <Paper variant="outlined" sx={panelSx}>
            <Typography variant="subtitle2" fontWeight={700}>Find</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
              <TextField
                size="small"
                label={queryKind === 'hex' ? 'Hex bytes' : 'Text'}
                placeholder={queryKind === 'hex' ? 'DE AD BE EF' : 'Text to find'}
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') find(e.shiftKey ? -1 : 1) }}
                sx={{ flex: '1 1 200px' }}
                slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: queryKind === 'hex' ? MONO : undefined } } }}
              />
              <TextField select size="small" label="Search for" value={queryKind} onChange={e => setQueryKind(e.target.value)} sx={{ minWidth: 130 }}>
                <MenuItem value="text">Text</MenuItem>
                <MenuItem value="hex">Hex bytes</MenuItem>
              </TextField>
              <Button variant="contained" size="small" disabled={progress !== null} onClick={() => find(1)} sx={{ textTransform: 'none', bgcolor: '#34495e', '&:hover': { bgcolor: '#2c3e50' } }}>Find next</Button>
              <Button variant="outlined" size="small" disabled={progress !== null} onClick={() => find(-1)} sx={{ textTransform: 'none' }}>Find previous</Button>
            </Box>
            {progress !== null && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <LinearProgress variant="determinate" value={Math.round(progress * 100)} sx={{ flex: 1, height: 6, borderRadius: 3 }} aria-label="Search progress" />
                <Button size="small" color="inherit" onClick={cancelSearch} sx={{ textTransform: 'none' }}>Stop</Button>
              </Box>
            )}
            <Typography variant="caption" color="text.secondary">
              {mode === 'text' ? 'Text is searched in the encoding chosen above.' : 'Text is searched as UTF-8.'} Press Enter to find the next match, Shift+Enter for the previous one.
            </Typography>
          </Paper>

          <Paper variant="outlined" sx={panelSx} aria-live="polite">
            <Typography variant="subtitle2" fontWeight={700}>
              {inspected ? `Byte at ${hexLabel(inspected.offset)} (${inspected.offset.toLocaleString('en-US')}) read as` : 'Data inspector'}
            </Typography>
            {inspected
              ? <ResultTable table={{ columns: ['Read as', 'Value'], rows: inspected.rows.map(r => [r.label, r.value]) }} />
              : <Typography variant="body2" color="text.secondary">Click a byte to see it as numbers, characters and multi-byte values.</Typography>}
          </Paper>
        </>
      )}
    </Box>
  )
}
