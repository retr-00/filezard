import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync, crc32 as zlibCrc32 } from 'node:zlib'
import JSZip from 'jszip'
import {
  decodeZipName, safeEntryPath, formatZipDate, zipErrorMessage, uniquePaths, openZip, readEntry, extractable,
  savedPercent, extractFolderName, safeSegment, extractEntriesTo, imagePreview, MAX_SVG_PREVIEW_BYTES,
} from './zip-read.js'
import { toBase64 } from './files-util.js'

const enc = new TextEncoder()
const u16 = n => [n & 255, (n >> 8) & 255]
const u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]

/**
 * Writes a ZIP by hand so tests can build archives no normal tool would make.
 * entry: { name (string or bytes), data (raw content), method 0|8, flags, crc, size, csize, stored (bytes as written),
 *          at (writes no data of its own: the central directory points at this offset instead) }
 */
function buildZip(entries) {
  const parts = []
  const central = []
  let offset = 0
  const locals = entries.map(entry => {
    const name = typeof entry.name === 'string' ? enc.encode(entry.name) : Uint8Array.from(entry.name)
    const raw = typeof entry.data === 'string' ? enc.encode(entry.data) : (entry.data || new Uint8Array())
    const method = entry.method ?? 8
    const stored = entry.stored || (method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw)
    const flags = entry.flags ?? (typeof entry.name === 'string' && /[^\x00-\x7f]/.test(entry.name) ? 0x800 : 0)
    const crc = entry.crc ?? zlibCrc32(raw)
    const size = entry.size ?? raw.length
    const csize = entry.csize ?? stored.length
    const header = [...u32(0x04034b50), ...u16(20), ...u16(flags), ...u16(method), ...u16(0x6000), ...u16(0x5822), ...u32(crc), ...u32(csize), ...u32(size), ...u16(name.length), ...u16(0), ...name]
    return { name, stored, flags, method, crc, size, csize, header }
  })
  locals.forEach((local, i) => {
    if (entries[i].at !== undefined) local.offset = entries[i].at
    else {
      local.offset = offset
      const chunk = Uint8Array.from([...local.header, ...local.stored])
      parts.push(chunk)
      offset += chunk.length
    }
    central.push(Uint8Array.from([
      ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(local.flags), ...u16(local.method), ...u16(0x6000), ...u16(0x5822),
      ...u32(local.crc), ...u32(local.csize), ...u32(local.size), ...u16(local.name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0),
      ...u32(local.offset), ...local.name,
    ]))
  })
  const cdSize = central.reduce((s, c) => s + c.length, 0)
  const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length), ...u32(cdSize), ...u32(offset), ...u16(0)])
  const all = [...parts, ...central, end]
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of all) { out.set(p, o); o += p.length }
  return out
}

test('entry names: UTF-8 when valid, otherwise the old DOS code page', () => {
  assert.equal(decodeZipName(enc.encode('naïve.txt')), 'naïve.txt')
  assert.equal(decodeZipName([0x82, ...enc.encode('tude.txt')]), 'étude.txt')
  assert.equal(decodeZipName([0x8e, 0x99, 0x9a, 0xe1]), 'ÄÖÜß')
})

test('paths cannot leave the extraction folder', () => {
  assert.deepEqual(safeEntryPath('docs/readme.txt'), { path: 'docs/readme.txt', flags: [] })
  assert.deepEqual(safeEntryPath('../../etc/passwd'), { path: 'etc/passwd', flags: ['traversal'] })
  assert.deepEqual(safeEntryPath('/etc/passwd'), { path: 'etc/passwd', flags: ['absolute'] })
  assert.deepEqual(safeEntryPath('C:\\Windows\\win.ini'), { path: 'Windows/win.ini', flags: ['absolute'] })
  assert.deepEqual(safeEntryPath('a/../../b.txt'), { path: 'b.txt', flags: ['traversal'] })
  assert.deepEqual(safeEntryPath('a/./b//c.txt'), { path: 'a/b/c.txt', flags: [] })
  assert.deepEqual(safeEntryPath('a/b/../c.txt'), { path: 'a/c.txt', flags: [] })
  assert.deepEqual(safeEntryPath('dir/con.txt'), { path: 'dir/_con.txt', flags: ['renamed'] })
  assert.deepEqual(safeEntryPath('what?.txt'), { path: 'what_.txt', flags: ['renamed'] })
  assert.deepEqual(safeEntryPath('..'), { path: '', flags: ['traversal'] })
  assert.equal(safeSegment('ok.txt'), 'ok.txt')
})

