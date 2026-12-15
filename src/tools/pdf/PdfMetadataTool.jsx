import React, { useState, useCallback } from 'react'
import { PDFDocument } from 'pdf-lib'
import UploadZone from '../../components/UploadZone'
import { loadPdfBytes } from '../../utils/pdfUtils'
import { FileText, Hash, User, Cpu } from 'lucide-react'
import { Paper, Box, Typography, Button, Alert, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Divider } from '@mui/material'
import DescriptionIcon from '@mui/icons-material/Description'
import NumbersIcon from '@mui/icons-material/Numbers'
import PersonIcon from '@mui/icons-material/Person'
import MemoryIcon from '@mui/icons-material/Memory'

export default function PdfMetadataTool() {
  const [file, setFile] = useState(null)
  const [metadata, setMetadata] = useState(null)
  const [pages, setPages] = useState([])
  const [error, setError] = useState('')

  const handleFile = useCallback(async (files) => {
    const f = files[0]
    if (!f) return
    setFile(f)
    setMetadata(null)
    setPages([])
    setError('')

    try {
      const bytes = await loadPdfBytes(f)
      // updateMetadata: false, or pdf-lib puts its own producer and today's modification date
      // (and a creator and creation date where the file has none) in place while loading, and
      // those would be shown as the file's.
      const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
      // The properties of an encrypted file are encrypted too: they would show as scrambled text.
      if (pdfDoc.isEncrypted) throw new Error('encrypted')

      const pageList = pdfDoc.getPages().map((page, i) => {
        const { width, height } = page.getSize()
        return {
          number: i + 1,
          width: Math.round(width),
          height: Math.round(height),
          rotation: page.getRotation().angle,
        }
      })

      setMetadata({
        title: pdfDoc.getTitle() || '—',
        author: pdfDoc.getAuthor() || '—',
        subject: pdfDoc.getSubject() || '—',
        creator: pdfDoc.getCreator() || '—',
        producer: pdfDoc.getProducer() || '—',
        creationDate: pdfDoc.getCreationDate()?.toLocaleDateString() || '—',
        modDate: pdfDoc.getModificationDate()?.toLocaleDateString() || '—',
        pageCount: pdfDoc.getPageCount(),
        fileSize: f.size,
      })
      setPages(pageList)
    } catch (e) {
      setError(e?.message === 'encrypted'
        ? 'This PDF is encrypted, so its properties cannot be read here. Open it with PDF Inspector, which also reads PDFs that only restrict printing or copying, or unlock it first with Unlock PDF.'
        : 'This file could not be read as a PDF. It may be damaged or not a PDF at all.')
    }
  }, [])

  if (!file) {
    return <UploadZone accept=".pdf" onFiles={handleFile} label="Drop a PDF to view metadata" />
  }

  if (error) {
    return (
      <Box className="max-w-3xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Alert severity="error" variant="outlined">{error}</Alert>
        <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setMetadata(null); setPages([]); setError('') }}>
          View Another PDF
        </Button>
      </Box>
    )
  }

  const statCards = [
    { icon: <NumbersIcon fontSize="small" color="primary" />, label: 'Pages', value: metadata?.pageCount },
    { icon: <DescriptionIcon fontSize="small" color="primary" />, label: 'File Size', value: `${(metadata?.fileSize / 1024).toFixed(1)} KB` },
    { icon: <PersonIcon fontSize="small" color="primary" />, label: 'Author', value: metadata?.author },
    { icon: <MemoryIcon fontSize="small" color="primary" />, label: 'Producer', value: metadata?.producer },
  ]

  return (
    <Box className="max-w-3xl mx-auto animate-fade-in" sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {/* Summary */}
      <Box className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {statCards.map(({ icon, label, value }) => (
          <Paper key={label} variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
              {icon}
              <Typography variant="caption" color="text.secondary" fontWeight={500}>{label}</Typography>
            </Box>
            <Typography variant="subtitle2" fontWeight={600} noWrap>{value}</Typography>
          </Paper>
        ))}
      </Box>

      {/* Full metadata */}
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
        <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 2 }}>Document Information</Typography>
        {[
          { label: 'Title', value: metadata?.title },
          { label: 'Author', value: metadata?.author },
          { label: 'Subject', value: metadata?.subject },
          { label: 'Creator', value: metadata?.creator },
          { label: 'Producer', value: metadata?.producer },
          { label: 'Created', value: metadata?.creationDate },
          { label: 'Modified', value: metadata?.modDate },
        ].map(({ label, value }, i, arr) => (
          <Box key={label}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 1.5 }}>
              <Typography variant="caption" color="text.secondary" fontWeight={500}>{label}</Typography>
              <Typography variant="body2">{value}</Typography>
            </Box>
            {i < arr.length - 1 && <Divider />}
          </Box>
        ))}
      </Paper>

      {/* Page details */}
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
        <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 2 }}>Page Details</Typography>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Page</TableCell>
                <TableCell>Width</TableCell>
                <TableCell>Height</TableCell>
                <TableCell>Rotation</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {pages.map(p => (
                <TableRow key={p.number}>
                  <TableCell sx={{ fontWeight: 500 }}>{p.number}</TableCell>
                  <TableCell>{p.width} pt</TableCell>
                  <TableCell>{p.height} pt</TableCell>
                  <TableCell>{p.rotation}°</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      <Button variant="text" color="inherit" size="small" onClick={() => { setFile(null); setMetadata(null); setPages([]) }}>
        View Another PDF
      </Button>
    </Box>
  )
}
