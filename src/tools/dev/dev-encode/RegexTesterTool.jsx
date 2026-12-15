// Regex Tester: type a pattern and some text; matches are highlighted and listed
// with their capture groups, and an optional replacement is previewed. The
// pattern runs in a Web Worker that is stopped after 1.5 seconds (see
// src/specs/dev/dev-encode-regex-run.js), so a runaway pattern cannot freeze the page.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, TextField, Typography, Alert, Button, ToggleButton, ToggleButtonGroup, Tooltip, InputAdornment } from '@mui/material'
import { CopyButton, panelSx } from '../../shells/common'
import { runRegex } from '../../../specs/dev/dev-encode-regex-run.js'
import { parsePatternInput, combineFlags, MATCH_LIMIT } from '../../../specs/dev/dev-encode-regex-core.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }
const PREVIEW_LIMIT = 100000
const LIST_LIMIT = 200
const COLORS = ['#fde68a', '#bfdbfe']

const FLAGS = [
  { flag: 'g', title: 'Global: find every match, not only the first' },
  { flag: 'i', title: 'Ignore case' },
  { flag: 'm', title: 'Multiline: ^ and $ match at the start and end of every line' },
  { flag: 's', title: 'Dot matches line breaks too' },
  { flag: 'u', title: 'Unicode: enables \\p{...} classes and treats emoji as one character' },
  { flag: 'v', title: 'Unicode sets: like u, plus set operations inside [ ]' },
  { flag: 'y', title: 'Sticky: only match where the previous match ended' },
]

const EXAMPLE = {
  pattern: '(?<user>[\\w.+-]+)@(?<domain>[\\w-]+(?:\\.[\\w-]+)+)',
  flags: ['g', 'i'],
  text: 'Write to ada@example.com or grace.hopper@navy.example.org.\nThis is not an address: @handle',
  replacement: '$<user> at $<domain>',
}

/** The test text cut into plain and matched pieces, for highlighting. */
function segments(text, matches) {
  const out = []
  let at = 0
  matches.forEach((m, i) => {
    if (m.index < at || m.index > text.length) return
    if (m.index > at) out.push({ text: text.slice(at, m.index) })
    out.push({ text: text.slice(m.index, m.end), match: i })
    at = m.end
  })
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}

