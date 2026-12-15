import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isIPv4, isIPv6 } from 'node:net'
import {
  IpError, parseIPv4, formatIPv4, parseIPv6, formatIPv6, parseAddress, parseCidr, hasPrefix, prefixMask, hostMask, maskToPrefix,
  usableHosts, hostRange, blockSize, groupDigits, countLabel, toBinary, toBinaryWithPrefix, toHex, reverseName, reverseZone,
  addressType, ipv4Class, macFromEui64, rangeToCidrs, mergeRanges, splitNetwork, prefixForHosts, allocateVlsm, MAX_VALUE,
} from './dev-misc-ip.js'

const v4 = parseIPv4
const v6 = text => parseIPv6(text).value

// Small deterministic PRNG so the property tests are repeatable.
function prng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomV6(rand) {
  let value = 0n
  for (let i = 0; i < 8; i++) {
    const group = rand() < 0.45 ? 0 : Math.floor(rand() * 65536)
    value = (value << 16n) | BigInt(group)
  }
  return value
}

const randomV4 = rand => BigInt(Math.floor(rand() * 2 ** 32))

test('IPv4 parsing: known values', () => {
  assert.equal(v4('192.168.1.10'), 3232235786n)
  assert.equal(v4('0.0.0.0'), 0n)
  assert.equal(v4('255.255.255.255'), 4294967295n)
  assert.equal(v4(' 10.0.0.1 '), 167772161n)
  assert.equal(v4('8.8.8.8'), 134744072n)
  assert.equal(formatIPv4(3232235786n), '192.168.1.10')
  assert.equal(formatIPv4(0n), '0.0.0.0')
  assert.equal(formatIPv4(MAX_VALUE[4]), '255.255.255.255')
})

test('IPv4 parsing: invalid input gives plain-language errors', () => {
  const bad = ['', '1.2.3', '1.2.3.4.5', '256.1.1.1', '1..2.3', '1.2.3.-4', '1.2.3.a', '１.２.３.４', '1.2.3.4/24', '1.2.3. 4']
  for (const text of bad) assert.throws(() => v4(text), IpError, text)
  assert.throws(() => v4('01.2.3.4'), /leading zero/)
  assert.throws(() => v4('192.168.1.300'), /larger than 255/)
  assert.throws(() => v4('1.2.3'), /four numbers/)
})

test('IPv4 validity agrees with node:net', () => {
  const samples = ['1.2.3.4', '0.0.0.0', '255.255.255.255', '256.0.0.0', '01.1.1.1', '1.1.1', '1.1.1.1.1', 'a.b.c.d', '1.1.1.01', '10.0.0.255', '00.0.0.0', '127.0.0.1']
  for (const s of samples) {
    let ok = true
    try { v4(s) } catch { ok = false }
    assert.equal(ok, isIPv4(s), s)
  }
  const rand = prng(4)
  for (let i = 0; i < 2000; i++) {
    const value = randomV4(rand)
    const text = formatIPv4(value)
    assert.ok(isIPv4(text), text)
    assert.equal(v4(text), value)
  }
})

