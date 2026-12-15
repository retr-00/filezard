// Compare PDFs: the text changes between two versions (word by word, with page numbers), and
// a page-by-page picture comparison that marks every changed pixel. The logic is in
// src/specs/pdf/pdf-convert-compare.js. Nothing is uploaded.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Paper, Box, Button, IconButton, Typography, Alert, TextField, MenuItem, FormControlLabel, Switch, CircularProgress, ToggleButtonGroup, ToggleButton, LinearProgress } from '@mui/material'
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore'
import NavigateNextIcon from '@mui/icons-material/NavigateNext'
import SwapVertIcon from '@mui/icons-material/SwapVert'
import UploadZone, { FilePreview } from '../../../components/UploadZone'
import { StatGrid, panelSx } from '../../shells/common'
import { openWithPdfjs, PdfReadError, plainMessage } from '../../../specs/pdf/pdf-convert-engines.js'
import { itemsToLines } from '../../../specs/pdf/pdf-convert-text.js'
import { textUnits, compareTexts, diffPixels, changedLabel } from '../../../specs/pdf/pdf-convert-compare.js'
import { percent } from '../../../specs/text/diff.js'
import { renderPage, safeScale, isCancelled } from './pdfCanvas.js'

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const MAX_ROWS = 2500
const ROW_BG = { same: 'transparent', removed: '#ffebe9', added: '#e6ffec' }
const MARK_BG = { removed: '#ffc1bc', added: '#abf2bc' }
const SIDES = ['Original PDF', 'Changed PDF']

async function pagesText(doc, onPage) {
  const pages = []
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent()
    pages.push({ number: n, lines: itemsToLines(content.items) })
    onPage?.(n)
  }
  return pages
}

/** Draws a page into a white canvas `width` CSS pixels wide (ratio for sharpness); returns the canvas. */
async function drawAtWidth(doc, n, width, ratio = 1) {
  const page = await doc.getPage(n)
  const one = page.getViewport({ scale: 1 })
  const scale = safeScale(one.width, one.height, (width / one.width) * ratio)
  const { canvas, done } = renderPage(page, { scale })
  await done
  return canvas
}

/** Two drawings on same-sized white canvases (the shorter one padded below), as image data. */
function sameSize(a, b) {
  const width = Math.max(a?.width || 0, b?.width || 0)
  const height = Math.max(a?.height || 0, b?.height || 0)
  const pad = source => {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    if (source) ctx.drawImage(source, 0, 0)
    return ctx.getImageData(0, 0, width, height)
  }
  return [pad(a), pad(b)]
}

function Slot({ index, file, error, onFile, onRemove }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
      <Typography variant="subtitle2" fontWeight={700}>{SIDES[index]}</Typography>
      {file
        ? <FilePreview file={file} onRemove={onRemove} />
        : <UploadZone accept=".pdf,application/pdf" onFiles={files => files[0] && onFile(files[0])} label={`Drop the ${index ? 'changed' : 'original'} PDF`} />}
      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
    </Box>
  )
}

function Mark({ type, children }) {
  return <Box component="span" sx={{ bgcolor: MARK_BG[type], borderRadius: '2px' }}>{children}</Box>
}

