// Shell for per-image operations (filters, effects, frames, format presets).
//
// spec = {
//   options?: Option[]
//   fixed?: object          values set by preset() (src/specs/util.js); their options are not shown
//   notes?: string | string[]   always shown under the options
//   transform?(size: { width, height }, options, info: { scale, preview }) => { width, height, draw(ctx, source, drawInfo) }
//        geometry changes (borders, crops, rotation, padding, fixed output sizes). `source` is a canvas
//        holding the image. For the on-screen preview the shell may shrink a large result: it calls
//        ctx.scale(k, k) first and passes drawInfo = { scale: k } (1 for downloads). So draw() must
//        not call ctx.setTransform() or ctx.resetTransform() (use save/translate/rotate/scale/restore),
//        and lengths the context transform does not scale (ctx.filter blur radii, shadowBlur) must be
//        multiplied by drawInfo.scale.
//   apply?(imageData, options, info: { scale, preview }) => ImageData | void
//        pixel operation on { data, width, height }; mutate data in place or return a same-sized object.
//        Must not touch the DOM so it can be unit-tested in Node. `scale` < 1 while previewing a
//        downscaled copy: multiply radii and pixel sizes by it so the preview matches the result.
//        `preview` is true for the on-screen preview and false for downloads.
//   output?: {
//     type?: 'keep' | 'image/png' | 'image/jpeg' | 'image/webp'   default 'keep'
//     quality?: number          0-1 for JPEG and WebP, default 0.92
//     suffix?: string           added to the file name, default '_edited'
//     background?: string       fill behind transparent pixels when saving JPEG, default white
//   }   each field may also be a function (options, file) => value, e.g. type from a "Format" option
//   multiple?: boolean      default true (batch with ZIP download)
//   accept?: string         default 'image/*'
//   zipName?: string        name of the batch ZIP, default 'images.zip'
//   columns?: number        option grid columns, default 2
// Animated GIFs get a note that only their first frame is used.
// }
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Typography, Button, Alert, ToggleButton } from '@mui/material'
import UploadZone, { DownloadButton, FilePreview } from '../../components/UploadZone'
import { OptionsForm, defaultsFor, effectiveValues, downloadData, SpecNotes, uniqueFileNames, nextPaint, panelSx } from './common'

const PREVIEW_MAX = 1200
const RASTER_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

const DECODE_FAILED = 'This image could not be opened. It may be damaged, or in a format this browser cannot read (HEIC photos, for example, open only in Safari).'

async function decode(file) {
  try {
    return await createImageBitmap(file)
  } catch {
    // Some formats (for example SVG) only decode through an <img>.
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const canvas = makeCanvas(img.naturalWidth || 512, img.naturalHeight || 512)
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      return canvas
    } catch {
      const error = new Error(DECODE_FAILED)
      error.decodeFailed = true
      throw error
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

/**
 * True for GIFs with more than one frame (they are saved as their first frame). Walks the
 * GIF blocks and counts image descriptors; a loop block alone does not make a GIF animated.
 */
async function isAnimatedGif(file) {
  if (file.type !== 'image/gif' && !/\.gif$/i.test(file.name)) return false
  try {
    const b = new Uint8Array(await file.slice(0, 16 << 20).arrayBuffer())
    if (b.length < 13 || b[0] !== 0x47 || b[1] !== 0x49 || b[2] !== 0x46) return false
    let p = 13
    if (b[10] & 0x80) p += 3 * (2 << (b[10] & 7)) // global colour table
    const skipSubBlocks = () => { while (p < b.length && b[p] !== 0) p += b[p] + 1; p++ }
    let frames = 0
    while (p < b.length) {
      const block = b[p]
      if (block === 0x2c) { // image descriptor
        if (++frames > 1) return true
        const packed = b[p + 9]
        p += 10
        if (packed & 0x80) p += 3 * (2 << (packed & 7)) // local colour table
        p++ // LZW minimum code size
        skipSubBlocks()
      } else if (block === 0x21) { // extension
        p += 2
        skipSubBlocks()
      } else {
        break // trailer (0x3b) or damaged data
      }
    }
    return false
  } catch {
    return false
  }
}

/**
 * Runs the spec on a decoded image. maxSide (previews only) downscales the source and, after a
 * transform, caps the result so fixed-size outputs (for example 3840 × 2160) stay quick to preview.
 */
export function renderImage(bitmap, spec, options, maxSide) {
  const preview = Boolean(maxSide)
  const scale = maxSide ? Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height)) : 1
  let canvas = makeCanvas(bitmap.width * scale, bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  let applyScale = scale

  if (spec.transform) {
    const plan = spec.transform({ width: canvas.width, height: canvas.height }, options, { scale, preview })
    const k = preview ? Math.min(1, maxSide / Math.max(plan.width, plan.height)) : 1
    const next = makeCanvas(plan.width * k, plan.height * k)
    const ctx = next.getContext('2d')
    if (k < 1) ctx.scale(next.width / plan.width, next.height / plan.height)
    plan.draw(ctx, canvas, { scale: k })
    canvas = next
    applyScale = scale * k
  }
  if (spec.apply) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const out = spec.apply(imageData, options, { scale: applyScale, preview }) || imageData
    ctx.putImageData(out, 0, 0)
  }
  return canvas
}

