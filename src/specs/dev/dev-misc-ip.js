// IPv4 and IPv6 addresses as BigInt: parsing, RFC 5952 formatting, CIDR maths,
// address types, reverse DNS names, range → CIDR conversion and subnet splitting.
// Both families share one code path, parameterised by the address width (32 or
// 128 bits). BigInt avoids the 32-bit shift traps of plain numbers (x << 32 === x).
// DOM-free; the network calculators in dev-misc-network.js build on it.

/** An input problem, with a message that can be shown to the user as is. */
export class IpError extends Error {}

export const BITS = { 4: 32, 6: 128 }
export const MAX_VALUE = { 4: (1n << 32n) - 1n, 6: (1n << 128n) - 1n }

const DEC_PART = /^\d+$/

// ── IPv4 ────────────────────────────────────────────────────────────────────

/**
 * Strict dotted-decimal IPv4: four numbers 0-255. Parts with leading zeros are
 * rejected because some software (inet_aton) reads them as octal.
 */
export function parseIPv4(text) {
  const s = String(text ?? '').trim()
  if (!s) throw new IpError('Enter an IPv4 address, for example 192.168.1.10.')
  const parts = s.split('.')
  if (parts.length !== 4) {
    throw new IpError(`"${s}" is not an IPv4 address: it needs four numbers from 0 to 255 separated by dots, like 192.168.1.10.`)
  }
  let value = 0n
  for (const part of parts) {
    if (part === '') throw new IpError(`"${s}" has an empty part between two dots.`)
    if (!DEC_PART.test(part)) throw new IpError(`"${part}" in "${s}" is not a number from 0 to 255.`)
    if (part.length > 1 && part[0] === '0') {
      throw new IpError(`"${part}" in "${s}" has a leading zero. Some systems read that as an octal number, so write it as ${Number(part)}.`)
    }
    const n = Number(part)
    if (n > 255) throw new IpError(`${part} in "${s}" is larger than 255.`)
    value = (value << 8n) | BigInt(n)
  }
  return value
}

/** The four octets of an IPv4 value, most significant first. */
export function ipv4Octets(value) {
  return [24n, 16n, 8n, 0n].map(shift => Number((value >> shift) & 255n))
}

export function formatIPv4(value) {
  return ipv4Octets(value).join('.')
}

// ── IPv6 ────────────────────────────────────────────────────────────────────

/** The eight 16-bit groups of an IPv6 value, most significant first. */
export function ipv6Groups(value) {
  const groups = []
  for (let i = 7; i >= 0; i--) groups.push(Number((value >> BigInt(i * 16)) & 0xffffn))
  return groups
}

/**
 * Parses an IPv6 address: hex groups, at most one "::", an optional dotted IPv4
 * tail (::ffff:192.0.2.1), optional [brackets] and an optional %zone.
 * Returns { value, zone }.
 */
