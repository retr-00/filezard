// Visual page organizer, used by three registry entries (props.mode):
//   organize  Organize PDF Pages: move, turn, copy, delete pages and add blank ones
//   reorder   Reorder PDF Pages: only the order changes
//   studio    PDF Page Studio: pages from several PDFs and pictures, combined into one PDF
// Pages are shown as pdf.js thumbnails that can be dragged, or moved with buttons (for touch
// screens and keyboards). The plan logic and the PDF building are pure and tested in
// src/specs/pdf/pdf-pages-plan.js; this file only holds the interface.
import React, { memo, useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Paper, Box, Typography, Button, IconButton, Checkbox, TextField, Alert, LinearProgress } from '@mui/material'
import {
  RotateCcw, RotateCw, Copy, Trash2, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Undo2, Redo2, ArrowDownUp,
  ListRestart, FilePlus2, Plus,
} from 'lucide-react'
import UploadZone, { DownloadButton } from '../../../components/UploadZone.jsx'
import { SpecNotes, downloadData, panelSx } from '../../shells/common.jsx'
import { getPdfjs, pdfjsAssetParams } from '../../../utils/pdfUtils.js'
import { loadPdf, pageFrame, stemOf, PdfToolError } from '../../../specs/pdf/pdf-pages-util.js'
import {
  itemsForSource, blankItem, moveItems, moveItemsTo, nudgeItem, rotateItems, removeItems, duplicateItems, insertItem,
  reverseItems, originalOrder, orderFromText, buildPlanPdf, planSummary, imagePageSize, jpegOrientation,
} from '../../../specs/pdf/pdf-pages-plan.js'
import { pageThumbnail, closeSource } from './thumbnails.js'

const ACCENT = '#e5322d'
const THUMB = 132
const PDF_TYPES = '.pdf,application/pdf'
const IMAGE_TYPES = '.png,.jpg,.jpeg,.webp,.gif,.bmp,image/png,image/jpeg,image/webp,image/gif,image/bmp'

const MODES = {
  organize: {
    accept: PDF_TYPES, multiple: false, add: false, edit: true, suffix: 'organized',
    drop: 'Drop a PDF to organize its pages',
    intro: 'Drag pages to move them, or use the arrows under each page. Tick pages to turn, copy, move or delete several at once.',
  },
  reorder: {
    accept: PDF_TYPES, multiple: false, add: false, edit: false, suffix: 'reordered',
    drop: 'Drop a PDF to reorder its pages',
    intro: 'Drag pages into the order you want, use the arrows under each page, or type the new order below.',
  },
  studio: {
    accept: `${PDF_TYPES},${IMAGE_TYPES}`, multiple: true, add: true, edit: true, suffix: 'combined',
    drop: 'Drop PDFs and pictures to combine',
    intro: 'Every page of every file appears below. Drag them into order, tick pages to turn, copy or delete them, and add more files at any time.',
  },
}

const NOTES = [
  'Nothing is uploaded: the pages are drawn and saved in your browser.',
  'The new PDF keeps the bookmarks, links and form fields of the first PDF’s pages; pages you delete are removed from the file for good.',
]

const isPdf = file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')
const isImage = file => /^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name || '')

async function openPdfSource(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  // pdf-lib opens it first, so encrypted or damaged files are reported in plain words.
  const doc = await loadPdf(bytes, file.name)
  const sizes = doc.getPages().map((page) => {
    const frame = pageFrame(page)
    return [frame.displayWidth, frame.displayHeight]
  })
  const pdfjs = await getPdfjs()
  // pdf.js may take over the buffer it is given, so it gets a copy.
  const jsDoc = await pdfjs.getDocument({ ...pdfjsAssetParams(), data: bytes.slice() }).promise
  return { kind: 'pdf', name: file.name, bytes, pageCount: sizes.length, sizes, jsDoc }
}

