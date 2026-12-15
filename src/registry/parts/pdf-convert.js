// Registry entries for the "pdf-convert" group. See ../index.js and docs/adding-tools.md.
import {
  FileSearch, BadgeInfo, Type, Ruler, ListOrdered, Palette, Paperclip, ListTree, ChartPie, ScanText, WholeWord, FileMinus,
  FileImage, ImageDown, Images, KeyRound, ShieldBan, FileType, FileCode, CodeXml, FileCode2, BookOpen, Presentation, Camera,
  EyeOff, GitCompareArrows,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const infoSpecs = () => import('../../specs/pdf/pdf-convert-info.js')
const textSpecs = () => import('../../specs/pdf/pdf-convert-text.js')
const metadataSpecs = () => import('../../specs/pdf/pdf-convert-metadata.js')

// Existing components re-used with preset props.
const pdfToImageTool = () => import('../../tools/pdf/PdfToImageTool.jsx')

// Bespoke components of this group.
const passwordTool = () => import('../../tools/pdf/pdf-convert/PdfPasswordTool.jsx')
const documentTool = () => import('../../tools/pdf/pdf-convert/DocumentToPdfTool.jsx')
const toHtmlTool = () => import('../../tools/pdf/pdf-convert/PdfToHtmlTool.jsx')
const viewerTool = () => import('../../tools/pdf/pdf-convert/PdfViewerTool.jsx')
const presentTool = () => import('../../tools/pdf/pdf-convert/PdfPresentTool.jsx')
const screenshotTool = () => import('../../tools/pdf/pdf-convert/PdfScreenshotTool.jsx')
const redactTool = () => import('../../tools/pdf/pdf-convert/RedactPdfTool.jsx')
const compareTool = () => import('../../tools/pdf/pdf-convert/ComparePdfTool.jsx')

const documentGuide = (what, extra) => ({
  steps: [
    `Type or paste your ${what}, or open a file.`,
    'Choose the page size, margins, font and text size, and check the preview.',
    'Download the PDF. Its text stays real text that can be selected and searched.',
  ],
  features: [extra, 'Live preview of the real PDF', 'Page numbers and title', 'Nothing is uploaded'],
})

const imageGuide = label => ({
  steps: [
    'Drop a PDF in the box above, or click to choose one.',
    'Check the page previews and set the quality scale (2× gives sharp images for most uses).',
    `Export every page as a ${label} image (one file per page), or save one of the previewed pages on its own.`,
  ],
  features: [`${label} output`, 'Up to 4× resolution', 'Every page at once', 'Nothing is uploaded'],
})

const INSPECT_FEATURES = ['Nothing is uploaded', 'The file is not changed', 'Reads restricted PDFs too']

export default [
  // ── Viewing ─────────────────────────────────────────────────────────────
  {
    id: 'pdf-viewer', name: 'PDF Viewer', icon: BookOpen, kind: 'live',
    desc: 'Open and read a PDF in your browser: zoom, turn, jump to pages and search its text',
    keywords: ['view pdf', 'open pdf', 'read pdf online', 'pdf reader', 'pdf preview', 'search pdf'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one. Protected PDFs ask for their password.',
        'Scroll through the pages, zoom, turn them, or type a page number to jump.',
        'Search the text to find every page a word appears on, and open full screen to read without distractions.',
      ],
      features: ['Search the text', 'Fit to width or whole page', 'Opens password-protected PDFs', 'Nothing is uploaded'],
    },
    load: viewerTool,
  },
  {
    id: 'pdf-presentation', name: 'PDF Presentation Mode', icon: Presentation, kind: 'live',
    desc: 'Show a PDF full screen one page at a time, like slides, with keyboard, click and swipe controls',
    keywords: ['present pdf', 'pdf slideshow', 'pdf full screen', 'pdf slides', 'presentation from pdf', 'pdf kiosk'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Choose the first page, and whether pages should move on by themselves, then press Start presentation.',
        'Use the arrow keys, Space, a click or a swipe to move between pages; B blanks the screen and Esc ends.',
      ],
      features: ['Full screen, one page at a time', 'Next page ready in advance', 'Timer and auto-advance', 'Nothing is uploaded'],
    },
    load: presentTool,
  },
  {
    id: 'pdf-screenshot', name: 'PDF Screenshot', icon: Camera, kind: 'live',
    desc: 'Capture a PDF page, or an area of it, as a PNG, JPG or WebP picture at up to 600 dpi',
    keywords: ['pdf snapshot', 'capture pdf page', 'pdf page to image', 'crop pdf to image', 'copy pdf as image', 'pdf snipping tool'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Go to the page you want, then keep the whole page or drag to select an area.',
        'Choose the format and resolution, then download the picture or copy it to paste elsewhere.',
      ],
      features: ['Whole page or a selected area', 'Up to 600 dpi', 'Copy to the clipboard', 'Nothing is uploaded'],
    },
    load: screenshotTool,
  },

  {
    id: 'compare-pdf', name: 'Compare PDF Files', icon: GitCompareArrows, kind: 'file',
    desc: 'See what changed between two versions of a PDF: text changes word by word and differences on each page',
    keywords: ['pdf compare', 'pdf diff', 'compare two pdfs', 'pdf differences', 'document comparison', 'what changed in pdf'],
    guide: {
      steps: [
        'Drop the original PDF and the changed PDF in the two boxes above.',
        'Compare the text to see removed and added words with the pages they are on.',
        'Or compare the pages as pictures: every changed pixel is marked in red, and every page can be checked at once.',
      ],
      features: ['Word-by-word text changes', 'Ignores different line wrapping', 'Pixel comparison of each page', 'Nothing is uploaded'],
    },
    load: compareTool,
  },

  // ── Text from PDFs ──────────────────────────────────────────────────────
  {
    id: 'pdf-to-text', name: 'PDF to Text', icon: ScanText, kind: 'file',
    desc: 'Copy all the text out of a PDF as plain text, page by page or as flowing paragraphs',
    keywords: ['extract text from pdf', 'pdf to txt', 'copy text from pdf', 'pdf text extractor', 'convert pdf to text'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Choose whether to join wrapped lines into paragraphs, what goes between pages, and which pages to read.',
        'Press Get text, then copy the text or download it as a .txt file.',
      ],
      features: ['Paragraphs or exact lines', 'Choose the pages', 'Rejoins words split at line ends', 'Nothing is uploaded'],
    },
    load: bindSpec('file', textSpecs, 'pdfToText'),
  },
  {
    id: 'pdf-word-counter', name: 'PDF Word Counter', icon: WholeWord, kind: 'file',
    desc: 'Count the words, characters and sentences in a PDF, in total and page by page',
    keywords: ['count words in pdf', 'pdf word count', 'pdf character count', 'how many words', 'words per page'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'The words, characters and sentences are counted straight away; enter pages to count only some of them.',
        'See the totals, the reading time and the count for every page.',
      ],
      features: ['Words, characters and sentences', 'Count for every page', 'Reading time', 'Nothing is uploaded'],
    },
    load: bindSpec('file', textSpecs, 'pdfWordCounter'),
  },
  {
    id: 'pdf-to-html', name: 'PDF to HTML', icon: FileCode2, kind: 'file',
    desc: 'Turn a PDF into a web page: readable text that fits any screen, or the same layout as the PDF',
    keywords: ['convert pdf to html', 'pdf to web page', 'pdf to webpage', 'pdf html converter', 'pdf to htm'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Choose readable text (headings, paragraphs and lists) or the same layout as the PDF, with or without pictures of the pages.',
        'Press Convert to HTML, check the preview, then download the .html file or copy its code.',
      ],
      features: ['Readable or same-layout HTML', 'Selectable text over page pictures', 'Safe preview', 'Nothing is uploaded'],
    },
    load: toHtmlTool,
  },

  // ── Making PDFs ─────────────────────────────────────────────────────────
  {
    id: 'text-to-pdf', name: 'Text to PDF', icon: FileType, kind: 'live', props: { mode: 'text' },
    desc: 'Turn plain text or a .txt file into a PDF with your choice of page size, font and margins',
    keywords: ['txt to pdf', 'convert text to pdf', 'notepad to pdf', 'plain text pdf', 'save text as pdf'],
    guide: documentGuide('text', 'Keeps line breaks and spacing'),
    load: documentTool,
  },
  {
    id: 'markdown-to-pdf', name: 'Markdown to PDF', icon: FileCode, kind: 'live', props: { mode: 'markdown' },
    desc: 'Turn Markdown into a tidy PDF with headings, lists, tables, code blocks and working links',
    keywords: ['md to pdf', 'convert markdown to pdf', 'readme to pdf', 'markdown pdf export', 'github markdown pdf'],
    guide: documentGuide('Markdown', 'Tables, task lists and code blocks'),
    load: documentTool,
  },
  {
    id: 'html-to-pdf', name: 'HTML to PDF', icon: CodeXml, kind: 'live', props: { mode: 'html' },
    desc: 'Turn HTML into a clean PDF document with headings, lists, tables, links and embedded images',
    keywords: ['convert html to pdf', 'html file to pdf', 'web page to pdf', 'save html as pdf', 'htm to pdf'],
    guide: documentGuide('HTML', 'Scripts never run'),
    load: documentTool,
  },

  // ── PDF to images (presets of the PDF to Image tool) ───────────────────
  {
    id: 'pdf-to-jpg', name: 'PDF to JPG', icon: FileImage, kind: 'file', props: { format: 'jpeg', quality: 0.92 },
    desc: 'Turn every page of a PDF into a JPG image',
    keywords: ['pdf to jpeg', 'convert pdf to jpg', 'pdf page to image', 'save pdf as jpg', 'pdf to picture'],
    guide: imageGuide('JPG'),
    load: pdfToImageTool,
  },
  {
    id: 'pdf-to-png', name: 'PDF to PNG', icon: ImageDown, kind: 'file', props: { format: 'png' },
    desc: 'Turn every page of a PDF into a sharp, lossless PNG image',
    keywords: ['convert pdf to png', 'pdf page to png', 'save pdf as png', 'pdf to image lossless'],
    guide: imageGuide('PNG'),
    load: pdfToImageTool,
  },
  {
    id: 'pdf-to-webp', name: 'PDF to WebP', icon: Images, kind: 'file', props: { format: 'webp', quality: 0.9 },
    desc: 'Turn every page of a PDF into a small WebP image for the web',
    keywords: ['convert pdf to webp', 'pdf page to webp', 'pdf images for website'],
    guide: imageGuide('WebP'),
    load: pdfToImageTool,
  },

  // ── Passwords and permissions ───────────────────────────────────────────
  {
    id: 'change-pdf-password', name: 'Change PDF Password', icon: KeyRound, kind: 'file', props: { mode: 'change' },
    desc: 'Replace the password of a protected PDF with a new one, keeping its print and copy permissions',
    keywords: ['change pdf password', 'new pdf password', 'reset pdf password', 'update pdf password', 'pdf password change'],
    guide: {
      steps: [
        'Drop the password-protected PDF in the box above.',
        'Enter its current password, then the new password twice. Its print, copy and edit permissions are filled in from the file.',
        'Download the PDF with its new password. The old password no longer opens it.',
      ],
      features: ['AES-256 encryption', 'Keeps the file’s print, copy and editing permissions', 'Every new file is checked before download', 'Nothing is uploaded'],
    },
    load: passwordTool,
  },
  {
    id: 'restrict-pdf', name: 'Restrict PDF', icon: ShieldBan, kind: 'file', props: { mode: 'restrict' },
    desc: 'Ask PDF readers to block printing, copying or editing, while anyone can still open the file',
    keywords: ['pdf permissions', 'prevent printing pdf', 'prevent copying pdf', 'no copy pdf', 'owner password', 'read only pdf', 'disable printing'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Choose what to block (printing, copying or editing) and set a permissions password that can lift the restrictions.',
        'Download the restricted PDF. It opens without a password, and readers that respect permissions block what you chose.',
      ],
      features: ['Printing, copying and editing restrictions', 'Opens without a password', 'AES-256 encryption', 'Nothing is uploaded'],
    },
    load: passwordTool,
  },

  // ── Privacy ─────────────────────────────────────────────────────────────
  {
    id: 'redact-pdf', name: 'Redact PDF', icon: EyeOff, kind: 'file',
    desc: 'Black out text and areas of a PDF for good: what is under the boxes is removed, not hidden',
    keywords: ['pdf redaction', 'black out pdf', 'remove text from pdf', 'hide sensitive information', 'censor pdf', 'secure redaction', 'redact names'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Find words, email addresses, phone numbers or card numbers in the text of every page, and drag to draw boxes over anything else. Check every box.',
        'Press Redact & download. Pages with boxes are rebuilt as pictures with the boxes painted in, and the new file is checked before you get it.',
      ],
      features: ['Covered content is removed, not hidden', 'Finds words and personal data in the page text, even where a crop hides it', 'Leaves out comments, form fields, links, metadata and photo details', 'Nothing is uploaded'],
    },
    load: redactTool,
  },
  {
    id: 'remove-pdf-metadata', name: 'Remove PDF Metadata', icon: FileMinus, kind: 'file',
    desc: 'Strip the author, title, dates, XMP data, comment authors, signatures and photo details from a PDF',
    keywords: ['pdf metadata remover', 'clean pdf', 'anonymize pdf', 'remove author from pdf', 'delete pdf properties', 'pdf privacy', 'scrub pdf'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Choose whether to remove comment authors, photo details and digital signatures, and whether to keep the title.',
        'Press Remove metadata, check the list of what was removed (and anything the notes say was kept), and download the clean copy.',
      ],
      features: ['Properties, XMP and leftovers from earlier edits', 'Camera details in photos', 'Signatures with the signer’s details', 'Pages stay exactly the same'],
    },
    load: bindSpec('file', metadataSpecs, 'removePdfMetadata'),
  },

  // ── Inspecting PDFs ─────────────────────────────────────────────────────
  {
    id: 'pdf-inspector', name: 'PDF Inspector', icon: FileSearch, kind: 'file',
    desc: 'See everything about a PDF: properties, page sizes, security, fonts, links, scripts, attachments and more',
    keywords: ['pdf info', 'pdf properties', 'pdf analyzer', 'pdf details', 'check pdf', 'pdf javascript', 'pdf security check', 'pdf metadata viewer'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Read its properties, page sizes, encryption, fonts, links, form fields, scripts and attached files.',
        'Use the warnings to spot hidden JavaScript, actions that open other files, and missing fonts.',
      ],
      features: ['Flags JavaScript and risky actions', 'Shows PDF/A and PDF/UA claims', ...INSPECT_FEATURES.slice(0, 2)],
    },
    load: bindSpec('file', infoSpecs, 'pdfInspector'),
  },
  {
    id: 'pdf-version-checker', name: 'PDF Version Checker', icon: BadgeInfo, kind: 'file',
    desc: 'Find out which PDF version a file uses, which standards it claims and which newer features need a newer reader',
    keywords: ['pdf version', 'what version is my pdf', 'pdf 1.4', 'pdf 1.7', 'pdf 2.0', 'pdf/a check', 'pdf compatibility'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'See the version in the file header, any newer version set inside the document, and the PDF/A, PDF/X or PDF/UA standards it claims.',
        'Check the list of features and the PDF version each one needs.',
      ],
      features: ['Header and catalog versions', 'Feature-by-feature check', ...INSPECT_FEATURES],
    },
    load: bindSpec('file', infoSpecs, 'pdfVersionChecker'),
  },
  {
    id: 'pdf-font-checker', name: 'PDF Font Checker', icon: Type, kind: 'file',
    desc: 'List the fonts a PDF uses on each page and check whether they are embedded',
    keywords: ['pdf fonts', 'what font is this pdf', 'embedded fonts', 'check fonts embedded', 'font list', 'missing fonts', 'pdf font finder'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Every page is read to find the fonts its text really uses, including inside embedded graphics.',
        'Check the Embedded column: fonts that are not embedded may print or display differently elsewhere.',
      ],
      features: ['Embedded, subset or missing', 'Pages for each font', 'Shows whether text can be copied', ...INSPECT_FEATURES.slice(0, 1)],
    },
    load: bindSpec('file', infoSpecs, 'pdfFontChecker'),
  },
  {
    id: 'pdf-page-size', name: 'PDF Page Size Checker', icon: Ruler, kind: 'file',
    desc: 'Measure every page of a PDF in mm, inches or points and see its paper size and orientation',
    keywords: ['pdf page dimensions', 'pdf page size', 'pdf dimensions', 'paper size', 'is my pdf a4', 'letter or a4', 'trim box', 'bleed box'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Choose millimetres, inches, points or pixels, and whether to list every page or each size once.',
        'Read each page’s size, paper name (A4, Letter…), orientation and rotation, plus the trim and bleed boxes if you need them.',
      ],
      features: ['Recognises A, B and US paper sizes', 'Trim, bleed and media boxes', 'Handles rotated pages', 'Nothing is uploaded'],
    },
    load: bindSpec('file', infoSpecs, 'pdfPageSize'),
  },
  {
    id: 'pdf-page-counter', name: 'PDF Page Counter', icon: ListOrdered, kind: 'file',
    desc: 'Count the pages of one or many PDFs at once and get the total',
    keywords: ['count pdf pages', 'how many pages', 'pdf page count', 'total pages', 'number of pages', 'batch page count'],
    guide: {
      steps: [
        'Drop one or more PDFs in the box above. Add more at any time.',
        'Each file’s pages are counted straight away.',
        'Read the total at the top and the count for every file in the table.',
      ],
      features: ['Many files at once', 'Total and average', 'Counts some password-protected files too', 'Nothing is uploaded'],
    },
    load: bindSpec('file', infoSpecs, 'pdfPageCounter'),
  },
  {
    id: 'pdf-color-space', name: 'PDF Color Space Checker', icon: Palette, kind: 'file',
    desc: 'Check whether a PDF uses RGB, CMYK, grayscale or spot colours before you send it to print',
    keywords: ['pdf colour space', 'cmyk or rgb', 'check pdf cmyk', 'spot colors', 'pantone', 'print ready pdf', 'icc profile', 'output intent'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Every page is read to find the colour spaces its text, graphics, images and gradients use.',
        'See which pages use RGB or CMYK, the names of any spot colours, and the print condition the file is made for.',
      ],
      features: ['RGB, CMYK, gray, Lab and spot colours', 'ICC profile names', 'Page by page', 'Nothing is uploaded'],
    },
    load: bindSpec('file', infoSpecs, 'pdfColorSpace'),
  },
  {
    id: 'pdf-attachments', name: 'Extract PDF Attachments', icon: Paperclip, kind: 'file',
    desc: 'Find the files attached inside a PDF and save them, one by one or as a ZIP',
    keywords: ['pdf attachments', 'embedded files', 'extract files from pdf', 'pdf portfolio', 'attached files', 'zugferd', 'factur-x'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Files attached to the document or to comments on its pages are listed with their size, type and date.',
        'Save the ones you need, or all of them as one ZIP file.',
      ],
      features: ['Document and comment attachments', 'Safe file names', 'Download all as ZIP', 'Nothing is uploaded'],
    },
    load: bindSpec('file', infoSpecs, 'pdfAttachments'),
  },
  {
    id: 'pdf-structure', name: 'PDF Structure Viewer', icon: ListTree, kind: 'file',
    desc: 'Browse the objects inside a PDF: catalog, page tree, resources, streams and their contents',
    keywords: ['pdf object tree', 'pdf internals', 'pdf debugger', 'pdf objects', 'pdf dictionary', 'cos objects', 'pdf stream viewer'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'Open the object tree level by level, or see how many objects of each type the file holds.',
        'Look up one object by its number to see its keys and the unpacked contents of its stream.',
      ],
      features: ['Tree from the trailer', 'Object counts by type', 'Stream contents as text or hex', 'Nothing is uploaded'],
    },
    load: bindSpec('file', infoSpecs, 'pdfStructure'),
  },
  {
    id: 'pdf-size-analyzer', name: 'PDF Size Analyzer', icon: ChartPie, kind: 'file',
    desc: 'Find out what makes a PDF large: images, fonts, page content, attachments or leftover data',
    keywords: ['why is my pdf so big', 'pdf file size', 'large pdf', 'pdf space usage', 'reduce pdf size', 'pdf bloat'],
    guide: {
      steps: [
        'Drop a PDF in the box above, or click to choose one.',
        'See how much of the file goes to images, fonts, page content, attachments and the rest.',
        'Check the largest items and the pages they are on, then decide what to compress or remove.',
      ],
      features: ['Adds up to the file size', 'Largest images and fonts', 'Spots leftovers from earlier edits', 'Nothing is uploaded'],
    },
    load: bindSpec('file', infoSpecs, 'pdfSizeAnalyzer'),
  },
]
