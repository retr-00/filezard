// Key pairs made with Web Crypto generateKey and written out as PEM (PKCS#8 and
// SPKI), PEM PKCS#1 (RSA), JSON Web Key and OpenSSH. Also reads OpenSSH keys back
// (used by the tests and to check what we write). DOM-free: KeyPairTool
// (src/tools/security/KeyPairTool.jsx) renders these specs.
//
// Private keys are written without a passphrase: adding one needs ciphers that
// Web Crypto does not offer (OpenSSH uses bcrypt), so the page shows the standard
// command that adds a passphrase instead.
import { toBase64, fromBase64, toPem, utf8, fromUtf8, concatBytes, wrapLines, toHex } from './encoding.js'
import { readTlv, readChildren, oidText } from './der.js'
import { randomBytes } from './random.js'

export const KEY_TYPES = {
  ed25519: { label: 'Ed25519', family: 'ed25519', ssh: 'ssh-ed25519', file: 'id_ed25519' },
  'ecdsa-p256': { label: 'ECDSA P-256', family: 'ec', curve: 'P-256', sshCurve: 'nistp256', ssh: 'ecdsa-sha2-nistp256', jwa: 'ES256', size: 32, file: 'id_ecdsa' },
  'ecdsa-p384': { label: 'ECDSA P-384', family: 'ec', curve: 'P-384', sshCurve: 'nistp384', ssh: 'ecdsa-sha2-nistp384', jwa: 'ES384', size: 48, file: 'id_ecdsa' },
  'ecdsa-p521': { label: 'ECDSA P-521', family: 'ec', curve: 'P-521', sshCurve: 'nistp521', ssh: 'ecdsa-sha2-nistp521', jwa: 'ES512', size: 66, file: 'id_ecdsa' },
  'rsa-2048': { label: 'RSA 2048-bit', family: 'rsa', bits: 2048, ssh: 'ssh-rsa', file: 'id_rsa' },
  'rsa-3072': { label: 'RSA 3072-bit', family: 'rsa', bits: 3072, ssh: 'ssh-rsa', file: 'id_rsa' },
  'rsa-4096': { label: 'RSA 4096-bit', family: 'rsa', bits: 4096, ssh: 'ssh-rsa', file: 'id_rsa' },
}

const RSA_OID = '1.2.840.113549.1.1.1'
const b64u = text => fromBase64(text)

// ── Generating and exporting ───────────────────────────────────────────────

function subtle() {
  const s = globalThis.crypto?.subtle
  if (!s) throw new Error('This browser cannot make keys here: Web Crypto needs a secure (https) page and a current browser.')
  return s
}

/** A new extractable key pair of one of KEY_TYPES. */
export async function generateKeyPair(type) {
  const info = KEY_TYPES[type]
  if (!info) throw new Error('Choose a key type.')
  const algorithm = info.family === 'rsa'
    ? { name: 'RSASSA-PKCS1-v1_5', modulusLength: info.bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }
    : info.family === 'ec' ? { name: 'ECDSA', namedCurve: info.curve } : { name: 'Ed25519' }
  try {
    return await subtle().generateKey(algorithm, true, ['sign', 'verify'])
  } catch {
    if (info.family === 'ed25519') throw new Error('This browser cannot make Ed25519 keys yet. Update it, or choose an ECDSA or RSA key.')
    throw new Error(`This browser could not make a ${info.label} key.`)
  }
}

/** Everything the formats below need: { type, spki, pkcs8, publicJwk, privateJwk }. */
export async function exportKeyPair(type, pair) {
  const s = subtle()
  const [spki, pkcs8, publicJwk, privateJwk] = await Promise.all([
    s.exportKey('spki', pair.publicKey),
    s.exportKey('pkcs8', pair.privateKey),
    s.exportKey('jwk', pair.publicKey),
    s.exportKey('jwk', pair.privateKey),
  ])
  return { type, spki: new Uint8Array(spki), pkcs8: new Uint8Array(pkcs8), publicJwk, privateJwk }
}

// ── PEM and PKCS#1 ──────────────────────────────────────────────────────────

