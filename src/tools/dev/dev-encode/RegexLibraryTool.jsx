// Regex Pattern Library: ready-made, tested regular expressions for common checks.
// Search the list, copy a pattern, or paste some text to see which patterns match
// it (the patterns run in the regex worker, like the Regex Tester).
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, TextField, Typography, Chip, InputAdornment } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import { CopyButton, panelSx } from '../../shells/common'
import { REGEX_LIBRARY, PATTERN_CATEGORIES, patternLiteral, testFlags, searchPatterns } from '../../../specs/dev/dev-encode-regex-library.js'
import { runRegex } from '../../../specs/dev/dev-encode-regex-run.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.8rem' }
const SAMPLE_COUNT = 3

function Examples({ label, items, color }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{label}</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.25 }}>
        {items.map((item, i) => (
          <Box key={i} component="code" sx={{ ...MONO, px: 0.75, py: 0.25, borderRadius: 1, bgcolor: color, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {item === '' ? '(empty)' : JSON.stringify(item).slice(1, -1)}
          </Box>
        ))}
      </Box>
    </Box>
  )
}

function PatternCard({ entry, count, samples }) {
  const literal = patternLiteral(entry)
  return (
    <Paper variant="outlined" sx={{ p: { xs: 1.75, sm: 2.25 }, borderRadius: 3, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="subtitle1" component="h3" fontWeight={700}>{entry.name}</Typography>
        <Typography variant="caption" color="text.secondary">{entry.kind === 'check' ? 'Checks a whole value' : 'Finds matches in text'}</Typography>
        {count !== undefined && (
          <Chip
            size="small"
            label={count < 0 ? 'error' : count === 0 ? 'no match' : `${count.toLocaleString()} ${count === 1 ? 'match' : 'matches'}`}
            color={count > 0 ? 'success' : 'default'}
            variant={count > 0 ? 'filled' : 'outlined'}
            sx={{ ml: 'auto' }}
          />
        )}
      </Box>
      <Typography variant="body2" color="text.secondary">{entry.description}</Typography>
      <Box component="pre" sx={{ ...MONO, m: 0, p: 1.25, bgcolor: '#f6f8fa', borderRadius: 2, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
        {literal}
      </Box>
      {count > 0 && samples?.length > 0 && <Examples label="Found in your text" items={samples} color="#dcfce7" />}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1 }}>
        <Examples label={entry.kind === 'check' ? 'Accepts' : 'Finds something in'} items={entry.matches} color="#ecfdf5" />
        <Examples label={entry.kind === 'check' ? 'Rejects' : 'Finds nothing in'} items={entry.rejects} color="#fef2f2" />
      </Box>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <CopyButton text={literal} label="Copy /pattern/" />
        <CopyButton text={entry.source} label="Copy pattern only" />
      </Box>
    </Paper>
  )
}

export default function RegexLibraryTool() {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [text, setText] = useState('')
  const [found, setFound] = useState({ counts: {}, samples: {} })
  const runId = useRef(0)

  const visible = useMemo(
    () => searchPatterns(query).filter(entry => !category || entry.category === category),
    [query, category],
  )

  useEffect(() => {
    if (!text) {
      runId.current++
      setFound({ counts: {}, samples: {} })
      return undefined
    }
    const id = ++runId.current
    const timer = setTimeout(async () => {
      const patterns = REGEX_LIBRARY.map(entry => ({ id: entry.id, source: entry.source, flags: testFlags(entry), lines: entry.kind === 'check' }))
      const result = await runRegex({ op: 'count', patterns, text, options: { samples: SAMPLE_COUNT } })
      if (id !== runId.current || result?.cancelled) return
      setFound(result?.error ? { counts: {}, samples: {}, error: result.error } : result)
    }, 200)
    return () => clearTimeout(timer)
  }, [text])

  const matching = text ? visible.filter(entry => found.counts[entry.id] > 0).length : 0

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="Search patterns"
          placeholder="email, date, IP address, hashtag…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          fullWidth
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }} role="group" aria-label="Categories">
          {['', ...PATTERN_CATEGORIES].map(name => (
            <Chip
              key={name || 'all'}
              label={name || 'All'}
              onClick={() => setCategory(name)}
              color={category === name ? 'primary' : 'default'}
              variant={category === name ? 'filled' : 'outlined'}
              aria-pressed={category === name}
            />
          ))}
        </Box>
        <TextField
          label="Test text (optional)"
          placeholder="Paste text to see which patterns match it. Patterns that check a whole value are tried on each line."
          value={text}
          onChange={e => setText(e.target.value)}
          multiline
          minRows={2}
          maxRows={10}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <Typography variant="caption" color="text.secondary" aria-live="polite">
          {visible.length} of {REGEX_LIBRARY.length} patterns shown
          {text ? `. ${matching} of them match your text` : ''}. All patterns use JavaScript syntax and work in most other languages with small changes.
        </Typography>
      </Paper>

      {found.error && <Typography color="error" variant="body2">{found.error}</Typography>}

      {visible.length === 0 && (
        <Typography variant="body2" color="text.secondary">No pattern matches that search. Try a shorter word, such as “date” or “phone”.</Typography>
      )}

      {visible.map(entry => (
        <PatternCard key={entry.id} entry={entry} count={text ? found.counts[entry.id] : undefined} samples={found.samples?.[entry.id]} />
      ))}
    </Box>
  )
}
