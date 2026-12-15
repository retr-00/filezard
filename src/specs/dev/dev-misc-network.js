// Network calculators: subnet / CIDR (IPv4 and IPv6), IPv6, subnet splitter
// (equal splits and VLSM), IP range → CIDR, and an IPv4 format converter.
// The address maths lives in dev-misc-ip.js; this module turns it into specs.
import {
  IpError, BITS, MAX_VALUE, parseIPv4, parseIPv6, parseAddress, parseCidr, hasPrefix, formatIPv4, formatIPv6, formatAddress,
  ipv4Octets, ipv6Groups, prefixMask, hostMask, blockSize, usableHosts, hostRange, groupDigits, countLabel, toBinary,
  toBinaryWithPrefix, toHex, reverseName, reverseZone, addressType, ipv4Class, macFromEui64, rangeToCidrs, mergeRanges,
  splitNetwork, prefixForHosts, allocateVlsm,
} from './dev-misc-ip.js'

const ROW_LIMIT = 512
const BLOCK_LIMIT = 20000
const TABLE_LIMIT = 2000
const LINE_LIMIT = 10000

/** Runs a calculator and turns input problems (IpError) into { error }. */
function guarded(compute) {
  return values => {
    try {
      return compute(values)
    } catch (e) {
      if (e instanceof IpError) return { error: e.message }
      return { error: 'This input could not be calculated. Check it and try again.' }
    }
  }
}

const text = value => String(value ?? '').trim()

function plural(count, word, many = `${word}s`) {
  return `${groupDigits(count)} ${BigInt(count) === 1n ? word : many}`
}

// ── Reports shared by the subnet and IPv6 calculators ───────────────────────

const V4_MASK_CHOICES = Array.from({ length: 33 }, (_, p) => ({
  value: p,
  label: `/${p} · ${formatIPv4(prefixMask(p, 32))} · ${plural(usableHosts(p, 32), 'host')}`,
}))

/** Results, table and note for an IPv4 address in a network (parseCidr output). */
export function ipv4Report({ value, prefix, network, last }) {
  const { first, last: lastHost } = hostRange(network, prefix)
  const type = addressType(4, value)
  const cls = ipv4Class(value)
  const broadcast = prefix === 32 ? 'None (single address)' : prefix === 31 ? 'None (/31 point-to-point link)' : formatIPv4(last)
  const results = [
    { label: 'Network', value: `${formatIPv4(network)}/${prefix}`, primary: true },
    prefix === 32
      ? { label: 'Host', value: formatIPv4(value), primary: true }
      : { label: 'Usable host range', value: `${formatIPv4(first)} – ${formatIPv4(lastHost)}`, primary: true },
    { label: 'Usable hosts', value: groupDigits(usableHosts(prefix, 32)), primary: true },
    // Addresses, masks and names get copy buttons; counts and descriptions do not.
    { label: 'Address', value: formatIPv4(value), copy: true },
    { label: 'Network address', value: formatIPv4(network), copy: true },
    { label: 'Broadcast address', value: broadcast, copy: prefix < 31 },
    { label: 'First usable host', value: formatIPv4(first), copy: true },
    { label: 'Last usable host', value: formatIPv4(lastHost), copy: true },
    { label: 'Total addresses', value: countLabel(blockSize(prefix, 32)) },
    { label: 'Subnet mask', value: formatIPv4(prefixMask(prefix, 32)), copy: true },
    { label: 'Wildcard mask', value: formatIPv4(hostMask(prefix, 32)), copy: true },
    { label: 'Prefix length', value: `/${prefix}` },
    { label: 'Address type', value: type.label },
    { label: 'Address class (historical)', value: `${cls.name}, ${cls.range}` },
    { label: 'Address in hex', value: toHex(4, value), copy: true },
    { label: 'Address as a number', value: value.toString(), copy: true },
    { label: 'Reverse DNS name', value: reverseName(4, value), copy: true },
    { label: 'IPv4-mapped IPv6', value: formatIPv6((0xffffn << 32n) | value), copy: true },
  ]
  const table = {
    columns: ['', 'Dotted', 'Binary (network | host)'],
    rows: [
      ['Address', formatIPv4(value), toBinaryWithPrefix(4, value, prefix)],
      ['Subnet mask', formatIPv4(prefixMask(prefix, 32)), toBinaryWithPrefix(4, prefixMask(prefix, 32), prefix)],
      ['Network', formatIPv4(network), toBinaryWithPrefix(4, network, prefix)],
      [prefix >= 31 ? 'Last address' : 'Broadcast', formatIPv4(last), toBinaryWithPrefix(4, last, prefix)],
    ],
  }
  const notes = []
  if (prefix === 31) notes.push('A /31 has no network or broadcast address: both addresses are usable on a point-to-point link (RFC 3021).')
  if (prefix === 32) notes.push('A /32 is a single address, as used for loopback interfaces and host routes.')
  if (type.label === 'Multicast') notes.push('Multicast addresses name a group of receivers rather than one host, so host counts do not really apply.')
  else if (!type.global) notes.push(`${formatIPv4(value)} is in ${type.cidr} (${type.label.replace(/ \(.*\)$/, '').toLowerCase()}), which is not routed on the public internet.`)
  return { results, table, note: notes.join(' ') || undefined }
}

