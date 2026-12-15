import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync, brotliCompressSync, brotliDecompressSync } from 'node:zlib'
import { existsSync, readFileSync } from 'node:fs'
import { inspectFont, readFontFile, readCmapRanges, readNames, blockCoverage, embeddingRights, fontInspector } from './font-inspect.js'

// ── A tiny font writer, so the tests know every value in the file ───────────

class Writer {
  constructor() { this.bytes = [] }
  u8(v) { this.bytes.push(v & 0xff); return this }
  u16(v) { return this.u8(v >> 8).u8(v) }
  i16(v) { return this.u16(v & 0xffff) }
  u32(v) { return this.u16(Math.floor(v / 65536) & 0xffff).u16(v & 0xffff) }
  i32(v) { return this.u32(v >>> 0) }
  tag(s) { for (const ch of s) this.u8(ch.charCodeAt(0)); return this }
  fixed(v) { return this.i32(Math.round(v * 65536)) }
  i64(v) { const big = BigInt(v); return this.u32(Number((big >> 32n) & 0xffffffffn)).u32(Number(big & 0xffffffffn)) }
  zeros(n) { for (let i = 0; i < n; i++) this.u8(0); return this }
  raw(arr) { for (const b of arr) this.u8(b); return this }
  get length() { return this.bytes.length }
  done() { return Uint8Array.from(this.bytes) }
}

const utf16 = s => { const w = new Writer(); for (const ch of s) w.u16(ch.charCodeAt(0)); return w.done() }
const SECONDS_1904_TO_2024 = (Date.UTC(2024, 0, 2) - Date.UTC(1904, 0, 1)) / 1000

function nameTable(records) {
  const strings = []
  let offset = 0
  const header = new Writer().u16(0).u16(records.length).u16(6 + records.length * 12)
  for (const r of records) {
    const data = r.platform === 1 ? Uint8Array.from(r.bytes) : utf16(r.text)
    header.u16(r.platform).u16(r.encoding).u16(r.language).u16(r.id).u16(data.length).u16(offset)
    strings.push(data)
    offset += data.length
  }
  for (const s of strings) header.raw(s)
  return header.done()
}

// Format 4 cmap: A–Z through idDelta (glyphs 1–26), a–c through the glyph array
// with "b" unmapped (glyph 0), and the required final 0xFFFF segment.
function cmapFormat4() {
  const segments = [
    { start: 0x41, end: 0x5a, delta: 1 - 0x41, rangeOffset: 0 },
    { start: 0x61, end: 0x63, delta: 0, glyphs: [27, 0, 29] },
    { start: 0xffff, end: 0xffff, delta: 1, rangeOffset: 0 },
  ]
  const segCount = segments.length
  const glyphArray = segments.flatMap(s => s.glyphs || [])
  const sub = new Writer().u16(4).u16(16 + segCount * 8 + glyphArray.length * 2).u16(0).u16(segCount * 2).u16(4).u16(1).u16(2)
  segments.forEach(s => sub.u16(s.end))
  sub.u16(0)
  segments.forEach(s => sub.u16(s.start))
  segments.forEach(s => sub.i16(s.delta))
  // idRangeOffset for segment 1 points from its own slot to the start of the glyph array.
  segments.forEach((s, i) => sub.u16(s.glyphs ? (segCount - i) * 2 : 0))
  glyphArray.forEach(g => sub.u16(g))
  const body = sub.done()
  return new Writer().u16(0).u16(1).u16(3).u16(1).u32(12).raw(body).done()
}

function cmapFormat12(groups) {
  const sub = new Writer().u16(12).u16(0).u32(16 + groups.length * 12).u32(0).u32(groups.length)
  groups.forEach(([a, b, g]) => sub.u32(a).u32(b).u32(g))
  return new Writer().u16(0).u16(1).u16(3).u16(10).u32(12).raw(sub.done()).done()
}

