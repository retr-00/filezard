// Compare two JSON documents. The comparison is in src/specs/data/json-diff.js:
// key order never matters, inserted and removed list items are lined up (a
// moved item shows as removed plus added), and the changes can be copied as an
// RFC 6902 JSON Patch.
import React, { useDeferredValue, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, TextField, Typography, Alert } from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import SwapVertIcon from '@mui/icons-material/SwapVert'
import { OptionsForm, defaultsFor, CopyButton, DownloadTextButton, StatGrid, ResultTable, panelSx } from '../shells/common'
import { parseJson } from '../../specs/data/json-core.js'
import { diffJson, toJsonPatch, displayPath, summarize } from '../../specs/data/json-diff.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }
const MAX_ROWS = 1000
const SAMPLE = [
  `{
  "name": "Filezard",
  "version": "2.0.0",
  "private": true,
  "tags": ["pdf", "image", "csv"],
  "owner": { "team": "Tools", "email": "tools@example.com" },
  "limits": [{ "type": "upload", "mb": 50 }, { "type": "batch", "files": 20 }]
}`,
  `{
  "version": "2.1.0",
  "name": "Filezard",
  "private": true,
  "tags": ["pdf", "json", "image", "csv"],
  "owner": { "team": "Data tools" },
  "limits": [{ "type": "upload", "mb": 100 }, { "type": "batch", "files": 20 }],
  "license": "MIT"
}`,
]
const OPTIONS = [
  {
    key: 'arrays', label: 'Lists', type: 'select', default: 'ordered',
    choices: [{ value: 'ordered', label: 'Order matters (inserted and removed items are lined up)' }, { value: 'unordered', label: 'Ignore the order of list items' }],
  },
]
const CHANGE_LABEL = { added: 'Added', removed: 'Removed', changed: 'Changed' }

const short = value => {
  if (value === undefined) return ''
  const text = JSON.stringify(value) ?? 'null'
  return text.length > 120 ? `${text.slice(0, 119)}…` : text
}

function Side({ label, value, onChange, error }) {
  const input = useRef(null)
  const open = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) onChange(await file.text())
  }
  return (
    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
      <TextField label={label} value={value} onChange={e => onChange(e.target.value)} multiline minRows={10} maxRows={22} fullWidth error={!!error}
        slotProps={{ htmlInput: { spellCheck: false, style: MONO } }} />
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button size="small" startIcon={<UploadFileIcon />} onClick={() => input.current?.click()} sx={{ textTransform: 'none' }}>Open file</Button>
        <input ref={input} type="file" hidden accept=".json,.txt,application/json" onChange={open} aria-label={`Open a file for ${label}`} />
        {value && <Button size="small" color="inherit" onClick={() => onChange('')} sx={{ textTransform: 'none' }}>Clear</Button>}
      </Box>
      {error && <Typography variant="caption" color="error">{error}</Typography>}
    </Box>
  )
}

export default function JsonDiffTool() {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(OPTIONS))
  const left = useDeferredValue(a)
  const right = useDeferredValue(b)

  const result = useMemo(() => {
    if (!left.trim() || !right.trim()) return null
    const first = parseJson(left)
    const second = parseJson(right)
    if (first.error || second.error) return { errors: [first.error, second.error] }
    try {
      const changes = diffJson(first.value, second.value, options)
      const patch = toJsonPatch(first.value, second.value, options)
      return { changes, patch: JSON.stringify(patch, null, 2), counts: summarize(changes) }
    } catch (e) {
      if (e instanceof RangeError) return { errors: ['These documents are nested too deeply to compare here.', ''] }
      throw e
    }
  }, [left, right, options])

  const changes = result?.changes
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2 }}>
          <Side label="Original JSON" value={a} onChange={setA} error={result?.errors?.[0] ? `Original: ${result.errors[0]}` : ''} />
          <Side label="Changed JSON" value={b} onChange={setB} error={result?.errors?.[1] ? `Changed: ${result.errors[1]}` : ''} />
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" startIcon={<SwapVertIcon />} onClick={() => { setA(b); setB(a) }} disabled={!a && !b} sx={{ textTransform: 'none' }}>Swap sides</Button>
          <Button size="small" onClick={() => { setA(SAMPLE[0]); setB(SAMPLE[1]) }} sx={{ textTransform: 'none' }}>Try an example</Button>
        </Box>
        <OptionsForm options={OPTIONS} values={options} onChange={setOptions} />
      </Paper>

      {!result && (a.trim() || b.trim()) && <Typography variant="body2" color="text.secondary">Add JSON on both sides to compare them.</Typography>}

      {changes && !changes.length && (
        <Alert severity="success" variant="outlined">
          The two documents hold the same data{options.arrays === 'unordered' ? ' (ignoring the order of list items)' : ''}. Key order and spacing are not compared.
        </Alert>
      )}

      {changes?.length > 0 && (
        <>
          <StatGrid color="#0e7490" stats={[
            { label: 'Added', value: result.counts.added.toLocaleString('en-US') },
            { label: 'Removed', value: result.counts.removed.toLocaleString('en-US') },
            { label: 'Changed', value: result.counts.changed.toLocaleString('en-US') },
          ]} />
          <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
            <Typography variant="subtitle2" fontWeight={700}>Differences</Typography>
            <ResultTable maxHeight={520} table={{
              columns: ['Path', 'Change', 'Before', 'After'],
              rows: changes.slice(0, MAX_ROWS).map(c => [displayPath(c.path), CHANGE_LABEL[c.type], short(c.before), short(c.after)]),
            }} />
            {changes.length > MAX_ROWS && <Typography variant="caption" color="text.secondary">Showing the first {MAX_ROWS.toLocaleString('en-US')} of {changes.length.toLocaleString('en-US')} differences. The JSON Patch has all of them.</Typography>}
            <Typography variant="caption" color="text.secondary">
              Paths of removed list items count positions in the original; other paths count positions in the changed document.
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <CopyButton text={result.patch} label="Copy as JSON Patch" />
              <DownloadTextButton text={result.patch} filename="changes.patch.json" type="application/json-patch+json" label="Download JSON Patch" />
            </Box>
          </Paper>
        </>
      )}
    </Box>
  )
}
