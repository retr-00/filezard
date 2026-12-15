import {
  PenLine, FileType2, FileDown, GitMerge, Scissors, Minimize2, FileOutput, FileInput, RotateCcw, Hash, Lock, Unlock, FileText,
} from 'lucide-react'

import part0 from './parts/pdf-pages.js'
import part1 from './parts/pdf-convert.js'
import { pdfToWordEntry } from '../specs/pdf/pdf-pages-convert-server.js'

// PDF to Word uploads files only in builds with a conversion server, and then says so.
const pdfToWord = pdfToWordEntry(import.meta.env?.VITE_CONVERT_API_URL)

// Guides that replace the older ones in guides.js, so the copy matches what the tools do.
const EDITOR_GUIDE = {
  steps: [
    'Upload the PDF you want to edit.',
    'Add text, drawings, highlights, shapes, images and signatures. To change a line of text, click it: it is covered and you type the new version on top (font, size and colour are matched).',
    'Click Save & Download. Covered text and anything under Whiteout is hidden, not removed: it can still be copied or found by search. Use Redact PDF to remove text for good.',
  ],
  features: ['Cover & retype a line of text', 'Matches font, size & colour', 'Images & signatures', 'Highlight, draw & shapes'],
}
const COMPRESS_GUIDE = {
  steps: [
    'Upload the PDF file you want to make smaller.',
    'Choose a level: Light keeps pictures sharp, Strong makes the smallest file with softer pictures.',
    'Download the smaller PDF and check the saving. If nothing could be saved, your file is left as it is.',
  ],
  features: ['Re-encodes and scales down JPEG photos and scans', 'Text and drawings kept as they are', 'Shows the real saving', 'Never makes a file larger'],
}
const IMAGE_TO_PDF_GUIDE = {
  steps: [
    'Upload one or more JPG or PNG pictures.',
    'Drag them into the order you want.',
    'Create the PDF: each picture becomes a page of its own size, phone photos turned upright. Photo details such as GPS location and camera are left out.',
  ],
  features: ['One page per picture', 'Drag to reorder', 'Phone photos upright', 'GPS and camera details left out'],
}

// The original tools first, then the newer groups.
const existing = [
  { id: 'pdf-editor', name: 'Edit PDF', icon: PenLine, color: '#d35400', desc: 'Add text, images, signatures and shapes to a PDF, or cover a line of text and retype it', guide: EDITOR_GUIDE, load: () => import('../tools/pdf/PdfEditorTool'), keywords: ['annotate', 'sign', 'fill'] },
  { id: 'word-to-pdf', name: 'Word to PDF', icon: FileType2, color: '#2b579a', desc: 'Convert DOCX documents to PDF', load: () => import('../tools/pdf/WordToPdfTool'), keywords: ['docx'] },
  { id: 'pdf-to-word', name: 'PDF to Word', icon: FileDown, color: '#185abd', desc: pdfToWord.desc, privacy: pdfToWord.privacy, networkNote: pdfToWord.networkNote, guide: pdfToWord.guide, load: () => import('../tools/pdf/PdfToWordTool'), keywords: ['docx'] },
  { id: 'merge-pdf', name: 'Merge PDFs', icon: GitMerge, color: '#e5322d', desc: 'Combine multiple PDFs into one', load: () => import('../tools/pdf/MergePdfTool'), keywords: ['combine', 'join'] },
  { id: 'split-pdf', name: 'Split PDF', icon: Scissors, color: '#f39c12', desc: 'Split by page range or interval', load: () => import('../tools/pdf/SplitPdfTool') },
  { id: 'compress-pdf', name: 'Compress PDF', icon: Minimize2, color: '#27ae60', desc: 'Make a PDF smaller by re-encoding the JPEG photos and scans in it', guide: COMPRESS_GUIDE, load: () => import('../tools/pdf/CompressPdfTool'), keywords: ['reduce size', 'shrink'] },
  { id: 'pdf-to-image', name: 'PDF to Image', icon: FileOutput, color: '#4a90d9', desc: 'Export pages as images', load: () => import('../tools/pdf/PdfToImageTool'), keywords: ['jpg', 'png'] },
  { id: 'image-to-pdf', name: 'Image to PDF', icon: FileInput, color: '#8e44ad', desc: 'Convert images to PDF document', guide: IMAGE_TO_PDF_GUIDE, load: () => import('../tools/pdf/ImageToPdfTool'), keywords: ['jpg to pdf'] },
  { id: 'rotate-pdf', name: 'Rotate PDF', icon: RotateCcw, color: '#e67e22', desc: 'Rotate individual pages', load: () => import('../tools/pdf/RotatePdfTool') },
  { id: 'page-numbers', name: 'Page Numbers', icon: Hash, color: '#2980b9', desc: 'Add page numbers or watermarks', load: () => import('../tools/pdf/PageNumbersTool') },
  { id: 'protect-pdf', name: 'Protect PDF', icon: Lock, color: '#c0392b', desc: 'Add password protection', load: () => import('../tools/pdf/ProtectPdfTool'), keywords: ['encrypt', 'password'] },
  { id: 'unlock-pdf', name: 'Unlock PDF', icon: Unlock, color: '#16a085', desc: 'Remove password protection', load: () => import('../tools/pdf/UnlockPdfTool'), keywords: ['decrypt', 'password'] },
  { id: 'pdf-metadata', name: 'PDF Metadata', icon: FileText, color: '#34495e', desc: 'View page count and metadata', load: () => import('../tools/pdf/PdfMetadataTool'), keywords: ['properties', 'title', 'author'] },
]

export default [...existing, ...part0, ...part1]