test('dates, sizes and names for display', () => {
  assert.equal(formatZipDate(new Date(Date.UTC(2024, 0, 2, 13, 45, 10))), '2024-01-02 13:45')
  assert.equal(formatZipDate(null), '—')
  assert.equal(savedPercent(1000, 250), '75%')
  assert.equal(savedPercent(0, 0), '0%')
  assert.equal(savedPercent(100, 120), '0%')
  assert.equal(extractFolderName('Holiday photos.zip'), 'Holiday photos')
  assert.equal(extractFolderName('..zip'), '_')
  assert.equal(extractFolderName(''), 'extracted')
  assert.deepEqual(uniquePaths(['a/x.txt', 'a/X.txt', 'b/x.txt', 'a/x (2).txt']), ['a/x.txt', 'a/X (2).txt', 'b/x.txt', 'a/x (2) (2).txt'])
  assert.match(zipErrorMessage(new Error('Encrypted zip are not supported')), /password-protected/)
  assert.match(zipErrorMessage(new Error('Corrupted zip: can\'t find end of central directory')), /not a ZIP/)
  assert.match(zipErrorMessage(new Error('weird')), /could not be read/)
})

test('a normal ZIP is listed and unpacked with its checksum verified', async () => {
  const zip = new JSZip()
  const text = 'hello '.repeat(500)
  zip.file('docs/readme.txt', text, { date: new Date(Date.UTC(2023, 5, 7, 8, 9)) })
  zip.file('photo.bin', new Uint8Array([1, 2, 3, 4]), { compression: 'STORE' })
  zip.folder('empty')
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  const opened = await openZip(data)
  assert.equal(opened.entries.length, 2)
  assert.equal(opened.folders, 2, 'docs/ and empty/')
  assert.equal(opened.blocked, null)
  assert.deepEqual(opened.warnings, [])
  const readme = opened.entries.find(e => e.path === 'docs/readme.txt')
  assert.equal(readme.size, text.length)
  assert.equal(readme.method, 'Deflate')
  assert.ok(readme.compressedSize < readme.size)
  assert.equal(formatZipDate(readme.date), '2023-06-07 08:09')
  assert.equal(opened.entries.find(e => e.path === 'photo.bin').method, 'Stored')
  assert.equal(opened.totalSize, text.length + 4)
  assert.equal(new TextDecoder().decode(await readEntry(opened.zip, readme)), text)
  assert.deepEqual([...await readEntry(opened.zip, opened.entries.find(e => e.path === 'photo.bin'))], [1, 2, 3, 4])
})

test('a large entry can be streamed to an async sink chunk by chunk', async () => {
  const content = new Uint8Array(400000).map((_, i) => (i * 7919) & 255)
  const opened = await openZip(buildZip([{ name: 'big.bin', data: content }]))
  const received = []
  const written = await readEntry(opened.zip, opened.entries[0], {
    onChunk: chunk => new Promise(resolve => setTimeout(() => { received.push(chunk.slice()); resolve() }, 1)),
  })
  assert.equal(written, content.length)
  const joined = new Uint8Array(written)
  let o = 0
  for (const c of received) { joined.set(c, o); o += c.length }
  assert.deepEqual(joined, content)
  assert.ok(received.length > 1)
})