/** RSAPublicKey (PKCS#1) from an SPKI SubjectPublicKeyInfo. */
export function pkcs1PublicFromSpki(spki) {
  const [algorithm, bits] = readChildren(readTlv(spki).value)
  if (oidText(readChildren(algorithm.value)[0].value) !== RSA_OID) throw new Error('PKCS#1 is a format for RSA keys only.')
  if (bits.tag !== 0x03 || bits.value[0] !== 0) throw new Error('The public key is not a whole number of bytes.')
  return bits.value.slice(1)
}

/** RSAPrivateKey (PKCS#1) from a PKCS#8 PrivateKeyInfo. */
export function pkcs1PrivateFromPkcs8(pkcs8) {
  const [, algorithm, key] = readChildren(readTlv(pkcs8).value)
  if (oidText(readChildren(algorithm.value)[0].value) !== RSA_OID) throw new Error('PKCS#1 is a format for RSA keys only.')
  if (key.tag !== 0x04) throw new Error('The private key is not in the expected form.')
  return key.value.slice()
}

// ── JSON Web Key ────────────────────────────────────────────────────────────

const JWK_FIELDS = ['kty', 'crv', 'x', 'y', 'n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi']
const THUMBPRINT_FIELDS = { RSA: ['e', 'kty', 'n'], EC: ['crv', 'kty', 'x', 'y'], OKP: ['crv', 'kty', 'x'] }

/** RFC 7638 thumbprint: SHA-256 of the required public members in a fixed order, base64url. */
export async function jwkThumbprint(jwk) {
  const fields = THUMBPRINT_FIELDS[jwk.kty]
  if (!fields) throw new Error(`Unknown key type ${jwk.kty}`)
  const canonical = `{${fields.map(f => `${JSON.stringify(f)}:${JSON.stringify(jwk[f])}`).join(',')}}`
  return toBase64(new Uint8Array(await subtle().digest('SHA-256', utf8(canonical))), { url: true })
}

/** Signing or encryption metadata for a key's JWK. */
export function jwkUse(type, use = 'sig') {
  const info = KEY_TYPES[type]
  if (info.family === 'rsa') return use === 'enc' ? { use: 'enc', alg: 'RSA-OAEP-256' } : { use: 'sig', alg: 'RS256' }
  if (info.family === 'ec') return { use: 'sig', alg: info.jwa }
  return { use: 'sig', alg: 'EdDSA' }
}

/** Public and private JWKs with the browser-only fields (key_ops, ext) removed and use, alg and kid added. */
export async function jwkPair(exported, use = 'sig') {
  const clean = jwk => Object.fromEntries(JWK_FIELDS.filter(f => jwk[f] !== undefined).map(f => [f, jwk[f]]))
  const kid = await jwkThumbprint(exported.publicJwk)
  const meta = { ...jwkUse(exported.type, use), kid }
  return { publicJwk: { ...clean(exported.publicJwk), ...meta }, privateJwk: { ...clean(exported.privateJwk), ...meta } }
}

// ── OpenSSH ─────────────────────────────────────────────────────────────────

function uint32(n) {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, n)
  return out
}

/** An SSH "string": 4-byte length then the bytes. */
const sshString = bytes => concatBytes([uint32(bytes.length), typeof bytes === 'string' ? utf8(bytes) : bytes])

/** An SSH "mpint" of a non-negative big-endian number: no leading zeros, plus one zero byte if the top bit is set. */
function sshMpint(bytes) {
  let start = 0
  while (start < bytes.length && bytes[start] === 0) start++
  const trimmed = bytes.subarray(start)
  return sshString(trimmed.length && trimmed[0] & 0x80 ? concatBytes([new Uint8Array([0]), trimmed]) : trimmed)
}

const ecPoint = jwk => concatBytes([new Uint8Array([4]), b64u(jwk.x), b64u(jwk.y)])

/** The public key blob (what authorized_keys holds after the type name). */
export function opensshPublicBlob({ type, publicJwk: j }) {
  const info = KEY_TYPES[type]
  if (info.family === 'ed25519') return concatBytes([sshString('ssh-ed25519'), sshString(b64u(j.x))])
  if (info.family === 'ec') return concatBytes([sshString(info.ssh), sshString(info.sshCurve), sshString(ecPoint(j))])
  return concatBytes([sshString('ssh-rsa'), sshMpint(b64u(j.e)), sshMpint(b64u(j.n))])
}

