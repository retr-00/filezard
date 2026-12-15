// Shell for visual generators: CSS effects, SVG graphics and canvas images.
//
// spec = {
//   options?: Option[]
//   fixed?: object                       values set by preset() (src/specs/util.js); their options are not shown
//   render?(options) => {
//     previewStyle?: object        React style for the preview element (CSS generators)
//     previewText?: string         text inside that element
//     svg?: string                 complete <svg> markup; shown through <img>, so scripts never run
//     code?: [{ label, text, filename?, type? }]   snippets with copy/download buttons;
//                                  type is the download's MIME type (default text/plain, e.g. text/vcard)
//     background?: string          preview stage background
//   }
//   canvas?: { size(options) => { width, height }, paint(ctx, options, size), debounce?: ms }   raster output;
//                                  the object size() returns is passed to paint() unchanged, so it may
//                                  carry layout worked out in size(). Paints are batched (debounce, default 0).
//   randomize?(options) => options       shows a "Shuffle" button
//   downloads?: { png?: boolean, svg?: boolean }   default: png when canvas or svg, svg when svg
//   filename?: string                    base name for downloads
//   notes?: string | string[]            always shown under the options
//   columns?: number                     option grid columns, default 2
// randomize() may return keys that are not options (a seed, for example): they are kept in the
// values and passed to render() and paint().
// }
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, TextField, Alert } from '@mui/material'
import ShuffleIcon from '@mui/icons-material/Shuffle'
import DownloadIcon from '@mui/icons-material/Download'
import { OptionsForm, defaultsFor, effectiveValues, CopyButton, downloadData, SpecNotes, panelSx } from './common'

function svgToPng(svg, width, height) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = width || img.naturalWidth || 1024
      canvas.height = height || img.naturalHeight || 1024
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png')
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The SVG could not be rendered')) }
    img.src = url
  })
}

function svgSize(svg) {
  const w = svg.match(/<svg[^>]*\swidth="([\d.]+)/)
  const h = svg.match(/<svg[^>]*\sheight="([\d.]+)/)
  return { width: w ? Number(w[1]) : undefined, height: h ? Number(h[1]) : undefined }
}

export default function VisualTool({ spec }) {
  const [options, setOptions] = useState(() => defaultsFor(spec.options))
  const values = useMemo(() => effectiveValues(spec.options, options, spec.fixed), [spec, options])
  const [actionError, setError] = useState('')
  const canvasRef = useRef(null)
  const base = spec.filename || 'design'

  const { rendered, renderError } = useMemo(() => {
    try {
      return { rendered: spec.render ? spec.render(values) || {} : {}, renderError: '' }
    } catch (e) {
      return { rendered: {}, renderError: e?.message || String(e) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values])
  const error = renderError || actionError

  useEffect(() => {
    if (!spec.canvas || !canvasRef.current) return undefined
    // Batch quick changes (slider drags, typing) into one paint.
    const t = setTimeout(() => {
      const canvas = canvasRef.current
      if (!canvas) return
      try {
        const size = spec.canvas.size(values)
        canvas.width = size.width
        canvas.height = size.height
        const ctx = canvas.getContext('2d')
        ctx.clearRect(0, 0, size.width, size.height)
        spec.canvas.paint(ctx, values, size)
        setError('')
      } catch (e) {
        setError(e?.message || String(e))
      }
    }, spec.canvas.debounce ?? 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values])

  const svgUrl = rendered.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rendered.svg)}` : null
  const allowPng = spec.downloads?.png ?? Boolean(spec.canvas || rendered.svg)
  const allowSvg = spec.downloads?.svg ?? Boolean(rendered.svg)

  const downloadPng = async () => {
    try {
      if (spec.canvas) {
        canvasRef.current.toBlob(blob => blob && downloadData(blob, `${base}.png`), 'image/png')
      } else if (rendered.svg) {
        const { width, height } = svgSize(rendered.svg)
        downloadData(await svgToPng(rendered.svg, width, height), `${base}.png`)
      }
    } catch (e) {
      setError(e?.message || String(e))
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ minHeight: 220, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 3, overflow: 'hidden', background: rendered.background || '#f3f4f6' }}>
          {spec.canvas && <canvas ref={canvasRef} style={{ maxWidth: '100%', maxHeight: 420 }} aria-label="Preview" />}
          {!spec.canvas && svgUrl && <img src={svgUrl} alt="Preview" style={{ maxWidth: '100%', maxHeight: 420 }} />}
          {!spec.canvas && !svgUrl && rendered.previewStyle && (
            <Box style={rendered.previewStyle}>{rendered.previewText}</Box>
          )}
        </Box>

        <OptionsForm options={spec.options} values={options} onChange={setOptions} fixed={spec.fixed} columns={spec.columns || 2} />
        <SpecNotes notes={spec.notes} />

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {spec.randomize && (
            <Button variant="outlined" size="small" startIcon={<ShuffleIcon />} onClick={() => setOptions(o => spec.randomize(o))} sx={{ textTransform: 'none' }}>
              Shuffle
            </Button>
          )}
          {allowPng && (
            <Button variant="contained" size="small" startIcon={<DownloadIcon />} onClick={downloadPng} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>
              Download PNG
            </Button>
          )}
          {allowSvg && rendered.svg && (
            <Button variant="outlined" size="small" startIcon={<DownloadIcon />} onClick={() => downloadData(rendered.svg, `${base}.svg`, 'image/svg+xml')} sx={{ textTransform: 'none' }}>
              Download SVG
            </Button>
          )}
        </Box>
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      </Paper>

      {rendered.code?.map((block, i) => (
        <Paper key={i} variant="outlined" sx={panelSx}>
          <TextField
            label={block.label}
            value={block.text}
            multiline
            minRows={3}
            maxRows={20}
            fullWidth
            slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.82rem' } } }}
          />
          <Box sx={{ display: 'flex', gap: 1 }}>
            <CopyButton text={block.text} />
            {block.filename && (
              <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(block.text, block.filename, `${block.type || 'text/plain'};charset=utf-8`)} sx={{ textTransform: 'none' }}>
                Download
              </Button>
            )}
          </Box>
        </Paper>
      ))}
      {!rendered.code?.length && !spec.canvas && !svgUrl && !rendered.previewStyle && !error && (
        <Typography variant="body2" color="text.secondary">Adjust the options to generate a result.</Typography>
      )}
    </Box>
  )
}
