import React from 'react'
import { Box, Container, Typography, Button, Avatar, Divider } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import LockIcon from '@mui/icons-material/Lock'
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
import PdfEditorTool from '../tools/pdf/PdfEditorTool'
import WordToPdfTool from '../tools/pdf/WordToPdfTool'
import PdfToWordTool from '../tools/pdf/PdfToWordTool'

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
  'pdf-editor': PdfEditorTool,
  'word-to-pdf': WordToPdfTool,
  'pdf-to-word': PdfToWordTool,
}

/* ── Per-tool how-to guides & feature highlights ── */
const TOOL_GUIDES = {
  'pdf-editor': {
    steps: [
      'Upload the PDF you want to edit.',
      'Click any existing line of text to edit it in place (font, size and colour are matched), or add new text, drawings, highlights, shapes, images and signatures.',
      'Click Save & Download to get your edited PDF.',
    ],
    features: ['Edit existing text', 'Matches font, size & colour', 'Images & signatures', 'Highlight, draw & shapes'],
  },
  'word-to-pdf': {
    steps: [
      'Upload a Word document in .docx format.',
      'The document is laid out in your browser exactly as it appears in Word.',
      'Click Convert to PDF and download the result.',
    ],
    features: ['Keeps fonts, tables & images', 'Page breaks preserved', 'No upload to servers', 'Works offline once loaded'],
  },
  'pdf-to-word': {
    steps: [
      'Upload the PDF you want to turn into a Word document.',
      'Fonts, colours, alignment, spacing, images and tables are rebuilt as an editable Word document.',
      'Download the editable .docx file and open it in Word, Google Docs or LibreOffice.',
    ],
    features: ['Keeps fonts & colours', 'Same page size & margins', 'Images & tables', 'Private, in-browser conversion'],
  },
  resize: {
    steps: [
      'Upload your image by dragging it into the box above or clicking to browse.',
      'Choose your desired dimensions — set width and height in pixels, scale by percentage, or pick a preset size.',
      'Click the Resize button and download your resized image instantly.',
    ],
    features: ['Custom pixel dimensions', 'Percentage scaling', 'Preset sizes for social media', 'Maintains aspect ratio'],
  },
  compress: {
    steps: [
      'Drop your image into the upload area or click to select a file from your device.',
      'Adjust the quality slider to balance between file size and image clarity.',
      'Hit Compress and save the optimized image — dramatically smaller with minimal quality loss.',
    ],
    features: ['Adjustable quality level', 'Lossy & lossless compression', 'Supports JPG, PNG, and WebP', 'Instant file-size preview'],
  },
  crop: {
    steps: [
      'Upload the image you want to crop.',
      'Draw the crop region freehand or lock it to a specific aspect ratio (16:9, 1:1, 4:3, etc.).',
      'Apply the crop and download the trimmed result.',
    ],
    features: ['Freeform crop', 'Locked aspect ratios', 'Pixel-precise controls', 'Live preview'],
  },
  convert: {
    steps: [
      'Upload an image in any supported format (JPG, PNG, WebP, GIF, or BMP).',
      'Select the target format you need from the dropdown.',
      'Click Convert and download the file in its new format.',
    ],
    features: ['JPG, PNG, WebP, GIF, BMP support', 'Batch conversion ready', 'Preserves image quality', 'Instant download'],
  },
  rotate: {
    steps: [
      'Load the image you want to rotate or flip.',
      'Choose 90°, 180°, 270° rotation, or flip horizontally / vertically.',
      'Download the transformed image.',
    ],
    features: ['90° / 180° / 270° rotation', 'Horizontal & vertical flip', 'Custom angle rotation', 'Non-destructive editing'],
  },
  watermark: {
    steps: [
      'Upload the image you want to watermark.',
      'Enter your watermark text or upload a logo, then adjust position, size, and opacity.',
      'Apply the watermark and download the protected image.',
    ],
    features: ['Text or image watermark', 'Adjustable opacity', 'Custom positioning', 'Font & color options'],
  },
  removebg: {
    steps: [
      'Upload a photo with a background you want removed.',
      'Our AI-powered engine will automatically detect and remove the background.',
      'Download the transparent-background image (saved as PNG).',
    ],
    features: ['AI-powered detection', 'Transparent PNG output', 'Works with portraits & objects', 'No manual masking needed'],
  },
  filters: {
    steps: [
      'Upload the image you want to enhance.',
      'Adjust filters like brightness, contrast, saturation, blur, and sharpness using the sliders.',
      'Preview the changes live and download your edited image.',
    ],
    features: ['Brightness & contrast', 'Saturation & hue', 'Blur & sharpen', 'Real-time preview'],
  },
  annotate: {
    steps: [
      'Upload the image you want to annotate.',
      'Use the canvas tools to add text labels, arrows, rectangles, or freehand drawings.',
      'Save and download the annotated image.',
    ],
    features: ['Text overlays', 'Arrows & shapes', 'Freehand drawing', 'Color & size options'],
  },
  meme: {
    steps: [
      'Upload a base image or pick a blank canvas.',
      'Type your top text and bottom text in the classic meme style.',
      'Customize font size and style, then download your meme.',
    ],
    features: ['Classic top/bottom text', 'Custom font sizes', 'Impact-style lettering', 'Instant meme download'],
  },
  base64: {
    steps: [
      'Upload the image you want to encode.',
      'The tool instantly generates the Base64-encoded string.',
      'Copy the string or the ready-to-use HTML/CSS data-URI snippet.',
    ],
    features: ['Instant encoding', 'Data-URI output', 'Copy to clipboard', 'Supports all image formats'],
  },
  bulk: {
    steps: [
      'Upload multiple images at once by dragging them into the upload area.',
      'Set shared options for resizing dimensions and compression quality.',
      'Process all images in one click and download them as a ZIP archive.',
    ],
    features: ['Batch resize & compress', 'ZIP download', 'Consistent output settings', 'Handles dozens of files'],
  },
  'merge-pdf': {
    steps: [
      'Upload two or more PDF files.',
      'Drag to rearrange them in the order you want.',
      'Click Merge and download the combined PDF.',
    ],
    features: ['Unlimited files', 'Drag-to-reorder', 'Preserves formatting', 'Single merged output'],
  },
  'split-pdf': {
    steps: [
      'Upload the PDF you want to split.',
      'Specify the page ranges or split interval (e.g., every 5 pages).',
      'Download each segment as a separate PDF file.',
    ],
    features: ['Split by page range', 'Split at fixed intervals', 'Extract single pages', 'Multiple output files'],
  },
  'compress-pdf': {
    steps: [
      'Upload the PDF file you want to compress.',
      'Choose a compression level that suits your needs.',
      'Download the smaller PDF — great for email attachments and uploads.',
    ],
    features: ['Adjustable compression', 'Preserves text quality', 'Reduces embedded image sizes', 'Ideal for email & web'],
  },
  'pdf-to-image': {
    steps: [
      'Upload the PDF whose pages you want as images.',
      'Select the output image format (PNG or JPG) and resolution.',
      'Export and download each page as a high-quality image file.',
    ],
    features: ['PNG & JPG output', 'Custom resolution / DPI', 'All pages at once', 'High-fidelity rendering'],
  },
  'image-to-pdf': {
    steps: [
      'Upload one or more images you want combined into a PDF.',
      'Arrange the order and choose page layout options.',
      'Generate and download the PDF document.',
    ],
    features: ['Multiple images to one PDF', 'Custom page ordering', 'A4 & letter page sizes', 'Instant generation'],
  },
  'rotate-pdf': {
    steps: [
      'Upload the PDF with pages you want rotated.',
      'Select specific pages and choose the rotation angle (90°, 180°, 270°).',
      'Apply the rotation and download the updated PDF.',
    ],
    features: ['Rotate individual pages', '90° / 180° / 270° angles', 'Bulk page rotation', 'Keeps all other content intact'],
  },
  'page-numbers': {
    steps: [
      'Upload the PDF you want to number.',
      'Choose number position (header or footer), alignment, font, and starting number.',
      'Apply page numbers and download the updated PDF.',
    ],
    features: ['Header or footer placement', 'Custom starting number', 'Font & size options', 'Alignment control'],
  },
  'protect-pdf': {
    steps: [
      'Upload the PDF you want to secure.',
      'Enter a strong password for the document.',
      'Download the password-protected PDF — recipients will need the password to open it.',
    ],
    features: ['AES encryption', 'Custom password', 'Restricts unauthorized access', 'Industry-standard protection'],
  },
  'unlock-pdf': {
    steps: [
      'Upload the password-protected PDF.',
      'Enter the document password when prompted.',
      'Download the unlocked, unprotected version of the PDF.',
    ],
    features: ['Remove password protection', 'Supports standard encryption', 'Preserves all content', 'Instant unlock'],
  },
  'pdf-metadata': {
    steps: [
      'Upload any PDF file.',
      'View detailed metadata including title, author, creation date, page count, and file size.',
      'Use the information for cataloging, auditing, or troubleshooting.',
    ],
    features: ['Page count & file size', 'Author & title info', 'Creation & modification dates', 'PDF version details'],
  },
}

