// Redact Image (bespoke tool): drag boxes over faces, names, numbers or anything else that
// must not be shared, then save a copy where those areas are replaced. The redaction itself
// is DOM-free and tested (src/specs/image/image-edit-redact.js); decoding and encoding use
// the shared codec (src/specs/image/image-edit-codec.js). Nothing is uploaded.
//
// Boxes can be drawn with a mouse, a finger or a pen (pointer events), moved by dragging or
// with the arrow keys, removed with Delete, and edited or added with number fields, so the
// tool also works from the keyboard.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, Alert, TextField, IconButton } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import UndoIcon from '@mui/icons-material/Undo'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import UploadZone, { DownloadButton } from '../../../components/UploadZone'
import { OptionsForm, SpecNotes, defaultsFor, effectiveValues, downloadData, nextPaint, panelSx } from '../../shells/common'
import {
  REDACT_OPTIONS, REDACT_NOTES, redactPixels, redactOutputType, clampBox, boxFromPoints, scaleBox, hitBox, moveBox, centredBox,
} from '../../../specs/image/image-edit-redact.js'
import { decodeImage, encodeCanvas, makeCanvas, outputName, EXTENSIONS } from '../../../specs/image/image-edit-codec.js'

const PREVIEW_MAX = 1200
const CHECKER = 'repeating-conic-gradient(#e5e7eb 0% 25%, #f9fafb 0% 50%) 50% / 16px 16px'
const FIELDS = [['x', 'Left'], ['y', 'Top'], ['w', 'Width'], ['h', 'Height']]

let nextId = 1

/**
 * A whole-number field for one side of a box. While it has focus it shows what is typed, so it
 * can be cleared and retyped; every valid number updates the box at once, and leaving the
 * field shows the box's real value again (for example after it was kept inside the picture).
 */
function BoxField({ label, value, min, onCommit, onFocus }) {
  const [text, setText] = useState(null)
  return (
    <TextField
      label={label}
      type="number"
      size="small"
      value={text ?? value}
      onChange={(e) => { setText(e.target.value); onCommit(e.target.value) }}
      onFocus={onFocus}
      onBlur={() => setText(null)}
      sx={{ width: 104 }}
      slotProps={{ htmlInput: { min, step: 1 } }}
    />
  )
}

function BoxRow({ box, index, selected, onSelect, onChange, onRemove }) {
  return (
    <Box
      onClick={onSelect}
      sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', p: 1, borderRadius: 2, border: '1px solid', borderColor: selected ? '#e5322d' : '#e5e7eb', bgcolor: '#fff' }}
    >
      <Typography variant="body2" fontWeight={600} sx={{ minWidth: 52 }}>Box {index + 1}</Typography>
      {FIELDS.map(([key, label]) => (
        <BoxField
          key={key}
          label={`${label} (px)`}
          value={box[key]}
          min={key === 'w' || key === 'h' ? 1 : 0}
          onCommit={raw => onChange(key, raw)}
          onFocus={onSelect}
        />
      ))}
      <IconButton size="small" aria-label={`Remove box ${index + 1}`} onClick={e => { e.stopPropagation(); onRemove() }}>
        <DeleteOutlineIcon fontSize="small" />
      </IconButton>
    </Box>
  )
}