export function parseIPv6(text) {
  let s = String(text ?? '').trim()
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1)
  let zone = ''
  const pct = s.indexOf('%')
  if (pct !== -1) {
    zone = s.slice(pct + 1)
    s = s.slice(0, pct)
    if (!/^[\w.-]+$/.test(zone)) throw new IpError(`"%${zone}" is not a valid zone (interface) name.`)
  }
  if (!s) throw new IpError('Enter an IPv6 address, for example 2001:db8::1.')
  if (!/^[0-9a-fA-F:.]+$/.test(s)) throw new IpError(`"${s}" has characters that cannot appear in an IPv6 address (only 0-9, a-f, ":" and "." can).`)
  if (!s.includes(':')) throw new IpError(`"${s}" is not an IPv6 address: IPv6 groups are separated by colons.`)
  if (s.includes(':::')) throw new IpError(`"${s}" has three colons in a row.`)
  const doubles = s.split('::').length - 1
  if (doubles > 1) throw new IpError(`"${s}" uses "::" more than once. It may stand for only one run of zero groups.`)

  let tailV4 = null
  if (s.includes('.')) {
    const lastColon = s.lastIndexOf(':')
    const v4 = s.slice(lastColon + 1)
    try {
      tailV4 = parseIPv4(v4)
    } catch {
      throw new IpError(`"${s}" has a dotted part that is not a valid IPv4 address. An IPv4 address may only end an IPv6 address, as in ::ffff:192.0.2.1.`)
    }
    s = `${s.slice(0, lastColon + 1)}0:0`
  }

  let head = []
  let tail = []
  if (doubles === 1) {
    const [h, t] = s.split('::')
    head = h ? h.split(':') : []
    tail = t ? t.split(':') : []
  } else {
    head = s.split(':')
  }
  const groups = [...head, ...tail]
  for (const g of groups) {
    if (g === '') throw new IpError(`"${text}" starts or ends with a single ":" or has an empty group.`)
    if (g.length > 4) throw new IpError(`"${g}" has more than four hex digits; each IPv6 group is at most ffff.`)
  }
  if (doubles === 1 && groups.length > 7) throw new IpError(`"${text}" has too many groups: with "::" there can be at most seven others.`)
  if (doubles === 0 && groups.length !== 8) {
    throw new IpError(groups.length > 8
      ? `"${text}" has more than eight groups.`
      : `"${text}" has only ${groups.length} groups. An IPv6 address has eight; write "::" for a run of zero groups.`)
  }
  const all = doubles === 1 ? [...head, ...Array(8 - groups.length).fill('0'), ...tail] : head
  let value = 0n
  for (const g of all) value = (value << 16n) | BigInt(parseInt(g, 16))
  if (tailV4 !== null) value |= tailV4
  return { value, zone }
}

/** ::ffff:0:0/96 (IPv4-mapped) or ::ffff:0:0:0/96 (IPv4-translated): shown with a dotted IPv4 tail. */
export function hasDottedTail(value) {
  const high = value >> 32n
  return high === 0xffffn || high === 0xffff0000n
}

/**
 * RFC 5952 text: lowercase, no leading zeros, the longest run of two or more
 * zero groups as "::" (the first one on a tie). IPv4-mapped and IPv4-translated
 * addresses end in dotted IPv4 unless mixed is false.
 * expanded: all eight groups with four digits each.
 */
export function formatIPv6(value, { expanded = false, mixed } = {}) {
  const groups = ipv6Groups(value)
  if (expanded) return groups.map(g => g.toString(16).padStart(4, '0')).join(':')
  const dotted = mixed ?? hasDottedTail(value)
  const count = dotted ? 6 : 8
  let bestStart = -1
  let bestLength = 0
  for (let i = 0; i < count;) {
    if (groups[i] !== 0) { i++; continue }
    let j = i
    while (j < count && groups[j] === 0) j++
    if (j - i > bestLength) { bestStart = i; bestLength = j - i }
    i = j
  }
  const hex = groups.slice(0, count).map(g => g.toString(16))
  let text = bestLength >= 2
    ? `${hex.slice(0, bestStart).join(':')}::${hex.slice(bestStart + bestLength).join(':')}`
    : hex.join(':')
  if (dotted) text = text.endsWith(':') ? `${text}${formatIPv4(value & 0xffffffffn)}` : `${text}:${formatIPv4(value & 0xffffffffn)}`
  return text
}

// ── Either family ───────────────────────────────────────────────────────────

/** Parses IPv4 or IPv6 (anything with a colon is IPv6). Returns { version, value, zone }. */
export function parseAddress(text) {
  const s = String(text ?? '').trim()
  if (!s) throw new IpError('Enter an IP address.')
  if (s.includes(':') || s.startsWith('[')) {
    const { value, zone } = parseIPv6(s)
    return { version: 6, value, zone }
  }
  return { version: 4, value: parseIPv4(s), zone: '' }
}

export function formatAddress(version, value, options) {
  return version === 4 ? formatIPv4(value) : formatIPv6(value, options)
}

