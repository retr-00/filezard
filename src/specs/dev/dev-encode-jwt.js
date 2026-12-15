// JSON Web Tokens: a decoder that never verifies (and says so), and a signer
// for HS256/384/512, RS256/384/512, PS256/384/512 and ES256/384/512 using Web Crypto.
import { bytesToBase64, base64ToBytes, bytesToText } from './dev-encode-bytes.js'
import { formatCount } from '../text/spec-utils.js'

const utf8 = new TextEncoder()

// ── Base64url and PEM ─────────────────────────────────────────────────────

export function base64UrlEncode(bytes) {
  return bytesToBase64(bytes, { urlSafe: true, padding: false })
}

/** Bytes from Base64url (JWT segments use no padding and only A–Z a–z 0–9 - _). */
export function base64UrlDecode(segment, what = 'This part') {
  if (!/^[A-Za-z0-9_-]*$/.test(segment)) {
    const bad = segment.match(/[^A-Za-z0-9_-]/)[0]
    throw new Error(`${what} is not Base64url: it contains “${bad}”.`)
  }
  try {
    return base64ToBytes(segment)
  } catch {
    throw new Error(`${what} is not complete Base64url (it may have been cut off).`)
  }
}

function derLength(n) {
  if (n < 0x80) return [n]
  const bytes = []
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff)
  return [0x80 | bytes.length, ...bytes]
}

/** Wraps an RSA key in PKCS#1 form ("BEGIN RSA PRIVATE KEY") into PKCS#8, which Web Crypto imports. */
export function pkcs1ToPkcs8(pkcs1) {
  // version 0, AlgorithmIdentifier { rsaEncryption (1.2.840.113549.1.1.1), NULL }, OCTET STRING { key }
  const head = [0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00, 0x04, ...derLength(pkcs1.length)]
  const contentLength = head.length + pkcs1.length
  const prefix = [0x30, ...derLength(contentLength), ...head]
  const out = new Uint8Array(prefix.length + pkcs1.length)
  out.set(prefix)
  out.set(pkcs1, prefix.length)
  return out
}

/** The DER bytes of a PEM private key, as PKCS#8. Throws plain-words errors for other kinds of PEM. */
export function privateKeyFromPem(pem) {
  const match = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(pem || '')
  if (!match) throw new Error('Paste the whole private key, including the -----BEGIN … KEY----- and -----END … KEY----- lines.')
  const [, label, body] = match
  if (/Proc-Type:|DEK-Info:/i.test(body) || label === 'ENCRYPTED PRIVATE KEY') {
    throw new Error('This key is protected with a password. Decrypt it first, for example with: openssl pkcs8 -topk8 -nocrypt -in key.pem')
  }
  if (label.includes('PUBLIC KEY') || label === 'CERTIFICATE') throw new Error('This is a public key or certificate. Signing needs the private key.')
  if (label === 'EC PRIVATE KEY') {
    throw new Error('This EC key is in the older SEC1 format. Convert it to PKCS#8 with: openssl pkcs8 -topk8 -nocrypt -in key.pem')
  }
  let der
  try {
    der = base64ToBytes(body)
  } catch {
    throw new Error('The key text between the BEGIN and END lines is damaged.')
  }
  if (label === 'RSA PRIVATE KEY') return pkcs1ToPkcs8(der)
  if (label === 'PRIVATE KEY') return der
  throw new Error(`“${label}” keys are not supported. Use a PKCS#8 key (BEGIN PRIVATE KEY).`)
}

// ── Signing ───────────────────────────────────────────────────────────────

export const JWT_ALGORITHMS = {
  HS256: { family: 'HS', hash: 'SHA-256', bytes: 32 },
  HS384: { family: 'HS', hash: 'SHA-384', bytes: 48 },
  HS512: { family: 'HS', hash: 'SHA-512', bytes: 64 },
  RS256: { family: 'RS', hash: 'SHA-256' },
  RS384: { family: 'RS', hash: 'SHA-384' },
  RS512: { family: 'RS', hash: 'SHA-512' },
  PS256: { family: 'PS', hash: 'SHA-256', saltLength: 32 },
  PS384: { family: 'PS', hash: 'SHA-384', saltLength: 48 },
  PS512: { family: 'PS', hash: 'SHA-512', saltLength: 64 },
  ES256: { family: 'ES', hash: 'SHA-256', curve: 'P-256' },
  ES384: { family: 'ES', hash: 'SHA-384', curve: 'P-384' },
  ES512: { family: 'ES', hash: 'SHA-512', curve: 'P-521' },
}

