// Compare two texts (or two Markdown documents) line by line, word by word or
// character by character. The comparison logic is in src/specs/text/diff.js.
//   props.markdown  Markdown labels and samples, plus an option to compare the
//                   rendered text only (ignoring Markdown syntax)
import React, { useEffect, useRef, useState } from 'react'
import { Paper, Box, TextField, Button, Typography, Alert } from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import SwapVertIcon from '@mui/icons-material/SwapVert'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DownloadIcon from '@mui/icons-material/Download'
import { OptionsForm, defaultsFor, StatGrid, copyText, downloadData, panelSx } from '../shells/common'
import { compareLines, collapseRows, compareInline, unifiedPatch, percent } from '../../specs/text/diff.js'
import { formatCount } from '../../specs/text/spec-utils.js'

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const MAX_ROWS = 3000
const MAX_PARTS = 6000
const TOO_DEEP = 'This Markdown is nested too deeply to compare as text. Set “What to compare” to “The Markdown source” instead.'

const TEXT_SAMPLE = [
  'Filezard runs in your browser.\nFiles never leave your computer.\nIt is free to use.\nThere is no sign-up.\n',
  'Filezard runs entirely in your browser.\nFiles never leave your device.\nIt is free to use.\nNo account is needed.\nIt works offline once loaded.\n',
]
const MARKDOWN_SAMPLE = [
  '# Setup\n\nInstall the **app** and run it.\n\n- Step one\n- Step two\n',
  'Setup\n=====\n\nInstall the _app_, then run it.\n\n* Step one\n* Step two\n* Step three\n',
]

function optionsFor(markdown) {
  const list = [
    {
      key: 'mode', label: 'Compare', type: 'select', default: 'lines', choices: [
        { value: 'lines', label: 'Line by line' }, { value: 'words', label: 'Word by word' }, { value: 'chars', label: 'Character by character' },
      ],
    },
  ]
  if (markdown) {
    list.push({
      key: 'compare', label: 'What to compare', type: 'select', default: 'source', choices: [
        { value: 'source', label: 'The Markdown source' }, { value: 'text', label: 'Only the text (ignore formatting)' },
      ],
      help: '“Only the text” hides changes like **bold** → _italic_ or * → - bullets.',
    })
  }
  list.push(
    { key: 'ignoreCase', label: 'Ignore upper and lower case', type: 'toggle', default: false },
    { key: 'ignoreWhitespace', label: 'Ignore differences in spacing', type: 'toggle', default: false },
    { key: 'onlyChanges', label: 'Show only changed lines (and 3 around them)', type: 'toggle', default: false, show: v => v.mode === 'lines' },
  )
  return list
}

const ROW_BG = { same: 'transparent', removed: '#ffebe9', added: '#e6ffec' }
const MARK_BG = { removed: '#ffc1bc', added: '#abf2bc' }
const SIGN = { same: ' ', removed: '−', added: '+' }
const SIGN_LABEL = { removed: 'Removed line', added: 'Added line' }

function Mark({ type, children }) {
  return (
    <Box component={type === 'removed' ? 'del' : 'ins'} sx={{ bgcolor: MARK_BG[type], textDecoration: 'none', borderRadius: '2px' }}>
      {children}
    </Box>
  )
}