function testTables() {
  const head = new Writer().u32(0x00010000).fixed(1.5).u32(0).u32(0x5f0f3cf5).u16(0).u16(1000)
    .i64(SECONDS_1904_TO_2024).i64(SECONDS_1904_TO_2024).i16(-50).i16(-200).i16(1000).i16(900).u16(1).u16(8).i16(2).i16(0).i16(0).done()
  const hhea = new Writer().u32(0x00010000).i16(800).i16(-200).i16(0).u16(1000).zeros(26).u16(1).done()
  const maxp = new Writer().u32(0x00005000).u16(64).done()
  const os2 = new Writer().u16(4).i16(500).u16(700).u16(5).u16(8).zeros(48).tag('TEST').u16(0x20).u16(0x41).u16(0x63)
    .i16(800).i16(-200).i16(100).u16(900).u16(250).zeros(8).i16(480).i16(700).u16(0).u16(32).u16(2).done()
  const post = new Writer().u32(0x00030000).fixed(-12.5).i16(-100).i16(50).u32(0).zeros(16).done()
  const name = nameTable([
    { platform: 3, encoding: 1, language: 0x40c, id: 1, text: 'Testa FR' },
    { platform: 3, encoding: 1, language: 0x409, id: 1, text: 'Testa' },
    { platform: 3, encoding: 1, language: 0x409, id: 2, text: 'Bold' },
    { platform: 3, encoding: 1, language: 0x409, id: 4, text: 'Testa Bold' },
    { platform: 3, encoding: 1, language: 0x409, id: 5, text: 'Version 1.500' },
    { platform: 3, encoding: 1, language: 0x409, id: 6, text: 'Testa-Bold' },
    { platform: 3, encoding: 1, language: 0x409, id: 13, text: 'SIL Open Font License 1.1' },
    { platform: 3, encoding: 1, language: 0x409, id: 256, text: 'Weight' },
    // Mac Roman: "José" with é as byte 0x8E.
    { platform: 1, encoding: 0, language: 0, id: 9, bytes: [0x4a, 0x6f, 0x73, 0x8e] },
  ])
  // GSUB with an empty script list, three features and an empty lookup list.
  const gsub = new Writer().u16(1).u16(0).u16(10).u16(12).u16(32).u16(0)
    .u16(3).tag('smcp').u16(0).tag('liga').u16(0).tag('ss01').u16(0).u16(0).done()
  const fvar = new Writer().u16(1).u16(0).u16(16).u16(2).u16(1).u16(20).u16(2).u16(8)
    .tag('wght').fixed(100).fixed(400).fixed(900).u16(0).u16(256).done()
  return [['OS/2', os2], ['GSUB', gsub], ['cmap', cmapFormat4()], ['fvar', fvar], ['head', head], ['hhea', hhea], ['maxp', maxp], ['name', name], ['post', post]]
}

function buildTtf(tables) {
  const sorted = [...tables].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const header = new Writer().u32(0x00010000).u16(sorted.length).u16(0).u16(0).u16(0)
  let offset = 12 + sorted.length * 16
  const body = new Writer()
  for (const [tag, data] of sorted) {
    header.tag(tag).u32(0).u32(offset).u32(data.length)
    body.raw(data).zeros((4 - (data.length % 4)) % 4)
    offset += data.length + ((4 - (data.length % 4)) % 4)
  }
  return Uint8Array.from([...header.done(), ...body.done()])
}

function buildWoff(tables) {
  const header = new Writer().tag('wOFF').u32(0x00010000)
  const dir = new Writer()
  const body = new Writer()
  let offset = 44 + tables.length * 20
  for (const [tag, data] of tables) {
    const packed = deflateSync(data)
    const stored = packed.length < data.length ? packed : data
    dir.tag(tag).u32(offset).u32(stored.length).u32(data.length).u32(0)
    body.raw(stored).zeros((4 - (stored.length % 4)) % 4)
    offset += stored.length + ((4 - (stored.length % 4)) % 4)
  }
  header.u32(offset).u16(tables.length).u16(0).u32(0).u16(1).u16(0).zeros(20)
  return Uint8Array.from([...header.done(), ...dir.done(), ...body.done()])
}

