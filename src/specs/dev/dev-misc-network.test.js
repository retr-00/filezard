import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  subnetCalculator, ipv6Calculator, subnetSplitter, ipRangeToCidr, ipAddressConverter, parseNeeds, parseRangeLine,
  parseIPv4Any, ipv4Formats,
} from './dev-misc-network.js'
import { specValues, visibleOptions } from '../util.js'
import { parseIPv4, formatIPv4 } from './dev-misc-ip.js'

const resultMap = out => Object.fromEntries((out.results || []).map(r => [r.label, r.value]))
const primary = out => (out.results || []).filter(r => r.primary).map(r => r.label)

const subnet = overrides => subnetCalculator.compute(specValues(subnetCalculator, overrides))
const ipv6 = overrides => ipv6Calculator.compute(specValues(ipv6Calculator, overrides))
const split = overrides => subnetSplitter.compute(specValues(subnetSplitter, overrides))
const convert = overrides => ipAddressConverter.compute(specValues(ipAddressConverter, overrides))
const toCidr = (input, overrides) => ipRangeToCidr.run(input, specValues(ipRangeToCidr, overrides))

test('subnet calculator: default /26', () => {
  const out = subnet({})
  const r = resultMap(out)
  assert.equal(r.Network, '192.168.1.128/26')
  assert.equal(r['Usable host range'], '192.168.1.129 – 192.168.1.190')
  assert.equal(r['Usable hosts'], '62')
  assert.equal(r['Broadcast address'], '192.168.1.191')
  assert.equal(r['Subnet mask'], '255.255.255.192')
  assert.equal(r['Wildcard mask'], '0.0.0.63')
  assert.equal(r['Total addresses'], '64')
  assert.equal(r['Address type'], 'Private network (RFC 1918)')
  assert.equal(r['Reverse DNS name'], '130.1.168.192.in-addr.arpa')
  assert.equal(r['Address in hex'], '0xC0A80182')
  assert.equal(r['Address as a number'], '3232235906')
  assert.equal(r['IPv4-mapped IPv6'], '::ffff:192.168.1.130')
  assert.deepEqual(primary(out), ['Network', 'Usable host range', 'Usable hosts'])
  assert.deepEqual(out.table.rows[0], ['Address', '192.168.1.130', '11000000.10101000.00000001.10|000010'])
  assert.match(out.note, /not routed on the public internet/)
})

test('subnet calculator: /0, /31, /32 and masks', () => {
  const all = resultMap(subnet({ address: '0.0.0.0/0' }))
  assert.equal(all['Usable hosts'], '4,294,967,294')
  assert.equal(all['Total addresses'], '4,294,967,296 (2^32)')
  assert.equal(all['Usable host range'], '0.0.0.1 – 255.255.255.254')
  assert.equal(all['Broadcast address'], '255.255.255.255')
  assert.equal(all['Subnet mask'], '0.0.0.0')
  assert.equal(all['Wildcard mask'], '255.255.255.255')

  const p2p = subnet({ address: '10.0.0.1/31' })
  const r31 = resultMap(p2p)
  assert.equal(r31.Network, '10.0.0.0/31')
  assert.equal(r31['Usable host range'], '10.0.0.0 – 10.0.0.1')
  assert.equal(r31['Usable hosts'], '2')
  assert.equal(r31['Broadcast address'], 'None (/31 point-to-point link)')
  assert.match(p2p.note, /RFC 3021/)

  const host = subnet({ address: '8.8.8.8/32' })
  const r32 = resultMap(host)
  assert.equal(r32.Host, '8.8.8.8')
  assert.equal(r32['Usable hosts'], '1')
  assert.equal(r32['Broadcast address'], 'None (single address)')
  assert.equal(r32['Address type'], 'Public (globally routable)')
  assert.match(host.note, /single address/)

  assert.equal(resultMap(subnet({ address: '10.20.30.40 255.255.0.0' })).Network, '10.20.0.0/16')
  assert.equal(resultMap(subnet({ address: '10.20.30.40', mask: 8 })).Network, '10.0.0.0/8')
  assert.equal(resultMap(subnet({ address: '10.20.30.40', mask: 8 }))['Usable hosts'], '16,777,214')
  assert.match(subnet({ address: '224.0.0.1/24' }).note, /group of receivers/)
})

