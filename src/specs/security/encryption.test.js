import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pbkdf2Sync, createDecipheriv } from 'node:crypto'
import { fromBase64, toBase64, concatBytes, utf8 } from './encoding.js'
import {
  FORMAT, ARMOR_BEGIN, ARMOR_END, CryptoError, readHeader, encryptData, decryptData, encryptText, decryptText,
  encryptFile, decryptFile, encryptedFileName, decryptedFileName, looksEncrypted, passwordProblem, passwordAdvice,
} from './encryption.js'

// Frozen version-1 data. These must keep decrypting in every future version.
const FROZEN_TEXT = `${ARMOR_BEGIN}
RlpFQwEBAAknwBDPmQhovxijx4c4w7AxyvFuAQx8yFvi5B8P3GEYt+8AEAAAvu0P
/SUVWHEW6CrdTjb2yWjgJ0yUJKRziFbu1UMA79acjW2XGntJ8noXcek5uDnxyg==
${ARMOR_END}`
const FROZEN_TEXT_PASSWORD = 'correct horse battery staple'
const FROZEN_TEXT_PLAIN = 'Filezard format v1 ✓ café \u{1F510}'
// 150 bytes (i * 7 + 3) & 255 in 64-byte chunks: 64 + 64 + 22.
const FROZEN_CHUNKED = 'RlpFQwEBAAknwBCj20V144RgSPl7VsXXETORAQxL/q7qbS0TSGdUYoUAAABAY/5hWk6lGIxxzLJnjkUIa1+RlWMKR9Fv5Hk5Hh1e6SOTiyv82ddV8WG/QTf42umtuBlaonMYkP/olvCZVnXPCRsy01cZRDWsS72KDGcjH/OVeyChTYMlD6+7zWRPoe5ELgF3MjVtuFA/dGZwtSvpvYqJfsz/oCfVGBTPNZK67roq7GiNXkeDAv2KcYvR9EBwTOQtQZyesO2RuM2mbgSGrtUHVorxg/n8VW4it9VMSngtDsrRMC0yNipH3ifS7Oqs6wLQNawT'
const FROZEN_CHUNKED_PASSWORD = 'pässwörd'
const CHUNKED_PLAIN = new Uint8Array(150).map((_, i) => (i * 7 + 3) & 255)

/** A second decoder written from the format description, using Node's own crypto. */
function independentDecrypt(bytes, password) {
  const buf = Buffer.from(bytes)
  assert.equal(buf.subarray(0, 4).toString('latin1'), 'FZEC')
  assert.equal(buf[4], 1)
  const iterations = buf.readUInt32BE(6)
  const salt = buf.subarray(11, 27)
  const iv = buf.subarray(29, 41)
  const chunkSize = buf.readUInt32BE(41)
  const header = buf.subarray(0, 45)
  const key = pbkdf2Sync(Buffer.from(password.normalize('NFC'), 'utf8'), salt, iterations, 32, 'sha256')
  const out = []
  let offset = 45
  for (let i = 0; ; i++) {
    const remaining = buf.length - offset
    const last = remaining <= chunkSize + 16
    const size = last ? remaining : chunkSize + 16
    const chunk = buf.subarray(offset, offset + size)
    const nonce = Buffer.from(iv)
    nonce.writeUInt32BE((nonce.readUInt32BE(8) ^ i) >>> 0, 8)
    const index = Buffer.alloc(4)
    index.writeUInt32BE(i)
    const decipher = createDecipheriv('aes-256-gcm', key, nonce)
    decipher.setAAD(Buffer.concat([header, index, Buffer.from([last ? 1 : 0])]))
    decipher.setAuthTag(chunk.subarray(size - 16))
    out.push(decipher.update(chunk.subarray(0, size - 16)), decipher.final())
    offset += size
    if (last) return new Uint8Array(Buffer.concat(out))
  }
}

const join = parts => concatBytes(parts)
const blobBytes = async blob => new Uint8Array(await blob.arrayBuffer())

async function rejectsWith(promise, code) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof CryptoError, `expected a CryptoError, got ${error}`)
    assert.equal(error.code, code)
    return true
  })
}

