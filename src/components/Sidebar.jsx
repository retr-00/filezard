import {
  Image, FileText, Maximize, Minimize2, Crop, RefreshCw, RotateCw, Droplets,
  Type, Smile, Code2, Layers, Scissors, GitMerge, FileOutput, FileInput,
  RotateCcw, Hash, Lock, Unlock, Paintbrush, Eraser, FileType2, FileDown, PenLine
} from 'lucide-react'

// iLovePDF-style color for each tool
const COLORS = {
  resize:    '#4a90d9',
  compress:  '#e5322d',
  crop:      '#27ae60',
  convert:   '#f39c12',
  rotate:    '#8e44ad',
  watermark: '#2980b9',
  removebg:  '#16a085',
  filters:   '#e67e22',
  annotate:  '#c0392b',
  meme:      '#f1c40f',
  base64:    '#34495e',
  bulk:      '#2c3e50',
  'merge-pdf':    '#e5322d',
  'split-pdf':    '#f39c12',
  'compress-pdf': '#27ae60',
  'pdf-to-image': '#4a90d9',
  'image-to-pdf': '#8e44ad',
  'rotate-pdf':   '#e67e22',
  'page-numbers': '#2980b9',
  'protect-pdf':  '#c0392b',
  'unlock-pdf':   '#16a085',
  'pdf-metadata': '#34495e',
  'pdf-editor':   '#d35400',
  'word-to-pdf':  '#2b579a',
  'pdf-to-word':  '#185abd',
}

export function getToolColor(id) {
  return COLORS[id] || '#e5322d'
}

export const toolCategories = [
  {
    id: 'image',
    name: 'Image Tools',
    icon: Image,
    tools: [
      { id: 'resize', name: 'Resize Image', icon: Maximize, desc: 'Resize by pixels, percentage, or presets' },
      { id: 'compress', name: 'Compress Image', icon: Minimize2, desc: 'Optimize quality with lossy/lossless' },
      { id: 'crop', name: 'Crop Image', icon: Crop, desc: 'Freeform or aspect-ratio locked crop' },
      { id: 'convert', name: 'Convert Format', icon: RefreshCw, desc: 'JPG, PNG, WebP, GIF, BMP conversion' },
      { id: 'rotate', name: 'Rotate & Flip', icon: RotateCw, desc: 'Rotate 90°, 180°, custom, mirror' },
      { id: 'watermark', name: 'Add Watermark', icon: Droplets, desc: 'Text or image overlay with opacity' },
      { id: 'removebg', name: 'Remove Background', icon: Eraser, desc: 'AI background removal (simulated)' },
      { id: 'filters', name: 'Filters & Adjust', icon: Paintbrush, desc: 'Blur, sharpen, brightness, contrast' },
      { id: 'annotate', name: 'Annotate Image', icon: Type, desc: 'Add text and shapes on canvas' },
      { id: 'meme', name: 'Meme Generator', icon: Smile, desc: 'Add top/bottom text to images' },
      { id: 'base64', name: 'Image to Base64', icon: Code2, desc: 'Convert image to Base64 string' },
      { id: 'bulk', name: 'Bulk Process', icon: Layers, desc: 'Batch resize and compress images' },
    ]
  },
  {
    id: 'pdf',
    name: 'PDF Tools',
    icon: FileText,
    tools: [
      { id: 'pdf-editor', name: 'Edit PDF', icon: PenLine, desc: 'Edit existing text, add text, images and shapes' },
      { id: 'word-to-pdf', name: 'Word to PDF', icon: FileType2, desc: 'Convert DOCX documents to PDF' },
      { id: 'pdf-to-word', name: 'PDF to Word', icon: FileDown, desc: 'Convert PDF to an editable DOCX file' },
      { id: 'merge-pdf', name: 'Merge PDFs', icon: GitMerge, desc: 'Combine multiple PDFs into one' },
      { id: 'split-pdf', name: 'Split PDF', icon: Scissors, desc: 'Split by page range or interval' },
      { id: 'compress-pdf', name: 'Compress PDF', icon: Minimize2, desc: 'Reduce PDF file size' },
      { id: 'pdf-to-image', name: 'PDF to Image', icon: FileOutput, desc: 'Export pages as images' },
      { id: 'image-to-pdf', name: 'Image to PDF', icon: FileInput, desc: 'Convert images to PDF document' },
      { id: 'rotate-pdf', name: 'Rotate PDF', icon: RotateCcw, desc: 'Rotate individual pages' },
      { id: 'page-numbers', name: 'Page Numbers', icon: Hash, desc: 'Add page numbers or watermarks' },
      { id: 'protect-pdf', name: 'Protect PDF', icon: Lock, desc: 'Add password protection' },
      { id: 'unlock-pdf', name: 'Unlock PDF', icon: Unlock, desc: 'Remove password protection' },
      { id: 'pdf-metadata', name: 'PDF Metadata', icon: FileText, desc: 'View page count and metadata' },
    ]
  }
]