function TextChanges({ docs }) {
  const [by, setBy] = useState('paragraphs')
  const [ignoreCase, setIgnoreCase] = useState(false)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const runId = useRef(0)
  const run = async () => {
    const id = ++runId.current
    setBusy({ done: 0 })
    setError('')
    setResult(null)
    try {
      const total = docs[0].numPages + docs[1].numPages
      let done = 0
      const tick = () => { done++; if (done % 5 === 0 && id === runId.current) setBusy({ done, total }) }
      const [a, b] = [await pagesText(docs[0], tick), await pagesText(docs[1], tick)]
      if (id !== runId.current) return
      const ua = textUnits(a, by)
      const ub = textUnits(b, by)
      if (!ua.length && !ub.length) throw new PdfReadError('Neither PDF has text to compare (they may be scans). Use the picture comparison instead.')
      setResult(compareTexts(ua, ub, { ignoreCase, ignoreWhitespace: true }))
    } catch (e) {
      if (id === runId.current) setError(plainMessage(e, 'The texts could not be compared.'))
    } finally {
      if (id === runId.current) setBusy(null)
    }
  }
  // Swapped or replaced files, or other settings: an earlier result (or one still on its way) no longer applies.
  useEffect(() => { runId.current++; setResult(null); setBusy(null) }, [docs, by, ignoreCase])
  useEffect(() => () => { runId.current++ }, [])
  const rows = result?.rows || []
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
        <TextField select size="small" label="Compare" value={by} onChange={e => setBy(e.target.value)} sx={{ minWidth: 240 }}>
          <MenuItem value="paragraphs">Paragraphs (ignores line wrapping)</MenuItem>
          <MenuItem value="lines">Lines as they are on the page</MenuItem>
        </TextField>
        <FormControlLabel control={<Switch checked={ignoreCase} onChange={e => setIgnoreCase(e.target.checked)} />} label={<Typography variant="body2">Ignore capital letters</Typography>} />
        <Button variant="contained" disableElevation onClick={run} disabled={!!busy} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c0281f' } }}>
          {busy ? 'Comparing…' : 'Compare the text'}
        </Button>
      </Box>
      {busy && <LinearProgress variant={busy.total ? 'determinate' : 'indeterminate'} value={busy.total ? (busy.done / busy.total) * 100 : undefined} sx={{ height: 6, borderRadius: 3 }} />}
      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {result && (
        <>
          <StatGrid stats={[
            { label: 'Removed', value: result.stats.removed.toLocaleString('en-US'), hint: by === 'lines' ? 'lines' : 'paragraphs' },
            { label: 'Added', value: result.stats.added.toLocaleString('en-US'), hint: by === 'lines' ? 'lines' : 'paragraphs' },
            { label: 'Unchanged', value: result.stats.same.toLocaleString('en-US') },
            { label: 'Similarity', value: percent(result.stats.similarity) },
          ]} />
          {result.stats.identical
            ? <Alert severity="success" variant="outlined">The text is the same in both PDFs{ignoreCase ? ' (ignoring capital letters)' : ''}. Layout, pictures and colours can still differ: use the picture comparison to check.</Alert>
            : (
              <Alert severity="info" variant="outlined">
                Changes on {result.changedPages.old.length ? `page${result.changedPages.old.length === 1 ? '' : 's'} ${result.changedPages.old.join(', ')} of the original` : 'no page of the original'} and {result.changedPages.new.length ? `page${result.changedPages.new.length === 1 ? '' : 's'} ${result.changedPages.new.join(', ')} of the changed PDF` : 'no page of the changed PDF'}.
              </Alert>
            )}
          {!result.stats.identical && (
            <Paper variant="outlined" sx={{ borderRadius: 2, overflow: 'auto', maxHeight: 640 }}>
              {rows.slice(0, MAX_ROWS).map((row, i) => row.type === 'skip'
                ? <Typography key={i} variant="caption" color="text.secondary" sx={{ display: 'block', px: 1.5, py: 0.5, bgcolor: '#f6f8fa' }}>… {row.count.toLocaleString('en-US')} unchanged</Typography>
                : (
                  <Box key={i} sx={{ display: 'flex', gap: 1, px: 1, py: 0.25, bgcolor: ROW_BG[row.type], fontFamily: MONO, fontSize: '0.82rem', borderBottom: '1px solid #f0f0f0' }}>
                    <Box component="span" sx={{ color: 'text.secondary', flexShrink: 0, width: 64, textAlign: 'right' }} title="Page in the original / page in the changed PDF">
                      {row.oldPage ?? '–'}/{row.newPage ?? '–'}
                    </Box>
                    <Box component="span" aria-label={row.type === 'removed' ? 'Removed' : row.type === 'added' ? 'Added' : 'Unchanged'} sx={{ flexShrink: 0, width: 12, color: row.type === 'removed' ? '#cf222e' : row.type === 'added' ? '#1a7f37' : 'text.secondary' }}>
                      {row.type === 'removed' ? '−' : row.type === 'added' ? '+' : ' '}
                    </Box>
                    <Box component="span" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', minWidth: 0 }}>
                      {row.parts ? row.parts.map((p, k) => (p.changed ? <Mark key={k} type={row.type}>{p.value}</Mark> : <span key={k}>{p.value}</span>)) : row.text}
                    </Box>
                  </Box>
                ))}
              {rows.length > MAX_ROWS && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 1 }}>Only the first {MAX_ROWS.toLocaleString('en-US')} rows are shown.</Typography>}
            </Paper>
          )}
        </>
      )}
    </Box>
  )
}