const subtle = () => {
  if (!globalThis.crypto?.subtle) throw new Error('This browser cannot sign tokens here (Web Crypto needs a secure https:// page).')
  return globalThis.crypto.subtle
}

/**
 * Signs bytes for a JWT algorithm. `key` is the secret bytes for HS*, or a PEM
 * private key for RS*, PS* and ES*. Returns the raw signature (ES* signatures are
 * r‖s, the form JWTs use).
 */
export async function signBytes(alg, key, data) {
  const spec = JWT_ALGORITHMS[alg]
  if (!spec) throw new Error(`Unknown algorithm “${alg}”.`)
  const s = subtle()
  if (spec.family === 'HS') {
    const k = await s.importKey('raw', key, { name: 'HMAC', hash: spec.hash }, false, ['sign'])
    return new Uint8Array(await s.sign('HMAC', k, data))
  }
  const der = privateKeyFromPem(key)
  const importAs = spec.family === 'ES'
    ? { name: 'ECDSA', namedCurve: spec.curve }
    : { name: spec.family === 'PS' ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5', hash: spec.hash }
  let k
  try {
    k = await s.importKey('pkcs8', der, importAs, false, ['sign'])
  } catch (e) {
    // Some browsers lack a curve (P-521 is the usual one): say so instead of blaming the key.
    if (e?.name === 'NotSupportedError') {
      throw new Error(`This browser cannot sign ${alg}${spec.family === 'ES' ? ` (it does not support the ${spec.curve} curve)` : ''}. Try another browser or algorithm.`)
    }
    throw new Error(spec.family === 'ES'
      ? `This key cannot sign ${alg}: it needs an EC private key on the ${spec.curve} curve.`
      : `This key cannot sign ${alg}: it needs an RSA private key.`)
  }
  const params = spec.family === 'ES' ? { name: 'ECDSA', hash: spec.hash } : spec.family === 'PS' ? { name: 'RSA-PSS', saltLength: spec.saltLength } : { name: 'RSASSA-PKCS1-v1_5' }
  return new Uint8Array(await s.sign(params, k, data))
}

/** Builds and signs a compact JWT: base64url(header).base64url(payload).base64url(signature). */
export async function signJwt(header, payload, key) {
  const signingInput = `${base64UrlEncode(utf8.encode(JSON.stringify(header)))}.${base64UrlEncode(utf8.encode(JSON.stringify(payload)))}`
  const signature = await signBytes(header.alg, key, utf8.encode(signingInput))
  return `${signingInput}.${base64UrlEncode(signature)}`
}

/** Secret bytes from text, Base64 / Base64url or hex. */
export function secretBytes(secret, encoding = 'text') {
  if (encoding === 'base64') {
    try {
      return base64ToBytes(secret)
    } catch (e) {
      throw new Error(`The secret is not valid Base64: ${e.message}`)
    }
  }
  if (encoding === 'hex') {
    const hex = secret.replace(/\s+/g, '')
    if (!/^(?:[0-9a-fA-F]{2})*$/.test(hex)) throw new Error('The secret is not valid hex (it needs pairs of 0–9 and A–F).')
    return Uint8Array.from(hex.match(/../g) || [], h => parseInt(h, 16))
  }
  return utf8.encode(secret)
}

// ── Decoding ──────────────────────────────────────────────────────────────

/**
 * Decodes a compact JWT without checking its signature. Accepts a leading "Bearer ".
 * Returns { kind: 'jws', header, payload, payloadText, signature } or, for encrypted
 * tokens (five parts), { kind: 'jwe', header }. Throws plain-words errors.
 */
export function decodeJwt(token) {
  const text = token.trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '')
  if (!text) throw new Error('Paste a token first.')
  const parts = text.split('.')
  if (parts.length !== 3 && parts.length !== 5) {
    throw new Error(`A JWT has three parts separated by dots (header.payload.signature); this has ${parts.length}.`)
  }
  const readJson = (segment, what) => {
    const decoded = bytesToText(base64UrlDecode(segment, what))
    try {
      return { value: JSON.parse(decoded.text), text: decoded.text }
    } catch {
      return { value: undefined, text: decoded.text }
    }
  }
  const header = readJson(parts[0], 'The header').value
  if (!header || typeof header !== 'object' || Array.isArray(header)) throw new Error('The header is not a JSON object, so this is not a JWT.')
  if (parts.length === 5) return { kind: 'jwe', header }
  const payload = readJson(parts[1], 'The payload')
  base64UrlDecode(parts[2], 'The signature')
  return { kind: 'jws', header, payload: payload.value, payloadText: payload.text, signature: parts[2] }
}

