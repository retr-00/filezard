// Secure randomness for passwords, keys, PINs and tokens (docs rule 3).
// Every value comes from crypto.getRandomValues. Picking one of n items uses
// rejection sampling, so every item is exactly as likely as every other (no
// modulo bias). Functions take an optional `source(bytes)` that fills a
// Uint8Array, so tests can feed known bytes; the default is the secure generator
// of the browser (or of Node in tests).

// getRandomValues refuses requests larger than this many bytes.
const MAX_REQUEST = 65536

/** Fills `bytes` from the platform's cryptographically secure generator. */
export function secureSource(bytes) {
  const c = globalThis.crypto
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error('This browser has no secure random number generator, so nothing was generated.')
  }
  for (let i = 0; i < bytes.length; i += MAX_REQUEST) {
    c.getRandomValues(bytes.subarray(i, Math.min(bytes.length, i + MAX_REQUEST)))
  }
  return bytes
}

/** n random bytes. */
export function randomBytes(n, source = secureSource) {
  const out = new Uint8Array(n)
  if (n > 0) source(out)
  return out
}

/**
 * `count` independent integers, each uniform in [0, n), for 1 <= n <= 2^32.
 * Draws 1, 2 or 4 bytes per value (the fewest that cover n) and throws away
 * draws at or above the largest multiple of n, then takes the remainder.
 */
export function randomIndices(count, n, source = secureSource) {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 32) throw new RangeError('n must be a whole number from 1 to 2^32')
  if (!Number.isInteger(count) || count < 0) throw new RangeError('count must be a whole number')
  const out = new Array(count)
  if (n === 1) return out.fill(0)
  const width = n <= 256 ? 1 : n <= 65536 ? 2 : 4
  const range = 2 ** (8 * width)
  const limit = range - (range % n)
  let filled = 0
  while (filled < count) {
    // Ask for a little more than needed so one request usually suffices.
    const wanted = Math.ceil(((count - filled) * range) / limit) + 8
    const bytes = randomBytes(wanted * width, source)
    for (let i = 0; i + width <= bytes.length && filled < count; i += width) {
      let v = 0
      for (let k = 0; k < width; k++) v = v * 256 + bytes[i + k]
      if (v < limit) out[filled++] = v % n
    }
  }
  return out
}

/** One integer uniform in [0, n). */
export function randomInt(n, source = secureSource) {
  return randomIndices(1, n, source)[0]
}

/** A string of `length` items picked uniformly (with repeats) from `alphabet` (an array of strings). */
export function randomFrom(alphabet, length, source = secureSource) {
  if (!alphabet.length) throw new RangeError('The alphabet is empty')
  return randomIndices(length, alphabet.length, source).map(i => alphabet[i]).join('')
}

/** Fisher-Yates shuffle of a copy of `items`. */
export function shuffle(items, source = secureSource) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1, source)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** log2 of a positive BigInt, accurate to about 15 significant digits. */
export function log2BigInt(value) {
  if (typeof value !== 'bigint' || value <= 0n) return -Infinity
  const bits = value.toString(2).length
  const shift = Math.max(0, bits - 53)
  return Math.log2(Number(value >> BigInt(shift))) + shift
}

/**
 * Plain-words strength for a secret that is truly random, from its entropy in bits
 * (log2 of the number of equally likely values).
 */
export function strengthLabel(bits) {
  if (!(bits > 0)) return 'None'
  if (bits < 28) return 'Very weak'
  if (bits < 40) return 'Weak'
  if (bits < 60) return 'Fair'
  if (bits < 80) return 'Strong'
  return 'Very strong'
}

/** "128 bits" style text; whole numbers stay whole, others get one decimal. */
export function formatBits(bits) {
  if (!Number.isFinite(bits)) return '0 bits'
  const rounded = Math.abs(bits - Math.round(bits)) < 0.05 ? String(Math.round(bits)) : bits.toFixed(1)
  return `${rounded} ${rounded === '1' ? 'bit' : 'bits'}`
}