/** Netmask with `prefix` leading one bits. */
export function prefixMask(prefix, bits) {
  if (prefix <= 0) return 0n
  return ((1n << BigInt(prefix)) - 1n) << BigInt(bits - prefix)
}

/** The host part of a mask (wildcard mask). */
export function hostMask(prefix, bits) {
  return (1n << BigInt(bits - prefix)) - 1n
}

export function networkOf(value, prefix, bits) {
  return value & prefixMask(prefix, bits)
}

export function lastOf(value, prefix, bits) {
  return networkOf(value, prefix, bits) | hostMask(prefix, bits)
}

/** Number of addresses in a block. */
export function blockSize(prefix, bits) {
  return 1n << BigInt(bits - prefix)
}

/** Prefix length of a contiguous netmask, or null when the mask has gaps. */
export function maskToPrefix(mask, bits) {
  let prefix = 0
  while (prefix < bits && ((mask >> BigInt(bits - 1 - prefix)) & 1n) === 1n) prefix++
  return prefixMask(prefix, bits) === mask ? prefix : null
}

/**
 * Usable hosts in an IPv4 block: total − 2 (network and broadcast), except /31
 * (2, RFC 3021 point-to-point) and /32 (1). IPv6 has no broadcast: every address counts.
 */
export function usableHosts(prefix, bits) {
  const total = blockSize(prefix, bits)
  if (bits === 128) return total
  if (prefix === 32) return 1n
  if (prefix === 31) return 2n
  return total - 2n
}

/** First and last usable IPv4 host of a block (same rules as usableHosts). */
export function hostRange(network, prefix) {
  const last = lastOf(network, prefix, 32)
  if (prefix >= 31) return { first: network, last }
  return { first: network + 1n, last: last - 1n }
}

function parsePrefixNumber(text, bits) {
  if (!/^\d{1,3}$/.test(text)) return null
  const n = Number(text)
  return n <= bits ? n : null
}

function parseMaskPart(text, version, bits) {
  const s = text.trim()
  const asNumber = parsePrefixNumber(s, bits)
  if (asNumber !== null) return asNumber
  if (/^\d+$/.test(s)) throw new IpError(`/${s} is not a valid prefix length: use 0 to ${bits}.`)
  if (version === 4 && s.includes('.')) {
    const mask = parseIPv4(s)
    const prefix = maskToPrefix(mask, 32)
    if (prefix !== null) return prefix
    const inverse = maskToPrefix(~mask & MAX_VALUE[4], 32)
    if (inverse !== null) {
      throw new IpError(`${s} is not a subnet mask. It looks like a wildcard (inverse) mask; the matching subnet mask is ${formatIPv4(prefixMask(inverse, 32))} (/${inverse}).`)
    }
    throw new IpError(`${s} is not a valid subnet mask: its one bits must all come before its zero bits.`)
  }
  throw new IpError(`"${s}" is not a prefix length. Use a number from 0 to ${bits}${version === 4 ? ' or a mask like 255.255.255.0' : ''}.`)
}

/** True when the text already names a prefix or mask ("10.0.0.0/8", "10.0.0.1 255.0.0.0"). */
export function hasPrefix(text) {
  const s = String(text ?? '').trim()
  return s.includes('/') || /\S\s+\S/.test(s)
}

/**
 * Parses "address/prefix", "address/mask", "address mask" or a bare address.
 * Returns { version, value, prefix, hadPrefix, zone, bits, network, last }.
 * defaultPrefix: { 4, 6 } used when there is no prefix (null: prefix required).
 */
