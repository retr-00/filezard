import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { sizeGroups, fingerprint, findDuplicates, keeperOf, duplicatesCsv, extraCopiesJson } from './duplicates.js'

const item = (path, content, lastModified = 1000) => {
  const file = new File([content], path.split('/').pop(), { lastModified })
  return { path, name: file.name, size: file.size, lastModified, file }
}
const sha = content => createHash('sha256').update(content).digest('hex')

test('only files sharing a size can be duplicates', () => {
  const list = [item('a', 'xx'), item('b', 'yy'), item('c', 'zzz'), item('d', ''), item('e', '')]
  assert.deepEqual(sizeGroups(list).map(g => g.map(i => i.path)), [['a', 'b']])
  assert.deepEqual(sizeGroups(list, { minSize: 0 }).map(g => g.map(i => i.path)), [['a', 'b'], ['d', 'e']])
})

test('fingerprints: the real SHA-256 for small files, a chunked one for large files', async () => {
  assert.deepEqual(await fingerprint(new Blob(['hello'])), { hash: sha('hello'), exact: true })
  const big = new Uint8Array(100).map((_, i) => i)
  const chunked = await fingerprint(new Blob([big]), { chunkSize: 32 })
  assert.equal(chunked.exact, false)
  const parts = [0, 32, 64, 96].map(s => createHash('sha256').update(big.subarray(s, s + 32)).digest())
  assert.equal(chunked.hash, createHash('sha256').update(Buffer.concat(parts)).digest('hex'))
  const changed = big.slice()
  changed[99] = 0
  assert.notEqual((await fingerprint(new Blob([changed]), { chunkSize: 32 })).hash, chunked.hash)
})

test('finds identical files and ignores same-size files with other content', async () => {
  const list = [
    item('a.txt', 'hello', 3000),
    item('backup/a copy.txt', 'hello', 1000),
    item('c.txt', 'world'),
    item('d.txt', 'hello!'),
    item('e.txt', ''),
    item('f.txt', ''),
  ]
  const seen = []
  const result = await findDuplicates(list, { progress: f => seen.push(f) })
  assert.equal(result.groups.length, 1)
  const [group] = result.groups
  assert.deepEqual(group.items.map(i => i.path), ['a.txt', 'backup/a copy.txt'])
  assert.equal(group.size, 5)
  assert.equal(group.exact, true)
  assert.equal(group.hash, sha('hello'))
  assert.equal(group.keep.path, 'backup/a copy.txt', 'the oldest copy is suggested as the one to keep')
  assert.equal(result.candidates, 3)
  assert.equal(result.extraCopies, 1)
  assert.equal(result.wastedBytes, 5)
  assert.deepEqual(result.errors, [])
  assert.ok(seen.every(f => f >= 0 && f <= 1) && seen.at(-1) === 1)
  const withEmpty = await findDuplicates(list, { minSize: 0 })
  assert.equal(withEmpty.groups.length, 2)
})

test('large files: same start, different end are told apart by the full check', async () => {
  const base = new Uint8Array(100).map((_, i) => (i * 3) & 255)
  const other = base.slice()
  other[90] ^= 1
  const list = [item('x.bin', base), item('x-copy.bin', base.slice()), item('y.bin', other), item('z.bin', base.slice(), 500)]
  const result = await findDuplicates(list, { quickBytes: 8, chunkSize: 16 })
  assert.equal(result.groups.length, 1)
  assert.deepEqual(result.groups[0].items.map(i => i.path), ['x-copy.bin', 'x.bin', 'z.bin'])
  assert.equal(result.groups[0].exact, false)
  assert.equal(result.groups[0].keep.path, 'z.bin')
  assert.equal(result.extraCopies, 2)
  assert.equal(result.wastedBytes, 200)
})

test('groups are sorted by wasted space; unreadable files are reported, not fatal', async () => {
  const gone = { path: 'gone.txt', name: 'gone.txt', size: 5, lastModified: 0, file: { size: 5, slice: () => ({ arrayBuffer: () => Promise.reject(Object.assign(new Error('x'), { name: 'NotFoundError' })) }) } }
  const list = [item('s1', 'ab'), item('s2', 'ab'), item('b1', 'long content'), item('b2', 'long content'), item('h.txt', 'hello'), gone, item('h2.txt', 'hello')]
  const result = await findDuplicates(list)
  assert.deepEqual(result.groups.map(g => g.size), [12, 5, 2])
  assert.deepEqual(result.errors, [{ path: 'gone.txt', message: 'The file is gone.' }])
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(findDuplicates(list, { signal: controller.signal }), { name: 'AbortError' })
})