export default function RegexTesterTool() {
  const [pattern, setPattern] = useState('')
  const [flags, setFlags] = useState(['g'])
  const [text, setText] = useState('')
  const [replacement, setReplacement] = useState('')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const runId = useRef(0)

  const flagString = combineFlags(flags.join(''))

  useEffect(() => {
    if (!pattern) {
      runId.current++
      setResult(null)
      setBusy(false)
      return undefined
    }
    const id = ++runId.current
    const timer = setTimeout(async () => {
      setBusy(true)
      const value = await runRegex({ op: 'match', source: pattern, flags: flagString, text, replacement: replacement === '' ? null : replacement, limit: MATCH_LIMIT })
      if (id !== runId.current || value?.cancelled) return
      setResult(value)
      setBusy(false)
    }, 150)
    return () => clearTimeout(timer)
  }, [pattern, flagString, text, replacement])

  const onPastePattern = event => {
    const pasted = event.clipboardData?.getData('text') ?? ''
    const literal = parsePatternInput(pasted)
    if (literal.literal && !pattern) {
      event.preventDefault()
      setPattern(literal.source)
      setFlags([...new Set(literal.flags)])
    }
  }

  const tryExample = () => {
    setPattern(EXAMPLE.pattern)
    setFlags(EXAMPLE.flags)
    setText(EXAMPLE.text)
    setReplacement(EXAMPLE.replacement)
  }

  const matches = useMemo(() => result?.matches || [], [result])
  const shownText = text.length > PREVIEW_LIMIT ? text.slice(0, PREVIEW_LIMIT) : text
  const pieces = useMemo(() => (result && !result.error ? segments(shownText, matches) : []), [result, shownText, matches])
  const literal = `/${pattern}/${flagString}`
  const hasGroups = matches.some(m => m.groups.length)

  let status = ''
  if (result && !result.error) {
    if (!result.total) status = 'No match'
    else status = `${result.total.toLocaleString()} ${result.total === 1 ? 'match' : 'matches'}${result.capped ? ' (counting stopped here)' : ''}`
    if (!flagString.includes('g') && !flagString.includes('y') && result.total) status += '. Turn on g to find every match'
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="Regular expression"
          placeholder="[A-Z]\w+"
          value={pattern}
          onChange={e => setPattern(e.target.value)}
          onPaste={onPastePattern}
          fullWidth
          slotProps={{
            htmlInput: { spellCheck: false, style: MONO, 'aria-describedby': 'regex-flags-help' },
            input: {
              startAdornment: <InputAdornment position="start"><Typography sx={MONO} color="text.secondary">/</Typography></InputAdornment>,
              endAdornment: <InputAdornment position="end"><Typography sx={MONO} color="text.secondary">/{flagString}</Typography></InputAdornment>,
            },
          }}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
          <ToggleButtonGroup size="small" value={flags} onChange={(_, value) => setFlags(value)} aria-label="Flags">
            {FLAGS.map(({ flag, title }) => (
              <ToggleButton key={flag} value={flag} aria-label={title} sx={{ ...MONO, px: 1.5, textTransform: 'none' }}>
                <Tooltip title={title}><span>{flag}</span></Tooltip>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Typography id="regex-flags-help" variant="caption" color="text.secondary">
            JavaScript syntax. Paste a /pattern/flags literal and it is split for you.
          </Typography>
        </Box>
        <TextField
          label="Test text"
          placeholder="Paste or type the text to search…"
          value={text}
          onChange={e => setText(e.target.value)}
          multiline
          minRows={5}
          maxRows={16}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <TextField
          label="Replace with (optional)"
          placeholder="$1, $<name> and $& insert matched text"
          value={replacement}
          onChange={e => setReplacement(e.target.value)}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" onClick={tryExample} sx={{ textTransform: 'none' }}>Try an example</Button>
          {(pattern || text || replacement) && (
            <Button size="small" color="inherit" onClick={() => { setPattern(''); setText(''); setReplacement('') }} sx={{ textTransform: 'none' }}>
              Clear
            </Button>
          )}
          <Box sx={{ flex: 1 }} />
          <CopyButton text={pattern ? literal : ''} label="Copy as /pattern/" />
        </Box>
      </Paper>

      {result?.error && <Alert severity="error" variant="outlined">{result.error}</Alert>}

      {pattern && result && !result.error && (
        <Paper variant="outlined" sx={panelSx} aria-live="polite">
          <Typography variant="subtitle2" fontWeight={700}>
            {busy ? 'Checking…' : status}
          </Typography>
          {text && (
            <Box sx={{ ...MONO, whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.7, maxHeight: 360, overflow: 'auto', p: 1.5, border: '1px solid #eee', borderRadius: 2, bgcolor: '#fff' }}>
              {pieces.map((piece, i) => (piece.match === undefined
                ? <React.Fragment key={i}>{piece.text}</React.Fragment>
                : piece.text === ''
                  ? <Box key={i} component="span" title={`Empty match at ${matches[piece.match].index}`} sx={{ borderLeft: '2px solid #e5322d', mx: '1px' }} />
                  : <Box key={i} component="mark" title={`Match ${piece.match + 1}`} sx={{ bgcolor: COLORS[piece.match % 2], color: 'inherit', borderRadius: '3px', px: '1px' }}>{piece.text}</Box>
              ))}
            </Box>
          )}
          {text.length > PREVIEW_LIMIT && (
            <Typography variant="caption" color="text.secondary">The highlighted view shows the first {PREVIEW_LIMIT.toLocaleString()} characters.</Typography>
          )}
          {result.total > matches.length && (
            <Typography variant="caption" color="text.secondary">Only the first {matches.length.toLocaleString()} matches are highlighted.</Typography>
          )}
          {matches.length > 0 && (
            <Box sx={{ overflow: 'auto', maxHeight: 360, border: '1px solid #eee', borderRadius: 2, bgcolor: '#fff' }}>
              <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', '& th, & td': { px: 1.25, py: 0.75, borderBottom: '1px solid #f0f0f0', textAlign: 'left', verticalAlign: 'top' }, '& th': { bgcolor: '#f9fafb', fontWeight: 700, position: 'sticky', top: 0 } }}>
                <thead>
                  <tr><th>#</th><th>Position</th><th>Match</th>{hasGroups && <th>Groups</th>}</tr>
                </thead>
                <tbody>
                  {matches.slice(0, LIST_LIMIT).map((m, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td>{m.index}–{m.end}</td>
                      <td style={{ ...MONO, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text === '' ? <em>(empty)</em> : m.text}</td>
                      {hasGroups && (
                        <td style={MONO}>
                          {m.groups.map(g => (
                            <Box key={g.number} sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                              <Typography component="span" variant="caption" color="text.secondary">{g.name ? `${g.number} ${g.name}` : g.number}: </Typography>
                              {g.text === undefined ? <em>(did not take part)</em> : g.text}
                            </Box>
                          ))}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Box>
            </Box>
          )}
          {matches.length > LIST_LIMIT && (
            <Typography variant="caption" color="text.secondary">The list shows the first {LIST_LIMIT} matches.</Typography>
          )}
        </Paper>
      )}

      {pattern && result && !result.error && result.replaced !== undefined && (
        <Paper variant="outlined" sx={panelSx}>
          <TextField
            label={`After replacing (${(result.replacedCount ?? 0).toLocaleString()} ${result.replacedCount === 1 ? 'replacement' : 'replacements'})`}
            value={result.replaced}
            multiline
            minRows={3}
            maxRows={16}
            fullWidth
            slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: MONO } }}
          />
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <CopyButton text={result.replaced} label="Copy the result" />
          </Box>
        </Paper>
      )}
    </Box>
  )
}