test('subnet calculator: the mask select shows only when needed', () => {
  const keys = address => visibleOptions(subnetCalculator, specValues(subnetCalculator, { address })).map(o => o.key)
  assert.deepEqual(keys('10.0.0.1'), ['address', 'mask'])
  assert.deepEqual(keys('10.0.0.1/8'), ['address'])
  assert.deepEqual(keys('10.0.0.1 255.0.0.0'), ['address'])
  assert.deepEqual(keys('2001:db8::1'), ['address'])
})

test('subnet calculator: IPv6, errors and empty input', () => {
  const six = subnet({ address: '2001:db8::1' })
  assert.equal(resultMap(six).Network, '2001:db8::/64')
  assert.match(six.note, /\/64 is used/)
  assert.match(subnet({ address: '300.1.1.1/24' }).error, /larger than 255/)
  assert.match(subnet({ address: '10.0.0.1/0.0.0.255' }).error, /wildcard/)
  assert.match(subnet({ address: '10.0.0.1/40' }).error, /0 to 32/)
  assert.ok(subnet({ address: '' }).note)
  assert.equal(subnet({ address: '' }).error, undefined)
})

test('IPv6 calculator: default documentation address', () => {
  const out = ipv6({})
  const r = resultMap(out)
  assert.equal(r['Address (shortest form)'], '2001:db8:85a3::8a2e:370:7334')
  assert.equal(r.Network, '2001:db8:85a3::/64')
  assert.equal(r['Expanded address'], '2001:0db8:85a3:0000:0000:8a2e:0370:7334')
  assert.equal(r['Addresses in the network'], '18,446,744,073,709,551,616 (2^64)')
  assert.equal(r['/64 subnets in the network'], '1')
  assert.equal(r['First address'], '2001:db8:85a3::')
  assert.equal(r['Last address'], '2001:db8:85a3:0:ffff:ffff:ffff:ffff')
  assert.equal(r['Address type'], 'Documentation (RFC 3849)')
  assert.equal(r['Interface identifier (last 64 bits)'], '0000:8a2e:0370:7334')
  assert.equal(r['Reverse DNS zone'], '0.0.0.0.3.a.5.8.8.b.d.0.1.0.0.2.ip6.arpa')
  assert.equal(out.table.rows.length, 8)
  assert.deepEqual(out.table.rows[3], ['4', '0000', '0', '0000000000000000', 'network'])
  assert.deepEqual(out.table.rows[4], ['5', '0000', '0', '0000000000000000', 'host'])
})

test('IPv6 calculator: special addresses', () => {
  const all = resultMap(ipv6({ address: '::/0' }))
  assert.equal(all['Addresses in the network'], '340,282,366,920,938,463,463,374,607,431,768,211,456 (2^128)')
  assert.equal(all['/64 subnets in the network'], '18,446,744,073,709,551,616 (2^64)')
  assert.equal(all['Address (shortest form)'], '::')
  assert.equal(all['Address type'], 'Unspecified address')

  const loop = resultMap(ipv6({ address: '::1/128' }))
  assert.equal(loop['Address type'], 'Loopback')
  assert.equal(loop['Addresses in the network'], '1')

  const mapped = resultMap(ipv6({ address: '::ffff:192.0.2.1/128' }))
  assert.equal(mapped['Address (shortest form)'], '::ffff:192.0.2.1')
  assert.equal(mapped['Embedded IPv4'], '192.0.2.1')
  assert.equal(mapped['Address type'], 'IPv4-mapped')
  assert.equal(mapped['Expanded address'], '0000:0000:0000:0000:0000:ffff:c000:0201')

  const nat64 = resultMap(ipv6({ address: '64:ff9b::192.0.2.33/96' }))
  assert.equal(nat64['Address (shortest form)'], '64:ff9b::c000:221')
  assert.equal(nat64['With dotted IPv4'], '64:ff9b::192.0.2.33')

  const eui = resultMap(ipv6({ address: 'fe80::21a:2bff:fe3c:4d5e%eth0/64' }))
  assert.equal(eui['MAC address (from EUI-64)'], '00:1a:2b:3c:4d:5e')
  assert.equal(eui['Address (shortest form)'], 'fe80::21a:2bff:fe3c:4d5e%eth0')
  assert.equal(eui['Zone (interface)'], 'eth0')

  const multicast = resultMap(ipv6({ address: 'ff02::1/128' }))
  assert.equal(multicast['Address type'], 'Multicast (link-local scope)')

  const teredo = resultMap(ipv6({ address: '2001:0:4136:e378:8000:63bf:3fff:fdd2/128' }))
  assert.equal(teredo['Teredo client IPv4'], '192.0.2.45')
  assert.equal(teredo['Teredo server'], '65.54.227.120')
  assert.equal(teredo['Teredo client port'], '40000')
})