/** Results, table and note for an IPv6 address in a network (parseCidr output). */
export function ipv6Report({ value, prefix, network, last, zone }) {
  const type = addressType(6, value)
  const iid = value & 0xffffffffffffffffn
  const mac = macFromEui64(value)
  const reverse = reverseZone(6, network, prefix)
  const results = [
    { label: 'Address (shortest form)', value: `${formatIPv6(value)}${zone ? `%${zone}` : ''}`, primary: true },
    { label: 'Network', value: `${formatIPv6(network)}/${prefix}`, primary: true },
    { label: 'Expanded address', value: formatIPv6(value, { expanded: true }), primary: true },
    { label: 'Addresses in the network', value: countLabel(blockSize(prefix, 128)) },
    prefix <= 64 ? { label: '/64 subnets in the network', value: countLabel(1n << BigInt(64 - prefix)) } : null,
    // Addresses, identifiers and names get copy buttons; counts and descriptions do not.
    { label: 'First address', value: formatIPv6(network), copy: true },
    { label: 'Last address', value: formatIPv6(last), copy: true },
    { label: 'Network (expanded)', value: formatIPv6(network, { expanded: true }), copy: true },
    { label: 'Prefix length', value: `/${prefix}` },
    { label: 'Address type', value: type.scope ? `${type.label} (${type.scope} scope)` : type.label },
    type.embeddedIPv4 ? { label: type.teredo ? 'Teredo client IPv4' : 'Embedded IPv4', value: type.embeddedIPv4, copy: true } : null,
    type.embeddedIPv4 && !type.teredo && !String(formatIPv6(value)).includes('.') && type.label !== '6to4 (RFC 3056)'
      ? { label: 'With dotted IPv4', value: formatIPv6(value, { mixed: true }), copy: true }
      : null,
    type.teredo ? { label: 'Teredo server', value: type.teredo.server, copy: true } : null,
    type.teredo ? { label: 'Teredo client port', value: String(type.teredo.port) } : null,
    { label: 'Interface identifier (last 64 bits)', value: ipv6Groups(iid).slice(4).map(g => g.toString(16).padStart(4, '0')).join(':'), copy: true },
    mac ? { label: 'MAC address (from EUI-64)', value: mac, copy: true } : null,
    { label: 'Reverse DNS name', value: reverseName(6, value), copy: true },
    { label: reverse.exact ? 'Reverse DNS zone' : 'Reverse DNS zone (nearest 4-bit boundary)', value: reverse.zone, copy: true },
    { label: 'Hex', value: toHex(6, value), copy: true },
    { label: 'As a number', value: value.toString(), copy: true },
    zone ? { label: 'Zone (interface)', value: zone } : null,
  ].filter(Boolean)
  const groups = ipv6Groups(value)
  const table = {
    columns: ['Group', 'Hex', 'Decimal', 'Binary', 'Part'],
    rows: groups.map((g, i) => {
      const start = i * 16
      const part = prefix >= start + 16 ? 'network' : prefix <= start ? 'host' : `network ${prefix - start} bits, host ${start + 16 - prefix}`
      return [String(i + 1), g.toString(16).padStart(4, '0'), String(g), g.toString(2).padStart(16, '0'), part]
    }),
  }
  const notes = []
  if (prefix < 64) notes.push(`A /${prefix} is usually split into /64 subnets: each LAN normally gets one /64.`)
  if (prefix > 64 && prefix < 127) notes.push('Subnets longer than /64 break SLAAC address autoconfiguration; they suit point-to-point links and special cases.')
  return { results, table, note: notes.join(' ') || undefined }
}

const needsMaskSelect = address => {
  const s = text(address)
  return !s || (!hasPrefix(s) && !s.includes(':'))
}

