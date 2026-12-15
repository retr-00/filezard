import React, { useState, useCallback } from 'react'
import UploadZone, { DownloadButton, ProgressBar } from '../../components/UploadZone'
import { downloadPdfBytes } from '../../utils/pdfUtils'
// Phone photos saved sideways with an EXIF orientation are drawn turned the right way there.
import { picturesToPdf } from '../../specs/pdf/pdf-pages-orientation.js'
import { plural } from '../../specs/text/spec-utils.js'
import { GripVertical } from 'lucide-react'
import { Paper, Box, Typography, Button, Avatar, IconButton, Alert } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'

export default function ImageToPdfTool() {
  const [files, setFiles] = useState([])
  const [previews, setPreviews] = useState([])
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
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
    setError('')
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
    setError('')
    try {
      const pictures = []
      for (const file of files) pictures.push({ bytes: new Uint8Array(await file.arrayBuffer()), type: file.type })
      const result = await picturesToPdf(pictures)
      downloadPdfBytes(result, 'images.pdf')
    } catch (e) {
      const name = Number.isInteger(e?.index) ? files[e.index]?.name : ''
      setError(name ? `“${name}” could not be read as a JPG or PNG picture. Remove it and try again.` : 'The PDF could not be made from these pictures.')
    } finally {
      setProcessing(false)
    }
  }, [files])

  return (
    <Box className="max-w-4xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <UploadZone accept="image/jpeg,image/png" multiple onFiles={handleFiles} label="Drop images to convert to PDF (JPG, PNG)" />
      <Typography variant="caption" color="text.secondary">
        Each picture becomes a page, phone photos turned upright. Photo details such as the GPS location, camera and
        time taken are left out of the PDF; the pictures keep their full quality.
      </Typography>

      {files.length > 0 && (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="subtitle2" fontWeight={600}>{plural(files.length, 'image')} — drag to reorder</Typography>
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
              {processing && <Box sx={{ width: 128 }}><ProgressBar progress={80} label="Creating..." /></Box>}
              <DownloadButton onClick={createPdf} label="Create PDF" disabled={processing} />
              <Button variant="text" color="inherit" size="small" onClick={() => { setFiles([]); setPreviews([]); setError('') }}>Clear</Button>
            </Box>
          </Box>

          {error && <Alert severity="error" variant="outlined">{error}</Alert>}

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