const WOFF2_INDEX = { cmap: 0, head: 1, hhea: 2, maxp: 4, name: 5, 'OS/2': 6, post: 7, GSUB: 28, fvar: 47 }
function base128(n) {
  const out = [n & 0x7f]
  for (n >>>= 7; n; n >>>= 7) out.unshift(0x80 | (n & 0x7f))
  return out
}
function buildWoff2(tables) {
  const dir = new Writer()
  for (const [tag, data] of tables) dir.u8(WOFF2_INDEX[tag]).raw(base128(data.length))
  const packed = brotliCompressSync(Buffer.concat(tables.map(([, data]) => Buffer.from(data))))
  const header = new Writer().tag('wOF2').u32(0x00010000).u32(0).u16(tables.length).u16(0).u32(0).u32(packed.length).zeros(24)
  return Uint8Array.from([...header.done(), ...dir.done(), ...packed])
}

const rowsOf = report => Object.fromEntries(report.table.rows)
const statsOf = report => Object.fromEntries(report.stats.map(s => [s.label, s.value]))

// ── Tests ───────────────────────────────────────────────────────────────────

test('reads names, metrics, features and axes from a TrueType file', async () => {
  const report = await inspectFont(buildTtf(testTables()))
  assert.equal(report.error, undefined)
  const stats = statsOf(report)
  assert.equal(stats.Family, 'Testa', 'English name preferred over French')
  assert.equal(stats.Style, 'Bold')
  assert.equal(stats.Format, 'TTF · TrueType')
  assert.equal(stats.Glyphs, '64')
  assert.equal(stats.Characters, '28', 'A–Z plus a and c (b maps to no glyph)')
  assert.equal(stats.Weight, '700')
  assert.equal(stats.Variable, 'wght')
  const rows = rowsOf(report)
  assert.equal(rows['Full name'], 'Testa Bold')
  assert.equal(rows['PostScript name'], 'Testa-Bold')
  assert.equal(rows.Licence, 'SIL Open Font License 1.1')
  assert.equal(rows.Designer, 'José', 'Mac Roman decoded')
  assert.equal(rows['Font revision'], '1.500')
  assert.equal(rows['Units per em'], '1000')
  assert.equal(rows.Created, '2024-01-02')
  assert.equal(rows['Bounding box'], '-50, -200 to 1000, 900')
  assert.equal(rows['Weight class'], '700 (Bold)')
  assert.equal(rows['Width class'], '5 (Normal)')
  assert.equal(rows.Embedding, 'Editable: may be embedded in documents that are edited')
  assert.equal(rows['Vendor ID'], 'TEST')
  assert.equal(rows['Ascender / descender / line gap (typo)'], '800 / -200 / 100')
  assert.equal(rows['x-height'], '480')
  assert.equal(rows['Cap height'], '700')
  assert.equal(rows['Italic angle'], '-12.5°')
  assert.equal(rows.Monospaced, 'No')
  assert.equal(rows.Outlines, 'None (bitmap or colour only)')
  assert.equal(rows['Variable axes'], 'wght 100–900 (default 400) Weight')
  assert.equal(rows['Named instances'], '2')
  assert.equal(rows['OpenType features'], 'liga (standard ligatures), smcp (small caps), ss01 (stylistic set)')
  assert.equal(rows['Writing systems and symbols'], 'Basic Latin 28')
  assert.equal(report.text, 'ABCDEFGHIJKLMNOPQRSTUVWXYZac')
})

