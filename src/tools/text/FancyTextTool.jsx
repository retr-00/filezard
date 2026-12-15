// Fancy text generator: type once, see every Unicode style, copy the one you want.
//   props.group  show only one family of styles (bold, italic, cursive, strike,
//                upsideDown, smallCaps, bubble); no group shows them all.
// The character maps are in src/specs/text/fancy.js.
import React, { useMemo, useState } from 'react'
import { Paper, Box, TextField, Typography, Button } from '@mui/material'
import { CopyIconButton, panelSx } from '../shells/common'
import { stylesFor } from '../../specs/text/fancy.js'
import { formatCount } from '../../specs/text/spec-utils.js'

const PLACEHOLDER = 'Your text here 123'

export default function FancyTextTool({ group }) {
  const [text, setText] = useState('')
  const styles = useMemo(() => stylesFor(group), [group])
  const source = text || PLACEHOLDER

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <TextField
          label="Your text"
          placeholder="Type something…"
          value={text}
          onChange={e => setText(e.target.value)}
          multiline
          minRows={2}
          maxRows={8}
          fullWidth
        />
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          {text && <Button size="small" color="inherit" onClick={() => setText('')} sx={{ textTransform: 'none' }}>Clear</Button>}
          <Typography variant="caption" color="text.secondary">
            {formatCount(styles.length)} styles. These are Unicode characters, not a font, so they paste into most apps, bios and posts.
          </Typography>
        </Box>
      </Paper>

      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
        {styles.map((style, i) => {
          const converted = style.convert(source)
          return (
            <Box
              key={style.id}
              sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 1.5, sm: 2.5 }, py: 1.25, borderTop: i ? '1px solid #f0f0f0' : 'none' }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" component="div">{style.name}</Typography>
                <Typography
                  component="div"
                  sx={{ fontSize: '1.15rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: text ? 'text.primary' : 'text.disabled' }}
                >
                  {converted}
                </Typography>
              </Box>
              <CopyIconButton text={text ? converted : ''} title={`Copy ${style.name}`} />
            </Box>
          )
        })}
      </Paper>

      <Typography variant="caption" color="text.secondary">
        Screen readers may spell these characters out one by one or skip them, and search engines may not match them, so keep names,
        links and important details in plain text. Letters without a styled version (such as accented letters) stay as they are.
      </Typography>
    </Box>
  )
}