test('a failed write is reported in plain words, keeping the browser error by name', async () => {
  const opened = await openZip(buildZip([{ name: 'docs/big.bin', data: new Uint8Array(300000).fill(7) }]))
  const full = Object.assign(new Error('The operation failed because it would cause the application to exceed its storage quota.'), { name: 'QuotaExceededError' })
  let calls = 0
  const error = await readEntry(opened.zip, opened.entries[0], { onChunk: () => { calls++; return Promise.reject(full) } }).then(() => null, e => e)
  assert.ok(error, 'the write failure rejects')
  assert.equal(error.message, '“docs/big.bin” could not be saved.', 'the raw browser text is not shown')
  assert.equal(error.cause?.name, 'QuotaExceededError', 'the cause is kept for a plain-words explanation')
  assert.ok(calls >= 1)
})

test('names that try to escape the folder are kept inside it and reported', async () => {
  const data = buildZip([
    { name: '../evil.txt', data: 'x' },
    { name: '/abs.txt', data: 'y' },
    { name: 'C:\\Windows\\win.ini', data: 'z' },
    { name: 'a:b.txt', data: '1' },
    { name: 'a_b.txt', data: '2' },
    { name: [0x82, 0x74, 0x2e, 0x74, 0x78, 0x74], data: 'cp437' }, // "\u00e9t.txt" in CP437, no UTF-8 flag
  ])
  const opened = await openZip(data)
  const paths = opened.entries.map(e => e.path)
  assert.ok(paths.includes('evil.txt'))
  assert.ok(paths.includes('abs.txt'))
  assert.ok(paths.includes('Windows/win.ini'))
  assert.ok(paths.every(p => !p.includes('..') && !p.startsWith('/') && !p.includes(':') && !p.includes('\\')))
  assert.ok(opened.entries.find(e => e.name === '../evil.txt').flags.includes('traversal'))
  const outs = opened.entries.filter(e => e.path === 'a_b.txt').map(e => e.outPath).sort()
  assert.deepEqual(outs, ['a_b (2).txt', 'a_b.txt'], 'two names that become the same get a counter')
  assert.ok(paths.includes('ét.txt'), 'CP437 name decoded')
  assert.match(opened.warnings.join(' '), /3 names tried to point outside the folder/)
  assert.match(opened.warnings.join(' '), /1 name had characters that are not allowed/)
  assert.equal(opened.blocked, null)
})

test('an entry that inflates past its declared size is stopped (ZIP bomb guard)', async () => {
  const zeros = new Uint8Array(200000)
  const data = buildZip([{ name: 'bomb.bin', data: zeros, size: 1000, crc: 0 }])
  const opened = await openZip(data)
  const entry = opened.entries[0]
  assert.equal(entry.size, 1000)
  assert.equal(entry.problem, null, 'the declared ratio looks normal')
  await assert.rejects(readEntry(opened.zip, entry), /unpacks to more data than the ZIP declares/)
})

test('impossible declared ratios and overlapping entries are refused before unpacking', async () => {
  const lying = await openZip(buildZip([{ name: 'huge.bin', data: 'tiny', size: 50 * 1024 * 1024 }]))
  assert.match(lying.entries[0].problem, /ZIP bomb/)
  assert.deepEqual(extractable(lying.entries), [])
  await assert.rejects(readEntry(lying.zip, lying.entries[0]), /was not extracted/)
  assert.match(lying.warnings.join(' '), /1 file will not be extracted/)

  // The first entry's stored data holds the second entry's header and data: the
  // overlapping trick that lets a small ZIP list far more data than it contains.
  const bData = 'B'.repeat(2000)
  const bLocal = buildZip([{ name: 'b.txt', data: bData, method: 0 }]).subarray(0, 30 + 5 + 2000)
  const overlapped = buildZip([{ name: 'a.txt', data: bLocal, method: 0 }, { name: 'b.txt', data: bData, method: 0, at: 30 + 5 }])
  const opened = await openZip(overlapped)
  assert.equal(opened.entries.length, 2)
  assert.ok(opened.totalCompressed > opened.size)
  assert.match(opened.blocked, /overlap/)
})

