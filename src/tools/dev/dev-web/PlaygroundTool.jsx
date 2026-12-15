// HTML / CSS / JavaScript playground.
//   mode 'html'  HTML, CSS and JavaScript editors with a live preview and console
//   mode 'css'   CSS first, on a small HTML page
//   mode 'js'    JavaScript with the console; the page preview can be shown
// User code runs only inside <iframe sandbox="allow-scripts"> (never allow-same-origin)
// whose document starts with a Content-Security-Policy that blocks requests for scripts,
// styles, images, fonts and data from other addresses. It cannot stop the code from sending
// the frame itself to another address; when the frame starts to leave its page the bridge
// says so, and the preview is reloaded from the code (or stopped, if it keeps leaving), with
// a line in the console. Console output arrives by postMessage; messages count only if they
// come from this frame (event.source) and carry the current run's token. The document is
// built by src/specs/dev/dev-web-playground.js, where it is tested.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Paper, Box, Button, Tabs, Tab, TextField, Typography, FormControlLabel, Switch } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import DownloadIcon from '@mui/icons-material/Download'
import { downloadData, panelSx } from '../../shells/common'
import {
  buildPlaygroundDocument, buildDownloadDocument, EXAMPLES, MESSAGE_SOURCE, MAX_MESSAGES, createLeaveGuard, PREVIEW_RELOADED, PREVIEW_STOPPED,
} from '../../../specs/dev/dev-web-playground.js'

const MODES = {
  html: { tabs: ['html', 'css', 'js'], preview: true, autoRun: true },
  css: { tabs: ['css', 'html'], preview: true, autoRun: true },
  js: { tabs: ['js', 'html', 'css'], preview: false, autoRun: false },
}
const LABELS = { html: 'HTML', css: 'CSS', js: 'JavaScript' }
const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem', lineHeight: 1.5, tabSize: 2 }
const LEVEL_COLORS = { error: '#c62828', warn: '#b45309', info: '#1d4ed8', debug: '#6b7280', log: '#1f2937' }

let runCounter = 0

