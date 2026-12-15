// Password encryption for the Encrypt/Decrypt Text and Encrypt/Decrypt File pages.
// Both use this one format, so text and files are handled by the same code.
//
// Format, version 1 (all integers big-endian):
//   offset size  field
//        0    4  magic "FZEC" (46 5A 45 43)
//        4    1  version = 1
//        5    1  key derivation = 1: PBKDF2-HMAC-SHA-256
//        6    4  PBKDF2 iterations (600,000 when made here; readers accept 600,000 to 10,000,000)
//       10    1  salt length = 16
//       11   16  salt (random)
//       27    1  cipher = 1: AES-256-GCM
//       28    1  IV length = 12
//       29   12  IV (random)
//       41    4  chunk size: plaintext bytes per chunk (1 MiB when made here)
//       45       chunks
// The plaintext is cut into chunks of exactly `chunk size` bytes, except the
// last, which holds the rest (0 bytes when the plaintext is empty; there is always
// at least one chunk). Chunk i (from 0) is AES-256-GCM encrypted with
//   key   = PBKDF2(password as UTF-8 after Unicode NFC, salt, iterations) -> 256 bits
//   nonce = IV with its last 4 bytes XORed with i
//   AAD   = the 45 header bytes || i as 4 bytes || 1 if this is the last chunk, else 0
// and stored as ciphertext followed by its 16-byte tag. A reader knows a chunk
// is the last when no more than chunk size + 16 bytes remain. Because the header,
// the chunk number and the last-chunk flag are authenticated, changing any byte,
// dropping or reordering chunks, or adding bytes at the end makes decryption fail.
//
// Encrypted text is the same bytes in Base64, by default inside
// -----BEGIN FILEZARD ENCRYPTED TEXT----- / -----END FILEZARD ENCRYPTED TEXT----- lines.
import { toBase64, fromBase64, utf8, fromUtf8, concatBytes, wrapLines } from './encoding.js'
import { randomBytes } from './random.js'

export const FORMAT = Object.freeze({
  magic: [0x46, 0x5a, 0x45, 0x43],
  version: 1,
  headerSize: 45,
  tagSize: 16,
  saltSize: 16,
  ivSize: 12,
  iterations: 600000,
  minIterations: 600000,
  maxIterations: 10000000,
  chunkSize: 1024 * 1024,
  minChunkSize: 64,
  maxChunkSize: 64 * 1024 * 1024,
})

export const ARMOR_BEGIN = '-----BEGIN FILEZARD ENCRYPTED TEXT-----'
export const ARMOR_END = '-----END FILEZARD ENCRYPTED TEXT-----'
export const ENCRYPTED_EXTENSION = '.fzenc'

/** An error with a plain message for the page and a code for tests. Never includes the password. */
export class CryptoError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CryptoError'
    this.code = code
  }
}

const WRONG = 'Wrong password, or the encrypted data was changed or damaged. Check the password and that you have the complete data.'

function subtle() {
  const s = globalThis.crypto?.subtle
  if (!s) throw new CryptoError('no-crypto', 'This browser cannot encrypt here: Web Crypto needs a secure (https) page and a current browser.')
  return s
}

