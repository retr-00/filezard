import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { buildIco, readIco, pngSize, PNG_SIGNATURE } from './image-make-ico.js'
import { crc32 } from '../files/files-util.js'

/** A real, minimal PNG (8-bit RGBA, one colour) made with zlib. */
function makePng(width, height, rgba = [255, 0, 0, 255]) {
  const chunk = (type, data) => {
    const body = new Uint8Array(4 + data.length)
    body.set([...type].map(c => c.charCodeAt(0)))
    body.set(data, 4)
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    out.set(body, 4)
    view.setUint32(8 + data.length, crc32(body))
    return out
  }
  const ihdr = new Uint8Array(13)
  const v = new DataView(ihdr.buffer)
  v.setUint32(0, width)
  v.setUint32(4, height)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const raw = new Uint8Array(height * (1 + width * 4))
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(rgba, y * (1 + width * 4) + 1 + x * 4)
  const parts = [new Uint8Array(PNG_SIGNATURE), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8)
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

test('PNG sizes are read from the header', () => {
  assert.deepEqual(pngSize(makePng(3, 7)), { width: 3, height: 7 })
  assert.equal(pngSize(new Uint8Array([1, 2, 3])), null)
})

test('an ICO file is laid out byte by byte as the format says', () => {
  const p32 = makePng(32, 32)
  const p16 = makePng(16, 16, [0, 255, 0, 255])
  const p256 = makePng(256, 256)
  const ico = buildIco([{ png: p32 }, { png: p16 }, { png: p256 }])
  // ICONDIR: reserved 0, type 1, three images.
  assert.deepEqual([...ico.subarray(0, 6)], [0, 0, 1, 0, 3, 0])
  // Entries are sorted smallest first; 256 is written as 0.
  const entry = i => ico.subarray(6 + 16 * i, 6 + 16 * (i + 1))
  assert.deepEqual([...entry(0).subarray(0, 4)], [16, 16, 0, 0])
  assert.deepEqual([...entry(1).subarray(0, 4)], [32, 32, 0, 0])
  assert.deepEqual([...entry(2).subarray(0, 4)], [0, 0, 0, 0])
  for (let i = 0; i < 3; i++) {
    assert.equal(u16(entry(i), 4), 1, 'colour planes')
    assert.equal(u16(entry(i), 6), 32, 'bits per pixel')
  }
  // Sizes and offsets: the data starts right after the 6 + 3 × 16 byte directory.
  assert.equal(u32(entry(0), 8), p16.length)
  assert.equal(u32(entry(0), 12), 54)
  assert.equal(u32(entry(1), 12), 54 + p16.length)
  assert.equal(u32(entry(2), 12), 54 + p16.length + p32.length)
  assert.equal(ico.length, 54 + p16.length + p32.length + p256.length)
  // The PNGs are stored unchanged.
  assert.deepEqual([...ico.subarray(54, 54 + p16.length)], [...p16])
  assert.deepEqual([...ico.subarray(ico.length - p256.length)], [...p256])
})

test('reading an ICO gives back its images', () => {
  const ico = buildIco([{ png: makePng(48, 48) }, { png: makePng(16, 16) }])
  const parsed = readIco(ico)
  assert.equal(parsed.type, 'icon')
  assert.deepEqual(parsed.entries.map(e => [e.width, e.height, e.format, e.bitCount]), [[16, 16, 'png', 32], [48, 48, 'png', 32]])
  const first = parsed.entries[0]
  assert.deepEqual(pngSize(ico.subarray(first.offset, first.offset + first.size)), { width: 16, height: 16 })
})

test('old-style bitmap entries are recognised from the directory', () => {
  const bytes = new Uint8Array(6 + 16 + 40)
  bytes.set([0, 0, 2, 0, 1, 0]) // a cursor with one image
  bytes.set([0, 0, 0, 0, 1, 0, 32, 0, 40, 0, 0, 0, 22, 0, 0, 0], 6)
  bytes.set([40, 0, 0, 0], 22) // BITMAPINFOHEADER size
  assert.deepEqual(readIco(bytes), { type: 'cursor', entries: [{ width: 256, height: 256, bitCount: 32, size: 40, offset: 22, format: 'bmp' }] })
})

test('bad input gets plain errors', () => {
  assert.throws(() => buildIco([]), /at least one/)
  assert.throws(() => buildIco([{ png: new Uint8Array(30) }]), /PNG/)
  assert.throws(() => buildIco([{ png: makePng(300, 300) }]), /256/)
  assert.throws(() => readIco(new Uint8Array([0, 0, 9, 0, 1, 0])), /not an ICO/)
  assert.throws(() => readIco(new Uint8Array([0, 0, 1, 0, 2, 0, 0])), /cut short/)
  const short = buildIco([{ png: makePng(16, 16) }]).slice(0, 40)
  assert.throws(() => readIco(short), /cut short/)
})
