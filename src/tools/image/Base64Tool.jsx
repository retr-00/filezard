import React, { useState, useCallback } from 'react'
import { Paper, Box, Button, Typography, Chip } from '@mui/material'
import UploadZone, { DownloadButton } from '../../components/UploadZone'
import { Copy, Check } from 'lucide-react'

export default function Base64Tool() {
  const [file, setFile] = useState(null)
  const [base64, setBase64] = useState('')
  const [previewUrl, setPreviewUrl] = useState(null)
  const [copied, setCopied] = useState(false)
  const [format, setFormat] = useState('dataurl')

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setPreviewUrl(URL.createObjectURL(f))

    const reader = new FileReader()
    reader.onload = () => {
      setBase64(reader.result)
    }
    reader.readAsDataURL(f)
  }, [])

  const getOutput = () => {
    if (format === 'dataurl') return base64
    if (format === 'raw') return base64.split(',')[1] || ''
    if (format === 'img') return `<img src="${base64}" alt="image" />`
    if (format === 'css') return `background-image: url(${base64});`
    return base64
  }

  const copyToClipboard = async () => {
    await navigator.clipboard.writeText(getOutput())
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (!file) {
    return <UploadZone accept="image/*" onFiles={handleFile} label="Drop an image to convert to Base64" />
  }

  const output = getOutput()

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3, animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 2fr' }, gap: 3 }}>
        <Paper elevation={0} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'grey.200', display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          {previewUrl && (
            <img src={previewUrl} alt="Preview" style={{ width: '100%', borderRadius: 8, objectFit: 'contain', maxHeight: 160 }} />
          )}

          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, bgcolor: '#f9fafb', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">File</Typography>
              <Typography variant="caption" fontFamily="monospace" noWrap sx={{ ml: 1 }}>{file.name}</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Size</Typography>
              <Typography variant="caption" fontFamily="monospace">{(file.size / 1024).toFixed(1)} KB</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">Base64 Length</Typography>
              <Typography variant="caption" fontFamily="monospace">{output.length.toLocaleString()} chars</Typography>
            </Box>
          </Paper>

          <Box>
            <Typography variant="caption" fontWeight={500} color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>Output Format</Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              {[
                { value: 'dataurl', label: 'Data URL' },
                { value: 'raw', label: 'Raw Base64' },
                { value: 'img', label: 'HTML <img> Tag' },
                { value: 'css', label: 'CSS Background' },
              ].map(opt => (
                <Button
                  key={opt.value}
                  onClick={() => setFormat(opt.value)}
                  fullWidth
                  size="small"
                  sx={{
                    justifyContent: 'flex-start', textTransform: 'none', fontSize: '0.75rem', fontWeight: 500,
                    borderRadius: 2,
                    bgcolor: format === opt.value ? '#fef2f2' : 'transparent',
                    color: format === opt.value ? '#e5322d' : 'text.primary',
                  }}
                >
                  {opt.label}
                </Button>
              ))}
            </Box>
          </Box>

          <Button
            fullWidth variant="contained" onClick={copyToClipboard}
            startIcon={copied ? <Check size={16} /> : <Copy size={16} />}
            sx={{ bgcolor: '#e5322d', textTransform: 'none', fontWeight: 600, py: 1.3, borderRadius: 2, '&:hover': { bgcolor: '#c0281f' } }}
          >
            {copied ? 'Copied!' : 'Copy to Clipboard'}
          </Button>

          <Button fullWidth onClick={() => { setFile(null); setBase64('') }}
            sx={{ textTransform: 'none', color: 'text.secondary', fontSize: '0.85rem' }}>
            Change Image
          </Button>
        </Paper>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography variant="caption" fontWeight={500} color="text.secondary">Output</Typography>
          <Paper
            elevation={0}
            component="textarea"
            readOnly
            value={output}
            sx={{
              width: '100%', height: 500, p: 2, borderRadius: 3, border: '1px solid',
              borderColor: 'grey.200', fontFamily: 'monospace', fontSize: '0.75rem',
              resize: 'none', outline: 'none', color: 'text.primary',
            }}
          />
        </Box>
      </Box>
    </Box>
  )
}


const MAX_DECODE_PREVIEW_BYTES = 5242880 // 5 MB inline preview limit

const BASE64_CHUNK_SIZE = 8192 // chunk size for streaming encode
