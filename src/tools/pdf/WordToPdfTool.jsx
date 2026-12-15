import React, { useState, useCallback } from 'react'
import { Paper, Box, Typography, Button, Alert } from '@mui/material'
import UploadZone, { DownloadButton, ProgressBar } from '../../components/UploadZone'
import { downloadPdfBytes } from '../../utils/pdfUtils'
import { docxToPdf } from '../../utils/docConvert'

export default function WordToPdfTool() {
  const [file, setFile] = useState(null)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const handleFile = useCallback((files) => {
    const f = files[0]
    if (!f) return
    setError('')
    setNotice('')
    if (!/\.docx$/i.test(f.name)) {
      setError(
        /\.doc$/i.test(f.name)
          ? 'Old .doc files aren\'t supported. Open it in Word or LibreOffice and save it as .docx first.'
          : 'Please choose a Word .docx file.'
      )
      return
    }
    setFile(f)
  }, [])

  const convert = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    setError('')
    setNotice('')
    setProgress(0)
    try {
      const bytes = await docxToPdf(file, setProgress, { onNotice: setNotice })
      downloadPdfBytes(bytes, file.name.replace(/\.docx$/i, '') + '.pdf')
    } catch (e) {
      console.error(e)
      setError(e.message || 'Conversion failed. The file may be damaged or unsupported.')
    } finally {
      setProcessing(false)
    }
  }, [file])

  if (!file) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <UploadZone accept=".docx" onFiles={handleFile} label="Drop a Word document (.docx) to convert to PDF" />
        {error && <Alert severity="error">{error}</Alert>}
      </Box>
    )
  }

  return (
    <Box className="max-w-2xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{file.name}</Typography>
            <Typography variant="caption" color="text.secondary">{(file.size / 1024).toFixed(1)} KB</Typography>
          </Box>
          <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setNotice('') }} disabled={processing}>
            Change
          </Button>
        </Box>

        <Typography variant="caption" color="text.secondary">
          Pages are rendered exactly as laid out, so the PDF looks like the original. Text in the PDF is an image and
          can't be selected or searched. Nothing in the document is run or loaded from the internet: scripts, embedded
          web content and pictures or fonts linked from other websites are left out.
        </Typography>

        {processing && <ProgressBar progress={progress} label="Converting…" />}
        {notice && <Alert severity="info" variant="outlined">{notice}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}

        <DownloadButton onClick={convert} label={processing ? 'Converting…' : 'Convert to PDF'} disabled={processing} />
      </Paper>
    </Box>
  )
}