test('IPv6 formatting follows RFC 5952 and RFC 4291 examples', () => {
  const cases = [
    ['::', '::'],
    ['0:0:0:0:0:0:0:0', '::'],
    ['::1', '::1'],
    ['0:0:0:0:0:0:0:1', '::1'],
    ['1::', '1::'],
    ['2001:db8::1', '2001:db8::1'],
    ['2001:0db8:0000:0000:0000:0000:0000:0001', '2001:db8::1'],
    ['2001:0db8::0001', '2001:db8::1'],
    ['2001:DB8::1', '2001:db8::1'],
    ['2001:DB8:0:0:8:800:200C:417A', '2001:db8::8:800:200c:417a'],
    ['FF01:0:0:0:0:0:0:101', 'ff01::101'],
    ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'], // first of two equal runs
    ['2001:0:0:1:0:0:0:1', '2001:0:0:1::1'], // longest run wins
    ['2001:db8:0:1:1:1:1:1', '2001:db8:0:1:1:1:1:1'], // a single zero group is not shortened
    ['1:2:3:4:5:6:7::', '1:2:3:4:5:6:7:0'],
    ['::2:3:4:5:6:7:8', '0:2:3:4:5:6:7:8'],
    ['1:0:0:0:0:0:0:0', '1::'],
    ['::ffff:192.0.2.1', '::ffff:192.0.2.1'],
    ['::ffff:c000:201', '::ffff:192.0.2.1'], // IPv4-mapped is shown with dotted IPv4
    ['::ffff:0:c000:201', '::ffff:0:192.0.2.1'], // IPv4-translated too
    ['64:ff9b::192.0.2.33', '64:ff9b::c000:221'], // NAT64 is plain hex
    ['::192.0.2.1', '::c000:201'],
    ['1:2:3:4:5:6:1.2.3.4', '1:2:3:4:5:6:102:304'],
    ['[2001:db8::1]', '2001:db8::1'],
  ]
  for (const [input, expected] of cases) assert.equal(formatIPv6(v6(input)), expected, input)
  assert.equal(formatIPv6(v6('2001:db8::1'), { expanded: true }), '2001:0db8:0000:0000:0000:0000:0000:0001')
  assert.equal(formatIPv6(v6('::ffff:192.0.2.1'), { mixed: false }), '::ffff:c000:201')
  assert.equal(formatIPv6(v6('1::'), { mixed: true }), '1::0.0.0.0')
  assert.equal(formatIPv6(v6('64:ff9b::c000:221'), { mixed: true }), '64:ff9b::192.0.2.33')
})

test('IPv6 parsing: values, zones and errors', () => {
  assert.equal(v6('::'), 0n)
  assert.equal(v6('::1'), 1n)
  assert.equal(v6('1::'), 1n << 112n)
  assert.equal(v6('ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'), MAX_VALUE[6])
  assert.equal(v6('::ffff:192.0.2.1'), 0xffffc0000201n)
  assert.deepEqual(parseIPv6('fe80::1%eth0'), { value: (0xfe80n << 112n) | 1n, zone: 'eth0' })
  assert.deepEqual(parseIPv6('[fe80::1%en0]'), { value: (0xfe80n << 112n) | 1n, zone: 'en0' })
  assert.throws(() => v6('1::2::3'), /more than once/)
  assert.throws(() => v6('12345::'), /more than four hex digits/)
  assert.throws(() => v6('1:2:3:4:5:6:7'), /only 7 groups/)
  assert.throws(() => v6('1:2:3:4:5:6:7:8:9'), /more than eight/)
  assert.throws(() => v6('g::1'), /characters/)
  assert.throws(() => v6('::1.2.3'), /dotted part/)
  assert.throws(() => v6('fe80::1%'), /zone/)
  assert.throws(() => v6(''), IpError)
})

test('IPv6 validity agrees with node:net', () => {
  const samples = [
    '::', '::1', '1::', '2001:db8::1', '2001:0db8:0000:0000:0000:0000:0000:0001', 'fe80::1%eth0', '::ffff:192.0.2.1',
    '1:2:3:4:5:6:7:8', '1:2:3:4:5:6:7::', '::2:3:4:5:6:7:8', '1:2:3:4:5:6:1.2.3.4', '::1.2.3.4', '1:2:3:4:5::1.2.3.4',
    'ABCD:EF01:2345:6789:ABCD:EF01:2345:6789', '1::8', '1:2::7:8', '::1:2:3:4:5:6:7', '::ffff:1.2.3.4%eth0', 'fe80::%eth0',
    ':', ':::', '1::2::3', ':1:2:3:4:5:6:7', '1:2:3:4:5:6:7:', '1:2:3:4:5:6:7:8:9', '1:2:3:4:5:6:7', '12345::', 'g::1',
    '1.2.3.4', '::1.2.3', '::1.2.3.4:5', '1:2:3:4:5:6:7:1.2.3.4', '::ffff:256.1.1.1', '::ffff:01.2.3.4', '1::2:3:4:5:6:7:8',
    '1:2:3:4:5:6:7:8::', '::0:0:0:0:0:0:0', '1:::2', '1:2:3:4:5:6::7:8',
  ]
  for (const s of samples) {
    let ok = true
    try { v6(s) } catch { ok = false }
    assert.equal(ok, isIPv6(s), s)
  }
})

