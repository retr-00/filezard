// Redact PDF. Draw boxes over what must go, or find words, email addresses, phone numbers and
// card numbers on every page. Pages with boxes are rebuilt as pictures with the boxes painted in
// (src/specs/pdf/pdf-convert-redact.js), so the covered content is removed, not hidden; other pages
// are copied without comments, links, form fields or anything else that could lead back to it.
// Comments, stamps and form fields are left out of every page (and of the preview), because the
// search cannot read their text. The search also reads text a crop hides (from a copy of the file
// whose pages show everything); pages with such text become pictures of what they show.
// After building, the new file is opened again to check it before it can be downloaded: picture
// pages must hold no text, pages kept as text must not hold anything searched for (outside their
// visible area included), and fonts they share with the redacted parts must not hold characters
// that only the removed text used (or the user is told, and can make those pages pictures too).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, IconButton, TextField, Typography, Alert, MenuItem, CircularProgress, FormControlLabel, Checkbox, LinearProgress, ToggleButtonGroup, ToggleButton } from '@mui/material'
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore'
import NavigateNextIcon from '@mui/icons-material/NavigateNext'
import CloseIcon from '@mui/icons-material/Close'
import UploadZone, { FilePreview, DownloadButton } from '../../../components/UploadZone'
import { downloadData } from '../../shells/common'
import { decryptPdf, PdfPasswordError } from '../../../utils/qpdf'
import { usePdfDocument, PasswordPrompt } from './usePdfDocument.jsx'
import { renderPage, canvasToBlob, safeScale, isCancelled } from './pdfCanvas.js'
import { dragRect, isTiny } from '../../../specs/pdf/pdf-convert-region.js'
import { readEncryptionInfo } from '../../../specs/pdf/pdf-convert-pdf.js'
import { openWithPdfjs, plainMessage } from '../../../specs/pdf/pdf-convert-engines.js'
import {
  buildRedactedPdf, paintRedactions, findOnPage, widenPages, checkRedactedFile, fontLeaks, pagesWithUncoveredMatches, WITHOUT_ANNOTATIONS,
} from '../../../specs/pdf/pdf-convert-redact.js'

const DPIS = [{ value: 150, label: '150 dpi (smaller file)' }, { value: 200, label: '200 dpi' }, { value: 300, label: '300 dpi (sharpest)' }]
let nextId = 1
const key = b => `${Math.round(b.x)}:${Math.round(b.y)}:${Math.round(b.width)}:${Math.round(b.height)}`
const pageWord = (list, one = 'page', many = 'pages') => `${list.length === 1 ? one : many} ${list.slice(0, 30).join(', ')}${list.length > 30 ? ', …' : ''}`

/** Text widths in a font like the item's (pdf.js names a similar family), for placing part boxes. */
function textMeasurer() {
  const ctx = document.createElement('canvas').getContext('2d')
  return (text, item, style) => {
    ctx.font = `100px ${style?.fontFamily || 'sans-serif'}`
    return ctx.measureText(text).width
  }
}

