// Shell for file-in / file-out tools, file inspectors and file generators.
//
// spec = {
//   accept: string                 e.g. '.pdf,application/pdf' (required unless files: false)
//   files?: false                  generator mode: no input files; run() gets [] (tone and test-file generators)
//   multiple?: boolean             default false
//   minFiles?: number              default 1
//   maxFiles?: number              files beyond this are left out, with a message (e.g. 2 for a comparison)
//   ordered?: boolean              show move up/down controls (merge-style tools)
//   dropLabel?: string
//   options?: Option[]
//   fixed?: object                 values set by preset() (src/specs/util.js); their options are not shown
//   notes?: string | string[]      always shown (limits, what happens to the file)
//   auto?: boolean                 run as soon as files or options change (inspectors); otherwise a button.
//                                  While an auto run repeats, the previous result stays on screen.
//   actionLabel?: string           default 'Process' ('Generate' when files: false)
//   monospace?: boolean            monospace result text (hex dumps, checksums); long lines scroll sideways
//   previews?: boolean             default true: image, audio and video outputs get an inline preview
//                                  (skipped for formats this browser cannot play)
//   columns?: number               option grid columns, default 2
//   zipName?: string               name of the "Download all" ZIP, default 'files.zip'
//   run(files: File[], options, { progress(fraction, label?), signal: AbortSignal }) => Promise<{
//     outputs?: [{ name, data: Uint8Array | Blob | string, type? }],   type = MIME type of the file
//     stats?: [{ label, value }], table?: { columns, rows }, text?: string, textLabel?: string,
//     textFilename?: string,       adds a Download button for `text`
//     textType?: string,           its MIME type, default text/plain (text/csv, application/json, text/html…)
//     monospace?: boolean,         monospace `text` for this result only
//     error?: string, note?: string,
//   }>
//   `signal` is aborted when the user presses Stop, starts another run or leaves the page. Long
//   loops should check signal.aborted (or call signal.throwIfAborted()) between steps; whatever
//   they return after an abort is ignored.
//   Read files with `await file.arrayBuffer()` / `file.text()` so the logic also runs in Node tests.
// }
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, IconButton, LinearProgress, Typography, TextField } from '@mui/material'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import DownloadIcon from '@mui/icons-material/Download'
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined'
import UploadZone, { DownloadButton, FilePreview } from '../../components/UploadZone'
import { previewUrl } from '../../utils/imagePreview.js'
import {
  OptionsForm, defaultsFor, effectiveValues, downloadData, StatGrid, ResultTable, CopyButton, DownloadTextButton,
  SpecNotes, uniqueFileNames, nextPaint, panelSx, monoStyle,
} from './common'

const PREVIEW_LIMIT = { image: 24, audio: 6, video: 4 }
const EXT_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
  svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg', mkv: 'video/x-matroska',
}