export default function RedactTool() {
  const [file, setFile] = useState(null)
  const [image, setImage] = useState(null) // { canvas, width, height } at full size
  const [boxes, setBoxes] = useState([])
  const [selected, setSelected] = useState(null)
  const [draft, setDraft] = useState(null)
  const [options, setOptions] = useState(() => defaultsFor(REDACT_OPTIONS))
  const values = useMemo(() => effectiveValues(REDACT_OPTIONS, options), [options])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef(null)
  const drag = useRef(null)
  const draftRef = useRef(null)

  const scale = image ? Math.min(1, PREVIEW_MAX / Math.max(image.width, image.height)) : 1

  const open = async (list) => {
    const picked = list.find(f => f.type.startsWith('image/') || /\.(avif|bmp|svg)$/i.test(f.name))
    if (!picked) { setError('Please choose an image file.'); return }
    setError('')
    setBusy(true)
    try {
      const decoded = await decodeImage(picked)
      setImage(decoded)
      setFile(picked)
      setBoxes([])
      setSelected(null)
    } catch (e) {
      setError(e?.message || 'This image could not be opened.')
    } finally {
      setBusy(false)
    }
  }

  // The preview: the picture with every box redacted as it will be saved, plus outlines.
  // Painted on the next animation frame, or after a short timer: hidden tabs and panes never
  // fire animation frames, and the preview must still appear there.
  useEffect(() => {
    if (!image) return undefined
    let painted = false
    const paint = () => {
      if (painted) return
      painted = true
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(image.canvas, 0, 0, canvas.width, canvas.height)
      const all = draft ? [...boxes, draft] : boxes
      if (all.length) {
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
        redactPixels(pixels, all.map(b => scaleBox(b, scale)), { ...values, block: values.block * scale })
        ctx.putImageData(pixels, 0, 0)
      }
      ctx.lineWidth = 2
      for (const b of all) {
        const s = scaleBox(b, scale)
        const active = b.id !== undefined && b.id === selected
        ctx.setLineDash(active ? [] : [6, 4])
        ctx.strokeStyle = active ? '#e5322d' : 'rgba(229, 50, 45, 0.8)'
        ctx.strokeRect(s.x + 1, s.y + 1, Math.max(0, s.w - 2), Math.max(0, s.h - 2))
      }
    }
    const frame = requestAnimationFrame(paint)
    const timer = setTimeout(paint, 100)
    return () => { painted = true; cancelAnimationFrame(frame); clearTimeout(timer) }
  }, [image, boxes, draft, values, selected, scale])

  const toImage = (e) => {
    const rect = canvasRef.current.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * image.width,
      y: ((e.clientY - rect.top) / rect.height) * image.height,
    }
  }

  const onPointerDown = (e) => {
    if (!image || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    canvasRef.current.setPointerCapture?.(e.pointerId)
    canvasRef.current.focus()
    const p = toImage(e)
    const index = hitBox(boxes, p.x, p.y)
    if (index >= 0) {
      setSelected(boxes[index].id)
      drag.current = { mode: 'move', start: p, box: boxes[index] }
    } else {
      setSelected(null)
      drag.current = { mode: 'draw', start: p }
    }
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d || !image) return
    const p = toImage(e)
    if (d.mode === 'draw') {
      draftRef.current = boxFromPoints(d.start, p, image.width, image.height)
      setDraft(draftRef.current)
    } else {
      const moved = moveBox(d.box, p.x - d.start.x, p.y - d.start.y, image.width, image.height)
      setBoxes(list => list.map(b => (b.id === d.box.id ? moved : b)))
    }
  }

  const onPointerUp = (e) => {
    const d = drag.current
    drag.current = null
    canvasRef.current?.releasePointerCapture?.(e.pointerId)
    if (!d || d.mode !== 'draw') return
    const box = draftRef.current
    draftRef.current = null
    setDraft(null)
    const min = Math.max(2, 4 / scale) // ignore clicks that barely move
    if (box && box.w >= min && box.h >= min) {
      const id = nextId++
      setBoxes(list => [...list, { ...box, id }])
      setSelected(id)
    }
  }

  const remove = id => {
    setBoxes(list => list.filter(b => b.id !== id))
    setSelected(current => (current === id ? null : current))
  }

  const onKeyDown = (e) => {
    if (selected === null || !image) return
    const step = (e.shiftKey ? 10 : 1) * Math.max(1, Math.round(Math.max(image.width, image.height) / 400))
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      remove(selected)
    } else if (moves[e.key]) {
      e.preventDefault()
      const [dx, dy] = moves[e.key]
      setBoxes(list => list.map(b => (b.id === selected ? moveBox(b, dx, dy, image.width, image.height) : b)))
    }
  }

  const editBox = (id, key, raw) => {
    if (raw === '' || !image) return
    const value = Math.round(Number(raw))
    if (!Number.isFinite(value)) return
    setBoxes(list => list.map((b) => {
      if (b.id !== id) return b
      // Left and Top move the box (keeping it inside the picture); Width and Height resize it.
      if (key === 'x' || key === 'y') return moveBox(b, key === 'x' ? value - b.x : 0, key === 'y' ? value - b.y : 0, image.width, image.height)
      const next = clampBox({ ...b, [key]: Math.max(1, value) }, image.width, image.height)
      return next ? { ...next, id } : b
    }))
  }

  const addBox = () => {
    const id = nextId++
    setBoxes(list => [...list, { ...centredBox(image.width, image.height), id }])
    setSelected(id)
  }

  const save = async () => {
    setBusy(true)
    setError('')
    await nextPaint()
    try {
      const canvas = makeCanvas(image.width, image.height)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(image.canvas, 0, 0)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
      redactPixels(pixels, boxes, values)
      ctx.putImageData(pixels, 0, 0)
      const type = redactOutputType(file.type)
      const blob = await encodeCanvas(canvas, type, type === 'image/png' ? undefined : 0.92)
      downloadData(blob, outputName(file.name, EXTENSIONS[blob.type] || 'png', '_redacted'))
    } catch (e) {
      setError(e?.message ? `The image could not be saved: ${e.message}` : 'The image could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const startOver = () => {
    setImage(null)
    setFile(null)
    setBoxes([])
    setSelected(null)
    setDraft(null)
    setError('')
  }

  if (!image) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept="image/*" onFiles={open} label="Drop an image to redact" />
        {busy && <Typography variant="caption" color="text.secondary">Opening the image…</Typography>}
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        <SpecNotes notes={REDACT_NOTES} />
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Typography variant="body2" color="text.secondary">
          Drag across the picture to cover an area. Click a box to select it, drag it to move it, or press Delete to remove it.
        </Typography>
        <Box sx={{ background: CHECKER, borderRadius: 2, p: 1, textAlign: 'center' }}>
          <canvas
            ref={canvasRef}
            tabIndex={0}
            aria-label="Picture to redact. Drag to draw a box; with a box selected, the arrow keys move it and Delete removes it."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
            style={{ maxWidth: '100%', maxHeight: 520, display: 'inline-block', cursor: 'crosshair', touchAction: 'none', outlineOffset: 2 }}
          />
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={addBox} sx={{ textTransform: 'none' }}>
            Add a box
          </Button>
          <Button size="small" startIcon={<UndoIcon />} disabled={!boxes.length} onClick={() => remove(boxes[boxes.length - 1].id)} sx={{ textTransform: 'none' }}>
            Undo last box
          </Button>
          <Button size="small" color="inherit" disabled={!boxes.length} onClick={() => { setBoxes([]); setSelected(null) }} sx={{ textTransform: 'none' }}>
            Remove all boxes
          </Button>
        </Box>
        {boxes.length > 0 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {boxes.map((box, i) => (
              <BoxRow
                key={box.id}
                box={box}
                index={i}
                selected={box.id === selected}
                onSelect={() => setSelected(box.id)}
                onChange={(key, raw) => editBox(box.id, key, raw)}
                onRemove={() => remove(box.id)}
              />
            ))}
          </Box>
        )}
        <OptionsForm options={REDACT_OPTIONS} values={options} onChange={setOptions} />
        <SpecNotes notes={REDACT_NOTES} />
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        <DownloadButton
          onClick={save}
          disabled={busy || !boxes.length}
          label={busy ? 'Saving…' : boxes.length ? `Download redacted image (${boxes.length} ${boxes.length === 1 ? 'box' : 'boxes'})` : 'Draw a box to start'}
        />
      </Paper>
      <Button size="small" color="inherit" onClick={startOver} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
        Start over
      </Button>
    </Box>
  )
}
