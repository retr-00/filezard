// Registry entries for the "files" group. See ../index.js and docs/adding-tools.md.
import { FileArchive, PackageOpen, Archive, FileSearch, FileQuestionMark, ArrowLeftRight, FolderTree, ChartPie, Files, FilePenLine } from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const zipSpecs = () => import('../../specs/files/zip.js')
const fileInfoSpecs = () => import('../../specs/files/file-info.js')
const fileTypeSpecs = () => import('../../specs/files/file-type.js')
const compareSpecs = () => import('../../specs/files/file-compare.js')

// Bespoke components.
const zipTool = () => import('../../tools/files/ZipTool.jsx')
const folderTool = () => import('../../tools/files/FolderTool.jsx')
const duplicateTool = () => import('../../tools/files/DuplicateFinderTool.jsx')
const renameTool = () => import('../../tools/files/BatchRenameTool.jsx')

export default [
  // Maintainer exemplar for the file shell (keep as is; add entries below).
  {
    id: 'create-zip', name: 'Create ZIP', icon: FileArchive, kind: 'file',
    desc: 'Put several files into one ZIP archive, with a choice of compression',
    keywords: ['zip files', 'compress files', 'make zip', 'archive', 'zip folder'],
    load: bindSpec('file', zipSpecs, 'createZip'),
  },

  // ── ZIP archives ────────────────────────────────────────────────────────
  {
    id: 'extract-zip', name: 'Extract ZIP', icon: PackageOpen, kind: 'file', props: { mode: 'extract' },
    desc: 'Unzip a ZIP file in your browser and save its files, or all of them into a folder',
    keywords: ['unzip', 'unzip files', 'zip extractor', 'open zip', 'decompress zip', 'extract files', 'unzip online', 'zip opener'],
    guide: {
      steps: [
        'Drop a ZIP file in the box above, or click to choose one.',
        'Check the list of files. Names that try to escape the folder and signs of a ZIP bomb are caught before anything is unpacked.',
        'Extract everything into a new folder (Chrome and Edge on a computer), or save the files you need one at a time.',
      ],
      features: ['ZIP files up to 2 GB', 'Protection against unsafe paths and ZIP bombs', 'Every file checked against its checksum', 'Nothing is uploaded'],
    },
    load: zipTool,
  },
  {
    id: 'zip-viewer', name: 'ZIP File Viewer', icon: Archive, kind: 'file', props: { mode: 'view' },
    desc: 'Look inside a ZIP without extracting it: names, sizes, dates and previews of text and images',
    keywords: ['view zip contents', 'zip browser', 'open zip file', 'list zip contents', 'preview zip', 'what is in this zip', 'zip archive viewer'],
    guide: {
      steps: [
        'Drop a ZIP file in the box above, or click to choose one.',
        'Browse or filter the files and see their folders, sizes, dates and compression.',
        'Preview text files and pictures, or save single files.',
      ],
      features: ['No extracting needed', 'Previews of text, images and raw bytes', 'Also opens DOCX, EPUB, JAR and APK files', 'Nothing is uploaded'],
    },
    load: zipTool,
  },

  // ── Inspecting files ────────────────────────────────────────────────────
  {
    id: 'file-info-viewer', name: 'File Info Viewer', icon: FileSearch, kind: 'file',
    desc: 'See a file’s real format, size, dates, text encoding, image size, SHA-256 and first bytes',
    keywords: ['file info', 'file properties', 'file details', 'file inspector', 'file metadata', 'what is this file', 'hex dump', 'file checksum', 'image dimensions'],
    guide: {
      steps: [
        'Drop a file in the box above, or click to choose one.',
        'Read its real format, size and dates, the text encoding and line endings of text files, and the size of pictures.',
        'Copy the SHA-256 checksum or the first bytes if you need them.',
      ],
      features: ['Format detected from the content', 'Flags a wrong extension', 'SHA-256 checksum', 'Nothing is uploaded'],
    },
    load: bindSpec('file', fileInfoSpecs, 'fileInfoViewer'),
  },
  {
    id: 'file-type-checker', name: 'File Type Checker', icon: FileQuestionMark, kind: 'file',
    desc: 'Find out what files really are from their contents and spot wrong or missing extensions',
    keywords: ['file type detector', 'identify file type', 'what file type is this', 'magic bytes', 'file signature', 'check file extension', 'wrong extension', 'mime type'],
    guide: {
      steps: [
        'Drop one or more files in the box above.',
        'Each file is identified from its first bytes, not its name, and checked against its extension.',
        'Download a correctly named copy of any file whose extension is wrong or missing.',
      ],
      features: ['About 150 formats recognised', 'Spots renamed and extension-less files', 'Checks many files at once', 'Nothing is uploaded'],
    },
    load: bindSpec('file', fileTypeSpecs, 'fileTypeChecker'),
  },
  {
    id: 'compare-files', name: 'Compare Two Files', icon: ArrowLeftRight, kind: 'file',
    desc: 'Check whether two files are exactly the same and see where they differ, byte by byte',
    keywords: ['file compare', 'binary compare', 'compare files', 'are two files identical', 'file diff', 'byte comparison', 'compare binary files'],
    guide: {
      steps: [
        'Drop the two files to compare in the box above.',
        'Every byte is compared. Large files are read in pieces, so the page stays responsive.',
        'See whether they are identical, where the first difference is and which stretches changed.',
      ],
      features: ['Any file type', 'Exact byte-by-byte check', 'Line and character of the first change in text', 'Nothing is uploaded'],
    },
    load: bindSpec('file', compareSpecs, 'compareTwoFiles'),
  },

  // ── Folders ─────────────────────────────────────────────────────────────
  {
    id: 'folder-contents', name: 'Folder Contents Viewer', icon: FolderTree, kind: 'live', props: { mode: 'overview' },
    desc: 'See what a folder holds: file counts, types, sizes and dates, and export the file list as CSV',
    keywords: ['folder overview', 'folder inspector', 'list files in folder', 'directory listing', 'export file list', 'count files', 'print folder contents', 'folder tree'],
    guide: {
      steps: [
        'Choose a folder, or drop one in the box. Your browser asks for permission to read it.',
        'See how many files it holds and their types, sizes and dates, folder by folder.',
        'Download the file list as a spreadsheet (CSV), JSON or a text tree.',
      ],
      features: ['Counts files in every subfolder', 'Spreadsheet-ready CSV export', 'Text tree export', 'Nothing is uploaded'],
    },
    load: folderTool,
  },
  {
    id: 'folder-size-analyzer', name: 'Folder Size Analyzer', icon: ChartPie, kind: 'live', props: { mode: 'sizes' },
    desc: 'Find out which folders and files take up the most space',
    keywords: ['file size analyzer', 'disk usage', 'folder size', 'largest files', 'what is taking up space', 'storage analyzer', 'disk space'],
    guide: {
      steps: [
        'Choose a folder, or drop one in the box. Your browser asks for permission to read it.',
        'See which subfolders are biggest, and open them to dig deeper.',
        'Check the largest files and the space each file type uses, and export the list if you need it.',
      ],
      features: ['Drill down folder by folder', 'Largest files list', 'Space by file type', 'Nothing is uploaded'],
    },
    load: folderTool,
  },
  {
    id: 'duplicate-file-finder', name: 'Duplicate File Finder', icon: Files, kind: 'live',
    desc: 'Find identical files in a folder by comparing their contents, and see how much space they waste',
    keywords: ['find duplicate files', 'duplicate finder', 'duplicate photos', 'identical files', 'dedupe files', 'same file twice', 'remove duplicates'],
    guide: {
      steps: [
        'Choose a folder, or drop one in the box. Subfolders are included.',
        'Files of the same size are compared by their SHA-256 checksum, so only true copies are listed.',
        'Download the report and remove the extra copies yourself. Nothing is deleted for you.',
      ],
      features: ['Exact content match, not just names', 'Shows the space you could free', 'CSV report and list of extra copies', 'Nothing is uploaded or deleted'],
    },
    load: duplicateTool,
  },
  {
    id: 'batch-rename-files', name: 'Batch Rename Files', icon: FilePenLine, kind: 'live',
    desc: 'Rename many files at once with patterns, numbering, find and replace and letter case',
    keywords: ['bulk rename', 'batch rename', 'rename multiple files', 'file renamer', 'rename photos', 'sequential numbering', 'mass rename'],
    guide: {
      steps: [
        'Choose the folder with the files, or drop files in the box.',
        'Set the new name pattern, numbering, find and replace and letter case, and check the preview.',
        'Rename the files in place (Chrome, Edge and Opera on a computer, with undo) or download renamed copies as a ZIP.',
      ],
      features: ['Preview of every new name', 'Checks every name before renaming', 'Undo while the page is open', 'Nothing is uploaded'],
    },
    load: renameTool,
  },
]