test('WOFF (zlib) gives the same report as the TTF', async () => {
  const ttf = await inspectFont(buildTtf(testTables()))
  const woff = await inspectFont(buildWoff(testTables()))
  assert.equal(woff.error, undefined)
  assert.equal(statsOf(woff).Format, 'WOFF · TrueType')
  assert.deepEqual(rowsOf(woff)['Full name'], rowsOf(ttf)['Full name'])
  assert.deepEqual(woff.text, ttf.text)
  assert.deepEqual(rowsOf(woff)['OpenType features'], rowsOf(ttf)['OpenType features'])
})

test('WOFF2 (Brotli) is read with a decompressor, or lists its tables without one', async () => {
  const bytes = buildWoff2(testTables())
  const injected = await inspectFont(bytes, { brotli: data => brotliDecompressSync(data) })
  assert.equal(injected.error, undefined)
  assert.equal(statsOf(injected).Family, 'Testa')
  assert.equal(statsOf(injected).Characters, '28')
  const builtIn = await inspectFont(bytes)
  assert.equal(statsOf(builtIn).Family, 'Testa', "Node's DecompressionStream handles brotli")
  const without = await inspectFont(bytes, { brotli: false })
  assert.equal(without.error, undefined)
  assert.match(without.note, /cannot unpack WOFF2/)
  assert.match(rowsOf(without).Tables, /^OS\/2 96 B, GSUB/)
  assert.equal(statsOf(without).Family, '—')
  // fvar and GSUB are listed but cannot be read: unknown, not "No" and "None".
  assert.equal(statsOf(without).Variable, '—')
  assert.equal(rowsOf(without)['OpenType features'], '—')
  assert.equal(statsOf(injected).Variable, 'wght')
})

test('WOFF2 with transformed glyf and loca tables (as real WOFF2 files have)', async () => {
  // glyf (index 10) and loca (index 11) with transform version 0 carry a
  // transformLength; loca's is 0. Their data is skipped, the rest is read.
  const tables = testTables()
  const dir = new Writer()
    .u8(10).raw(base128(100)).raw(base128(40))
    .u8(11).raw(base128(20)).raw(base128(0))
  for (const [tag, data] of tables) dir.u8(WOFF2_INDEX[tag]).raw(base128(data.length))
  const stream = Buffer.concat([Buffer.alloc(40, 7), ...tables.map(([, data]) => Buffer.from(data))])
  const packed = brotliCompressSync(stream)
  const header = new Writer().tag('wOF2').u32(0x00010000).u32(0).u16(tables.length + 2).u16(0).u32(0).u32(packed.length).zeros(24)
  const report = await inspectFont(Uint8Array.from([...header.done(), ...dir.done(), ...packed]))
  assert.equal(report.error, undefined)
  assert.equal(statsOf(report).Family, 'Testa')
  assert.equal(statsOf(report).Characters, '28')
  assert.equal(rowsOf(report).Outlines, 'TrueType')
  assert.match(rowsOf(report).Tables, /^glyf 100 B, loca 20 B, OS\/2 96 B/)
})

test('format 12 character maps (emoji and beyond)', () => {
  const bytes = cmapFormat12([[0x41, 0x43, 1], [0x1f600, 0x1f602, 4], [0x44, 0x44, 7]])
  const ranges = readCmapRanges(new DataView(bytes.buffer))
  assert.deepEqual(ranges, [[0x41, 0x44], [0x1f600, 0x1f602]])
  assert.deepEqual(blockCoverage(ranges), [{ block: 'Basic Latin', count: 4, size: 95 }, { block: 'Emoji and pictographs', count: 3, size: 2048 }])
})

test('a font with more characters than the box shows says it lists only the first ones', async () => {
  const small = await inspectFont(buildTtf(testTables()))
  assert.equal(small.textLabel, 'Characters in this font (copy them to test)')
  const cjk = testTables().map(([tag, data]) => (tag === 'cmap' ? ['cmap', cmapFormat12([[0x4e00, 0x9fff, 1]])] : [tag, data]))
  const big = await inspectFont(buildTtf(cjk))
  assert.equal(statsOf(big).Characters, '20,992')
  assert.equal([...big.text].length, 4000)
  assert.equal(big.textLabel, 'The first 4,000 characters in this font (copy them to test)')
})

