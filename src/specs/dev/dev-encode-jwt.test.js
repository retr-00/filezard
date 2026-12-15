import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  base64UrlEncode, base64UrlDecode, pkcs1ToPkcs8, privateKeyFromPem, signBytes, signJwt, secretBytes, decodeJwt,
  relativeTime, formatClaimTime, tokenStatus, jwtDecoder, jwtGenerator, EXAMPLE_SECRET,
} from './dev-encode-jwt.js'
import { specValues } from '../util.js'

const utf8 = text => new TextEncoder().encode(text)
const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const pkcs8Pem = key => key.export({ type: 'pkcs8', format: 'pem' })
const ec = curve => crypto.generateKeyPairSync('ec', { namedCurve: curve })

// RFC 7515, Appendix A.1: the header and payload contain CR LF, so the exact segments are signed.
const RFC = {
  header: 'eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9',
  payload: 'eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ',
  key: 'AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow',
  signature: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
}

test('Base64url', () => {
  assert.equal(base64UrlEncode(Uint8Array.from([0xfb, 0xff, 0xbf, 0x01])), '-_-_AQ')
  assert.deepEqual(base64UrlDecode('-_-_AQ'), Uint8Array.from([0xfb, 0xff, 0xbf, 0x01]))
  assert.throws(() => base64UrlDecode('ab+c', 'The header'), /The header is not Base64url: it contains “\+”/)
  assert.throws(() => base64UrlDecode('abcde'), /not complete Base64url/)
})

test('HS256 matches RFC 7515 appendix A.1', async () => {
  const signature = await signBytes('HS256', secretBytes(RFC.key, 'base64'), utf8(`${RFC.header}.${RFC.payload}`))
  assert.equal(base64UrlEncode(signature), RFC.signature)
  const decoded = decodeJwt(`${RFC.header}.${RFC.payload}.${RFC.signature}`)
  assert.deepEqual(decoded.header, { typ: 'JWT', alg: 'HS256' })
  assert.deepEqual(decoded.payload, { iss: 'joe', exp: 1300819380, 'http://example.com/is_root': true })
})

test('HS384 and HS512 match node:crypto', async () => {
  for (const [alg, hash] of [['HS384', 'sha384'], ['HS512', 'sha512']]) {
    const secret = 'a much longer secret that is at least sixty-four bytes long for HS512!!'
    const token = await signJwt({ alg, typ: 'JWT' }, { sub: 'x', n: 'Grüße 👋' }, utf8(secret))
    const [h, p, s] = token.split('.')
    assert.equal(s, crypto.createHmac(hash, secret).update(`${h}.${p}`).digest('base64url'), alg)
  }
})

test('secrets as text, Base64 and hex', () => {
  assert.deepEqual(secretBytes('hi'), utf8('hi'))
  assert.deepEqual(secretBytes('aGk=', 'base64'), utf8('hi'))
  assert.deepEqual(secretBytes('aGk', 'base64'), utf8('hi'))
  assert.deepEqual(secretBytes('68 69', 'hex'), utf8('hi'))
  assert.throws(() => secretBytes('6', 'hex'), /not valid hex/)
  assert.throws(() => secretBytes('a!b', 'base64'), /not valid Base64/)
})

test('RS256, RS384 and RS512 signatures equal node:crypto byte for byte', async () => {
  const data = utf8('header.payload')
  for (const [alg, hash] of [['RS256', 'sha256'], ['RS384', 'sha384'], ['RS512', 'sha512']]) {
    const mine = await signBytes(alg, pkcs8Pem(rsa.privateKey), data)
    assert.deepEqual(Buffer.from(mine), crypto.sign(hash, data, rsa.privateKey), alg)
  }
})

test('PKCS#1 RSA keys are wrapped into PKCS#8', async () => {
  const pkcs1 = rsa.privateKey.export({ type: 'pkcs1', format: 'der' })
  const pkcs8 = rsa.privateKey.export({ type: 'pkcs8', format: 'der' })
  assert.deepEqual(Buffer.from(pkcs1ToPkcs8(new Uint8Array(pkcs1))), pkcs8)
  const pem = rsa.privateKey.export({ type: 'pkcs1', format: 'pem' })
  assert.match(pem, /BEGIN RSA PRIVATE KEY/)
  const data = utf8('abc')
  assert.deepEqual(Buffer.from(await signBytes('RS256', pem, data)), crypto.sign('sha256', data, rsa.privateKey))
})

