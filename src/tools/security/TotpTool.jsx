// 2FA code generator: shows the current time-based code (TOTP) for a secret or an
// otpauth:// link, counts down to the next one, checks a code, and can create a new
// secret with a QR code for an authenticator app. All logic, including parsing and
// the HMAC, is in src/specs/security/totp.js; this file adds the clock and the QR.
import React, { useEffect, useMemo, useState } from 'react'
import { Paper, Box, Button, Alert, TextField, Typography, LinearProgress } from '@mui/material'
import PasswordField from '../../components/PasswordField'
import { OptionsForm, defaultsFor, effectiveValues, CopyButton, CopyIconButton, panelSx } from '../shells/common'
import {
  totpOptions, parseOtpInput, totp, timeStep, secondsLeft, checkCode, groupCode, newSecret, buildOtpauthUri,
} from '../../specs/security/totp.js'

const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }

function parse(input) {
  if (!input.trim()) return { empty: true }
  try {
    return { value: parseOtpInput(input) }
  } catch (e) {
    return { error: e.message }
  }
}

export default function TotpTool() {
  const [input, setInput] = useState('')
  const [options, setOptions] = useState(() => defaultsFor(totpOptions))
  const settings = useMemo(() => effectiveValues(totpOptions, options), [options])
  const [issuer, setIssuer] = useState('')
  const [account, setAccount] = useState('')
  const [now, setNow] = useState(() => Date.now() / 1000)
  const [codes, setCodes] = useState(null)
  const [codeError, setCodeError] = useState('')
  const [check, setCheck] = useState('')
  const [checkResult, setCheckResult] = useState(null)
  const [showQr, setShowQr] = useState(false)
  const [qr, setQr] = useState('')

  const parsed = useMemo(() => parse(input), [input])
  const secret = parsed.value?.secret
  const step = timeStep(now, settings.period)

  // A pasted otpauth link brings its own settings, issuer and account name, and
  // replaces those of an earlier link (a bare secret has no settings and keeps them).
  useEffect(() => {
    const value = parsed.value
    if (!value || !Object.keys(value.settings).length) return
    setOptions(o => ({ ...o, ...value.settings }))
    setIssuer(value.issuer)
    setAccount(value.account)
  }, [parsed])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 250)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!secret) { setCodes(null); setCodeError(''); return undefined }
    let cancelled = false
    const base = { period: settings.period, digits: settings.digits, algorithm: settings.algorithm }
    Promise.all([
      totp(secret, { ...base, time: step * settings.period }),
      totp(secret, { ...base, time: (step + 1) * settings.period }),
    ]).then(([current, next]) => {
      if (!cancelled) { setCodes({ current, next }); setCodeError('') }
    }).catch(e => {
      if (!cancelled) { setCodes(null); setCodeError(e?.message || 'The code could not be made with these settings.') }
    })
    return () => { cancelled = true }
  }, [secret, step, settings])

  useEffect(() => {
    const wanted = check.replace(/\s+/g, '')
    if (!secret || !wanted) { setCheckResult(null); return undefined }
    let cancelled = false
    checkCode(secret, wanted, { ...settings, time: now })
      .then(offset => { if (!cancelled) setCheckResult({ offset }) })
      .catch(() => { if (!cancelled) setCheckResult({ offset: null }) })
    return () => { cancelled = true }
    // Re-check when the step changes, not on every clock tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secret, check, step, settings])

  const uri = parsed.value ? buildOtpauthUri({ secret: parsed.value.secretText, issuer, account, ...settings }) : ''

  useEffect(() => {
    if (!showQr || !uri) { setQr(''); return undefined }
    let cancelled = false
    import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 2, width: 240 }))
      .then(url => { if (!cancelled) setQr(url) })
      .catch(() => { if (!cancelled) setQr('') })
    return () => { cancelled = true }
  }, [showQr, uri])

  const createSecret = () => {
    setInput(newSecret())
    setOptions(defaultsFor(totpOptions))
    setShowQr(true)
  }

  const remaining = secondsLeft(now, settings.period)
  const checkText = checkResult && (checkResult.offset === 0
    ? { severity: 'success', text: 'This code is valid right now.' }
    : checkResult.offset === -1
      ? { severity: 'success', text: 'This was the previous code. Most services still accept it for a few seconds.' }
      : checkResult.offset === 1
        ? { severity: 'warning', text: 'This is the next code, so one of the clocks is running fast.' }
        : { severity: 'error', text: 'This code does not match the secret and settings.' })

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <PasswordField
          label="Secret key or otpauth:// link"
          value={input}
          onChange={setInput}
          helperText={parsed.error || 'The Base32 key a service showed when you set up 2FA (often under “can’t scan the code?”), or the full otpauth link.'}
          error={Boolean(parsed.error)}
        />
        <OptionsForm options={totpOptions} values={options} onChange={setOptions} columns={3} />
        <Button variant="outlined" onClick={createSecret} sx={{ alignSelf: 'flex-start', textTransform: 'none' }}>
          Create a new secret
        </Button>
      </Paper>

      {codeError && <Alert severity="error" variant="outlined">{codeError}</Alert>}

      {codes && (
        <Paper variant="outlined" sx={{ ...panelSx, alignItems: 'center', textAlign: 'center' }} aria-live="polite">
          <Typography variant="caption" color="text.secondary">Current code</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography component="p" sx={{ ...mono, fontWeight: 800, fontSize: { xs: '2.4rem', sm: '3rem' }, letterSpacing: '0.08em', lineHeight: 1.1 }}>
              {groupCode(codes.current)}
            </Typography>
            <CopyIconButton text={codes.current} title="Copy code" />
          </Box>
          <Box sx={{ width: '100%', maxWidth: 320 }}>
            <LinearProgress
              variant="determinate"
              value={(remaining / settings.period) * 100}
              aria-label={`${remaining} seconds until the next code`}
              sx={{ height: 6, borderRadius: 3 }}
            />
            <Typography variant="caption" color="text.secondary">
              New code in {remaining} s · next: <span style={mono}>{groupCode(codes.next)}</span>
            </Typography>
          </Box>
          <CopyButton text={codes.current} label="Copy code" />
        </Paper>
      )}

      {secret && (
        <Paper variant="outlined" sx={panelSx}>
          <TextField
            label="Check a code"
            placeholder="Type a code from your app or server"
            value={check}
            onChange={e => setCheck(e.target.value)}
            size="small"
            slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off', spellCheck: false } }}
          />
          {checkText && <Alert severity={checkText.severity} variant="outlined">{checkText.text}</Alert>}
        </Paper>
      )}

      {secret && (
        <Paper variant="outlined" sx={panelSx}>
          <Typography variant="subtitle2" fontWeight={700}>Add to an authenticator app</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
            <TextField label="Service name (issuer)" value={issuer} onChange={e => setIssuer(e.target.value)} size="small" placeholder="My App" />
            <TextField label="Account name" value={account} onChange={e => setAccount(e.target.value)} size="small" placeholder="you@example.com" />
          </Box>
          <Typography variant="caption" color="text.secondary">
            These names only label the entry in your app, and creating a new secret keeps them.
          </Typography>
          <TextField
            label="otpauth link"
            value={uri}
            fullWidth
            multiline
            maxRows={4}
            slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: { ...mono, fontSize: '0.78rem' } } }}
          />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <CopyButton text={uri} label="Copy link" />
            <Button size="small" variant="outlined" onClick={() => setShowQr(v => !v)} sx={{ textTransform: 'none' }}>
              {showQr ? 'Hide QR code' : 'Show QR code'}
            </Button>
          </Box>
          {showQr && qr && (
            <Box sx={{ alignSelf: 'center', textAlign: 'center' }}>
              <img src={qr} alt="QR code to scan with an authenticator app" width={240} height={240} style={{ maxWidth: '100%', height: 'auto' }} />
              <Typography variant="caption" color="text.secondary" component="p">
                Anyone who sees this code can make your 2FA codes, so do not share or screenshot it.
              </Typography>
            </Box>
          )}
        </Paper>
      )}

      <Typography variant="caption" color="text.secondary">
        Codes are made from your secret and this device’s clock, in your browser. If a service rejects them, check that the clock is set automatically.
        The secret is never stored or sent anywhere.
      </Typography>
    </Box>
  )
}
