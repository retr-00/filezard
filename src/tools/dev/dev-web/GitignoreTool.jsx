// .gitignore generator: pick templates (languages, frameworks, systems, editors),
// add your own rules, and copy or download the merged file.
// Templates and merging live in src/specs/dev/dev-web-gitignore.js.
import React, { useMemo, useState } from 'react'
import { Paper, Box, TextField, Typography, Chip, FormControlLabel, Switch, InputAdornment, Button } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import { CopyButton, DownloadTextButton, panelSx } from '../../shells/common'
import { GITIGNORE_TEMPLATES, TEMPLATE_GROUPS, buildGitignore, findTemplates } from '../../../specs/dev/dev-web-gitignore.js'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.85rem' }

export default function GitignoreTool() {
  const [selected, setSelected] = useState([])
  const [query, setQuery] = useState('')
  const [extra, setExtra] = useState('')
  const [headings, setHeadings] = useState(true)

  const matching = useMemo(() => new Set(findTemplates(query)), [query])
  const result = useMemo(() => buildGitignore(selected, { extra, headings }), [selected, extra, headings])
  const toggle = id => setSelected(list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]))
  const names = GITIGNORE_TEMPLATES.filter(t => selected.includes(t.id)).map(t => t.name)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="Find a language, framework or editor"
          placeholder="node, python, unity, vscode…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          fullWidth
          autoComplete="off"
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        {TEMPLATE_GROUPS.map(group => {
          const templates = GITIGNORE_TEMPLATES.filter(t => t.group === group.value && (matching.has(t.id) || selected.includes(t.id)))
          if (!templates.length) return null
          return (
            <Box key={group.value} role="group" aria-label={group.label}>
              <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ display: 'block', mb: 0.75 }}>{group.label}</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {templates.map(t => {
                  const on = selected.includes(t.id)
                  return (
                    <Chip
                      key={t.id}
                      label={t.name}
                      clickable
                      aria-pressed={on}
                      color={on ? 'primary' : 'default'}
                      variant={on ? 'filled' : 'outlined'}
                      onClick={() => toggle(t.id)}
                    />
                  )
                })}
              </Box>
            </Box>
          )
        })}
        {matching.size === 0 && <Typography variant="body2" color="text.secondary">No template matches “{query}”. You can still add your own rules below.</Typography>}
        <TextField
          label="Your own rules (optional)"
          placeholder={'secrets/\n*.bak'}
          value={extra}
          onChange={e => setExtra(e.target.value)}
          multiline
          minRows={3}
          fullWidth
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
          <FormControlLabel control={<Switch checked={headings} onChange={e => setHeadings(e.target.checked)} />} label={<Typography variant="body2">Section headings and comments</Typography>} />
          {selected.length > 0 && <Button size="small" color="inherit" onClick={() => setSelected([])} sx={{ textTransform: 'none', ml: 'auto' }}>Clear selection</Button>}
        </Box>
      </Paper>

      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label={names.length ? `.gitignore for ${names.join(', ')}` : '.gitignore'}
          value={result.text}
          placeholder="Pick one or more templates above."
          multiline
          minRows={10}
          maxRows={28}
          fullWidth
          slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: MONO } }}
        />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <CopyButton text={result.text} />
          <DownloadTextButton text={result.text} filename=".gitignore" label="Download .gitignore" />
          {result.text && (
            <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
              {result.rules} rules{result.skipped ? ` · ${result.skipped} repeated rule${result.skipped === 1 ? '' : 's'} left out` : ''}
            </Typography>
          )}
        </Box>
        <Typography variant="caption" color="text.secondary">
          Save it as .gitignore in the top folder of your repository. Files git already tracks stay tracked: run git rm --cached on them to stop.
        </Typography>
      </Paper>
    </Box>
  )
}