/** Subnet / CIDR calculator for IPv4 (and IPv6, shown with the IPv6 report). */
export const subnetCalculator = {
  inputs: [
    {
      key: 'address', label: 'IP address or network', type: 'text', default: '192.168.1.130/26', placeholder: '192.168.1.10/24', wide: true,
      help: 'IPv4 or IPv6. Add a /prefix or a mask after a space (10.0.0.1 255.0.0.0), or pick the mask below.',
    },
    { key: 'mask', label: 'Subnet mask', type: 'select', default: 24, choices: V4_MASK_CHOICES, wide: true, show: v => needsMaskSelect(v.address) },
  ],
  compute: guarded(v => {
    if (!text(v.address)) return { note: 'Enter an address such as 192.168.1.10/24 to see its network, mask and host range.' }
    const parsed = parseCidr(v.address, { defaultPrefix: { 4: Number(v.mask ?? 24), 6: 64 } })
    if (parsed.version === 6) {
      const report = ipv6Report(parsed)
      if (!parsed.hadPrefix) report.note = ['No prefix length was given, so /64 is used.', report.note].filter(Boolean).join(' ')
      return report
    }
    return ipv4Report(parsed)
  }),
  notes: 'Usable hosts leave out the network and broadcast addresses, except in /31 (point-to-point, RFC 3021) and /32 networks.',
}

/** IPv6 calculator: shortest and expanded forms, network, range, type and reverse DNS. */
export const ipv6Calculator = {
  inputs: [
    {
      key: 'address', label: 'IPv6 address', type: 'text', default: '2001:db8:85a3::8a2e:370:7334/64', placeholder: '2001:db8::1/64', wide: true,
      help: 'Add /prefix, or set the prefix length below. An IPv4 address is shown as IPv4-mapped IPv6.',
    },
    { key: 'prefix', label: 'Prefix length', type: 'number', default: 64, min: 0, max: 128, step: 1, unit: 'bits', show: v => !hasPrefix(v.address) },
  ],
  compute: guarded(v => {
    if (!text(v.address)) return { note: 'Enter an IPv6 address such as 2001:db8::1/64.' }
    const prefixInput = Number(v.prefix)
    if (!hasPrefix(v.address) && (!Number.isInteger(prefixInput) || prefixInput < 0 || prefixInput > 128)) {
      return { error: 'The prefix length must be a whole number from 0 to 128.' }
    }
    const parsed = parseCidr(v.address, { defaultPrefix: { 4: 32, 6: prefixInput } })
    if (parsed.version === 4) {
      const value = (0xffffn << 32n) | parsed.value
      const prefix = 96 + parsed.prefix
      const network = value & prefixMask(prefix, 128)
      const report = ipv6Report({ value, prefix, network, last: network | hostMask(prefix, 128), zone: '' })
      report.note = [`${formatIPv4(parsed.value)} is an IPv4 address, so its IPv4-mapped IPv6 form is shown.`, report.note].filter(Boolean).join(' ')
      return report
    }
    return ipv6Report(parsed)
  }),
  notes: 'The shortest form follows RFC 5952: lowercase, no leading zeros, and "::" for the longest run of zero groups.',
}

// ── Subnet splitter ─────────────────────────────────────────────────────────

/** Reads VLSM requests: "Sales 60" per line, or "60, 28, 12". Returns { needs, problems }. */
export function parseNeeds(input) {
  const needs = []
  const problems = []
  String(input ?? '').split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    if (/^\d+(\s*[,;]\s*\d+)+$/.test(line)) {
      for (const n of line.split(/\s*[,;]\s*/)) needs.push({ name: `Subnet ${needs.length + 1}`, hosts: Number(n) })
      return
    }
    const m = line.match(/^(.*?)[\s:=,-]*(\d+)\s*(?:hosts?)?$/i)
    if (!m) { problems.push(`Line ${i + 1} ("${line}") has no host count.`); return }
    const hosts = Number(m[2])
    if (hosts < 1) { problems.push(`Line ${i + 1} needs at least one host.`); return }
    needs.push({ name: m[1].trim() || `Subnet ${needs.length + 1}`, hosts })
  })
  return { needs, problems }
}

const SPLIT_MODES = [
  { value: 'count', label: 'Into a number of equal subnets' },
  { value: 'prefix', label: 'Into subnets of a given prefix length' },
  { value: 'hosts', label: 'Into equal subnets with at least N hosts' },
  { value: 'vlsm', label: 'Into subnets of different sizes (VLSM, IPv4)' },
]

