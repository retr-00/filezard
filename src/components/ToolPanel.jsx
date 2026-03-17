import React from 'react'
import { Box, Container, Typography, Button, Avatar } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { getToolColor } from './Sidebar'
import AdBanner from './AdBanner'

import ResizeTool from '../tools/image/ResizeTool'
import CompressTool from '../tools/image/CompressTool'
import CropTool from '../tools/image/CropTool'
import ConvertTool from '../tools/image/ConvertTool'
import RotateTool from '../tools/image/RotateTool'
import WatermarkTool from '../tools/image/WatermarkTool'
import RemoveBgTool from '../tools/image/RemoveBgTool'
import FiltersTool from '../tools/image/FiltersTool'
import AnnotateTool from '../tools/image/AnnotateTool'
import MemeTool from '../tools/image/MemeTool'
import Base64Tool from '../tools/image/Base64Tool'
import BulkTool from '../tools/image/BulkTool'

import MergePdfTool from '../tools/pdf/MergePdfTool'
import SplitPdfTool from '../tools/pdf/SplitPdfTool'
import CompressPdfTool from '../tools/pdf/CompressPdfTool'
import PdfToImageTool from '../tools/pdf/PdfToImageTool'
import ImageToPdfTool from '../tools/pdf/ImageToPdfTool'
import RotatePdfTool from '../tools/pdf/RotatePdfTool'
import PageNumbersTool from '../tools/pdf/PageNumbersTool'
import ProtectPdfTool from '../tools/pdf/ProtectPdfTool'
import UnlockPdfTool from '../tools/pdf/UnlockPdfTool'
import PdfMetadataTool from '../tools/pdf/PdfMetadataTool'

const TOOLS = {
  'resize': ResizeTool,
  'compress': CompressTool,
  'crop': CropTool,
  'convert': ConvertTool,
  'rotate': RotateTool,
  'watermark': WatermarkTool,
  'removebg': RemoveBgTool,
  'filters': FiltersTool,
  'annotate': AnnotateTool,
  'meme': MemeTool,
  'base64': Base64Tool,
  'bulk': BulkTool,
  'merge-pdf': MergePdfTool,
  'split-pdf': SplitPdfTool,
  'compress-pdf': CompressPdfTool,
  'pdf-to-image': PdfToImageTool,
  'image-to-pdf': ImageToPdfTool,
  'rotate-pdf': RotatePdfTool,
  'page-numbers': PageNumbersTool,
  'protect-pdf': ProtectPdfTool,
  'unlock-pdf': UnlockPdfTool,
  'pdf-metadata': PdfMetadataTool,
}

export default function ToolPanel({ tool, onBack }) {
  const ToolComponent = TOOLS[tool.id]
  const color = getToolColor(tool.id)

  return (
    <Box sx={{ animation: 'fadeIn 0.35s ease-out' }}>
      {/* Colored tool header */}
      <Box sx={{ position: 'relative', py: { xs: 5, md: 7 }, px: 2, textAlign: 'center', bgcolor: color }}>
        <Button
          onClick={onBack}
          startIcon={<ArrowBackIcon />}
          sx={{
            position: 'absolute', top: 16, left: { xs: 16, md: 32 },
            color: 'rgba(255,255,255,0.85)', bgcolor: 'rgba(255,255,255,0.15)',
            textTransform: 'none', fontWeight: 500, fontSize: '0.85rem',
            '&:hover': { bgcolor: 'rgba(255,255,255,0.25)' },
          }}
        >
          All tools
        </Button>

        <Avatar
          variant="rounded"
          sx={{ width: 72, height: 72, bgcolor: 'rgba(255,255,255,0.2)', mx: 'auto', mb: 2.5 }}
        >
          <tool.icon size={36} color="#fff" strokeWidth={1.5} />
        </Avatar>

        <Typography variant="h4" fontWeight={700} color="#fff" sx={{ fontSize: { xs: '1.5rem', md: '2rem' }, mb: 1 }}>
          {tool.name}
        </Typography>
        <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.85)', maxWidth: 480, mx: 'auto' }}>
          {tool.desc}
        </Typography>
      </Box>

      {/* Tool Content */}
      <Container maxWidth="md" sx={{ py: { xs: 4, md: 6 } }}>
        {ToolComponent ? <ToolComponent /> : <Typography color="text.secondary">Tool not found</Typography>}

        {/* Ad Banner — only show if tool is valid (AdSense policy: no ads on error/empty pages) */}
        {ToolComponent && (
          <AdBanner
            slot="3721291846"
            format="auto"
            sx={{ mt: 4 }}
          />
        )}
      </Container>
    </Box>
  )
}