test('IPv6 round trips and matches the WHATWG URL serializer (random values)', () => {
  const rand = prng(6)
  for (let i = 0; i < 3000; i++) {
    const value = randomV6(rand)
    const plain = formatIPv6(value, { mixed: false })
    assert.ok(isIPv6(plain), plain)
    assert.equal(v6(plain), value)
    assert.equal(`[${plain}]`, new URL(`http://[${plain}]/`).hostname, plain)
    const expanded = formatIPv6(value, { expanded: true })
    assert.equal(v6(expanded), value)
    const mixed = formatIPv6(value, { mixed: true })
    assert.equal(v6(mixed), value, mixed)
  }
})

test('parseAddress picks the family', () => {
  assert.deepEqual(parseAddress('10.1.2.3'), { version: 4, value: 167838211n, zone: '' })
  assert.equal(parseAddress('2001:db8::1').version, 6)
  assert.throws(() => parseAddress(''), IpError)
})

test('prefix masks and their inverse', () => {
  assert.equal(prefixMask(0, 32), 0n)
  assert.equal(prefixMask(1, 32), 0x80000000n)
  assert.equal(prefixMask(24, 32), 0xffffff00n)
  assert.equal(prefixMask(32, 32), 0xffffffffn)
  assert.equal(prefixMask(64, 128), 0xffffffffffffffffn << 64n)
  assert.equal(prefixMask(128, 128), MAX_VALUE[6])
  assert.equal(hostMask(24, 32), 255n)
  assert.equal(hostMask(0, 32), 0xffffffffn)
  assert.equal(hostMask(32, 32), 0n)
  for (let p = 0; p <= 32; p++) assert.equal(maskToPrefix(prefixMask(p, 32), 32), p)
  for (let p = 0; p <= 128; p++) assert.equal(maskToPrefix(prefixMask(p, 128), 128), p)
  assert.equal(maskToPrefix(0xff00ff00n, 32), null)
  assert.equal(maskToPrefix(0x7fffffffn, 32), null)
  assert.equal(maskToPrefix(1n, 32), null)
})

test('CIDR parsing: prefixes, masks, host bits, /0, /31, /32', () => {
  const a = parseCidr('192.168.1.130/26')
  assert.equal(a.prefix, 26)
  assert.equal(formatIPv4(a.network), '192.168.1.128')
  assert.equal(formatIPv4(a.last), '192.168.1.191')
  assert.equal(a.hadPrefix, true)
  assert.equal(parseCidr('10.0.0.1 255.0.0.0').prefix, 8)
  assert.equal(parseCidr('10.0.0.1/255.255.255.0').prefix, 24)
  assert.equal(parseCidr('10.0.0.1 / 16').prefix, 16)
  assert.equal(parseCidr('10.0.0.1 24').prefix, 24)
  const all = parseCidr('0.0.0.0/0')
  assert.equal(all.network, 0n)
  assert.equal(all.last, MAX_VALUE[4])
  const host = parseCidr('1.2.3.4/32')
  assert.equal(host.network, host.last)
  const p2p = parseCidr('1.2.3.5/31')
  assert.equal(formatIPv4(p2p.network), '1.2.3.4')
  assert.equal(formatIPv4(p2p.last), '1.2.3.5')
  const bare = parseCidr('10.9.8.7', { defaultPrefix: { 4: 24, 6: 64 } })
  assert.equal(bare.prefix, 24)
  assert.equal(bare.hadPrefix, false)
  assert.equal(parseCidr('10.9.8.7').prefix, 32)
  const six = parseCidr('2001:db8::1/32')
  assert.equal(formatIPv6(six.network), '2001:db8::')
  assert.equal(formatIPv6(six.last), '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff')
  const any6 = parseCidr('::/0')
  assert.equal(any6.last, MAX_VALUE[6])
  const zoned = parseCidr('fe80::1%eth0/64')
  assert.equal(zoned.zone, 'eth0')
  assert.equal(zoned.prefix, 64)
  assert.equal(parseCidr('[2001:db8::1]/48').prefix, 48)
})