test('IPv6 calculator: prefix input, IPv4 input and errors', () => {
  const p48 = resultMap(ipv6({ address: '2001:db8:1234:5678::1', prefix: 48 }))
  assert.equal(p48.Network, '2001:db8:1234::/48')
  assert.equal(p48['/64 subnets in the network'], '65,536')
  assert.match(ipv6({ address: '2001:db8::1', prefix: 129 }).error, /0 to 128/)
  assert.match(ipv6({ address: '2001:db8::1', prefix: 12.5 }).error, /whole number/)
  const fromV4 = ipv6({ address: '192.0.2.1' })
  assert.equal(resultMap(fromV4)['Address (shortest form)'], '::ffff:192.0.2.1')
  assert.equal(resultMap(fromV4).Network, '::ffff:192.0.2.1/128')
  assert.match(fromV4.note, /IPv4-mapped/)
  assert.match(ipv6({ address: '1::2::3/64' }).error, /more than once/)
  assert.ok(ipv6({ address: '  ' }).note)
  const keys = address => visibleOptions(ipv6Calculator, specValues(ipv6Calculator, { address })).map(o => o.key)
  assert.deepEqual(keys('2001:db8::/32'), ['address'])
  assert.deepEqual(keys('2001:db8::'), ['address', 'prefix'])
})

test('subnet splitter: equal splits', () => {
  const out = split({})
  const r = resultMap(out)
  assert.equal(r.Subnets, '4 × /26')
  assert.equal(r['Usable hosts each'], '62')
  assert.equal(r['Subnet mask'], '255.255.255.192')
  assert.deepEqual(out.table.rows, [
    ['1', '192.168.0.0/26', '192.168.0.1 – 192.168.0.62', '192.168.0.63'],
    ['2', '192.168.0.64/26', '192.168.0.65 – 192.168.0.126', '192.168.0.127'],
    ['3', '192.168.0.128/26', '192.168.0.129 – 192.168.0.190', '192.168.0.191'],
    ['4', '192.168.0.192/26', '192.168.0.193 – 192.168.0.254', '192.168.0.255'],
  ])

  const five = split({ count: 5 })
  assert.equal(resultMap(five).Subnets, '8 × /27')
  assert.match(five.note, /5 becomes 8/)

  assert.equal(resultMap(split({ mode: 'prefix', newPrefix: 28 })).Subnets, '16 × /28')
  assert.equal(resultMap(split({ mode: 'hosts', hosts: 50 })).Subnets, '4 × /26')
  assert.equal(resultMap(split({ mode: 'hosts', hosts: 254 })).Subnets, '1 × /24')
  assert.match(split({ mode: 'hosts', hosts: 300 }).error, /at most 254/)
  assert.match(split({ mode: 'prefix', newPrefix: 24 }).error, /longer than \/24/)
  assert.match(split({ mode: 'prefix', newPrefix: 40 }).error, /up to 32/)
  assert.match(split({ count: 512 }).error, /cannot be split into 512/)
  assert.match(split({ count: 1 }).error, /at least 2/)

  const p2p = split({ network: '10.0.0.0/30', mode: 'prefix', newPrefix: 31 })
  assert.deepEqual(p2p.table.rows, [['1', '10.0.0.0/31', '10.0.0.0 – 10.0.0.1', '—'], ['2', '10.0.0.2/31', '10.0.0.2 – 10.0.0.3', '—']])
})

