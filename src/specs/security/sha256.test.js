import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { specValues } from '../util.js'
import { toHex, utf8 } from './encoding.js'
import { createSha256, sha256OfBlob, parseChecksums, expectedFor, fileSha256 } from './sha256.js'

const hex = bytes => toHex(createSha256().update(bytes).digest())
const nodeHex = bytes => createHash('sha256').update(bytes).digest('hex')
const subtleHex = async bytes => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))

test('FIPS 180 / NIST test vectors', () => {
  assert.equal(hex(utf8('')), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(hex(utf8('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(hex(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
  assert.equal(hex(new Uint8Array(1000000).fill(0x61)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0')
})

test('matches crypto.subtle.digest around every padding boundary', async () => {
  for (const length of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 4096, 100003]) {
    const data = crypto.getRandomValues(new Uint8Array(Math.min(length, 65536)))
    const bytes = length > 65536 ? new Uint8Array(length).map((_, i) => data[i % data.length]) : data
    assert.equal(hex(bytes), await subtleHex(bytes), `length ${length}`)
  }
})

test('feeding the data in any pieces gives the same hash', () => {
  const data = crypto.getRandomValues(new Uint8Array(5000))
  const expected = nodeHex(data)
  for (const pieces of [[1, 1, 1], [63, 1, 64], [64, 64], [7, 100, 1000, 3], [4999, 1], [5000]]) {
    const hash = createSha256()
    let offset = 0
    let k = 0
    while (offset < data.length) {
      const size = pieces[k++ % pieces.length]
      hash.update(data.subarray(offset, offset + size))
      offset += size
    }
    assert.equal(toHex(hash.digest()), expected, `pieces ${pieces}`)
  }
  assert.equal(toHex(createSha256().update(new Uint8Array(0)).update(data).update(new Uint8Array(0)).digest()), expected)
})

test('large blobs are hashed in slices and match the native digest', async () => {
  const data = crypto.getRandomValues(new Uint8Array(65536))
  const blob = new Blob([data, data, data.subarray(0, 12345)])
  const all = new Uint8Array(await blob.arrayBuffer())
  const seen = []
  const sliced = await sha256OfBlob(blob, { nativeLimit: 0, sliceSize: 10000, progress: f => seen.push(f) })
  assert.equal(sliced, nodeHex(all))
  assert.equal(await sha256OfBlob(blob), nodeHex(all), 'native path')
  assert.equal(seen.length, Math.ceil(all.length / 10000))
  assert.ok(seen.every((f, i) => f > 0 && f <= 1 && (i === 0 || f > seen[i - 1])))
  assert.equal(seen.at(-1), 1)
  assert.equal(await sha256OfBlob(new Blob([]), { nativeLimit: 0 }), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
})

test('pasted checksums in the usual formats', () => {
  const h = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  assert.deepEqual(parseChecksums(h.toUpperCase()), [{ hash: h, name: '' }])
  assert.deepEqual(parseChecksums(h.match(/../g).join(':')), [{ hash: h, name: '' }])
  assert.deepEqual(parseChecksums(`  ${h.slice(0, 32)} ${h.slice(32)}  `), [{ hash: h, name: '' }])
  assert.deepEqual(parseChecksums(`${h}  ubuntu.iso\n${'0'.repeat(64)} *setup.exe\n`), [{ hash: h, name: 'ubuntu.iso' }, { hash: '0'.repeat(64), name: 'setup.exe' }])
  assert.deepEqual(parseChecksums(`SHA256 (my file.zip) = ${h}`), [{ hash: h, name: 'my file.zip' }])
  assert.deepEqual(parseChecksums('sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0='), [{ hash: h, name: '' }])
  assert.deepEqual(parseChecksums('not a checksum\n1234'), [])
  assert.deepEqual(parseChecksums(''), [])
})

test('which expected checksum belongs to which file', () => {
  const list = parseChecksums(`${'a'.repeat(64)}  dir/one.iso\n${'b'.repeat(64)}  two.iso`)
  assert.equal(expectedFor('one.iso', list), 'a'.repeat(64))
  assert.equal(expectedFor('two.iso', list), 'b'.repeat(64))
  assert.equal(expectedFor('three.iso', list), null)
  assert.equal(expectedFor('anything.bin', [{ hash: 'c'.repeat(64), name: '' }]), 'c'.repeat(64))
  assert.equal(expectedFor('x', []), null)
})

test('the file page: checksums, a match, a mismatch and an unreadable value', async () => {
  const files = [new File(['abc'], 'abc.txt'), new File([''], 'empty.bin')]
  const run = (expected = '') => fileSha256.run(files, specValues(fileSha256, { expected }), {})
  const plain = await run()
  assert.deepEqual(plain.table.columns, ['File', 'Size', 'SHA-256'])
  assert.deepEqual(plain.table.rows[0], ['abc.txt', '3 B', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'])
  assert.equal(plain.text, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  abc.txt\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  empty.bin\n')
  assert.deepEqual(plain.outputs, [{ name: 'SHA256SUMS', data: plain.text, type: 'text/plain' }])
  assert.equal(plain.error, undefined)

  const sums = await run(plain.text)
  assert.deepEqual(sums.table.rows.map(r => r[3]), ['Matches', 'Matches'])
  assert.equal(sums.note, 'Every checked file matches its checksum.')

  const wrong = await run(`${'0'.repeat(64)}  abc.txt`)
  assert.deepEqual(wrong.table.rows.map(r => r[3]), ['Different', 'Not checked'])
  assert.equal(wrong.error, '1 of 2 files does not match its checksum. A file that does not match may be incomplete, damaged or changed.')

  const single = files.slice(0, 1)
  const one = await fileSha256.run(single, specValues(fileSha256, { expected: 'BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD' }), {})
  assert.match(one.note, /checksum matches/)
  assert.equal(one.stats.find(s => s.label === 'Check').value, 'Matches')
  assert.equal(one.outputs[0].name, 'abc.txt.sha256')
  const bad = await fileSha256.run(single, specValues(fileSha256, { expected: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' }), {})
  assert.match(bad.error, /checksum is different/)

  // One bare checksum and several files: it is matched to the right file, the others are not called damaged.
  const lookup = await run('BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD')
  assert.deepEqual(lookup.table.rows.map(r => r[3]), ['Matches', '—'])
  assert.equal(lookup.note, 'The checksum matches abc.txt.')
  assert.equal(lookup.error, undefined)
  const noLookup = await run('0'.repeat(64))
  assert.match(noLookup.error, /^None of these files match the checksum/)
  assert.equal(noLookup.stats.find(s => s.label === 'Check').value, 'No match')

  assert.match((await run('hello')).note, /not recognised/)
  assert.match((await run(`${'0'.repeat(64)}  other.iso`)).note, /None of the pasted checksums/)
  assert.deepEqual(await fileSha256.run([], specValues(fileSha256), {}), { error: 'Add at least one file.' })
})

test('progress covers all files and repeat runs reuse the hashes', async () => {
  const files = [new File([new Uint8Array(3000)], 'a'), new File([new Uint8Array(1000)], 'b')]
  const seen = []
  await fileSha256.run(files, specValues(fileSha256), { progress: (f, label) => seen.push([f, label]) })
  assert.deepEqual(seen.map(s => s[1]), ['Hashing a', 'Hashing b'])
  assert.deepEqual(seen.map(s => s[0]), [0.75, 1])
  const again = []
  await fileSha256.run(files, specValues(fileSha256, { expected: 'x' }), { progress: f => again.push(f) })
  assert.deepEqual(again, [], 'cached: nothing is read again')
})
