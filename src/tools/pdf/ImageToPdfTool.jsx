import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone, { DownloadButton, ProgressBar } from '../../components/UploadZone'
import { downloadPdfBytes } from '../../utils/pdfUtils'
import { GripVertical } from 'lucide-react'
import { Paper, Box, Typography, Button, Avatar, IconButton } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'

export default function ImageToPdfTool() {
  const [files, setFiles] = useState([])
  const [previews, setPreviews] = useState([])
  const [processing, setProcessing] = useState(false)
  const [dragIdx, setDragIdx] = useState(null)

  const handleFiles = useCallback(async (newFiles) => {
    const fileArr = Array.from(newFiles)
    setFiles(prev => [...prev, ...fileArr])
    const urls = fileArr.map(f => URL.createObjectURL(f))
    setPreviews(prev => [...prev, ...urls])
  }, [])

  const removeFile = (idx) => {
    setFiles(prev => prev.filter((_, i) => i !== idx))
    setPreviews(prev => prev.filter((_, i) => i !== idx))
  }

  const moveFile = (from, to) => {
    setFiles(prev => {
      const arr = [...prev]
      const [item] = arr.splice(from, 1)
      arr.splice(to, 0, item)
      return arr
    })
    setPreviews(prev => {
      const arr = [...prev]
      const [item] = arr.splice(from, 1)
      arr.splice(to, 0, item)
      return arr
    })
  }

  const createPdf = useCallback(async () => {
    if (files.length === 0) return
    setProcessing(true)

    const pdfDoc = await PDFDocument.create()

    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let img
      if (file.type === 'image/png') {
        img = await pdfDoc.embedPng(bytes)
      } else {
        img = await pdfDoc.embedJpg(bytes)
      }
      const page = pdfDoc.addPage([img.width, img.height])
      page.drawImage(img, {
        x: 0,
        y: 0,
        width: img.width,
        height: img.height,
      })
    }

    const result = await pdfDoc.save()
    downloadPdfBytes(result, 'images.pdf')
    setProcessing(false)
  }, [files])

  return (
    <Box className="max-w-4xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <UploadZone accept="image/jpeg,image/png" multiple onFiles={handleFiles} label="Drop images to convert to PDF (JPG, PNG)" />

      {files.length > 0 && (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="subtitle2" fontWeight={600}>{files.length} images — drag to reorder</Typography>
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
              {processing && <Box sx={{ width: 128 }}><ProgressBar progress={80} label="Creating..." /></Box>}
              <DownloadButton onClick={createPdf} label="Create PDF" disabled={processing} />
              <Button variant="text" color="inherit" size="small" onClick={() => { setFiles([]); setPreviews([]) }}>Clear</Button>
            </Box>
          </Box>

          <Box className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {previews.map((url, i) => (
              <Paper
                key={i}
                variant="outlined"
                draggable
                onDragStart={() => setDragIdx(i)}
                onDragOver={e => e.preventDefault()}
                onDrop={() => { if (dragIdx !== null) moveFile(dragIdx, i); setDragIdx(null) }}
                sx={{ borderRadius: 3, overflow: 'hidden' }}
                className="animate-scale-in"
              >
                <Box sx={{ position: 'relative' }}>
                  <img src={url} alt={`Image ${i + 1}`} className="w-full h-40 object-cover" />
                  <Avatar sx={{ position: 'absolute', top: 8, left: 8, width: 24, height: 24, fontSize: 12, fontWeight: 700, bgcolor: 'primary.main' }}>
                    {i + 1}
                  </Avatar>
                </Box>
                <Box sx={{ p: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <DragIndicatorIcon fontSize="small" sx={{ cursor: 'grab', color: 'text.secondary' }} />
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ mx: 1, flex: 1 }}>{files[i].name}</Typography>
                  <IconButton size="small" color="error" onClick={() => removeFile(i)}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Box>
              </Paper>
            ))}
          </Box>
        </>
      )}
    </Box>
  )
}