test('PS256 and ES256/384/512 signatures verify with node:crypto', async () => {
  const data = utf8('header.payload')
  const ps = await signBytes('PS256', pkcs8Pem(rsa.privateKey), data)
  assert.ok(crypto.verify('sha256', data, { key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, ps))
  for (const [alg, curve, hash, size] of [['ES256', 'prime256v1', 'sha256', 64], ['ES384', 'secp384r1', 'sha384', 96], ['ES512', 'secp521r1', 'sha512', 132]]) {
    const pair = ec(curve)
    const sig = await signBytes(alg, pkcs8Pem(pair.privateKey), data)
    assert.equal(sig.length, size, `${alg} uses r‖s`)
    assert.ok(crypto.verify(hash, data, { key: pair.publicKey, dsaEncoding: 'ieee-p1363' }, sig), alg)
  }
})

test('keys that do not fit are explained', async () => {
  const p256 = pkcs8Pem(ec('prime256v1').privateKey)
  await assert.rejects(signBytes('ES384', p256, utf8('x')), /needs an EC private key on the P-384 curve/)
  await assert.rejects(signBytes('RS256', p256, utf8('x')), /needs an RSA private key/)
  await assert.rejects(signBytes('ES256', pkcs8Pem(rsa.privateKey), utf8('x')), /P-256/)
  assert.throws(() => privateKeyFromPem('nonsense'), /including the -----BEGIN/)
  assert.throws(() => privateKeyFromPem(rsa.publicKey.export({ type: 'spki', format: 'pem' })), /public key/)
  assert.throws(() => privateKeyFromPem(ec('prime256v1').privateKey.export({ type: 'sec1', format: 'pem' })), /older SEC1 format/)
  const encrypted = rsa.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'pw' })
  assert.throws(() => privateKeyFromPem(encrypted), /protected with a password/)
  assert.throws(() => privateKeyFromPem('-----BEGIN PRIVATE KEY-----\n!!!\n-----END PRIVATE KEY-----'), /damaged/)
})

test('a browser without the curve gets its own message', async () => {
  const subtle = globalThis.crypto.subtle
  const original = subtle.importKey
  subtle.importKey = async () => { throw new DOMException('Unsupported curve', 'NotSupportedError') }
  try {
    await assert.rejects(signBytes('ES512', pkcs8Pem(ec('secp521r1').privateKey), utf8('x')), /This browser cannot sign ES512 \(it does not support the P-521 curve\)/)
  } finally {
    subtle.importKey = original
  }
  assert.ok(await signBytes('ES256', pkcs8Pem(ec('prime256v1').privateKey), utf8('x')), 'importKey is restored')
})

test('decoding tokens', () => {
  const token = `${RFC.header}.${RFC.payload}.${RFC.signature}`
  assert.equal(decodeJwt(`Bearer ${token}`).kind, 'jws')
  assert.equal(decodeJwt(`  ${token}\n`).signature, RFC.signature)
  assert.throws(() => decodeJwt('abc.def'), /three parts .* this has 2/)
  assert.throws(() => decodeJwt('Hello world 123'), /this has 1/)
  assert.throws(() => decodeJwt(''), /Paste a token/)
  assert.throws(() => decodeJwt(`${base64UrlEncode(utf8('[1]'))}.e30.`), /header is not a JSON object/)
  const text = decodeJwt(`${base64UrlEncode(utf8('{"alg":"HS256"}'))}.${base64UrlEncode(utf8('plain text'))}.`)
  assert.equal(text.payload, undefined)
  assert.equal(text.payloadText, 'plain text')
  const jwe = decodeJwt(`${base64UrlEncode(utf8('{"alg":"RSA-OAEP","enc":"A256GCM"}'))}.a.b.c.d`)
  assert.deepEqual(jwe, { kind: 'jwe', header: { alg: 'RSA-OAEP', enc: 'A256GCM' } })
})

