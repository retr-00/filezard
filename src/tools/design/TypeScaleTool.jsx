// Type scale generator: font sizes that grow by a fixed ratio, previewed as
// real text, with CSS custom properties (rem, px or fluid clamp()) to copy.
// The maths is in src/specs/design/type-scale.js. Previews use system fonts.
import React, { useMemo, useState } from 'react'
import { Paper, Box, Typography, Alert } from '@mui/material'
import { OptionsForm, defaultsFor, effectiveValues, panelSx } from '../shells/common'
import { CodeBlock } from './DesignParts'
import { typeScaleOptions, typeScaleCss } from '../../specs/design/type-scale.js'
import { SYSTEM_FONTS } from '../../specs/design/shared.js'
import { formatNumber } from '../../specs/util.js'

// Very large steps (ratio 2, eight steps up is 4096px) are previewed at this size.
const PREVIEW_MAX = 160

export default function TypeScaleTool() {
  const [options, setOptions] = useState(() => defaultsFor(typeScaleOptions))
  const values = useMemo(() => effectiveValues(typeScaleOptions, options), [options])
  const result = useMemo(() => {
    try {
      return typeScaleCss(values)
    } catch (e) {
      return { error: e?.message || String(e) }
    }
  }, [values])
  const root = values.rootSize || 16

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <OptionsForm options={typeScaleOptions} values={options} onChange={setOptions} />
      </Paper>

      {result.error && <Alert severity="error" variant="outlined">{result.error}</Alert>}

      {result.steps && (
        <Paper variant="outlined" sx={{ ...panelSx, gap: 0 }} aria-label="Type scale preview">
          {values.fluid && (
            <Typography variant="caption" color="text.secondary" sx={{ mb: 1 }}>
              Shown at the large-screen sizes. Each size shrinks smoothly to its small-screen size as the window narrows.
            </Typography>
          )}
          {result.steps.some(s => s.px > PREVIEW_MAX) && (
            <Typography variant="caption" color="text.secondary" sx={{ mb: 1 }}>
              Sizes above {PREVIEW_MAX}px are previewed at {PREVIEW_MAX}px; the CSS keeps their real size.
            </Typography>
          )}
          {result.steps.map(s => (
            <Box
              key={s.step}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '132px minmax(0, 1fr)' }, alignItems: 'baseline', columnGap: 2, py: 1.25, borderBottom: '1px solid #f0f0f0', '&:last-of-type': { borderBottom: 'none' } }}
            >
              <Box>
                <Typography variant="body2" fontWeight={700} component="span">{s.name}</Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {values.fluid ? `${formatNumber(s.minPx, 1)} → ${formatNumber(s.px, 1)}px` : `${formatNumber(s.px, 2)}px · ${formatNumber(s.px / root, 3)}rem`}
                </Typography>
              </Box>
              <Box
                title={values.sample}
                sx={{ fontFamily: SYSTEM_FONTS[values.font] || SYSTEM_FONTS.sans, fontSize: `${Math.min(s.px, PREVIEW_MAX)}px`, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0, color: '#111827' }}
              >
                {values.sample || 'Aa'}
              </Box>
            </Box>
          ))}
        </Paper>
      )}

      {result.variables && <CodeBlock label="CSS custom properties" text={result.variables} filename="type-scale.css" />}
      {result.headings && <CodeBlock label="Example: headings and body text" text={result.headings} />}
      <Typography variant="caption" color="text.secondary">
        The preview uses fonts already on your device; no web fonts are downloaded. rem sizes follow the reader’s browser text-size setting, so they are kinder to people who enlarge text.
      </Typography>
    </Box>
  )
}
