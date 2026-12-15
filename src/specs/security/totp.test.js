import { test } from 'node:test'
import assert from 'node:assert/strict'
import { utf8, toBase32, fromBase32 } from './encoding.js'
import {
  hotp, totp, counterBytes, timeStep, secondsLeft, checkCode, groupCode, newSecret, parseOtpInput, buildOtpauthUri, totpOptions,
} from './totp.js'
import { optionDefaults } from '../util.js'

// RFC 6238 Appendix B. Each hash uses its own seed: the ASCII digits repeated to
// 20 bytes (SHA-1), 32 bytes (SHA-256) and 64 bytes (SHA-512).
const SEEDS = {
  'SHA-1': utf8('12345678901234567890'),
  'SHA-256': utf8('12345678901234567890123456789012'),
  'SHA-512': utf8('1234567890123456789012345678901234567890123456789012345678901234'),
}
const RFC6238 = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
]

test('RFC 6238 test vectors (8 digits, 30-second steps, three hashes)', async () => {
  for (const [time, sha1, sha256, sha512] of RFC6238) {
    assert.equal(await totp(SEEDS['SHA-1'], { time, digits: 8, algorithm: 'SHA-1' }), sha1, `SHA-1 at ${time}`)
    assert.equal(await totp(SEEDS['SHA-256'], { time, digits: 8, algorithm: 'SHA-256' }), sha256, `SHA-256 at ${time}`)
    assert.equal(await totp(SEEDS['SHA-512'], { time, digits: 8, algorithm: 'SHA-512' }), sha512, `SHA-512 at ${time}`)
  }
})

test('RFC 4226 HOTP test values (6 digits)', async () => {
  const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']
  for (let counter = 0; counter < 10; counter++) {
    assert.equal(await hotp(SEEDS['SHA-1'], counter), expected[counter], `counter ${counter}`)
  }
})

test('the counter is 8 bytes big-endian, including values above 2^32', () => {
  assert.deepEqual([...counterBytes(1)], [0, 0, 0, 0, 0, 0, 0, 1])
  assert.deepEqual([...counterBytes(0x27bc86aa)], [0, 0, 0, 0, 0x27, 0xbc, 0x86, 0xaa])
  assert.deepEqual([...counterBytes(2 ** 32 + 5)], [0, 0, 0, 1, 0, 0, 0, 5])
  assert.deepEqual([...counterBytes(2 ** 40 + 2 ** 33 + 258)], [0, 0, 1, 2, 0, 0, 1, 2])
  assert.equal(timeStep(20000000000, 30), 0x27bc86aa)
})

test('time steps and the countdown', () => {
  assert.equal(timeStep(59, 30), 1)
  assert.equal(timeStep(60, 30), 2)
  assert.equal(secondsLeft(60, 30), 30)
  assert.equal(secondsLeft(89.2, 30), 1)
  assert.equal(secondsLeft(61.5, 30), 29)
  assert.equal(secondsLeft(10, 60), 50)
})

test('checking a code allows one step of clock drift either way', async () => {
  const secret = SEEDS['SHA-1']
  const time = 1111111111
  const now = await totp(secret, { time })
  const before = await totp(secret, { time: time - 30 })
  const after = await totp(secret, { time: time + 30 })
  const old = await totp(secret, { time: time - 90 })
  assert.equal(await checkCode(secret, now, { time }), 0)
  assert.equal(await checkCode(secret, `${now.slice(0, 3)} ${now.slice(3)}`, { time }), 0)
  assert.equal(await checkCode(secret, before, { time }), -1)
  assert.equal(await checkCode(secret, after, { time }), 1)
  if (old !== now && old !== before && old !== after) assert.equal(await checkCode(secret, old, { time }), null)
  assert.equal(await checkCode(secret, '12345', { time }), null)
  assert.equal(await checkCode(secret, 'abcdef', { time }), null)
})

test('codes are grouped for reading', () => {
  assert.equal(groupCode('123456'), '123 456')
  assert.equal(groupCode('12345678'), '1234 5678')
  assert.equal(groupCode('1234567'), '123 4567')
})

test('new secrets are 160 random bits in Base32', () => {
  const s = newSecret()
  assert.match(s, /^[A-Z2-7]{32}$/)
  assert.equal(fromBase32(s).length, 20)
  assert.notEqual(newSecret(), s)
  // A new secret reads as a bare secret, with no settings or names, so the page keeps the issuer and account already there.
  const parsed = parseOtpInput(s)
  assert.deepEqual([parsed.issuer, parsed.account, parsed.settings], ['', '', {}])
})

