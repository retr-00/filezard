// SHA-256 checksums of files (FileTool spec).
// Files up to NATIVE_LIMIT are hashed with crypto.subtle.digest in one go, which
// reads the whole file into memory. Web Crypto cannot hash in pieces, so larger
// files are read in 4 MiB slices and fed to the streaming SHA-256 below: memory
// use stays small whatever the size, and progress can be shown.
import { formatBytes } from '../util.js'
import { toHex, fromBase64 } from './encoding.js'

export const NATIVE_LIMIT = 128 * 1024 * 1024
export const SLICE_SIZE = 4 * 1024 * 1024

// First 32 bits of the fractional parts of the cube roots of the first 64 primes (FIPS 180-4).
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])
// First 32 bits of the fractional parts of the square roots of the first 8 primes.
const INITIAL = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]

function compress(H, W, data, offset) {
  for (let t = 0; t < 16; t++) {
    const j = offset + t * 4
    W[t] = (data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]
  }
  for (let t = 16; t < 64; t++) {
    const a = W[t - 15]
    const b = W[t - 2]
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10)
    W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0
  }
  let a = H[0]; let b = H[1]; let c = H[2]; let d = H[3]
  let e = H[4]; let f = H[5]; let g = H[6]; let h = H[7]
  for (let t = 0; t < 64; t++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
    const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[t] + W[t]) | 0
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
    const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0
    h = g; g = f; f = e; e = (d + t1) | 0
    d = c; c = b; b = a; a = (t1 + t2) | 0
  }
  H[0] += a; H[1] += b; H[2] += c; H[3] += d
  H[4] += e; H[5] += f; H[6] += g; H[7] += h
}

/** A streaming SHA-256: update(bytes) as often as needed, then digest() once. */
export function createSha256() {
  const H = new Uint32Array(INITIAL)
  const W = new Int32Array(64)
  const block = new Uint8Array(64)
  let used = 0
  let total = 0
  return {
    update(data) {
      let i = 0
      total += data.length
      if (used) {
        const take = Math.min(64 - used, data.length)
        block.set(data.subarray(0, take), used)
        used += take
        i = take
        if (used < 64) return this
        compress(H, W, block, 0)
        used = 0
      }
      for (; i + 64 <= data.length; i += 64) compress(H, W, data, i)
      if (i < data.length) {
        block.set(data.subarray(i), 0)
        used = data.length - i
      }
      return this
    },
    digest() {
      const bits = total * 8
      block.fill(0, used)
      block[used] = 0x80
      if (used >= 56) {
        compress(H, W, block, 0)
        block.fill(0)
      }
      const view = new DataView(block.buffer)
      view.setUint32(56, Math.floor(bits / 2 ** 32))
      view.setUint32(60, bits % 2 ** 32)
      compress(H, W, block, 0)
      const out = new Uint8Array(32)
      const outView = new DataView(out.buffer)
      for (let k = 0; k < 8; k++) outView.setUint32(k * 4, H[k])
      return out
    },
  }
}

/** Hex SHA-256 of a Blob or File. progress(fraction) is called as it goes. */
export async function sha256OfBlob(blob, { progress, nativeLimit = NATIVE_LIMIT, sliceSize = SLICE_SIZE } = {}) {
  if (blob.size <= nativeLimit) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    progress?.(1)
    return toHex(new Uint8Array(digest))
  }
  const hash = createSha256()
  for (let offset = 0; offset < blob.size; offset += sliceSize) {
    const piece = new Uint8Array(await blob.slice(offset, offset + sliceSize).arrayBuffer())
    hash.update(piece)
    progress?.(Math.min(1, (offset + piece.length) / blob.size))
  }
  return toHex(hash.digest())
}

/**
 * Checksums a person pasted: a bare 64-digit hex value (spaces and colons
 * allowed), sha256sum lines ("hash  name"), BSD lines ("SHA256 (name) = hash")
 * or a "sha256-…" Subresource Integrity value. Returns [{ hash, name }].
 */
export function parseChecksums(text) {
  const found = []
  for (const raw of String(text || '').split(/\r\n|\r|\n/)) {
    const line = raw.trim()
    if (!line) continue
    let m = line.match(/^SHA-?256\s*\((.+)\)\s*=\s*([0-9a-f]{64})$/i)
    if (m) { found.push({ hash: m[2].toLowerCase(), name: m[1] }); continue }
    m = line.match(/^([0-9a-f]{64})\s+\*?(.+)$/i)
    if (m) { found.push({ hash: m[1].toLowerCase(), name: m[2].trim() }); continue }
    m = line.match(/sha256-([A-Za-z0-9+/]{43}=?)/)
    if (m) { found.push({ hash: toHex(fromBase64(m[1])), name: '' }); continue }
    const bare = line.replace(/[\s:]/g, '')
    if (/^[0-9a-f]{64}$/i.test(bare)) found.push({ hash: bare.toLowerCase(), name: '' })
  }
  return found
}

