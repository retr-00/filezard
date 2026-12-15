// Time-based one-time passwords (TOTP, RFC 6238) on top of HOTP (RFC 4226),
// with HMAC from Web Crypto. Also reads and writes otpauth:// links, the format
// authenticator apps scan from QR codes. DOM-free: the TotpTool component
// (src/tools/security/TotpTool.jsx) only adds the clock and the QR code.
import { fromBase32, toBase32 } from './encoding.js'
import { randomBytes } from './random.js'

export const ALGORITHMS = ['SHA-1', 'SHA-256', 'SHA-512']

// Options for the page, in the shared option schema (see src/tools/shells/common.jsx).
export const totpOptions = [
  { key: 'digits', label: 'Digits', type: 'select', default: 6, choices: [{ value: 6, label: '6 digits' }, { value: 7, label: '7 digits' }, { value: 8, label: '8 digits' }] },
  { key: 'period', label: 'New code every', type: 'number', min: 1, max: 3600, step: 1, default: 30, unit: 'seconds' },
  {
    key: 'algorithm', label: 'Algorithm', type: 'select', default: 'SHA-1',
    choices: [{ value: 'SHA-1', label: 'SHA-1 (almost every service)' }, { value: 'SHA-256', label: 'SHA-256' }, { value: 'SHA-512', label: 'SHA-512' }],
  },
]

/** The 8-byte big-endian counter, split into two 32-bit halves (no bitwise maths on the whole value). */
export function counterBytes(counter) {
  const bytes = new Uint8Array(8)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, Math.floor(counter / 2 ** 32))
  view.setUint32(4, counter % 2 ** 32)
  return bytes
}

/** HOTP code for a counter (RFC 4226 section 5.3, dynamic truncation). */
export async function hotp(secret, counter, { digits = 6, algorithm = 'SHA-1' } = {}) {
  if (!secret?.length) throw new Error('Enter a secret key.')
  const key = await globalThis.crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: algorithm }, false, ['sign'])
  const mac = new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, counterBytes(counter)))
  const offset = mac[mac.length - 1] & 0x0f
  const binary = (mac[offset] & 0x7f) * 2 ** 24 + mac[offset + 1] * 2 ** 16 + mac[offset + 2] * 2 ** 8 + mac[offset + 3]
  return String(binary % 10 ** digits).padStart(digits, '0')
}

/** Which time step a moment (Unix seconds) falls in. */
export const timeStep = (seconds, period = 30) => Math.floor(seconds / period)

/** Whole seconds until the next code. */
export const secondsLeft = (seconds, period = 30) => Math.max(1, Math.ceil(period - (seconds % period)))

/** The TOTP code for a moment given in Unix seconds. */
export function totp(secret, { time, period = 30, digits = 6, algorithm = 'SHA-1' } = {}) {
  return hotp(secret, timeStep(time, period), { digits, algorithm })
}

/**
 * Checks a code against the current step and `window` steps either side (clocks drift).
 * Returns the step offset that matched (0 = now, -1 = the previous code, 1 = the next) or null.
 */
export async function checkCode(secret, code, { time, period = 30, digits = 6, algorithm = 'SHA-1', window = 1 } = {}) {
  const wanted = String(code).replace(/\s+/g, '')
  if (!/^\d+$/.test(wanted) || wanted.length !== digits) return null
  const now = timeStep(time, period)
  const offsets = [0]
  for (let k = 1; k <= window; k++) offsets.push(-k, k)
  for (const offset of offsets) {
    if (now + offset < 0) continue
    if (await hotp(secret, now + offset, { digits, algorithm }) === wanted) return offset
  }
  return null
}

