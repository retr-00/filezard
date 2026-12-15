import React, { useState, useCallback, useRef } from 'react'
import UploadZone, { DownloadButton, Select, ProgressBar } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes } from '../../utils/pdfUtils'
import { pdfProblem, pdfFileName } from '../../specs/pdf/pdf-pages-util.js'
import { compressPdf, compressionSummary, COMPRESSION_LEVELS, levelFor } from '../../specs/pdf/pdf-pages-compress.js'
import { reencodeJpeg } from './pdf-pages/reencodeJpeg.js'
import { formatBytes } from '../../specs/util.js'
import { Paper, Box, Typography, Button, Alert } from '@mui/material'

const levelHelp = (value) => {
  const level = levelFor(value)
  return `Pictures stored as JPEG (most photos and colour scans) are re-encoded at ${Math.round(level.quality * 100)}% quality and scaled down to at most ${level.maxSide.toLocaleString('en-US')} pixels on their longer side. A picture is only replaced when that makes it smaller.`
}

export default function CompressPdfTool() {
  const [file, setFile] = useState(null)
  const [preset, setPreset] = useState('medium')
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState({ value: 0, label: '' })
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const stopper = useRef(null)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setResult(null)
    setError('')
  }, [])

  const compress = useCallback(async () => {
    if (!file) return
    const controller = new AbortController()
    stopper.current = controller
    setProcessing(true)
    setError('')
    setResult(null)
    setProgress({ value: 0, label: 'Reading the PDF' })
    try {
      const bytes = await loadPdfBytes(file)
      const outcome = await compressPdf(bytes, {
        level: preset,
        reencodeJpeg,
        name: file.name,
        signal: controller.signal,
        progress: (fraction, label) => setProgress({ value: Math.round(fraction * 100), label }),
      })
      setResult(outcome)
      // Nothing saved: the file is not downloaded again (it would be the same file).
      if (!outcome.unchanged) downloadPdfBytes(outcome.data, pdfFileName(file.name, 'compressed'))
    } catch (e) {
      setError(controller.signal.aborted ? 'Stopped. Nothing was saved.' : pdfProblem(e, file.name))
    } finally {
      stopper.current = null
      setProcessing(false)
    }
  }, [file, preset])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to compress" />
  }

  const percent = result && !result.unchanged ? ((result.saved / result.originalSize) * 100).toFixed(1) : null

  return (
    <Box className="max-w-2xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{formatBytes(file.size)}</Typography>
          </Box>
          <Button variant="text" color="inherit" size="small" disabled={processing} onClick={() => { setFile(null); setResult(null); setError('') }}>
            Change
          </Button>
        </Box>

        <Select
          label="Compression level"
          value={preset}
          onChange={(v) => { setPreset(v); setResult(null) }}
          options={COMPRESSION_LEVELS.map(({ value, label }) => ({ value, label }))}
        />
        <Typography variant="caption" color="text.secondary">
          {levelHelp(preset)} Text, drawings, fonts and other pictures are kept as they are. Unused objects and page
          thumbnails are removed. The result is never larger than your file.
        </Typography>

        {result && (
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, bgcolor: 'action.hover', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Original</Typography>
              <Typography variant="caption" fontFamily="monospace">{formatBytes(result.originalSize)}</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Compressed</Typography>
              <Typography variant="caption" fontFamily="monospace" color="primary">{result.unchanged ? 'Unchanged' : formatBytes(result.size)}</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Saved</Typography>
              <Typography variant="caption" fontFamily="monospace" fontWeight={700} color={result.unchanged ? 'text.secondary' : 'success.main'}>
                {result.unchanged ? 'Nothing' : `${formatBytes(result.saved)} (${percent}%)`}
              </Typography>
            </Box>
          </Paper>
        )}
        {result && (
          <Alert severity={result.unchanged ? 'info' : 'success'} variant="outlined">
            {compressionSummary(result)}{result.unchanged ? ' There is nothing new to download.' : ''}
          </Alert>
        )}

        {processing && <ProgressBar progress={progress.value} label={progress.label || 'Compressing…'} />}
        {error && <Alert severity="error" variant="outlined">{error}</Alert>}

        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <Box sx={{ flex: 1 }}>
            <DownloadButton onClick={compress} label={processing ? 'Compressing…' : 'Compress & Download'} disabled={processing} />
          </Box>
          {processing && (
            <Button variant="outlined" color="inherit" onClick={() => stopper.current?.abort()}>Stop</Button>
          )}
        </Box>
      </Paper>
    </Box>
  )
}
