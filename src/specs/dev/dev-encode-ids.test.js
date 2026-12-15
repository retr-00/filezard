import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  randomBytes, formatUuid, parseUuid, uuidV4, createUuidV7Generator, uuidV7Time, uuidV5, UUID_NAMESPACES, styleUuid,
  uuidGenerator, nanoid, NANOID_ALPHABETS, idEntropyBits, log10IdsForCollision, formatPowerOfTen, nanoidGenerator,
} from './dev-encode-ids.js'
import { specValues, visibleOptions } from '../util.js'

const filled = value => n => new Uint8Array(n).fill(value)
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

test('UUID formatting and parsing', () => {
  const bytes = Uint8Array.from({ length: 16 }, (_, i) => i * 17)
  const text = formatUuid(bytes)
  assert.equal(text, '00112233-4455-6677-8899-aabbccddeeff')
  assert.deepEqual(parseUuid(text), bytes)
  assert.deepEqual(parseUuid('{00112233-4455-6677-8899-AABBCCDDEEFF}'), bytes)
  assert.deepEqual(parseUuid('urn:uuid:00112233445566778899aabbccddeeff'), bytes)
  assert.throws(() => parseUuid('not-a-uuid'), /is not a UUID/)
})

test('version 4 sets the version and variant bits around random ones', () => {
  assert.equal(uuidV4(filled(0)), '00000000-0000-4000-8000-000000000000')
  assert.equal(uuidV4(filled(0xff)), 'ffffffff-ffff-4fff-bfff-ffffffffffff')
  const many = Array.from({ length: 2000 }, () => uuidV4())
  assert.ok(many.every(id => V4.test(id)))
  assert.equal(new Set(many).size, many.length)
})

test('version 7 stores the time and keeps a batch in order', () => {
  // The timestamp of the RFC 9562 example (2022-02-22 19:22:22 UTC).
  const next = createUuidV7Generator({ now: () => 1645557742000 })
  const first = next()
  assert.match(first, V7)
  assert.ok(first.startsWith('017f22e2-79b0-7'), first)
  assert.equal(uuidV7Time(first), 1645557742000)
  const batch = [first, ...Array.from({ length: 500 }, next)]
  assert.deepEqual([...batch].sort(), batch, 'same-millisecond IDs sort in creation order')
  assert.equal(new Set(batch).size, batch.length)
  let ms = 1000
  const ticking = createUuidV7Generator({ now: () => (ms += 1) })
  const later = Array.from({ length: 50 }, ticking)
  assert.deepEqual([...later].sort(), later)
})

test('version 7 counter overflow moves on to the next millisecond', () => {
  const next = createUuidV7Generator({ now: () => 5000, random: filled(0xff) })
  const ids = Array.from({ length: 3000 }, next)
  assert.deepEqual([...ids].sort(), ids)
  assert.ok(ids.every(id => V7.test(id)))
  assert.ok(uuidV7Time(ids[ids.length - 1]) > 5000)
})

test('version 5 matches known values and an independent SHA-1', async () => {
  assert.equal(await uuidV5('python.org', UUID_NAMESPACES.dns), '886313e1-3b8a-5372-9b90-0c9aee199e5d')
  assert.equal(await uuidV5('www.example.com', UUID_NAMESPACES.dns), '2ed6657d-e927-568b-95e1-2665a8aea6a2')
  for (const [name, ns] of [['https://example.com/a?b=1', UUID_NAMESPACES.url], ['Grüße 👋', UUID_NAMESPACES.oid]]) {
    const hash = createHash('sha1').update(Buffer.concat([Buffer.from(parseUuid(ns)), Buffer.from(name, 'utf8')])).digest().subarray(0, 16)
    hash[6] = (hash[6] & 0x0f) | 0x50
    hash[8] = (hash[8] & 0x3f) | 0x80
    assert.equal(await uuidV5(name, ns), formatUuid(hash))
  }
})

test('UUID styles', () => {
  const id = '00112233-4455-6677-8899-aabbccddeeff'
  assert.equal(styleUuid(id, { uppercase: true }), '00112233-4455-6677-8899-AABBCCDDEEFF')
  assert.equal(styleUuid(id, { hyphens: false }), '00112233445566778899aabbccddeeff')
  assert.equal(styleUuid(id, { wrap: 'braces' }), `{${id}}`)
  assert.equal(styleUuid(id, { wrap: 'quotes' }), `"${id}"`)
  assert.equal(styleUuid(id, { wrap: 'urn' }), `urn:uuid:${id}`)
})

