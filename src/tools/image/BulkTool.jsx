import React, { useState, useCallback } from 'react'
import { Paper, Box, Button, Typography, Chip, Avatar } from '@mui/material'
import UploadZone, { DownloadButton, Slider, Toggle, ProgressBar, FilePreview } from '../../components/UploadZone'
import { loadImage, canvasToBlob, downloadBlob } from '../../utils/imageUtils'

export default function BulkTool() {
  const [files, setFiles] = useState([])
  const [images, setImages] = useState([])
  const [mode, setMode] = useState('resize')
  const [resizeWidth, setResizeWidth] = useState(800)
  const [quality, setQuality] = useState(80)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [results, setResults] = useState([])

  const handleFiles = useCallback(async (fileList) => {
    const arr = Array.from(fileList)
    const loaded = []
    const valid = []
    for (const f of arr) {
      try {
        const img = await loadImage(f)
        loaded.push(img)
        valid.push(f)
      } catch {
        // Skip files that fail to load as images
      }
    }
    if (!valid.length) throw new Error('No readable images were selected. Try a JPG, PNG or WebP file.')
    setFiles(valid)
    setImages(loaded)
    setResults([])
  }, [])

  const processAll = useCallback(async () => {
    setProcessing(true)
    setProgress(0)
    const processedResults = []

    for (let i = 0; i < files.length; i++) {
      const img = images[i]
      const canvas = document.createElement('canvas')

      if (mode === 'resize') {
        const ratio = resizeWidth / img.naturalWidth
        canvas.width = resizeWidth
        canvas.height = Math.round(img.naturalHeight * ratio)
      } else {
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
      }

      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

      const blob = await canvasToBlob(canvas, 'image/jpeg', quality / 100)
      processedResults.push({
        name: files[i].name.replace(/\.[^.]+$/, '') + '_processed.jpg',
        blob,
        originalSize: files[i].size,
        newSize: blob.size,
        url: URL.createObjectURL(blob),
      })

      setProgress(Math.round(((i + 1) / files.length) * 100))
    }

    setResults(processedResults)
    setProcessing(false)
  }, [files, images, mode, resizeWidth, quality])

  const downloadAll = useCallback(() => {
    results.forEach(r => downloadBlob(r.blob, r.name))
  }, [results])

  const downloadOne = useCallback((result) => {
    downloadBlob(result.blob, result.name)
  }, [])

  if (files.length === 0) {
    return <UploadZone accept="image/*" multiple onFiles={handleFiles} label="Drop multiple images for bulk processing" />
  }

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 3fr' }, gap: 3 }}>
        {/* Controls */}
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Box>
            <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>Mode</Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              {[
                { value: 'resize', label: 'Resize & Compress' },
                { value: 'compress', label: 'Compress Only' },
              ].map(opt => (
                <Button
                  key={opt.value}
                  onClick={() => setMode(opt.value)}
                  fullWidth size="small"
                  sx={{
                    justifyContent: 'flex-start', textTransform: 'none', fontSize: '0.75rem', fontWeight: 500,
                    borderRadius: 2,
                    bgcolor: mode === opt.value ? '#fef2f2' : 'transparent',
                    color: mode === opt.value ? '#e5322d' : 'text.primary',
                  }}
                >
                  {opt.label}
                </Button>
              ))}
            </Box>
          </Box>

          {mode === 'resize' && (
            <Slider label="Max Width" value={resizeWidth} onChange={setResizeWidth} min={100} max={4000} suffix="px" />
          )}

          <Slider label="Quality" value={quality} onChange={setQuality} min={1} max={100} suffix="%" />

          <Typography variant="caption" color="text.secondary">
            {files.length} file{files.length !== 1 ? 's' : ''} selected
          </Typography>

          {processing && <ProgressBar progress={progress} label="Processing..." />}

          {results.length === 0 ? (
            <Button
              fullWidth variant="contained" onClick={processAll} disabled={processing}
              sx={{ bgcolor: '#e5322d', textTransform: 'none', fontWeight: 600, py: 1.3, borderRadius: 2, '&:hover': { bgcolor: '#c0281f' } }}
            >
              {processing ? 'Processing...' : 'Process All'}
            </Button>
          ) : (
            <DownloadButton onClick={downloadAll} label="Download All" />
          )}

          <Button fullWidth onClick={() => { setFiles([]); setImages([]); setResults([]) }}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}>
            Start Over
          </Button>
        </Paper>

        {/* File list */}
        <Box>
          {results.length > 0 ? (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <Typography variant="subtitle2" fontWeight={600}>Results</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
                {results.map((r, i) => (
                  <Paper key={i} elevation={0} sx={{ display: 'flex', gap: 2, p: 1.5, borderRadius: 2.5, border: '1px solid', borderColor: 'grey.200', alignItems: 'center' }}>
                    <Avatar src={r.url} variant="rounded" sx={{ width: 48, height: 48 }} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" fontWeight={500} noWrap>{r.name}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {(r.originalSize / 1024).toFixed(1)} KB → {(r.newSize / 1024).toFixed(1)} KB
                        <Chip label={`${Math.max(0, (1 - r.newSize / r.originalSize) * 100).toFixed(0)}% saved`}
                          size="small" sx={{ ml: 1, bgcolor: '#e8f5e9', color: '#27ae60', fontWeight: 600, height: 20, fontSize: '0.65rem' }} />
                      </Typography>
                    </Box>
                    <Button size="small" onClick={() => downloadOne(r)}
                      sx={{ textTransform: 'none', bgcolor: '#fef2f2', color: '#e5322d', fontWeight: 500, fontSize: '0.75rem', borderRadius: 2 }}>
                      Save
                    </Button>
                  </Paper>
                ))}
              </Box>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <Typography variant="subtitle2" fontWeight={600}>Files ({files.length})</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
                {files.map((f, i) => (
                  <FilePreview key={i} file={f} onRemove={() => {
                    setFiles(prev => prev.filter((_, j) => j !== i))
                    setImages(prev => prev.filter((_, j) => j !== i))
                  }} />
                ))}
              </Box>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  )
}


const MAX_CONCURRENT_JOBS = 4 // parallel processing limit for bulk operations

const BULK_OUTPUT_PREFIX = "filezard_bulk_" // default filename prefix
const BULK_ZIP_THRESHOLD = 3 // zip output when more than N files