test('times and status', () => {
  const now = Date.UTC(2026, 0, 1, 0, 30) // 30 minutes after iat
  assert.equal(relativeTime(now / 1000 + 7200, now), 'in 2 hours')
  assert.equal(relativeTime(now / 1000 - 86400 * 3, now), '3 days ago')
  assert.equal(relativeTime(now / 1000 + 1, now), 'in 1 second')
  assert.equal(relativeTime(now / 1000, now), 'now')
  assert.equal(formatClaimTime(1767225600, 'utc'), '2026-01-01 00:00:00 UTC')
  assert.equal(formatClaimTime(1e20, 'utc'), 'not a valid time')
  assert.equal(tokenStatus({ exp: 1767229200 }, now).text, 'Valid, expires in 30 minutes')
  assert.equal(tokenStatus({ exp: 1767229200 }, now + 5400e3).text, 'Expired 1 hour ago')
  assert.equal(tokenStatus({ nbf: 1767229200 }, now).state, 'early')
  assert.equal(tokenStatus({}, now).text, 'Never expires (no exp claim)')
})

test('the decoder tool labels the token as unverified', () => {
  const now = Date.UTC(2026, 0, 1, 0, 30)
  const out = jwtDecoder.run(jwtDecoder.input.sample, specValues(jwtDecoder, { zone: 'utc' }), now)
  assert.deepEqual(JSON.parse(out.output), {
    header: { alg: 'HS256', typ: 'JWT' },
    payload: { sub: 'user-42', name: 'Ada Lovelace', role: 'admin', iat: 1767225600, exp: 1767229200 },
  })
  assert.match(out.note, /^Decoded only: the signature was not checked/)
  assert.deepEqual(out.stats, [
    { label: 'Algorithm', value: 'HS256' },
    { label: 'Signature', value: 'Not verified' },
    { label: 'Status', value: 'Valid, expires in 30 minutes' },
  ])
  assert.deepEqual(out.table.rows.find(r => r[0] === 'exp'), ['exp', 'Expires', '2026-01-01 01:00:00 UTC (in 30 minutes)'])
  assert.deepEqual(JSON.parse(jwtDecoder.run(jwtDecoder.input.sample, specValues(jwtDecoder, { show: 'payload' }), now).output).sub, 'user-42')
  assert.deepEqual(JSON.parse(jwtDecoder.run(jwtDecoder.input.sample, specValues(jwtDecoder, { show: 'header' }), now).output), { alg: 'HS256', typ: 'JWT' })
  assert.match(jwtDecoder.run('Hello world 123', specValues(jwtDecoder)).error, /three parts/)
  const none = jwtDecoder.run(`${base64UrlEncode(utf8('{"alg":"none"}'))}.${base64UrlEncode(utf8('{"a":1}'))}.`, specValues(jwtDecoder))
  assert.equal(none.stats[1].value, 'None (unsigned)')
  assert.match(none.note, /unsigned/)
  const jwe = jwtDecoder.run(`${base64UrlEncode(utf8('{"alg":"dir","enc":"A128GCM"}'))}..iv.ct.tag`, specValues(jwtDecoder))
  assert.match(jwe.note, /encrypted token/)
})

test('the example token really is signed with the example secret', () => {
  const [h, p, s] = jwtDecoder.input.sample.split('.')
  assert.equal(s, crypto.createHmac('sha256', EXAMPLE_SECRET).update(`${h}.${p}`).digest('base64url'))
})

