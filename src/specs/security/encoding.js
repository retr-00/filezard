// Byte encodings used by the security tools: hex, Base64 (standard and URL-safe),
// Base32 (RFC 4648), UTF-8 and PEM armour. Written here rather than with
// btoa/atob or Buffer so the same code runs in browsers and in Node tests.

const HEX = '0123456789abcdef'
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function toHex(bytes, { upper = false } = {}) {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15]
  return upper ? out.toUpperCase() : out
}

/** Hex to bytes; spaces and colons are ignored. Throws on anything else. */
export function fromHex(text) {
  const clean = String(text).replace(/[\s:]/g, '')
  if (clean.length % 2 || /[^0-9a-f]/i.test(clean)) throw new Error('Not valid hex')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** Base64; `url` uses - and _ and leaves out the = padding (base64url, RFC 4648 section 5). */
export function toBase64(bytes, { url = false, padding = !url } = {}) {
  const alphabet = url ? B64URL : B64
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out += alphabet[n >> 18] + alphabet[(n >> 12) & 63] + alphabet[(n >> 6) & 63] + alphabet[n & 63]
  }
  const rest = bytes.length - i
  if (rest === 1) {
    const n = bytes[i] << 16
    out += alphabet[n >> 18] + alphabet[(n >> 12) & 63] + (padding ? '==' : '')
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8)
    out += alphabet[n >> 18] + alphabet[(n >> 12) & 63] + alphabet[(n >> 6) & 63] + (padding ? '=' : '')
  }
  return out
}

const B64_VALUES = (() => {
  const map = new Int16Array(128).fill(-1)
  for (let i = 0; i < 64; i++) map[B64.charCodeAt(i)] = i
  map['-'.charCodeAt(0)] = 62
  map['_'.charCodeAt(0)] = 63
  return map
})()

/**
 * Base64 or base64url to bytes. Whitespace (line wraps) is ignored and padding
 * is optional. Throws on any other character or an impossible length.
 */
export function fromBase64(text) {
  const clean = String(text).replace(/\s+/g, '').replace(/=+$/, '')
  if (clean.length % 4 === 1) throw new Error('Not valid Base64')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let bits = 0
  let value = 0
  let o = 0
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i)
    const v = code < 128 ? B64_VALUES[code] : -1
    if (v < 0) throw new Error('Not valid Base64')
    value = ((value << 6) | v) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (value >> bits) & 255
    }
  }
  return out
}

/** Base32 (RFC 4648), upper case. Padding is optional because secrets usually leave it out. */
export function toBase32(bytes, { padding = false } = {}) {
  let out = ''
  let bits = 0
  let value = 0
  for (let i = 0; i < bytes.length; i++) {
    value = ((value << 8) | bytes[i]) & 0xffff
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += B32[(value >> bits) & 31]
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  if (padding) while (out.length % 8) out += '='
  return out
}

/**
 * Base32 to bytes. Case, spaces, hyphens and = padding are ignored, as
 * authenticator apps do. Throws on any other character.
 */
export function fromBase32(text) {
  const clean = String(text).replace(/[\s-]+/g, '').replace(/=+$/, '').toUpperCase()
  const out = new Uint8Array(Math.floor((clean.length * 5) / 8))
  let bits = 0
  let value = 0
  let o = 0
  for (let i = 0; i < clean.length; i++) {
    const v = B32.indexOf(clean[i])
    if (v < 0) throw new Error('Not valid Base32')
    value = ((value << 5) | v) & 0xffff
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out[o++] = (value >> bits) & 255
    }
  }
  return out
}

const encoder = new TextEncoder()

export function utf8(text) {
  return encoder.encode(text)
}

/** UTF-8 bytes to text; throws on invalid UTF-8 instead of inserting replacement characters. */
export function fromUtf8(bytes) {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export function concatBytes(parts) {
  let length = 0
  for (const p of parts) length += p.length
  const out = new Uint8Array(length)
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

export function equalBytes(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** Splits text into lines of at most `width` characters. */
export function wrapLines(text, width = 64) {
  const lines = []
  for (let i = 0; i < text.length; i += width) lines.push(text.slice(i, i + width))
  return lines.join('\n')
}

/** DER bytes in PEM armour: -----BEGIN LABEL----- / Base64 in 64-character lines / -----END LABEL-----. */
export function toPem(der, label, width = 64) {
  return `-----BEGIN ${label}-----\n${wrapLines(toBase64(der), width)}\n-----END ${label}-----\n`
}

/** The first PEM block in some text: { label, der }, or null when there is none. */
export function fromPem(text) {
  const m = String(text).match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/)
  if (!m) return null
  return { label: m[1], der: fromBase64(m[2]) }
}