export function parseCidr(text, { defaultPrefix = { 4: 32, 6: 128 } } = {}) {
  const s = String(text ?? '').trim()
  if (!s) throw new IpError('Enter an IP address or network, for example 192.168.1.0/24.')
  let addressText = s
  let maskText = null
  const slash = s.indexOf('/')
  if (slash !== -1) {
    addressText = s.slice(0, slash).trim()
    maskText = s.slice(slash + 1).trim()
    if (!maskText) throw new IpError(`"${s}" ends with "/" but has no prefix length after it.`)
    if (maskText.includes('/')) throw new IpError(`"${s}" has more than one "/".`)
  } else {
    const parts = s.split(/\s+/)
    if (parts.length === 2) [addressText, maskText] = parts
    else if (parts.length > 2) throw new IpError(`"${s}" has too many parts. Write an address with an optional /prefix, like 10.0.0.1/8.`)
  }
  const { version, value, zone } = parseAddress(addressText)
  const bits = BITS[version]
  let prefix
  if (maskText !== null) prefix = parseMaskPart(maskText, version, bits)
  else {
    prefix = defaultPrefix?.[version]
    if (prefix === undefined || prefix === null || prefix === '') {
      throw new IpError(`Add a prefix length to ${addressText}, for example ${version === 4 ? `${addressText}/24` : `${addressText}/64`}.`)
    }
    prefix = Number(prefix)
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) throw new IpError(`The prefix length must be a whole number from 0 to ${bits}.`)
  }
  const network = networkOf(value, prefix, bits)
  return { version, value, prefix, hadPrefix: maskText !== null, zone, bits, network, last: network | hostMask(prefix, bits) }
}

// ── Display helpers ─────────────────────────────────────────────────────────