test('the generator signs, adds iat and exp, and explains problems', async () => {
  const now = Date.UTC(2026, 5, 1, 12, 0, 0)
  const values = specValues(jwtGenerator, jwtGenerator.input.sampleOptions)
  const out = await jwtGenerator.run(jwtGenerator.input.sample, values, now)
  const [h, p, s] = out.output.split('.')
  assert.equal(s, crypto.createHmac('sha256', EXAMPLE_SECRET).update(`${h}.${p}`).digest('base64url'))
  const decoded = decodeJwt(out.output)
  assert.deepEqual(decoded.header, { alg: 'HS256', typ: 'JWT' })
  assert.deepEqual(decoded.payload, { sub: 'user-42', name: 'Ada Lovelace', role: 'admin', iat: now / 1000, exp: now / 1000 + 3600 })
  assert.equal(out.stats[2].value, '2026-06-01 13:00:00 UTC')
  assert.equal(out.note, '')

  const plain = await jwtGenerator.run('{"a":1}', { ...values, iat: false, exp: false, typ: false, kid: 'k1' }, now)
  assert.deepEqual(decodeJwt(plain.output).header, { alg: 'HS256', kid: 'k1' })
  assert.deepEqual(decodeJwt(plain.output).payload, { a: 1 })

  assert.match((await jwtGenerator.run('{"a":1}', specValues(jwtGenerator), now)).note, /Type a secret/)
  assert.match((await jwtGenerator.run('{"a":', values, now)).error, /not valid JSON/)
  assert.match((await jwtGenerator.run('[1,2]', values, now)).error, /must be a JSON object/)
  assert.match((await jwtGenerator.run('Hello world 123', values, now)).error, /not valid JSON/)
  assert.match((await jwtGenerator.run('{}', { ...values, secret: 'short' }, now)).note, /5 bytes. RFC 7518 asks for at least 32 bytes/)
  assert.match((await jwtGenerator.run('{}', { ...values, alg: 'RS256' }, now)).note, /Paste a private key/)
  assert.match((await jwtGenerator.run('{}', { ...values, alg: 'RS256', privateKey: 'junk' }, now)).error, /whole private key/)

  const rs = await jwtGenerator.run('{"sub":"1"}', { ...values, alg: 'RS256', privateKey: pkcs8Pem(rsa.privateKey) }, now)
  const [rh, rp, rsig] = rs.output.split('.')
  assert.ok(crypto.verify('sha256', utf8(`${rh}.${rp}`), rsa.publicKey, Buffer.from(rsig, 'base64url')))
})

test('the HMAC secret is a masked field whose hint follows the algorithm and encoding', () => {
  const secret = jwtGenerator.options.find(o => o.key === 'secret')
  assert.equal(secret.type, 'password')
  assert.equal(secret.placeholder, undefined, 'password fields show no placeholder, so the hint is the help text')
  assert.equal(secret.help(specValues(jwtGenerator)), 'At least 32 characters for HS256')
  assert.equal(secret.help(specValues(jwtGenerator, { alg: 'HS384' })), 'At least 48 characters for HS384')
  assert.equal(secret.help(specValues(jwtGenerator, { alg: 'HS512', secretEncoding: 'hex' })), 'At least 128 hex digits (64 bytes) for HS512')
  // 32 bytes are 43 Base64 characters without padding (44 with it); 64 bytes are 86 (88).
  assert.equal(secret.help(specValues(jwtGenerator, { secretEncoding: 'base64' })), 'At least 43 Base64 characters (32 bytes) for HS256')
  assert.equal(secret.help(specValues(jwtGenerator, { alg: 'HS512', secretEncoding: 'base64' })), 'At least 86 Base64 characters (64 bytes) for HS512')
  assert.equal(typeof secret.help({}), 'string', 'works before any value is set')
  assert.equal(jwtGenerator.options.find(o => o.key === 'kid').type, 'text', 'the key ID is not secret')
})

test('a PEM key whose line breaks became spaces still parses (single-line fields do that on paste)', async () => {
  const pem = pkcs8Pem(rsa.privateKey)
  const flattened = pem.trim().replace(/\r?\n/g, ' ')
  assert.ok(!flattened.includes('\n'))
  assert.deepEqual(privateKeyFromPem(flattened), privateKeyFromPem(pem))
  assert.deepEqual(privateKeyFromPem(pem.replace(/\r?\n/g, '')), privateKeyFromPem(pem), 'line breaks removed entirely')
  const data = utf8('signed either way')
  assert.deepEqual(Buffer.from(await signBytes('RS256', flattened, data)), crypto.sign('sha256', data, rsa.privateKey))
})