function equalSplitReport(parsed, newPrefix, extraNote) {
  const { version, network, prefix, bits } = parsed
  const { total, subnets } = splitNetwork(network, prefix, newPrefix, bits, ROW_LIMIT)
  const size = blockSize(newPrefix, bits)
  const results = [
    { label: 'Subnets', value: `${groupDigits(total)} × /${newPrefix}`, primary: true },
    { label: version === 4 ? 'Usable hosts each' : 'Addresses each', value: groupDigits(version === 4 ? usableHosts(newPrefix, 32) : size), primary: true },
    { label: 'Network', value: `${formatAddress(version, network)}/${prefix}`, copy: true },
    { label: 'Addresses per subnet', value: countLabel(size) },
  ]
  if (version === 4) results.push({ label: 'Subnet mask', value: formatIPv4(prefixMask(newPrefix, 32)), copy: true })
  const rows = subnets.map((s, i) => {
    const last = s.value + size - 1n
    if (version === 4) {
      const range = hostRange(s.value, newPrefix)
      return [String(i + 1), `${formatIPv4(s.value)}/${newPrefix}`, `${formatIPv4(range.first)} – ${formatIPv4(range.last)}`, newPrefix >= 31 ? '—' : formatIPv4(last)]
    }
    return [String(i + 1), `${formatIPv6(s.value)}/${newPrefix}`, formatIPv6(s.value), formatIPv6(last)]
  })
  const table = {
    columns: version === 4 ? ['#', 'Subnet', 'Usable hosts', 'Broadcast'] : ['#', 'Subnet', 'First address', 'Last address'],
    rows,
  }
  const notes = [extraNote]
  if (total > BigInt(ROW_LIMIT)) notes.push(`Showing the first ${groupDigits(ROW_LIMIT)} of ${groupDigits(total)} subnets.`)
  return { results, table, note: notes.filter(Boolean).join(' ') || undefined }
}

function vlsmReport(parsed, needsText, p2p) {
  if (parsed.version !== 4) return { error: 'Variable-length subnetting here is for IPv4. For IPv6, split into equal subnets (usually /64).' }
  const { needs, problems } = parseNeeds(needsText)
  if (!needs.length) return { error: problems[0] || 'List the subnets you need, one per line, such as "Sales 60".' }
  const { allocations, used, free } = allocateVlsm(parsed.network, parsed.prefix, needs, { p2p })
  const total = blockSize(parsed.prefix, 32)
  const rows = allocations.map(a => {
    const range = hostRange(a.value, a.prefix)
    const last = a.value + blockSize(a.prefix, 32) - 1n
    return [a.name, groupDigits(a.hosts), `${formatIPv4(a.value)}/${a.prefix}`, `${formatIPv4(range.first)} – ${formatIPv4(range.last)}`,
      a.prefix >= 31 ? '—' : formatIPv4(last), groupDigits(usableHosts(a.prefix, 32))]
  })
  for (const f of free) {
    rows.push(['(free)', '—', `${formatIPv4(f.value)}/${f.prefix}`, `${formatIPv4(f.value)} – ${formatIPv4(f.value + blockSize(f.prefix, 32) - 1n)}`, '—', '—'])
  }
  const percent = Number((used * 10000n) / total) / 100
  return {
    results: [
      { label: 'Subnets', value: String(allocations.length), primary: true },
      { label: 'Addresses used', value: `${groupDigits(used)} of ${groupDigits(total)} (${percent}%)`, primary: true },
      { label: 'Network', value: `${formatIPv4(parsed.network)}/${parsed.prefix}`, copy: true },
      { label: 'Free blocks', value: free.length ? free.map(f => `${formatIPv4(f.value)}/${f.prefix}`).join(', ') : 'None', copy: free.length > 0 },
    ],
    table: { columns: ['Name', 'Hosts needed', 'Subnet', 'Usable hosts', 'Broadcast', 'Usable'], rows },
    note: [
      'Subnets are placed largest first so each one starts on its own boundary.',
      problems.length ? `Skipped: ${problems.join(' ')}` : '',
    ].filter(Boolean).join(' '),
  }
}

