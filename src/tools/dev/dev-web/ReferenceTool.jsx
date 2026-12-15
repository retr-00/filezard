// Searchable reference lists: HTTP status codes, MIME types, HTTP headers, git
// commands and the ASCII table. The data and the search live in
// src/specs/dev/dev-web-*.js (tested in Node); this component only shows them.
//   props.dataset: 'http-status' | 'mime' | 'http-headers' | 'git' | 'ascii'
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, TextField, Typography, Chip, Alert, Button, InputAdornment, CircularProgress } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import { CopyIconButton, panelSx } from '../../shells/common'
import { searchItems } from '../../../specs/dev/dev-web-reference.js'

const DATASETS = {
  'http-status': () => import('../../../specs/dev/dev-web-http-status.js'),
  mime: () => import('../../../specs/dev/dev-web-mime.js'),
  'http-headers': () => import('../../../specs/dev/dev-web-http-headers.js'),
  git: () => import('../../../specs/dev/dev-web-git-commands.js'),
  ascii: () => import('../../../specs/dev/dev-web-ascii.js'),
}

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const LIMIT = 300

export function ListView({ reference, items }) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
      {items.map(item => {
        const badge = reference.badge ? reference.badge(item) : ''
        const primary = String(item[reference.primary])
        return (
          <Box component="li" key={item[reference.key]} sx={{ border: '1px solid #eee', borderRadius: 2, px: 1.75, py: 1.25, bgcolor: '#fff', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography component="span" sx={{ fontFamily: reference.code ? undefined : MONO, fontWeight: 700, wordBreak: 'break-word' }}>
                {primary}
              </Typography>
              {!reference.code && <CopyIconButton text={primary} title={`Copy ${primary}`} />}
              {reference.secondary && item[reference.secondary] && (
                <Typography component="span" fontWeight={600} color="text.secondary" sx={{ fontFamily: reference.secondary === 'extensionText' ? MONO : undefined, wordBreak: 'break-word' }}>
                  {item[reference.secondary]}
                </Typography>
              )}
              {badge && <Chip size="small" variant="outlined" label={badge} sx={{ ml: { sm: 'auto' }, maxWidth: '100%' }} />}
            </Box>
            {reference.code && item[reference.code] && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.75, bgcolor: '#f6f8fa', borderRadius: 1.5, pl: 1.25, pr: 0.5, py: 0.25, minWidth: 0 }}>
                <Box component="code" sx={{ fontFamily: MONO, fontSize: '0.85rem', flex: 1, minWidth: 0, overflowX: 'auto', whiteSpace: 'pre', py: 0.5 }}>
                  {item[reference.code]}
                </Box>
                <CopyIconButton text={String(item[reference.code])} title="Copy" />
              </Box>
            )}
            {reference.detail && item[reference.detail] && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.6 }}>
                {item[reference.detail]}
              </Typography>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

export function TableView({ reference, items }) {
  return (
    <Box sx={{ overflow: 'auto', maxHeight: 640, border: '1px solid #eee', borderRadius: 2, bgcolor: '#fff' }}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', '& th, & td': { px: 1.25, py: 0.5, borderBottom: '1px solid #f0f0f0', textAlign: 'left', whiteSpace: 'nowrap' }, '& th': { bgcolor: '#f9fafb', fontWeight: 700, position: 'sticky', top: 0, zIndex: 1 }, '& td': { fontFamily: MONO } }}>
        <thead>
          <tr>{reference.columns.map(c => <th key={c.key} scope="col">{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr key={item[reference.key]}>
              {reference.columns.map(c => (
                <td key={c.key} style={c.key === 'name' ? { fontFamily: 'inherit', whiteSpace: 'normal', minWidth: 180 } : undefined}>
                  {c.copy && item[c.key] && !/^\(|^[A-Z]{2,4}$/.test(item[c.key]) ? (
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
                      <strong>{item[c.key]}</strong>
                      <CopyIconButton text={item[c.key]} title={`Copy ${item.name}`} />
                    </Box>
                  ) : item[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  )
}

export function FileCheck({ data }) {
  const input = useRef(null)
  const [result, setResult] = useState(null)
  const check = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
    setResult({ name: file.name, reported: file.type, byName: data.mimeForName(file.name), byContent: data.sniffMime(head), empty: file.size === 0 })
  }
  const agree = result?.byContent && result?.byName && result.byContent.type === result.byName.type
  return (
    <Paper variant="outlined" sx={panelSx}>
      <Box>
        <Typography variant="subtitle2" fontWeight={700}>Check a file’s real type</Typography>
        <Typography variant="body2" color="text.secondary">Compares the extension with the file’s first bytes. The file is read on your device and never uploaded.</Typography>
      </Box>
      <Button variant="outlined" size="small" startIcon={<UploadFileIcon />} onClick={() => input.current?.click()} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
        Choose a file
      </Button>
      <input ref={input} type="file" hidden onChange={check} aria-label="File to check" />
      {result && (
        <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '200px 1fr' }, gap: { xs: 0.25, sm: 1 }, '& dt': { color: 'text.secondary', fontSize: '0.85rem' }, '& dd': { m: 0, mb: { xs: 1, sm: 0 }, fontFamily: MONO, fontSize: '0.85rem', wordBreak: 'break-word' } }}>
          <dt>File</dt><dd>{result.name}</dd>
          <dt>From the extension</dt><dd>{result.byName ? result.byName.type : 'unknown extension'}</dd>
          <dt>From the content</dt><dd>{result.empty ? 'the file is empty' : result.byContent ? `${result.byContent.type} (${result.byContent.label})` : 'not recognised'}</dd>
          <dt>What the browser reports</dt><dd>{result.reported || '(nothing)'}</dd>
        </Box>
      )}
      {result && result.byContent && result.byName && (
        <Alert severity={agree ? 'success' : 'warning'} variant="outlined">
          {agree ? 'The extension matches the content.' : 'The extension and the content disagree: the file may be misnamed, or a container format (such as ZIP) used by several types.'}
        </Alert>
      )}
    </Paper>
  )
}

export default function ReferenceTool({ dataset = 'http-status' }) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [showAll, setShowAll] = useState(false)
  const deferred = useDeferredValue(query)

  useEffect(() => {
    let alive = true
    const load = DATASETS[dataset]
    if (!load) { setFailed(true); return undefined }
    load().then(m => { if (alive) setData(m) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [dataset])

  const reference = data?.reference
  const results = useMemo(() => {
    if (!reference) return []
    const title = reference.primary === reference.key ? reference.secondary || reference.primary : reference.primary
    return searchItems(reference.items, deferred, { key: reference.key, title, fields: reference.fields, group, exact: reference.exact })
  }, [reference, deferred, group])

  if (failed) return <Alert severity="error" variant="outlined">This list could not be loaded. Check your connection and reload the page.</Alert>
  if (!reference) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress size={22} aria-label="Loading" />
      </Box>
    )
  }

  const shown = showAll ? results : results.slice(0, LIMIT)
  const View = reference.layout === 'table' ? TableView : ListView
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label={reference.searchLabel}
          placeholder={reference.placeholder}
          value={query}
          onChange={e => setQuery(e.target.value)}
          fullWidth
          autoComplete="off"
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { spellCheck: false } }}
        />
        {reference.groups?.length > 0 && (
          <Box role="group" aria-label="Filter" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {[{ value: '', label: 'All' }, ...reference.groups].map(g => (
              <Chip
                key={g.value || 'all'}
                label={g.label}
                clickable
                aria-pressed={group === g.value}
                color={group === g.value ? 'primary' : 'default'}
                variant={group === g.value ? 'filled' : 'outlined'}
                onClick={() => setGroup(g.value)}
              />
            ))}
          </Box>
        )}
        <Typography variant="caption" color="text.secondary" aria-live="polite">
          {results.length === reference.items.length ? `${results.length} entries` : `${results.length} of ${reference.items.length} entries`}
        </Typography>
      </Paper>

      {reference.fileCheck && <FileCheck data={data} />}

      {results.length ? <View reference={reference} items={shown} /> : (
        <Typography variant="body2" color="text.secondary">Nothing matches “{query}”. Try another word, or choose All.</Typography>
      )}
      {results.length > shown.length && (
        <Button onClick={() => setShowAll(true)} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          Show all {results.length}
        </Button>
      )}
      <Typography variant="caption" color="text.secondary">{reference.note}</Typography>
    </Box>
  )
}