test('CIDR parsing errors', () => {
  assert.throws(() => parseCidr('10.0.0.1/33'), /0 to 32/)
  assert.throws(() => parseCidr('2001:db8::/129'), /0 to 128/)
  assert.throws(() => parseCidr('10.0.0.1/0.0.0.255'), /wildcard/)
  assert.throws(() => parseCidr('10.0.0.1/255.0.255.0'), /not a valid subnet mask/)
  assert.throws(() => parseCidr('10.0.0.1/'), /no prefix length/)
  assert.throws(() => parseCidr('10.0.0.1/8/8'), /more than one/)
  assert.throws(() => parseCidr('10.0.0.1', { defaultPrefix: null }), /Add a prefix length/)
  assert.throws(() => parseCidr('10.0.0.1 2 3'), /too many parts/)
  assert.throws(() => parseCidr(''), IpError)
  assert.throws(() => parseCidr('2001:db8::/ffff::'), IpError)
})

test('hasPrefix spots a prefix or mask', () => {
  assert.equal(hasPrefix('10.0.0.0/8'), true)
  assert.equal(hasPrefix('10.0.0.1 255.0.0.0'), true)
  assert.equal(hasPrefix('10.0.0.1'), false)
  assert.equal(hasPrefix('  10.0.0.1  '), false)
  assert.equal(hasPrefix(''), false)
})

test('host counts and ranges', () => {
  assert.equal(usableHosts(0, 32), 4294967294n)
  assert.equal(usableHosts(24, 32), 254n)
  assert.equal(usableHosts(30, 32), 2n)
  assert.equal(usableHosts(31, 32), 2n)
  assert.equal(usableHosts(32, 32), 1n)
  assert.equal(usableHosts(64, 128), 1n << 64n)
  assert.equal(usableHosts(128, 128), 1n)
  assert.equal(blockSize(0, 128), 1n << 128n)
  const r30 = hostRange(v4('10.0.0.0'), 30)
  assert.deepEqual([formatIPv4(r30.first), formatIPv4(r30.last)], ['10.0.0.1', '10.0.0.2'])
  const r31 = hostRange(v4('10.0.0.0'), 31)
  assert.deepEqual([formatIPv4(r31.first), formatIPv4(r31.last)], ['10.0.0.0', '10.0.0.1'])
  const r32 = hostRange(v4('10.0.0.9'), 32)
  assert.deepEqual([formatIPv4(r32.first), formatIPv4(r32.last)], ['10.0.0.9', '10.0.0.9'])
  const r0 = hostRange(0n, 0)
  assert.deepEqual([formatIPv4(r0.first), formatIPv4(r0.last)], ['0.0.0.1', '255.255.255.254'])
})

test('display helpers', () => {
  assert.equal(groupDigits(1n << 64n), '18,446,744,073,709,551,616')
  assert.equal(groupDigits(999n), '999')
  assert.equal(groupDigits(-1234567), '-1,234,567')
  assert.equal(countLabel(256n), '256')
  assert.equal(countLabel(1n << 20n), '1,048,576 (2^20)')
  assert.equal(countLabel(1n << 128n), '340,282,366,920,938,463,463,374,607,431,768,211,456 (2^128)')
  assert.equal(toBinary(4, v4('192.168.1.10')), '11000000.10101000.00000001.00001010')
  assert.equal(toBinaryWithPrefix(4, v4('192.168.1.10'), 24), '11000000.10101000.00000001|00001010')
  assert.equal(toBinaryWithPrefix(4, v4('192.168.1.130'), 26), '11000000.10101000.00000001.10|000010')
  assert.equal(toBinaryWithPrefix(4, v4('192.168.1.10'), 1), '1|1000000.10101000.00000001.00001010')
  assert.equal(toBinaryWithPrefix(4, v4('192.168.1.10'), 8), '11000000|10101000.00000001.00001010')
  assert.equal(toBinaryWithPrefix(4, v4('192.168.1.10'), 0), '11000000.10101000.00000001.00001010')
  assert.equal(toBinaryWithPrefix(4, v4('192.168.1.10'), 32), '11000000.10101000.00000001.00001010')
  const six = toBinaryWithPrefix(6, v6('2001:db8::1'), 64)
  assert.equal(six.split('|')[0].split(':').length, 4)
  assert.equal(six.replace('|', ':'), toBinary(6, v6('2001:db8::1')))
  assert.equal(toHex(4, v4('192.168.1.10')), '0xC0A8010A')
  assert.equal(toHex(4, 1n), '0x00000001')
  assert.equal(toHex(6, 1n), `0x${'0'.repeat(31)}1`)
})