export const subnetSplitter = {
  inputs: [
    { key: 'network', label: 'Network to split', type: 'text', default: '192.168.0.0/24', placeholder: '10.0.0.0/16 or 2001:db8::/48', wide: true },
    { key: 'mode', label: 'Split', type: 'select', default: 'count', choices: SPLIT_MODES, wide: true },
    { key: 'count', label: 'Number of subnets', type: 'number', default: 4, min: 2, step: 1, show: v => v.mode === 'count' },
    { key: 'newPrefix', label: 'New prefix length', type: 'number', default: 26, min: 0, max: 128, step: 1, show: v => v.mode === 'prefix' },
    { key: 'hosts', label: 'Hosts per subnet', type: 'number', default: 50, min: 1, step: 1, show: v => v.mode === 'hosts' },
    {
      key: 'needs', label: 'Subnets you need', type: 'textarea', rows: 5, default: 'Sales 60\nEngineering 28\nGuest Wi-Fi 12\nRouter link 2',
      help: 'One per line: a name and the number of hosts, or just numbers separated by commas.', show: v => v.mode === 'vlsm',
    },
    { key: 'p2p', label: 'Give 2-host links a /31 (RFC 3021)', type: 'toggle', default: false, show: v => v.mode === 'vlsm' },
  ],
  compute: guarded(v => {
    if (!text(v.network)) return { note: 'Enter a network such as 10.0.0.0/16.' }
    const parsed = parseCidr(v.network, { defaultPrefix: null })
    const { bits, prefix } = parsed
    const moved = parsed.value !== parsed.network
      ? `${formatAddress(parsed.version, parsed.value)} has host bits set, so its network ${formatAddress(parsed.version, parsed.network)}/${prefix} is split.`
      : ''
    if (v.mode === 'vlsm') {
      const report = vlsmReport(parsed, v.needs, !!v.p2p)
      if (moved && report.note !== undefined) report.note = `${moved} ${report.note}`
      return report
    }
    if (v.mode === 'count') {
      const count = Number(v.count)
      if (!Number.isInteger(count) || count < 2) return { error: 'Split into at least 2 subnets (a whole number).' }
      const extraBits = (BigInt(count) - 1n).toString(2).length
      const newPrefix = prefix + extraBits
      if (newPrefix > bits) return { error: `/${prefix} holds ${groupDigits(blockSize(prefix, bits))} addresses, so it cannot be split into ${groupDigits(count)} subnets.` }
      const rounded = 1n << BigInt(extraBits)
      const note = rounded !== BigInt(count) ? `Equal subnets come in powers of two, so ${groupDigits(count)} becomes ${groupDigits(rounded)}.` : ''
      return equalSplitReport(parsed, newPrefix, [moved, note].filter(Boolean).join(' '))
    }
    if (v.mode === 'prefix') {
      const newPrefix = Number(v.newPrefix)
      if (!Number.isInteger(newPrefix) || newPrefix > bits) return { error: `The new prefix length must be a whole number up to ${bits}.` }
      if (newPrefix <= prefix) return { error: `The new prefix must be longer than /${prefix} (a bigger number) to make smaller subnets.` }
      return equalSplitReport(parsed, newPrefix, moved)
    }
    if (v.mode === 'hosts') {
      const hosts = Number(v.hosts)
      if (!Number.isInteger(hosts) || hosts < 1) return { error: 'Enter at least 1 host per subnet (a whole number).' }
      const newPrefix = prefixForHosts(hosts, { bits })
      if (newPrefix < prefix) {
        return { error: `/${prefix} holds at most ${groupDigits(usableHosts(prefix, bits))} ${bits === 32 ? 'usable hosts' : 'addresses'}, fewer than ${groupDigits(hosts)}.` }
      }
      if (newPrefix === prefix) return { results: [{ label: 'Subnets', value: `1 × /${prefix}`, primary: true }], note: `The whole network is needed for ${groupDigits(hosts)} hosts, so it cannot be split.` }
      return equalSplitReport(parsed, newPrefix, moved)
    }
    return { error: 'Choose how to split the network.' }
  }),
  notes: 'IPv4 subnets reserve the first (network) and last (broadcast) address, so a block of 64 has 62 usable hosts.',
}

// ── IP range → CIDR (TextTool) ──────────────────────────────────────────────

/** One line of input: "a - b", "a to b", "a b", a single address, or a CIDR block. */
export function parseRangeLine(line) {
  const s = line.trim()
  if (s.includes('/')) {
    const c = parseCidr(s, { defaultPrefix: null })
    return { version: c.version, start: c.network, end: c.last }
  }
  const parts = s.split(/\s*(?:-|–|—|,|\bto\b)\s*|\s+/i).filter(Boolean)
  if (parts.length > 2) throw new IpError(`"${s}" should be two addresses: a start and an end.`)
  const start = parseAddress(parts[0])
  const end = parts.length === 2 ? parseAddress(parts[1]) : start
  if (start.version !== end.version) throw new IpError(`"${s}" mixes an IPv4 and an IPv6 address.`)
  const swapped = start.value > end.value
  return { version: start.version, start: swapped ? end.value : start.value, end: swapped ? start.value : end.value, swapped }
}

const cidrText = (version, block) => `${formatAddress(version, block.value)}/${block.prefix}`