const CLAIMS = {
  iss: 'Issuer', sub: 'Subject (who it is about)', aud: 'Audience (who it is for)', exp: 'Expires', nbf: 'Not valid before',
  iat: 'Issued at', jti: 'Token ID', auth_time: 'Signed in at', azp: 'Authorized party', nonce: 'Nonce', scope: 'Scopes',
  sid: 'Session ID', name: 'Name', email: 'Email', email_verified: 'Email verified', roles: 'Roles', role: 'Role',
  updated_at: 'Profile updated', client_id: 'Client ID', tid: 'Tenant ID', typ: 'Type',
}
export const TIME_CLAIMS = new Set(['exp', 'nbf', 'iat', 'auth_time', 'updated_at'])

const UNITS = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]]

/** "in 3 hours" / "2 days ago" for a time in seconds, relative to `now` (ms). */
export function relativeTime(seconds, now = Date.now()) {
  const diff = seconds - now / 1000
  const abs = Math.abs(diff)
  const [unit, size] = UNITS.find(([, s]) => abs >= s) || ['second', 1]
  const n = Math.round(abs / size)
  const words = `${n} ${unit}${n === 1 ? '' : 's'}`
  if (abs < 1) return 'now'
  return diff > 0 ? `in ${words}` : `${words} ago`
}