test('subnet splitter: big splits are capped and IPv6 works', () => {
  const big = split({ network: '10.0.0.0/8', mode: 'prefix', newPrefix: 32 })
  assert.equal(resultMap(big).Subnets, '16,777,216 × /32')
  assert.equal(big.table.rows.length, 512)
  assert.match(big.note, /first 512 of 16,777,216/)

  const six = split({ network: '2001:db8::/48', mode: 'prefix', newPrefix: 64 })
  assert.equal(resultMap(six).Subnets, '65,536 × /64')
  assert.equal(resultMap(six)['Addresses each'], '18,446,744,073,709,551,616')
  assert.deepEqual(six.table.rows[1], ['2', '2001:db8:0:1::/64', '2001:db8:0:1::', '2001:db8:0:1:ffff:ffff:ffff:ffff'])
  // 256 addresses need /120, and a /64 holds 2^56 of those.
  assert.equal(resultMap(split({ network: '2001:db8::/64', mode: 'hosts', hosts: 256 })).Subnets, '72,057,594,037,927,936 × /120')
})

test('subnet splitter: host bits, missing prefix and errors', () => {
  const moved = split({ network: '192.168.0.77/24' })
  assert.match(moved.note, /host bits set/)
  assert.match(split({ network: '192.168.0.0' }).error, /Add a prefix length/)
  assert.ok(split({ network: '' }).note)
  const keys = mode => visibleOptions(subnetSplitter, specValues(subnetSplitter, { mode })).map(o => o.key)
  assert.deepEqual(keys('count'), ['network', 'mode', 'count'])
  assert.deepEqual(keys('vlsm'), ['network', 'mode', 'needs', 'p2p'])
})

test('subnet splitter: VLSM', () => {
  const out = split({ mode: 'vlsm' })
  assert.equal(resultMap(out).Subnets, '4')
  assert.equal(resultMap(out)['Addresses used'], '116 of 256 (45.31%)')
  assert.equal(resultMap(out)['Free blocks'], '192.168.0.116/30, 192.168.0.120/29, 192.168.0.128/25')
  assert.deepEqual(out.table.rows[0], ['Sales', '60', '192.168.0.0/26', '192.168.0.1 – 192.168.0.62', '192.168.0.63', '62'])
  assert.deepEqual(out.table.rows[3], ['Router link', '2', '192.168.0.112/30', '192.168.0.113 – 192.168.0.114', '192.168.0.115', '2'])
  assert.equal(out.table.rows.length, 7)

  const p2p = split({ mode: 'vlsm', needs: 'A 2\nB 2', network: '10.0.0.0/30', p2p: true })
  assert.deepEqual(p2p.table.rows.map(r => r[2]), ['10.0.0.0/31', '10.0.0.2/31'])

  assert.match(split({ mode: 'vlsm', needs: '200\n100' }).error, /need 384 addresses/)
  assert.match(split({ mode: 'vlsm', network: '2001:db8::/48' }).error, /IPv4/)
  assert.match(split({ mode: 'vlsm', needs: '' }).error, /List the subnets/)
  const skipped = split({ mode: 'vlsm', needs: 'Office 20\nno number here' })
  assert.match(skipped.note, /Skipped: Line 2/)
})

test('VLSM request parsing', () => {
  assert.deepEqual(parseNeeds('Sales 60\nFloor 2: 30 hosts\n\n# comment\n12'), {
    needs: [{ name: 'Sales', hosts: 60 }, { name: 'Floor 2', hosts: 30 }, { name: 'Subnet 3', hosts: 12 }],
    problems: [],
  })
  assert.deepEqual(parseNeeds('60, 28, 12').needs.map(n => n.hosts), [60, 28, 12])
  assert.deepEqual(parseNeeds('Lab = 0').problems, ['Line 1 needs at least one host.'])
  assert.deepEqual(parseNeeds('hello').problems, ['Line 1 ("hello") has no host count.'])
})