export default function PlaygroundTool({ mode = 'html' }) {
  const setup = MODES[mode] || MODES.html
  const [code, setCode] = useState(() => ({ ...EXAMPLES[mode] || EXAMPLES.html }))
  const [tab, setTab] = useState(setup.tabs[0])
  const [autoRun, setAutoRun] = useState(setup.autoRun)
  const [showPreview, setShowPreview] = useState(setup.preview)
  const [srcDoc, setSrcDoc] = useState('')
  const [logs, setLogs] = useState([])
  // A new key gives a fresh frame: used to put the preview back after it left its page.
  const [frameKey, setFrameKey] = useState(0)
  const [stopped, setStopped] = useState(false)
  const stoppedRef = useRef(false)
  const leaveGuard = useRef(null)
  if (!leaveGuard.current) leaveGuard.current = createLeaveGuard()
  const frame = useRef(null)
  const runToken = useRef('')
  const editor = useRef(null)
  const pendingSelection = useRef(null)
  const escapePressed = useRef(false)
  // The JavaScript of the last Run: updates made while typing HTML or CSS reuse it.
  const ranJs = useRef(code.js)

  const stopPreview = (value) => {
    stoppedRef.current = value
    setStopped(value)
  }

  const run = (source = code) => {
    runCounter += 1
    runToken.current = `run-${runCounter}-${Date.now()}`
    ranJs.current = source.js
    leaveGuard.current.reset()
    stopPreview(false)
    setLogs([])
    setSrcDoc(buildPlaygroundDocument({ ...source, run: runToken.current }))
  }

  // Console messages from the frame: only from this frame and only from the latest run.
  useEffect(() => {
    const note = text => setLogs(list => [...list.slice(-(MAX_MESSAGES - 1)), { level: 'warn', text }])
    const onMessage = event => {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const data = event.data
      if (!data || data.source !== MESSAGE_SOURCE || data.run !== runToken.current) return
      if (data.level === 'leave') {
        // The code is sending the frame to another address. The request cannot be taken back,
        // but the other page is not left in the preview: a fresh frame loads the code again.
        const action = leaveGuard.current.left(event.source)
        if (action === 'reload') { note(PREVIEW_RELOADED); setFrameKey(k => k + 1) }
        if (action === 'stop') { note(PREVIEW_STOPPED); stopPreview(true) }
        return
      }
      if (data.level === 'clear') { setLogs([]); return }
      const level = Object.hasOwn(LEVEL_COLORS, data.level) ? data.level : 'log'
      setLogs(list => [...list.slice(-(MAX_MESSAGES - 1)), { level, text: String(data.text) }])
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  // Run the example once on open.
  useEffect(() => { run() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Re-run shortly after HTML or CSS edits stop, with the JavaScript of the last Run.
  // JavaScript only runs when asked: a half-typed loop would otherwise freeze the tab.
  // A stopped preview stays stopped until Run is pressed.
  const lastAuto = useRef(code)
  useEffect(() => {
    const previous = lastAuto.current
    lastAuto.current = code
    if (!autoRun || previous === code || previous.js !== code.js) return undefined
    const t = setTimeout(() => { if (!stoppedRef.current) run({ ...code, js: ranJs.current }) }, 700)
    return () => clearTimeout(t)
  }, [code, autoRun]) // eslint-disable-line react-hooks/exhaustive-deps

  // Restore the caret after inserting spaces with Tab.
  useLayoutEffect(() => {
    const el = editor.current
    const selection = pendingSelection.current
    if (!el || !selection) return
    pendingSelection.current = null
    el.setSelectionRange(selection, selection)
  }, [code])

  const onKeyDown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      run(code)
      return
    }
    if (e.key === 'Escape') { escapePressed.current = true; return }
    // The handler sits on the TextField's wrapper, so read the text area through its ref.
    const el = editor.current
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !escapePressed.current && el) {
      e.preventDefault()
      const { selectionStart: start, selectionEnd: end, value } = el
      pendingSelection.current = start + 2
      setCode(c => ({ ...c, [tab]: `${value.slice(0, start)}  ${value.slice(end)}` }))
    }
    escapePressed.current = false
  }

  const consolePanel = (
    <Paper variant="outlined" sx={{ ...panelSx, gap: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant="subtitle2" fontWeight={700}>Console</Typography>
        <Typography variant="caption" color="text.secondary">{logs.length ? `${logs.length} message${logs.length === 1 ? '' : 's'}` : ''}</Typography>
        <Button size="small" color="inherit" disabled={!logs.length} onClick={() => setLogs([])} sx={{ ml: 'auto', textTransform: 'none' }}>Clear</Button>
      </Box>
      <Box role="log" aria-live="polite" aria-label="Console output" sx={{ ...MONO, minHeight: 80, maxHeight: 280, overflow: 'auto', bgcolor: '#f9fafb', border: '1px solid #eee', borderRadius: 1.5, p: 1 }}>
        {logs.length === 0 && <Typography variant="caption" color="text.secondary">Output from console.log and errors appear here.</Typography>}
        {logs.map((entry, i) => (
          <Box key={i} sx={{ color: LEVEL_COLORS[entry.level], whiteSpace: 'pre-wrap', wordBreak: 'break-word', borderBottom: '1px solid #f0f0f0', py: 0.25 }}>
            {entry.text}
          </Box>
        ))}
      </Box>
    </Paper>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: showPreview ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr' }, gap: 2, alignItems: 'start' }}>
        <Paper variant="outlined" sx={{ ...panelSx, gap: 1.5 }}>
          <Tabs value={tab} onChange={(e, v) => setTab(v)} aria-label="Code" sx={{ minHeight: 0, '& .MuiTab-root': { textTransform: 'none', minHeight: 36 } }}>
            {setup.tabs.map(t => <Tab key={t} value={t} label={LABELS[t]} />)}
          </Tabs>
          <TextField
            label={LABELS[tab]}
            value={code[tab]}
            onChange={e => setCode(c => ({ ...c, [tab]: e.target.value }))}
            onKeyDown={onKeyDown}
            inputRef={editor}
            multiline
            minRows={16}
            maxRows={30}
            fullWidth
            placeholder={tab === 'js' ? '// JavaScript' : tab === 'css' ? '/* CSS */' : '<!-- HTML -->'}
            slotProps={{ htmlInput: { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', style: MONO } }}
          />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={() => run(code)} sx={{ textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>
              Run
            </Button>
            <FormControlLabel control={<Switch checked={autoRun} onChange={e => setAutoRun(e.target.checked)} />} label={<Typography variant="body2">Update as I type HTML and CSS</Typography>} />
            {!setup.preview && (
              <FormControlLabel control={<Switch checked={showPreview} onChange={e => setShowPreview(e.target.checked)} />} label={<Typography variant="body2">Show page</Typography>} />
            )}
            <Button size="small" startIcon={<DownloadIcon />} onClick={() => downloadData(buildDownloadDocument(code), 'playground.html', 'text/html;charset=utf-8')} sx={{ textTransform: 'none' }}>
              Download .html
            </Button>
            <Button size="small" color="inherit" onClick={() => { const example = { ...EXAMPLES[mode] }; setCode(example); run(example) }} sx={{ textTransform: 'none' }}>
              Reset example
            </Button>
          </Box>
          <Typography variant="caption" color="text.secondary">
            JavaScript runs when you press Run or Ctrl+Enter. Tab indents; press Esc first to move to the next control with Tab.
          </Typography>
        </Paper>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <Paper variant="outlined" sx={{ ...panelSx, gap: 1, display: showPreview ? 'flex' : 'none' }}>
            <Typography variant="subtitle2" fontWeight={700}>Preview</Typography>
            {stopped ? (
              <Box role="status" sx={{ width: '100%', height: { xs: 320, md: 420 }, border: '1px solid #e5e7eb', borderRadius: 2, bgcolor: '#f9fafb', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', p: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  The preview was stopped because your code kept sending it to another address. Press Run to start it again.
                </Typography>
              </Box>
            ) : (
              <Box
                component="iframe"
                key={frameKey}
                ref={frame}
                title="Preview of your code (sandboxed)"
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={srcDoc}
                sx={{ width: '100%', height: { xs: 320, md: 420 }, border: '1px solid #e5e7eb', borderRadius: 2, bgcolor: '#fff', display: 'block' }}
              />
            )}
            <Typography variant="caption" color="text.secondary">
              Runs in a sandbox: the code cannot reach this page, your files or other tools, and requests for scripts, styles, pictures, fonts and data from other sites are blocked. It can still contact other sites in a few ways, such as sending the preview to another address, so run only code you trust with what you type into it. A loop that never ends freezes the tab; reload to stop it.
            </Typography>
          </Paper>
          {(mode === 'js' || !showPreview || logs.length > 0 || mode === 'html') && consolePanel}
        </Box>
      </Box>
    </Box>
  )
}
