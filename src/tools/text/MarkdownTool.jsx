// Markdown editor, previewer and Markdown-to-HTML converter in one component.
//   mode 'editor'   toolbar, write/split/preview layout, .md and .html downloads
//   mode 'preview'  paste Markdown, see it rendered
//   mode 'html'     Markdown in, HTML code out (with a preview tab)
// Rendering logic lives in src/specs/text/markdown.js; display safety in ../shells/SafeHtmlFrame.jsx.
import React, { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Paper, Box, TextField, Button, Typography, Alert, IconButton, Tooltip, ToggleButton, ToggleButtonGroup, Tabs, Tab, useMediaQuery,
} from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import FormatBoldIcon from '@mui/icons-material/FormatBold'
import FormatItalicIcon from '@mui/icons-material/FormatItalic'
import StrikethroughSIcon from '@mui/icons-material/StrikethroughS'
import TitleIcon from '@mui/icons-material/Title'
import LinkIcon from '@mui/icons-material/Link'
import CodeIcon from '@mui/icons-material/Code'
import FormatQuoteIcon from '@mui/icons-material/FormatQuote'
import FormatListBulletedIcon from '@mui/icons-material/FormatListBulleted'
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered'
import CheckBoxOutlinedIcon from '@mui/icons-material/CheckBoxOutlined'
import DataObjectIcon from '@mui/icons-material/DataObject'
import TableChartIcon from '@mui/icons-material/TableChart'
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule'
import { OptionsForm, defaultsFor, CopyButton, DownloadTextButton, panelSx } from '../shells/common'
import { renderMarkdown, wrapHtmlDocument, firstHeading } from '../../specs/text/markdown.js'
import { wrapSelection, prefixLines, insertBlock, codeBlock, insertLink, TABLE_TEMPLATE } from '../../specs/text/markdown-edit.js'
import { countWords, formatDuration, DEFAULT_READING_WPM } from '../../specs/text/stats.js'
import { formatCount } from '../../specs/text/spec-utils.js'
import SafeHtmlFrame, { sanitizeHtml, prepareForFrame } from '../shells/SafeHtmlFrame'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }

const SAMPLE = `# Project notes

A short **Markdown** example with _emphasis_, \`inline code\` and a [link](https://example.com).

## Contents

- [Tasks](#tasks)
- [Data](#data)

## Tasks

- [x] Write the outline
- [ ] Review the draft
- [ ] Publish

## Data

| Month | Visitors |
| :---- | -------: |
| May   |    1,204 |
| June  |    1,588 |

> Tip: links that point at headings, like the contents above, work in the preview.

\`\`\`js
const greeting = 'Hello, Markdown'
console.log(greeting)
\`\`\`
`

const OPTIONS = {
  gfm: { key: 'gfm', label: 'GitHub extras (tables, task lists, strikethrough, bare links)', type: 'toggle', default: true },
  breaks: { key: 'breaks', label: 'Treat every line break as a new line', type: 'toggle', default: false, help: 'Off: single line breaks join lines, as in standard Markdown.', show: v => v.gfm },
  headingIds: { key: 'headingIds', label: 'Give headings ids (for links to sections)', type: 'toggle', default: true },
  fullDocument: { key: 'fullDocument', label: 'Complete HTML page (with <head> and simple styles)', type: 'toggle', default: false },
  sanitize: { key: 'sanitize', label: 'Remove unsafe HTML (scripts, event handlers, javascript: links)', type: 'toggle', default: true },
}
const OPTIONS_FOR = {
  editor: [OPTIONS.gfm, OPTIONS.breaks],
  preview: [OPTIONS.gfm, OPTIONS.breaks],
  html: [OPTIONS.gfm, OPTIONS.breaks, OPTIONS.headingIds, OPTIONS.fullDocument, OPTIONS.sanitize],
}