test('IP range to CIDR: sample and options', () => {
  const out = toCidr(ipRangeToCidr.input.sample, {})
  const lines = out.output.split('\n')
  assert.deepEqual(lines.slice(0, 6), ['192.168.1.5/32', '192.168.1.6/31', '192.168.1.8/29', '192.168.1.16/30', '192.168.1.20/32', '10.0.0.0/22'])
  assert.equal(lines.at(-1), '2001:db8::80/121')
  assert.deepEqual(out.stats.map(s => [s.label, s.value]), [['Ranges', '4'], ['CIDR blocks', '28'], ['IPv4 addresses', '1,294'], ['IPv6 addresses', '255']])
  assert.deepEqual(out.table.rows[0], ['192.168.1.5 - 192.168.1.20', '192.168.1.5/32', '1'])
  assert.deepEqual(out.table.rows[1], ['', '192.168.1.6/31', '2'])

  const merged = toCidr('10.0.0.0 - 10.0.0.127\n10.0.0.128 - 10.0.0.255\n10.0.0.100 - 10.0.0.110', { merge: true })
  assert.equal(merged.output, '10.0.0.0/24')
  assert.equal(merged.stats[0].label, 'Merged ranges')

  assert.equal(toCidr('0.0.0.0 - 255.255.255.255').output, '0.0.0.0/0')
  assert.equal(toCidr('10.1.1.1').output, '10.1.1.1/32')
  assert.equal(toCidr('10.1.1.77/24').output, '10.1.1.0/24')
  assert.equal(toCidr(':: - ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff').output, '::/0')
  const swapped = toCidr('10.0.0.255 - 10.0.0.0')
  assert.equal(swapped.output, '10.0.0.0/24')
  assert.match(swapped.note, /swapped/)
})

test('IP range to CIDR: separators, bad lines and edge cases', () => {
  for (const line of ['10.0.0.0-10.0.0.3', '10.0.0.0 – 10.0.0.3', '10.0.0.0 to 10.0.0.3', '10.0.0.0 10.0.0.3', '10.0.0.0, 10.0.0.3']) {
    assert.equal(toCidr(line).output, '10.0.0.0/30', line)
  }
  const partial = toCidr('10.0.0.0 - 10.0.0.3\nnot an address\n# comment\n\n10.0.0.4 - 2001:db8::1')
  assert.equal(partial.output, '10.0.0.0/30')
  assert.match(partial.note, /Skipped 2 lines/)
  assert.match(toCidr('garbage').error, /No valid ranges/)
  assert.match(toCidr('Hello world 123').error, /No valid ranges/)
  assert.ok(toCidr('   ').error)
  assert.throws(() => parseRangeLine('1.1.1.1 - 2.2.2.2 - 3.3.3.3'), /two addresses/)
  assert.deepEqual(parseRangeLine('10.0.0.5 - 10.0.0.1'), { version: 4, start: parseIPv4('10.0.0.1'), end: parseIPv4('10.0.0.5'), swapped: true })
})

test('IP range to CIDR: at most 10,000 input lines are read', () => {
  const out = toCidr(Array(10005).fill('10.0.0.1').join('\n'))
  assert.equal(out.output.split('\n').length, 10000)
  assert.match(out.note, /Only the first 10,000 ranges were read\./)
})

test('IP range to CIDR: huge inputs stop at the block limit and say so', () => {
  // Each range leaves out the first and last address of a /48, which takes 158 blocks.
  const input = Array.from({ length: 200 }, (_, i) => `2001:db8:${i.toString(16)}::1 - 2001:db8:${i.toString(16)}:ffff:ffff:ffff:ffff:fffe`).join('\n')
  const out = toCidr(input)
  assert.equal(out.output.split('\n').length, 20000)
  assert.equal(out.table.rows.length, 2000)
  assert.match(out.note, /Only the first 20,000 blocks are listed; \d+ more ranges were not converted\./)
})