function LineView({ rows }) {
  const shown = rows.slice(0, MAX_ROWS)
  const numberSx = { color: 'text.disabled', textAlign: 'right', pr: 1, userSelect: 'none' }
  return (
    <Box sx={{ fontFamily: MONO, fontSize: '0.8rem', lineHeight: 1.6, border: '1px solid #eee', borderRadius: 2, overflow: 'auto', maxHeight: 640, bgcolor: '#fff' }}>
      {shown.map((row, i) => (row.type === 'skip' ? (
        <Box key={i} sx={{ px: 1.5, py: 0.25, bgcolor: '#f6f8fa', color: 'text.secondary', textAlign: 'center', fontFamily: 'inherit' }}>
          {`⋯ ${formatCount(row.count)} unchanged line${row.count === 1 ? '' : 's'}`}
        </Box>
      ) : (
        <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '3.5em 3.5em 1.5em minmax(0, 1fr)', bgcolor: ROW_BG[row.type], minWidth: 0 }}>
          <Box sx={numberSx}>{row.oldNo ?? ''}</Box>
          <Box sx={numberSx}>{row.newNo ?? ''}</Box>
          <Box title={SIGN_LABEL[row.type]} sx={{ textAlign: 'center', fontWeight: 700, color: row.type === 'removed' ? '#cf222e' : '#1a7f37' }}>
            {SIGN[row.type]}
            {row.type !== 'same' && <Box component="span" sx={visuallyHidden}>{SIGN_LABEL[row.type]}: </Box>}
          </Box>
          <Box sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', pr: 1 }}>
            {row.parts
              ? row.parts.map((part, k) => (part.changed ? <Mark key={k} type={row.type}>{part.value}</Mark> : <span key={k}>{part.value}</span>))
              : (row.text || ' ')}
          </Box>
        </Box>
      )))}
    </Box>
  )
}

// Read by screen readers, not shown. Sizes are strings: in sx a bare 1 means 100%.
const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', p: 0, m: '-1px', border: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }

function InlineView({ parts }) {
  return (
    <Box sx={{ fontFamily: MONO, fontSize: '0.85rem', lineHeight: 1.7, whiteSpace: 'pre-wrap', wordBreak: 'break-word', border: '1px solid #eee', borderRadius: 2, p: 2, maxHeight: 640, overflow: 'auto', bgcolor: '#fff' }}>
      {parts.slice(0, MAX_PARTS).map((part, i) => {
        if (part.added) return <Box key={i} component="ins" sx={{ bgcolor: MARK_BG.added, textDecoration: 'none' }}>{part.value}</Box>
        if (part.removed) return <Box key={i} component="del" sx={{ bgcolor: MARK_BG.removed, textDecorationColor: '#cf222e' }}>{part.value}</Box>
        return <span key={i}>{part.value}</span>
      })}
    </Box>
  )
}

function TextSide({ label, value, onChange, accept }) {
  const fileInput = useRef(null)
  const open = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) onChange(await file.text())
  }
  return (
    <Box sx={{ minWidth: 0 }}>
      <TextField
        label={label}
        value={value}
        onChange={e => onChange(e.target.value)}
        multiline
        minRows={8}
        maxRows={20}
        fullWidth
        slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: MONO, fontSize: '0.85rem' } } }}
      />
      <Box sx={{ display: 'flex', gap: 1, mt: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button size="small" startIcon={<UploadFileIcon />} onClick={() => fileInput.current?.click()} sx={{ textTransform: 'none' }}>Open file</Button>
        <input ref={fileInput} type="file" hidden accept={accept} onChange={open} aria-label={`Open a file for ${label}`} />
        {value && <Button size="small" color="inherit" onClick={() => onChange('')} sx={{ textTransform: 'none' }}>Clear</Button>}
        <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>{formatCount(value.length)} characters</Typography>
      </Box>
    </Box>
  )
}

