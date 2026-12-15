// Shell for calculators and converters.
//
// spec = {
//   inputs: Option[]                 see common.jsx; number inputs arrive as numbers, '' when empty
//                                    (not clamped: check ranges in compute and return { error })
//   required?: string[]              keys that must be filled before compute runs (default: every number input without optional: true)
//   fixed?: object                   values set by preset() (src/specs/util.js); their inputs are not shown
//   compute(values) => { results?: [{ label, value, primary?, hint?, copy? }], table?, error?, note? }
//                                    primary results always get a copy button; others when copy: true
//   copyResults?: boolean            copy buttons on every result row
//   notes?: string | string[]        short explanation shown under the result (formula, assumptions)
//   columns?: number                 input grid columns, default 2
// }
import React, { useMemo, useState } from 'react'
import { Paper, Box, Typography, Alert, Button } from '@mui/material'
import { OptionsForm, defaultsFor, CopyIconButton, ResultTable, SpecNotes, panelSx } from './common'

export default function CalcTool({ spec }) {
  const [values, setValues] = useState(() => defaultsFor(spec.inputs))

  const required = useMemo(
    () => spec.required || (spec.inputs || []).filter(i => i.type === 'number' && !i.optional).map(i => i.key),
    [spec],
  )

  const shownWith = spec.fixed ? { ...values, ...spec.fixed } : values
  const visibleRequired = required.filter(key => {
    const input = spec.inputs.find(i => i.key === key)
    return input && (!input.show || input.show(shownWith))
  })
  const missing = visibleRequired.some(key => values[key] === '' || values[key] === undefined || Number.isNaN(values[key]))

  let output = null
  let failure = null
  if (!missing) {
    try {
      output = spec.compute(spec.fixed ? { ...values, ...spec.fixed } : values) || {}
    } catch (e) {
      failure = e?.message || String(e)
    }
  }

  const results = output?.results || []
  const primary = results.filter(r => r.primary)
  const secondary = results.filter(r => !r.primary)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <OptionsForm options={spec.inputs} values={values} onChange={setValues} columns={spec.columns || 2} fixed={spec.fixed} />
        <Button size="small" color="inherit" onClick={() => setValues(defaultsFor(spec.inputs))} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          Reset
        </Button>
      </Paper>

      <Paper variant="outlined" sx={{ ...panelSx, bgcolor: '#fcfcfd' }} aria-live="polite">
        {missing && <Typography variant="body2" color="text.secondary">Enter values above to see the result.</Typography>}
        {(failure || output?.error) && <Alert severity="warning" variant="outlined">{failure || output.error}</Alert>}

        {primary.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
            {primary.map((r, i) => {
              const long = String(r.value).length > 16
              return (
                <Box key={i} sx={{ minWidth: 0, maxWidth: '100%' }}>
                  <Typography variant="caption" color="text.secondary">{r.label}</Typography>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Typography variant="h4" fontWeight={800} dir="auto" sx={{ color: '#1a1a2e', overflowWrap: 'anywhere', minWidth: 0, fontSize: long ? { xs: '1.2rem', sm: '1.6rem' } : { xs: '1.6rem', sm: '2rem' } }}>
                      {r.value}
                    </Typography>
                    <CopyIconButton text={String(r.value)} title={`Copy ${r.label}`} />
                  </Box>
                  {r.hint && <Typography variant="caption" color="text.secondary">{r.hint}</Typography>}
                </Box>
              )
            })}
          </Box>
        )}

        {secondary.length > 0 && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1 }}>
            {secondary.map((r, i) => (
              <Box key={i} sx={{ borderBottom: '1px dashed #eee', py: 0.75, minWidth: 0 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
                  <Typography variant="body2" color="text.secondary">{r.label}</Typography>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={600} dir="auto" sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{r.value}</Typography>
                    {(r.copy || spec.copyResults) && <CopyIconButton text={String(r.value)} title={`Copy ${r.label}`} />}
                  </Box>
                </Box>
                {r.hint && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{r.hint}</Typography>}
              </Box>
            ))}
          </Box>
        )}

        {output?.table && <ResultTable table={output.table} />}
        {output?.note && <Typography variant="body2" color="text.secondary">{output.note}</Typography>}
        <SpecNotes notes={spec.notes} />
      </Paper>
    </Box>
  )
}