function Redactor({ doc, file, bytes, password, onClose }) {
  const numPages = doc.numPages
  const holder = useRef(null)
  const canvasRef = useRef(null)
  const overlay = useRef(null)
  const drag = useRef(null)
  const controller = useRef(null)
  const [width, setWidth] = useState(0)
  const [pageNum, setPageNum] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [size, setSize] = useState(null)
  const [boxes, setBoxes] = useState(() => new Map()) // page number → [{ id, x, y, width, height }]
  const [draft, setDraft] = useState(null)
  const [drawing, setDrawing] = useState(true)
  const [selected, setSelected] = useState(null)
  const [find, setFind] = useState({ terms: '', matchCase: false, wholeWord: false, emails: false, phones: false, cards: false })
  const [searching, setSearching] = useState(null) // { done } while searching
  const [findNote, setFindNote] = useState(null)
  const [searches, setSearches] = useState([]) // every search made, with its options, for the check after redacting
  const [hidden, setHidden] = useState(() => new Set()) // pages with matches outside what they show: always pictures
  const [extra, setExtra] = useState(() => new Set()) // kept pages the user chose to make pictures (shared fonts)
  const [dpi, setDpi] = useState(200)
  const [format, setFormat] = useState('png')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null) // { severity, text }
  const [held, setHeld] = useState(null) // { bytes, name, warnings, fontPages }: built, but the checks found something to tell first
  const source = useRef(null) // the file's bytes, decrypted once
  const wide = useRef(null) // { doc }: pdf.js copy of the file whose pages show everything (doc null when it could not be made)
  const mounted = useRef(true)
  const changed = () => { setResult(null); setHeld(null) }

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
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      controller.current?.abort()
      wide.current?.doc?.destroy().catch(() => {})
      wide.current = null
    }
  }, [])

  /** The file's bytes, decrypted when it is protected (with the password it was opened with). */
  const sourceBytes = async () => {
    if (source.current) return source.current
    let out = bytes
    if (readEncryptionInfo(bytes)) {
      try {
        out = await decryptPdf(bytes, password || undefined)
      } catch (e) {
        // An older version of the file was encrypted but the current one is not.
        if (e?.name !== 'PdfNotEncryptedError') throw e
      }
    }
    source.current = out
    return out
  }

  /** The copy whose pages show everything they draw (see widenPages), opened once; null if it cannot be made. */
  const wideDoc = async () => {
    if (wide.current) return wide.current.doc
    let opened = null
    try {
      opened = await openWithPdfjs(await widenPages(await sourceBytes()))
    } catch (e) {
      if (e instanceof PdfPasswordError) throw e
      opened = null
    }
    if (!mounted.current) { opened?.destroy().catch(() => {}); return null }
    wide.current = { doc: opened }
    return opened
  }

  const display = size && width ? Math.min(width - 16, 900) / size.width : 1

  useEffect(() => {
    if (!width) return undefined
    let cancelled = false
    let task = null
    ;(async () => {
      const page = await doc.getPage(pageNum)
      if (cancelled) return
      const one = page.getViewport({ scale: 1 })
      setSize({ width: one.width, height: one.height })
      const cssScale = Math.min(width - 16, 900) / one.width
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      // Without comments, stamps and form fields, as the redacted file will be.
      const drawn = renderPage(page, { scale: safeScale(one.width, one.height, cssScale * ratio), canvas: canvasRef.current, annotationMode: WITHOUT_ANNOTATIONS })
      task = drawn.task
      await drawn.done
      if (cancelled || !canvasRef.current) return
      canvasRef.current.style.width = `${Math.round(one.width * cssScale)}px`
      canvasRef.current.style.height = `${Math.round(one.height * cssScale)}px`
    })().catch(error => { if (!cancelled && !isCancelled(error)) setResult({ severity: 'error', text: `Page ${pageNum} could not be drawn.` }) })
    return () => { cancelled = true; task?.cancel() }
  }, [doc, pageNum, width])

  const encrypted = useMemo(() => !!readEncryptionInfo(bytes), [bytes])
  const pageBoxes = boxes.get(pageNum) || []
  const total = useMemo(() => [...boxes.values()].reduce((n, list) => n + list.length, 0), [boxes])
  const pagesWithBoxes = useMemo(() => [...boxes.entries()].filter(([, list]) => list.length).map(([n]) => n).sort((a, b) => a - b), [boxes])

  const goTo = n => {
    const page = Math.min(numPages, Math.max(1, Math.round(n) || 1))
    setPageNum(page)
    setPageInput(String(page))
    setSelected(null)
  }

  const addBoxes = useCallback((page, list) => {
    setBoxes(prev => {
      const next = new Map(prev)
      const existing = next.get(page) || []
      const seen = new Set(existing.map(key))
      const added = list.filter(b => !seen.has(key(b))).map(b => ({ ...b, id: nextId++ }))
      next.set(page, [...existing, ...added])
      return next
    })
    setResult(null)
    setHeld(null)
  }, [])

  const removeBox = id => {
    setBoxes(prev => {
      const next = new Map(prev)
      next.set(pageNum, (next.get(pageNum) || []).filter(b => b.id !== id))
      return next
    })
    setSelected(null)
    changed()
  }

  const pointAt = e => {
    const r = overlay.current.getBoundingClientRect()
    return { x: (e.clientX - r.left) / display, y: (e.clientY - r.top) / display }
  }
  const onPointerDown = e => {
    if (!drawing || !size || e.button > 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const start = pointAt(e)
    drag.current = start
    setSelected(null)
    setDraft(dragRect(start, start, size))
  }
  const onPointerMove = e => { if (drag.current && size) setDraft(dragRect(drag.current, pointAt(e), size)) }
  const onPointerUp = () => {
    if (!drag.current) return
    drag.current = null
    if (draft && !isTiny(draft)) addBoxes(pageNum, [draft])
    setDraft(null)
  }

  const runFind = async () => {
    const terms = find.terms.split(/\r?\n/).map(t => t.trim()).filter(Boolean)
    if (!terms.length && !find.emails && !find.phones && !find.cards) { setFindNote({ severity: 'warning', text: 'Type a word or phrase, or tick a kind of data to find.' }); return }
    setSearching({ done: 0 })
    setFindNote(null)
    const measure = textMeasurer()
    const search = { terms, matchCase: find.matchCase, wholeWord: find.wholeWord, emails: find.emails, phones: find.phones, cards: find.cards }
    let matches = 0
    let hiddenMatches = 0
    const pages = new Set()
    const hiddenPages = []
    try {
      // A copy whose pages show everything, so text a crop hides is found too.
      const widened = await wideDoc()
      for (let n = 1; n <= numPages; n++) {
        const page = await doc.getPage(n)
        const found = await findOnPage(page, search, { widePage: widened ? await widened.getPage(n) : null, measure })
        if (found.boxes.length) addBoxes(n, found.boxes)
        if (found.hidden) { hiddenPages.push(n); hiddenMatches += found.hidden }
        if (found.matches) { matches += found.matches; pages.add(n) }
        if (n % 5 === 0) setSearching({ done: n })
      }
      if (hiddenPages.length) {
        setHidden(prev => new Set([...prev, ...hiddenPages]))
        changed()
      }
      setSearches(prev => (prev.some(s => JSON.stringify(s) === JSON.stringify(search)) ? prev : [...prev, search]))
      const notes = []
      if (matches) notes.push(`Marked ${matches} ${matches === 1 ? 'match' : 'matches'} on ${pages.size} ${pages.size === 1 ? 'page' : 'pages'}.`)
      if (hiddenMatches) {
        const one = hiddenPages.length === 1
        notes.push(`${hiddenMatches === 1 ? 'One of them is' : `${hiddenMatches} of them are`} outside the visible part of ${pageWord(hiddenPages)} (cropped away or off the page), where no box can be drawn: ${one ? 'that page' : 'those pages'} will be rebuilt as ${one ? 'a picture' : 'pictures'} of what ${one ? 'it shows' : 'they show'}, which removes ${hiddenMatches === 1 ? 'it' : 'them'}.`)
      }
      if (matches) notes.push('Check the boxes on each page before redacting.')
      else notes.push('Nothing was found in the page text. Scanned pages and text inside pictures cannot be searched: draw boxes over them instead.')
      if (!widened) notes.push('Text outside the visible part of the pages could not be searched in this file.')
      setFindNote({ severity: matches && widened ? 'success' : matches ? 'warning' : 'info', text: notes.join(' ') })
    } catch (e) {
      setFindNote({ severity: 'error', text: e instanceof PdfPasswordError ? 'This PDF could not be decrypted with its password.' : 'The search could not finish. Draw boxes by hand instead.' })
    } finally {
      setSearching(null)
    }
  }

  const apply = async (morePictures = extra) => {
    if ((!total && !hidden.size) || busy) return
    controller.current?.abort()
    const ac = new AbortController()
    controller.current = ac
    setBusy(true)
    setResult(null)
    setHeld(null)
    setProgress({ fraction: 0, label: 'Preparing…' })
    try {
      const source = await sourceBytes()
      const createCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })
      const rasterize = async index => {
        const page = await doc.getPage(index + 1)
        const one = page.getViewport({ scale: 1 })
        const scale = safeScale(one.width, one.height, dpi / 72)
        const painted = await paintRedactions(page, boxes.get(index + 1) || [], { scale, createCanvas })
        const blob = await canvasToBlob(painted.canvas, format === 'png' ? 'image/png' : 'image/jpeg', 0.9)
        painted.canvas.width = 0
        return { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type === 'image/jpeg' ? 'jpeg' : 'png', width: painted.width, height: painted.height }
      }
      const pictured = [...new Set([...pagesWithBoxes, ...hidden, ...morePictures])].sort((a, b) => a - b)
      const built = await buildRedactedPdf(source, {
        pages: pictured.map(n => n - 1), rasterize, signal: ac.signal,
        progress: (fraction, label) => setProgress({ fraction: 0.1 + fraction * 0.75, label }),
      })
      if (ac.signal.aborted) return
      // Check the new file before it can be saved: picture pages must hold no text at all, and pages
      // kept as text nothing searched for (outside their visible part included).
      setProgress({ fraction: 0.88, label: 'Checking the redacted file…' })
      const check = await openWithPdfjs(built.bytes)
      let wideCheck = null
      try {
        try {
          wideCheck = await openWithPdfjs(await widenPages(built.bytes))
        } catch {
          wideCheck = null
        }
        const { remaining } = await checkRedactedFile(check, { wide: wideCheck, numPages, pictures: built.pictures, searches })
        // Picture pages (with boxes or without: hidden text, shared fonts, pages that could not be
        // copied) cannot be read in the new file, so check on the original that every match they show is under a box.
        const measure = textMeasurer()
        const uncovered = await pagesWithUncoveredMatches(doc, { boxes, pictures: built.pictures.map(i => i + 1), searches, measure })
        if (ac.signal.aborted) return
        // Fonts the pages kept as text share with what was removed.
        setProgress({ fraction: 0.94, label: 'Checking fonts shared with the redacted parts…' })
        const widened = await wideDoc()
        const pictures = built.pictures.map(i => i + 1)
        const leak = pictures.length && pictures.length < numPages
          ? await fontLeaks(doc, { textDoc: widened || doc, boxes, pictures, measure })
          : { characters: 0, pages: [] }
        if (ac.signal.aborted) return
        const name = `redacted_${file.name}`
        const asked = built.pictures.length - built.forced.length
        const done = [`${asked === 1 ? '1 page was' : `${asked} pages were`} rebuilt as ${asked === 1 ? 'a picture' : 'pictures'} of what ${asked === 1 ? 'it shows' : 'they show'}, with the boxes painted in.`]
        if (built.forced.length) done.push(`${built.forced.length === 1 ? 'Page' : 'Pages'} ${built.forced.map(i => i + 1).join(', ')} could not be copied safely as ${built.forced.length === 1 ? 'it was' : 'they were'} (hidden layers, photos stored in the drawing, or content that could not be checked), so ${built.forced.length === 1 ? 'it was' : 'they were'} turned into ${built.forced.length === 1 ? 'a picture' : 'pictures'} too.`)
        if (built.photos) done.push(`Camera details (EXIF, GPS) were removed from ${built.photos === 1 ? '1 photo' : `${built.photos} photos`} on pages kept as text.`)
        // Each problem: what the user is told now, and what stays true if they download anyway.
        const warnings = []
        if (uncovered.length) warnings.push([`something you searched for on ${pageWord(uncovered)} is not under a box (a box was removed, or one is smaller than the match), so it can still be read in the picture of ${uncovered.length === 1 ? 'that page' : 'those pages'}. Add boxes there and redact again, or download this file anyway.`, `something you searched for can still be read on ${pageWord(uncovered)}`])
        if (remaining.length) warnings.push([`something you searched for still appears as text on ${pageWord(remaining)}, which ${remaining.length === 1 ? 'has' : 'have'} no boxes (they were removed, or the search could not place them). Add boxes there and redact again, or download this file anyway.`, `something you searched for is still readable as text on ${pageWord(remaining)}`])
        if (!wideCheck) warnings.push(['the text outside the visible part of the pages kept as text could not be checked.', 'the text outside the visible part of the pages kept as text was not checked'])
        if (leak.characters) warnings.push([`fonts that ${pageWord(leak.pages)} share with the redacted parts still hold ${leak.characters === 1 ? '1 character' : `${leak.characters} characters`} that only the removed text used (for example in a name). Someone could list those characters from the file, though not the words or their order. Rebuild ${leak.pages.length === 1 ? 'that page' : 'those pages'} as ${leak.pages.length === 1 ? 'a picture' : 'pictures'} too to remove them, or download this file anyway.`, `fonts on ${pageWord(leak.pages)} still hold ${leak.characters === 1 ? '1 character' : `${leak.characters} characters`} that only the removed text used`])
        if (warnings.length) {
          // Not saved yet: tell the user first, and let them decide.
          setHeld({ bytes: built.bytes, name, warnings: warnings.map(w => w[1]), fontPages: leak.characters ? leak.pages : [] })
          setResult({ severity: 'warning', text: `Not downloaded yet: ${warnings.map(w => w[0]).join(' Also, ')} ${done.join(' ')}` })
        } else {
          downloadData(built.bytes, name, 'application/pdf')
          setResult({ severity: 'success', text: `Redacted and downloaded. ${done.join(' ')}` })
        }
      } finally {
        await check.destroy()
        await wideCheck?.destroy()
      }
    } catch (e) {
      if (ac.signal.aborted || e?.name === 'AbortError') return
      if (e instanceof PdfPasswordError) setResult({ severity: 'error', text: 'This PDF could not be decrypted with its password.' })
      else setResult({ severity: 'error', text: plainMessage(e, 'The PDF could not be redacted. It may be damaged: open it in a PDF viewer, save it as a new PDF, and try that file.') })
    } finally {
      if (controller.current === ac) { setBusy(false); setProgress(null) }
    }
  }

  const clear = all => {
    setBoxes(prev => {
      if (all) return new Map()
      const next = new Map(prev)
      next.delete(pageNum)
      return next
    })
    // Pages marked for hidden text or shared fonts are unmarked too.
    const without = prev => (all ? new Set() : new Set([...prev].filter(n => n !== pageNum)))
    setHidden(without)
    setExtra(without)
    setSelected(null)
    changed()
  }

  const downloadHeld = () => {
    if (!held) return
    downloadData(held.bytes, held.name, 'application/pdf')
    setHeld(null)
    setResult({ severity: 'warning', text: `Downloaded anyway. In this file, ${held.warnings.join('; ')}.` })
  }

  /** The remedy for shared fonts: those kept pages become pictures too, and the file is built again. */
  const rebuildFontPages = () => {
    if (!held?.fontPages.length) return
    const next = new Set([...extra, ...held.fontPages])
    setExtra(next)
    apply(next)
  }

  const marked = [...new Set([...hidden, ...extra])].filter(n => !pagesWithBoxes.includes(n)).sort((a, b) => a - b)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <FilePreview file={file} onRemove={busy ? undefined : onClose} />
        <Typography variant="subtitle2" fontWeight={700}>Find and mark</Typography>
        <TextField
          label="Words or phrases to redact (one per line)" multiline minRows={2} maxRows={6} fullWidth size="small"
          value={find.terms} onChange={e => setFind(f => ({ ...f, terms: e.target.value }))}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
          <FormControlLabel control={<Checkbox size="small" checked={find.matchCase} onChange={e => setFind(f => ({ ...f, matchCase: e.target.checked }))} />} label={<Typography variant="body2">Match case</Typography>} />
          <FormControlLabel control={<Checkbox size="small" checked={find.wholeWord} onChange={e => setFind(f => ({ ...f, wholeWord: e.target.checked }))} />} label={<Typography variant="body2">Whole words</Typography>} />
          <FormControlLabel control={<Checkbox size="small" checked={find.emails} onChange={e => setFind(f => ({ ...f, emails: e.target.checked }))} />} label={<Typography variant="body2">Email addresses</Typography>} />
          <FormControlLabel control={<Checkbox size="small" checked={find.phones} onChange={e => setFind(f => ({ ...f, phones: e.target.checked }))} />} label={<Typography variant="body2">Phone numbers</Typography>} />
          <FormControlLabel control={<Checkbox size="small" checked={find.cards} onChange={e => setFind(f => ({ ...f, cards: e.target.checked }))} />} label={<Typography variant="body2">Card numbers</Typography>} />
        </Box>
        <Button variant="outlined" onClick={runFind} disabled={!!searching || busy} startIcon={searching ? <CircularProgress size={14} /> : null} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          {searching ? `Searching… page ${searching.done} of ${numPages}` : 'Mark every match'}
        </Button>
        {findNote && <Alert severity={findNote.severity} variant="outlined">{findNote.text}</Alert>}
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <IconButton size="small" aria-label="Previous page" disabled={pageNum <= 1} onClick={() => goTo(pageNum - 1)}><NavigateBeforeIcon /></IconButton>
          <TextField size="small" label="Page" value={pageInput} onChange={e => setPageInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') goTo(Number(pageInput)) }} onBlur={() => goTo(Number(pageInput))} slotProps={{ htmlInput: { inputMode: 'numeric', style: { width: 48 } } }} />
          <Typography variant="body2" color="text.secondary">of {numPages}</Typography>
          <IconButton size="small" aria-label="Next page" disabled={pageNum >= numPages} onClick={() => goTo(pageNum + 1)}><NavigateNextIcon /></IconButton>
          <ToggleButtonGroup size="small" exclusive value={drawing ? 'draw' : 'select'} onChange={(_, v) => { if (v) setDrawing(v === 'draw') }} aria-label="Mouse mode">
            <ToggleButton value="draw" sx={{ textTransform: 'none' }}>Draw boxes</ToggleButton>
            <ToggleButton value="select" sx={{ textTransform: 'none' }}>Select and scroll</ToggleButton>
          </ToggleButtonGroup>
          <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
            <Button size="small" color="inherit" disabled={!pageBoxes.length && !hidden.has(pageNum) && !extra.has(pageNum)} onClick={() => clear(false)} sx={{ textTransform: 'none' }}>Clear this page</Button>
            <Button size="small" color="inherit" disabled={!total && !hidden.size && !extra.size} onClick={() => clear(true)} sx={{ textTransform: 'none' }}>Clear all</Button>
          </Box>
        </Box>
        <Typography variant="caption" color="text.secondary">
          {drawing ? 'Drag on the page to cover an area. ' : 'Tap a box to select it. '}Select a box and press Delete, or use its × button, to remove it.
          {pagesWithBoxes.length ? ` Boxes on ${pageWord(pagesWithBoxes)}.` : ''}
          {marked.length ? ` ${marked.length === 1 ? 'Page' : 'Pages'} ${marked.slice(0, 30).join(', ')}${marked.length > 30 ? ', …' : ''} will also be rebuilt as ${marked.length === 1 ? 'a picture' : 'pictures'} (matches outside the visible part, or fonts shared with the redacted text).` : ''}
        </Typography>
        <Box
          ref={holder}
          tabIndex={0}
          onKeyDown={e => { if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); removeBox(selected) } }}
          sx={{ bgcolor: '#e9ecf1', borderRadius: 2, p: 1, display: 'flex', justifyContent: 'center', overflow: 'auto', outline: 'none' }}
        >
          <Box sx={{ position: 'relative', lineHeight: 0, boxShadow: '0 1px 4px rgba(15,23,42,.25)' }}>
            <canvas ref={canvasRef} role="img" aria-label={`Page ${pageNum}`} style={{ display: 'block', background: '#fff' }} />
            <Box
              ref={overlay}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              sx={{ position: 'absolute', inset: 0, cursor: drawing ? 'crosshair' : 'default', touchAction: drawing ? 'none' : 'auto' }}
            >
              {[...pageBoxes, ...(draft ? [{ ...draft, id: 'draft' }] : [])].map(b => (
                <Box
                  key={b.id}
                  onPointerDown={e => { if (b.id !== 'draft' && !drawing) { e.stopPropagation(); setSelected(b.id) } }}
                  sx={{
                    position: 'absolute', left: b.x * display, top: b.y * display, width: b.width * display, height: b.height * display,
                    bgcolor: 'rgba(0,0,0,.72)', outline: selected === b.id ? '3px solid #e5322d' : '1px solid #e5322d', cursor: drawing ? 'crosshair' : 'pointer',
                  }}
                >
                  {selected === b.id && (
                    <IconButton size="small" aria-label="Remove this box" onPointerDown={e => e.stopPropagation()} onClick={() => removeBox(b.id)} sx={{ position: 'absolute', right: -14, top: -14, bgcolor: '#e5322d', color: '#fff', width: 24, height: 24, '&:hover': { bgcolor: '#c0281f' } }}>
                      <CloseIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  )}
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
          <TextField select size="small" label="Picture quality of redacted pages" value={dpi} onChange={e => setDpi(Number(e.target.value))}>
            {DPIS.map(d => <MenuItem key={d.value} value={d.value}>{d.label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Picture format" value={format} onChange={e => setFormat(e.target.value)}>
            <MenuItem value="png">PNG (crisp text)</MenuItem>
            <MenuItem value="jpeg">JPEG (smaller for scans and photos)</MenuItem>
          </TextField>
        </Box>
        <Box component="ul" sx={{ m: 0, pl: 2.5, color: 'text.secondary', typography: 'caption', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <li>Pages with boxes are rebuilt as pictures of what they show, with the boxes painted in solid black. The text, images and drawings under the boxes, and anything outside the visible part of the page, are removed, not hidden. The rest of those pages stays visible, but their text can no longer be selected or searched.</li>
          <li>Comments, stamps, links and form fields (with the values typed into them) are left out of every page, so the preview does not show them either: the search cannot read their text. To keep filled-in form values, flatten the form first with Flatten PDF, then redact the flattened copy.</li>
          <li>Pages without boxes are copied as text, without bookmarks, attached files or document properties, and their photos lose their camera details (EXIF, GPS). Pages with layers that can be hidden, photos stored inside the drawing, or content that cannot be checked become pictures too.</li>
          <li>Search finds text stored as text, including text a crop hides (that page then becomes a picture of what it shows). Cover scanned pages and text inside pictures by drawing boxes, and check every box before you redact. Before the file is saved, every search you made is run again, on the pages kept as text and against the boxes on the others, and you are told if fonts the kept pages share with the redacted parts still hold characters only the removed text used.</li>
          {encrypted && <li>This PDF is protected (a password or restrictions); the redacted copy is not. Use Protect PDF on it if it needs a password.</li>}
          <li>Nothing is uploaded: the redaction happens in your browser.</li>
        </Box>
        {busy && progress && (
          <Box>
            <Typography variant="caption" color="text.secondary">{progress.label}</Typography>
            <LinearProgress variant="determinate" value={Math.round(progress.fraction * 100)} sx={{ height: 6, borderRadius: 3 }} />
          </Box>
        )}
        {result && <Alert severity={result.severity} variant="outlined">{result.text}</Alert>}
        {held && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {held.fontPages.length > 0 && (
              <Button variant="contained" disableElevation color="warning" onClick={rebuildFontPages} disabled={busy} sx={{ textTransform: 'none' }}>
                Rebuild {held.fontPages.length === 1 ? `page ${held.fontPages[0]} as a picture` : `${held.fontPages.length} pages as pictures`} and check again
              </Button>
            )}
            <Button variant="outlined" color="warning" onClick={downloadHeld} disabled={busy} sx={{ textTransform: 'none' }}>
              Download anyway
            </Button>
          </Box>
        )}
        <DownloadButton
          onClick={() => apply()}
          disabled={(!total && !hidden.size) || busy || !!searching}
          label={busy ? 'Redacting…' : total ? `Redact ${total} ${total === 1 ? 'area' : 'areas'} & download` : hidden.size ? 'Redact & download' : 'Draw or find something to redact'}
        />
      </Paper>
    </Box>
  )
}

export default function RedactPdfTool() {
  const pdf = usePdfDocument()
  if (!pdf.file) return <UploadZone accept=".pdf,application/pdf" onFiles={files => pdf.open(files[0])} label="Drop a PDF to redact" />
  if (pdf.needsPassword) return <PasswordPrompt fileName={pdf.file.name} error={pdf.error} busy={pdf.loading} onUnlock={pdf.unlock} onCancel={pdf.close} />
  if (pdf.error) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Alert severity="error" variant="outlined">{pdf.error}</Alert>
        <Button variant="outlined" onClick={pdf.close} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>Choose another file</Button>
      </Box>
    )
  }
  if (!pdf.doc) return <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 6, justifyContent: 'center', color: 'text.secondary' }}><CircularProgress size={20} /><Typography variant="body2">Opening…</Typography></Box>
  return <Redactor key={pdf.file.name + pdf.file.size} doc={pdf.doc} file={pdf.file} bytes={pdf.bytes} password={pdf.password} onClose={pdf.close} />
}