function PictureChanges({ docs }) {
  const pages = Math.max(docs[0].numPages, docs[1].numPages)
  const holder = useRef(null)
  const canvases = [useRef(null), useRef(null), useRef(null)]
  const [width, setWidth] = useState(0)
  const [page, setPage] = useState(1)
  const [stat, setStat] = useState(null)
  const [busy, setBusy] = useState(false)
  const [scan, setScan] = useState(null) // { done, results: [{ page, ratio }] }
  const scanId = useRef(0)

  useEffect(() => {
    const el = holder.current
    if (!el) return undefined
    const measure = () => setWidth(el.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => () => { scanId.current++ }, [])

  const column = width ? Math.max(140, Math.floor((width - 32) / (width > 900 ? 3 : 1))) : 0

  useEffect(() => {
    if (!column) return undefined
    let cancelled = false
    setBusy(true)
    ;(async () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const [a, b] = await Promise.all(docs.map(doc => (page <= doc.numPages ? drawAtWidth(doc, page, column, ratio) : null)))
      if (cancelled) return
      const [da, db] = sameSize(a, b)
      const diff = diffPixels(da, db)
      const out = [da, db, new ImageData(diff.image, da.width, da.height)]
      out.forEach((data, i) => {
        const c = canvases[i].current
        if (!c) return
        c.width = data.width
        c.height = data.height
        c.getContext('2d').putImageData(data, 0, 0)
        c.style.width = `${Math.round(data.width / ratio)}px`
      })
      setStat({ ratio: diff.ratio, onlyIn: !a ? 'changed' : !b ? 'original' : null })
      if (a) a.width = 0
      if (b) b.width = 0
    })().catch(error => { if (!cancelled && !isCancelled(error)) setStat({ error: `Page ${page} could not be drawn.` }) }).finally(() => { if (!cancelled) setBusy(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, page, column])

  const scanAll = async () => {
    const id = ++scanId.current
    const results = []
    setScan({ done: 0, results })
    for (let n = 1; n <= pages; n++) {
      try {
        const [a, b] = await Promise.all(docs.map(doc => (n <= doc.numPages ? drawAtWidth(doc, n, 360) : null)))
        if (id !== scanId.current) return
        const [da, db] = sameSize(a, b)
        results.push({ page: n, ratio: diffPixels(da, db).ratio })
        if (a) a.width = 0
        if (b) b.width = 0
      } catch {
        results.push({ page: n, ratio: null })
      }
      setScan({ done: n, results: [...results] })
    }
  }

  const changedPages = scan ? scan.results.filter(r => r.ratio === null || r.ratio > 0) : []
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <IconButton size="small" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><NavigateBeforeIcon /></IconButton>
        <Typography variant="body2">Page {page} of {pages}</Typography>
        <IconButton size="small" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(p => p + 1)}><NavigateNextIcon /></IconButton>
        {busy && <CircularProgress size={16} />}
        {stat && !stat.error && (
          <Typography variant="body2" color={stat.ratio ? 'error' : 'success.main'} fontWeight={600}>
            {stat.onlyIn ? `This page is only in the ${stat.onlyIn} PDF` : stat.ratio ? `${changedLabel(stat.ratio)} of the page changed` : 'No visible change'}
          </Typography>
        )}
        <Button size="small" variant="outlined" onClick={scanAll} disabled={!!scan && scan.done < pages} sx={{ ml: 'auto', textTransform: 'none' }}>
          {scan && scan.done < pages ? `Checking page ${scan.done + 1} of ${pages}…` : 'Check every page'}
        </Button>
      </Box>
      {stat?.error && <Alert severity="error" variant="outlined">{stat.error}</Alert>}
      {scan && scan.done === pages && (
        <Alert severity={changedPages.length ? 'info' : 'success'} variant="outlined">
          {changedPages.length
            ? <>Pages with differences: {changedPages.map((r, i) => (
              <React.Fragment key={r.page}>
                {i > 0 && ', '}
                <Button size="small" onClick={() => setPage(r.page)} sx={{ minWidth: 0, p: 0, textTransform: 'none', verticalAlign: 'baseline' }}>{r.page}</Button>
                {r.ratio === null ? ' (not drawn)' : ` (${changedLabel(r.ratio)})`}
              </React.Fragment>
            ))}.</>
            : 'No visible difference on any page.'}
        </Alert>
      )}
      <Box ref={holder} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: width > 900 ? 'repeat(3, minmax(0, 1fr))' : '1fr' }, gap: 2 }}>
        {['Original', 'Changed', 'Differences (in red)'].map((label, i) => (
          <Box key={label} sx={{ minWidth: 0 }}>
            <Typography variant="caption" fontWeight={700} color="text.secondary">{label}</Typography>
            <Box sx={{ bgcolor: '#e9ecf1', borderRadius: 2, p: 1, overflow: 'auto' }}>
              <canvas ref={canvases[i]} role="img" aria-label={`${label}, page ${page}`} style={{ display: 'block', maxWidth: '100%', margin: '0 auto', background: '#fff' }} />
            </Box>
          </Box>
        ))}
      </Box>
      <Typography variant="caption" color="text.secondary">
        Pages are drawn at the same width and compared pixel by pixel; tiny differences in the soft edges of letters are ignored.
      </Typography>
    </Box>
  )
}