test('frozen version-1 data still decrypts, here and with an independent decoder', async () => {
  assert.equal(await decryptText(FROZEN_TEXT, FROZEN_TEXT_PASSWORD), FROZEN_TEXT_PLAIN)
  const textBytes = fromBase64(FROZEN_TEXT.replace(/-----[A-Z ]+-----/g, ''))
  assert.equal(new TextDecoder().decode(independentDecrypt(textBytes, FROZEN_TEXT_PASSWORD)), FROZEN_TEXT_PLAIN)

  const chunked = fromBase64(FROZEN_CHUNKED)
  assert.deepEqual(join(await decryptData(chunked, FROZEN_CHUNKED_PASSWORD)), CHUNKED_PLAIN)
  assert.deepEqual(independentDecrypt(chunked, FROZEN_CHUNKED_PASSWORD), CHUNKED_PLAIN)
  // The same password typed with decomposed accents (a + combining diaeresis) works too.
  assert.deepEqual(join(await decryptData(chunked, 'pa\u0308sswörd')), CHUNKED_PLAIN)
})

test('the header holds what the format description says', async () => {
  const [header] = await encryptData(utf8('x'), 'pw')
  assert.equal(header.length, 45)
  assert.deepEqual([...header.subarray(0, 4)], [0x46, 0x5a, 0x45, 0x43])
  const info = readHeader(header)
  assert.equal(info.version, 1)
  assert.equal(info.iterations, 600000)
  assert.equal(info.chunkSize, 1048576)
  assert.equal(info.salt.length, 16)
  assert.equal(info.iv.length, 12)
  assert.equal(header[5], 1)
  assert.equal(header[10], 16)
  assert.equal(header[27], 1)
  assert.equal(header[28], 12)
  assert.ok(FORMAT.iterations >= 600000)
})

test('every encryption uses a new salt and IV', async () => {
  const a = join(await encryptData(utf8('same text'), 'same password'))
  const b = join(await encryptData(utf8('same text'), 'same password'))
  assert.notDeepEqual(a.subarray(11, 27), b.subarray(11, 27), 'salt')
  assert.notDeepEqual(a.subarray(29, 41), b.subarray(29, 41), 'IV')
  assert.notDeepEqual(a.subarray(45), b.subarray(45))
})

test('round trips at chunk boundaries, including empty data', async () => {
  for (const length of [0, 1, 63, 64, 65, 128, 129, 1000]) {
    const plain = crypto.getRandomValues(new Uint8Array(length))
    const parts = await encryptData(plain, 'pw', { chunkSize: 64 })
    assert.equal(parts.length, 1 + Math.max(1, Math.ceil(length / 64)), `chunk count for ${length}`)
    const sealed = join(parts)
    assert.equal(sealed.length, 45 + length + 16 * Math.max(1, Math.ceil(length / 64)))
    assert.deepEqual(join(await decryptData(sealed, 'pw')), plain, `length ${length}`)
    assert.deepEqual(independentDecrypt(sealed, 'pw'), plain)
  }
})

test('text round trips: armour, one line, unicode and pasted line breaks', async () => {
  for (const text of ['', 'a', 'Hello, world!', 'Zürich · 日本語 · \u{1F600}\u{1F3FD}', 'line 1\r\nline 2\n', 'x'.repeat(200000)]) {
    const armored = await encryptText(text, 'secret')
    assert.ok(armored.startsWith(`${ARMOR_BEGIN}\n`) && armored.endsWith(`\n${ARMOR_END}`))
    assert.ok(armored.split('\n').every(line => line.length <= 64 || line.startsWith('-----')))
    assert.equal(await decryptText(armored, 'secret'), text)
    const single = await encryptText(text, 'secret', { armor: false })
    assert.match(single, /^[A-Za-z0-9+/=]+$/)
    assert.equal(await decryptText(single, 'secret'), text)
  }
  const armored = await encryptText('wrapped', 'pw')
  const body = armored.split('\n').slice(1, -1).join('')
  const rewrapped = `  Here you go:\r\n${ARMOR_BEGIN}\r\n${body.match(/.{1,20}/g).join('\r\n   ')}\r\n${ARMOR_END}\r\nbye`
  assert.equal(await decryptText(rewrapped, 'pw'), 'wrapped')
  assert.equal(await decryptText(body.match(/.{1,30}/g).join(' \n'), 'pw'), 'wrapped', 'no armour lines')
})