export const ipRangeToCidr = {
  input: {
    label: 'IP ranges',
    placeholder: 'One range per line, for example:\n192.168.1.5 - 192.168.1.20\n2001:db8::1 - 2001:db8::ff',
    sample: '192.168.1.5 - 192.168.1.20\n10.0.0.0 - 10.0.3.255\n172.16.0.1 to 172.16.0.254\n2001:db8::1 - 2001:db8::ff',
    rows: 6,
  },
  options: [
    { key: 'merge', label: 'Merge overlapping and touching ranges first', type: 'toggle', default: false, help: 'Gives the shortest list of blocks for all the ranges together.' },
  ],
  monospace: true,
  output: { label: 'CIDR blocks', filename: 'cidr-blocks.txt' },
  run(input, options) {
    const ranges = []
    const problems = []
    const swapped = []
    const allLines = String(input).split(/\r\n|\r|\n/)
    let read = 0
    let linesCapped = false
    for (let i = 0; i < allLines.length; i++) {
      const line = allLines[i].trim()
      if (!line || line.startsWith('#')) continue
      if (++read > LINE_LIMIT) { linesCapped = true; break }
      try {
        const r = parseRangeLine(line)
        if (r.swapped) swapped.push(i + 1)
        ranges.push({ ...r, line })
      } catch (e) {
        problems.push(`line ${i + 1}: ${e instanceof IpError ? e.message : 'not a range'}`)
      }
    }
    if (!ranges.length) {
      return { error: problems.length ? `No valid ranges found (${problems[0]})` : 'Enter one range per line, like 192.168.1.5 - 192.168.1.20.' }
    }

    const groups = []
    if (options.merge) {
      for (const version of [4, 6]) {
        const mine = ranges.filter(r => r.version === version)
        for (const m of mergeRanges(mine)) groups.push({ version, start: m.start, end: m.end, label: `${formatAddress(version, m.start)} – ${formatAddress(version, m.end)}` })
      }
    } else {
      for (const r of ranges) groups.push({ version: r.version, start: r.start, end: r.end, label: r.line })
    }

    const lines = []
    const rows = []
    const totals = { 4: 0n, 6: 0n }
    let blockCount = 0
    let truncated = false
    let skipped = 0
    for (const g of groups) {
      // Stop converting once the list is full, so a huge paste cannot freeze the page.
      if (lines.length >= BLOCK_LIMIT) { skipped++; continue }
      const blocks = rangeToCidrs(g.start, g.end, BITS[g.version])
      totals[g.version] += g.end - g.start + 1n
      blocks.forEach((b, i) => {
        blockCount++
        if (lines.length >= BLOCK_LIMIT) { truncated = true; return }
        lines.push(cidrText(g.version, b))
        rows.push([i === 0 ? g.label : '', cidrText(g.version, b), countLabel(blockSize(b.prefix, BITS[g.version]))])
      })
    }

    const stats = [
      { label: options.merge ? 'Merged ranges' : 'Ranges', value: groupDigits(groups.length) },
      { label: 'CIDR blocks', value: groupDigits(blockCount) },
    ]
    if (totals[4] > 0n) stats.push({ label: 'IPv4 addresses', value: countLabel(totals[4]) })
    if (totals[6] > 0n) stats.push({ label: 'IPv6 addresses', value: countLabel(totals[6]) })
    const notes = []
    if (linesCapped) notes.push(`Only the first ${groupDigits(LINE_LIMIT)} ranges were read.`)
    if (swapped.length) notes.push(`The start came after the end on line ${swapped.slice(0, 10).join(', ')}${swapped.length > 10 ? ' and others' : ''}, so the two were swapped.`)
    if (problems.length) notes.push(`Skipped ${problems.length === 1 ? 'one line' : `${problems.length} lines`}: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? '; …' : ''}`)
    if (truncated || skipped) {
      notes.push(`Only the first ${groupDigits(BLOCK_LIMIT)} blocks are listed${skipped ? `; ${groupDigits(skipped)} more range${skipped === 1 ? ' was' : 's were'} not converted` : ''}.`)
    }
    else if (rows.length > TABLE_LIMIT) notes.push(`The table shows the first ${groupDigits(TABLE_LIMIT)} blocks; the text result has all of them.`)
    return {
      output: lines.join('\n'),
      stats,
      table: { columns: [options.merge ? 'Merged range' : 'Range', 'CIDR block', 'Addresses'], rows: rows.slice(0, TABLE_LIMIT) },
      note: notes.join(' ') || undefined,
    }
  },
}

// ── IPv4 address converter ──────────────────────────────────────────────────

const FROM_CHOICES = [
  { value: 'auto', label: 'Detect automatically' },
  { value: 'dotted', label: 'Dotted decimal (192.168.1.10)' },
  { value: 'integer', label: 'Whole number (3232235786)' },
  { value: 'hex', label: 'Hexadecimal (0xC0A8010A)' },
  { value: 'binary', label: 'Binary (32 bits)' },
  { value: 'octal', label: 'Octal (0300.0250.01.012)' },
]

const FORMAT_NAMES = {
  dotted: 'dotted decimal', integer: 'a whole number', hex: 'hexadecimal', 'dotted-hex': 'dotted hexadecimal', binary: 'binary',
  'dotted-binary': 'dotted binary', octal: 'octal', 'dotted-octal': 'dotted octal', ipv6: 'an IPv6 address',
}

function fromInteger(text, radix, label) {
  const digits = text.replace(/^0[xbo]/i, '')
  const valid = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^\d+$/, 16: /^[0-9a-f]+$/i }[radix]
  if (!digits || !valid.test(digits)) throw new IpError(`"${text}" is not a valid ${label} number.`)
  const value = radix === 10 ? BigInt(digits) : BigInt(`0${{ 2: 'b', 8: 'o', 16: 'x' }[radix]}${digits}`)
  if (value > MAX_VALUE[4]) throw new IpError(`${text} is larger than the biggest IPv4 address (${MAX_VALUE[4]}, 255.255.255.255).`)
  return value
}