test('reverse DNS names and zones', () => {
  assert.equal(reverseName(4, v4('192.168.1.10')), '10.1.168.192.in-addr.arpa')
  // RFC 3596 section 2.5 example
  assert.equal(reverseName(6, v6('4321:0:1:2:3:4:567:89ab')), 'b.a.9.8.7.6.5.0.4.0.0.0.3.0.0.0.2.0.0.0.1.0.0.0.0.0.0.0.1.2.3.4.ip6.arpa')
  assert.deepEqual(reverseZone(4, v4('192.168.1.0'), 24), { zone: '1.168.192.in-addr.arpa', exact: true })
  assert.deepEqual(reverseZone(4, v4('192.168.0.0'), 16), { zone: '168.192.in-addr.arpa', exact: true })
  assert.deepEqual(reverseZone(4, v4('192.168.1.64'), 26), { zone: '1.168.192.in-addr.arpa', exact: false })
  assert.deepEqual(reverseZone(4, 0n, 0), { zone: 'in-addr.arpa', exact: true })
  assert.deepEqual(reverseZone(6, v6('2001:db8::'), 32), { zone: '8.b.d.0.1.0.0.2.ip6.arpa', exact: true })
  assert.deepEqual(reverseZone(6, v6('2001:db8::'), 30), { zone: 'b.d.0.1.0.0.2.ip6.arpa', exact: false })
})

test('IPv4 address types: most specific range wins', () => {
  const label = text => addressType(4, v4(text)).label
  assert.equal(label('10.1.2.3'), 'Private network (RFC 1918)')
  assert.equal(label('172.16.0.1'), 'Private network (RFC 1918)')
  assert.equal(label('172.31.255.255'), 'Private network (RFC 1918)')
  assert.equal(label('172.32.0.1'), 'Public (globally routable)')
  assert.equal(label('192.168.0.1'), 'Private network (RFC 1918)')
  assert.equal(label('100.64.0.1'), 'Shared address space for carrier-grade NAT (RFC 6598)')
  assert.equal(label('100.128.0.1'), 'Public (globally routable)')
  assert.equal(label('127.0.0.1'), 'Loopback')
  assert.equal(label('169.254.10.1'), 'Link-local (automatic private addressing)')
  assert.equal(label('8.8.8.8'), 'Public (globally routable)')
  assert.equal(label('224.0.0.1'), 'Multicast')
  assert.equal(label('239.255.255.250'), 'Multicast')
  assert.equal(label('240.0.0.1'), 'Reserved for future use')
  assert.equal(label('255.255.255.255'), 'Limited broadcast')
  assert.equal(label('255.255.255.254'), 'Reserved for future use')
  assert.equal(label('0.0.0.0'), 'Unspecified address')
  assert.equal(label('0.1.2.3'), '"This network" (RFC 1122)')
  assert.equal(label('192.0.2.5'), 'Documentation (TEST-NET-1, RFC 5737)')
  assert.equal(label('198.51.100.1'), 'Documentation (TEST-NET-2, RFC 5737)')
  assert.equal(label('203.0.113.1'), 'Documentation (TEST-NET-3, RFC 5737)')
  assert.equal(label('198.19.255.255'), 'Benchmarking (RFC 2544)')
  assert.equal(label('198.20.0.1'), 'Public (globally routable)')
  assert.equal(addressType(4, v4('8.8.8.8')).global, true)
  assert.equal(addressType(4, v4('10.0.0.1')).global, false)
  assert.equal(addressType(4, v4('10.0.0.1')).cidr, '10.0.0.0/8')
})

