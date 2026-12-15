// Shell for text-in / text-out tools and text generators.
//
// spec = {
//   input?: false | { label?, placeholder?, sample?, sampleOptions?, rows?, accept? }
//                                           false = no input (generators). "Try an example" fills the input
//                                           with `sample` and merges `sampleOptions` into the options.
//   options?: Option[]                      see common.jsx
//   fixed?: object                          values set by preset() (src/specs/util.js); their options are not shown
//   run(input, options) => string | { output?, stats?: [{label, value}], table?, error?, note?, filename?, type? }
//                                           (may be async). `options` has numbers cleaned up (see effectiveValues)
//                                           and `fixed` applied. filename/type override output.filename/type for
//                                           this result, e.g. 'data.json' when a Format option picks JSON.
//   live?: boolean                          default true; false shows a button instead of updating as you type
//   runOnEmpty?: boolean                    live tools normally show nothing while the input is empty
//   actionLabel?: string                    button text when live is false, default "Generate"
//   regenerate?: boolean | string           live tools only: adds a button (label: the string, default
//                                           "Regenerate") that runs again with the same input (random output)
//   output?: false | { label?, rows?, filename?, type? }   false = stats/table only (use kind 'stats')
//   monospace?: boolean                     monospace input and output
//   notes?: string | string[]               always shown under the options (limits, assumptions)
//   columns?: number                        option grid columns, default 2
// Live tools wait longer before running on very large inputs, so typing stays smooth.
// }
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, TextField, Button, Typography, Alert } from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import RefreshIcon from '@mui/icons-material/Refresh'
import { OptionsForm, defaultsFor, effectiveValues, CopyButton, DownloadTextButton, StatGrid, ResultTable, SpecNotes, panelSx } from './common'

function normalise(result) {
  if (result === undefined || result === null) return { output: '' }
  if (typeof result === 'string') return { output: result }
  return result
}

export default function TextTool({ spec }) {
  const hasInput = spec.input !== false
  const inputSpec = spec.input || {}
  const outputSpec = spec.output === false ? null : (spec.output || {})
  const live = spec.live !== false
  const mono = spec.monospace ? { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' } : undefined

  const [input, setInput] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(spec.options))
  const [result, setResult] = useState({ output: '' })
  const [busy, setBusy] = useState(false)
  const [round, setRound] = useState(0)
  const runId = useRef(0)
  const fileInput = useRef(null)
  const values = useMemo(() => effectiveValues(spec.options, options, spec.fixed), [spec, options])

  const run = async () => {
    const id = ++runId.current
    setBusy(true)
    try {
      const value = normalise(await spec.run(input, values))
      if (id === runId.current) setResult(value)
    } catch (e) {
      if (id === runId.current) setResult({ output: '', error: e?.message || String(e) })
    } finally {
      if (id === runId.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (!live) return undefined
    if (hasInput && input === '' && !spec.runOnEmpty) {
      runId.current++
      setResult({ output: '' })
      return undefined
    }
    const delay = input.length > 1_000_000 ? 900 : input.length > 200_000 ? 400 : 120
    const t = setTimeout(run, delay)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, values, live, round])

  const openFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) setInput(await file.text())
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        {hasInput && (
          <Box>
            <TextField
              label={inputSpec.label || 'Input'}
              placeholder={inputSpec.placeholder || 'Paste or type here…'}
              value={input}
              onChange={e => setInput(e.target.value)}
              multiline
              {...(input.length > 100_000 ? { rows: 24 } : { minRows: inputSpec.rows || 8, maxRows: 24 })}
              fullWidth
              slotProps={{ htmlInput: { spellCheck: false, style: mono } }}
            />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1, alignItems: 'center' }}>
              <Button size="small" startIcon={<UploadFileIcon />} onClick={() => fileInput.current?.click()} sx={{ textTransform: 'none' }}>
                Open file
              </Button>
              <input ref={fileInput} type="file" hidden accept={inputSpec.accept || '.txt,.md,.csv,.json,.html,.xml,.yaml,.yml,.log,text/*'} onChange={openFile} />
              {inputSpec.sample && (
                <Button size="small" onClick={() => { setInput(inputSpec.sample); if (inputSpec.sampleOptions) setOptions(o => ({ ...o, ...inputSpec.sampleOptions })) }} sx={{ textTransform: 'none' }}>
                  Try an example
                </Button>
              )}
              {input && (
                <Button size="small" color="inherit" onClick={() => setInput('')} sx={{ textTransform: 'none' }}>
                  Clear
                </Button>
              )}
              <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
                {input.length.toLocaleString()} characters
              </Typography>
            </Box>
          </Box>
        )}

        <OptionsForm options={spec.options} values={options} onChange={setOptions} fixed={spec.fixed} columns={spec.columns || 2} />
        <SpecNotes notes={spec.notes} />

        {live && spec.regenerate && (
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => setRound(r => r + 1)} disabled={hasInput && !input && !spec.runOnEmpty} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
            {typeof spec.regenerate === 'string' ? spec.regenerate : 'Regenerate'}
          </Button>
        )}

        {!live && (
          <Button variant="contained" onClick={run} disabled={busy} sx={{ alignSelf: 'flex-start', textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}>
            {busy ? 'Working…' : (spec.actionLabel || 'Generate')}
          </Button>
        )}
      </Paper>

      {result.error && <Alert severity="error" variant="outlined">{result.error}</Alert>}
      {result.note && !result.error && <Alert severity="info" variant="outlined">{result.note}</Alert>}

      {result.stats?.length > 0 && <StatGrid stats={result.stats} />}
      {result.table && <ResultTable table={result.table} />}

      {outputSpec && (
        <Paper variant="outlined" sx={panelSx}>
          <TextField
            label={outputSpec.label || 'Result'}
            value={result.output || ''}
            multiline
            {...((result.output || '').length > 100_000 ? { rows: 24 } : { minRows: outputSpec.rows || 8, maxRows: 24 })}
            fullWidth
            slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: mono } }}
          />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <CopyButton text={result.output || ''} />
            <DownloadTextButton text={result.output || ''} filename={result.filename || outputSpec.filename || 'result.txt'} type={result.type || outputSpec.type || 'text/plain'} />
            {hasInput && (
              <Button size="small" disabled={!result.output} onClick={() => setInput(result.output)} sx={{ textTransform: 'none' }}>
                Use as input
              </Button>
            )}
          </Box>
        </Paper>
      )}
    </Box>
  )
}
