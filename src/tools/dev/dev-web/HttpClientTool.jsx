// HTTP client: sends a real request with fetch() straight from the browser to the
// address the user enters (privacy: 'network' on its registry entry). Cookies are
// never sent, no Referer leaves the page, and responses are shown as text only.
// Request building, limits and error wording live in src/specs/dev/dev-web-http-client.js.
import React, { useRef, useState } from 'react'
import { Paper, Box, TextField, MenuItem, Button, Typography, Alert, Tabs, Tab, FormControlLabel, Switch, CircularProgress } from '@mui/material'
import SendIcon from '@mui/icons-material/Send'
import { OptionsForm, defaultsFor, CopyButton, downloadData, ResultTable, panelSx } from '../../shells/common'
import { HTTP_CLIENT_OPTIONS, METHODS, buildFetch, sendRequest, responseFileName } from '../../../specs/dev/dev-web-http-client.js'
import { generateCode } from '../../../specs/dev/dev-web-request.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }

export default function HttpClientTool() {
  const [method, setMethod] = useState('GET')
  const [url, setUrl] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(HTTP_CLIENT_OPTIONS))
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [problem, setProblem] = useState('')
  const [warnings, setWarnings] = useState([])
  const [tab, setTab] = useState('body')
  const [pretty, setPretty] = useState(true)
  const lastRequest = useRef(null)

  const values = { ...options, method, url }
  const preview = buildFetch(values, { pageProtocol: typeof location !== 'undefined' ? location.protocol : 'https:' })

  const send = async e => {
    e?.preventDefault()
    setProblem('')
    setResult(null)
    if (preview.error) { setProblem(preview.error); return }
    setWarnings(preview.warnings)
    lastRequest.current = preview.request
    setBusy(true)
    const response = await sendRequest(preview, { timeoutMs: (Number(options.timeout) || 30) * 1000, now: () => performance.now() })
    setBusy(false)
    if (!response.ok) setProblem(response.error)
    else setResult(response)
  }

  const bodyText = result?.body?.kind === 'text' ? (pretty && result.body.pretty ? result.body.pretty : result.body.text) : ''

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Alert severity="info" variant="outlined">
        Requests go directly from your browser to the address you enter; nothing passes through Filezard and your cookies are never sent.
        Browsers only show a response when the server allows requests from other websites (CORS). Many APIs do not, and then the request
        fails here even though it works from a terminal: use “Copy as cURL” for those.
      </Alert>

      <Paper variant="outlined" sx={panelSx} component="form" onSubmit={send}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '140px minmax(0, 1fr) auto' }, gap: 1.5, alignItems: 'start' }}>
          <TextField select label="Method" size="small" value={method} onChange={e => setMethod(e.target.value)}>
            {METHODS.map(m => <MenuItem key={m} value={m}>{m}</MenuItem>)}
          </TextField>
          <TextField label="URL" size="small" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://api.example.com/items" fullWidth slotProps={{ htmlInput: { spellCheck: false, inputMode: 'url' } }} />
          <Button type="submit" variant="contained" disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <SendIcon />} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' }, height: 40 }}>
            {busy ? 'Sending…' : 'Send'}
          </Button>
        </Box>
        <OptionsForm options={HTTP_CLIENT_OPTIONS} values={options} onChange={setOptions} fixed={{ method }} />
        {preview.error && url.trim() && <Typography variant="caption" color="error">{preview.error}</Typography>}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <CopyButton label="Copy as cURL" text={preview.request ? generateCode(preview.request, 'curl').code : ''} />
          <CopyButton label="Copy as fetch()" text={preview.request ? generateCode(preview.request, 'fetch').code : ''} />
        </Box>
      </Paper>

      {warnings.length > 0 && <Alert severity="warning" variant="outlined">{warnings.join(' ')}</Alert>}
      {problem && <Alert severity="error" variant="outlined">{problem}</Alert>}

      {result && (
        <Paper variant="outlined" sx={panelSx} aria-live="polite">
          <Typography variant="h6" fontWeight={700} sx={{ fontSize: '1.05rem', color: result.status >= 400 || result.status === 0 ? '#c62828' : result.status >= 300 ? '#b45309' : '#15803d' }}>
            {result.line}
          </Typography>
          {result.opaqueRedirect && (
            <Alert severity="info" variant="outlined">The server answered with a redirect. Browsers do not show its details to pages; turn on “Follow redirects” to follow it.</Alert>
          )}
          <Tabs value={tab} onChange={(e, v) => setTab(v)} aria-label="Response" sx={{ minHeight: 0, '& .MuiTab-root': { textTransform: 'none', minHeight: 36 } }}>
            <Tab value="body" label="Body" />
            <Tab value="headers" label={`Headers (${result.headers.length})`} />
          </Tabs>
          {tab === 'body' && (
            <>
              {result.body.kind === 'empty' && <Typography variant="body2" color="text.secondary">The response has no body.</Typography>}
              {result.body.kind === 'binary' && (
                <Typography variant="body2" color="text.secondary">
                  This is binary content ({result.contentType || 'unknown type'}). Download it to open it.
                </Typography>
              )}
              {result.body.kind === 'text' && (
                <>
                  {result.body.pretty && (
                    <FormControlLabel control={<Switch checked={pretty} onChange={e => setPretty(e.target.checked)} />} label={<Typography variant="body2">Indent JSON</Typography>} />
                  )}
                  <TextField label="Response body" value={bodyText} multiline minRows={8} maxRows={28} fullWidth slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: MONO } }} />
                </>
              )}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                <CopyButton text={bodyText} label="Copy body" />
                <Button size="small" variant="outlined" disabled={!result.bytes.length} onClick={() => downloadData(new Blob([result.bytes], { type: result.contentType || 'application/octet-stream' }), responseFileName(result.body, result.contentType))} sx={{ textTransform: 'none' }}>
                  Download body
                </Button>
              </Box>
            </>
          )}
          {tab === 'headers' && (
            <>
              <ResultTable table={{ columns: ['Header', 'Value'], rows: result.headers }} />
              <Typography variant="caption" color="text.secondary">
                For requests to other websites, browsers only show a few headers unless the server lists more in Access-Control-Expose-Headers.
              </Typography>
            </>
          )}
        </Paper>
      )}
    </Box>
  )
}
