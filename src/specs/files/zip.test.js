import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { archiveName, uniqueNames, createZip } from './zip.js'
import { specValues } from '../util.js'

test('archive names are safe', () => {
  assert.equal(archiveName('photos'), 'photos.zip')
  assert.equal(archiveName('photos.ZIP'), 'photos.zip')
  assert.equal(archiveName('a/b:c'), 'a-b-c.zip')
  assert.equal(archiveName('  ..  '), 'archive.zip')
  assert.equal(archiveName(''), 'archive.zip')
})

test('repeated names get a counter (case-insensitive, like Windows and macOS)', () => {
  assert.deepEqual(uniqueNames(['a.txt', 'b.txt', 'A.txt', 'a.txt', 'a (2).txt', 'README']), ['a.txt', 'b.txt', 'A (2).txt', 'a (3).txt', 'a (2) (2).txt', 'README'])
})

test('creates a ZIP that opens with the same files', async () => {
  const text = 'hello '.repeat(1000)
  const files = [
    new File([text], 'hello.txt', { lastModified: Date.UTC(2024, 0, 2) }),
    new File([new Uint8Array([0, 1, 2, 255])], 'data.bin'),
    new File(['again'], 'hello.txt'),
  ]
  const seen = []
  const result = await createZip.run(files, specValues(createZip, { name: 'my files' }), { progress: f => seen.push(f) })
  assert.equal(result.outputs.length, 1)
  const out = result.outputs[0]
  assert.equal(out.name, 'my files.zip')
  assert.equal(out.type, 'application/zip')
  const zip = await JSZip.loadAsync(out.data)
  assert.deepEqual(Object.keys(zip.files).sort(), ['data.bin', 'hello (2).txt', 'hello.txt'])
  assert.equal(await zip.file('hello.txt').async('string'), text)
  assert.deepEqual([...await zip.file('data.bin').async('uint8array')], [0, 1, 2, 255])
  assert.equal(await zip.file('hello (2).txt').async('string'), 'again')
  assert.ok(out.data.length < text.length, 'deflate shrinks repetitive text')
  assert.match(result.note, /1 file had the same name/)
  assert.equal(result.stats[0].value, '3')
  assert.ok(seen.length > 0 && seen.every(f => f >= 0 && f <= 1), 'progress stays between 0 and 1')
})

test('store mode does not compress', async () => {
  const text = 'x'.repeat(5000)
  const result = await createZip.run([new File([text], 'x.txt')], specValues(createZip, { level: 'store' }))
  assert.ok(result.outputs[0].data.length > 5000)
  assert.equal(result.stats[3].value, '0%')
})

test('no files gives a plain error', async () => {
  assert.deepEqual(await createZip.run([], specValues(createZip)), { error: 'Add at least one file.' })
})