export default function ComparePdfTool() {
  const [files, setFiles] = useState([null, null])
  const [docs, setDocs] = useState([null, null])
  const [errors, setErrors] = useState(['', ''])
  const [mode, setMode] = useState('text')
  const current = useRef([null, null])
  const loads = useRef([0, 0])

  useEffect(() => () => { current.current.forEach(d => d?.destroy().catch(() => {})) }, [])

  const setAt = (setter, index, value) => setter(prev => prev.map((v, i) => (i === index ? value : v)))

  const open = useCallback(async (index, file) => {
    const id = ++loads.current[index]
    current.current[index]?.destroy().catch(() => {})
    current.current[index] = null
    setAt(setFiles, index, file)
    setAt(setDocs, index, null)
    setAt(setErrors, index, '')
    if (!file) return
    try {
      const doc = await openWithPdfjs(new Uint8Array(await file.arrayBuffer()))
      if (id !== loads.current[index]) { doc.destroy().catch(() => {}); return }
      current.current[index] = doc
      setAt(setDocs, index, doc)
    } catch (e) {
      if (id !== loads.current[index]) return
      setAt(setErrors, index, e?.reason === 'password' || e?.reason === 'wrong-password'
        ? 'This PDF needs a password. Unlock it with the Unlock PDF tool first, then compare the unlocked copy.'
        : plainMessage(e, 'This PDF could not be opened.'))
    }
  }, [])

  const swap = () => {
    setFiles(f => [f[1], f[0]])
    setDocs(d => [d[1], d[0]])
    setErrors(e => [e[1], e[0]])
    current.current = [current.current[1], current.current[0]]
    loads.current = [loads.current[1], loads.current[0]]
  }

  const ready = docs[0] && docs[1]
  // A swap while a file is still opening would hand its document to the other side (or drop it,
  // leaving "Opening…" for good), so it waits until both files are open or have failed.
  const opening = files.some((f, i) => f && !docs[i] && !errors[i])
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
          {[0, 1].map(i => <Slot key={i} index={i} file={files[i]} error={errors[i]} onFile={f => open(i, f)} onRemove={() => open(i, null)} />)}
        </Box>
        {files[0] && files[1] && (
          <Button size="small" startIcon={<SwapVertIcon />} onClick={swap} disabled={opening} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>Swap original and changed</Button>
        )}
        {files.some(Boolean) && !ready && !errors.some(Boolean) && files.every(Boolean) && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}><CircularProgress size={16} /><Typography variant="body2">Opening…</Typography></Box>
        )}
        <Typography variant="caption" color="text.secondary">Both files stay on your device. Nothing is uploaded.</Typography>
      </Paper>

      {ready && (
        <Paper variant="outlined" sx={panelSx}>
          <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, v) => v && setMode(v)} aria-label="What to compare">
            <ToggleButton value="text" sx={{ textTransform: 'none' }}>Text changes</ToggleButton>
            <ToggleButton value="pictures" sx={{ textTransform: 'none' }}>Picture comparison</ToggleButton>
          </ToggleButtonGroup>
          {mode === 'text' ? <TextChanges docs={docs} /> : <PictureChanges docs={docs} />}
        </Paper>
      )}
    </Box>
  )
}