test('image previews: raster formats through a blob: URL, SVG only through a data: URL', () => {
  const svg = enc.encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(document.domain)"><script>alert(1)</script></svg>')
  const shown = imagePreview({ id: 'text-svg', mime: 'image/svg+xml' }, svg)
  assert.equal(shown.via, 'data', 'a blob: URL would open as a page of this site in a new tab, scripts and all')
  assert.ok(shown.url.startsWith('data:image/svg+xml;base64,'))
  assert.deepEqual(new Uint8Array(Buffer.from(shown.url.slice(shown.url.indexOf(',') + 1), 'base64')), svg)
  assert.deepEqual(imagePreview({ id: 'text-svg' }, new Uint8Array(MAX_SVG_PREVIEW_BYTES + 1)), { via: 'none' })
  for (const [id, mime] of [['png', 'image/png'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['avif', 'image/avif']]) {
    assert.deepEqual(imagePreview({ id, mime: 'text/html' }, new Uint8Array(4)), { via: 'blob', mime }, id)
  }
  for (const id of ['html', 'xml', 'pdf', 'tiff', 'heic']) assert.equal(imagePreview({ id, mime: 'image/svg+xml' }, new Uint8Array(4)), null, id)
  assert.equal(imagePreview(null, new Uint8Array(4)), null)
  assert.equal(toBase64(enc.encode('hello, world')), Buffer.from('hello, world').toString('base64'))
})

test('names a disk treats as the same (letter case, Unicode forms, trailing dots) get a counter', () => {
  const nfc = 'café.txt'
  const nfd = 'cafe\u0301.txt'
  assert.notEqual(nfc, nfd, 'two different strings')
  assert.equal(nfc.normalize('NFC'), nfd.normalize('NFC'), 'that macOS stores as one name')
  assert.deepEqual(uniquePaths([nfc, nfd]), [nfc, 'cafe\u0301 (2).txt'])
  assert.deepEqual(uniquePaths([`docs/${nfc}`, `DOCS/${nfd.toUpperCase()}`]), [`docs/${nfc}`, `DOCS/CAFE\u0301 (2).TXT`])
  assert.notEqual(uniquePaths(['notes.txt', 'notes.txt.'])[1], 'notes.txt.')
})

// A folder like a real disk, where different strings can name one file: letter case and
// Unicode forms, and Windows short names (REPORT~1.PDF stands for report-final.pdf).
// Opening a name the disk already has opens that file; closing a write replaces its content.
function diskFolder(aliases = {}) {
  const entries = new Map()
  const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
  const find = name => [...entries.keys()].find(key => same(key, aliases[name] ?? name)) ?? null
  const error = name => Object.assign(new Error(name), { name })
  const folder = {
    kind: 'directory',
    entries,
    async getFileHandle(name, { create = false } = {}) {
      let key = find(name)
      if (!key) {
        if (!create) throw error('NotFoundError')
        key = name
        entries.set(key, { kind: 'file', content: '' })
      }
      const entry = entries.get(key)
      if (entry.kind !== 'file') throw error('TypeMismatchError')
      return {
        kind: 'file',
        async createWritable() {
          let text = ''
          return {
            async write(chunk) { text += new TextDecoder().decode(chunk) },
            async close() { entry.content = text },
            async abort() {},
          }
        },
      }
    },
    async getDirectoryHandle(name, { create = false } = {}) {
      let key = find(name)
      if (!key) {
        if (!create) throw error('NotFoundError')
        key = name
        entries.set(key, { kind: 'directory', folder: diskFolder(aliases) })
      }
      const entry = entries.get(key)
      if (entry.kind !== 'directory') throw error('TypeMismatchError')
      return entry.folder
    },
    async removeEntry(name) {
      const key = find(name)
      if (!key) throw error('NotFoundError')
      entries.delete(key)
    },
  }
  return folder
}
const filesIn = folder => Object.fromEntries([...folder.entries].filter(([, e]) => e.kind === 'file').map(([name, e]) => [name, e.content]))

test('extracting to a folder never lets a later file replace an earlier one the disk sees as the same name', async () => {
  const aliases = { 'REPORT~1.PDF': 'report-final.pdf' }
  const archive = await openZip(buildZip([{ name: 'report-final.pdf', data: 'ENTRY 1: the report you previewed' }, { name: 'REPORT~1.PDF', data: 'ENTRY 2: other bytes' }]))
  const disk = diskFolder(aliases)
  const steps = []
  const result = await extractEntriesTo(archive.zip, archive.entries, disk, { progress: (done, total, path) => steps.push([done, total, path]) })
  assert.equal(result.saved, 2)
  assert.deepEqual(result.failed, [])
  assert.deepEqual(filesIn(disk), { 'report-final.pdf': 'ENTRY 1: the report you previewed', 'REPORT~1 (2).PDF': 'ENTRY 2: other bytes' })
  assert.deepEqual(result.renamed, [{ path: 'REPORT~1.PDF', savedAs: 'REPORT~1 (2).PDF' }])
  assert.deepEqual(steps, [[0, 2, 'report-final.pdf'], [1, 2, 'REPORT~1.PDF']])

  // A damaged later entry removes only the file it created itself.
  const damaged = await openZip(buildZip([{ name: 'report-final.pdf', data: 'ENTRY 1' }, { name: 'REPORT~1.PDF', data: 'ENTRY 2', crc: 12345 }]))
  const disk2 = diskFolder(aliases)
  const second = await extractEntriesTo(damaged.zip, damaged.entries, disk2)
  assert.equal(second.saved, 1)
  assert.equal(second.failed.length, 1)
  assert.match(second.failed[0].error.message, /checksum does not match/)
  assert.deepEqual(filesIn(disk2), { 'report-final.pdf': 'ENTRY 1' })
})

test('extracting keeps both Unicode forms of a name and every folder, and reports the names it changed', async () => {
  const archive = await openZip(buildZip([
    { name: 'notes/café.txt', data: 'NFC' }, { name: 'NOTES/cafe\u0301.txt', data: 'NFD' }, { name: 'a_b.txt', data: '1' }, { name: 'a:b.txt', data: '2' },
  ]))
  const disk = diskFolder()
  const result = await extractEntriesTo(archive.zip, archive.entries, disk)
  assert.equal(result.saved, 4)
  const notes = disk.entries.get('notes').folder
  assert.deepEqual(filesIn(notes), { 'café.txt': 'NFC', 'cafe\u0301 (2).txt': 'NFD' })
  assert.deepEqual(filesIn(disk), { 'a_b.txt': '1', 'a_b (2).txt': '2' })
  assert.deepEqual(result.renamed.map(r => r.savedAs).sort(), ['NOTES/cafe\u0301 (2).txt', 'a_b (2).txt'].sort())
  // Stopping before the next file.
  let calls = 0
  const stopped = await extractEntriesTo(archive.zip, archive.entries, diskFolder(), { stopped: () => ++calls > 2 })
  assert.equal(stopped.saved, 2)
  assert.equal(stopped.stopped, true)
})

test('damaged, encrypted, unsupported and non-ZIP files give plain messages', async () => {
  const badCrc = await openZip(buildZip([{ name: 'a.txt', data: 'hello', crc: 12345 }]))
  await assert.rejects(readEntry(badCrc.zip, badCrc.entries[0]), /checksum does not match/)
  await assert.rejects(openZip(buildZip([{ name: 'secret.txt', data: 'x', flags: 1 }])), /password-protected/)
  await assert.rejects(openZip(buildZip([{ name: 'a.bz2', data: 'x', method: 12, stored: enc.encode('x') }])), /compression method/)
  await assert.rejects(openZip(enc.encode('this is not a zip file at all')), /not a ZIP archive/)
  const three = await new JSZip().file('a', '1').file('b', '2').file('c', '3').generateAsync({ type: 'uint8array' })
  await assert.rejects(openZip(three, { maxEntries: 2 }), /holds 3 files/)
  const ok = await openZip(three)
  await assert.rejects(readEntry(ok.zip, ok.entries[0], { limit: 0 }), /too large to open here/)
})
