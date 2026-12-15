import React, { useState } from 'react'
import { TextField, InputAdornment, IconButton } from '@mui/material'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'

export default function PasswordField({ label, value, onChange, onEnter, autoFocus, autoComplete = 'off', helperText, error }) {
  const [visible, setVisible] = useState(false)

  return (
    <TextField
      label={label}
      type={visible ? 'text' : 'password'}
      value={value}
      onChange={e => onChange(e.target.value)}
      // The show/hide button sits inside this element, so ignore its key presses.
      onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && onEnter) onEnter() }}
      size="small"
      fullWidth
      autoFocus={autoFocus}
      autoComplete={autoComplete}
      helperText={helperText}
      error={error}
      slotProps={{
        // A revealed password must not go to a (possibly cloud) spell checker or be auto-corrected.
        htmlInput: { spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off' },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton
                size="small"
                edge="end"
                onClick={() => setVisible(v => !v)}
                aria-label={visible ? 'Hide password' : 'Show password'}
              >
                {visible ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  )
}