test('IP address converter: dotted input', () => {
  const out = convert({})
  const r = resultMap(out)
  assert.equal(r['Whole number (decimal)'], '3232235786')
  assert.equal(r.Hexadecimal, '0xC0A8010A')
  assert.equal(r['Binary (dotted)'], '11000000.10101000.00000001.00001010')
  assert.equal(r['Binary (32 bits)'], '11000000101010000000000100001010')
  assert.equal(r['Dotted hexadecimal'], '0xC0.0xA8.0x01.0x0A')
  assert.equal(r.Octal, '030052000412')
  assert.equal(r['Dotted octal'], '0300.0250.01.012')
  assert.equal(r['IPv4-mapped IPv6'], '::ffff:192.168.1.10 (::ffff:c0a8:10a)')
  assert.equal(r['6to4 prefix'], '2002:c0a8:10a::/48')
  assert.equal(r['NAT64 (64:ff9b::/96)'], '64:ff9b::c0a8:10a (64:ff9b::192.168.1.10)')
  assert.deepEqual(primary(out), ['Whole number (decimal)', 'Hexadecimal', 'Binary (dotted)'])
  assert.equal(out.note, 'Read as dotted decimal.')
})

test('IP address converter: other forms are detected', () => {
  const dotted = input => resultMap(convert({ address: input }))['Dotted decimal']
  assert.equal(dotted('3232235786'), '192.168.1.10')
  assert.equal(dotted('0xC0A8010A'), '192.168.1.10')
  assert.equal(dotted('0xc0a8010a'), '192.168.1.10')
  assert.equal(dotted('11000000101010000000000100001010'), '192.168.1.10')
  assert.equal(dotted('0b11000000101010000000000100001010'), '192.168.1.10')
  assert.equal(dotted('11000000.10101000.00000001.00001010'), '192.168.1.10')
  assert.equal(dotted('0xC0.0xA8.0x01.0x0A'), '192.168.1.10')
  assert.equal(dotted('0300.0250.01.012'), '192.168.1.10')
  assert.equal(dotted('::ffff:192.168.1.10'), '192.168.1.10')
  assert.equal(dotted('0'), '0.0.0.0')
  assert.equal(dotted('4294967295'), '255.255.255.255')
  assert.equal(resultMap(convert({ address: '3232235786' }))['Dotted decimal'], '192.168.1.10')
  assert.deepEqual(primary(convert({ address: '3232235786' })), ['Dotted decimal', 'Hexadecimal', 'Binary (dotted)'])
  const ambiguous = convert({ address: '010.010.010.010' })
  assert.equal(resultMap(ambiguous)['Whole number (decimal)'], '168430090')
  assert.match(ambiguous.note, /which gives 8\.8\.8\.8/)
  assert.equal(resultMap(convert({ address: '010.010.010.010', from: 'octal' }))['Whole number (decimal)'], '134744072')
  assert.equal(resultMap(convert({ address: '030052000412', from: 'octal' }))['Dotted decimal'], '192.168.1.10')
  assert.equal(resultMap(convert({ address: 'C0A8010A', from: 'hex' }))['Dotted decimal'], '192.168.1.10')
  assert.equal(resultMap(convert({ address: 'C0.A8.1.A', from: 'hex' }))['Dotted decimal'], '192.168.1.10')
  assert.equal(resultMap(convert({ address: '1100 0000 1010 1000 0000 0001 0000 1010', from: 'binary' }))['Dotted decimal'], '192.168.1.10')
  assert.equal(resultMap(convert({ address: '192.168.001.010', from: 'dotted' }))['Whole number (decimal)'], '3232235786')
})

test('IP address converter: errors', () => {
  assert.match(convert({ address: '4294967296' }).error, /larger than the biggest/)
  assert.match(convert({ address: '1.2.3' }).error, /not an IPv4 address/)
  assert.match(convert({ address: '2001:db8::1' }).error, /no IPv4 address inside/)
  assert.match(convert({ address: '0x1FFFFFFFF' }).error, /larger than the biggest/)
  assert.match(convert({ address: '1.2.3.999', from: 'dotted' }).error, /0 to 255/)
  assert.match(convert({ address: '0400.0.0.0', from: 'octal' }).error, /0 to 255/)
  assert.match(convert({ address: 'Hello world 123' }).error, /not an IPv4 address/)
  assert.ok(convert({ address: '' }).note)
})