/** "123 456" / "1234 5678": easier to read; copy the plain code. */
export function groupCode(code) {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`
  if (code.length === 7) return `${code.slice(0, 3)} ${code.slice(3)}`
  return code
}

/** A new random secret: 20 bytes (160 bits, as RFC 4226 recommends) in Base32. */
export function newSecret(source) {
  return toBase32(randomBytes(20, source))
}

const ALGORITHM_NAMES = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }

function decodeSecret(text) {
  const clean = String(text || '').replace(/[\s-]+/g, '').replace(/=+$/, '').toUpperCase()
  if (!clean) throw new Error('Enter a secret key.')
  if (/[^A-Z2-7]/.test(clean)) {
    throw new Error('The secret key should only contain the letters A–Z and the digits 2–7 (Base32). Check for typos such as 0, 1 or 8.')
  }
  const secret = fromBase32(clean)
  if (!secret.length) throw new Error('The secret key is too short.')
  return { secret, secretText: clean }
}

/**
 * Reads what a person pastes: a Base32 secret, or an otpauth://totp/ link.
 * Returns { secret, secretText, issuer, account, settings } where settings holds
 * the link's digits, period and algorithm (empty for a bare secret). A link that
 * leaves one out means the Key URI default (SHA-1, 6 digits, 30 seconds), so a
 * link's settings are always complete.
 * Throws an Error with a plain message when the input cannot be used.
 */
export function parseOtpInput(text) {
  const input = String(text || '').trim()
  if (!/^otpauth:/i.test(input)) return { ...decodeSecret(input), issuer: '', account: '', settings: {} }

  const m = input.match(/^otpauth:\/\/([a-z]+)\/([^?#]*)(?:\?([^#]*))?/i)
  if (!m) throw new Error('This otpauth link is not complete.')
  const type = m[1].toLowerCase()
  if (type === 'hotp') throw new Error('This link is for counter-based codes (HOTP). This tool makes time-based codes (TOTP).')
  if (type !== 'totp') throw new Error('This otpauth link is not for time-based codes.')
  let label
  try {
    label = decodeURIComponent(m[2])
  } catch {
    throw new Error('The name in this otpauth link is not encoded correctly.')
  }
  const params = new URLSearchParams(m[3] || '')
  if (!params.get('secret')) throw new Error('This otpauth link has no secret in it.')
  const { secret, secretText } = decodeSecret(params.get('secret'))
  const colon = label.indexOf(':')
  const issuer = (params.get('issuer') || (colon >= 0 ? label.slice(0, colon) : '')).trim()
  const account = (colon >= 0 ? label.slice(colon + 1) : label).trim()

  const settings = { algorithm: 'SHA-1', digits: 6, period: 30 }
  if (params.has('algorithm')) {
    const algorithm = ALGORITHM_NAMES[params.get('algorithm').toUpperCase().replace(/-/g, '')]
    if (!algorithm) throw new Error(`The algorithm "${params.get('algorithm')}" is not supported. Use SHA1, SHA256 or SHA512.`)
    settings.algorithm = algorithm
  }
  if (params.has('digits')) {
    const digits = Number(params.get('digits'))
    if (![6, 7, 8].includes(digits)) throw new Error('Codes must have 6, 7 or 8 digits.')
    settings.digits = digits
  }
  if (params.has('period')) {
    const period = Number(params.get('period'))
    if (!Number.isInteger(period) || period < 1 || period > 3600) throw new Error('The time step must be a whole number of seconds from 1 to 3600.')
    settings.period = period
  }
  return { secret, secretText, issuer, account, settings }
}

/** An otpauth://totp/ link for an authenticator app (Key URI format). */
export function buildOtpauthUri({ secret, issuer = '', account = '', algorithm = 'SHA-1', digits = 6, period = 30 }) {
  const name = account.trim() || 'account'
  const label = issuer.trim() ? `${encodeURIComponent(issuer.trim())}:${encodeURIComponent(name)}` : encodeURIComponent(name)
  const query = [
    `secret=${encodeURIComponent(secret)}`,
    issuer.trim() && `issuer=${encodeURIComponent(issuer.trim())}`,
    `algorithm=${algorithm.replace('-', '')}`,
    `digits=${digits}`,
    `period=${period}`,
  ].filter(Boolean).join('&')
  return `otpauth://totp/${label}?${query}`
}