const TOOLBAR = [
  { label: 'Bold (Ctrl+B)', icon: FormatBoldIcon, key: 'b', run: (v, s, e) => wrapSelection(v, s, e, '**', '**', 'bold text') },
  { label: 'Italic (Ctrl+I)', icon: FormatItalicIcon, key: 'i', run: (v, s, e) => wrapSelection(v, s, e, '_', '_', 'italic text') },
  { label: 'Strikethrough', icon: StrikethroughSIcon, run: (v, s, e) => wrapSelection(v, s, e, '~~', '~~', 'struck text') },
  { label: 'Heading', icon: TitleIcon, run: (v, s, e) => prefixLines(v, s, e, () => '## ') },
  { label: 'Link (Ctrl+K)', icon: LinkIcon, key: 'k', run: insertLink },
  { label: 'Inline code', icon: CodeIcon, run: (v, s, e) => wrapSelection(v, s, e, '`', '`', 'code') },
  { label: 'Quote', icon: FormatQuoteIcon, run: (v, s, e) => prefixLines(v, s, e, () => '> ') },
  { label: 'Bulleted list', icon: FormatListBulletedIcon, run: (v, s, e) => prefixLines(v, s, e, () => '- ') },
  { label: 'Numbered list', icon: FormatListNumberedIcon, run: (v, s, e) => prefixLines(v, s, e, i => `${i + 1}. `) },
  { label: 'Task list', icon: CheckBoxOutlinedIcon, run: (v, s, e) => prefixLines(v, s, e, () => '- [ ] ') },
  { label: 'Code block', icon: DataObjectIcon, run: codeBlock },
  { label: 'Table', icon: TableChartIcon, run: (v, s, e) => insertBlock(v, s, e, TABLE_TEMPLATE) },
  { label: 'Horizontal line', icon: HorizontalRuleIcon, run: (v, s, e) => insertBlock(v, s, e, '---') },
]

function render(md, options, headingIds) {
  try {
    return { html: renderMarkdown(md, { gfm: options.gfm, breaks: options.breaks, headingIds }) }
  } catch {
    return { html: '', error: 'This Markdown could not be rendered. Check for very deeply nested lists or quotes.' }
  }
}

