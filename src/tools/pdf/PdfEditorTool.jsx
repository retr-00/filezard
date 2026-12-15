import React, { useState, useCallback, useRef, useEffect } from 'react'
import {
  Paper, Box, Typography, Button, Alert, IconButton, Tooltip, TextField, ToggleButtonGroup, ToggleButton, Divider, Link,
} from '@mui/material'
import {
  MousePointer2, Type, Pencil, Square, Highlighter, Eraser, ImagePlus, Trash2, ChevronLeft, ChevronRight,
  TextCursorInput, Bold, Italic,
} from 'lucide-react'
import UploadZone, { DownloadButton, Slider, Select } from '../../components/UploadZone'
import { getPdfjs, pdfjsAssetParams, downloadPdfBytes } from '../../utils/pdfUtils'
import { applyPdfEdits, detectTextLines, TEXT_LINE_HEIGHT } from '../../utils/pdfEditor'
import { cssFontStack } from '../../utils/pdfFonts'
import { jpegOrientation } from '../../specs/pdf/pdf-pages-jpeg.js'
import { plural } from '../../specs/text/spec-utils.js'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

// Retyped lines and Whiteout paint over the page: what they cover stays in the file (it can be
// copied, searched and read aloud). The labels and the warning before saving say so; Redact PDF
// is the tool that removes text.
const TOOLS = [
  { value: 'edittext', label: 'Cover & retype text (the old text stays in the file)', icon: TextCursorInput },
  { value: 'select', label: 'Select / move', icon: MousePointer2 },
  { value: 'text', label: 'Add text', icon: Type },
  { value: 'draw', label: 'Draw', icon: Pencil },
  { value: 'rect', label: 'Rectangle', icon: Square },
  { value: 'highlight', label: 'Highlight', icon: Highlighter },
  { value: 'whiteout', label: 'Whiteout (hides content, does not remove it)', icon: Eraser },
]
const DEFAULT_FONT = { generic: 'sans', bold: false, italic: false }
const isText = it => it && (it.type === 'text' || it.type === 'textedit')
let nextId = 1

const fontCss = (f, px) => `${f?.italic ? 'italic ' : ''}${f?.bold ? 'bold ' : ''}${px}px ${cssFontStack(f?.generic)}`
let measureCtx = null
function measureText(text, f, px) {
  measureCtx ||= document.createElement('canvas').getContext('2d')
  measureCtx.font = fontCss(f, px)
  return measureCtx.measureText(text).width
}