async function openImageSource(file) {
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new PdfToolError(`The picture “${file.name}” could not be read.`)
  }
  const type = file.type || (/\.png$/i.test(file.name) ? 'image/png' : /\.jpe?g$/i.test(file.name) ? 'image/jpeg' : '')
  let bytes = type === 'image/png' || type === 'image/jpeg' ? new Uint8Array(await file.arrayBuffer()) : null
  let pdfType = type
  // A photo turned by its EXIF orientation is shown turned here, but a PDF would show it as
  // stored, so it is redrawn upright. WebP, GIF and BMP are not PDF image formats: they become PNG.
  const turned = type === 'image/jpeg' && jpegOrientation(bytes) !== 1
  if (!bytes || turned) {
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    canvas.getContext('2d').drawImage(img, 0, 0)
    pdfType = turned ? 'image/jpeg' : 'image/png'
    const blob = await new Promise(resolve => canvas.toBlob(resolve, pdfType, 0.92))
    canvas.width = 0
    canvas.height = 0
    if (!blob) {
      URL.revokeObjectURL(url)
      throw new PdfToolError(`The picture “${file.name}” could not be converted.`)
    }
    bytes = new Uint8Array(await blob.arrayBuffer())
  }
  return { kind: 'image', name: file.name, bytes, type: pdfType, url, pageCount: 1, sizes: [imagePageSize(img.naturalWidth, img.naturalHeight)] }
}

// ── Plan state with undo ───────────────────────────────────────────────────

const EMPTY_PLAN = { items: [], past: [], future: [] }

function planReducer(state, action) {
  const { items, past, future } = state
  const apply = next => (next === items ? state : { items: next, past: [...past.slice(-49), items], future: [] })
  switch (action.type) {
    case 'add': return apply([...items, ...action.items])
    case 'move': return apply(moveItems(items, action.ids, action.to))
    case 'moveTo': return apply(moveItemsTo(items, action.ids, action.index))
    case 'nudge': return apply(nudgeItem(items, action.id, action.delta))
    case 'rotate': return apply(rotateItems(items, action.ids, action.delta))
    case 'remove': return apply(removeItems(items, action.ids))
    case 'duplicate': return apply(duplicateItems(items, action.ids))
    case 'insert': return apply(insertItem(items, action.item, action.at))
    case 'reverse': return apply(reverseItems(items, action.ids))
    case 'original': return apply(originalOrder(items))
    case 'set': return apply(action.items)
    case 'undo': return past.length ? { items: past[past.length - 1], past: past.slice(0, -1), future: [items, ...future] } : state
    case 'redo': return future.length ? { items: future[0], past: [...past, items], future: future.slice(1) } : state
    case 'reset': return EMPTY_PLAN
    default: return state
  }
}

/** Size of a card's page as shown [width, height], including the turn the user gave it. */
function shownSize(item, sources) {
  const [w, h] = item.blank ? [item.width, item.height] : (sources[item.source]?.sizes?.[item.page] || [595, 842])
  return (item.rotate || 0) % 180 ? [h, w] : [w, h]
}

// ── Cards ──────────────────────────────────────────────────────────────────