test('IPv6 address types, embedded IPv4, Teredo and multicast scope', () => {
  const type = text => addressType(6, v6(text))
  assert.equal(type('::').label, 'Unspecified address')
  assert.equal(type('::1').label, 'Loopback')
  assert.equal(type('::1').embeddedIPv4, undefined)
  assert.equal(type('::ffff:1.2.3.4').label, 'IPv4-mapped')
  assert.equal(type('::ffff:1.2.3.4').embeddedIPv4, '1.2.3.4')
  assert.equal(type('64:ff9b::192.0.2.33').embeddedIPv4, '192.0.2.33')
  assert.equal(type('64:ff9b::192.0.2.33').label, 'IPv4/IPv6 translation (NAT64, RFC 6052)')
  assert.equal(type('2001:db8::1').label, 'Documentation (RFC 3849)')
  assert.equal(type('3fff::1').label, 'Documentation (RFC 9637)')
  assert.equal(type('2001:4860:4860::8888').label, 'Global unicast')
  assert.equal(type('2001:4860:4860::8888').global, true)
  assert.equal(type('fe80::1').label, 'Link-local unicast')
  assert.equal(type('fd12:3456:789a::1').label, 'Unique local address (RFC 4193)')
  assert.equal(type('100::1').label, 'Discard-only prefix (RFC 6666)')
  assert.equal(type('4000::1').label, 'Reserved by the IETF')
  assert.equal(type('2002:c000:0204::1').embeddedIPv4, '192.0.2.4')
  const multicast = type('ff02::1')
  assert.equal(multicast.label, 'Multicast')
  assert.equal(multicast.scope, 'link-local')
  assert.equal(type('ff0e::1').scope, 'global')
  // RFC 4380 example: server 65.54.227.120, client 192.0.2.45 port 40000
  const teredo = type('2001:0:4136:e378:8000:63bf:3fff:fdd2')
  assert.equal(teredo.label, 'Teredo tunnelling (RFC 4380)')
  assert.deepEqual(teredo.teredo, { server: '65.54.227.120', client: '192.0.2.45', port: 40000 })
})

test('historical IPv4 classes', () => {
  assert.equal(ipv4Class(v4('10.0.0.1')).name, 'A')
  assert.equal(ipv4Class(v4('127.0.0.1')).name, 'A')
  assert.equal(ipv4Class(v4('128.0.0.1')).name, 'B')
  assert.equal(ipv4Class(v4('191.255.0.1')).name, 'B')
  assert.equal(ipv4Class(v4('192.0.0.1')).name, 'C')
  assert.equal(ipv4Class(v4('224.0.0.1')).name, 'D (multicast)')
  assert.equal(ipv4Class(v4('240.0.0.1')).name, 'E (reserved)')
})

test('MAC address from a modified EUI-64 interface id', () => {
  assert.equal(macFromEui64(v6('fe80::21a:2bff:fe3c:4d5e')), '00:1a:2b:3c:4d:5e')
  assert.equal(macFromEui64(v6('fe80::1')), null)
})