/* ── Fallback guide if a tool ID is missing from the map ── */
const DEFAULT_GUIDE = {
  steps: [
    'Upload your file by dragging it into the area above or clicking to browse.',
    'Adjust the settings to match your needs.',
    'Process the file and download the result instantly.',
  ],
  features: ['100% browser-based', 'No file uploads to servers', 'Instant results', 'Free, no sign-up required'],
}

export default function ToolPanel({ tool, onBack }) {
  const ToolComponent = TOOLS[tool.id]
  const color = getToolColor(tool.id)
  const guide = TOOL_GUIDES[tool.id] || DEFAULT_GUIDE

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

        {/* ── Publisher content: How-to guide + feature highlights ── */}
        {ToolComponent && (
          <>
            <Divider sx={{ my: { xs: 4, md: 5 } }} />

            {/* How to use */}
            <Box sx={{ mb: 4 }}>
              <Typography variant="h6" fontWeight={700} color="text.primary" gutterBottom>
                How to {tool.name}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.7 }}>
                Follow these simple steps to {tool.name.toLowerCase()} for free — everything runs in your browser, so your files are never uploaded to any server.
              </Typography>

              {guide.steps.map((step, i) => (
                <Box key={i} sx={{ display: 'flex', gap: 1.5, mb: 1.5, alignItems: 'flex-start' }}>
                  <Avatar
                    sx={{
                      width: 26, height: 26, fontSize: '0.8rem', fontWeight: 700,
                      bgcolor: color + '18', color: color, flexShrink: 0, mt: 0.2,
                    }}
                  >
                    {i + 1}
                  </Avatar>
                  <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.65 }}>
                    {step}
                  </Typography>
                </Box>
              ))}
            </Box>

            {/* Key features */}
            <Box sx={{ mb: 3 }}>
              <Typography variant="subtitle2" fontWeight={700} color="text.primary" gutterBottom>
                Key Features
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {guide.features.map((feat) => (
                  <Box
                    key={feat}
                    sx={{
                      display: 'flex', alignItems: 'center', gap: 0.5,
                      bgcolor: color + '0a', border: `1px solid ${color}20`,
                      borderRadius: 5, px: 1.5, py: 0.5,
                    }}
                  >
                    <CheckCircleOutlineIcon sx={{ fontSize: 14, color }} />
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 500 }}>
                      {feat}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>

            {/* Privacy note — adds more publisher text content */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 3, mt: 2 }}>
              <LockIcon sx={{ fontSize: 16, color: '#15803d' }} />
              <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                <strong>Your privacy is guaranteed.</strong> Every file is processed 100% locally in your browser using JavaScript.
                Nothing is uploaded to any server — your data never leaves your device.
              </Typography>
            </Box>

            {/* Ad Banner — surrounded by substantial publisher content */}
            <AdBanner
              slot="3721291846"
              format="auto"
              sx={{ mt: 2 }}
            />
          </>
        )}
      </Container>

      {/* Footer */}
      <Box sx={{ textAlign: 'center', py: 4, borderTop: '1px solid #eee', bgcolor: '#fafafa' }}>
        <Box sx={{ display: 'flex', justifyContent: 'center', gap: 3, mb: 1.5 }}>
          <Typography
            component="a" href="#about" variant="caption"
            sx={{ color: '#666', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#e5322d' } }}
          >
            About
          </Typography>
          <Typography
            component="a" href="#privacy" variant="caption"
            sx={{ color: '#666', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#e5322d' } }}
          >
            Privacy Policy
          </Typography>
          <Typography
            component="a" href="#terms" variant="caption"
            sx={{ color: '#666', textDecoration: 'none', fontWeight: 600, '&:hover': { color: '#e5322d' } }}
          >
            Terms of Service
          </Typography>
        </Box>
        <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.7rem' }}>
          © {new Date().getFullYear()} Filezard — Free Online Image &amp; PDF Tools
        </Typography>
      </Box>
    </Box>
  )
}
