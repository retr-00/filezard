import React, { useState, useCallback } from 'react'
import UploadZone, { DownloadButton, Slider, ProgressBar } from '../../components/UploadZone'
import { renderPdfPageToCanvas, getPdfPageCount } from '../../utils/pdfUtils'
import { downloadBlob } from '../../utils/imageUtils'
import { Paper, Box, Typography, Button, Chip } from '@mui/material'

export default function PdfToImageTool() {
  const [file, setFile] = useState(null)
  const [pageCount, setPageCount] = useState(0)
  const [scale, setScale] = useState(2)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [previews, setPreviews] = useState([])

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const count = await getPdfPageCount(f)
    setPageCount(count)
    setPreviews([])

    const previewPages = []
    const previewCount = Math.min(count, 6)
    for (let i = 1; i <= previewCount; i++) {
      const canvas = await renderPdfPageToCanvas(f, i, 1)
      previewPages.push(canvas.toDataURL())
    }
    setPreviews(previewPages)
  }, [])

  const exportAll = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    setProgress(0)

    for (let i = 1; i <= pageCount; i++) {
      const canvas = await renderPdfPageToCanvas(file, i, scale)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
      downloadBlob(blob, `page_${i}.png`)
      setProgress(Math.round((i / pageCount) * 100))
    }

    setProcessing(false)
  }, [file, pageCount, scale])

  const exportSingle = useCallback(async (pageNum) => {
    if (!file) return
    const canvas = await renderPdfPageToCanvas(file, pageNum, scale)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    downloadBlob(blob, `page_${pageNum}.png`)
  }, [file, scale])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to convert to images" />
  }

  return (
    <Box className="max-w-4xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3, display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-end' }}>
        <Box>
          <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
          <Typography variant="caption" color="text.secondary">{pageCount} pages</Typography>
        </Box>
        <Box sx={{ width: 192 }}>
          <Slider label="Quality Scale" value={scale} onChange={setScale} min={1} max={4} suffix="x" />
        </Box>
        <Box sx={{ flex: 1 }} />
        {processing && <Box sx={{ width: 192 }}><ProgressBar progress={progress} label="Exporting..." /></Box>}
        <DownloadButton onClick={exportAll} label="Export All Pages" disabled={processing} />
        <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setPreviews([]) }}>Change</Button>
      </Paper>

      {previews.length > 0 && (
        <Box className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {previews.map((url, i) => (
            <Paper key={i} variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
              <img src={url} alt={`Page ${i + 1}`} className="w-full" />
              <Box sx={{ p: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary" fontWeight={500}>Page {i + 1}</Typography>
                <Button size="small" variant="text" onClick={() => exportSingle(i + 1)}>Save</Button>
              </Box>
            </Paper>
          ))}
          {pageCount > 6 && (
            <Paper variant="outlined" sx={{ borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 4 }}>
              <Typography variant="body2" color="text.secondary" textAlign="center">
                + {pageCount - 6} more pages<br />
                <Typography variant="caption" component="span">Use "Export All" to download</Typography>
              </Typography>
            </Paper>
          )}
        </Box>
      )}
    </Box>
  )
}


const DEFAULT_RENDER_SCALE = 2 // 2x scale gives ~144 dpi sharp output

const PDF_IMAGE_FORMAT = "image/png" // lossless default for exports
const PDF_MAX_RENDER_SCALE = 4 // cap at 4x to avoid memory issues
const PDF_MIN_RENDER_SCALE = 0.5