test('a bare secret is read the way authenticator apps read it', () => {
  const base = toBase32(SEEDS['SHA-1'])
  assert.equal(base, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  const parsed = parseOtpInput('  gezd gnbv-gy3t qojq gezd gnbv gy3t qojq  ')
  assert.deepEqual(parsed.secret, SEEDS['SHA-1'])
  assert.equal(parsed.secretText, base)
  assert.deepEqual(parsed.settings, {})
  assert.throws(() => parseOtpInput(''), /Enter a secret key/)
  assert.throws(() => parseOtpInput('JBSWY3DP0'), /A–Z and the digits 2–7/)
})

test('otpauth links: label, issuer and settings', () => {
  const uri = 'otpauth://totp/ACME%20Co:jane%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ACME%20Co&algorithm=SHA256&digits=8&period=60'
  const parsed = parseOtpInput(uri)
  assert.equal(parsed.issuer, 'ACME Co')
  assert.equal(parsed.account, 'jane@example.com')
  assert.deepEqual(parsed.settings, { algorithm: 'SHA-256', digits: 8, period: 60 })
  assert.deepEqual(parsed.secret, SEEDS['SHA-1'])

  // A link without algorithm, digits or period means the Key URI defaults, so it
  // replaces settings left over from an earlier link instead of keeping them.
  const plain = parseOtpInput('otpauth://totp/bob?secret=JBSWY3DPEHPK3PXP')
  assert.equal(plain.issuer, '')
  assert.equal(plain.account, 'bob')
  assert.deepEqual(plain.settings, { algorithm: 'SHA-1', digits: 6, period: 30 })
  assert.deepEqual(parseOtpInput('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=8').settings, { algorithm: 'SHA-1', digits: 8, period: 30 })

  assert.throws(() => parseOtpInput('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1'), /counter-based/)
  assert.throws(() => parseOtpInput('otpauth://totp/x?issuer=a'), /no secret/)
  assert.throws(() => parseOtpInput('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&algorithm=MD5'), /not supported/)
  assert.throws(() => parseOtpInput('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=4'), /6, 7 or 8/)
  assert.throws(() => parseOtpInput('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&period=0'), /time step/)
  assert.throws(() => parseOtpInput('otpauth://totp/%E0%A4%A?secret=JBSWY3DPEHPK3PXP'), /not encoded correctly/)
})

test('links built here read back the same', () => {
  const settings = { algorithm: 'SHA-512', digits: 7, period: 45 }
  const uri = buildOtpauthUri({ secret: 'JBSWY3DPEHPK3PXP', issuer: 'My App & Co', account: 'me+test@example.com', ...settings })
  assert.ok(uri.startsWith('otpauth://totp/My%20App%20%26%20Co:me%2Btest%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=My%20App%20%26%20Co&algorithm=SHA512&digits=7&period=45'))
  const back = parseOtpInput(uri)
  assert.equal(back.issuer, 'My App & Co')
  assert.equal(back.account, 'me+test@example.com')
  assert.equal(back.secretText, 'JBSWY3DPEHPK3PXP')
  assert.deepEqual(back.settings, settings)
  assert.equal(buildOtpauthUri({ secret: 'AAAA' }), 'otpauth://totp/account?secret=AAAA&algorithm=SHA1&digits=6&period=30')
})

test('a second link without settings gives the default code, not the first link\'s', async () => {
  const first = parseOtpInput('otpauth://totp/A:a?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=SHA256&digits=8&period=60')
  const second = parseOtpInput('otpauth://totp/B:b?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  // What the page does: the second link's settings are merged over the first's.
  const settings = { ...first.settings, ...second.settings }
  assert.deepEqual(settings, { algorithm: 'SHA-1', digits: 6, period: 30 })
  // RFC 4226 counter 3 (time 90 s with 30 s steps) for the RFC seed.
  assert.equal(await totp(second.secret, { ...settings, time: 90 }), '969429')
})

test('the page options start at the common settings', () => {
  assert.deepEqual(optionDefaults(totpOptions), { digits: 6, period: 30, algorithm: 'SHA-1' })
})

test('an empty secret is refused before reaching Web Crypto', async () => {
  await assert.rejects(hotp(new Uint8Array(0), 1), /Enter a secret key/)
})