test('name records fall back to other platforms', () => {
  const bytes = nameTable([{ platform: 1, encoding: 0, language: 0, id: 1, bytes: [0x41, 0x80] }, { platform: 0, encoding: 3, language: 0, id: 2, text: 'Italic' }])
  const names = readNames(new DataView(bytes.buffer))
  assert.equal(names.get(1), 'AÄ')
  assert.equal(names.get(2), 'Italic')
})

test('embedding permissions', () => {
  assert.equal(embeddingRights(0), 'Installable: may be embedded and installed')
  assert.equal(embeddingRights(2), 'Restricted: must not be embedded without permission')
  assert.equal(embeddingRights(4 | 0x100), 'Preview and print: may be embedded read-only; no subsetting')
})

test('collections show their first font', async () => {
  const ttf = buildTtf(testTables())
  // A TTC header pointing at one font placed right after it.
  const header = new Writer().tag('ttcf').u32(0x00010000).u32(1).u32(16).done()
  const shifted = buildTtfAt(16)
  const file = Uint8Array.from([...header, ...shifted])
  const info = await readFontFile(file)
  assert.equal(info.format, 'TTC (font collection)')
  assert.equal(info.tables.get('maxp').view.getUint16(4), 64)
  assert.ok(ttf.length > 0)
})

