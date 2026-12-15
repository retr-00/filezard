// Key Pair, SSH Key and RSA Key Generator pages.
//   props.variant  'keyPair' | 'ssh' | 'rsa' (one of keySpecs in src/specs/security/keys.js)
// The page spec holds the options and all the logic: create() makes a key with
// Web Crypto, render() writes it in the chosen format. Changing only the format
// or comment shows the same key again; changing the key type needs a new key.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Alert, TextField, Typography, LinearProgress } from '@mui/material'
import { OptionsForm, defaultsFor, effectiveValues, CopyButton, DownloadTextButton, StatGrid, panelSx } from '../shells/common'
import { keySpecs } from '../../specs/security/keys.js'

const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.78rem' }
const typeFor = filename => (filename.endsWith('.json') ? 'application/json' : 'text/plain')

export default function KeyPairTool({ variant = 'keyPair' }) {
  const spec = keySpecs[variant] || keySpecs.keyPair
  const [options, setOptions] = useState(() => defaultsFor(spec.options))
  const values = useMemo(() => effectiveValues(spec.options, options, spec.fixed), [spec, options])
  const [key, setKey] = useState(null) // { type, exported }
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const runId = useRef(0)
  const type = spec.typeOf(values)

  // Same key, other format: write it out again. Another key type: the old key no longer fits.
  // Also runs when a new key arrives, so options changed while it was being made apply to it.
  useEffect(() => {
    if (!key) {
      // A message about the earlier options (PKCS#1 with an EC key, say) may no longer apply.
      setResult(r => (r?.error ? null : r))
      return undefined
    }
    if (key.type !== type) {
      setKey(null)
      setResult(null)
      return undefined
    }
    let cancelled = false
    const problem = spec.problem(values)
    if (problem) { setResult({ error: problem }); return undefined }
    spec.render(key.exported, values)
      .then(out => { if (!cancelled) setResult(out) })
      .catch(e => { if (!cancelled) setResult({ error: e?.message || 'The key could not be written in this format.' }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, key])

  const generate = async () => {
    const problem = spec.problem(values)
    if (problem) { setResult({ error: problem }); return }
    const id = ++runId.current
    setBusy(true)
    setResult(null)
    setKey(null)
    // Let the "working" state paint before key generation keeps the browser busy.
    await new Promise(resolve => setTimeout(resolve, 30))
    try {
      const exported = await spec.create(values)
      const out = await spec.render(exported, values)
      if (id === runId.current) {
        setKey({ type, exported })
        setResult(out)
      }
    } catch (e) {
      if (id === runId.current) setResult({ error: e?.message || 'The key could not be generated.' })
    } finally {
      if (id === runId.current) setBusy(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <OptionsForm options={spec.options} values={options} onChange={setOptions} fixed={spec.fixed} />
        <Button
          variant="contained"
          onClick={generate}
          disabled={busy}
          sx={{ alignSelf: 'flex-start', textTransform: 'none', bgcolor: '#e5322d', '&:hover': { bgcolor: '#c62828' } }}
        >
          {busy ? 'Generating…' : key ? 'Generate a new key' : spec.actionLabel}
        </Button>
        {busy && (
          <Box>
            <Typography variant="caption" color="text.secondary">
              {type.startsWith('rsa') ? 'Making an RSA key. Large RSA keys can take several seconds.' : 'Making the key…'}
            </Typography>
            <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
          </Box>
        )}
      </Paper>

      {result?.error && <Alert severity="error" variant="outlined">{result.error}</Alert>}

      {result?.outputs && (
        <>
          <StatGrid stats={result.stats} />
          {result.outputs.map(output => (
            <Paper key={output.key} variant="outlined" sx={panelSx}>
              <TextField
                label={output.label}
                value={output.text}
                multiline
                minRows={output.secret ? 6 : 3}
                maxRows={18}
                fullWidth
                slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: mono } }}
              />
              {output.secret && (
                <Typography variant="caption" color="error.main">
                  Keep the private key secret. It exists only on this page: save it before you leave.
                </Typography>
              )}
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <CopyButton text={output.text} />
                <DownloadTextButton text={output.text} filename={output.filename} type={typeFor(output.filename)} label={`Download ${output.filename}`} />
              </Box>
            </Paper>
          ))}
          {result.note && <Alert severity="info" variant="outlined" sx={{ wordBreak: 'break-word' }}>{result.note}</Alert>}
        </>
      )}

      <Typography variant="caption" color="text.secondary">
        Keys are made by your browser’s built-in cryptography (Web Crypto) and never leave this page. Nothing is stored or sent anywhere.
      </Typography>
    </Box>
  )
}