export default function TextDiffTool({ markdown = false }) {
  const schema = optionsFor(markdown)
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(schema))
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const compared = useRef({ a: '', b: '' })
  const runId = useRef(0)

  useEffect(() => {
    const id = ++runId.current
    if (!a && !b) {
      setResult(null)
      return undefined
    }
    const timer = setTimeout(async () => {
      setBusy(true)
      try {
        let left = a
        let right = b
        if (markdown && options.compare === 'text') {
          const { markdownToPlainText } = await import('../../specs/text/markdown.js')
          try {
            left = markdownToPlainText(a)
            right = markdownToPlainText(b)
          } catch {
            // Thousands of nested > or list levels overflow the Markdown reader's stack
            // (a RangeError in Chrome and Safari, "too much recursion" in Firefox).
            throw new Error(TOO_DEEP)
          }
        }
        let next
        if (options.mode === 'lines') {
          const { rows, stats } = compareLines(left, right, options)
          next = { kind: 'lines', rows: options.onlyChanges ? collapseRows(rows) : rows, stats }
        } else {
          const { parts, stats } = compareInline(left, right, options)
          next = { kind: 'inline', parts, stats }
        }
        if (id === runId.current) {
          compared.current = { a: left, b: right }
          setResult(next)
        }
      } catch (error) {
        if (id === runId.current) setResult({ error: error?.message || 'These texts could not be compared.' })
      } finally {
        if (id === runId.current) setBusy(false)
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [a, b, options, markdown])

  useEffect(() => {
    if (!copied) return undefined
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])

  const names = markdown ? ['original.md', 'changed.md'] : ['original.txt', 'changed.txt']
  const patch = () => unifiedPatch(compared.current.a, compared.current.b, { oldName: names[0], newName: names[1] })
  const sample = markdown ? MARKDOWN_SAMPLE : TEXT_SAMPLE
  const accept = markdown ? '.md,.markdown,.txt,text/markdown,text/plain' : '.txt,.md,.csv,.json,.html,.xml,.yaml,.yml,.log,.js,.css,text/*'
  const stats = result?.stats
  const identical = stats && !stats.added && !stats.removed
  const unit = result?.kind === 'lines' ? 'Lines' : options.mode === 'chars' ? 'Characters' : 'Words'

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2 }}>
          <TextSide label={markdown ? 'Original Markdown' : 'Original text'} value={a} onChange={setA} accept={accept} />
          <TextSide label={markdown ? 'Changed Markdown' : 'Changed text'} value={b} onChange={setB} accept={accept} />
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" startIcon={<SwapVertIcon />} onClick={() => { setA(b); setB(a) }} disabled={!a && !b} sx={{ textTransform: 'none' }}>Swap sides</Button>
          <Button size="small" onClick={() => { setA(sample[0]); setB(sample[1]) }} sx={{ textTransform: 'none' }}>Try an example</Button>
        </Box>
        <OptionsForm options={schema} values={options} onChange={setOptions} />
      </Paper>

      {result?.error && <Alert severity="error" variant="outlined">{result.error}</Alert>}

      {stats && (
        <>
          {identical ? (
            <Alert severity="success" variant="outlined">
              {options.ignoreCase || options.ignoreWhitespace || options.compare === 'text'
                ? 'No differences with the current settings.'
                : 'The two texts are identical.'}
            </Alert>
          ) : (
            <StatGrid
              stats={[
                { label: `${unit} added`, value: formatCount(stats.added) },
                { label: `${unit} removed`, value: formatCount(stats.removed) },
                { label: `${unit} unchanged`, value: formatCount(stats.same) },
                { label: 'Similarity', value: percent(stats.similarity) },
              ]}
            />
          )}
          {!identical && (
            <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
              <Typography variant="subtitle2" fontWeight={700}>
                Differences{busy ? ' (updating…)' : ''}
              </Typography>
              {result.kind === 'lines' ? <LineView rows={result.rows} /> : <InlineView parts={result.parts} />}
              {result.kind === 'lines' && result.rows.length > MAX_ROWS && (
                <Typography variant="caption" color="text.secondary">
                  Showing the first {formatCount(MAX_ROWS)} lines. Turn on “Show only changed lines” or download the patch to see everything.
                </Typography>
              )}
              {result.kind === 'inline' && result.parts.length > MAX_PARTS && (
                <Typography variant="caption" color="text.secondary">Showing the first {formatCount(MAX_PARTS)} changes. Compare line by line to see everything.</Typography>
              )}
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={async () => setCopied(await copyText(patch()))} sx={{ textTransform: 'none' }}>
                  {copied ? 'Copied' : 'Copy as patch'}
                </Button>
                <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => downloadData(patch(), 'changes.patch', 'text/x-diff;charset=utf-8')} sx={{ textTransform: 'none' }}>
                  Download .patch
                </Button>
              </Box>
            </Paper>
          )}
        </>
      )}
    </Box>
  )
}