// Optional props for presets (Annotate PDF, Sign PDF): the tool and colour selected at the start.
export default function PdfEditorTool({ initialTool = 'edittext', initialColor = '#e5322d' } = {}) {
  const [file, setFile] = useState(null)
  const [bytes, setBytes] = useState(null)
  const [jsDoc, setJsDoc] = useState(null)
  const [pageIdx, setPageIdx] = useState(0)
  const [items, setItems] = useState({})
  const [selectedId, setSelectedId] = useState(null)
  const [tool, setTool] = useState(() => (TOOLS.some(t => t.value === initialTool) ? initialTool : 'edittext'))
  const [lines, setLines] = useState([])
  const [font, setFont] = useState(DEFAULT_FONT)
  const [editingId, setEditingId] = useState(null)
  const [color, setColor] = useState(initialColor)
  const [fontSize, setFontSize] = useState(16)
  const [strokeWidth, setStrokeWidth] = useState(2)
  const [dims, setDims] = useState({ w: 0, h: 0, scale: 1 })
  const [containerW, setContainerW] = useState(800)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const canvasRef = useRef(null)
  const overlayRef = useRef(null)
  const containerRef = useRef(null)
  const renderTask = useRef(null)
  const drag = useRef(null)
  const imageInput = useRef(null)

  const pageItems = items[pageIdx] || []
  const selected = pageItems.find(i => i.id === selectedId) || null

  /* ── Load ── */
  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setError('')
    try {
      const b = new Uint8Array(await f.arrayBuffer())
      const pdfjs = await getPdfjs()
      // pdf.js may detach the buffer it's given, so hand it a copy
      const doc = await pdfjs.getDocument({ ...pdfjsAssetParams(), data: b.slice() }).promise
      setFile(f)
      setBytes(b)
      setJsDoc(doc)
      setPageIdx(0)
      setItems({})
      setSelectedId(null)
    } catch (e) {
      setError(
        e.name === 'PasswordException'
          ? 'This PDF is password-protected. Unlock it first with the Unlock PDF tool.'
          : 'Could not open this PDF. It may be damaged.'
      )
    }
  }, [])

  const reset = () => {
    jsDoc?.destroy()
    setFile(null); setBytes(null); setJsDoc(null); setItems({}); setSelectedId(null); setLines([])
  }

  /* ── Track available width ── */
  useEffect(() => {
    if (!containerRef.current) return
    const ro = new ResizeObserver(([entry]) => setContainerW(entry.contentRect.width))
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [file])

  /* ── Render current page ── */
  useEffect(() => {
    if (!jsDoc || !canvasRef.current) return
    let cancelled = false
    ;(async () => {
      const page = await jsDoc.getPage(pageIdx + 1)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(containerW, 900) / base.width
      const vp = page.getViewport({ scale })
      const dpr = window.devicePixelRatio || 1
      const canvas = canvasRef.current
      canvas.width = Math.floor(vp.width * dpr)
      canvas.height = Math.floor(vp.height * dpr)
      renderTask.current?.cancel()
      const task = page.render({
        canvasContext: canvas.getContext('2d'),
        viewport: vp,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      })
      renderTask.current = task
      setDims({ w: vp.width, h: vp.height, scale })
      setLines([])
      try { await task.promise } catch { return /* cancelled by a newer render */ }
      if (cancelled) return
      try {
        const found = await detectTextLines(page, vp, canvas.getContext('2d', { willReadFrequently: true }), dpr)
        if (!cancelled) setLines(found)
      } catch (e) { console.warn('Text detection failed', e) }
    })()
    return () => { cancelled = true }
  }, [jsDoc, pageIdx, containerW])

  /* ── Item helpers ── */
  const updateItem = useCallback((id, patch) => {
    setItems(prev => ({
      ...prev,
      [pageIdx]: (prev[pageIdx] || []).map(i => (i.id === id ? { ...i, ...(typeof patch === 'function' ? patch(i) : patch) } : i)),
    }))
  }, [pageIdx])

  const addItem = useCallback((item) => {
    setItems(prev => ({ ...prev, [pageIdx]: [...(prev[pageIdx] || []), item] }))
  }, [pageIdx])

  const deleteSelected = useCallback(() => {
    if (!selectedId) return
    setItems(prev => ({ ...prev, [pageIdx]: (prev[pageIdx] || []).filter(i => i.id !== selectedId) }))
    setSelectedId(null)
  }, [pageIdx, selectedId])

  useEffect(() => {
    const onKey = (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) {
        deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteSelected])

  /* ── Pointer interaction (all coordinates are 0-1 fractions of the page) ── */
  const pointFrom = (e) => {
    const r = overlayRef.current.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    }
  }

  const onPointerDown = (e) => {
    if (e.button !== 0) return
    const p = pointFrom(e)
    overlayRef.current.setPointerCapture(e.pointerId)

    if (tool === 'edittext') {
      const lineEl = e.target.closest('[data-line]')
      const el = e.target.closest('[data-id]')
      if (el) {
        const id = Number(el.dataset.id)
        setSelectedId(id); setEditingId(id)
      } else if (lineEl) {
        const line = lines.find(l => l.key === lineEl.dataset.line)
        const existing = pageItems.find(i => i.sourceKey === line.key)
        if (existing) { setSelectedId(existing.id); setEditingId(existing.id); return }
        const id = nextId++
        addItem({
          id, type: 'textedit', sourceKey: line.key, original: line.text, text: line.text,
          x: line.x, baseline: line.baseline, fontSize: line.fontSize, color: line.color,
          font: { generic: line.font.generic, bold: line.font.bold, italic: line.font.italic }, cover: line.cover,
          justify: line.justify, width: line.width,
        })
        setSelectedId(id); setEditingId(id)
      } else {
        setSelectedId(null); setEditingId(null)
      }
      return
    }

    if (tool === 'select') {
      const handle = e.target.closest('[data-handle]')
      const el = e.target.closest('[data-id]')
      if (handle && selected) {
        drag.current = { mode: 'resize', id: selected.id, start: p, orig: selected }
      } else if (el) {
        const id = Number(el.dataset.id)
        const item = pageItems.find(i => i.id === id)
        setSelectedId(id)
        drag.current = { mode: 'move', id, start: p, orig: item }
      } else {
        setSelectedId(null)
      }
      return
    }

    const id = nextId++
    if (tool === 'text') {
      addItem({ id, type: 'text', x: p.x, y: p.y, text: 'Your text', fontSize, color, font })
      setSelectedId(id)
      setTool('select')
    } else if (tool === 'draw') {
      addItem({ id, type: 'draw', points: [p], color, strokeWidth })
      drag.current = { mode: 'draw', id }
    } else {
      addItem({ id, type: tool, x: p.x, y: p.y, w: 0, h: 0, color, strokeWidth })
      drag.current = { mode: 'box', id, start: p }
    }
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    const p = pointFrom(e)
    if (d.mode === 'draw') {
      updateItem(d.id, it => ({ points: [...it.points, p] }))
    } else if (d.mode === 'box') {
      updateItem(d.id, {
        x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y),
        w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y),
      })
    } else if (d.mode === 'move') {
      const dx = p.x - d.start.x
      const dy = p.y - d.start.y
      if (d.orig.type === 'draw') updateItem(d.id, { points: d.orig.points.map(q => ({ x: q.x + dx, y: q.y + dy })) })
      else if (d.orig.type === 'textedit') updateItem(d.id, { x: d.orig.x + dx, baseline: d.orig.baseline + dy })
      else updateItem(d.id, { x: d.orig.x + dx, y: d.orig.y + dy })
    } else if (d.mode === 'resize') {
      const w = Math.max(0.01, d.orig.w + (p.x - d.start.x))
      // Images keep their aspect ratio
      const h = d.orig.type === 'image' ? (w * d.orig.h) / d.orig.w : Math.max(0.01, d.orig.h + (p.y - d.start.y))
      updateItem(d.id, { w, h })
    }
  }

  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (d?.mode === 'box') {
      const it = (items[pageIdx] || []).find(i => i.id === d.id)
      if (it && (it.w < 0.005 || it.h < 0.005)) {
        setItems(prev => ({ ...prev, [pageIdx]: prev[pageIdx].filter(i => i.id !== d.id) }))
      }
    }
  }

  /* ── Toolbar changes also apply to the selected item ── */
  const changeColor = (c) => { setColor(c); if (selected && selected.type !== 'whiteout' && selected.type !== 'image') updateItem(selected.id, { color: c }) }
  const changeFontSize = (s) => { setFontSize(s); if (isText(selected)) updateItem(selected.id, { fontSize: s }) }
  const currentFont = isText(selected) ? { ...DEFAULT_FONT, ...selected.font } : font
  const changeFont = (patch) => {
    const next = { ...currentFont, ...patch }
    setFont(next)
    if (isText(selected)) updateItem(selected.id, { font: next })
  }
  const changeStroke = (s) => { setStrokeWidth(s); if (selected && (selected.type === 'draw' || selected.type === 'rect')) updateItem(selected.id, { strokeWidth: s }) }

  /* ── Images ── */
  const addImage = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.src = url
    await img.decode()
    let data = new Uint8Array(await f.arrayBuffer())
    const png = PNG_SIGNATURE.every((b, i) => data[i] === b)
    const jpeg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
    let mime = png ? 'image/png' : 'image/jpeg'
    // PNGs are re-encoded by the PDF library; JPEGs are embedded without their metadata (pdfEditor.js).
    // Other formats, and photos stored sideways with an EXIF orientation (a PDF would show them
    // as stored, not as seen here), are drawn upright on a canvas first.
    if (!png && !(jpeg && jpegOrientation(data) === 1)) {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth; c.height = img.naturalHeight
      c.getContext('2d').drawImage(img, 0, 0)
      mime = jpeg ? 'image/jpeg' : 'image/png'
      const blob = await new Promise(resolve => c.toBlob(resolve, mime, 0.92))
      if (!blob) { setError('This picture could not be read.'); URL.revokeObjectURL(url); return }
      data = new Uint8Array(await blob.arrayBuffer())
    }
    const w = 0.3
    const h = (w * dims.w * (img.naturalHeight / img.naturalWidth)) / dims.h
    const id = nextId++
    addItem({ id, type: 'image', x: 0.35, y: Math.max(0, 0.5 - h / 2), w, h, bytes: data, mime, url })
    setSelectedId(id)
    setTool('select')
  }

  /* ── Save ── */
  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const out = await applyPdfEdits(bytes, items)
      downloadPdfBytes(out, file.name.replace(/\.pdf$/i, '') + '-edited.pdf')
    } catch (e) {
      console.error(e)
      setError(e.message || 'Saving failed.')
    } finally {
      setSaving(false)
    }
  }

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to edit" />
        {error && <Alert severity="error">{error}</Alert>}
      </Box>
    )
  }

  const numPages = jsDoc?.numPages || 0
  const editCount = Object.values(items).reduce((n, arr) => n + arr.length, 0)
  const countOf = type => Object.values(items).reduce((n, arr) => n + arr.filter(i => i.type === type).length, 0)
  const covers = [[countOf('textedit'), 'retyped line'], [countOf('whiteout'), 'white box', 'white boxes']]
    .filter(([n]) => n > 0)
    .map(([n, word, many]) => plural(n, word, many))
  const S = dims.scale

  return (
    <Box className="animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Toolbar */}
      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" fontWeight={600} noWrap>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{plural(numPages, 'page')} • {plural(editCount, 'edit')}</Typography>
          </Box>
          <Button variant="text" color="inherit" size="small" onClick={reset}>Change</Button>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <ToggleButtonGroup
            value={tool}
            exclusive
            size="small"
            onChange={(_, v) => { if (v) { setTool(v); setEditingId(null); if (v !== 'select' && v !== 'edittext') setSelectedId(null) } }}
            sx={{ '& .Mui-selected': { color: '#e5322d !important', bgcolor: '#fef2f2 !important' } }}
          >
            {TOOLS.map(t => (
              <ToggleButton key={t.value} value={t.value} aria-label={t.label}>
                <Tooltip title={t.label}><Box sx={{ display: 'flex' }}><t.icon size={18} /></Box></Tooltip>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Tooltip title="Add image or signature">
            <IconButton onClick={() => imageInput.current?.click()} sx={{ border: '1px solid #ddd', borderRadius: 1 }} size="small">
              <ImagePlus size={18} />
            </IconButton>
          </Tooltip>
          <input ref={imageInput} type="file" accept="image/*" hidden onChange={addImage} />
          <Box sx={{ width: 110 }}>
            <Select
              value={currentFont.generic}
              onChange={v => changeFont({ generic: v })}
              options={[{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Mono' }]}
            />
          </Box>
          <Tooltip title="Bold">
            <ToggleButton value="b" size="small" selected={currentFont.bold} onChange={() => changeFont({ bold: !currentFont.bold })}><Bold size={16} /></ToggleButton>
          </Tooltip>
          <Tooltip title="Italic">
            <ToggleButton value="i" size="small" selected={currentFont.italic} onChange={() => changeFont({ italic: !currentFont.italic })}><Italic size={16} /></ToggleButton>
          </Tooltip>
          <Tooltip title="Color">
            <Box
              component="input" type="color" value={color} onChange={e => changeColor(e.target.value)}
              sx={{ width: 36, height: 34, p: 0.25, border: '1px solid #ddd', borderRadius: 1, cursor: 'pointer', bgcolor: '#fff' }}
            />
          </Tooltip>
          <Tooltip title="Delete selected (Del). For edited text, this restores the original">
            <span>
              <IconButton onClick={deleteSelected} disabled={!selected} size="small" sx={{ border: '1px solid #ddd', borderRadius: 1 }}>
                <Trash2 size={18} />
              </IconButton>
            </span>
          </Tooltip>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
          <Slider label="Font Size" value={isText(selected) ? Math.round(selected.fontSize * 10) / 10 : fontSize} onChange={changeFontSize} min={6} max={72} suffix="pt" />
          <Slider label="Line Width" value={selected && 'strokeWidth' in selected ? selected.strokeWidth : strokeWidth} onChange={changeStroke} min={1} max={12} suffix="pt" />
        </Box>

        {/* Always mounted so selecting an item never shifts the page under the pointer */}
        <TextField
          key={isText(selected) ? selected.id : 'none'}
          label="Text"
          placeholder="Select or add a text item to edit it here"
          value={isText(selected) ? selected.text : ''}
          onChange={e => isText(selected) && updateItem(selected.id, { text: selected.type === 'textedit' ? e.target.value.replace(/\n/g, ' ') : e.target.value })}
          disabled={!isText(selected)}
          size="small" multiline maxRows={4} fullWidth
          autoFocus={selected?.type === 'text' && selected.text === 'Your text'}
          onFocus={e => e.target.select()}
          slotProps={{ inputLabel: { shrink: true } }}
        />

        <Divider />
        <Typography variant="caption" color="text.secondary">
          {tool === 'edittext' && (lines.length
            ? 'Click a line of text to cover it and type a new version on top. Press Enter when done. Deleting an edit uncovers the original. The old text is only covered: it stays in the file, where it can be copied or found by search.'
            : 'No text found on this page (it may be a scanned image). Use Whiteout + Add text instead.')}
          {tool === 'text' && 'Click on the page to place text, then type it in the box above.'}
          {tool === 'select' && 'Click an item to select it, drag to move, or drag the corner handle to resize.'}
          {tool === 'draw' && 'Drag on the page to draw freehand.'}
          {(tool === 'rect' || tool === 'highlight') && 'Drag on the page to draw a box.'}
          {tool === 'whiteout' && 'Drag over content to hide it under a white box, then add new text on top if you like. What is under the box stays in the file, where it can be copied or found by search.'}
        </Typography>
      </Paper>

      {/* Page */}
      <Box ref={containerRef} sx={{ width: '100%' }}>
        <Box
          sx={{
            position: 'relative', mx: 'auto', width: dims.w || '100%', height: dims.h || 400,
            boxShadow: '0 4px 20px rgba(0,0,0,0.12)', bgcolor: '#fff', touchAction: 'none',
          }}
        >
          <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: dims.w, height: dims.h }} />
          <Box
            ref={overlayRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            sx={{ position: 'absolute', inset: 0, cursor: tool === 'select' ? 'default' : 'crosshair', userSelect: 'none' }}
          >
            <svg width={dims.w} height={dims.h} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
              {pageItems.filter(i => i.type === 'draw').map(it => (
                <polyline
                  key={it.id} data-id={it.id}
                  points={it.points.map(p => `${p.x * dims.w},${p.y * dims.h}`).join(' ')}
                  fill="none" stroke={it.color} strokeWidth={it.strokeWidth * S}
                  strokeLinecap="round" strokeLinejoin="round"
                  style={{ pointerEvents: tool === 'select' ? 'stroke' : 'none', cursor: 'move' }}
                  opacity={selectedId === it.id ? 0.6 : 1}
                />
              ))}
            </svg>

            {/* Detected text lines that can be clicked to edit */}
            {tool === 'edittext' && lines.filter(l => !pageItems.some(i => i.sourceKey === l.key)).map(l => (
              <Box
                key={l.key} data-line={l.key} title="Click to edit"
                sx={{
                  position: 'absolute', left: l.cover.x * dims.w, top: l.cover.y * dims.h,
                  width: l.cover.w * dims.w, height: l.cover.h * dims.h, cursor: 'text', borderRadius: '2px',
                  outline: '1px dashed rgba(74,144,217,0.35)',
                  '&:hover': { outline: '1px solid #4a90d9', bgcolor: 'rgba(74,144,217,0.08)' },
                }}
              />
            ))}

            {/* Edited existing text: cover the original; the new text is drawn in the SVG below */}
            {pageItems.filter(i => i.type === 'textedit').map(it => {
              const c = it.cover
              const px = it.fontSize * S
              const editing = editingId === it.id && (tool === 'edittext' || tool === 'select')
              return (
                <React.Fragment key={it.id}>
                  <div
                    data-id={it.id}
                    style={{
                      position: 'absolute', left: c.x * dims.w, top: c.y * dims.h, width: c.w * dims.w, height: c.h * dims.h,
                      background: c.color, pointerEvents: tool === 'select' || tool === 'edittext' ? 'auto' : 'none',
                      cursor: tool === 'select' ? 'move' : 'text',
                    }}
                  />
                  {editing && (
                    <input
                      autoFocus
                      value={it.text}
                      onChange={e => updateItem(it.id, { text: e.target.value })}
                      onPointerDown={e => e.stopPropagation()}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { setEditingId(null); e.currentTarget.blur() } }}
                      onBlur={() => setEditingId(id => (id === it.id ? null : id))}
                      spellCheck={false}
                      style={{
                        position: 'absolute', left: it.x * dims.w - 1, top: it.baseline * dims.h - px * 0.92,
                        height: px * 1.17, width: Math.max(c.w * dims.w, measureText(it.text, it.font, px) * 1.12 + px * 2),
                        font: fontCss(it.font, px), lineHeight: `${px * 1.17}px`, color: it.color,
                        background: c.color, border: 'none', padding: 0, margin: 0,
                        outline: '2px solid #4a90d9', borderRadius: 2, zIndex: 2,
                      }}
                    />
                  )}
                </React.Fragment>
              )
            })}

            {/* New text for edited lines, drawn on top of the covers */}
            <svg width={dims.w} height={dims.h} style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}>
              {pageItems.filter(i => i.type === 'textedit' && i.id !== editingId).map(it => (
                <text
                  key={it.id} data-id={it.id}
                  x={it.x * dims.w} y={it.baseline * dims.h} fill={it.color}
                  fontSize={it.fontSize * S} fontFamily={cssFontStack(it.font?.generic)}
                  fontWeight={it.font?.bold ? 'bold' : 'normal'} fontStyle={it.font?.italic ? 'italic' : 'normal'}
                  {...(it.justify && it.text.trim().includes(' ') && measureText(it.text, it.font, it.fontSize * S) < it.width * dims.w
                    ? { textLength: it.width * dims.w, lengthAdjust: 'spacing' } : {})}
                  style={{
                    whiteSpace: 'pre', cursor: tool === 'select' ? 'move' : 'text',
                    pointerEvents: tool === 'select' || tool === 'edittext' ? 'auto' : 'none',
                    outline: selectedId === it.id ? '2px dashed #4a90d9' : 'none',
                  }}
                >{it.text}</text>
              ))}
            </svg>

            {pageItems.filter(i => i.type !== 'draw' && i.type !== 'textedit').map(it => {
              const isSel = selectedId === it.id
              const common = {
                'data-id': it.id,
                style: {
                  position: 'absolute', left: it.x * dims.w, top: it.y * dims.h,
                  pointerEvents: tool === 'select' ? 'auto' : 'none', cursor: 'move',
                  outline: isSel ? '2px dashed #4a90d9' : 'none', outlineOffset: 2,
                },
              }
              if (it.type === 'text') {
                return (
                  <div key={it.id} {...common} style={{
                    ...common.style, fontFamily: cssFontStack(it.font?.generic), fontSize: it.fontSize * S,
                    fontWeight: it.font?.bold ? 'bold' : 'normal', fontStyle: it.font?.italic ? 'italic' : 'normal',
                    lineHeight: TEXT_LINE_HEIGHT, color: it.color, whiteSpace: 'pre',
                  }}>{it.text || ' '}</div>
                )
              }
              const boxStyle = { ...common.style, width: it.w * dims.w, height: it.h * dims.h }
              if (it.type === 'whiteout') { boxStyle.background = '#fff'; if (!isSel) boxStyle.boxShadow = 'inset 0 0 0 1px #eee' }
              if (it.type === 'highlight') { boxStyle.background = it.color; boxStyle.opacity = 0.35 }
              if (it.type === 'rect') boxStyle.border = `${it.strokeWidth * S}px solid ${it.color}`
              return (
                <div key={it.id} {...common} style={boxStyle}>
                  {it.type === 'image' && <img src={it.url} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block' }} />}
                  {isSel && tool === 'select' && (
                    <div data-handle style={{
                      position: 'absolute', right: -6, bottom: -6, width: 12, height: 12,
                      background: '#4a90d9', border: '2px solid #fff', borderRadius: 2, cursor: 'nwse-resize',
                    }} />
                  )}
                </div>
              )
            })}
          </Box>
        </Box>
      </Box>

      {/* Page navigation */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
        <IconButton onClick={() => { setPageIdx(p => p - 1); setSelectedId(null); setEditingId(null) }} disabled={pageIdx === 0}><ChevronLeft /></IconButton>
        <Typography variant="body2" fontWeight={600}>Page {pageIdx + 1} of {numPages}</Typography>
        <IconButton onClick={() => { setPageIdx(p => p + 1); setSelectedId(null); setEditingId(null) }} disabled={pageIdx >= numPages - 1}><ChevronRight /></IconButton>
      </Box>

      {covers.length > 0 && (
        <Alert severity="warning" variant="outlined">
          Covered, not removed: whatever is under your {covers.join(' and ')} is still in the saved PDF, where anyone can
          copy it, find it by search or have it read aloud. To remove text for good,
          use <Link href="#/tool/redact-pdf" target="_blank" rel="noopener noreferrer">Redact PDF</Link> (opens
          in a new tab, so your edits here stay).
        </Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      <Box sx={{ maxWidth: 480, mx: 'auto', width: '100%' }}>
        <DownloadButton onClick={save} label={saving ? 'Saving…' : 'Save & Download PDF'} disabled={saving || !editCount} />
      </Box>
    </Box>
  )
}