/** "18,446,744,073,709,551,616" for a BigInt (or number). */
export function groupDigits(n) {
  const s = BigInt(n).toString()
  const negative = s.startsWith('-')
  const digits = negative ? s.slice(1) : s
  return (negative ? '-' : '') + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** "256", or "18,446,744,073,709,551,616 (2^64)" for big powers of two. */
export function countLabel(n) {
  const value = BigInt(n)
  const isPower = value > 0n && (value & (value - 1n)) === 0n
  if (isPower && value >= 1n << 20n) return `${groupDigits(value)} (2^${value.toString(2).length - 1})`
  return groupDigits(value)
}

/** Dotted binary for IPv4 (11000000.10101000.00000001.00001010); 8 colon-separated 16-bit groups for IPv6. */
export function toBinary(version, value) {
  if (version === 4) return ipv4Octets(value).map(o => o.toString(2).padStart(8, '0')).join('.')
  return ipv6Groups(value).map(g => g.toString(2).padStart(16, '0')).join(':')
}

/**
 * Binary with a "|" between the network and host bits. On a group boundary the
 * "|" takes the place of the separator: 11000000.10101000.00000001|00001010.
 */
export function toBinaryWithPrefix(version, value, prefix) {
  const plain = toBinary(version, value)
  if (prefix <= 0 || prefix >= BITS[version]) return plain
  const group = version === 4 ? 8 : 16
  // Position just after the last network bit, counting the separators inside the network part.
  const at = prefix + Math.floor((prefix - 1) / group)
  if (prefix % group === 0) return `${plain.slice(0, at)}|${plain.slice(at + 1)}`
  return `${plain.slice(0, at)}|${plain.slice(at)}`
}

/** Upper-case hex with 0x: 0xC0A8010A (IPv4) or 0x20010DB8… (IPv6, 32 digits). */
export function toHex(version, value) {
  return `0x${value.toString(16).toUpperCase().padStart(version === 4 ? 8 : 32, '0')}`
}

// ── Reverse DNS ─────────────────────────────────────────────────────────────

/** PTR name: 10.1.168.192.in-addr.arpa or the nibble form under ip6.arpa. */
export function reverseName(version, value) {
  if (version === 4) return `${ipv4Octets(value).reverse().join('.')}.in-addr.arpa`
  return `${value.toString(16).padStart(32, '0').split('').reverse().join('.')}.ip6.arpa`
}

/**
 * The reverse zone that holds a network: whole octets (IPv4) or nibbles (IPv6)
 * covered by the prefix. exact is false when the prefix is not on that boundary.
 */
export function reverseZone(version, network, prefix) {
  if (version === 4) {
    const count = Math.floor(prefix / 8)
    const octets = ipv4Octets(network).slice(0, count).reverse()
    return { zone: [...octets, 'in-addr.arpa'].join('.'), exact: prefix % 8 === 0 }
  }
  const count = Math.floor(prefix / 4)
  const nibbles = network.toString(16).padStart(32, '0').slice(0, count).split('').reverse()
  return { zone: [...nibbles, 'ip6.arpa'].join('.'), exact: prefix % 4 === 0 }
}

// ── Address types ───────────────────────────────────────────────────────────

function table(version, rows) {
  return rows.map(([cidr, label, extra = {}]) => {
    const [address, prefix] = cidr.split('/')
    const value = version === 4 ? parseIPv4(address) : parseIPv6(address).value
    return { value, prefix: Number(prefix), label, ...extra }
  })
}

// IANA special-purpose registries (wording is ours). The most specific match wins.
const V4_TYPES = table(4, [
  ['0.0.0.0/8', '"This network" (RFC 1122)', { global: false }],
  ['0.0.0.0/32', 'Unspecified address', { global: false }],
  ['10.0.0.0/8', 'Private network (RFC 1918)', { global: false }],
  ['100.64.0.0/10', 'Shared address space for carrier-grade NAT (RFC 6598)', { global: false }],
  ['127.0.0.0/8', 'Loopback', { global: false }],
  ['169.254.0.0/16', 'Link-local (automatic private addressing)', { global: false }],
  ['172.16.0.0/12', 'Private network (RFC 1918)', { global: false }],
  ['192.0.0.0/24', 'IETF protocol assignments', { global: false }],
  ['192.0.2.0/24', 'Documentation (TEST-NET-1, RFC 5737)', { global: false }],
  ['192.88.99.0/24', 'Former 6to4 relay anycast (deprecated)', { global: false }],
  ['192.168.0.0/16', 'Private network (RFC 1918)', { global: false }],
  ['198.18.0.0/15', 'Benchmarking (RFC 2544)', { global: false }],
  ['198.51.100.0/24', 'Documentation (TEST-NET-2, RFC 5737)', { global: false }],
  ['203.0.113.0/24', 'Documentation (TEST-NET-3, RFC 5737)', { global: false }],
  ['224.0.0.0/4', 'Multicast', { global: false }],
  ['240.0.0.0/4', 'Reserved for future use', { global: false }],
  ['255.255.255.255/32', 'Limited broadcast', { global: false }],
])

const V6_TYPES = table(6, [
  ['::/128', 'Unspecified address', { global: false }],
  ['::1/128', 'Loopback', { global: false }],
  ['::/96', 'IPv4-compatible (deprecated)', { global: false, embedded: 'low32' }],
  ['::ffff:0:0/96', 'IPv4-mapped', { global: false, embedded: 'low32' }],
  ['::ffff:0:0:0/96', 'IPv4-translated (SIIT)', { global: false, embedded: 'low32' }],
  ['64:ff9b::/96', 'IPv4/IPv6 translation (NAT64, RFC 6052)', { global: true, embedded: 'low32' }],
  ['64:ff9b:1::/48', 'Local-use IPv4/IPv6 translation (RFC 8215)', { global: false }],
  ['100::/64', 'Discard-only prefix (RFC 6666)', { global: false }],
  ['2000::/3', 'Global unicast', { global: true }],
  ['2001::/23', 'IETF protocol assignments', { global: false }],
  ['2001::/32', 'Teredo tunnelling (RFC 4380)', { global: true, embedded: 'teredo' }],
  ['2001:2::/48', 'Benchmarking (RFC 5180)', { global: false }],
  ['2001:20::/28', 'ORCHIDv2 (RFC 7343)', { global: true }],
  ['2001:db8::/32', 'Documentation (RFC 3849)', { global: false }],
  ['2002::/16', '6to4 (RFC 3056)', { global: true, embedded: '6to4' }],
  ['3fff::/20', 'Documentation (RFC 9637)', { global: false }],
  ['fc00::/7', 'Unique local address (RFC 4193)', { global: false }],
  ['fe80::/10', 'Link-local unicast', { global: false }],
  ['fec0::/10', 'Site-local (deprecated)', { global: false }],
  ['ff00::/8', 'Multicast', { global: false }],
])

function bestMatch(rows, value, bits) {
  let best = null
  for (const row of rows) {
    if (networkOf(value, row.prefix, bits) === row.value && (!best || row.prefix > best.prefix)) best = row
  }
  return best
}

const MULTICAST_SCOPES = {
  1: 'interface-local', 2: 'link-local', 3: 'realm-local', 4: 'admin-local', 5: 'site-local', 8: 'organization-local', 14: 'global',
}

/**
 * What kind of address this is: { label, global, cidr, embeddedIPv4?, scope? }.
 * global is false for private, loopback, link-local, documentation and other
 * special-purpose ranges.
 */
export function addressType(version, value) {
  const bits = BITS[version]
  const match = bestMatch(version === 4 ? V4_TYPES : V6_TYPES, value, bits)
  if (!match) {
    return version === 4
      ? { label: 'Public (globally routable)', global: true, cidr: '' }
      : { label: 'Reserved by the IETF', global: false, cidr: '' }
  }
  const out = { label: match.label, global: match.global, cidr: `${formatAddress(version, match.value)}/${match.prefix}` }
  if (version === 6) {
    if (match.embedded === 'low32' && value > 1n) out.embeddedIPv4 = formatIPv4(value & 0xffffffffn)
    if (match.embedded === '6to4') out.embeddedIPv4 = formatIPv4((value >> 80n) & 0xffffffffn)
    if (match.embedded === 'teredo') {
      out.teredo = {
        server: formatIPv4((value >> 64n) & 0xffffffffn),
        client: formatIPv4(~value & 0xffffffffn),
        port: Number((~value >> 32n) & 0xffffn),
      }
      out.embeddedIPv4 = out.teredo.client
    }
    if (match.label === 'Multicast') {
      const scope = Number((value >> 112n) & 0xfn)
      out.scope = MULTICAST_SCOPES[scope] || `scope ${scope.toString(16)}`
    }
  }
  return out
}

/** Historical IPv4 class from the first octet (classful addressing, obsolete since CIDR). */
export function ipv4Class(value) {
  const first = Number((value >> 24n) & 255n)
  if (first < 128) return { name: 'A', range: '0.0.0.0 – 127.255.255.255', defaultPrefix: 8 }
  if (first < 192) return { name: 'B', range: '128.0.0.0 – 191.255.255.255', defaultPrefix: 16 }
  if (first < 224) return { name: 'C', range: '192.0.0.0 – 223.255.255.255', defaultPrefix: 24 }
  if (first < 240) return { name: 'D (multicast)', range: '224.0.0.0 – 239.255.255.255', defaultPrefix: null }
  return { name: 'E (reserved)', range: '240.0.0.0 – 255.255.255.255', defaultPrefix: null }
}

/** MAC address recovered from a modified EUI-64 interface identifier (…ff:fe…), or null. */
export function macFromEui64(value) {
  const iid = value & 0xffffffffffffffffn
  if (((iid >> 24n) & 0xffffn) !== 0xfffen) return null
  const bytes = []
  for (let i = 7; i >= 0; i--) bytes.push(Number((iid >> BigInt(i * 8)) & 0xffn))
  const mac = [bytes[0] ^ 0x02, bytes[1], bytes[2], bytes[5], bytes[6], bytes[7]]
  return mac.map(b => b.toString(16).padStart(2, '0')).join(':')
}

// ── Ranges and splitting ────────────────────────────────────────────────────

/** Number of trailing zero bits (bits for zero). */
function trailingZeros(value, bits) {
  if (value === 0n) return bits
  let count = 0
  let v = value
  while ((v & 1n) === 0n) { v >>= 1n; count++ }
  return count
}

/**
 * The smallest list of CIDR blocks that covers start..end exactly (start <= end).
 * Each step takes the largest aligned block that starts at the cursor and fits.
 */
export function rangeToCidrs(start, end, bits) {
  if (start > end) throw new IpError('The start address must not be after the end address.')
  const blocks = []
  let cursor = start
  while (cursor <= end) {
    let hostBits = trailingZeros(cursor, bits)
    while (hostBits > 0 && cursor + (1n << BigInt(hostBits)) - 1n > end) hostBits--
    blocks.push({ value: cursor, prefix: bits - hostBits })
    cursor += 1n << BigInt(hostBits)
  }
  return blocks
}

/** Sorts ranges and joins the ones that overlap or touch. ranges: [{ start, end }] of one family. */
export function mergeRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
  const out = []
  for (const r of sorted) {
    const prev = out[out.length - 1]
    if (prev && r.start <= prev.end + 1n) {
      if (r.end > prev.end) prev.end = r.end
    } else out.push({ start: r.start, end: r.end })
  }
  return out
}