test('the UUID tool', async () => {
  const v4 = await uuidGenerator.run('', specValues(uuidGenerator))
  assert.equal(v4.output.split('\n').length, 5)
  assert.ok(v4.output.split('\n').every(id => V4.test(id)))
  const v7 = await uuidGenerator.run('', specValues(uuidGenerator, { version: 'v7', count: 20, uppercase: true, wrap: 'braces' }))
  assert.ok(v7.output.split('\n').every(id => /^\{[0-9A-F-]{36}\}$/.test(id)))
  const v5 = await uuidGenerator.run('', specValues(uuidGenerator, { version: 'v5', names: 'python.org\n\nwww.example.com' }))
  assert.equal(v5.output, '886313e1-3b8a-5372-9b90-0c9aee199e5d\n2ed6657d-e927-568b-95e1-2665a8aea6a2')
  const custom = await uuidGenerator.run('', specValues(uuidGenerator, { version: 'v5', namespace: 'custom', customNamespace: UUID_NAMESPACES.dns, names: 'python.org' }))
  assert.equal(custom.output, '886313e1-3b8a-5372-9b90-0c9aee199e5d')
  assert.equal((await uuidGenerator.run('', specValues(uuidGenerator, { version: 'v5', namespace: 'custom' }))).error, 'Enter the namespace UUID.')
  assert.match((await uuidGenerator.run('', specValues(uuidGenerator, { version: 'v5', namespace: 'custom', customNamespace: 'xyz' }))).error, /is not a UUID/)
  assert.match((await uuidGenerator.run('', specValues(uuidGenerator, { version: 'v5', names: '' }))).note, /at least one name/)
  assert.deepEqual(visibleOptions(uuidGenerator).map(o => o.key), ['version', 'count', 'uppercase', 'hyphens', 'wrap'])
})

test('Nano ID uses rejection sampling', () => {
  // Alphabet "abc": the mask is 3, so byte value 3 is thrown away rather than wrapped around.
  const bytes = [3, 7, 0, 1, 2, 4]
  let at = 0
  const fake = n => Uint8Array.from({ length: n }, () => bytes[at++ % bytes.length])
  assert.equal(nanoid(4, 'abc', fake), 'abca')
  assert.throws(() => nanoid(5, 'a'), /between 2 and 256/)
})

test('Nano IDs have the right length and characters, evenly spread', () => {
  const id = nanoid()
  assert.equal(id.length, 21)
  assert.match(id, /^[A-Za-z0-9_-]{21}$/)
  assert.match(nanoid(30, NANOID_ALPHABETS.readable), /^[2-9A-HJ-NP-Za-km-np-z]{30}$/)
  assert.equal(Array.from(nanoid(10, '😀👋🎉')).length, 10, 'emoji alphabets work')
  const counts = { a: 0, b: 0, c: 0 }
  const sample = nanoid(60000, 'abc')
  for (const ch of sample) counts[ch]++
  for (const n of Object.values(counts)) assert.ok(Math.abs(n - 20000) < 900, `${n} is close to 20000`)
  assert.equal(randomBytes(70000).length, 70000)
})

test('collision estimates', () => {
  assert.equal(idEntropyBits(21, 64), 126)
  assert.equal(formatPowerOfTen(log10IdsForCollision(21, 64)), '1.3 quintillion')
  assert.equal(formatPowerOfTen(log10IdsForCollision(8, 36)), '238 thousand')
  assert.equal(formatPowerOfTen(log10IdsForCollision(40, 64)), 'about 10^35')
  assert.equal(formatPowerOfTen(2), '100')
})

test('the Nano ID tool', () => {
  const out = nanoidGenerator.run('', specValues(nanoidGenerator, { prefix: 'user_', size: 10, count: 3 }))
  assert.match(out.output, /^user_[A-Za-z0-9_-]{10}\nuser_[A-Za-z0-9_-]{10}\nuser_[A-Za-z0-9_-]{10}$/)
  assert.equal(out.stats[0].value, '60 bits')
  const dup = nanoidGenerator.run('', specValues(nanoidGenerator, { alphabet: 'custom', custom: 'aabbc' }))
  assert.match(dup.note, /2 repeated characters were removed/)
  assert.match(dup.output.split('\n')[0], /^[abc]{21}$/)
  assert.match(nanoidGenerator.run('', specValues(nanoidGenerator, { alphabet: 'custom', custom: 'zz' })).error, /at least 2 different characters/)
  assert.deepEqual(visibleOptions(nanoidGenerator).map(o => o.key), ['alphabet', 'size', 'count', 'prefix'])
})
