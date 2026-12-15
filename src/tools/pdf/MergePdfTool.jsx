import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone, { DownloadButton, ProgressBar, FilePreview } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { pdfProblem } from '../../specs/pdf/pdf-pages-util.js'
import { GripVertical } from 'lucide-react'
import { Paper, Box, Typography, Button, Alert } from '@mui/material'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'

export default function MergePdfTool() {
  const [files, setFiles] = useState([])
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [dragIdx, setDragIdx] = useState(null)

  const handleFiles = useCallback((newFiles) => {
    setFiles(prev => [...prev, ...Array.from(newFiles)])
  }, [])

  const removeFile = (idx) => {
    setFiles(prev => prev.filter((_, i) => i !== idx))
    setError('')
  }

  const moveFile = (from, to) => {
    setFiles(prev => {
      const arr = [...prev]
      const [item] = arr.splice(from, 1)
      arr.splice(to, 0, item)
      return arr
    })
  }

  const merge = useCallback(async () => {
    if (files.length < 2) return
    setProcessing(true)
    setProgress(0)
    setError('')
    let current = null
    try {
      const merged = await PDFDocument.create()

      for (let i = 0; i < files.length; i++) {
        current = files[i]
        const bytes = await loadPdfBytes(files[i])
        const doc = await PDFDocument.load(bytes)
        const pages = await merged.copyPages(doc, doc.getPageIndices())
        pages.forEach(page => merged.addPage(page))
        setProgress(Math.round(((i + 1) / files.length) * 100))
      }

      current = null
      const result = await merged.save()
      downloadPdfBytes(result, 'merged.pdf')
    } catch (e) {
      setError(pdfProblem(e, current?.name))
    } finally {
      setProcessing(false)
    }
  }, [files])

  return (
    <Box className="max-w-3xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <UploadZone accept=".pdf" multiple onFiles={handleFiles} label="Drop PDF files to merge" />

      {files.length > 0 && (
        <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>
              Files to Merge ({files.length})
            </Typography>
            <Typography variant="caption" color="text.secondary">Drag to reorder</Typography>
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {files.map((f, i) => (
              <Box
                key={i}
                draggable
                onDragStart={() => setDragIdx(i)}
                onDragOver={e => e.preventDefault()}
                onDrop={() => { if (dragIdx !== null) moveFile(dragIdx, i); setDragIdx(null) }}
                sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
              >
                <DragIndicatorIcon fontSize="small" sx={{ cursor: 'grab', color: 'text.secondary', flexShrink: 0 }} />
                <Box sx={{ flex: 1 }}>
                  <FilePreview file={f} onRemove={() => removeFile(i)} />
                </Box>
              </Box>
            ))}
          </Box>

          {processing && <ProgressBar progress={progress} label="Merging PDFs..." />}
          {error && <Alert severity="error" variant="outlined">{error}</Alert>}

          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
            <DownloadButton onClick={merge} label="Merge & Download" disabled={files.length < 2 || processing} />
            <Button variant="text" color="inherit" size="small" onClick={() => { setFiles([]); setError('') }}>
              Clear All
            </Button>
          </Box>
        </Paper>
      )}
    </Box>
  )
}


const MAX_MERGE_FILES = 20 // reasonable upper bound for merge inputs
