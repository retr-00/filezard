import React, { useState, useCallback } from 'react'
import { PDFDocument, degrees } from 'pdf-lib'
import UploadZone, { DownloadButton, ProgressBar } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes, getPdfPageCount, renderPdfPageToCanvas } from '../../utils/pdfUtils'
import { pdfProblem, plural } from '../../specs/pdf/pdf-pages-util.js'
import { RotateCw } from 'lucide-react'
import { Paper, Box, Typography, Button, IconButton, Chip, Alert } from '@mui/material'
import RotateRightIcon from '@mui/icons-material/RotateRight'

export default function RotatePdfTool() {
  const [file, setFile] = useState(null)
  const [pageCount, setPageCount] = useState(0)
  const [rotations, setRotations] = useState([])
  const [previews, setPreviews] = useState([])
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setError('')
    let count = 0
    try {
      count = await getPdfPageCount(f)
    } catch (e) {
      setPageCount(0)
      setRotations([])
      setError(pdfProblem(e, f.name))
      return
    }
    setPageCount(count)
    setRotations(new Array(count).fill(0))

    const pvs = []
    try {
      for (let i = 1; i <= Math.min(count, 20); i++) {
        const canvas = await renderPdfPageToCanvas(f, i, 0.5)
        pvs.push(canvas.toDataURL())
      }
    } catch {
      // A page that cannot be drawn ends the previews; the pages can still be turned and saved.
    }
    setPreviews(pvs)
  }, [])

  const rotatePage = (idx) => {
    setRotations(prev => {
      const updated = [...prev]
      updated[idx] = (updated[idx] + 90) % 360
      return updated
    })
  }

  const rotateAll = (deg) => {
    setRotations(prev => prev.map(r => (r + deg) % 360))
  }

  const applyAndDownload = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    setError('')
    try {
      const bytes = await loadPdfBytes(file)
      const pdfDoc = await PDFDocument.load(bytes)
      const pages = pdfDoc.getPages()

      pages.forEach((page, i) => {
        if (rotations[i]) {
          page.setRotation(degrees((page.getRotation().angle + rotations[i]) % 360))
        }
      })

      const result = await pdfDoc.save()
      downloadPdfBytes(result, 'rotated.pdf')
    } catch (e) {
      setError(pdfProblem(e, file.name))
    } finally {
      setProcessing(false)
    }
  }, [file, rotations])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to rotate pages" />
  }

  return (
    <Box className="max-w-4xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
        <Box>
          <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
          <Typography variant="caption" color="text.secondary">{plural(pageCount, 'page')}</Typography>
        </Box>
        <Box sx={{ flex: 1 }} />
        <Button
          variant="outlined"
          size="small"
          startIcon={<RotateRightIcon />}
          onClick={() => rotateAll(90)}
        >
          Rotate All
        </Button>
        {processing && <ProgressBar progress={80} label="Saving..." />}
        <DownloadButton onClick={applyAndDownload} label="Save Rotated PDF" disabled={processing || !pageCount} />
        <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setPreviews([]); setError('') }}>Change</Button>
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}

      <Box className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {previews.map((url, i) => (
          <Paper key={i} variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
            <Box sx={{ p: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 160 }}>
              <img
                src={url}
                alt={`Page ${i + 1}`}
                className="max-h-36 object-contain transition-transform duration-200"
                style={{ transform: `rotate(${rotations[i]}deg)` }}
              />
            </Box>
            <Box sx={{ p: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: 1, borderColor: 'divider' }}>
              <Typography variant="caption" color="text.secondary" fontWeight={500}>
                Page {i + 1} {rotations[i] > 0 && <Chip label={`${rotations[i]}°`} size="small" sx={{ ml: 0.5, height: 18, fontSize: 10 }} />}
              </Typography>
              <IconButton size="small" color="primary" onClick={() => rotatePage(i)}>
                <RotateRightIcon fontSize="small" />
              </IconButton>
            </Box>
          </Paper>
        ))}
      </Box>
    </Box>
  )
}
