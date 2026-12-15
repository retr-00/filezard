// Small pieces shared by the bespoke design tools.
import React from 'react'
import { Paper, Box, TextField } from '@mui/material'
import { CopyButton, DownloadTextButton, panelSx } from '../shells/common'

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.82rem' }

/** Read-only code with Copy and (when a filename is given) Download buttons, as in the visual shell. */
export function CodeBlock({ label, text, filename, type = 'text/css' }) {
  return (
    <Paper variant="outlined" sx={panelSx}>
      <TextField
        label={label}
        value={text}
        multiline
        minRows={3}
        maxRows={20}
        fullWidth
        slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: MONO } }}
      />
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <CopyButton text={text} />
        {filename && <DownloadTextButton text={text} filename={filename} type={type} />}
      </Box>
    </Paper>
  )
}

/** A checkerboard, so transparent colours and images show as transparent. */
export const CHECKERBOARD = 'repeating-conic-gradient(#e5e7eb 0 25%, #ffffff 0 50%) 0 0 / 16px 16px'
