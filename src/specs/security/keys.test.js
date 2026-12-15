import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPrivateKey, createPublicKey, sign, verify, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { specValues, visibleOptions } from '../util.js'
import { toBase64, fromBase64 } from './encoding.js'
import {
  keyPairGenerator, sshKeyGenerator, rsaKeyGenerator, keySpecs, KEY_TYPES,
  parseOpensshPublicKey, parseOpensshPrivateKey, opensshToJwk, opensshToExported, opensshPrivateKey, opensshPublicKey,
  opensshPublicBlob, sshFingerprint, jwkThumbprint, pkcs1PublicFromSpki,
} from './keys.js'
import { SSH_FIXTURES, testKey } from './keys.fixtures.js'

const DATA = Buffer.from('Filezard key test data')
const hashFor = type => (type === 'ed25519' ? null : type === 'ecdsa-p384' ? 'sha384' : type === 'ecdsa-p521' ? 'sha512' : 'sha256')

function assertPair(privateKey, publicKey, type) {
  const signature = sign(hashFor(type), DATA, privateKey)
  assert.ok(verify(hashFor(type), DATA, publicKey, signature), `${type}: the public key verifies the private key's signature`)
  assert.ok(!verify(hashFor(type), Buffer.from('other data'), publicKey, signature))
}

const generate = (spec, overrides) => spec.generate(specValues(spec, overrides))
const output = (result, key) => result.outputs.find(o => o.key === key)
const stat = (result, label) => result.stats.find(s => s.label === label)?.value

// Independent RFC 7638 thumbprint, for checking jwkThumbprint.
function thumbprint(jwk) {
  const members = { RSA: ['e', 'kty', 'n'], EC: ['crv', 'kty', 'x', 'y'], OKP: ['crv', 'kty', 'x'] }[jwk.kty]
  const json = JSON.stringify(Object.fromEntries(members.map(m => [m, jwk[m]])))
  return createHash('sha256').update(json).digest('base64url')
}

const FAST_TYPES = ['ed25519', 'ecdsa-p256', 'ecdsa-p384', 'ecdsa-p521', 'rsa-2048']

test('PEM keys open in Node, sign and verify, and match what Node would write', async () => {
  for (const type of FAST_TYPES) {
    const out = await generate(keyPairGenerator, { type, format: 'pem' })
    const privateText = output(out, 'private').text
    const publicText = output(out, 'public').text
    assert.match(privateText, /^-----BEGIN PRIVATE KEY-----\n/)
    assert.match(publicText, /^-----BEGIN PUBLIC KEY-----\n/)
    const privateKey = createPrivateKey(privateText)
    const publicKey = createPublicKey(publicText)
    assertPair(privateKey, publicKey, type)
    assert.equal(privateKey.export({ type: 'pkcs8', format: 'pem' }), privateText, `${type} PKCS#8 text`)
    assert.equal(publicKey.export({ type: 'spki', format: 'pem' }), publicText, `${type} SPKI text`)
    assert.equal(createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }), publicText, `${type}: both halves belong together`)
    const der = publicKey.export({ type: 'spki', format: 'der' })
    assert.equal(stat(out, 'Public key SHA-256'), createHash('sha256').update(der).digest('hex'))
    assert.equal(stat(out, 'Key type'), KEY_TYPES[type].label)
    assert.equal(output(out, 'private').filename, 'private.pem')
    assert.equal(output(out, 'private').secret, true)
    assert.match(out.note, /openssl pkcs8 -topk8/)
  }
})