function Thumb({ item, source }) {
  const box = useRef(null)
  const [near, setNear] = useState(false)
  const [url, setUrl] = useState(null)
  const isPdfPage = !item.blank && source?.kind === 'pdf'

  useEffect(() => {
    if (!isPdfPage) return undefined
    const el = box.current
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return undefined }
    const io = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) { setNear(true); io.disconnect() }
    }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [isPdfPage])

  useEffect(() => {
    if (!near || !isPdfPage) return undefined
    let alive = true
    pageThumbnail(source, item.page).then(u => { if (alive && u) setUrl(u) }, () => {})
    return () => { alive = false }
  }, [near, isPdfPage, source, item.page])

  const [w, h] = item.blank ? [item.width, item.height] : (source?.sizes?.[item.page] || [3, 4])
  const fit = THUMB - 12
  const scale = fit / Math.max(w, h, 1)
  const picture = !item.blank && source?.kind === 'image' ? source.url : url
  const turn = { transform: `rotate(${item.rotate || 0}deg)`, transition: 'transform 0.15s' }
  return (
    <Box ref={box} sx={{ height: THUMB, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: '#f3f4f6', borderRadius: 1.5, overflow: 'hidden' }}>
      {picture ? (
        <img src={picture} alt="" draggable={false} style={{ display: 'block', maxWidth: fit, maxHeight: fit, background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.2)', ...turn }} />
      ) : (
        <Box sx={{ width: w * scale, height: h * scale, bgcolor: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', ...turn }}>
          {item.blank && <Typography variant="caption" color="text.disabled">Blank page</Typography>}
        </Box>
      )}
    </Box>
  )
}

const smallButton = { p: 0.375, borderRadius: 1 }

const PageCard = memo(function PageCard({
  item, index, count, source, caption, selected, dropSide, edit, dispatch, onToggle, onDragStart, onDragOver, onDrop, onDragEnd,
}) {
  const n = index + 1
  return (
    <Paper
      variant="outlined"
      draggable
      onDragStart={e => onDragStart(e, item.id)}
      onDragOver={e => onDragOver(e, index)}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      sx={{
        position: 'relative', p: 1, borderRadius: 2, cursor: 'grab', minWidth: 0,
        borderColor: selected ? ACCENT : 'divider', boxShadow: selected ? `0 0 0 1px ${ACCENT}` : 'none',
        bgcolor: selected ? '#fff7f7' : '#fff',
        '&::before': dropSide ? {
          content: '""', position: 'absolute', top: 6, bottom: 6, width: 4, borderRadius: 2, bgcolor: ACCENT,
          [dropSide === 'before' ? 'left' : 'right']: -9,
        } : undefined,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
        <Checkbox
          size="small" checked={selected} onClick={e => onToggle(item.id, e.shiftKey)}
          slotProps={{ input: { 'aria-label': `Select page ${n}` } }} sx={{ p: 0.25 }}
        />
        <Typography variant="body2" fontWeight={700}>{n}</Typography>
      </Box>
      <Box onClick={e => onToggle(item.id, e.shiftKey)}>
        <Thumb item={item} source={source} />
      </Box>
      <Typography variant="caption" color="text.secondary" noWrap title={caption} sx={{ display: 'block', mt: 0.5, textAlign: 'center' }}>{caption}</Typography>
      <Box sx={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 0.25, mt: 0.25 }}>
        <IconButton size="small" sx={smallButton} title="Move earlier" aria-label={`Move page ${n} earlier`} disabled={index === 0} onClick={() => dispatch({ type: 'nudge', id: item.id, delta: -1 })}><ChevronLeft size={16} /></IconButton>
        {edit && (
          <>
            <IconButton size="small" sx={smallButton} title="Turn left" aria-label={`Turn page ${n} left`} onClick={() => dispatch({ type: 'rotate', ids: [item.id], delta: -90 })}><RotateCcw size={16} /></IconButton>
            <IconButton size="small" sx={smallButton} title="Turn right" aria-label={`Turn page ${n} right`} onClick={() => dispatch({ type: 'rotate', ids: [item.id], delta: 90 })}><RotateCw size={16} /></IconButton>
            <IconButton size="small" sx={smallButton} title="Copy" aria-label={`Copy page ${n}`} onClick={() => dispatch({ type: 'duplicate', ids: [item.id] })}><Copy size={16} /></IconButton>
            <IconButton size="small" sx={smallButton} title="Delete" aria-label={`Delete page ${n}`} onClick={() => dispatch({ type: 'remove', ids: [item.id] })}><Trash2 size={16} /></IconButton>
          </>
        )}
        <IconButton size="small" sx={smallButton} title="Move later" aria-label={`Move page ${n} later`} disabled={index === count - 1} onClick={() => dispatch({ type: 'nudge', id: item.id, delta: 1 })}><ChevronRight size={16} /></IconButton>
      </Box>
    </Paper>
  )
})

// ── The tool ───────────────────────────────────────────────────────────────

export default function PdfOrganizerTool({ mode = 'organize' }) {
  const config = MODES[mode] || MODES.organize
  const [sources, setSources] = useState([])
  const [plan, dispatch] = useReducer(planReducer, EMPTY_PLAN)
  const { items } = plan
  const [selected, setSelected] = useState(() => new Set())
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [orderText, setOrderText] = useState('')
  const [position, setPosition] = useState('')
  const [dropAt, setDropAt] = useState(null)

  // Refs give stable drag and selection handlers the latest state.
  const itemsRef = useRef(items)
  const selectedRef = useRef(selected)
  const sourcesRef = useRef(sources)
  const dragIds = useRef(null)
  const dropAtRef = useRef(null)
  const lastClicked = useRef(null)
  itemsRef.current = items
  selectedRef.current = selected
  sourcesRef.current = sources

  useEffect(() => () => sourcesRef.current.forEach(closeSource), [])

  // Selection follows the plan: cards that no longer exist are not selected.
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev
      const ids = new Set(items.map(it => it.id))
      const next = new Set([...prev].filter(id => ids.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [items])

  const selectedIds = items.filter(it => selected.has(it.id)).map(it => it.id)
  const hasSelection = selectedIds.length > 0

  const addFiles = async (list) => {
    const files = Array.from(list || [])
    if (!files.length) return
    setError('')
    setNotice('')
    const accepted = config.multiple ? files : files.slice(0, 1)
    const added = []
    const problems = []
    for (const [n, file] of accepted.entries()) {
      setBusy({ label: `Opening ${file.name}`, fraction: n / accepted.length })
      try {
        if (isPdf(file)) added.push(await openPdfSource(file))
        else if (config.add && isImage(file)) added.push(await openImageSource(file))
        else problems.push(`“${file.name}” is not a ${config.add ? 'PDF or a picture (PNG, JPG, WebP, GIF or BMP)' : 'PDF'}.`)
      } catch (e) {
        problems.push(e instanceof PdfToolError ? e.message : `“${file.name}” could not be opened. It may be damaged.`)
      }
    }
    setBusy(null)
    if (files.length > accepted.length) problems.push('Only the first file was used. To combine several files, use PDF Page Studio.')
    if (problems.length) setError(problems.join(' '))
    if (!added.length) return
    const start = sourcesRef.current.length
    setSources(prev => [...prev, ...added])
    dispatch({ type: 'add', items: added.flatMap((source, k) => itemsForSource(start + k, source.pageCount)) })
  }

  const startOver = () => {
    sources.forEach(closeSource)
    setSources([])
    dispatch({ type: 'reset' })
    setSelected(new Set())
    setError('')
    setNotice('')
    setOrderText('')
    setPosition('')
  }

  // ── Selection ──
  const onToggle = useCallback((id, shift) => {
    const list = itemsRef.current
    const index = list.findIndex(it => it.id === id)
    const from = shift && lastClicked.current !== null ? list.findIndex(it => it.id === lastClicked.current) : -1
    lastClicked.current = id
    setSelected((prev) => {
      const next = new Set(prev)
      if (from >= 0 && index >= 0) {
        const [a, b] = from < index ? [from, index] : [index, from]
        for (let i = a; i <= b; i++) next.add(list[i].id)
        return next
      }
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // ── Dragging cards ──
  const onDragStart = useCallback((e, id) => {
    const chosen = selectedRef.current
    dragIds.current = chosen.has(id) ? itemsRef.current.filter(it => chosen.has(it.id)).map(it => it.id) : [id]
    e.dataTransfer.effectAllowed = 'move'
    try { e.dataTransfer.setData('text/plain', id) } catch { /* some browsers refuse; dragging still works */ }
  }, [])

  const onDragOver = useCallback((e, index) => {
    if (!dragIds.current) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const at = index + (e.clientX > rect.left + rect.width / 2 ? 1 : 0)
    dropAtRef.current = at
    setDropAt(prev => (prev === at ? prev : at))
  }, [])

  const finishDrag = useCallback(() => {
    dragIds.current = null
    dropAtRef.current = null
    setDropAt(null)
  }, [])

  const onDrop = useCallback((e) => {
    if (!dragIds.current) return
    e.preventDefault()
    e.stopPropagation()
    if (dropAtRef.current !== null) dispatch({ type: 'move', ids: dragIds.current, to: dropAtRef.current })
    finishDrag()
  }, [finishDrag])

  // A card dropped in a gap between cards goes to the last position shown. Pictures and PDFs
  // dropped from outside onto the grid are added (studio only).
  const onGridDragOver = (e) => {
    if (dragIds.current) { e.preventDefault(); return }
    if (!config.add || !Array.from(e.dataTransfer?.types || []).includes('Files')) return
    e.preventDefault()
  }
  const onGridDrop = (e) => {
    if (dragIds.current) { onDrop(e); return }
    if (!config.add || !e.dataTransfer?.files?.length) return
    e.preventDefault()
    addFiles(e.dataTransfer.files)
  }

  // ── Toolbar actions ──
  const insertBlank = () => {
    const last = items.reduce((at, it, i) => (selected.has(it.id) ? i : at), items.length - 1)
    const reference = items[last]
    dispatch({ type: 'insert', item: blankItem(reference ? shownSize(reference, sources) : undefined), at: last + 1 })
  }

  const applyOrder = () => {
    const result = orderFromText(items, orderText)
    if (result.error) { setError(result.error); return }
    setError('')
    dispatch({ type: 'set', items: result.items })
    setNotice(result.left === 1 ? 'The page you did not list stays at the end.' : result.left ? `The ${result.left} pages you did not list stay at the end, in their old order.` : '')
  }

  const moveToPosition = () => {
    const n = Number(position)
    if (!Number.isInteger(n) || n < 1 || n > items.length) { setError(`Enter a position from 1 to ${items.length}.`); return }
    setError('')
    dispatch({ type: 'moveTo', ids: selectedIds, index: n - 1 })
  }

  const firstName = sources.find(s => s.kind === 'pdf')?.name || sources[0]?.name || 'document.pdf'
  const outputName = `${stemOf(firstName.replace(/\.[a-z0-9]+$/i, ''))}-${config.suffix}.pdf`

  const save = async () => {
    setError('')
    setNotice('')
    setBusy({ label: 'Building the PDF', fraction: 0 })
    try {
      const data = await buildPlanPdf(sources, items, { progress: (fraction, label) => setBusy({ label, fraction }) })
      downloadData(data, outputName, 'application/pdf')
      setNotice(`Saved ${planSummary(items, sources)} as ${outputName}.`)
    } catch (e) {
      setError(e instanceof PdfToolError ? e.message : 'The PDF could not be saved. A file may be damaged or use features this tool does not support.')
    } finally {
      setBusy(null)
    }
  }

  // ── Rendering ──
  if (!sources.length) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {busy ? (
          <Box>
            <Typography variant="caption" color="text.secondary">{busy.label}</Typography>
            <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
          </Box>
        ) : (
          <UploadZone accept={config.accept} multiple={config.multiple} onFiles={addFiles} label={config.drop} />
        )}
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        <SpecNotes notes={NOTES} />
      </Box>
    )
  }

  const captionFor = (item) => {
    if (item.blank) return 'Blank page'
    const source = sources[item.source]
    if (source?.kind === 'image') return source.name
    return sources.length > 1 ? `${source?.name} · p. ${item.page + 1}` : `Page ${item.page + 1} of the original`
  }
  const disabled = !!busy

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" fontWeight={700} noWrap title={sources.map(s => s.name).join(', ')}>
              {sources.length === 1 ? sources[0].name : `${sources.length} files`}
            </Typography>
            <Typography variant="caption" color="text.secondary">{planSummary(items, sources)}</Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {config.add && (
              <Button component="label" size="small" variant="outlined" startIcon={<Plus size={16} />} disabled={disabled} sx={{ textTransform: 'none' }}>
                Add files
                <input hidden type="file" accept={config.accept} multiple onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
              </Button>
            )}
            <Button size="small" color="inherit" onClick={startOver} disabled={disabled} sx={{ textTransform: 'none' }}>Start over</Button>
          </Box>
        </Box>

        <Typography variant="body2" color="text.secondary">{config.intro}</Typography>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button size="small" variant="outlined" color="inherit" onClick={() => setSelected(new Set(items.map(it => it.id)))} disabled={disabled || !items.length} sx={{ textTransform: 'none' }}>Select all</Button>
          <Button size="small" variant="outlined" color="inherit" onClick={() => setSelected(new Set())} disabled={disabled || !hasSelection} sx={{ textTransform: 'none' }}>Clear selection</Button>
          <Typography variant="caption" color="text.secondary">
            {hasSelection ? `${selectedIds.length} selected` : 'Tick pages (Shift-click for a range) to act on several at once.'}
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {config.edit && (
            <>
              <Button size="small" variant="outlined" startIcon={<RotateCcw size={16} />} disabled={disabled || !hasSelection} onClick={() => dispatch({ type: 'rotate', ids: selectedIds, delta: -90 })} sx={{ textTransform: 'none' }}>Turn left</Button>
              <Button size="small" variant="outlined" startIcon={<RotateCw size={16} />} disabled={disabled || !hasSelection} onClick={() => dispatch({ type: 'rotate', ids: selectedIds, delta: 90 })} sx={{ textTransform: 'none' }}>Turn right</Button>
              <Button size="small" variant="outlined" startIcon={<Copy size={16} />} disabled={disabled || !hasSelection} onClick={() => dispatch({ type: 'duplicate', ids: selectedIds })} sx={{ textTransform: 'none' }}>Copy</Button>
              <Button size="small" variant="outlined" color="error" startIcon={<Trash2 size={16} />} disabled={disabled || !hasSelection} onClick={() => dispatch({ type: 'remove', ids: selectedIds })} sx={{ textTransform: 'none' }}>Delete</Button>
            </>
          )}
          <Button size="small" variant="outlined" startIcon={<ChevronsLeft size={16} />} disabled={disabled || !hasSelection} onClick={() => dispatch({ type: 'moveTo', ids: selectedIds, index: 0 })} sx={{ textTransform: 'none' }}>Move to start</Button>
          <Button size="small" variant="outlined" startIcon={<ChevronsRight size={16} />} disabled={disabled || !hasSelection} onClick={() => dispatch({ type: 'moveTo', ids: selectedIds, index: Infinity })} sx={{ textTransform: 'none' }}>Move to end</Button>
          <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
            <TextField
              size="small" type="number" label="To position" value={position} onChange={e => setPosition(e.target.value)} disabled={disabled || !hasSelection}
              slotProps={{ htmlInput: { min: 1, max: items.length, step: 1 } }} sx={{ width: 120 }}
            />
            <Button size="small" variant="outlined" disabled={disabled || !hasSelection || position === ''} onClick={moveToPosition} sx={{ textTransform: 'none' }}>Move</Button>
          </Box>
        </Box>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" variant="outlined" color="inherit" startIcon={<ArrowDownUp size={16} />} disabled={disabled || items.length < 2} onClick={() => dispatch({ type: 'reverse', ids: selectedIds })} sx={{ textTransform: 'none' }}>
            {selectedIds.length > 1 ? 'Reverse selected' : 'Reverse all'}
          </Button>
          <Button size="small" variant="outlined" color="inherit" startIcon={<ListRestart size={16} />} disabled={disabled || items.length < 2} onClick={() => dispatch({ type: 'original', ids: [] })} sx={{ textTransform: 'none' }}>Original order</Button>
          {config.edit && (
            <Button size="small" variant="outlined" color="inherit" startIcon={<FilePlus2 size={16} />} disabled={disabled} onClick={insertBlank} sx={{ textTransform: 'none' }}>
              {hasSelection ? 'Blank page after selection' : 'Blank page at the end'}
            </Button>
          )}
          <Button size="small" variant="outlined" color="inherit" startIcon={<Undo2 size={16} />} disabled={disabled || !plan.past.length} onClick={() => dispatch({ type: 'undo' })} sx={{ textTransform: 'none' }}>Undo</Button>
          <Button size="small" variant="outlined" color="inherit" startIcon={<Redo2 size={16} />} disabled={disabled || !plan.future.length} onClick={() => dispatch({ type: 'redo' })} sx={{ textTransform: 'none' }}>Redo</Button>
        </Box>

        <Box component="form" onSubmit={(e) => { e.preventDefault(); applyOrder() }} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <TextField
            size="small" label="Type a new order" placeholder="e.g. 3, 1, 2, 4-10" value={orderText} onChange={e => setOrderText(e.target.value)} disabled={disabled}
            helperText="Positions as they are now. Pages you leave out go to the end." sx={{ flex: '1 1 240px' }}
          />
          <Button type="submit" size="small" variant="outlined" disabled={disabled || !orderText.trim()} sx={{ textTransform: 'none', mt: 0.5 }}>Apply order</Button>
        </Box>
      </Paper>

      {error && <Alert severity="error" variant="outlined" onClose={() => setError('')}>{error}</Alert>}
      {notice && <Alert severity="info" variant="outlined" onClose={() => setNotice('')}>{notice}</Alert>}

      {items.length ? (
        <Box
          onDragOver={onGridDragOver}
          onDrop={onGridDrop}
          sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 2, opacity: busy ? 0.6 : 1, pointerEvents: busy ? 'none' : 'auto' }}
        >
          {items.map((item, index) => (
            <PageCard
              key={item.id}
              item={item}
              index={index}
              count={items.length}
              source={item.blank ? null : sources[item.source]}
              caption={captionFor(item)}
              selected={selected.has(item.id)}
              dropSide={dropAt === index ? 'before' : dropAt === items.length && index === items.length - 1 ? 'after' : null}
              edit={config.edit}
              dispatch={dispatch}
              onToggle={onToggle}
              onDragStart={onDragStart}
              onDragOver={onDragOver}
              onDrop={onDrop}
              onDragEnd={finishDrag}
            />
          ))}
        </Box>
      ) : (
        <Alert severity="info" variant="outlined">
          Every page has been deleted. Use Undo to bring pages back{config.add ? ', or add more files' : ''}.
        </Alert>
      )}

      <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
        {busy && (
          <Box>
            <Typography variant="caption" color="text.secondary">{busy.label}</Typography>
            <LinearProgress variant="determinate" value={Math.round(Math.min(1, Math.max(0, busy.fraction || 0)) * 100)} sx={{ height: 6, borderRadius: 3 }} />
          </Box>
        )}
        <DownloadButton onClick={save} disabled={disabled || !items.length} label={busy ? 'Working…' : `Save PDF (${planSummary(items, sources)})`} />
        <Typography variant="caption" color="text.secondary">Saves as {outputName}</Typography>
        <SpecNotes notes={NOTES} />
      </Paper>
    </Box>
  )
}
