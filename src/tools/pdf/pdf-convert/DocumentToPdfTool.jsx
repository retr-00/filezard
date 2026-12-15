// Text to PDF, Markdown to PDF and HTML to PDF.
//   props.mode  'text' | 'markdown' | 'html'
// The input is turned into blocks (src/specs/pdf/pdf-convert-markup.js; HTML is parsed inertly,
// never shown in the page) and laid out with pdf-lib (src/specs/pdf/pdf-convert-compose.js).
// The preview draws the real PDF with pdf.js.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, TextField, Button, Typography, Alert } from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import { OptionsForm, defaultsFor, effectiveValues, downloadData, panelSx } from '../../shells/common'
import { DownloadButton } from '../../../components/UploadZone'
import { composePdf, textToBlocks } from '../../../specs/pdf/pdf-convert-compose.js'
import { markdownToBlocks, htmlToBlocks } from '../../../specs/pdf/pdf-convert-markup.js'
import PdfPagesPreview from './PdfPagesPreview.jsx'

const AUTO_LIMIT = 150000 // characters; longer inputs are converted on request

const OPTIONS = [
  { key: 'pageSize', label: 'Page size', type: 'select', default: 'A4', choices: [{ value: 'A4', label: 'A4' }, { value: 'Letter', label: 'US Letter' }, { value: 'Legal', label: 'US Legal' }, { value: 'A5', label: 'A5' }, { value: 'A3', label: 'A3' }] },
  { key: 'orientation', label: 'Orientation', type: 'select', default: 'portrait', choices: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
  { key: 'margin', label: 'Margins', type: 'select', default: 'normal', choices: [{ value: 'narrow', label: 'Narrow (1.3 cm)' }, { value: 'normal', label: 'Normal (2 cm)' }, { value: 'wide', label: 'Wide (2.8 cm)' }] },
  { key: 'font', label: 'Font', type: 'select', default: 'sans', choices: [{ value: 'sans', label: 'Helvetica (sans-serif)' }, { value: 'serif', label: 'Times (serif)' }, { value: 'mono', label: 'Courier (monospace)' }] },
  { key: 'fontSize', label: 'Text size', type: 'number', default: 11, min: 7, max: 24, step: 0.5, unit: 'pt' },
  { key: 'lineSpacing', label: 'Line spacing', type: 'select', default: 1.4, choices: [{ value: 1.2, label: 'Compact' }, { value: 1.4, label: 'Normal' }, { value: 1.7, label: 'Relaxed' }] },
  { key: 'pageNumbers', label: 'Page numbers', type: 'toggle', default: true },
  { key: 'title', label: 'Title (saved in the PDF’s properties)', type: 'text', default: '', placeholder: 'Optional', wide: true },
]

const MODES = {
  text: {
    label: 'Text',
    placeholder: 'Type or paste text…',
    accept: '.txt,.text,.log,.csv,.md,text/plain',
    help: 'Line breaks and spaces are kept. A form feed character starts a new page. Choose Courier to keep columns lined up.',
    sample: 'Packing list\n============\n\nClothes\n    3 shirts, 2 trousers\n    Rain jacket\n\nDocuments\n    Passport\n    Tickets (printed)\n\nItem        Qty   Packed\nCharger     1     yes\nAdapter     2     no\n',
    toBlocks: (input, values) => textToBlocks(input, { mono: values.font === 'mono' }),
  },
  markdown: {
    label: 'Markdown',
    placeholder: 'Type or paste Markdown…',
    accept: '.md,.markdown,.mdown,.txt,text/markdown,text/plain',
    help: 'Headings, lists, task lists, tables, code, quotes, links and embedded images are laid out. A line with <!-- pagebreak --> or \\pagebreak starts a new page.',
    sample: '# Trip plan\n\nWe leave on **Friday morning** and come back on _Sunday_. Details are on the [booking page](https://example.com/booking).\n\n## To do\n\n- [x] Book the cabin\n- [ ] Buy food\n- [ ] Check the weather\n\n## Costs\n\n| Item | Cost |\n|:-----|-----:|\n| Cabin | €240 |\n| Fuel | €60 |\n| **Total** | **€300** |\n\n> Bring warm clothes: nights are cold.\n\n```\nMeeting point: north car park, 8:00\n```\n',
    toBlocks: input => markdownToBlocks(input),
  },
  html: {
    label: 'HTML',
    placeholder: 'Paste HTML (a whole page or a fragment)…',
    accept: '.html,.htm,.xhtml,text/html',
    help: 'The structure is converted: headings, paragraphs, lists, tables, links and embedded images. Page styles (CSS) and scripts are not used; the PDF gets a clean document layout.',
    sample: '<h1>Welcome pack</h1>\n<p>Thanks for joining. Here is what you need for your <strong>first week</strong>.</p>\n<h2>Contacts</h2>\n<table>\n  <tr><th>Who</th><th>Email</th></tr>\n  <tr><td>Office manager</td><td>office@example.com</td></tr>\n  <tr><td>IT help</td><td>it@example.com</td></tr>\n</table>\n<h2>First day</h2>\n<ol>\n  <li>Collect your badge at reception.</li>\n  <li>Set up your laptop.</li>\n  <li>Lunch with the team.</li>\n</ol>\n<blockquote>Questions? Visit <a href="https://example.com/help">the help page</a>.</blockquote>\n',
    toBlocks: input => htmlToBlocks(input),
  },
}

const describeChars = chars => chars.slice(0, 24).map(c => (/\s/.test(c) ? JSON.stringify(c) : c)).join(' ') + (chars.length > 24 ? ' …' : '')

const MAX_OPEN_BYTES = 20 * 1024 * 1024

function fileNameFor(title, source) {
  // Only a file name loses its extension; a title such as "Report v1.2" is kept whole.
  const base = (title.trim() || String(source || 'document').replace(/\.[a-z0-9]{1,8}$/i, '')).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim()
  return `${base || 'document'}.pdf`
}

export default function DocumentToPdfTool({ mode = 'markdown' }) {
  const cfg = MODES[mode] || MODES.markdown
  const [input, setInput] = useState('')
  const [sourceName, setSourceName] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(OPTIONS))
  const values = useMemo(() => effectiveValues(OPTIONS, options), [options])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [requested, setRequested] = useState(0)
  const runId = useRef(0)
  const fileInput = useRef(null)
  const large = input.length > AUTO_LIMIT

  useEffect(() => {
    if (!input.trim()) {
      runId.current++
      setResult(null)
      setError('')
      setBusy(false)
      return undefined
    }
    if (large && !requested) {
      // A long input waits for the button. An earlier run (started before an edit reset the
      // request) is dropped, and its PDF no longer matches the text, so it is cleared too.
      runId.current++
      setResult(null)
      setBusy(false)
      return undefined
    }
    const id = ++runId.current
    setBusy(true)
    const timer = setTimeout(async () => {
      try {
        const blocks = cfg.toBlocks(input, values)
        const out = await composePdf(blocks, {
          pageSize: values.pageSize, landscape: values.orientation === 'landscape', margin: values.margin, font: values.font,
          fontSize: values.fontSize, lineSpacing: Number(values.lineSpacing), pageNumbers: values.pageNumbers, title: values.title,
        })
        if (id !== runId.current) return
        setResult(out)
        setError('')
      } catch {
        if (id === runId.current) { setResult(null); setError('The PDF could not be made from this input.') }
      } finally {
        if (id === runId.current) setBusy(false)
      }
    }, 600)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, values, mode, requested])

  // A new edit of a long input waits for the button again.
  useEffect(() => { if (large) setRequested(0) }, [input, large])

  const openFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_OPEN_BYTES) {
      setError(`${file.name} is larger than 20 MB, which is too much text to lay out in a browser tab. Split it into smaller files.`)
      return
    }
    try {
      const text = await file.text()
      setSourceName(file.name)
      setInput(text)
      setError('')
    } catch {
      setError(`${file.name} could not be read.`)
    }
  }

  const download = () => {
    if (result) downloadData(result.bytes, fileNameFor(values.title, sourceName), 'application/pdf')
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box>
          <TextField
            label={cfg.label}
            placeholder={cfg.placeholder}
            value={input}
            onChange={e => setInput(e.target.value)}
            multiline
            minRows={10}
            maxRows={24}
            fullWidth
            slotProps={{ htmlInput: { spellCheck: mode === 'text', style: mode === 'text' ? undefined : { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' } } }}
          />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1, alignItems: 'center' }}>
            <Button size="small" startIcon={<UploadFileIcon />} onClick={() => fileInput.current?.click()} sx={{ textTransform: 'none' }}>
              Open file
            </Button>
            <input ref={fileInput} type="file" hidden accept={cfg.accept} onChange={openFile} />
            <Button size="small" onClick={() => { setSourceName(''); setInput(cfg.sample) }} sx={{ textTransform: 'none' }}>
              Try an example
            </Button>
            {input && (
              <Button size="small" color="inherit" onClick={() => { setInput(''); setSourceName('') }} sx={{ textTransform: 'none' }}>
                Clear
              </Button>
            )}
            <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
              {input.length.toLocaleString()} characters
            </Typography>
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>{cfg.help}</Typography>
        </Box>

        <OptionsForm options={OPTIONS} values={options} onChange={setOptions} />

        {large && (
          <Button variant="outlined" onClick={() => setRequested(n => n + 1)} disabled={busy} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
            {busy ? 'Working…' : 'Make the PDF'}
          </Button>
        )}
        <Typography variant="caption" color="text.secondary">
          The PDF uses the standard PDF fonts, so its text can be selected and searched. They cover Western European languages; other characters are replaced. Nothing is uploaded.
        </Typography>
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {result?.replaced?.length > 0 && (
        <Alert severity="warning" variant="outlined">
          {result.replaced.length === 1 ? 'This character is' : `These ${result.replaced.length} characters are`} not in the standard PDF fonts, so {result.replaced.length === 1 ? 'it was' : 'they were'} replaced by a close match or “?”: {describeChars(result.replaced)}
        </Alert>
      )}
      {result?.skippedImages?.length > 0 && (
        <Alert severity="info" variant="outlined">
          {result.skippedImages.length === 1 ? '1 image was' : `${result.skippedImages.length} images were`} left out and shown as a label. Only PNG and JPEG pictures embedded in the document (data: addresses) are included; pictures from the web are never downloaded.
        </Alert>
      )}

      <Paper variant="outlined" sx={panelSx}>
        <PdfPagesPreview bytes={result?.bytes || null} busy={busy} />
        <DownloadButton onClick={download} disabled={!result || busy} label={result ? `Download PDF (${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'})` : 'Download PDF'} />
      </Paper>
    </Box>
  )
}