/**
 * Equal subnets of a network. Returns { total (BigInt), subnets: the first
 * `limit` as [{ value, prefix }] }. newPrefix must be from prefix to bits.
 */
export function splitNetwork(network, prefix, newPrefix, bits, limit = 512) {
  if (newPrefix < prefix || newPrefix > bits) throw new IpError(`The new prefix must be from /${prefix} to /${bits}.`)
  const total = 1n << BigInt(newPrefix - prefix)
  const step = blockSize(newPrefix, bits)
  const subnets = []
  const shown = total < BigInt(limit) ? Number(total) : limit
  for (let i = 0; i < shown; i++) subnets.push({ value: network + BigInt(i) * step, prefix: newPrefix })
  return { total, subnets }
}

/** Smallest IPv4 prefix whose block has at least `hosts` usable hosts (RFC 3021 /31 for 2 when p2p). */
export function prefixForHosts(hosts, { bits = 32, p2p = false } = {}) {
  const need = BigInt(hosts)
  if (need < 1n) throw new IpError('Each subnet needs at least one host.')
  if (bits === 128) {
    let hostBits = 0
    while ((1n << BigInt(hostBits)) < need) hostBits++
    return 128 - hostBits
  }
  if (p2p && need <= 2n) return need === 1n ? 32 : 31
  let hostBits = 2
  while ((1n << BigInt(hostBits)) - 2n < need) hostBits++
  if (hostBits > 32) throw new IpError(`${groupDigits(need)} hosts do not fit in any IPv4 network.`)
  return 32 - hostBits
}