test('range to CIDR: known answers', () => {
  const blocks = (a, b, bits = 32, parse = v4, format = formatIPv4) => rangeToCidrs(parse(a), parse(b), bits).map(x => `${format(x.value)}/${x.prefix}`)
  assert.deepEqual(blocks('192.168.1.5', '192.168.1.20'), ['192.168.1.5/32', '192.168.1.6/31', '192.168.1.8/29', '192.168.1.16/30', '192.168.1.20/32'])
  assert.deepEqual(blocks('0.0.0.0', '255.255.255.255'), ['0.0.0.0/0'])
  assert.deepEqual(blocks('10.0.0.0', '10.0.3.255'), ['10.0.0.0/22'])
  assert.deepEqual(blocks('10.0.0.7', '10.0.0.7'), ['10.0.0.7/32'])
  assert.deepEqual(blocks('255.255.255.255', '255.255.255.255'), ['255.255.255.255/32'])
  const nearlyAll = blocks('192.168.0.1', '192.168.0.254')
  assert.equal(nearlyAll.length, 14)
  assert.deepEqual(nearlyAll, [
    '192.168.0.1/32', '192.168.0.2/31', '192.168.0.4/30', '192.168.0.8/29', '192.168.0.16/28', '192.168.0.32/27', '192.168.0.64/26',
    '192.168.0.128/26', '192.168.0.192/27', '192.168.0.224/28', '192.168.0.240/29', '192.168.0.248/30', '192.168.0.252/31', '192.168.0.254/32',
  ])
  assert.deepEqual(blocks('::', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 128, v6, formatIPv6), ['::/0'])
  assert.deepEqual(blocks('2001:db8::1', '2001:db8::ff', 128, v6, formatIPv6), [
    '2001:db8::1/128', '2001:db8::2/127', '2001:db8::4/126', '2001:db8::8/125', '2001:db8::10/124', '2001:db8::20/123', '2001:db8::40/122', '2001:db8::80/121',
  ])
  assert.throws(() => rangeToCidrs(5n, 4n, 32), /must not be after/)
})

test('range to CIDR: blocks are aligned, contiguous, exact and minimal (random ranges)', () => {
  const rand = prng(32)
  for (const bits of [32, 128]) {
    for (let i = 0; i < 400; i++) {
      const width = BigInt(bits)
      const pick = () => (bits === 32 ? randomV4(rand) : randomV6(rand))
      let a = pick()
      let b = rand() < 0.3 ? a + BigInt(Math.floor(rand() * 5000)) : pick()
      const max = (1n << width) - 1n
      if (b > max) b = max
      if (a > b) [a, b] = [b, a]
      const list = rangeToCidrs(a, b, bits)
      assert.equal(list[0].value, a)
      let expectNext = a
      for (const block of list) {
        assert.equal(block.value & hostMask(block.prefix, bits), 0n, 'aligned')
        assert.equal(block.value, expectNext, 'contiguous')
        expectNext = block.value + blockSize(block.prefix, bits)
      }
      assert.equal(expectNext - 1n, b, 'ends exactly at the end address')
      for (let k = 1; k < list.length; k++) {
        const [x, y] = [list[k - 1], list[k]]
        const mergeable = x.prefix === y.prefix && x.prefix > 0 && (x.value & hostMask(x.prefix - 1, bits)) === 0n
        assert.equal(mergeable, false, 'no two neighbours could be one block')
      }
      assert.ok(list.length <= 2 * bits)
    }
  }
})

test('merging ranges', () => {
  const r = (start, end) => ({ start: BigInt(start), end: BigInt(end) })
  assert.deepEqual(mergeRanges([r(1, 5), r(3, 10), r(12, 15), r(11, 11)]), [r(1, 15)])
  assert.deepEqual(mergeRanges([r(20, 30), r(1, 5)]), [r(1, 5), r(20, 30)])
  assert.deepEqual(mergeRanges([r(1, 5), r(7, 9)]), [r(1, 5), r(7, 9)])
  assert.deepEqual(mergeRanges([r(1, 10), r(2, 3)]), [r(1, 10)])
  assert.deepEqual(mergeRanges([]), [])
})

