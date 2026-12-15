import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareFiles, similarity, offsetLabel, diffContext, compareTwoFiles } from './file-compare.js'
import { specValues } from '../util.js'

const blob = data => new Blob([data])
const pattern = n => new Uint8Array(n).map((_, i) => (i * 37 + 11) & 255)

test('identical files', async () => {
  const data = pattern(5000)
  const result = await compareFiles(blob(data), blob(data.slice()), { chunkSize: 333 })
  assert.equal(result.identical, true)
  assert.equal(result.firstDiff, -1)
  assert.equal(result.differing, 0)
  assert.deepEqual(result.ranges, [])
  assert.equal(similarity(result), 1)
})

test('one changed character in text: offset, line and column', async () => {
  const result = await compareFiles(blob('abc\ndef\nghi'), blob('abc\ndeX\nghi'))
  assert.equal(result.identical, false)
  assert.equal(result.firstDiff, 6)
  assert.equal(result.line, 2)
  assert.equal(result.column, 3)
  assert.equal(result.differing, 1)
  assert.deepEqual(result.ranges, [{ start: 6, end: 7, a: '66', b: '58' }])
})

test('columns count characters, not bytes', async () => {
  const result = await compareFiles(blob('héllo world'), blob('héllo World'))
  assert.equal(result.firstDiff, 7)
  assert.equal(result.column, 7)
})

test('runs of changes are found the same way whatever the chunk size', async () => {
  const a = pattern(10000)
  const b = a.slice()
  for (let i = 1000; i < 1010; i++) b[i] ^= 0xff
  b[5000] ^= 1
  b[9999] ^= 1
  const expected = [[1000, 1010], [5000, 5001], [9999, 10000]]
  for (const chunkSize of [7, 1000, 1024, 4096, 1 << 20]) {
    const result = await compareFiles(blob(a), blob(b), { chunkSize })
    assert.deepEqual(result.ranges.map(r => [r.start, r.end]), expected, `chunk ${chunkSize}`)
    assert.equal(result.differing, 12)
    assert.equal(result.firstDiff, 1000)
    assert.equal(result.rangeCount, 3)
  }
  const result = await compareFiles(blob(a), blob(b))
  assert.equal(result.ranges[0].a.split(' ').length, 8, 'previews show up to 8 bytes')
  assert.equal(result.ranges[1].a.split(' ').length, 1)
  assert.equal(result.line, undefined, 'binary data has no line numbers')
})

test('a file that is the other plus extra bytes', async () => {
  const result = await compareFiles(blob('abc'), blob('abcdef'))
  assert.equal(result.identical, false)
  assert.equal(result.firstDiff, 3)
  assert.equal(result.differing, 0)
  assert.equal(result.shared, 3)
  assert.equal(similarity(result), 0.5)
})

test('only the first changed stretches are kept, all are counted', async () => {
  const a = new Uint8Array(1000)
  const b = new Uint8Array(1000).map((_, i) => (i % 2 ? 1 : 0))
  const result = await compareFiles(blob(a), blob(b), { maxRanges: 10 })
  assert.equal(result.ranges.length, 10)
  assert.equal(result.rangeCount, 500)
  assert.equal(result.differing, 500)
})

test('hex context marks the differing bytes', async () => {
  const context = await diffContext(blob('0123456789ABCDEFghij'), blob('0123456789ABCDEFgXij'), 17)
  assert.match(context.a, /^00000000  30 31/)
  assert.match(context.a, /00000010  67 \[68\] 69 6A/)
  assert.match(context.b, /00000010  67 \[58\] 69 6A/)
  const shorter = await diffContext(blob('abc'), blob('abcdef'), 3)
  assert.match(shorter.b, /61 62 63 \[64\] \[65\] \[66\]/)
  assert.equal(offsetLabel(4660), '4,660 (0x1234)')
})

test('Compare Two Files: identical, different and the wrong number of files', async () => {
  const same = await compareTwoFiles.run([new File(['same'], 'a.txt'), new File(['same'], 'b.txt')], specValues(compareTwoFiles))
  assert.equal(same.stats[0].value, 'Identical')
  assert.match(same.note, /Every one of the 4 bytes is the same/)

  const diff = await compareTwoFiles.run([new File(['line one\nline two\n'], 'old.txt'), new File(['line one\nline 2\n'], 'new.txt')], specValues(compareTwoFiles))
  const stats = Object.fromEntries(diff.stats.map(s => [s.label, s.value]))
  assert.equal(stats.Result, 'Different')
  assert.equal(stats['First difference at byte'], '14 (0xE) (line 2, character 6)')
  assert.equal(stats['Bytes that differ'], '4', '3 changed bytes plus 1 byte only in the longer file')
  assert.deepEqual(diff.table.columns, ['From byte', 'To byte', 'Length', 'File A (old.txt)', 'File B (new.txt)'])
  assert.equal(diff.table.rows.at(-1)[3], 'extra bytes')
  assert.match(diff.text, /^File A: old\.txt\n00000000/)
  assert.match(diff.note, /Text Diff/)

  const empty = await compareTwoFiles.run([new File([], 'a'), new File([], 'b')], specValues(compareTwoFiles))
  assert.equal(empty.note, 'Both files are empty.')
  assert.match((await compareTwoFiles.run([new File(['x'], 'a')], {})).error, /exactly two files/)
  assert.match((await compareTwoFiles.run([1, 2, 3].map(n => new File([String(n)], `${n}.txt`)), {})).error, /there are 3 now/)
})
