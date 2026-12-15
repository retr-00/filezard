// Text & Emoji Favicon: a favicon made from one or two letters or an emoji on a coloured
// shape. Shows it at real favicon sizes and in a browser tab, and saves favicon.ico, the
// PNG sizes, a scalable favicon.svg, a web manifest and the HTML tags. The drawing and the
// file set come from src/specs/image/image-make-icons.js (tested in Node).
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, TextField, Alert } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import { OptionsForm, defaultsFor, effectiveValues, CopyButton, downloadData, SpecNotes, panelSx, monoStyle } from '../../shells/common'
import { textFaviconOptions, paintTextIcon, textIconSvg, faviconFiles, faviconHtml, iconText } from '../../../specs/image/image-make-icons.js'
import { buildIco } from '../../../specs/image/image-make-ico.js'
import { createCanvas, canvasToBlob } from '../../../specs/image/image-make-raster.js'

const PREVIEW_SIZES = [16, 32, 48, 64, 180]
const primarySx = { textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }

/** PNG bytes of the icon at one size; opaque icons get a full square background. */
async function renderPng(size, o, { opaque = false } = {}) {
  const canvas = createCanvas(size, size)
  paintTextIcon(canvas.getContext('2d'), size, opaque ? { ...o, shape: 'square' } : o)
  return new Uint8Array(await (await canvasToBlob(canvas, 'image/png')).arrayBuffer())
}

function IconCanvas({ size, values, display = size, label }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    canvas.width = size
    canvas.height = size
    paintTextIcon(canvas.getContext('2d'), size, values)
  }, [size, values])
  return <canvas ref={ref} aria-label={label} style={{ width: display, height: display, imageRendering: display > size ? 'pixelated' : 'auto', display: 'block' }} />
}

export default function TextFaviconTool() {
  const [options, setOptions] = useState(() => defaultsFor(textFaviconOptions))
  const values = useMemo(() => effectiveValues(textFaviconOptions, options), [options])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const html = useMemo(() => faviconHtml(values, { svg: true }), [values])
  const empty = !iconText(values.text)

  const save = async (what) => {
    setBusy(true)
    setError('')
    try {
      if (what === 'ico') {
        const images = []
        for (const size of [16, 32, 48]) images.push({ png: await renderPng(size, values) })
        downloadData(buildIco(images), 'favicon.ico', 'image/x-icon')
      } else if (what === 'svg') {
        downloadData(textIconSvg(values), 'favicon.svg', 'image/svg+xml')
      } else {
        const files = await faviconFiles((size, variant) => renderPng(size, values, variant), values)
        const { default: JSZip } = await import('jszip')
        const zip = new JSZip()
        for (const file of files) zip.file(file.name, file.data)
        zip.file('favicon.svg', textIconSvg(values))
        zip.file('favicon-tags.html', html)
        downloadData(await zip.generateAsync({ type: 'blob' }), 'favicon.zip')
      }
    } catch (e) {
      setError(e?.message || 'The files could not be made.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', p: 2, borderRadius: 2, bgcolor: '#f3f4f6' }}>
          <IconCanvas size={256} display={128} values={values} label="Large preview of the icon" />
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            {PREVIEW_SIZES.slice(0, 4).map(size => (
              <Box key={size} sx={{ textAlign: 'center' }}>
                <IconCanvas size={size} values={values} label={`${size} pixel version`} />
                <Typography variant="caption" color="text.secondary">{size}px</Typography>
              </Box>
            ))}
          </Box>
          {/* How it looks in a browser tab, at the real 16 pixel size. */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.75, bgcolor: '#fff', borderRadius: '8px 8px 0 0', border: '1px solid #ddd', borderBottom: 'none', minWidth: 180 }} aria-label="Browser tab preview">
            <IconCanvas size={32} display={16} values={values} label="Icon in a browser tab" />
            <Typography variant="body2" noWrap sx={{ fontSize: '0.8rem' }}>{values.appName?.trim() || 'My website'}</Typography>
          </Box>
        </Box>

        <OptionsForm options={textFaviconOptions} values={options} onChange={setOptions} />
        <SpecNotes notes={[
          'The PNG and ICO files are drawn with the fonts on this device, so emoji look the way your system draws them.',
          'favicon.svg draws the text with each visitor’s own fonts, so it can look a little different elsewhere; the PNG and ICO files never change.',
        ]} />
        {empty && <Alert severity="info" variant="outlined">Type a letter, a number or an emoji.</Alert>}
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" size="small" startIcon={<DownloadIcon />} disabled={busy || empty} onClick={() => save('zip')} sx={primarySx}>
            {busy ? 'Working…' : 'Download all files (ZIP)'}
          </Button>
          <Button variant="outlined" size="small" startIcon={<DownloadIcon />} disabled={busy || empty} onClick={() => save('ico')} sx={{ textTransform: 'none' }}>favicon.ico</Button>
          <Button variant="outlined" size="small" startIcon={<DownloadIcon />} disabled={busy || empty} onClick={() => save('svg')} sx={{ textTransform: 'none' }}>favicon.svg</Button>
        </Box>
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="HTML for the <head> of your pages"
          value={html}
          multiline
          minRows={4}
          fullWidth
          slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: monoStyle } }}
        />
        <Box sx={{ display: 'flex', gap: 1 }}>
          <CopyButton text={html} />
        </Box>
        <Typography variant="caption" color="text.secondary">
          The ZIP holds favicon.ico (16, 32 and 48 px), favicon.svg, PNG icons at 16, 32, 180, 192 and 512 px and site.webmanifest. Put them in the root folder of your site.
        </Typography>
      </Paper>
    </Box>
  )
}