/** One authorized_keys line: "ssh-ed25519 AAAA… comment". */
export function opensshPublicKey(exported, comment = '') {
  const line = `${KEY_TYPES[exported.type].ssh} ${toBase64(opensshPublicBlob(exported))}`
  return comment ? `${line} ${comment}` : line
}

/** SHA256:… fingerprint, as ssh-keygen -l shows it. */
export async function sshFingerprint(blob) {
  const digest = new Uint8Array(await subtle().digest('SHA-256', blob))
  return `SHA256:${toBase64(digest, { padding: false })}`
}

/**
 * An unencrypted private key in the "openssh-key-v1" format that ssh-keygen
 * writes by default. `checkint` (a random 32-bit number repeated twice) is
 * only passed in by tests.
 */
export function opensshPrivateKey(exported, comment = '', { checkint } = {}) {
  const { type, privateJwk: j } = exported
  const info = KEY_TYPES[type]
  let key
  if (info.family === 'ed25519') {
    const pub = b64u(j.x)
    key = [sshString('ssh-ed25519'), sshString(pub), sshString(concatBytes([b64u(j.d), pub]))]
  } else if (info.family === 'ec') {
    key = [sshString(info.ssh), sshString(info.sshCurve), sshString(ecPoint(j)), sshMpint(b64u(j.d))]
  } else {
    key = ['n', 'e', 'd', 'qi', 'p', 'q'].map(f => sshMpint(b64u(j[f])))
    key.unshift(sshString('ssh-rsa'))
  }
  const check = checkint ?? new DataView(randomBytes(4).buffer).getUint32(0)
  const unpadded = concatBytes([uint32(check), uint32(check), ...key, sshString(utf8(comment))])
  const padding = Uint8Array.from({ length: (8 - (unpadded.length % 8)) % 8 }, (_, i) => i + 1)
  const body = concatBytes([
    utf8('openssh-key-v1\0'),
    sshString('none'),
    sshString('none'),
    sshString(new Uint8Array(0)),
    uint32(1),
    sshString(opensshPublicBlob(exported)),
    sshString(concatBytes([unpadded, padding])),
  ])
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${wrapLines(toBase64(body), 70)}\n-----END OPENSSH PRIVATE KEY-----\n`
}

// Reading SSH data.
function reader(bytes) {
  let offset = 0
  const need = n => { if (offset + n > bytes.length) throw new Error('The SSH key data ends too early.') }
  return {
    get offset() { return offset },
    get rest() { return bytes.length - offset },
    uint32() { need(4); const v = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0); offset += 4; return v },
    bytes(n) { need(n); const v = bytes.subarray(offset, offset + n); offset += n; return v },
    string() { return this.bytes(this.uint32()) },
    text() { return fromUtf8(this.string()) },
  }
}

const SSH_CURVES = { nistp256: 'ecdsa-p256', nistp384: 'ecdsa-p384', nistp521: 'ecdsa-p521' }

function readPublicFields(r) {
  const name = r.text()
  if (name === 'ssh-ed25519') return { name, type: 'ed25519', x: r.string() }
  if (name === 'ssh-rsa') return { name, type: 'rsa', e: r.string(), n: r.string() }
  if (name.startsWith('ecdsa-sha2-')) {
    const curve = r.text()
    if (!SSH_CURVES[curve] || name !== `ecdsa-sha2-${curve}`) throw new Error(`Unsupported curve ${curve}`)
    return { name, type: SSH_CURVES[curve], q: r.string() }
  }
  throw new Error(`Unsupported SSH key type ${name}`)
}

/** Reads one authorized_keys line: { name, type, blob, comment, …fields }. */
export function parseOpensshPublicKey(line) {
  const m = String(line).trim().match(/^(\S+)\s+([A-Za-z0-9+/=]+)(?:\s+(.*))?$/)
  if (!m) throw new Error('Not an OpenSSH public key line.')
  let blob
  try {
    blob = fromBase64(m[2])
  } catch {
    throw new Error('Not an OpenSSH public key line.')
  }
  const r = reader(blob)
  const fields = readPublicFields(r)
  if (fields.name !== m[1]) throw new Error('The key type at the start of the line does not match the key.')
  if (r.rest) throw new Error('The public key has extra data at the end.')
  return { ...fields, blob, comment: m[3] || '' }
}

/** Reads an unencrypted "OPENSSH PRIVATE KEY" block into its parts. */
export function parseOpensshPrivateKey(text) {
  const m = String(text).match(/-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]*?)-----END OPENSSH PRIVATE KEY-----/)
  if (!m) throw new Error('Not an OpenSSH private key.')
  const r = reader(fromBase64(m[1]))
  if (fromUtf8(r.bytes(15)) !== 'openssh-key-v1\0') throw new Error('Not an openssh-key-v1 file.')
  const cipher = r.text()
  const kdf = r.text()
  r.string() // kdf options
  if (cipher !== 'none' || kdf !== 'none') throw new Error('This private key is protected by a passphrase.')
  if (r.uint32() !== 1) throw new Error('Only files with one key are supported.')
  const publicBlob = r.string()
  const section = r.string()
  if (r.rest) throw new Error('The private key file has extra data at the end.')
  const p = reader(section)
  const checkint = p.uint32()
  if (p.uint32() !== checkint) throw new Error('The private key check numbers do not match.')
  const name = p.text()
  let key
  if (name === 'ssh-ed25519') {
    const x = p.string()
    const both = p.string()
    key = { type: 'ed25519', x, seed: both.subarray(0, 32), pubCopy: both.subarray(32) }
  } else if (name === 'ssh-rsa') {
    const [n, e, d, qi, p1, q] = Array.from({ length: 6 }, () => p.string())
    key = { type: 'rsa', n, e, d, qi, p: p1, q }
  } else if (name.startsWith('ecdsa-sha2-')) {
    const curve = p.text()
    key = { type: SSH_CURVES[curve], q: p.string(), d: p.string() }
    if (!key.type) throw new Error(`Unsupported curve ${curve}`)
  } else {
    throw new Error(`Unsupported SSH key type ${name}`)
  }
  const comment = p.text()
  const padding = p.bytes(p.rest)
  if (padding.some((b, i) => b !== i + 1)) throw new Error('The private key padding is wrong.')
  return { cipher, kdf, publicBlob, checkint, name, ...key, comment, padding }
}

const unsigned = bytes => {
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0) start++
  return bytes.subarray(start)
}
const toBig = bytes => (bytes.length ? BigInt(`0x${toHex(bytes)}`) : 0n)
function fromBig(n, size) {
  let hex = n.toString(16)
  if (hex.length % 2) hex = `0${hex}`
  const out = new Uint8Array(Math.max(size || 0, hex.length / 2))
  const raw = hex.match(/../g).map(h => parseInt(h, 16))
  out.set(raw, out.length - raw.length)
  return out
}
const jwkNum = bytes => toBase64(unsigned(bytes), { url: true })

/**
 * The private JWK of a parsed OpenSSH private key (RSA keys get dp and dq
 * computed from d, p and q, since OpenSSH does not store them).
 */
export function opensshToJwk(parsed) {
  const url = bytes => toBase64(bytes, { url: true })
  if (parsed.type === 'ed25519') return { kty: 'OKP', crv: 'Ed25519', x: url(parsed.x), d: url(parsed.seed) }
  if (parsed.type === 'rsa') {
    const d = toBig(parsed.d)
    const p = toBig(parsed.p)
    const q = toBig(parsed.q)
    return {
      kty: 'RSA', n: jwkNum(parsed.n), e: jwkNum(parsed.e), d: jwkNum(parsed.d), p: jwkNum(parsed.p), q: jwkNum(parsed.q),
      dp: url(fromBig(d % (p - 1n))), dq: url(fromBig(d % (q - 1n))), qi: jwkNum(parsed.qi),
    }
  }
  const info = KEY_TYPES[parsed.type]
  const q = parsed.q
  return {
    kty: 'EC', crv: info.curve,
    x: url(q.subarray(1, 1 + info.size)), y: url(q.subarray(1 + info.size)),
    d: url(fromBig(toBig(parsed.d), info.size).subarray(-info.size)),
  }
}

/** The pieces exportKeyPair would give, rebuilt from a parsed OpenSSH private key (to write it out again). */
export function opensshToExported(parsed) {
  const privateJwk = opensshToJwk(parsed)
  const { d, p, q, dp, dq, qi, ...publicJwk } = privateJwk
  const type = parsed.type === 'rsa' ? `rsa-${unsigned(parsed.n).length * 8}` : parsed.type
  return { type: KEY_TYPES[type] ? type : 'rsa-2048', publicJwk, privateJwk }
}

// ── The pages (KeyPairTool specs) ───────────────────────────────────────────

const TYPE_CHOICES = [
  { value: 'ed25519', label: 'Ed25519 (modern, small, fast)' },
  { value: 'ecdsa-p256', label: 'ECDSA P-256 (ES256)' },
  { value: 'ecdsa-p384', label: 'ECDSA P-384 (ES384)' },
  { value: 'ecdsa-p521', label: 'ECDSA P-521 (ES512)' },
  { value: 'rsa-2048', label: 'RSA 2048-bit' },
  { value: 'rsa-3072', label: 'RSA 3072-bit' },
  { value: 'rsa-4096', label: 'RSA 4096-bit' },
]

const FORMAT_CHOICES = [
  { value: 'pem', label: 'PEM (PKCS#8 private, SPKI public)' },
  { value: 'pkcs1', label: 'PEM PKCS#1 (RSA keys only)' },
  { value: 'jwk', label: 'JSON Web Key (JWK)' },
  { value: 'openssh', label: 'OpenSSH' },
]

const PEM_PASSPHRASE_TIP = 'The private key is not encrypted. To add a password, run: openssl pkcs8 -topk8 -v2 aes-256-cbc -in private.pem -out private-encrypted.pem'

function sshNote(file) {
  return `The private key has no passphrase. Save it as ~/.ssh/${file}, then add one with: ssh-keygen -p -f ~/.ssh/${file}. On macOS and Linux also run chmod 600 ~/.ssh/${file}, or SSH will refuse to use it.`
}

/** Turns an exported key pair into the files for one format. */
export async function formatKeyPair(exported, { format = 'pem', use = 'sig', comment = '' } = {}) {
  const info = KEY_TYPES[exported.type]
  const stats = [{ label: 'Key type', value: info.label }]
  if (format === 'openssh') {
    const blob = opensshPublicBlob(exported)
    const clean = String(comment || '').replace(/[\r\n]+/g, ' ').trim()
    stats.push({ label: 'Fingerprint', value: await sshFingerprint(blob) })
    return {
      outputs: [
        { key: 'public', label: 'Public key (for authorized_keys or your Git host)', text: `${opensshPublicKey(exported, clean)}\n`, filename: `${info.file}.pub` },
        { key: 'private', label: 'Private key', text: opensshPrivateKey(exported, clean), filename: info.file, secret: true },
      ],
      stats,
      note: sshNote(info.file),
    }
  }
  if (format === 'jwk') {
    const { publicJwk, privateJwk } = await jwkPair(exported, use)
    stats.push({ label: 'Key ID (thumbprint)', value: publicJwk.kid })
    return {
      outputs: [
        { key: 'public', label: 'Public key (JWK)', text: `${JSON.stringify(publicJwk, null, 2)}\n`, filename: 'public.jwk.json' },
        { key: 'private', label: 'Private key (JWK)', text: `${JSON.stringify(privateJwk, null, 2)}\n`, filename: 'private.jwk.json', secret: true },
      ],
      stats,
      note: 'The private JWK holds the secret key in plain text. Store it like a password.',
    }
  }
  const digest = new Uint8Array(await subtle().digest('SHA-256', exported.spki))
  stats.push({ label: 'Public key SHA-256', value: toHex(digest) })
  if (format === 'pkcs1') {
    if (info.family !== 'rsa') return { error: 'PKCS#1 is a format for RSA keys only. Choose an RSA key, or the PKCS#8 PEM format.' }
    return {
      outputs: [
        { key: 'public', label: 'Public key (PKCS#1)', text: toPem(pkcs1PublicFromSpki(exported.spki), 'RSA PUBLIC KEY'), filename: 'public.pem' },
        { key: 'private', label: 'Private key (PKCS#1)', text: toPem(pkcs1PrivateFromPkcs8(exported.pkcs8), 'RSA PRIVATE KEY'), filename: 'private.pem', secret: true },
      ],
      stats,
      note: PEM_PASSPHRASE_TIP,
    }
  }
  return {
    outputs: [
      { key: 'public', label: 'Public key (SPKI)', text: toPem(exported.spki, 'PUBLIC KEY'), filename: 'public.pem' },
      { key: 'private', label: 'Private key (PKCS#8)', text: toPem(exported.pkcs8, 'PRIVATE KEY'), filename: 'private.pem', secret: true },
    ],
    stats,
    note: PEM_PASSPHRASE_TIP,
  }
}

const PKCS1_RSA_ONLY = 'PKCS#1 is a format for RSA keys only. Choose an RSA key, or the PKCS#8 PEM format.'

/**
 * A key page for KeyPairTool. typeOf(values) picks the key type from the
 * options; `format` forces one format (the SSH page). The page makes a key once
 * (create) and can then show it in another format without making a new one (render).
 */
function keyPage({ actionLabel, options, typeOf, format }) {
  const settings = values => (format ? { ...values, format } : values)
  const page = {
    actionLabel,
    options,
    typeOf,
    /** Why these options cannot be used, or '' when they can. */
    problem: values => (settings(values).format === 'pkcs1' && KEY_TYPES[typeOf(values)]?.family !== 'rsa' ? PKCS1_RSA_ONLY : ''),
    /** A new key pair, exported: { type, spki, pkcs8, publicJwk, privateJwk }. */
    create: async values => exportKeyPair(typeOf(values), await generateKeyPair(typeOf(values))),
    /** The public and private key files of an exported key in the chosen format. */
    render: (exported, values) => formatKeyPair(exported, settings(values)),
    /** create and render in one go. */
    async generate(values) {
      const problem = page.problem(values)
      if (problem) return { error: problem }
      return page.render(await page.create(values), values)
    },
  }
  return page
}

const commentOption = {
  key: 'comment', label: 'Comment', type: 'text', default: '', placeholder: 'you@laptop',
  help: 'Added to the end of the public key so you can tell keys apart, often an email or user@computer.',
}

const useOption = {
  key: 'use', label: 'Use (written into the JWK)', type: 'select', default: 'sig',
  choices: [{ value: 'sig', label: 'Signing (RS256)' }, { value: 'enc', label: 'Encryption (RSA-OAEP-256)' }],
}

export const keyPairGenerator = keyPage({
  actionLabel: 'Generate key pair',
  typeOf: v => v.type,
  options: [
    { key: 'type', label: 'Key type', type: 'select', default: 'ecdsa-p256', choices: TYPE_CHOICES },
    { key: 'format', label: 'Format', type: 'select', default: 'pem', choices: FORMAT_CHOICES },
    { ...useOption, show: v => v.format === 'jwk' && String(v.type).startsWith('rsa') },
    { ...commentOption, show: v => v.format === 'openssh' },
  ],
})

export const sshKeyGenerator = keyPage({
  actionLabel: 'Generate SSH key',
  typeOf: v => v.type,
  format: 'openssh',
  options: [
    {
      key: 'type', label: 'Key type', type: 'select', default: 'ed25519',
      choices: [
        { value: 'ed25519', label: 'Ed25519 (recommended)' },
        { value: 'rsa-4096', label: 'RSA 4096-bit (for older servers)' },
        { value: 'rsa-3072', label: 'RSA 3072-bit' },
        { value: 'ecdsa-p256', label: 'ECDSA P-256' },
        { value: 'ecdsa-p384', label: 'ECDSA P-384' },
        { value: 'ecdsa-p521', label: 'ECDSA P-521' },
      ],
    },
    commentOption,
  ],
})

export const rsaKeyGenerator = keyPage({
  actionLabel: 'Generate RSA key pair',
  typeOf: v => `rsa-${v.bits}`,
  options: [
    {
      key: 'bits', label: 'Key size', type: 'select', default: 2048,
      choices: [{ value: 2048, label: '2048 bits (standard)' }, { value: 3072, label: '3072 bits' }, { value: 4096, label: '4096 bits (slow to make)' }],
    },
    { key: 'format', label: 'Format', type: 'select', default: 'pem', choices: FORMAT_CHOICES },
    { ...useOption, show: v => v.format === 'jwk' },
    { ...commentOption, show: v => v.format === 'openssh' },
  ],
})

export const keySpecs = { keyPair: keyPairGenerator, ssh: sshKeyGenerator, rsa: rsaKeyGenerator }