test('IP address converter: every output form reads back to the same address', () => {
  let seed = 7
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  const values = [0n, 1n, 255n, 4294967295n, parseIPv4('10.0.0.1')]
  for (let i = 0; i < 300; i++) values.push(BigInt(Math.floor(next() * 2 ** 32)))
  for (const value of values) {
    const f = ipv4Formats(value)
    const read = (text, from = 'auto') => parseIPv4Any(text, from).value
    assert.equal(read(f.dotted), value)
    assert.equal(read(f.integer), value)
    assert.equal(read(f.hex), value)
    assert.equal(read(f['dotted-hex']), value)
    assert.equal(read(f.binary), value)
    assert.equal(read(f['dotted-binary']), value)
    assert.equal(read(f.octal, 'octal'), value)
    assert.equal(read(f['dotted-octal'], 'octal'), value)
    assert.equal(read(f.mapped), value)
    assert.equal(read(f.nat64Dotted), value)
    assert.equal(formatIPv4(value), f.dotted)
  }
})

// CalcTool shows a copy button on primary results and on rows with copy: true.
const copyable = out => (out.results || []).filter(r => r.primary || r.copy).map(r => r.label)

test('copy buttons: addresses, masks, codes and DNS names, not counts or descriptions', () => {
  assert.deepEqual(copyable(subnet({})), [
    'Network', 'Usable host range', 'Usable hosts', 'Address', 'Network address', 'Broadcast address', 'First usable host', 'Last usable host',
    'Subnet mask', 'Wildcard mask', 'Address in hex', 'Address as a number', 'Reverse DNS name', 'IPv4-mapped IPv6',
  ])
  // A /31 or /32 has no broadcast address: that row is a description then.
  assert.equal(resultMap(subnet({ address: '10.0.0.1/32' }))['Broadcast address'], 'None (single address)')
  assert.ok(!copyable(subnet({ address: '10.0.0.1/32' })).includes('Broadcast address'))
  assert.ok(!copyable(subnet({ address: '10.0.0.0/31' })).includes('Broadcast address'))

  assert.deepEqual(copyable(ipv6({})), [
    'Address (shortest form)', 'Network', 'Expanded address', 'First address', 'Last address', 'Network (expanded)',
    'Interface identifier (last 64 bits)', 'Reverse DNS name', 'Reverse DNS zone', 'Hex', 'As a number',
  ])
  const teredo = ipv6({ address: '2001:0:4136:e378:8000:63bf:3fff:fdd2/128' })
  assert.ok(['Teredo client IPv4', 'Teredo server'].every(label => copyable(teredo).includes(label)))
  assert.ok(!copyable(teredo).includes('Teredo client port'))
  assert.ok(copyable(ipv6({ address: 'fe80::21a:2bff:fe3c:4d5e%eth0/64' })).includes('MAC address (from EUI-64)'))
  assert.ok(copyable(ipv6({ address: '64:ff9b::192.0.2.33/96' })).includes('With dotted IPv4'))

  assert.deepEqual(copyable(split({})), ['Subnets', 'Usable hosts each', 'Network', 'Subnet mask'])
  const vlsm = split({ mode: 'vlsm' })
  assert.deepEqual(copyable(vlsm), ['Subnets', 'Addresses used', 'Network', 'Free blocks'])
  assert.notEqual(resultMap(vlsm)['Free blocks'], 'None')
  const full = split({ mode: 'vlsm', network: '10.0.0.0/30', needs: '2' })
  assert.equal(resultMap(full)['Free blocks'], 'None')
  assert.ok(!copyable(full).includes('Free blocks'), 'no button on "None"')

  // Every written form of the address, the input's own (normalised) form included; not the two-form rows.
  assert.deepEqual(copyable(convert({})), [
    'Whole number (decimal)', 'Hexadecimal', 'Binary (dotted)', 'Dotted decimal', 'Binary (32 bits)', 'Dotted hexadecimal', 'Octal', 'Dotted octal',
    '6to4 prefix', 'Reverse DNS name',
  ])
  assert.ok(!copyable(convert({})).includes('IPv4-mapped IPv6'))
  assert.ok(!copyable(convert({})).includes('NAT64 (64:ff9b::/96)'))
})
