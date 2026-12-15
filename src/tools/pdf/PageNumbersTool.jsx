import React, { useState, useCallback } from 'react'
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import UploadZone, { DownloadButton, Select, Slider, TabGroup } from '../../components/UploadZone'
import { loadPdfBytes, downloadPdfBytes, getPdfPageCount } from '../../utils/pdfUtils'
import { pdfProblem, plural } from '../../specs/pdf/pdf-pages-util.js'
import { Paper, Box, Typography, Button, TextField, Alert } from '@mui/material'

export default function PageNumbersTool() {
  const [file, setFile] = useState(null)
  const [pageCount, setPageCount] = useState(0)
  const [mode, setMode] = useState('numbers')
  const [position, setPosition] = useState('bottom-center')
  const [fontSize, setFontSize] = useState(12)
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL')
  const [wmOpacity, setWmOpacity] = useState(20)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setError('')
    try {
      const count = await getPdfPageCount(f)
      setPageCount(count)
    } catch (e) {
      setPageCount(0)
      setError(pdfProblem(e, f.name))
    }
  }, [])

  const process = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    setError('')
    try {
      const bytes = await loadPdfBytes(file)
      const pdfDoc = await PDFDocument.load(bytes)
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
      const pages = pdfDoc.getPages()

      pages.forEach((page, i) => {
        const { width, height } = page.getSize()

        if (mode === 'numbers' || mode === 'both') {
          const text = `${i + 1}`
          const textWidth = font.widthOfTextAtSize(text, fontSize)
          let x, y
          if (position.includes('bottom')) y = 30
          else y = height - 30
          if (position.includes('left')) x = 40
          else if (position.includes('right')) x = width - 40 - textWidth
          else x = (width - textWidth) / 2

          page.drawText(text, { x, y, size: fontSize, font, color: rgb(0.3, 0.3, 0.3) })
        }

        if (mode === 'watermark' || mode === 'both') {
          const wmSize = 48
          const textWidth = font.widthOfTextAtSize(watermarkText, wmSize)
          page.drawText(watermarkText, {
            x: (width - textWidth) / 2,
            y: height / 2,
            size: wmSize,
            font,
            color: rgb(0.7, 0.7, 0.7),
            opacity: wmOpacity / 100,
            rotate: { type: 'degrees', angle: -45 },
          })
        }
      })

      const result = await pdfDoc.save()
      downloadPdfBytes(result, mode === 'watermark' ? 'watermarked.pdf' : 'numbered.pdf')
    } catch (e) {
      // pdf-lib's built-in Helvetica only has English and Western European letters.
      setError(/cannot encode/i.test(String(e?.message))
        ? 'The watermark text has characters the built-in PDF font cannot show. Use English or Western European letters.'
        : pdfProblem(e, file.name))
    } finally {
      setProcessing(false)
    }
  }, [file, mode, position, fontSize, watermarkText, wmOpacity])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to add page numbers or watermarks" />
  }

  return (
    <Box className="max-w-2xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{plural(pageCount, 'page')}</Typography>
          </Box>
          <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setError('') }}>Change</Button>
        </Box>

        <TabGroup
          tabs={[
            { value: 'numbers', label: 'Page Numbers' },
            { value: 'watermark', label: 'Watermark' },
            { value: 'both', label: 'Both' },
          ]}
          activeTab={mode}
          onTabChange={setMode}
        />

        {(mode === 'numbers' || mode === 'both') && (
          <>
            <Select
              label="Position"
              value={position}
              onChange={setPosition}
              options={[
                { value: 'bottom-left', label: 'Bottom Left' },
                { value: 'bottom-center', label: 'Bottom Center' },
                { value: 'bottom-right', label: 'Bottom Right' },
                { value: 'top-left', label: 'Top Left' },
                { value: 'top-center', label: 'Top Center' },
                { value: 'top-right', label: 'Top Right' },
              ]}
            />
            <Slider label="Font Size" value={fontSize} onChange={setFontSize} min={8} max={24} suffix="pt" />
          </>
        )}

        {(mode === 'watermark' || mode === 'both') && (
          <>
            <TextField
              label="Watermark Text"
              value={watermarkText}
              onChange={e => setWatermarkText(e.target.value)}
              size="small"
              fullWidth
            />
            <Slider label="Watermark Opacity" value={wmOpacity} onChange={setWmOpacity} min={5} max={100} suffix="%" />
          </>
        )}

        {error && <Alert severity="error" variant="outlined">{error}</Alert>}
        <DownloadButton onClick={process} label="Apply & Download" disabled={processing || !pageCount} />
      </Paper>
    </Box>
  )
}


const DEFAULT_PAGE_NUM_SIZE = 12 // page number font size in points