/** output fields may be values or functions of (options, file). */
const outputField = (spec, key, options, file) => {
  const value = spec.output?.[key]
  return typeof value === 'function' ? value(options, file) : value
}

function outputType(spec, file, options) {
  const wanted = outputField(spec, 'type', options, file) || 'keep'
  if (wanted !== 'keep') return wanted
  return RASTER_TYPES.includes(file.type) ? file.type : 'image/png'
}

function flatten(canvas, background) {
  const out = makeCanvas(canvas.width, canvas.height)
  const ctx = out.getContext('2d')
  ctx.fillStyle = background || '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(canvas, 0, 0)
  return out
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('This browser could not encode the image.'))), type, quality)
  })
}

function outputName(file, type, suffix) {
  const base = file.name.replace(/\.[^.]+$/, '') || 'image'
  return `${base}${suffix ?? '_edited'}.${EXT[type] || 'png'}`
}

export default function ImageOpTool({ spec }) {
  const multiple = spec.multiple !== false
  const [files, setFiles] = useState([])
  const [selected, setSelected] = useState(0)
  const [options, setOptions] = useState(() => defaultsFor(spec.options))
  const values = useMemo(() => effectiveValues(spec.options, options, spec.fixed), [spec, options])
  const [showOriginal, setShowOriginal] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [animated, setAnimated] = useState(false)
  const bitmaps = useRef(new Map())
  const previewRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    Promise.all(files.map(isAnimatedGif)).then(flags => { if (!cancelled) setAnimated(flags.some(Boolean)) })
    return () => { cancelled = true }
  }, [files])

  const getBitmap = async (file) => {
    if (!bitmaps.current.has(file)) bitmaps.current.set(file, decode(file))
    return bitmaps.current.get(file)
  }

  const current = files[selected]

  useEffect(() => {
    if (!current) return undefined
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const bitmap = await getBitmap(current)
        if (cancelled) return
        const canvas = showOriginal ? renderImage(bitmap, {}, {}, PREVIEW_MAX) : renderImage(bitmap, spec, values, PREVIEW_MAX)
        const target = previewRef.current
        if (!target || cancelled) return
        target.width = canvas.width
        target.height = canvas.height
        target.getContext('2d').drawImage(canvas, 0, 0)
        setError('')
      } catch (e) {
        if (cancelled) return
        if (e?.decodeFailed) setError(e.message)
        else setError(e?.message ? `This image could not be processed: ${e.message}` : 'This image could not be processed.')
      }
    }, 120)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, values, showOriginal])

  const addFiles = (list) => {
    const images = list.filter(f => f.type.startsWith('image/') || /\.(svg|avif|heic|bmp|ico)$/i.test(f.name))
    if (!images.length) { setError('Please choose image files.'); return }
    setError('')
    setFiles(prev => (multiple ? [...prev, ...images] : images.slice(0, 1)))
  }

  const removeFile = (index) => {
    setFiles(prev => prev.filter((_, i) => i !== index))
    setSelected(0)
  }

  const processAll = async () => {
    setBusy(true)
    setError('')
    await nextPaint()
    try {
      const outputs = []
      for (const file of files) {
        const bitmap = await getBitmap(file)
        let canvas = renderImage(bitmap, spec, values)
        const type = outputType(spec, file, values)
        if (type === 'image/jpeg') canvas = flatten(canvas, outputField(spec, 'background', values, file))
        const blob = await toBlob(canvas, type, outputField(spec, 'quality', values, file) ?? 0.92)
        // A browser that cannot encode the wanted type (WebP in older Safari) returns PNG instead:
        // name the file after what it really is.
        const actual = blob.type && EXT[blob.type] ? blob.type : type
        outputs.push({ name: outputName(file, actual, outputField(spec, 'suffix', values, file)), blob })
      }
      if (outputs.length === 1) {
        downloadData(outputs[0].blob, outputs[0].name)
      } else {
        const { default: JSZip } = await import('jszip')
        const zip = new JSZip()
        const names = uniqueFileNames(outputs.map(out => out.name))
        outputs.forEach((out, i) => zip.file(names[i], out.blob))
        downloadData(await zip.generateAsync({ type: 'blob' }), spec.zipName || 'images.zip')
      }
    } catch (e) {
      setError(e?.message || 'Processing failed.')
    } finally {
      setBusy(false)
    }
  }

  if (!files.length) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept={spec.accept || 'image/*'} multiple={multiple} onFiles={addFiles} label={multiple ? 'Drop images here' : 'Drop an image here'} />
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ position: 'relative', bgcolor: '#f3f4f6', borderRadius: 2, p: 1, textAlign: 'center', backgroundImage: 'linear-gradient(45deg,#e5e7eb 25%,transparent 25%),linear-gradient(-45deg,#e5e7eb 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e7eb 75%),linear-gradient(-45deg,transparent 75%,#e5e7eb 75%)', backgroundSize: '16px 16px', backgroundPosition: '0 0,0 8px,8px -8px,-8px 0' }}>
          {/* After an error the old picture would be misleading, so it is faded out. */}
          <canvas ref={previewRef} style={{ maxWidth: '100%', maxHeight: 460, display: 'inline-block', opacity: error ? 0.25 : 1 }} aria-label="Preview" />
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.secondary">Preview{files.length > 1 ? ` of image ${selected + 1} of ${files.length}` : ''}. The download is processed at full size.</Typography>
          <ToggleButton value="original" size="small" selected={showOriginal} onChange={() => setShowOriginal(v => !v)} sx={{ textTransform: 'none', py: 0.25 }}>
            Show original
          </ToggleButton>
        </Box>

        <OptionsForm options={spec.options} values={options} onChange={setOptions} fixed={spec.fixed} columns={spec.columns || 2} />
        <SpecNotes notes={spec.notes} />

        {animated && <Alert severity="info" variant="outlined">Animated GIFs are saved as a still picture of their first frame.</Alert>}
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}

        <DownloadButton onClick={processAll} disabled={busy} label={busy ? 'Processing…' : files.length > 1 ? `Download ${files.length} images (ZIP)` : 'Download image'} />
      </Paper>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {files.map((file, i) => (
          <Box key={`${file.name}-${i}`} onClick={() => setSelected(i)} sx={{ cursor: 'pointer', outline: i === selected ? '2px solid #e5322d55' : 'none', borderRadius: 2.5 }}>
            <FilePreview file={file} onRemove={(e) => { e?.stopPropagation?.(); removeFile(i) }} />
          </Box>
        ))}
        {multiple && (
          <UploadZone accept={spec.accept || 'image/*'} multiple onFiles={addFiles}>
            <Button component="label" size="small" sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
              Add more images
              <input hidden type="file" accept={spec.accept || 'image/*'} multiple onChange={e => { addFiles(Array.from(e.target.files || [])); e.target.value = '' }} />
            </Button>
          </UploadZone>
        )}
        <Button size="small" color="inherit" onClick={() => { setFiles([]); setSelected(0) }} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          Start over
        </Button>
      </Box>
    </Box>
  )
}
