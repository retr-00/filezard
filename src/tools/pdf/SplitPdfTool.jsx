import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone, { DownloadButton, NumberInput, TabGroup, ProgressBar } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes, getPdfPageCount } from '../../utils/pdfUtils'
import { Paper, Box, Typography, Button } from '@mui/material'

export default function SplitPdfTool() {
  const [file, setFile] = useState(null)
  const [pageCount, setPageCount] = useState(0)
  const [mode, setMode] = useState('range')
  const [rangeStart, setRangeStart] = useState(1)
  const [rangeEnd, setRangeEnd] = useState(1)
  const [interval, setInterval_] = useState(1)
  const [processing, setProcessing] = useState(false)

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    const count = await getPdfPageCount(f)
    setPageCount(count)
    setRangeEnd(count)
  }, [])

  const splitByRange = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    const bytes = await loadPdfBytes(file)
    const srcDoc = await PDFDocument.load(bytes)
    const newDoc = await PDFDocument.create()
    const start = Math.max(1, rangeStart) - 1
    const end = Math.min(pageCount, rangeEnd)
    const indices = []
    for (let i = start; i < end; i++) indices.push(i)
    const pages = await newDoc.copyPages(srcDoc, indices)
    pages.forEach(p => newDoc.addPage(p))
    const result = await newDoc.save()
    downloadPdfBytes(result, `split_pages_${rangeStart}-${rangeEnd}.pdf`)
    setProcessing(false)
  }, [file, rangeStart, rangeEnd, pageCount])

  const splitByInterval = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    const bytes = await loadPdfBytes(file)
    const srcDoc = await PDFDocument.load(bytes)
    const total = srcDoc.getPageCount()

    for (let start = 0; start < total; start += interval) {
      const newDoc = await PDFDocument.create()
      const end = Math.min(start + interval, total)
      const indices = []
      for (let i = start; i < end; i++) indices.push(i)
      const pages = await newDoc.copyPages(srcDoc, indices)
      pages.forEach(p => newDoc.addPage(p))
      const result = await newDoc.save()
      downloadPdfBytes(result, `split_${start + 1}-${end}.pdf`)
    }
    setProcessing(false)
  }, [file, interval])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to split" />
  }

  return (
    <Box className="max-w-2xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{pageCount} pages</Typography>
          </Box>
          <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setPageCount(0) }}>
            Change
          </Button>
        </Box>

        <TabGroup
          tabs={[
            { value: 'range', label: 'Page Range' },
            { value: 'interval', label: 'Every N Pages' },
          ]}
          activeTab={mode}
          onTabChange={setMode}
        />

        {mode === 'range' ? (
          <Box className="grid grid-cols-2 gap-4">
            <NumberInput label="Start Page" value={rangeStart} onChange={setRangeStart} min={1} max={pageCount} />
            <NumberInput label="End Page" value={rangeEnd} onChange={setRangeEnd} min={1} max={pageCount} />
          </Box>
        ) : (
          <NumberInput label="Pages per Split" value={interval} onChange={setInterval_} min={1} max={pageCount} />
        )}

        {processing && <ProgressBar progress={80} label="Splitting..." />}

        <DownloadButton
          onClick={mode === 'range' ? splitByRange : splitByInterval}
          label={mode === 'range' ? 'Extract Pages' : 'Split & Download All'}
          disabled={processing}
        />
      </Paper>
    </Box>
  )
}