test('a wrong password fails with one honest message', async () => {
  const sealed = join(await encryptData(utf8('secret data'), 'right'))
  await rejectsWith(decryptData(sealed, 'wrong'), 'wrong-password')
  await rejectsWith(decryptData(sealed, 'Right'), 'wrong-password')
  await rejectsWith(decryptText(await encryptText('t', 'right'), 'right '), 'wrong-password')
  await rejectsWith(decryptData(sealed, ''), 'empty-password')
  await rejectsWith(encryptData(utf8('x'), ''), 'empty-password')
  // The message never contains the password.
  await assert.rejects(decryptData(sealed, 'hunter2-secret'), e => !e.message.includes('hunter2'))
})

test('tampering anywhere is detected and nothing is returned', async () => {
  const plain = new Uint8Array(150).map((_, i) => i)
  const sealed = join(await encryptData(plain, 'pw', { chunkSize: 64 }))
  // Layout: header 0..44, chunk 0 45..124, chunk 1 125..204, chunk 2 205..242.
  assert.equal(sealed.length, 243)
  const flip = (at, mask = 1) => { const copy = sealed.slice(); copy[at] ^= mask; return copy }
  const setUint32 = (at, value) => { const copy = sealed.slice(); new DataView(copy.buffer).setUint32(at, value); return copy }

  await rejectsWith(decryptData(flip(0), 'pw'), 'not-encrypted')
  await rejectsWith(decryptData(flip(4, 3), 'pw'), 'newer-version')
  const v0 = sealed.slice(); v0[4] = 0
  await rejectsWith(decryptData(v0, 'pw'), 'unsupported')
  await rejectsWith(decryptData(flip(5, 2), 'pw'), 'unsupported')
  await rejectsWith(decryptData(flip(27, 2), 'pw'), 'unsupported')
  await rejectsWith(decryptData(setUint32(6, 600001), 'pw'), 'wrong-password')
  await rejectsWith(decryptData(setUint32(6, 1000), 'pw'), 'unsupported')
  await rejectsWith(decryptData(setUint32(6, 20000000), 'pw'), 'unsupported')
  await rejectsWith(decryptData(setUint32(41, 65), 'pw'), 'wrong-password')
  await rejectsWith(decryptData(setUint32(41, 16), 'pw'), 'unsupported')
  await rejectsWith(decryptData(flip(20), 'pw'), 'wrong-password') // salt
  await rejectsWith(decryptData(flip(35), 'pw'), 'wrong-password') // IV
  await rejectsWith(decryptData(flip(130), 'pw'), 'wrong-password') // ciphertext of chunk 1
  await rejectsWith(decryptData(flip(124), 'pw'), 'wrong-password') // tag of chunk 0
  await rejectsWith(decryptData(flip(242), 'pw'), 'wrong-password') // tag of the last chunk

  const header = sealed.subarray(0, 45)
  const chunks = [sealed.subarray(45, 125), sealed.subarray(125, 205), sealed.subarray(205)]
  await rejectsWith(decryptData(concatBytes([header, chunks[0], chunks[1]]), 'pw'), 'wrong-password') // last chunk dropped
  await rejectsWith(decryptData(concatBytes([header, chunks[1], chunks[0], chunks[2]]), 'pw'), 'wrong-password') // reordered
  for (const extra of [1, 16, 80]) {
    await rejectsWith(decryptData(concatBytes([sealed, new Uint8Array(extra)]), 'pw'), 'wrong-password')
  }
  await rejectsWith(decryptData(sealed.subarray(0, 230), 'pw'), 'wrong-password') // cut inside the last chunk
  await rejectsWith(decryptData(sealed.subarray(0, 50), 'pw'), 'damaged')
  await rejectsWith(decryptData(sealed.subarray(0, 45), 'pw'), 'damaged')
  await rejectsWith(decryptData(sealed.subarray(0, 30), 'pw'), 'damaged')
  await rejectsWith(decryptData(new Uint8Array(0), 'pw'), 'not-encrypted')

  // The untouched data still decrypts, so the failures above come from the changes.
  assert.deepEqual(join(await decryptData(sealed, 'pw')), plain)
})