export default function MarkdownTool({ mode = 'editor' }) {
  const narrow = useMediaQuery('(max-width:899.95px)', { noSsr: true })
  const [md, setMd] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(OPTIONS_FOR[mode]))
  const [view, setView] = useState(narrow ? 'write' : 'split')
  const [tab, setTab] = useState('code')
  const area = useRef(null)
  const fileInput = useRef(null)
  const deferred = useDeferredValue(md)
  const title = useMemo(() => firstHeading(deferred) || 'Document', [deferred])
  const words = useMemo(() => countWords(deferred), [deferred])

  // What the preview shows: always sanitised, always with heading ids so section links work.
  const shown = useMemo(() => render(deferred, options, true), [deferred, options.gfm, options.breaks]) // eslint-disable-line react-hooks/exhaustive-deps
  const clean = useMemo(() => sanitizeHtml(shown.html), [shown])
  const preview = useMemo(() => prepareForFrame(clean), [clean])

  // What the HTML converter outputs, following its own options.
  const htmlOutput = useMemo(() => {
    if (mode !== 'html' || !deferred.trim()) return ''
    const { html } = render(deferred, options, options.headingIds)
    const body = options.sanitize ? sanitizeHtml(html) : html
    return options.fullDocument ? wrapHtmlDocument(body.trim(), { title }) : body
  }, [mode, deferred, options, title])

  // The selection to restore once React has written the edited text into the textarea.
  const pendingSelection = useRef(null)
  useLayoutEffect(() => {
    const el = area.current
    const selection = pendingSelection.current
    if (!el || !selection) return
    pendingSelection.current = null
    el.focus()
    el.setSelectionRange(selection.start, selection.end)
  }, [md])

  const apply = action => {
    const el = area.current
    if (!el) return
    const result = action.run(md, el.selectionStart, el.selectionEnd)
    pendingSelection.current = { start: result.start, end: result.end }
    setMd(result.text)
  }

  const onKeyDown = e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
    const action = TOOLBAR.find(a => a.key === e.key.toLowerCase())
    if (action) {
      e.preventDefault()
      // Keep Ctrl+K from also reaching the app-wide shortcut that opens the tool search.
      e.stopPropagation()
      apply(action)
    }
  }

  const openFile = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) setMd(await file.text())
  }

  const editorHeight = mode === 'editor' ? 520 : 420
  const input = (
    <TextField
      label="Markdown"
      placeholder="Write or paste Markdown…"
      value={md}
      onChange={e => setMd(e.target.value)}
      onKeyDown={mode === 'editor' ? onKeyDown : undefined}
      inputRef={area}
      multiline
      minRows={mode === 'editor' ? 20 : 10}
      maxRows={mode === 'editor' ? 20 : 24}
      fullWidth
      slotProps={{ htmlInput: { spellCheck: mode === 'editor', style: MONO } }}
    />
  )

  const frame = (
    <SafeHtmlFrame html={preview.html} height={mode === 'editor' ? editorHeight : 480} />
  )

  const fileButtons = (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
      <Button size="small" startIcon={<UploadFileIcon />} onClick={() => fileInput.current?.click()} sx={{ textTransform: 'none' }}>
        Open file
      </Button>
      <input ref={fileInput} type="file" hidden accept=".md,.markdown,.mdown,.txt,text/markdown,text/plain" onChange={openFile} />
      <Button size="small" onClick={() => setMd(SAMPLE)} sx={{ textTransform: 'none' }}>Try an example</Button>
      {md && <Button size="small" color="inherit" onClick={() => setMd('')} sx={{ textTransform: 'none' }}>Clear</Button>}
      <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
        {formatCount(words)} {words === 1 ? 'word' : 'words'} · {formatCount(md.length)} characters · {formatDuration(words / DEFAULT_READING_WPM)} read
      </Typography>
    </Box>
  )

  const blockedNote = preview.blocked > 0 && (
    <Alert severity="info" variant="outlined">
      {preview.blocked === 1 ? '1 image is' : `${preview.blocked} images are`} shown as a placeholder: loading {preview.blocked === 1 ? 'it' : 'them'} would contact another site.
      {mode !== 'html' ? ' The downloaded HTML file keeps the image addresses, so they appear when you open it.' : ' The HTML code keeps the image addresses.'}
    </Alert>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        {mode === 'editor' && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, justifyContent: 'space-between' }}>
            <Box role="toolbar" aria-label="Formatting" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.25 }}>
              {TOOLBAR.map(action => (
                <Tooltip key={action.label} title={action.label}>
                  <span>
                    <IconButton size="small" aria-label={action.label} disabled={view === 'preview'} onClick={() => apply(action)}>
                      <action.icon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              ))}
            </Box>
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(e, v) => v && setView(v)} aria-label="Layout">
              <ToggleButton value="write" sx={{ textTransform: 'none', px: 1.5 }}>Write</ToggleButton>
              <ToggleButton value="split" sx={{ textTransform: 'none', px: 1.5 }}>Split</ToggleButton>
              <ToggleButton value="preview" sx={{ textTransform: 'none', px: 1.5 }}>Preview</ToggleButton>
            </ToggleButtonGroup>
          </Box>
        )}

        {mode === 'editor' ? (
          <Box sx={{ display: 'grid', gridTemplateColumns: view === 'split' ? { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' } : '1fr', gap: 2 }}>
            {view !== 'preview' && input}
            {view !== 'write' && frame}
          </Box>
        ) : input}

        {fileButtons}
        <OptionsForm options={OPTIONS_FOR[mode]} values={options} onChange={setOptions} />
      </Paper>

      {shown.error && <Alert severity="error" variant="outlined">{shown.error}</Alert>}
      {blockedNote}

      {mode === 'editor' && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <DownloadTextButton text={md} filename={`${slugName(title)}.md`} type="text/markdown" label="Download .md" />
          <DownloadTextButton text={md.trim() ? wrapHtmlDocument(clean.trim(), { title }) : ''} filename={`${slugName(title)}.html`} type="text/html" label="Download .html" />
          <CopyButton text={md.trim() ? clean.trim() : ''} label="Copy HTML" />
        </Box>
      )}

      {mode === 'preview' && (
        <Paper variant="outlined" sx={panelSx}>
          <Typography variant="subtitle2" fontWeight={700}>Preview</Typography>
          {md.trim() ? frame : <Typography variant="body2" color="text.secondary">Your rendered Markdown appears here.</Typography>}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <CopyButton text={md.trim() ? clean.trim() : ''} label="Copy HTML" />
            <DownloadTextButton text={md.trim() ? wrapHtmlDocument(clean.trim(), { title }) : ''} filename={`${slugName(title)}.html`} type="text/html" label="Download .html" />
          </Box>
        </Paper>
      )}

      {mode === 'html' && (
        <Paper variant="outlined" sx={panelSx}>
          <Tabs value={tab} onChange={(e, v) => setTab(v)} aria-label="Result" sx={{ minHeight: 0, '& .MuiTab-root': { textTransform: 'none', minHeight: 36 } }}>
            <Tab value="code" label="HTML code" />
            <Tab value="preview" label="Preview" />
          </Tabs>
          {tab === 'code' ? (
            <TextField
              label="HTML"
              value={htmlOutput}
              multiline
              minRows={12}
              maxRows={24}
              fullWidth
              slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: MONO } }}
            />
          ) : (
            md.trim() ? frame : <Typography variant="body2" color="text.secondary">Your rendered Markdown appears here.</Typography>
          )}
          {!options.sanitize && (
            <Typography variant="caption" color="text.secondary">
              The code above keeps any scripts or event handlers from your Markdown. The preview always removes them.
            </Typography>
          )}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <CopyButton text={htmlOutput} label="Copy HTML" />
            <DownloadTextButton text={htmlOutput} filename={`${slugName(title)}.html`} type="text/html" />
          </Box>
        </Paper>
      )}
    </Box>
  )
}

function slugName(title) {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'document'
}
