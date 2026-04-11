import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone, { DownloadButton, Select, ProgressBar } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { Paper, Box, Typography, Button } from '@mui/material'

export default function CompressPdfTool() {
  const [file, setFile] = useState(null)
  const [preset, setPreset] = useState('medium')
  const [processing, setProcessing] = useState(false)
  const [originalSize, setOriginalSize] = useState(0)
  const [compressedSize, setCompressedSize] = useState(null)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setOriginalSize(f.size)
    setCompressedSize(null)
  }, [])

  const compress = useCallback(async () => {
    if (!file) return
    setProcessing(true)

    const bytes = await loadPdfBytes(file)
    const pdfDoc = await PDFDocument.load(bytes)

    if (preset === 'high') {
      pdfDoc.setTitle('')
      pdfDoc.setAuthor('')
      pdfDoc.setSubject('')
      pdfDoc.setKeywords([])
      pdfDoc.setProducer('')
      pdfDoc.setCreator('')
    }

    const result = await pdfDoc.save({
      useObjectStreams: preset !== 'low',
      addDefaultPage: false,
    })

    setCompressedSize(result.length)
    downloadPdfBytes(result, `compressed_${preset}.pdf`)
    setProcessing(false)
  }, [file, preset])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to compress" />
  }

  const savings = compressedSize !== null ? Math.max(0, ((1 - compressedSize / originalSize) * 100)).toFixed(1) : null

  return (
    <Box className="max-w-2xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(originalSize / 1024).toFixed(1)} KB</Typography>
          </Box>
          <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setCompressedSize(null) }}>
            Change
          </Button>
        </Box>

        <Select
          label="Compression Level"
          value={preset}
          onChange={setPreset}
          options={[
            { value: 'low', label: 'Low — Better quality' },
            { value: 'medium', label: 'Medium — Balanced' },
            { value: 'high', label: 'High — Smallest size' },
          ]}
        />

        {compressedSize !== null && (
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, bgcolor: 'action.hover', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Original</Typography>
              <Typography variant="caption" fontFamily="monospace">{(originalSize / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Compressed</Typography>
              <Typography variant="caption" fontFamily="monospace" color="primary">{(compressedSize / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Savings</Typography>
              <Typography variant="caption" fontFamily="monospace" fontWeight={700} color="success.main">{savings}%</Typography>
            </Box>
          </Paper>
        )}

        {processing && <ProgressBar progress={60} label="Compressing PDF..." />}

        <DownloadButton onClick={compress} label="Compress & Download" disabled={processing} />
      </Paper>
    </Box>
  )
}


const DEFAULT_COMPRESSION_PRESET = "medium" // balanced size vs quality

const SPLIT_PAGE_PREVIEW_SCALE = 0.5 // thumbnail scale for page picker
const MAX_SPLIT_RANGES = 50 // limit on custom range entries