test('text input that is not ours gets a plain message', async () => {
  await rejectsWith(decryptText('', 'pw'), 'empty')
  await rejectsWith(decryptText('   \n ', 'pw'), 'empty')
  await rejectsWith(decryptText('hello world!', 'pw'), 'not-encrypted')
  await rejectsWith(decryptText('aGVsbG8gd29ybGQ=', 'pw'), 'not-encrypted')
  await rejectsWith(decryptText(`${ARMOR_BEGIN}\nRlpFQw==`, 'pw'), 'damaged')
  const binary = toBase64(join(await encryptData(new Uint8Array([0xff, 0xfe, 0x00]), 'pw')))
  await rejectsWith(decryptText(binary, 'pw'), 'not-text')
})

test('files: names, progress and a round trip through Blob', async () => {
  const content = crypto.getRandomValues(new Uint8Array(1000))
  const seen = []
  const encrypted = await encryptFile(new File([content], 'report.pdf'), 'pw', { chunkSize: 64, progress: (f, label) => seen.push([f, label]) })
  assert.equal(encrypted.name, 'report.pdf.fzenc')
  assert.ok(encrypted.data instanceof Blob)
  assert.equal(encrypted.size, 45 + 1000 + 16 * 16)
  assert.equal(seen[0][1], 'Strengthening the password…')
  assert.ok(seen.every(([f], i) => f >= 0 && f <= 1 && (i === 0 || f >= seen[i - 1][0])), 'progress only goes up')
  assert.equal(seen.at(-1)[0], 1)

  const file = new File([encrypted.data], encrypted.name)
  assert.equal(await looksEncrypted(file), true)
  assert.equal(await looksEncrypted(new File(['plain text'], 'a.txt')), false)
  assert.equal(await looksEncrypted(new File(['FZ'], 'tiny')), false)
  const progress = []
  const decrypted = await decryptFile(file, 'pw', { progress: f => progress.push(f) })
  assert.equal(decrypted.name, 'report.pdf')
  assert.deepEqual(await blobBytes(decrypted.data), content)
  assert.equal(progress.at(-1), 1)
  await rejectsWith(decryptFile(file, 'nope'), 'wrong-password')
  await rejectsWith(decryptFile(new File(['not encrypted at all'], 'x.txt'), 'pw'), 'not-encrypted')
})

test('file names', () => {
  assert.equal(encryptedFileName('photo.jpg'), 'photo.jpg.fzenc')
  assert.equal(encryptedFileName(''), 'file.fzenc')
  assert.equal(decryptedFileName('photo.jpg.fzenc'), 'photo.jpg')
  assert.equal(decryptedFileName('PHOTO.JPG.FZENC'), 'PHOTO.JPG')
  assert.equal(decryptedFileName('photo.jpg'), 'photo.jpg.decrypted')
  assert.equal(decryptedFileName('.fzenc'), '.fzenc.decrypted')
  assert.equal(decryptedFileName(''), 'file.decrypted')
})

test('password checks and advice', () => {
  assert.equal(passwordProblem('', ''), 'Enter a password.')
  assert.equal(passwordProblem('abc', 'abd'), 'The two passwords do not match.')
  assert.equal(passwordProblem('abc', 'abc'), '')
  assert.match(passwordAdvice('short'), /very short/)
  assert.match(passwordAdvice('tenletters'), /12 or more/)
  assert.equal(passwordAdvice('a much longer passphrase'), '')
  assert.equal(passwordAdvice(''), '')
  assert.match(passwordAdvice('\u{1F600}'.repeat(7)), /very short/, 'counts characters, not UTF-16 units')
})