function fromParts(parts, parse) {
  if (parts.length !== 4) throw new IpError('A dotted address needs four parts.')
  let value = 0n
  for (const part of parts) {
    const n = parse(part)
    if (n === null || n > 255) throw new IpError(`"${part}" is not a value from 0 to 255.`)
    value = (value << 8n) | BigInt(n)
  }
  return value
}

const asDec = p => (/^\d{1,3}$/.test(p) ? Number(p) : /^\d+$/.test(p) && Number(p) <= 255 ? Number(p) : null)
const asHexPart = p => (/^(0x)?[0-9a-f]{1,2}$/i.test(p) ? parseInt(p.replace(/^0x/i, ''), 16) : null)
const asOctPart = p => (/^[0-7]{1,4}$/.test(p) ? parseInt(p, 8) : null)
const asBinPart = p => (/^[01]{1,8}$/.test(p) ? parseInt(p, 2) : null)

/** Reads an IPv4 address written in any common form. Returns { value, detected, notes }. */
export function parseIPv4Any(input, from = 'auto') {
  const s = text(input)
  if (!s) throw new IpError('Enter an IPv4 address in any form.')
  const notes = []
  const compact = s.replace(/[\s_]/g, '')

  if (from === 'auto' && s.includes(':')) {
    const { value } = parseIPv6(s)
    const type = addressType(6, value)
    if (!type.embeddedIPv4) throw new IpError(`${formatIPv6(value)} is an IPv6 address with no IPv4 address inside it. Try the IPv6 calculator.`)
    notes.push(`Read the IPv4 address inside the ${type.label} IPv6 address.`)
    return { value: parseIPv4(type.embeddedIPv4), detected: 'ipv6', notes }
  }

  const parts = s.split('.')
  switch (from) {
    case 'dotted': {
      const value = fromParts(parts, asDec)
      if (parts.some(p => p.length > 1 && p.startsWith('0'))) notes.push('Leading zeros were read as decimal.')
      return { value, detected: 'dotted', notes }
    }
    case 'integer': return { value: fromInteger(compact, 10, 'whole'), detected: 'integer', notes }
    case 'hex':
      return parts.length === 4
        ? { value: fromParts(parts, asHexPart), detected: 'dotted-hex', notes }
        : { value: fromInteger(compact, 16, 'hexadecimal'), detected: 'hex', notes }
    case 'binary': {
      const bitsOnly = s.replace(/^0b/i, '')
      const groups = bitsOnly.split(/[.\s]+/).filter(Boolean)
      if (groups.length === 4) return { value: fromParts(groups, asBinPart), detected: 'dotted-binary', notes }
      return { value: fromInteger(bitsOnly.replace(/\s/g, ''), 2, 'binary'), detected: 'binary', notes }
    }
    case 'octal':
      return parts.length === 4
        ? { value: fromParts(parts, asOctPart), detected: 'dotted-octal', notes }
        : { value: fromInteger(compact.replace(/^0o/i, ''), 8, 'octal'), detected: 'octal', notes }
    default: break
  }

  // Automatic detection, most specific first.
  if (/^0x[0-9a-f]+$/i.test(compact)) return { value: fromInteger(compact, 16, 'hexadecimal'), detected: 'hex', notes }
  if (/^0b[01]+$/i.test(compact)) return { value: fromInteger(compact, 2, 'binary'), detected: 'binary', notes }
  if (/^[01]{32}$/.test(compact)) return { value: fromInteger(compact, 2, 'binary'), detected: 'binary', notes }
  if (/^[01]{8}([.\s][01]{8}){3}$/.test(s)) return { value: fromParts(s.split(/[.\s]/), asBinPart), detected: 'dotted-binary', notes }
  if (/^\d+$/.test(compact)) return { value: fromInteger(compact, 10, 'whole'), detected: 'integer', notes }
  if (parts.length === 4 && parts.every(p => /^0x[0-9a-f]{1,2}$/i.test(p))) return { value: fromParts(parts, asHexPart), detected: 'dotted-hex', notes }
  if (parts.length === 4 && parts.every(p => /^\d+$/.test(p))) {
    const zeroLed = p => p.length > 1 && p.startsWith('0')
    // inet_aton reading: a part with a leading zero is octal.
    let octalValue = null
    if (parts.some(zeroLed) && parts.every(p => !zeroLed(p) || /^[0-7]+$/.test(p))) {
      try { octalValue = fromParts(parts, p => (zeroLed(p) ? asOctPart(p) : asDec(p))) } catch { octalValue = null }
    }
    let decimalValue = null
    try {
      decimalValue = fromParts(parts, asDec)
    } catch (e) {
      if (octalValue === null) throw e
    }
    if (decimalValue === null) {
      notes.push('Parts with leading zeros were read as octal, as inet_aton does, because they are not valid decimal values.')
      return { value: octalValue, detected: 'dotted-octal', notes }
    }
    if (parts.some(zeroLed)) {
      const differs = octalValue !== null && octalValue !== decimalValue
      notes.push(`Parts with leading zeros were read as decimal. Some software (inet_aton, ping on Linux and macOS) reads them as octal${differs ? `, which gives ${formatIPv4(octalValue)}` : ''}. Choose "Octal" above to read them that way.`)
    }
    return { value: decimalValue, detected: 'dotted', notes }
  }
  if (parts.length === 4 && parts.every(p => /^(0x[0-9a-f]{1,2}|\d{1,3})$/i.test(p))) {
    return { value: fromParts(parts, p => (/^0x/i.test(p) ? asHexPart(p) : asDec(p))), detected: 'dotted-hex', notes }
  }
  throw new IpError(`"${s}" is not an IPv4 address in a form this converter knows: try 192.168.1.10, 3232235786, 0xC0A8010A or 32 binary digits.`)
}