/**
 * Variable-length subnetting (IPv4): gives each request the smallest block that
 * holds its hosts, largest first, packed from the start of the network.
 * needs: [{ name, hosts }]. Returns { allocations: [{ name, hosts, value, prefix }], used, free: [{ value, prefix }] }.
 */
export function allocateVlsm(network, prefix, needs, { p2p = false } = {}) {
  const sized = needs.map((need, index) => ({ ...need, index, prefix: prefixForHosts(need.hosts, { p2p }) }))
  sized.sort((a, b) => a.prefix - b.prefix || a.index - b.index)
  const total = blockSize(prefix, 32)
  const required = sized.reduce((sum, s) => sum + blockSize(s.prefix, 32), 0n)
  if (required > total) {
    throw new IpError(`These subnets need ${groupDigits(required)} addresses, but /${prefix} has only ${groupDigits(total)}. Use a bigger network or fewer hosts.`)
  }
  let cursor = network
  const allocations = sized.map(s => {
    const out = { name: s.name, hosts: s.hosts, value: cursor, prefix: s.prefix }
    cursor += blockSize(s.prefix, 32)
    return out
  })
  const end = network + total - 1n
  const free = cursor <= end ? rangeToCidrs(cursor, end, 32) : []
  return { allocations, used: required, free }
}