test('PKCS#1 RSA keys match what Node writes and refuse other key types', async () => {
  const out = await generate(keyPairGenerator, { type: 'rsa-2048', format: 'pkcs1' })
  const privateText = output(out, 'private').text
  const publicText = output(out, 'public').text
  assert.match(privateText, /^-----BEGIN RSA PRIVATE KEY-----\n/)
  assert.match(publicText, /^-----BEGIN RSA PUBLIC KEY-----\n/)
  const privateKey = createPrivateKey(privateText)
  const publicKey = createPublicKey(publicText)
  assertPair(privateKey, publicKey, 'rsa-2048')
  assert.equal(privateKey.export({ type: 'pkcs1', format: 'pem' }), privateText)
  assert.equal(publicKey.export({ type: 'pkcs1', format: 'pem' }), publicText)
  assert.equal(privateKey.asymmetricKeyDetails.modulusLength, 2048)
  assert.equal(privateKey.asymmetricKeyDetails.publicExponent, 65537n)

  const ec = await generate(keyPairGenerator, { type: 'ecdsa-p256', format: 'pkcs1' })
  assert.match(ec.error, /RSA keys only/)
  const ecSpki = createPublicKey((await generate(keyPairGenerator, { type: 'ecdsa-p256' })).outputs[0].text).export({ type: 'spki', format: 'der' })
  assert.throws(() => pkcs1PublicFromSpki(new Uint8Array(ecSpki)), /RSA keys only/)
})

test('JWK keys open in Node, carry use, alg and an RFC 7638 kid, and drop browser-only fields', async () => {
  const expectedAlg = { ed25519: 'EdDSA', 'ecdsa-p256': 'ES256', 'ecdsa-p384': 'ES384', 'ecdsa-p521': 'ES512', 'rsa-2048': 'RS256' }
  for (const type of FAST_TYPES) {
    const out = await generate(keyPairGenerator, { type, format: 'jwk' })
    const publicJwk = JSON.parse(output(out, 'public').text)
    const privateJwk = JSON.parse(output(out, 'private').text)
    assertPair(createPrivateKey({ key: privateJwk, format: 'jwk' }), createPublicKey({ key: publicJwk, format: 'jwk' }), type)
    for (const jwk of [publicJwk, privateJwk]) {
      assert.equal(jwk.key_ops, undefined)
      assert.equal(jwk.ext, undefined)
      assert.equal(jwk.alg, expectedAlg[type])
      assert.equal(jwk.use, 'sig')
      assert.equal(jwk.kid, thumbprint(publicJwk))
    }
    assert.equal(publicJwk.d, undefined, 'the public JWK has no private parts')
    assert.ok(privateJwk.d)
    assert.equal(stat(out, 'Key ID (thumbprint)'), publicJwk.kid)
    assert.equal(await jwkThumbprint(publicJwk), thumbprint(publicJwk))
  }
  const enc = await generate(keyPairGenerator, { type: 'rsa-2048', format: 'jwk', use: 'enc' })
  const encJwk = JSON.parse(output(enc, 'public').text)
  assert.equal(encJwk.use, 'enc')
  assert.equal(encJwk.alg, 'RSA-OAEP-256')
})

// Runs ssh-keygen when it is installed; returns null when it is not.
function sshKeygen(args) {
  const result = spawnSync('ssh-keygen', args, { encoding: 'utf8' })
  if (result.error) return null
  return result
}
const haveSshKeygen = sshKeygen(['-?']) !== null

test('OpenSSH keys read back, sign and verify, and carry the comment and fingerprint', async () => {
  for (const type of FAST_TYPES) {
    const out = await generate(keyPairGenerator, { type, format: 'openssh', comment: ' me@laptop\nsecond line ' })
    const publicLine = output(out, 'public').text
    const privateText = output(out, 'private').text
    assert.equal(publicLine.endsWith(' me@laptop second line\n'), true, 'comment is kept on one line')
    const pub = parseOpensshPublicKey(publicLine)
    const priv = parseOpensshPrivateKey(privateText)
    assert.equal(priv.comment, 'me@laptop second line')
    assert.deepEqual(priv.publicBlob, pub.blob)
    assert.equal(priv.cipher, 'none')
    assert.equal(priv.padding.length < 8, true)
    const jwk = opensshToJwk(priv)
    const privateKey = createPrivateKey({ key: jwk, format: 'jwk' })
    const { d, p, q, dp, dq, qi, ...publicJwk } = jwk
    assertPair(privateKey, createPublicKey({ key: publicJwk, format: 'jwk' }), type)
    assert.equal(stat(out, 'Fingerprint'), `SHA256:${createHash('sha256').update(pub.blob).digest('base64').replace(/=+$/, '')}`)
    assert.equal(output(out, 'private').filename, KEY_TYPES[type].file)
    assert.equal(output(out, 'public').filename, `${KEY_TYPES[type].file}.pub`)
    assert.match(out.note, new RegExp(`ssh-keygen -p -f ~/\\.ssh/${KEY_TYPES[type].file}`))
  }
})