/** A Unix time in seconds as a date: 'utc' gives "2024-01-31 12:00:00 UTC"; 'local' uses the browser's zone. */
export function formatClaimTime(seconds, zone = 'local') {
  const date = new Date(seconds * 1000)
  if (!Number.isFinite(seconds) || Number.isNaN(date.getTime())) return 'not a valid time'
  if (zone === 'utc') return `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long' }).format(date)
}

/** Whether a payload is expired, not valid yet, or valid, in words. */
export function tokenStatus(payload, now = Date.now()) {
  const t = now / 1000
  if (payload && typeof payload.nbf === 'number' && payload.nbf > t) return { state: 'early', text: `Not valid yet (starts ${relativeTime(payload.nbf, now)})` }
  if (!payload || typeof payload.exp !== 'number') return { state: 'open', text: 'Never expires (no exp claim)' }
  if (payload.exp <= t) return { state: 'expired', text: `Expired ${relativeTime(payload.exp, now)}` }
  return { state: 'valid', text: `Valid, expires ${relativeTime(payload.exp, now)}` }
}

const NOT_VERIFIED = 'Decoded only: the signature was not checked, so anyone could have written this token. Verify it with the right key on your server before trusting what it says.'

// An example token signed with HS256 and the secret in EXAMPLE_SECRET (iat 2026-01-01 00:00 UTC, exp one hour later).
export const EXAMPLE_SECRET = 'filezard-example-secret-for-testing-only'
const SAMPLE_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTQyIiwibmFtZSI6IkFkYSBMb3ZlbGFjZSIsInJvbGUiOiJhZG1pbiIsImlhdCI6MTc2NzIyNTYwMCwiZXhwIjoxNzY3MjI5MjAwfQ.N4puQj-sg7UmjkuobMSrrKVhHLIohCP51Q0InVont-I'

export const jwtDecoder = {
  input: { label: 'JWT', placeholder: 'Paste a token (eyJ…), with or without “Bearer ”…', sample: SAMPLE_TOKEN, rows: 4 },
  options: [
    {
      key: 'show', label: 'Show', type: 'select', default: 'both',
      choices: [{ value: 'both', label: 'Header and payload' }, { value: 'payload', label: 'Payload only' }, { value: 'header', label: 'Header only' }],
    },
    {
      key: 'zone', label: 'Show times in', type: 'select', default: 'local',
      choices: [{ value: 'local', label: 'My time zone' }, { value: 'utc', label: 'UTC' }],
    },
  ],
  monospace: true,
  output: { label: 'Decoded JSON', filename: 'jwt.json', type: 'application/json' },
  run(input, o, now = Date.now()) {
    let token
    try {
      token = decodeJwt(input)
    } catch (e) {
      return { output: '', error: e.message }
    }
    const header = token.header
    if (token.kind === 'jwe') {
      return {
        output: JSON.stringify(header, null, 2),
        note: 'This is an encrypted token (JWE). Only its header can be read; the contents need the decryption key.',
        stats: [{ label: 'Algorithm', value: String(header.alg ?? '—') }, { label: 'Encryption', value: String(header.enc ?? '—') }],
      }
    }
    const payload = token.payload !== undefined ? token.payload : token.payloadText
    const output = o.show === 'header' ? JSON.stringify(header, null, 2)
      : o.show === 'payload' ? (typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2))
        : JSON.stringify({ header, payload }, null, 2)
    const claims = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null
    const rows = claims
      ? Object.entries(claims).map(([key, value]) => {
          let shown = typeof value === 'string' ? value : JSON.stringify(value)
          if (TIME_CLAIMS.has(key) && typeof value === 'number') shown = `${formatClaimTime(value, o.zone)} (${relativeTime(value, now)})`
          return [key, CLAIMS[key] || '', shown]
        })
      : []
    const stats = [
      { label: 'Algorithm', value: String(header.alg ?? '—') },
      { label: 'Signature', value: header.alg === 'none' ? 'None (unsigned)' : 'Not verified' },
    ]
    if (claims) stats.push({ label: 'Status', value: tokenStatus(claims, now).text })
    const extra = []
    if (header.alg === 'none') extra.push('This token is unsigned (alg “none”); servers should reject it.')
    if (!claims) extra.push('The payload is not a JSON object, so no claims are listed.')
    return {
      output,
      stats,
      table: rows.length ? { columns: ['Claim', 'Meaning', 'Value'], rows } : undefined,
      note: [NOT_VERIFIED, ...extra].join(' '),
    }
  },
}

// ── Generator ─────────────────────────────────────────────────────────────

const isHs = v => String(v.alg).startsWith('HS')

/** The secret's minimum length for the chosen algorithm, in the units of the chosen encoding. */
export function secretHint(v) {
  const hs = JWT_ALGORITHMS[v.alg]?.family === 'HS'
  const bytes = hs ? JWT_ALGORITHMS[v.alg].bytes : 32
  const alg = hs ? v.alg : 'HS256'
  if (v.secretEncoding === 'hex') return `At least ${bytes * 2} hex digits (${bytes} bytes) for ${alg}`
  if (v.secretEncoding === 'base64') return `At least ${Math.ceil((bytes * 4) / 3)} Base64 characters (${bytes} bytes) for ${alg}`
  return `At least ${bytes} characters for ${alg}`
}

export const jwtGenerator = {
  input: {
    label: 'Payload (JSON)',
    placeholder: '{ "sub": "123", "name": "Ada" }',
    sample: '{\n  "sub": "user-42",\n  "name": "Ada Lovelace",\n  "role": "admin"\n}',
    sampleOptions: { alg: 'HS256', secret: EXAMPLE_SECRET, secretEncoding: 'text' },
    rows: 8,
  },
  options: [
    {
      key: 'alg', label: 'Algorithm', type: 'select', default: 'HS256',
      choices: [
        { value: 'HS256', label: 'HS256 (HMAC with SHA-256, shared secret)' },
        { value: 'HS384', label: 'HS384 (HMAC with SHA-384)' },
        { value: 'HS512', label: 'HS512 (HMAC with SHA-512)' },
        { value: 'RS256', label: 'RS256 (RSA, private key)' },
        { value: 'RS384', label: 'RS384 (RSA)' },
        { value: 'RS512', label: 'RS512 (RSA)' },
        { value: 'PS256', label: 'PS256 (RSA-PSS)' },
        { value: 'PS384', label: 'PS384 (RSA-PSS)' },
        { value: 'PS512', label: 'PS512 (RSA-PSS)' },
        { value: 'ES256', label: 'ES256 (ECDSA P-256)' },
        { value: 'ES384', label: 'ES384 (ECDSA P-384)' },
        { value: 'ES512', label: 'ES512 (ECDSA P-521)' },
      ],
    },
    { key: 'secret', label: 'Secret', type: 'password', default: '', help: secretHint, show: isHs },
    {
      key: 'secretEncoding', label: 'The secret is', type: 'select', default: 'text', show: isHs,
      choices: [{ value: 'text', label: 'Plain text' }, { value: 'base64', label: 'Base64 or Base64url' }, { value: 'hex', label: 'Hex' }],
    },
    {
      key: 'privateKey', label: 'Private key (PEM)', type: 'textarea', secret: true, default: '', rows: 6, placeholder: '-----BEGIN PRIVATE KEY-----', show: v => !isHs(v),
      help: 'PKCS#8 (BEGIN PRIVATE KEY), or PKCS#1 (BEGIN RSA PRIVATE KEY) for RSA. It stays in your browser, but use a test key: keys for live systems belong in a secrets store.',
    },
    { key: 'kid', label: 'Key ID (kid, optional)', type: 'text', default: '', placeholder: 'key-2025-01' },
    { key: 'typ', label: 'Add "typ": "JWT" to the header', type: 'toggle', default: true },
    { key: 'iat', label: 'Set "iat" (issued at) to now', type: 'toggle', default: true },
    { key: 'exp', label: 'Set an expiry ("exp")', type: 'toggle', default: true },
    { key: 'expiresIn', label: 'Expires after', type: 'number', default: 60, min: 1, max: 5256000, step: 1, unit: 'minutes', show: v => v.exp },
  ],
  monospace: true,
  output: { label: 'Signed token', filename: 'token.jwt' },
  async run(input, o, now = Date.now()) {
    let payload
    try {
      payload = JSON.parse(input.trim() || '{}')
    } catch (e) {
      return { output: '', error: `The payload is not valid JSON: ${e.message}` }
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { output: '', error: 'The payload must be a JSON object, such as {"sub": "123"}.' }
    const spec = JWT_ALGORITHMS[o.alg]
    if (!spec) return { output: '', error: 'Choose an algorithm.' }
    let key
    const notes = []
    try {
      if (spec.family === 'HS') {
        if (!o.secret) return { output: '', note: 'Type a secret to sign the token with.' }
        key = secretBytes(o.secret, o.secretEncoding)
        if (key.length < spec.bytes) notes.push(`This secret is ${formatCount(key.length)} bytes. RFC 7518 asks for at least ${spec.bytes} bytes for ${o.alg}; short secrets can be guessed.`)
      } else {
        if (!String(o.privateKey || '').trim()) return { output: '', note: `Paste a private key in PEM format to sign with ${o.alg}.` }
        key = o.privateKey
      }
      const seconds = Math.floor(now / 1000)
      const body = { ...payload }
      if (o.iat) body.iat = seconds
      if (o.exp) body.exp = seconds + Math.round(Number(o.expiresIn) * 60)
      const header = { alg: o.alg, ...(o.typ ? { typ: 'JWT' } : {}), ...(o.kid ? { kid: o.kid } : {}) }
      const token = await signJwt(header, body, key)
      return {
        output: token,
        note: notes.join(' '),
        stats: [
          { label: 'Algorithm', value: o.alg },
          { label: 'Token length', value: `${formatCount(token.length)} characters` },
          { label: 'Expires', value: typeof body.exp === 'number' ? formatClaimTime(body.exp, 'utc') : 'Never' },
        ],
      }
    } catch (e) {
      return { output: '', error: e.message }
    }
  },
}