// The same font with table offsets counted from the start of a collection.
function buildTtfAt(base) {
  const sorted = [...testTables()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const header = new Writer().u32(0x00010000).u16(sorted.length).u16(0).u16(0).u16(0)
  let offset = base + 12 + sorted.length * 16
  const body = new Writer()
  for (const [tag, data] of sorted) {
    header.tag(tag).u32(0).u32(offset).u32(data.length)
    body.raw(data).zeros((4 - (data.length % 4)) % 4)
    offset += data.length + ((4 - (data.length % 4)) % 4)
  }
  return [...header.done(), ...body.done()]
}

test('a damaged optional table drops its rows, not the whole report', async () => {
  const tables = testTables().map(([tag, data]) => (tag === 'GSUB' ? [tag, Uint8Array.from([0, 1, 0, 0, 0, 10, 0xff, 0xf0])] : [tag, data]))
  const report = await inspectFont(buildTtf(tables))
  assert.equal(report.error, undefined)
  assert.equal(statsOf(report).Family, 'Testa')
  assert.equal(rowsOf(report)['Damaged tables'], 'GSUB (skipped)')
  assert.equal(rowsOf(report)['OpenType features'], 'None')
})

test('damaged or non-font files give a plain error', async () => {
  assert.match((await inspectFont(new TextEncoder().encode('Hello world 123'), { fileName: 'notes.txt' })).error, /^Could not read notes\.txt: this is not a font file/)
  assert.match((await inspectFont(new Uint8Array(4))).error, /too short/)
  const ttf = buildTtf(testTables())
  assert.match((await inspectFont(ttf.slice(0, 200))).error, /runs past the end of the file|damaged/)
})

test('the file shell spec reads a File and adds its size', async () => {
  const file = new File([buildTtf(testTables())], 'testa.ttf')
  const out = await fontInspector.run([file], {}, {})
  assert.equal(out.stats[0].label, 'File size')
  assert.equal(statsOf(out).Family, 'Testa')
  assert.deepEqual(await fontInspector.run([], {}, {}), { error: 'Add a font file.' })
})

// ── Hostile and damaged files ───────────────────────────────────────────────

/** A WOFF file from directory entries { tag, offset, comp, orig } and data blobs placed at { at, bytes }. */
function rawWoff(entries, blobs) {
  const size = Math.max(44 + entries.length * 20, ...blobs.map(b => b.at + b.bytes.length))
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  out.set([0x77, 0x4f, 0x46, 0x46]) // 'wOFF'
  view.setUint32(4, 0x00010000)
  view.setUint32(8, size)
  view.setUint16(12, entries.length)
  entries.forEach((e, i) => {
    const at = 44 + i * 20
    for (let k = 0; k < 4; k++) out[at + k] = e.tag.charCodeAt(k)
    view.setUint32(at + 4, e.offset)
    view.setUint32(at + 8, e.comp)
    view.setUint32(at + 12, e.orig)
  })
  for (const b of blobs) out.set(b.bytes, b.at)
  return out
}

test('WOFF tables that share their compressed bytes are refused', async () => {
  // Two tables point at one zlib stream of a megabyte of zeros: before, each was unpacked and kept.
  const zeros = deflateSync(Buffer.alloc(1 << 20))
  const at = 44 + 2 * 20
  const file = rawWoff([
    { tag: 'aaaa', offset: at, comp: zeros.length, orig: 1 << 20 },
    { tag: 'bbbb', offset: at, comp: zeros.length, orig: 1 << 20 },
  ], [{ at, bytes: zeros }])
  await assert.rejects(readFontFile(file), /the "bbbb" and "aaaa" tables overlap|the "aaaa" and "bbbb" tables overlap/)
  assert.match((await inspectFont(file, { fileName: 'x.woff' })).error, /^Could not read x\.woff: the "(aaaa|bbbb)" and "(aaaa|bbbb)" tables overlap\.$/)
})

test('a WOFF that unpacks to more than 32 MB shows only its table list', async () => {
  // Two 20 MB tables of zeros: about 40 KB on disk, 40 MB unpacked.
  const big = deflateSync(Buffer.alloc(20 << 20))
  const first = 44 + 2 * 20
  const second = first + big.length + ((4 - (big.length % 4)) % 4)
  const file = rawWoff([
    { tag: 'glyf', offset: first, comp: big.length, orig: 20 << 20 },
    { tag: 'CFF ', offset: second, comp: big.length, orig: 20 << 20 },
  ], [{ at: first, bytes: big }, { at: second, bytes: big }])
  const started = Date.now()
  const info = await readFontFile(file)
  assert.ok(Date.now() - started < 500, 'nothing is unpacked')
  assert.equal(info.tables.get('glyf').view, null)
  assert.equal(info.tables.get('glyf').length, 20 << 20)
  assert.match(info.note, /^This font unpacks to 40\.0 MB, more than the 32\.0 MB this tool reads, so only its list of tables is shown\.$/)
  const report = await inspectFont(file)
  assert.equal(report.error, undefined)
  assert.match(rowsOf(report).Tables, /^glyf 20\.0 MB, CFF 20\.0 MB$/)
})

test('a WOFF table that unpacks to more than it claims is stopped early', async () => {
  // Claims 100,000 bytes; the stream (about 65 KB) holds 64 MB of zeros. Unpacking stops just past the claim.
  const bomb = deflateSync(Buffer.alloc(64 << 20))
  assert.ok(bomb.length < 100000)
  const at = 44 + 20
  const file = rawWoff([{ tag: 'name', offset: at, comp: bomb.length, orig: 100000 }], [{ at, bytes: bomb }])
  const started = Date.now()
  await assert.rejects(readFontFile(file), /the "name" table unpacks to more than its stated size/)
  assert.ok(Date.now() - started < 1000, `stopped after ${Date.now() - started} ms`)
  // A directory longer than the file, and more tables than any font has.
  assert.match((await inspectFont(rawWoff([], []).map((b, i) => (i === 13 ? 5 : b)))).error, /table directory runs past the end/)
  const many = rawWoff(Array.from({ length: 1500 }, (_, i) => ({ tag: `t${String(i).padStart(3, '0')}`, offset: 0, comp: 0, orig: 0 })), [])
  assert.match((await inspectFont(many)).error, /lists 1500 tables, more than the 1024 this tool reads/)
})

test('WOFF2 data that unpacks to more than its directory says is stopped early', async () => {
  // The directory lists one 100-byte table; the Brotli stream holds 64 MB.
  const dir = new Writer().u8(WOFF2_INDEX.name).raw(base128(100))
  const packed = brotliCompressSync(Buffer.alloc(64 << 20))
  const header = new Writer().tag('wOF2').u32(0x00010000).u32(0).u16(1).u16(0).u32(0).u32(packed.length).zeros(24)
  const file = Uint8Array.from([...header.done(), ...dir.done(), ...packed])
  const started = Date.now()
  await assert.rejects(readFontFile(file), /the WOFF2 data unpacks to more than its table directory says/)
  assert.ok(Date.now() - started < 1500, `stopped after ${Date.now() - started} ms`)
  // A decompressor passed in (tests, other runtimes) is checked afterwards.
  await assert.rejects(readFontFile(file, { brotli: data => brotliDecompressSync(data) }), /unpacks to more than its table directory says/)
  // A directory claiming more than 32 MB is listed without unpacking.
  const hugeDir = new Writer().u8(WOFF2_INDEX.name).raw(base128(40 << 20))
  const listed = await readFontFile(Uint8Array.from([...header.done(), ...hugeDir.done(), ...packed]))
  assert.match(listed.note, /unpacks to 40\.0 MB, more than the 32\.0 MB/)
  assert.equal(listed.tables.get('name').view, null)
})

test('a character map that repeats the full range in every segment is read in one pass', async () => {
  // 32,767 segments, each claiming U+0000–U+FFFE: before, every code point of every segment was visited.
  const n = 32767
  const sub = new Writer().u16(4).u16(0xffff).u16(0).u16(n * 2).u16(0).u16(0).u16(0)
  for (let s = 0; s < n; s++) sub.u16(0xfffe)
  sub.u16(0)
  for (let s = 0; s < n; s++) sub.u16(0)
  for (let s = 0; s < n; s++) sub.u16(1)
  for (let s = 0; s < n; s++) sub.u16(0)
  const cmap = new Writer().u16(0).u16(1).u16(3).u16(1).u32(12).raw(sub.done()).done()
  const started = Date.now()
  assert.deepEqual(readCmapRanges(new DataView(cmap.buffer)), [[0, 0xfffe]])
  const report = await inspectFont(buildTtf([['cmap', cmap]]))
  assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`)
  assert.equal(statsOf(report).Characters, '65,535')
})

test('thousands of long names sharing one string are cut short', () => {
  // 2,000 English names, each pointing at the same 60 KB string.
  const count = 2000
  const length = 60000
  const w = new Writer().u16(0).u16(count).u16(6 + count * 12)
  for (let i = 0; i < count; i++) w.u16(3).u16(1).u16(0x409).u16(i).u16(length).u16(0)
  for (let i = 0; i < length / 2; i++) w.u16(0x41)
  const started = Date.now()
  const names = readNames(new DataView(w.done().buffer))
  assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`)
  const total = [...names.values()].reduce((sum, text) => sum + text.length, 0)
  assert.ok(total <= 1_000_000 + names.size, `${total} characters decoded`)
  assert.equal(names.get(0).length, 16_001, '16,000 characters and an ellipsis')
  assert.ok(names.get(0).endsWith('A…'))
  assert.ok(names.size < count)
})

test('a real system font, when this computer has one', { skip: !existsSync('C:/Windows/Fonts/arial.ttf') && 'no Arial here' }, async () => {
  const report = await inspectFont(readFileSync('C:/Windows/Fonts/arial.ttf'))
  const stats = statsOf(report)
  assert.equal(stats.Family, 'Arial')
  assert.equal(rowsOf(report)['Units per em'], '2048')
  assert.equal(rowsOf(report).Outlines, 'TrueType')
  assert.ok(Number(stats.Characters.replace(/,/g, '')) > 500)
})