function sizeLabel(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function typeOf(out) {
  if (out.type) return out.type
  if (out.data instanceof Blob && out.data.type) return out.data.type
  const ext = /\.([a-z0-9]+)$/i.exec(out.name || '')?.[1]?.toLowerCase()
  return (ext && EXT_TYPES[ext]) || ''
}

/** Turns every output into a Blob once, so previews and downloads share the same bytes. */
function normaliseResult(out) {
  if (!out?.outputs?.length) return out || {}
  return {
    ...out,
    outputs: out.outputs.map((o) => {
      const type = typeOf(o)
      if (o.data instanceof Blob) return { ...o, type, data: o.data }
      return { ...o, type, data: new Blob([o.data], { type: type || 'application/octet-stream' }) }
    }),
  }
}

const playable = new Map()
/** Whether this browser can play a media type at all (Matroska audio, for example, often not). */
function canPlay(kind, type) {
  const key = `${kind}|${type}`
  if (!playable.has(key)) {
    let ok = true
    try {
      const element = document.createElement(kind)
      // Chrome reports '' for QuickTime but plays H.264/AAC .mov files as MP4.
      ok = element.canPlayType(type) !== '' || (type === 'video/quicktime' && element.canPlayType('video/mp4') !== '')
    } catch { ok = true }
    playable.set(key, ok)
  }
  return playable.get(key)
}

function previewKind(type) {
  if (/^image\//.test(type)) return 'image'
  if (/^audio\//.test(type)) return canPlay('audio', type) ? 'audio' : null
  if (/^video\//.test(type)) return canPlay('video', type) ? 'video' : null
  return null
}

function OutputPreview({ blob, kind, name }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    // SVG outputs get a data: URL so they can never run as this site (see utils/imagePreview.js).
    let cancelled = false
    let revoke = () => {}
    previewUrl(blob).then((p) => {
      if (cancelled) p.revoke()
      else { revoke = p.revoke; setUrl(p.url) }
    }).catch(() => {})
    return () => { cancelled = true; revoke() }
  }, [blob])
  if (!url) return null
  if (kind === 'image') {
    return (
      <Box sx={{ mt: 1, p: 0.5, borderRadius: 1.5, display: 'inline-block', bgcolor: '#f3f4f6', backgroundImage: 'linear-gradient(45deg,#e5e7eb 25%,transparent 25%),linear-gradient(-45deg,#e5e7eb 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e7eb 75%),linear-gradient(-45deg,transparent 75%,#e5e7eb 75%)', backgroundSize: '12px 12px', backgroundPosition: '0 0,0 6px,6px -6px,-6px 0' }}>
        <img src={url} alt={`Preview of ${name}`} style={{ display: 'block', maxWidth: '100%', maxHeight: 220 }} />
      </Box>
    )
  }
  if (kind === 'audio') return <audio controls preload="metadata" src={url} style={{ width: '100%', marginTop: 8 }} aria-label={`Play ${name}`} />
  return <video controls preload="metadata" playsInline src={url} style={{ display: 'block', maxWidth: '100%', maxHeight: 360, marginTop: 8, borderRadius: 8, background: '#000' }} aria-label={`Play ${name}`} />
}

export default function FileTool({ spec }) {
  const generator = spec.files === false
  const multiple = !!spec.multiple
  const minFiles = generator ? 0 : (spec.minFiles || 1)
  const maxFiles = spec.maxFiles > 0 ? spec.maxFiles : Infinity
  const [files, setFiles] = useState([])
  const [options, setOptions] = useState(() => defaultsFor(spec.options))
  const values = useMemo(() => effectiveValues(spec.options, options, spec.fixed), [spec, options])
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const [stopped, setStopped] = useState(false)
  const [limitNote, setLimitNote] = useState('')
  const runId = useRef(0)
  const controller = useRef(null)

  useEffect(() => () => controller.current?.abort(), [])

  const run = async ({ keep = false } = {}) => {
    if (files.length < minFiles) return
    controller.current?.abort()
    const ac = new AbortController()
    controller.current = ac
    const id = ++runId.current
    setBusy(true)
    setStopped(false)
    if (!keep) setResult(null)
    setProgress(null)
    await nextPaint()
    if (id !== runId.current) return
    try {
      const out = await spec.run(files, values, {
        progress: (fraction, label) => { if (id === runId.current) setProgress({ fraction, label }) },
        signal: ac.signal,
      })
      if (id === runId.current && !ac.signal.aborted) setResult(normaliseResult(out))
    } catch (e) {
      if (id === runId.current && !ac.signal.aborted) setResult({ error: e?.message || String(e) })
    } finally {
      if (id === runId.current) { setBusy(false); setProgress(null) }
    }
  }

  const stop = () => {
    controller.current?.abort()
    runId.current++
    setBusy(false)
    setProgress(null)
    setResult(null)
    setStopped(true)
  }

  useEffect(() => {
    if (!spec.auto || files.length < minFiles) return undefined
    const t = setTimeout(() => run({ keep: true }), 120)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, values])

  const clearRun = () => {
    controller.current?.abort()
    runId.current++
    setBusy(false)
    setProgress(null)
    setResult(null)
    setStopped(false)
  }

  const addFiles = (list) => {
    clearRun()
    let next = multiple ? [...files, ...list] : list.slice(0, 1)
    if (next.length > maxFiles) {
      setLimitNote(`Only ${maxFiles} file${maxFiles === 1 ? '' : 's'} can be used here, so ${next.length - maxFiles} ${next.length - maxFiles === 1 ? 'was' : 'were'} left out.`)
      next = next.slice(0, maxFiles)
    } else {
      setLimitNote('')
    }
    setFiles(next)
  }

  const removeFile = (index) => {
    clearRun()
    setLimitNote('')
    setFiles(prev => prev.filter((_, k) => k !== index))
  }

  const move = (i, delta) => {
    setFiles(prev => {
      const next = [...prev]
      const j = i + delta
      if (j < 0 || j >= next.length) return prev
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }

  const downloadAll = async () => {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    const names = uniqueFileNames(result.outputs.map(out => out.name))
    result.outputs.forEach((out, i) => zip.file(names[i], out.data))
    downloadData(await zip.generateAsync({ type: 'blob' }), spec.zipName || 'files.zip')
  }

  if (!generator && !files.length) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept={spec.accept} multiple={multiple} onFiles={addFiles} label={spec.dropLabel || (multiple ? 'Drop files here' : 'Drop a file here')} />
        {limitNote && <Alert severity="info" variant="outlined">{limitNote}</Alert>}
        <SpecNotes notes={spec.notes} />
      </Box>
    )
  }

  const mono = spec.monospace || result?.monospace
  const showPreviews = spec.previews !== false
  const previewCount = { image: 0, audio: 0, video: 0 }
  const outputs = result?.outputs || []
  const previewable = outputs.map((out) => {
    const kind = showPreviews ? previewKind(out.type) : null
    if (!kind || previewCount[kind] >= PREVIEW_LIMIT[kind]) return null
    previewCount[kind]++
    return kind
  })
  const hiddenPreviews = showPreviews && outputs.some((out, i) => previewKind(out.type) && !previewable[i])

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        {!generator && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {files.map((file, i) => (
              <Box key={`${file.name}-${i}`} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <FilePreview file={file} onRemove={() => removeFile(i)} />
                </Box>
                {spec.ordered && files.length > 1 && (
                  <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                    <IconButton size="small" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
                    <IconButton size="small" aria-label="Move down" disabled={i === files.length - 1} onClick={() => move(i, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
                  </Box>
                )}
              </Box>
            ))}
            {multiple && files.length < maxFiles && (
              <Button component="label" size="small" sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
                Add more files
                <input hidden type="file" accept={spec.accept} multiple onChange={e => { addFiles(Array.from(e.target.files || [])); e.target.value = '' }} />
              </Button>
            )}
            {files.length < minFiles && (
              <Typography variant="caption" color="text.secondary">Add at least {minFiles} files.</Typography>
            )}
            {limitNote && <Alert severity="info" variant="outlined">{limitNote}</Alert>}
          </Box>
        )}

        <OptionsForm options={spec.options} values={options} onChange={setOptions} fixed={spec.fixed} columns={spec.columns || 2} />
        <SpecNotes notes={spec.notes} />

        {busy && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="caption" color="text.secondary">{progress?.label || 'Working…'}</Typography>
              <LinearProgress variant={progress ? 'determinate' : 'indeterminate'} value={progress ? Math.round(Math.min(1, Math.max(0, progress.fraction)) * 100) : undefined} sx={{ height: 6, borderRadius: 3 }} />
            </Box>
            <Button size="small" variant="outlined" color="inherit" startIcon={<StopCircleOutlinedIcon />} onClick={stop} sx={{ textTransform: 'none', flexShrink: 0 }}>
              Stop
            </Button>
          </Box>
        )}

        {!spec.auto && (
          <DownloadButton onClick={() => run()} disabled={busy || files.length < minFiles} label={busy ? 'Working…' : (spec.actionLabel || (generator ? 'Generate' : 'Process'))} />
        )}
        {!generator && (
          <Button size="small" color="inherit" disabled={busy} onClick={() => { clearRun(); setLimitNote(''); setFiles([]) }} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
            Start over
          </Button>
        )}
      </Paper>

      {stopped && <Alert severity="info" variant="outlined">Stopped. Nothing was finished, so there is nothing to download.</Alert>}
      {result?.error && <Alert severity="error" variant="outlined">{result.error}</Alert>}
      {result?.note && <Alert severity="info" variant="outlined">{result.note}</Alert>}
      {result?.stats?.length > 0 && <StatGrid stats={result.stats} />}
      {result?.table && <ResultTable table={result.table} />}
      {result?.text !== undefined && result?.text !== null && (
        <Paper variant="outlined" sx={panelSx}>
          {mono ? (
            // Hex dumps and tables keep their columns: a scrolling block, not a wrapping text box.
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>{result.textLabel || 'Result'}</Typography>
              <Box
                component="pre"
                tabIndex={0}
                aria-label={result.textLabel || 'Result'}
                sx={{ ...monoStyle, m: 0, p: 1.5, maxHeight: 480, overflow: 'auto', whiteSpace: 'pre', border: '1px solid', borderColor: 'grey.300', borderRadius: 1, bgcolor: '#fafafa' }}
              >
                {result.text}
              </Box>
            </Box>
          ) : (
            <TextField label={result.textLabel || 'Result'} value={result.text} multiline minRows={6} maxRows={24} fullWidth slotProps={{ htmlInput: { readOnly: true, spellCheck: false } }} />
          )}
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <CopyButton text={result.text} />
            {result.textFilename && <DownloadTextButton text={result.text} filename={result.textFilename} type={result.textType || 'text/plain'} />}
          </Box>
        </Paper>
      )}
      {outputs.length > 0 && (
        <Paper variant="outlined" sx={panelSx}>
          {outputs.map((out, i) => (
            <Box key={i}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" fontWeight={600} noWrap title={out.name}>{out.name}</Typography>
                  <Typography variant="caption" color="text.secondary">{sizeLabel(out.data.size)}</Typography>
                </Box>
                <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(out.data, out.name, out.type)} sx={{ textTransform: 'none', flexShrink: 0 }}>
                  Download
                </Button>
              </Box>
              {previewable[i] && <OutputPreview blob={out.data} kind={previewable[i]} name={out.name} />}
            </Box>
          ))}
          {hiddenPreviews && (
            <Typography variant="caption" color="text.secondary">Previews are shown for the first few files only; every file can still be downloaded.</Typography>
          )}
          {outputs.length > 1 && <DownloadButton onClick={downloadAll} label={`Download all ${outputs.length} files (ZIP)`} />}
        </Paper>
      )}
    </Box>
  )
}
