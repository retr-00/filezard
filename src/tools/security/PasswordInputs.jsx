// Password fields for the encrypt and decrypt pages: a new password with a
// confirmation and length advice when encrypting, one field when decrypting.
// The fields are masked, never autofilled from saved logins, and spell-check is off.
import React from 'react'
import { Box } from '@mui/material'
import PasswordField from '../../components/PasswordField'
import { passwordAdvice } from '../../specs/security/encryption.js'

export default function PasswordInputs({ encrypting, password, confirm, onPassword, onConfirm, onEnter }) {
  if (!encrypting) {
    return <PasswordField label="Password" value={password} onChange={onPassword} onEnter={onEnter} autoComplete="off" helperText="The password used to encrypt it." />
  }
  const advice = passwordAdvice(password)
  const mismatch = Boolean(confirm) && password !== confirm
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2, alignItems: 'start' }}>
      <PasswordField
        label="Password"
        value={password}
        onChange={onPassword}
        autoComplete="new-password"
        helperText={advice || 'Needed to decrypt. It cannot be recovered if you forget it.'}
      />
      <PasswordField
        label="Confirm password"
        value={confirm}
        onChange={onConfirm}
        onEnter={onEnter}
        autoComplete="new-password"
        error={mismatch}
        helperText={mismatch ? 'The passwords do not match.' : 'Type it again to avoid typos.'}
      />
    </Box>
  )
}