// Keys written to a temporary folder for ssh-keygen to read.
async function writeSshKeys(dir) {
  const keys = []
  for (const type of FAST_TYPES) {
    const out = await generate(keyPairGenerator, { type, format: 'openssh', comment: 'check@filezard' })
    const file = join(dir, `key-${type}`)
    writeFileSync(file, output(out, 'private').text, { mode: 0o600 })
    writeFileSync(`${file}.pub`, output(out, 'public').text)
    keys.push({ type, file, out })
  }
  return keys
}

test('ssh-keygen reads our public keys and shows the same fingerprints', { skip: !haveSshKeygen && 'ssh-keygen is not installed' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'filezard-ssh-'))
  try {
    for (const { type, file, out } of await writeSshKeys(dir)) {
      const listed = sshKeygen(['-l', '-f', `${file}.pub`])
      assert.equal(listed.status, 0, listed.stderr)
      assert.equal(listed.stdout.split(' ')[1], stat(out, 'Fingerprint'), `${type}: same fingerprint`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ssh-keygen reads our private keys and derives the same public keys', { skip: !haveSshKeygen && 'ssh-keygen is not installed' }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'filezard-ssh-'))
  try {
    for (const { type, file, out } of await writeSshKeys(dir)) {
      const derived = sshKeygen(['-y', '-f', file])
      // Windows OpenSSH refuses key files that other accounts can read, and a
      // temporary folder's inherited permissions often allow that.
      if (derived.status !== 0 && /bad permissions|UNPROTECTED PRIVATE KEY FILE/i.test(derived.stderr)) {
        t.skip('ssh-keygen refused the temporary key file because of its folder permissions')
        return
      }
      assert.equal(derived.status, 0, derived.stderr)
      assert.equal(derived.stdout.trim(), output(out, 'public').text.trim(), `${type}: ssh-keygen derives the same public key`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('keys made by ssh-keygen are read and written back byte for byte', async () => {
  for (const [name, fixture] of Object.entries(SSH_FIXTURES)) {
    const original = testKey(fixture.private)
    const parsed = parseOpensshPrivateKey(original)
    const exported = opensshToExported(parsed)
    assert.equal(opensshPrivateKey(exported, parsed.comment, { checkint: parsed.checkint }), original, `${name} private key`)
    assert.equal(opensshPublicKey(exported, parsed.comment), fixture.public, `${name} public key`)
    assert.equal(await sshFingerprint(opensshPublicBlob(exported)), fixture.fingerprint, `${name} fingerprint`)
    const pub = parseOpensshPublicKey(fixture.public)
    assert.deepEqual(parsed.publicBlob, pub.blob)
    const { d, p, q, dp, dq, qi, ...publicJwk } = exported.privateJwk
    assertPair(createPrivateKey({ key: exported.privateJwk, format: 'jwk' }), createPublicKey({ key: publicJwk, format: 'jwk' }), exported.type)
  }
  assert.equal(parseOpensshPrivateKey(testKey(SSH_FIXTURES.p521.private)).comment, '')
  assert.equal(opensshToExported(parseOpensshPrivateKey(testKey(SSH_FIXTURES.rsa.private))).type, 'rsa-2048')
})

test('bad OpenSSH input gives plain errors', () => {
  assert.throws(() => parseOpensshPrivateKey('hello'), /Not an OpenSSH private key/)
  // The same fixture with its cipher name changed to aes256-ctr.
  const bytes = fromBase64(testKey(SSH_FIXTURES.ed25519.private).replace(/-----[A-Z ]+-----/g, ''))
  const encrypted = new Uint8Array([...bytes.subarray(0, 15), 0, 0, 0, 10, ...new TextEncoder().encode('aes256-ctr'), ...bytes.subarray(23)])
  assert.throws(() => parseOpensshPrivateKey(`-----BEGIN OPENSSH PRIVATE KEY-----\n${toBase64(encrypted)}\n-----END OPENSSH PRIVATE KEY-----`), /passphrase/)
  assert.throws(() => parseOpensshPublicKey('ssh-rsa AAAAC3NzaC1lZDI1NTE5AAAAIAQDMaE7b+Wr9tFVjY589ySDVYe11bG4Yn/BmiqaHfRO'), /does not match/)
  assert.throws(() => parseOpensshPublicKey('not a key'), /Not an OpenSSH public key/)
  assert.throws(() => parseOpensshPublicKey('ssh-ed25519 AAAA'), /ends too early/)
})

test('page options: what each page shows', () => {
  const keys = (spec, values) => visibleOptions(spec, specValues(spec, values)).map(o => o.key)
  assert.deepEqual(keys(keyPairGenerator, {}), ['type', 'format'])
  assert.deepEqual(keys(keyPairGenerator, { format: 'openssh' }), ['type', 'format', 'comment'])
  assert.deepEqual(keys(keyPairGenerator, { format: 'jwk', type: 'rsa-2048' }), ['type', 'format', 'use'])
  assert.deepEqual(keys(keyPairGenerator, { format: 'jwk', type: 'ed25519' }), ['type', 'format'])
  assert.deepEqual(keys(sshKeyGenerator, {}), ['type', 'comment'])
  assert.deepEqual(keys(rsaKeyGenerator, {}), ['bits', 'format'])
  assert.deepEqual(keys(rsaKeyGenerator, { format: 'jwk' }), ['bits', 'format', 'use'])
  assert.deepEqual(Object.keys(keySpecs), ['keyPair', 'ssh', 'rsa'])
})

test('one key can be shown in every format without making a new one', async () => {
  const values = specValues(keyPairGenerator, { type: 'rsa-2048' })
  const exported = await keyPairGenerator.create(values)
  assert.equal(exported.type, 'rsa-2048')
  const render = async format => keyPairGenerator.render(exported, specValues(keyPairGenerator, { type: 'rsa-2048', format }))
  const spkiOf = key => createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')
  const fromPem = spkiOf(output(await render('pem'), 'public').text)
  const fromPkcs1 = spkiOf(output(await render('pkcs1'), 'public').text)
  const fromJwk = spkiOf({ key: JSON.parse(output(await render('jwk'), 'public').text), format: 'jwk' })
  const ssh = parseOpensshPublicKey(output(await render('openssh'), 'public').text)
  const fromSsh = spkiOf({ key: { kty: 'RSA', n: toBase64(ssh.n[0] === 0 ? ssh.n.subarray(1) : ssh.n, { url: true }), e: toBase64(ssh.e, { url: true }) }, format: 'jwk' })
  assert.equal(fromPkcs1, fromPem)
  assert.equal(fromJwk, fromPem)
  assert.equal(fromSsh, fromPem)
  assert.equal(keyPairGenerator.typeOf(values), 'rsa-2048')
  assert.equal(rsaKeyGenerator.typeOf(specValues(rsaKeyGenerator, { bits: 4096 })), 'rsa-4096')
  assert.equal(keyPairGenerator.problem(specValues(keyPairGenerator, { type: 'ed25519', format: 'pkcs1' })), 'PKCS#1 is a format for RSA keys only. Choose an RSA key, or the PKCS#8 PEM format.')
  assert.equal(keyPairGenerator.problem(values), '')
  assert.equal(sshKeyGenerator.problem(specValues(sshKeyGenerator, { format: 'pkcs1' })), '', 'the SSH page always writes OpenSSH')
})

test('the SSH page makes Ed25519 keys by default and the RSA page honours the size', async () => {
  const ssh = await generate(sshKeyGenerator, {})
  assert.match(output(ssh, 'public').text, /^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]+\n$/)
  assert.equal(output(ssh, 'private').filename, 'id_ed25519')
  const rsa = await generate(rsaKeyGenerator, { bits: 3072 })
  const key = createPrivateKey(output(rsa, 'private').text)
  assert.equal(key.asymmetricKeyDetails.modulusLength, 3072)
  assert.equal(stat(rsa, 'Key type'), 'RSA 3072-bit')
  const rsaSsh = await generate(rsaKeyGenerator, { bits: 2048, format: 'openssh', comment: 'x' })
  assert.match(output(rsaSsh, 'public').text, /^ssh-rsa AAAAB3NzaC1yc2E[A-Za-z0-9+/=]+ x\n$/)
})