async function deriveKey(password, salt, iterations) {
  const material = await subtle().importKey('raw', utf8(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

function makeHeader({ iterations, salt, iv, chunkSize }) {
  const header = new Uint8Array(FORMAT.headerSize)
  const view = new DataView(header.buffer)
  header.set(FORMAT.magic, 0)
  header[4] = FORMAT.version
  header[5] = 1
  view.setUint32(6, iterations)
  header[10] = salt.length
  header.set(salt, 11)
  header[27] = 1
  header[28] = iv.length
  header.set(iv, 29)
  view.setUint32(41, chunkSize)
  return header
}

/** Reads and checks a header. Throws CryptoError with a plain message when it cannot be used. */
export function readHeader(bytes) {
  if (bytes.length < 4 || FORMAT.magic.some((b, i) => bytes[i] !== b)) {
    throw new CryptoError('not-encrypted', 'This was not encrypted with Filezard (or it is incomplete), so it cannot be decrypted here.')
  }
  if (bytes.length < 5) throw new CryptoError('damaged', 'The encrypted data is incomplete.')
  if (bytes[4] > FORMAT.version) throw new CryptoError('newer-version', 'This was encrypted with a newer version of Filezard. Reload the page to get the latest version, then try again.')
  if (bytes[4] !== FORMAT.version) throw new CryptoError('unsupported', 'This encrypted data uses a format version Filezard does not know.')
  if (bytes.length < FORMAT.headerSize) throw new CryptoError('damaged', 'The encrypted data is incomplete.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, FORMAT.headerSize)
  const iterations = view.getUint32(6)
  const chunkSize = view.getUint32(41)
  const known = bytes[5] === 1 && bytes[10] === FORMAT.saltSize && bytes[27] === 1 && bytes[28] === FORMAT.ivSize
  if (!known || iterations < FORMAT.minIterations || iterations > FORMAT.maxIterations || chunkSize < FORMAT.minChunkSize || chunkSize > FORMAT.maxChunkSize) {
    throw new CryptoError('unsupported', 'The settings stored in this encrypted data are not ones Filezard uses, so it may be damaged.')
  }
  return {
    version: bytes[4],
    iterations,
    chunkSize,
    salt: bytes.slice(11, 27),
    iv: bytes.slice(29, 41),
    header: bytes.slice(0, FORMAT.headerSize),
  }
}

function nonceFor(iv, index) {
  const nonce = iv.slice()
  const view = new DataView(nonce.buffer)
  view.setUint32(8, (view.getUint32(8) ^ index) >>> 0)
  return nonce
}

function aadFor(header, index, last) {
  const aad = new Uint8Array(header.length + 5)
  aad.set(header, 0)
  new DataView(aad.buffer).setUint32(header.length, index)
  aad[header.length + 4] = last ? 1 : 0
  return aad
}

const sizeOf = source => (source instanceof Uint8Array ? source.length : source.size)

async function readSlice(source, start, end) {
  if (source instanceof Uint8Array) return source.subarray(start, end)
  return new Uint8Array(await source.slice(start, end).arrayBuffer())
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length === 0) throw new CryptoError('empty-password', 'Enter a password.')
}

/**
 * Encrypts bytes or a Blob/File. Returns the encrypted data as a list of
 * Uint8Array parts (header first) so large files never need one huge buffer.
 * progress(fraction, label) is called as chunks are done.
 */
export async function encryptData(source, password, { iterations = FORMAT.iterations, chunkSize = FORMAT.chunkSize, progress } = {}) {
  checkPassword(password)
  if (!Number.isInteger(iterations) || iterations < FORMAT.minIterations || iterations > FORMAT.maxIterations) throw new RangeError('iterations out of range')
  if (!Number.isInteger(chunkSize) || chunkSize < FORMAT.minChunkSize || chunkSize > FORMAT.maxChunkSize) throw new RangeError('chunkSize out of range')
  const salt = randomBytes(FORMAT.saltSize)
  const iv = randomBytes(FORMAT.ivSize)
  const header = makeHeader({ iterations, salt, iv, chunkSize })
  progress?.(0, 'Strengthening the password…')
  const key = await deriveKey(password, salt, iterations)
  const total = sizeOf(source)
  const count = Math.max(1, Math.ceil(total / chunkSize))
  if (count > 0xffffffff) throw new CryptoError('too-large', 'This file is too large to encrypt.')
  const parts = [header]
  for (let i = 0; i < count; i++) {
    const plain = await readSlice(source, i * chunkSize, Math.min(total, (i + 1) * chunkSize))
    const last = i === count - 1
    const sealed = await subtle().encrypt({ name: 'AES-GCM', iv: nonceFor(iv, i), additionalData: aadFor(header, i, last), tagLength: 128 }, key, plain)
    parts.push(new Uint8Array(sealed))
    progress?.((i + 1) / count, 'Encrypting…')
  }
  return parts
}

/**
 * Decrypts what encryptData made. Returns the plaintext as Uint8Array parts, but
 * only once every chunk has been checked: on any failure it throws and nothing
 * is returned.
 */
export async function decryptData(source, password, { progress } = {}) {
  checkPassword(password)
  const total = sizeOf(source)
  const { iterations, chunkSize, salt, iv, header } = readHeader(await readSlice(source, 0, Math.min(total, FORMAT.headerSize)))
  progress?.(0, 'Strengthening the password…')
  const key = await deriveKey(password, salt, iterations)
  const parts = []
  let offset = FORMAT.headerSize
  for (let i = 0; ; i++) {
    const remaining = total - offset
    if (remaining < FORMAT.tagSize) throw new CryptoError('damaged', 'The encrypted data is incomplete: its end is missing.')
    if (i > 0xffffffff) throw new CryptoError('damaged', WRONG)
    const last = remaining <= chunkSize + FORMAT.tagSize
    const size = last ? remaining : chunkSize + FORMAT.tagSize
    const sealed = await readSlice(source, offset, offset + size)
    let plain
    try {
      plain = await subtle().decrypt({ name: 'AES-GCM', iv: nonceFor(iv, i), additionalData: aadFor(header, i, last), tagLength: 128 }, key, sealed)
    } catch {
      throw new CryptoError('wrong-password', WRONG)
    }
    parts.push(new Uint8Array(plain))
    offset += size
    progress?.((offset - FORMAT.headerSize) / Math.max(1, total - FORMAT.headerSize), 'Decrypting…')
    if (last) return parts
  }
}

// ── Text ────────────────────────────────────────────────────────────────────

/** Encrypts text; returns armoured Base64 (or one line of Base64 with armor: false). */
export async function encryptText(text, password, { armor = true, ...options } = {}) {
  const parts = await encryptData(utf8(String(text)), password, options)
  const encoded = toBase64(concatBytes(parts))
  return armor ? `${ARMOR_BEGIN}\n${wrapLines(encoded, 64)}\n${ARMOR_END}` : encoded
}

/** Decrypts text made by encryptText. Pasted line breaks, spaces and missing armour lines are fine. */
export async function decryptText(input, password) {
  let body = String(input || '')
  const begin = body.indexOf(ARMOR_BEGIN)
  if (begin >= 0) {
    body = body.slice(begin + ARMOR_BEGIN.length)
    const end = body.indexOf(ARMOR_END)
    if (end < 0) throw new CryptoError('damaged', 'The end of the encrypted text is missing. Copy everything down to the END line.')
    body = body.slice(0, end)
  }
  body = body.replace(/\s+/g, '')
  if (!body) throw new CryptoError('empty', 'Paste the encrypted text to decrypt.')
  let bytes
  try {
    bytes = fromBase64(body)
  } catch {
    throw new CryptoError('not-encrypted', 'This is not encrypted text from Filezard: it contains characters that encrypted text never has.')
  }
  const parts = await decryptData(bytes, password)
  try {
    return fromUtf8(concatBytes(parts))
  } catch {
    throw new CryptoError('not-text', 'This decrypted to a file rather than text. Use Decrypt File to get it back.')
  }
}

// ── Files ───────────────────────────────────────────────────────────────────

export function encryptedFileName(name) {
  return `${String(name || '').trim() || 'file'}${ENCRYPTED_EXTENSION}`
}

/** report.pdf.fzenc -> report.pdf; anything else gets ".decrypted" added. */
export function decryptedFileName(name) {
  const base = String(name || '').trim()
  if (base.toLowerCase().endsWith(ENCRYPTED_EXTENSION) && base.length > ENCRYPTED_EXTENSION.length) return base.slice(0, -ENCRYPTED_EXTENSION.length)
  return `${base || 'file'}.decrypted`
}

/** Encrypts a File or Blob: { name, data: Blob, type, size }. */
export async function encryptFile(file, password, options = {}) {
  const parts = await encryptData(file, password, options)
  const data = new Blob(parts, { type: 'application/octet-stream' })
  return { name: encryptedFileName(file.name), data, type: 'application/octet-stream', size: data.size }
}

/** Decrypts a file made by encryptFile: { name, data: Blob, type, size }. */
export async function decryptFile(file, password, options = {}) {
  const parts = await decryptData(file, password, options)
  const data = new Blob(parts, { type: 'application/octet-stream' })
  return { name: decryptedFileName(file.name), data, type: 'application/octet-stream', size: data.size }
}

/** Whether a file starts like one of ours (for a hint before asking for the password). */
export async function looksEncrypted(file) {
  const head = await readSlice(file, 0, Math.min(sizeOf(file), 4))
  return head.length === 4 && FORMAT.magic.every((b, i) => head[i] === b)
}

// ── Passwords ───────────────────────────────────────────────────────────────

/** What is wrong with a new password and its confirmation, or '' when it can be used. */
export function passwordProblem(password, confirmation) {
  if (!password) return 'Enter a password.'
  if (password !== confirmation) return 'The two passwords do not match.'
  return ''
}

/** Friendly advice for short passwords ('' when there is none). Only length is judged: it is what matters most. */
export function passwordAdvice(password) {
  const length = [...String(password || '')].length
  if (!length) return ''
  if (length < 8) return 'This password is very short and could be guessed. Use 12 or more characters, or a passphrase of several words.'
  if (length < 12) return 'Longer passwords are much harder to guess. Consider 12 or more characters, or a passphrase of several words.'
  return ''
}