test('splitting a network into equal subnets', () => {
  const { total, subnets } = splitNetwork(v4('192.168.0.0'), 24, 26, 32)
  assert.equal(total, 4n)
  assert.deepEqual(subnets.map(s => formatIPv4(s.value)), ['192.168.0.0', '192.168.0.64', '192.168.0.128', '192.168.0.192'])
  const capped = splitNetwork(v4('10.0.0.0'), 8, 32, 32, 512)
  assert.equal(capped.total, 1n << 24n)
  assert.equal(capped.subnets.length, 512)
  assert.equal(splitNetwork(0n, 0, 0, 32).total, 1n)
  const v6split = splitNetwork(v6('2001:db8::'), 48, 64, 128, 3)
  assert.equal(v6split.total, 65536n)
  assert.deepEqual(v6split.subnets.map(s => formatIPv6(s.value)), ['2001:db8::', '2001:db8:0:1::', '2001:db8:0:2::'])
  assert.throws(() => splitNetwork(0n, 24, 33, 32), IpError)
  assert.throws(() => splitNetwork(0n, 24, 20, 32), IpError)
  // The children partition the parent exactly.
  for (const [prefix, next] of [[24, 27], [16, 20], [0, 4], [30, 32]]) {
    const network = networkFor(v4('172.16.5.9'), prefix)
    const { subnets: kids } = splitNetwork(network, prefix, next, 32)
    let cursor = network
    for (const kid of kids) {
      assert.equal(kid.value, cursor)
      cursor += blockSize(next, 32)
    }
    assert.equal(cursor - 1n, network + blockSize(prefix, 32) - 1n)
  }
})

function networkFor(value, prefix) {
  return value & prefixMask(prefix, 32)
}

test('prefix for a host count', () => {
  assert.equal(prefixForHosts(50), 26)
  assert.equal(prefixForHosts(62), 26)
  assert.equal(prefixForHosts(63), 25)
  assert.equal(prefixForHosts(1), 30)
  assert.equal(prefixForHosts(2), 30)
  assert.equal(prefixForHosts(2, { p2p: true }), 31)
  assert.equal(prefixForHosts(1, { p2p: true }), 32)
  assert.equal(prefixForHosts(254), 24)
  assert.equal(prefixForHosts(255), 23)
  assert.equal(prefixForHosts(4294967294), 0)
  assert.throws(() => prefixForHosts(4294967295), /do not fit/)
  assert.throws(() => prefixForHosts(0), /at least one host/)
  assert.equal(prefixForHosts(256, { bits: 128 }), 120)
  assert.equal(prefixForHosts(1, { bits: 128 }), 128)
})

test('VLSM allocation', () => {
  const needs = [{ name: 'Sales', hosts: 60 }, { name: 'Engineering', hosts: 28 }, { name: 'Guests', hosts: 12 }, { name: 'Link', hosts: 2 }]
  const out = allocateVlsm(v4('192.168.0.0'), 24, needs)
  assert.deepEqual(out.allocations.map(a => `${a.name} ${formatIPv4(a.value)}/${a.prefix}`), [
    'Sales 192.168.0.0/26', 'Engineering 192.168.0.64/27', 'Guests 192.168.0.96/28', 'Link 192.168.0.112/30',
  ])
  assert.equal(out.used, 116n)
  assert.deepEqual(out.free.map(f => `${formatIPv4(f.value)}/${f.prefix}`), ['192.168.0.116/30', '192.168.0.120/29', '192.168.0.128/25'])
  // Smaller requests listed first still go after the big ones, keeping every block aligned.
  const reordered = allocateVlsm(v4('10.0.0.0'), 24, [{ name: 'small', hosts: 2 }, { name: 'big', hosts: 100 }])
  assert.deepEqual(reordered.allocations.map(a => `${a.name} ${formatIPv4(a.value)}/${a.prefix}`), ['big 10.0.0.0/25', 'small 10.0.0.128/30'])
  const p2p = allocateVlsm(v4('10.0.0.0'), 30, [{ name: 'a', hosts: 2 }, { name: 'b', hosts: 2 }], { p2p: true })
  assert.deepEqual(p2p.allocations.map(a => `${formatIPv4(a.value)}/${a.prefix}`), ['10.0.0.0/31', '10.0.0.2/31'])
  assert.deepEqual(p2p.free, [])
  assert.throws(() => allocateVlsm(v4('192.168.0.0'), 24, [{ name: 'a', hosts: 200 }, { name: 'b', hosts: 100 }]), /need 384 addresses/)
})
