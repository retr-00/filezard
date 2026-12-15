// Registry entries for the "pdf-pages" group. See ../index.js and docs/adding-tools.md.
import {
  FileMinus2, FileSymlink, SquareSplitHorizontal, ArrowDownUp, CopyPlus, ArrowRightLeft, LayoutGrid, BookOpen, Layers2,
  Crop, Scaling, Frame, Droplet, PanelTop, CalendarDays, Tally5, FileX2, Highlighter, Signature, LayoutDashboard,
  ListOrdered, GalleryHorizontalEnd,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const organizeSpecs = () => import('../../specs/pdf/pdf-pages-organize.js')
const layoutSpecs = () => import('../../specs/pdf/pdf-pages-layout.js')
const flattenSpecs = () => import('../../specs/pdf/pdf-pages-flatten.js')
const boxSpecs = () => import('../../specs/pdf/pdf-pages-boxes.js')
const stampSpecs = () => import('../../specs/pdf/pdf-pages-stamp.js')

// Bespoke components (own folder: src/tools/pdf/pdf-pages/), and the existing PDF editor.
const removeBlankTool = () => import('../../tools/pdf/pdf-pages/RemoveBlankPagesTool.jsx')
const organizerTool = () => import('../../tools/pdf/pdf-pages/PdfOrganizerTool.jsx')
const pdfEditor = () => import('../../tools/pdf/PdfEditorTool.jsx')

export default [
  // ── Arranging pages visually (one component, three modes) ───────────────
  {
    id: 'organize-pdf-pages', name: 'Organize PDF Pages', icon: LayoutDashboard, kind: 'file', props: { mode: 'organize' },
    desc: 'See every page of a PDF and move, turn, copy or delete pages, or add blank ones, with drag and drop',
    keywords: ['organize pdf', 'rearrange pdf pages', 'pdf page manager', 'move pdf pages', 'pdf organizer', 'insert blank page', 'sort pdf pages'],
    guide: {
      steps: [
        'Add the PDF whose pages you want to arrange.',
        'Drag pages to move them, or use the arrows under each page. Turn, copy or delete pages one by one, or tick several and change them together. Add blank pages where you need them.',
        'Save the PDF. Undo is there if you change your mind.',
      ],
      features: ['Page thumbnails', 'Drag and drop or arrow buttons', 'Turn, copy, delete and add blank pages', 'Nothing is uploaded'],
    },
    load: organizerTool,
  },
  {
    id: 'reorder-pdf-pages', name: 'Reorder PDF Pages', icon: ListOrdered, kind: 'file', props: { mode: 'reorder' },
    desc: 'Drag the pages of a PDF into a new order, or type the order you want',
    keywords: ['change page order', 'rearrange pages', 'move pages in pdf', 'drag and drop pdf pages', 'reorder pdf', 'swap pdf pages'],
    guide: {
      steps: [
        'Add the PDF whose pages are in the wrong order.',
        'Drag the pages into place, use the arrows, or type the new order, such as 3, 1, 2, 4-10.',
        'Save the reordered PDF.',
      ],
      features: ['Drag and drop', 'Type an order for long documents', 'Reverse or restore the order', 'Nothing is uploaded'],
    },
    load: organizerTool,
  },
  {
    id: 'pdf-page-studio', name: 'PDF Page Studio', icon: GalleryHorizontalEnd, kind: 'file', props: { mode: 'studio' },
    desc: 'Combine pages from several PDFs and pictures, arrange them with drag and drop, and save one PDF',
    keywords: ['pdf studio', 'combine pdf pages', 'mix pages from several pdfs', 'merge selected pages', 'pictures and pdfs into one pdf', 'build a pdf'],
    guide: {
      steps: [
        'Add PDFs and pictures (PNG, JPG, WebP, GIF or BMP). You can add more at any time.',
        'Every page appears as a thumbnail: drag them into order, turn, copy or delete them, and add blank pages.',
        'Save everything as one PDF.',
      ],
      features: ['Mix pages from many PDFs', 'Pictures become pages', 'Drag and drop with undo', 'Nothing is uploaded'],
    },
    load: organizerTool,
  },

  // ── Choosing and ordering pages ─────────────────────────────────────────
  {
    id: 'delete-pdf-pages', name: 'Delete PDF Pages', icon: FileMinus2, kind: 'file',
    desc: 'Remove pages from a PDF by number, for good, and keep the bookmarks and links of the rest',
    keywords: ['remove pages from pdf', 'delete pdf page', 'remove pdf pages', 'delete pages', 'cut pages out of a pdf'],
    load: bindSpec('file', organizeSpecs, 'deletePages'),
  },
  {
    id: 'extract-pdf-pages', name: 'Extract PDF Pages', icon: FileSymlink, kind: 'file',
    desc: 'Copy the pages you choose into a new PDF, or save each part or page as its own file',
    keywords: ['extract pages', 'pdf page extractor', 'save pages as pdf', 'select pages from pdf', 'pull pages out of pdf', 'separate pdf pages'],
    load: bindSpec('file', organizeSpecs, 'extractPages'),
  },
  {
    id: 'extract-odd-even-pages', name: 'Extract Odd or Even Pages', icon: SquareSplitHorizontal, kind: 'file',
    desc: 'Save just the odd or just the even pages of a PDF, or both as two files',
    keywords: ['odd pages', 'even pages', 'split odd and even pages', 'print double sided manually', 'manual duplex printing'],
    load: bindSpec('file', organizeSpecs, 'extractOddEven'),
  },
  {
    id: 'reverse-pdf-pages', name: 'Reverse PDF Pages', icon: ArrowDownUp, kind: 'file',
    desc: 'Flip the page order of a PDF so the last page comes first',
    keywords: ['reverse page order', 'reverse pdf', 'backwards pdf', 'invert page order', 'last page first'],
    load: bindSpec('file', organizeSpecs, 'reversePages'),
  },
  {
    id: 'duplicate-pdf-pages', name: 'Duplicate PDF Pages', icon: CopyPlus, kind: 'file',
    desc: 'Repeat pages in a PDF: each page several times in a row, or the whole document as sets',
    keywords: ['copy pdf pages', 'repeat pages', 'duplicate page', 'multiple copies in one pdf', 'clone pages'],
    load: bindSpec('file', organizeSpecs, 'duplicatePages'),
  },
  {
    id: 'interleave-pdf-pages', name: 'Interleave PDF Pages', icon: ArrowRightLeft, kind: 'file',
    desc: 'Merge two PDFs by alternating their pages, or put a scan of fronts and backs back in order',
    keywords: ['alternate merge', 'collate pdf', 'merge odd and even pages', 'duplex scan', 'combine front and back scans', 'alternating pages'],
    guide: {
      steps: [
        'Add two PDFs (move them up or down to set which comes first), or one scan with all the fronts first and all the backs after.',
        'Choose where the pages come from, how many to take from each set in turn, and whether the second set runs backwards.',
        'Interleave the pages and download the new PDF.',
      ],
      features: ['Fixes duplex scans from one-sided scanners', 'One or more pages at a time', 'Leftover pages go at the end', 'Nothing is uploaded'],
    },
    load: bindSpec('file', organizeSpecs, 'interleavePages'),
  },
  {
    id: 'remove-blank-pdf-pages', name: 'Remove Blank Pages from PDF', icon: FileX2, kind: 'file',
    desc: 'Find empty pages in a PDF, scanned blanks included, and remove them in one go',
    keywords: ['delete blank pages', 'remove empty pages', 'blank page remover', 'scanned blank pages', 'clean up scan'],
    guide: {
      steps: [
        'Add the PDF, for example a scan of double-sided pages with empty backs.',
        'Choose what counts as blank. For scans, choose “Scanned blanks”, and ignore the edges if the scanner leaves shadows there.',
        'Remove the blank pages, check the page-by-page table and download the cleaned PDF.',
      ],
      features: ['Finds scanned blank pages', 'Shows how marked each page is', 'Keeps bookmarks and links', 'Nothing is uploaded'],
    },
    load: removeBlankTool,
  },

  // ── Page size ───────────────────────────────────────────────────────────
  {
    id: 'crop-pdf', name: 'Crop PDF', icon: Crop, kind: 'file',
    desc: 'Trim the edges of PDF pages by an exact amount on each side, on every page or just some',
    keywords: ['trim pdf', 'cut pdf margins', 'remove white margins', 'pdf crop box', 'crop pdf pages'],
    load: bindSpec('file', boxSpecs, 'cropPdf'),
  },
  {
    id: 'resize-pdf-pages', name: 'Resize PDF Pages', icon: Scaling, kind: 'file',
    desc: 'Change the page size of a PDF to A4, Letter, A3 or a custom size, scaling the content to fit',
    keywords: ['change pdf page size', 'a4 to letter', 'letter to a4', 'scale pdf', 'pdf page size', 'resize pdf'],
    load: bindSpec('file', boxSpecs, 'resizePdf'),
  },
  {
    id: 'add-pdf-margins', name: 'Add Margins to PDF', icon: Frame, kind: 'file',
    desc: 'Add white space around PDF pages, for binding, notes or printers that cut off the edges',
    keywords: ['pdf margins', 'add white space to pdf', 'binding margin', 'gutter', 'add border to pdf', 'extend pdf page'],
    load: bindSpec('file', boxSpecs, 'addMargins'),
  },

  // ── Printing layouts ────────────────────────────────────────────────────
  {
    id: 'n-up-pdf', name: 'N-up PDF (Pages per Sheet)', icon: LayoutGrid, kind: 'file',
    desc: 'Put 2, 4, 6, 8, 9 or 16 PDF pages on each sheet to print handouts or save paper',
    keywords: ['multiple pages per sheet', '2 pages per sheet', '4 pages per page', 'pages per sheet', 'n-up', 'handout', 'print several pages on one'],
    load: bindSpec('file', layoutSpecs, 'nUpPages'),
  },
  {
    id: 'pdf-booklet', name: 'PDF Booklet Maker', icon: BookOpen, kind: 'file',
    desc: 'Rearrange a PDF onto folded sheets, so it prints double-sided as a booklet you can staple',
    keywords: ['booklet', 'saddle stitch', 'zine', 'imposition', 'print as booklet', 'fold and staple', 'pamphlet'],
    guide: {
      steps: [
        'Add the PDF you want to print as a booklet.',
        'Pick the paper, the reading direction and, for thick documents, how many pages go in each folded booklet.',
        'Download the result, print it double-sided flipping on the short edge, then fold the stack and staple along the fold.',
      ],
      features: ['Pages put in folding order', 'Blank pages added where needed', 'Several booklets for thick documents', 'Nothing is uploaded'],
    },
    load: bindSpec('file', layoutSpecs, 'bookletPages'),
  },

  // ── Text on pages ───────────────────────────────────────────────────────
  {
    id: 'watermark-pdf', name: 'Watermark PDF', icon: Droplet, kind: 'file',
    desc: 'Stamp see-through text such as CONFIDENTIAL or DRAFT across PDF pages, once or repeated',
    keywords: ['pdf watermark', 'add watermark to pdf', 'confidential stamp', 'draft watermark', 'stamp text on pdf'],
    load: bindSpec('file', stampSpecs, 'watermarkPdf'),
  },
  {
    id: 'pdf-header-footer', name: 'Add Header and Footer to PDF', icon: PanelTop, kind: 'file',
    desc: 'Add text to the top and bottom of PDF pages, with page numbers, the date and the file name',
    keywords: ['pdf header', 'pdf footer', 'running header', 'page x of y', 'add text to every page', 'header and footer'],
    load: bindSpec('file', stampSpecs, 'headerFooter'),
  },
  {
    id: 'add-date-to-pdf', name: 'Add Date to PDF', icon: CalendarDays, kind: 'file',
    desc: 'Stamp today’s date, or any date, in the style and corner you choose on PDF pages',
    keywords: ['date stamp pdf', 'stamp date', 'received date', 'add today date', 'dated pdf', 'pdf date'],
    load: bindSpec('file', stampSpecs, 'addDate'),
  },
  {
    id: 'bates-numbering', name: 'Bates Numbering', icon: Tally5, kind: 'file',
    desc: 'Number every page of one or more PDFs with a running Bates number such as ABC000001, for legal documents',
    keywords: ['bates stamp', 'bates numbers', 'legal page numbering', 'discovery numbering', 'document control numbers', 'pdf bates'],
    guide: {
      steps: [
        'Add the PDFs in the order they should be numbered; move them up or down to change it.',
        'Set the prefix, the first number, how many digits and where the number goes on the page.',
        'Download the numbered files, and copy or save the log of which numbers each file got.',
      ],
      features: ['Numbers run on across files', 'Zero-padded numbers', 'CSV log of every file', 'Nothing is uploaded'],
    },
    load: bindSpec('file', stampSpecs, 'batesNumbering'),
  },

  // ── Marking up and signing (presets of the PDF editor) ──────────────────
  {
    id: 'annotate-pdf', name: 'Annotate PDF', icon: Highlighter, kind: 'file', props: { initialTool: 'highlight', initialColor: '#facc15' },
    desc: 'Highlight, draw on, box and add notes to a PDF, then save the marks into its pages',
    keywords: ['highlight pdf', 'mark up pdf', 'draw on pdf', 'pdf annotator', 'add notes to pdf', 'comment on pdf'],
    guide: {
      steps: [
        'Add the PDF you want to mark up.',
        'The highlighter is ready: drag over the page to highlight. Switch tools to add text, draw freehand, draw boxes or cover something with a white box.',
        'Save and download. The marks become part of the pages, so they look the same in every PDF reader and printer. A white box only hides what is under it (it can still be copied); use Redact PDF to remove text for good.',
      ],
      features: ['Highlight, draw, boxes and text', 'Any colour', 'Works on every page', 'Nothing is uploaded'],
    },
    load: pdfEditor,
  },
  {
    id: 'sign-pdf', name: 'Sign PDF', icon: Signature, kind: 'file', props: { initialTool: 'draw', initialColor: '#1e3a8a' },
    desc: 'Sign a PDF by drawing your signature on the page or adding a picture of it (a visible signature, not a digital certificate)',
    keywords: ['sign pdf online', 'esign', 'add signature to pdf', 'draw signature', 'fill and sign', 'signature on pdf'],
    guide: {
      steps: [
        'Add the PDF you need to sign and go to the right page.',
        'The pen is ready: sign on the page with your mouse, finger or stylus. Or use the image button to add a picture of your signature (a PNG with a see-through background looks best), then move or resize it with Select.',
        'Add the date or your name with the text tool if needed, then save and download the signed PDF.',
      ],
      features: ['Draw or add a picture of your signature', 'Sign on any page', 'Add the date or your name', 'Nothing is uploaded'],
    },
    load: pdfEditor,
  },

  // ── Forms and comments ──────────────────────────────────────────────────
  {
    id: 'flatten-pdf', name: 'Flatten PDF', icon: Layers2, kind: 'file',
    desc: 'Turn filled-in form fields, comments and highlights into ordinary page content that can no longer be edited',
    keywords: ['flatten pdf form', 'flatten annotations', 'make form uneditable', 'lock form fields', 'burn in comments', 'flatten fillable pdf'],
    load: bindSpec('file', flattenSpecs, 'flattenPdf'),
  },
]