/** The expected hash for a file name: a line naming it, or the only checksum given. */
export function expectedFor(name, checksums) {
  const base = String(name).split(/[\\/]/).pop()
  const named = checksums.find(c => c.name && c.name.split(/[\\/]/).pop() === base)
  if (named) return named.hash
  return checksums.length === 1 && !checksums[0].name ? checksums[0].hash : null
}

// Hashes are remembered per File, so typing an expected checksum does not hash the files again.
const cache = new WeakMap()

export const fileSha256 = {
  accept: '*/*',
  multiple: true,
  auto: true,
  monospace: true,
  dropLabel: 'Drop files to get their SHA-256 checksums',
  options: [
    {
      key: 'expected', label: 'Expected checksum (optional)', type: 'textarea', rows: 2, default: '', wide: true,
      placeholder: 'Paste the SHA-256 from the download page to check the file',
      help: 'A 64-character hex value, or lines from a SHA256SUMS file to check several files at once.',
    },
  ],
  async run(files, options, { progress } = {}) {
    if (!files.length) return { error: 'Add at least one file.' }
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
    let doneBytes = 0
    const hashes = []
    for (const file of files) {
      if (!cache.has(file)) {
        const before = doneBytes
        cache.set(file, sha256OfBlob(file, {
          progress: f => progress?.(totalBytes ? (before + f * file.size) / totalBytes : 1, `Hashing ${file.name}`),
        }))
      }
      try {
        hashes.push(await cache.get(file))
      } catch (e) {
        cache.delete(file)
        return { error: `${file.name} could not be read. It may have been moved or deleted.` }
      }
      doneBytes += file.size
    }

    const wanted = String(options.expected || '').trim()
    const checksums = parseChecksums(wanted)
    // One checksum without a file name and several files: find the file it belongs to.
    const lookup = checksums.length === 1 && !checksums[0].name && files.length > 1 ? checksums[0].hash : null
    const checks = files.map(f => (lookup ? null : expectedFor(f.name, checksums)))
    const verdicts = hashes.map((hash, i) => (checks[i] === null ? null : checks[i] === hash))
    const checking = Boolean(lookup) || verdicts.some(v => v !== null)
    const rows = files.map((f, i) => {
      const row = [f.name, formatBytes(f.size), hashes[i]]
      if (lookup) row.push(hashes[i] === lookup ? 'Matches' : '—')
      else if (checking) row.push(verdicts[i] === null ? 'Not checked' : verdicts[i] ? 'Matches' : 'Different')
      return row
    })
    const text = `${files.map((f, i) => `${hashes[i]}  ${f.name}`).join('\n')}\n`
    const result = {
      table: { columns: checking ? ['File', 'Size', 'SHA-256', 'Check'] : ['File', 'Size', 'SHA-256'], rows },
      text,
      textLabel: 'Checksums (sha256sum format)',
      outputs: [{ name: files.length === 1 ? `${files[0].name}.sha256` : 'SHA256SUMS', data: text, type: 'text/plain' }],
      stats: [
        { label: 'Files', value: String(files.length) },
        { label: 'Total size', value: formatBytes(totalBytes) },
      ],
    }
    if (wanted && !checksums.length) {
      result.note = 'The expected checksum was not recognised. Paste the 64-character SHA-256 value (letters a–f and digits).'
    } else if (lookup) {
      const matched = files.filter((_, i) => hashes[i] === lookup).map(f => f.name)
      result.stats.push({ label: 'Check', value: matched.length ? 'Matches' : 'No match' })
      if (matched.length) result.note = `The checksum matches ${matched.join(', ')}.`
      else result.error = 'None of these files match the checksum. A file you expected to match may be incomplete, damaged or changed.'
    } else if (wanted && !checking) {
      result.note = 'None of the pasted checksums names these files, so nothing was compared.'
    } else if (checking) {
      const bad = verdicts.filter(v => v === false).length
      result.stats.push({ label: 'Check', value: bad ? 'Different' : 'Matches' })
      if (bad && files.length === 1) {
        result.error = 'The checksum is different: this file is not the one the checksum was made from. It may be incomplete, damaged or changed.'
      } else if (bad) {
        result.error = `${bad} of ${files.length} files ${bad === 1 ? 'does not match its' : 'do not match their'} checksum. A file that does not match may be incomplete, damaged or changed.`
      } else {
        result.note = files.length === 1
          ? 'The checksum matches: the file is identical to the one the checksum was made from.'
          : 'Every checked file matches its checksum.'
      }
    }
    return result
  },
}