/** Every representation of an IPv4 value, as label/value pairs. */
export function ipv4Formats(value) {
  const octets = ipv4Octets(value)
  return {
    dotted: formatIPv4(value),
    integer: value.toString(),
    hex: toHex(4, value),
    'dotted-hex': octets.map(o => `0x${o.toString(16).toUpperCase().padStart(2, '0')}`).join('.'),
    binary: value.toString(2).padStart(32, '0'),
    'dotted-binary': toBinary(4, value),
    octal: `0${value.toString(8)}`,
    'dotted-octal': octets.map(o => `0${o.toString(8)}`).join('.'),
    mapped: formatIPv6((0xffffn << 32n) | value),
    mappedHex: formatIPv6((0xffffn << 32n) | value, { mixed: false }),
    sixToFour: `${formatIPv6((0x2002n << 112n) | (value << 80n))}/48`,
    nat64: formatIPv6((0x64ff9bn << 96n) | value, { mixed: false }),
    nat64Dotted: formatIPv6((0x64ff9bn << 96n) | value, { mixed: true }),
  }
}

export const ipAddressConverter = {
  inputs: [
    { key: 'address', label: 'IPv4 address', type: 'text', default: '192.168.1.10', placeholder: '192.168.1.10, 3232235786, 0xC0A8010A…', wide: true },
    { key: 'from', label: 'Written as', type: 'select', default: 'auto', choices: FROM_CHOICES, wide: true },
  ],
  compute: guarded(v => {
    if (!text(v.address)) return { note: 'Enter an IPv4 address as dotted decimal, a whole number, hex, binary or octal.' }
    const { value, detected, notes } = parseIPv4Any(v.address, v.from || 'auto')
    const f = ipv4Formats(value)
    const all = [
      { key: 'dotted', label: 'Dotted decimal', value: f.dotted },
      { key: 'integer', label: 'Whole number (decimal)', value: f.integer },
      { key: 'hex', label: 'Hexadecimal', value: f.hex },
      { key: 'dotted-binary', label: 'Binary (dotted)', value: f['dotted-binary'] },
      { key: 'binary', label: 'Binary (32 bits)', value: f.binary },
      { key: 'dotted-hex', label: 'Dotted hexadecimal', value: f['dotted-hex'] },
      { key: 'octal', label: 'Octal', value: f.octal },
      { key: 'dotted-octal', label: 'Dotted octal', value: f['dotted-octal'] },
    ]
    const primaryKeys = ['dotted', 'integer', 'hex', 'dotted-binary'].filter(k => k !== detected)
    const type = addressType(4, value)
    const results = [
      ...all.filter(r => primaryKeys.includes(r.key)).map(({ label, value: val }) => ({ label, value: val, primary: true })),
      // Each other form of the address is a value to paste; rows that show two forms at once are not.
      ...all.filter(r => !primaryKeys.includes(r.key)).map(({ label, value: val }) => ({ label, value: val, copy: true })),
      { label: 'IPv4-mapped IPv6', value: `${f.mapped} (${f.mappedHex})` },
      { label: '6to4 prefix', value: f.sixToFour, copy: true },
      { label: 'NAT64 (64:ff9b::/96)', value: `${f.nat64} (${f.nat64Dotted})` },
      { label: 'Reverse DNS name', value: reverseName(4, value), copy: true },
      { label: 'Address type', value: type.label },
      { label: 'Address class (historical)', value: ipv4Class(value).name },
    ]
    return { results, note: [`Read as ${FORMAT_NAMES[detected] || detected}.`, ...notes].join(' ') }
  }),
}

export { formatIPv6, formatIPv4 }