test('Stop takes effect inside a group of same-size files, in both stages', async () => {
  // Six files of the same size: one size group. The read number `abortAt` presses Stop.
  for (const { options, abortAt, total } of [{ options: {}, abortAt: 2, total: 6 }, { options: { quickBytes: 2 }, abortAt: 8, total: 12 }]) {
    const controller = new AbortController()
    let reads = 0
    const watched = file => ({
      size: file.size,
      slice: (start, end) => ({ arrayBuffer: () => { if (++reads === abortAt) controller.abort(); return file.slice(start, end).arrayBuffer() } }),
    })
    const list = Array.from({ length: 6 }, (_, i) => {
      const it = item(`f${i}.bin`, `same-size-${i}`)
      return { ...it, file: watched(it.file) }
    })
    await assert.rejects(findDuplicates(list, { ...options, signal: controller.signal }), { name: 'AbortError' })
    assert.equal(reads, abortAt, `no file is read after Stop (${total} reads without it)`)
  }
})

test('reports: CSV with the suggested keeper, and a list of extra copies', async () => {
  const result = await findDuplicates([item('one/a.txt', 'same', 2000), item('two/a.txt', 'same', 1000), item('three/a.txt', 'same', 3000)])
  const report = duplicatesCsv(result.groups)
  assert.ok(report.startsWith('\uFEFFGroup,'), 'a byte order mark comes first, for Excel')
  const csv = report.slice(1).split('\r\n')
  assert.equal(csv[0], 'Group,Path,Size (bytes),Size,Last modified,Suggested,Content fingerprint (SHA-256)')
  assert.match(csv[1], /^1,one\/a\.txt,4,4 B,.*,extra copy,[0-9a-f]{64}$/)
  assert.match(csv[3], /^1,two\/a\.txt,4,4 B,.*,keep,/)
  assert.equal(extraCopiesJson(result.groups), '[\n  "one/a.txt",\n  "three/a.txt"\n]\n')
  assert.deepEqual(JSON.parse(extraCopiesJson(result.groups)), ['one/a.txt', 'three/a.txt'])
  assert.equal(extraCopiesJson([]), '[]\n')
  assert.equal(keeperOf([{ path: 'b/x', lastModified: 0 }, { path: 'a/x', lastModified: 0 }]).path, 'a/x', 'without dates: shortest path, then name order')
})

test('the list of extra copies cannot name a different file: line breaks and look-alike names stay inside their quotes', async () => {
  // A newer copy of a photo, in a folder whose name holds a line break: as plain lines it
  // would read "x" and "Photos/Q3 budget.xlsx", naming a unique file as an extra copy.
  const tricky = ['x\nPhotos/Q3 budget.xlsx', 'budget.xlsx\r', 'line\u2028sep.jpg', '"quoted".jpg', ' lead.jpg', 'tab\there.jpg', 'next\u0085line.jpg', 'rlo\u202Egpj.exe']
  const items = [item('Photos/IMG_1.jpg', 'same', 1000), ...tricky.map((path, i) => item(path, 'same', 2000 + i)), item('Photos/Q3 budget.xlsx', 'unique')]
  const result = await findDuplicates(items)
  assert.equal(result.groups[0].keep.path, 'Photos/IMG_1.jpg')
  const list = extraCopiesJson(result.groups)
  assert.deepEqual(JSON.parse(list).sort(), [...tricky].sort(), 'every path comes back exactly')
  const lines = list.split(/\r\n|[\n\r\u0085\u2028\u2029]/)
  assert.equal(lines.length, tricky.length + 3, 'one line per path, plus the brackets and the final line break')
  assert.ok(!lines.some(line => line.trim().replace(/^"|",?$/g, '') === 'Photos/Q3 budget.xlsx'), 'no line names the unique file')
  assert.ok(!/[\u0080-\u009f\u2028\u2029\u202A-\u202E]/.test(list), 'invisible and direction characters are escaped')
})

test('the CSV report starts with a UTF-8 byte order mark, so Excel reads non-Latin names', async () => {
  const result = await findDuplicates([item('Fotos/café.jpg', 'same'), item('Отчёты/итог.jpg', 'same'), item('写真/東京.jpg', 'same')])
  const csv = duplicatesCsv(result.groups)
  // What the download button saves: downloadData puts the text in a Blob (UTF-8).
  const bytes = new Uint8Array(await new Blob([csv], { type: 'text/csv;charset=utf-8' }).arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
  assert.notDeepEqual([...bytes.slice(3, 6)], [0xef, 0xbb, 0xbf], 'only one byte order mark')
  const rows = new TextDecoder().decode(bytes).split('\r\n') // the decoder drops the mark, as spreadsheets do
  assert.match(rows[0], /^Group,Path,Size \(bytes\),/)
  for (const path of ['Fotos/café.jpg', 'Отчёты/итог.jpg', '写真/東京.jpg']) {
    assert.ok(rows.some(row => row.startsWith(`1,${path},4,4 B,`)), path)
  }
})
