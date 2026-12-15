// ID generators: UUIDs (RFC 9562 versions 4, 7 and 5) and Nano IDs.
// Random bits come from crypto.getRandomValues; characters are picked with
// rejection sampling, so no character is more likely than another.
import { formatCount, plural } from '../text/spec-utils.js'

/** n cryptographically random bytes. */
export function randomBytes(n) {
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i += 65536) globalThis.crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)))
  return out
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))

/** 16 bytes as xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx. */
export function formatUuid(bytes) {
  const h = Array.from(bytes, b => HEX[b])
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`
}

/** 16 bytes from a UUID written with or without hyphens, braces or urn:uuid:. Throws a plain-words error. */
export function parseUuid(text) {
  const hex = text.trim().replace(/^urn:uuid:/i, '').replace(/^\{|\}$/g, '').replace(/-/g, '')
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error(`“${text.trim()}” is not a UUID (it needs 32 hexadecimal digits).`)
  return Uint8Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
}

const setVersion = (b, version) => {
  b[6] = (b[6] & 0x0f) | (version << 4)
  b[8] = (b[8] & 0x3f) | 0x80
  return b
}

/** Version 4: 122 random bits. */
export function uuidV4(random = randomBytes) {
  return formatUuid(setVersion(random(16), 4))
}

/**
 * A version 7 generator: 48-bit Unix time in milliseconds, then random bits.
 * The 12 bits after the version hold a counter that starts at a random value
 * and counts up for IDs made in the same millisecond, so a batch sorts in the
 * order it was made (RFC 9562, section 6.2, method 1).
 */
export function createUuidV7Generator({ now = () => Date.now(), random = randomBytes } = {}) {
  let lastMs = -Infinity
  let counter = 0
  return () => {
    const b = random(16)
    let ms = Math.floor(now())
    if (ms <= lastMs) {
      ms = lastMs
      counter++
      if (counter > 0xfff) {
        ms++
        counter = ((b[6] & 0x07) << 8) | b[7]
      }
    } else {
      // Start in the lower half so there is room to count up.
      counter = ((b[6] & 0x07) << 8) | b[7]
    }
    lastMs = ms
    for (let i = 5; i >= 0; i--) {
      b[i] = ms % 256
      ms = Math.floor(ms / 256)
    }
    b[6] = 0x70 | (counter >> 8)
    b[7] = counter & 0xff
    b[8] = (b[8] & 0x3f) | 0x80
    return formatUuid(b)
  }
}

/** The creation time stored in a version 7 UUID, in milliseconds since 1970. */
export function uuidV7Time(uuid) {
  const b = parseUuid(uuid)
  return b.slice(0, 6).reduce((ms, byte) => ms * 256 + byte, 0)
}

export const UUID_NAMESPACES = {
  dns: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  url: '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
  oid: '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
  x500: '6ba7b814-9dad-11d1-80b4-00c04fd430c8',
}

/** Version 5: SHA-1 of a namespace UUID and a name. The same inputs always give the same UUID. */
export async function uuidV5(name, namespace = UUID_NAMESPACES.dns) {
  const ns = parseUuid(namespace)
  const nameBytes = new TextEncoder().encode(name)
  const data = new Uint8Array(16 + nameBytes.length)
  data.set(ns)
  data.set(nameBytes, 16)
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-1', data))
  return formatUuid(setVersion(hash.slice(0, 16), 5))
}

/** Writes a UUID in the chosen style. */
export function styleUuid(uuid, { uppercase = false, hyphens = true, wrap = 'none' } = {}) {
  let s = hyphens ? uuid : uuid.replace(/-/g, '')
  if (uppercase) s = s.toUpperCase()
  if (wrap === 'braces') return `{${s}}`
  if (wrap === 'quotes') return `"${s}"`
  if (wrap === 'urn') return `urn:uuid:${s}`
  return s
}

const isV5 = v => v.version === 'v5'

export const uuidGenerator = {
  input: false,
  options: [
    {
      key: 'version', label: 'Version', type: 'select', default: 'v4',
      choices: [
        { value: 'v4', label: 'Version 4: random' },
        { value: 'v7', label: 'Version 7: random, sorted by creation time' },
        { value: 'v5', label: 'Version 5: made from a name (same name, same UUID)' },
      ],
      help: 'Version 7 suits database keys because new IDs sort after old ones.',
    },
    { key: 'count', label: 'How many', type: 'number', default: 5, min: 1, max: 1000, step: 1, show: v => !isV5(v) },
    {
      key: 'namespace', label: 'Namespace', type: 'select', default: 'dns', show: isV5,
      choices: [
        { value: 'dns', label: 'DNS (domain names)' },
        { value: 'url', label: 'URL' },
        { value: 'oid', label: 'ISO OID' },
        { value: 'x500', label: 'X.500 name' },
        { value: 'custom', label: 'My own namespace UUID' },
      ],
    },
    { key: 'customNamespace', label: 'Namespace UUID', type: 'text', default: '', placeholder: '6ba7b810-9dad-11d1-80b4-00c04fd430c8', show: v => isV5(v) && v.namespace === 'custom' },
    { key: 'names', label: 'Names, one per line', type: 'textarea', default: 'example.com', rows: 3, show: isV5 },
    { key: 'uppercase', label: 'Capital letters', type: 'toggle', default: false },
    { key: 'hyphens', label: 'Hyphens', type: 'toggle', default: true },
    {
      key: 'wrap', label: 'Wrap each in', type: 'select', default: 'none',
      choices: [{ value: 'none', label: 'Nothing' }, { value: 'braces', label: '{braces}' }, { value: 'quotes', label: '"quotes"' }, { value: 'urn', label: 'urn:uuid: prefix' }],
    },
  ],
  regenerate: 'Generate new UUIDs',
  monospace: true,
  output: { label: 'UUIDs', filename: 'uuids.txt' },
  async run(_, o) {
    let ids
    if (o.version === 'v5') {
      const names = String(o.names || '').split(/\r\n|\r|\n/).filter(name => name !== '')
      if (!names.length) return { output: '', note: 'Type at least one name, such as a domain or a URL.' }
      let namespace = UUID_NAMESPACES[o.namespace]
      if (o.namespace === 'custom') {
        try {
          namespace = formatUuid(parseUuid(o.customNamespace || ''))
        } catch (e) {
          return { output: '', error: o.customNamespace ? e.message : 'Enter the namespace UUID.' }
        }
      }
      ids = await Promise.all(names.map(name => uuidV5(name, namespace)))
    } else {
      const count = Math.min(1000, Math.max(1, Math.trunc(Number(o.count)) || 1))
      const next = o.version === 'v7' ? createUuidV7Generator() : () => uuidV4()
      ids = Array.from({ length: count }, next)
    }
    return { output: ids.map(id => styleUuid(id, o)).join('\n'), stats: [{ label: 'UUIDs', value: formatCount(ids.length) }] }
  },
}

// ── Nano ID ───────────────────────────────────────────────────────────────

const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const UPPER = LOWER.toUpperCase()
const DIGITS = '0123456789'

export const NANOID_ALPHABETS = {
  urlsafe: `${UPPER}${LOWER}${DIGITS}_-`,
  alphanumeric: `${UPPER}${LOWER}${DIGITS}`,
  lowercase: `${LOWER}${DIGITS}`,
  uppercase: `${UPPER}${DIGITS}`,
  hex: '0123456789abcdef',
  numbers: DIGITS,
  readable: '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz',
}

/**
 * A random ID of `size` characters from `alphabet` (2 to 256 characters).
 * Random bytes are masked to the next power of two and out-of-range values are
 * thrown away, so every character is equally likely.
 */
export function nanoid(size = 21, alphabet = NANOID_ALPHABETS.urlsafe, random = randomBytes) {
  const chars = Array.from(alphabet)
  const n = chars.length
  if (n < 2 || n > 256) throw new Error('The alphabet needs between 2 and 256 characters.')
  const mask = (2 << Math.floor(Math.log2(n - 1))) - 1
  const step = Math.ceil((1.6 * mask * size) / n)
  let id = ''
  let length = 0
  for (;;) {
    const bytes = random(step)
    for (let i = 0; i < step; i++) {
      const index = bytes[i] & mask
      if (index < n) {
        id += chars[index]
        if (++length === size) return id
      }
    }
  }
}

/** Bits of randomness in one ID. */
export function idEntropyBits(size, alphabetSize) {
  return size * Math.log2(alphabetSize)
}

/** About how many IDs can be made before the chance of any two being equal reaches `p` (birthday bound), as log10. */
export function log10IdsForCollision(size, alphabetSize, p = 0.01) {
  return 0.5 * (Math.log10(2) + size * Math.log10(alphabetSize) + Math.log10(-Math.log(1 - p)))
}

const LARGE = [[18, 'quintillion'], [15, 'quadrillion'], [12, 'trillion'], [9, 'billion'], [6, 'million'], [3, 'thousand']]

/** 10^x in words: "4.1 billion", "about 10^40". */
export function formatPowerOfTen(log10) {
  if (log10 > 21) return `about 10^${Math.floor(log10)}`
  const value = 10 ** log10
  for (const [exp, word] of LARGE) {
    if (log10 >= exp) {
      const scaled = value / 10 ** exp
      return `${scaled >= 100 ? Math.round(scaled) : Number(scaled.toPrecision(2))} ${word}`
    }
  }
  return String(Math.max(1, Math.round(value)))
}

export const nanoidGenerator = {
  input: false,
  options: [
    {
      key: 'alphabet', label: 'Characters', type: 'select', default: 'urlsafe', wide: true,
      choices: [
        { value: 'urlsafe', label: 'URL-safe: A–Z a–z 0–9 _ - (standard Nano ID)' },
        { value: 'alphanumeric', label: 'Letters and digits: A–Z a–z 0–9' },
        { value: 'lowercase', label: 'Lowercase and digits: a–z 0–9' },
        { value: 'uppercase', label: 'Uppercase and digits: A–Z 0–9' },
        { value: 'readable', label: 'No look-alikes (no 0 O o 1 I l)' },
        { value: 'hex', label: 'Hexadecimal: 0–9 a–f' },
        { value: 'numbers', label: 'Digits only: 0–9' },
        { value: 'custom', label: 'My own characters' },
      ],
    },
    { key: 'custom', label: 'Your characters', type: 'text', default: 'abcdefghjkmnpqrstuvwxyz23456789', help: 'Between 2 and 256 different characters.', show: v => v.alphabet === 'custom' },
    { key: 'size', label: 'Length', type: 'number', default: 21, min: 2, max: 256, step: 1 },
    { key: 'count', label: 'How many', type: 'number', default: 5, min: 1, max: 1000, step: 1 },
    { key: 'prefix', label: 'Prefix (optional)', type: 'text', default: '', placeholder: 'user_' },
  ],
  regenerate: 'Generate new IDs',
  monospace: true,
  output: { label: 'IDs', filename: 'ids.txt' },
  run(_, o) {
    let alphabet = o.alphabet === 'custom' ? String(o.custom || '') : NANOID_ALPHABETS[o.alphabet]
    const unique = [...new Set(Array.from(alphabet))]
    const dropped = Array.from(alphabet).length - unique.length
    alphabet = unique.join('')
    if (unique.length < 2) return { output: '', error: 'Enter at least 2 different characters to build IDs from.' }
    if (unique.length > 256) return { output: '', error: `That is ${formatCount(unique.length)} different characters; the most is 256.` }
    const size = Math.trunc(Number(o.size)) || 21
    const count = Math.trunc(Number(o.count)) || 1
    const ids = Array.from({ length: count }, () => (o.prefix || '') + nanoid(size, alphabet))
    const bits = idEntropyBits(size, unique.length)
    return {
      output: ids.join('\n'),
      note: dropped ? `${plural(dropped, 'repeated character')} ${dropped === 1 ? 'was' : 'were'} removed from your alphabet, so every character stays equally likely.` : '',
      stats: [
        { label: 'Randomness per ID', value: `${Math.round(bits)} bits` },
        { label: 'IDs before a 1% chance of a repeat', value: formatPowerOfTen(log10IdsForCollision(size, unique.length)) },
      ],
    }
  },
}
