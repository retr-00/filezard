// Builders for the image files used by the EXIF viewer and remover tests.
// They write real metadata structures (TIFF/EXIF with GPS, XMP, IPTC, PNG text
// chunks with correct CRCs, WebP RIFF chunks with padding) around placeholder
// image data, so the tests can check every byte that is kept or removed.
import { deflateSync } from 'node:zlib'
import { crc32 } from './metadata.js'

const te = new TextEncoder()
const ascii = s => te.encode(s)

export function concat(...parts) {
  const list = parts.flat()
  const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of list) { out.set(p, o); o += p.length }
  return out
}

const u16be = n => new Uint8Array([(n >> 8) & 255, n & 255])
const u32be = n => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
const u32le = n => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255])

// TIFF field types: 1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL, 7 UNDEFINED.
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 }

function fieldBytes({ type, value }, le) {
  const w16 = n => (le ? [n & 255, n >> 8] : [n >> 8, n & 255])
  const w32 = n => (le ? [...u32le(n)] : [...u32be(n)])
  if (type === 2) return { count: value.length + 1, data: new Uint8Array([...ascii(value), 0]) }
  if (type === 1 || type === 7) { const d = new Uint8Array(value); return { count: d.length, data: d } }
  if (type === 3) return { count: value.length, data: new Uint8Array(value.flatMap(w16)) }
  if (type === 4) return { count: value.length, data: new Uint8Array(value.flatMap(w32)) }
  if (type === 5) return { count: value.length, data: new Uint8Array(value.flatMap(([n, d]) => [...w32(n), ...w32(d)])) }
  throw new Error(`type ${type}`)
}

/**
 * A TIFF block (what an EXIF APP1 holds after "Exif\0\0").
 * ifd0, exif and gps are lists of { tag, type, value }; pointers to the EXIF and
 * GPS directories are added to IFD0 automatically.
 */
export function buildTiff({ ifd0 = [], exif = [], gps = [], littleEndian = false } = {}) {
  const le = littleEndian
  const dirs = [{ name: 'ifd0', entries: [...ifd0] }]
  if (exif.length) dirs.push({ name: 'exif', entries: exif })
  if (gps.length) dirs.push({ name: 'gps', entries: gps })
  if (exif.length) dirs[0].entries.push({ tag: 0x8769, type: 4, value: [0] })
  if (gps.length) dirs[0].entries.push({ tag: 0x8825, type: 4, value: [0] })
  for (const dir of dirs) dir.entries.sort((a, b) => a.tag - b.tag)
  // Layout: header, then each directory followed by its out-of-line data.
  let offset = 8
  for (const dir of dirs) {
    dir.offset = offset
    dir.fields = dir.entries.map(e => fieldBytes(e, le))
    const extra = dir.fields.reduce((n, f) => n + (f.data.length > 4 ? f.data.length + (f.data.length % 2) : 0), 0)
    offset += 2 + dir.entries.length * 12 + 4 + extra
  }
  const byName = Object.fromEntries(dirs.map(d => [d.name, d]))
  const out = new Uint8Array(offset)
  const view = new DataView(out.buffer)
  out.set(le ? [0x49, 0x49, 42, 0] : [0x4d, 0x4d, 0, 42], 0)
  view.setUint32(4, 8, le)
  for (const dir of dirs) {
    let p = dir.offset
    let data = dir.offset + 2 + dir.entries.length * 12 + 4
    view.setUint16(p, dir.entries.length, le)
    p += 2
    dir.entries.forEach((entry, i) => {
      let field = dir.fields[i]
      if (entry.tag === 0x8769) field = fieldBytes({ type: 4, value: [byName.exif.offset] }, le)
      if (entry.tag === 0x8825) field = fieldBytes({ type: 4, value: [byName.gps.offset] }, le)
      view.setUint16(p, entry.tag, le)
      view.setUint16(p + 2, entry.type, le)
      view.setUint32(p + 4, field.count, le)
      if (field.data.length <= 4) out.set(field.data, p + 8)
      else {
        view.setUint32(p + 8, data, le)
        out.set(field.data, data)
        data += field.data.length + (field.data.length % 2)
      }
      p += 12
    })
    view.setUint32(p, 0, le)
  }
  return out
}

/** A camera-like TIFF block: make, model, orientation, dates, exposure and a GPS position (Eiffel Tower). */
export function cameraTiff({ orientation = 6, gps = true, littleEndian = false } = {}) {
  return buildTiff({
    littleEndian,
    ifd0: [
      { tag: 0x010f, type: 2, value: 'Filezard' },
      { tag: 0x0110, type: 2, value: 'Test Camera X100' },
      { tag: 0x0112, type: 3, value: [orientation] },
      { tag: 0x0131, type: 2, value: 'Test Firmware 1.0' },
      { tag: 0x0132, type: 2, value: '2024:05:06 07:08:09' },
    ],
    exif: [
      { tag: 0x829a, type: 5, value: [[1, 125]] },
      { tag: 0x829d, type: 5, value: [[28, 10]] },
      { tag: 0x8827, type: 3, value: [200] },
      { tag: 0x9003, type: 2, value: '2024:05:06 07:08:09' },
      { tag: 0x920a, type: 5, value: [[42, 10]] },
      { tag: 0xa434, type: 2, value: 'Test Lens 4.2mm f/2.8' },
    ],
    gps: gps ? [
      { tag: 0x0000, type: 1, value: [2, 3, 0, 0] },
      { tag: 0x0001, type: 2, value: 'N' },
      { tag: 0x0002, type: 5, value: [[48, 1], [51, 1], [2988, 100]] },
      { tag: 0x0003, type: 2, value: 'E' },
      { tag: 0x0004, type: 5, value: [[2, 1], [17, 1], [4008, 100]] },
    ] : [],
  })
}

export const XMP = '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmp:CreatorTool="Filezard Test Editor" xmp:Rating="4"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'

// ── JPEG ────────────────────────────────────────────────────────────────────

/** A marker segment: FF xx, then a length that counts itself. */
export const segment = (marker, payload) => concat(new Uint8Array([0xff, marker]), u16be(payload.length + 2), payload)

export const app1Exif = tiff => segment(0xe1, concat(ascii('Exif\0\0'), tiff))
export const app1Xmp = (xmp = XMP) => segment(0xe1, concat(ascii('http://ns.adobe.com/xap/1.0/\0'), ascii(xmp)))
export const app0Jfif = (thumb = null) => segment(0xe0, concat(
  ascii('JFIF\0'), new Uint8Array([1, 2, 0, 0, 72, 0, 72]),
  thumb ? concat(new Uint8Array([thumb.w, thumb.h]), new Uint8Array(thumb.w * thumb.h * 3).fill(7)) : new Uint8Array([0, 0]),
))
export const app2Icc = () => segment(0xe2, concat(ascii('ICC_PROFILE\0'), new Uint8Array([1, 1]), new Uint8Array(64).fill(0x33)))
export const app2Mpf = () => segment(0xe2, concat(ascii('MPF\0'), new Uint8Array(20).fill(0x44)))
export const app14Adobe = () => segment(0xee, concat(ascii('Adobe'), new Uint8Array([0, 100, 0, 0, 0, 0, 1])))
export const comment = text => segment(0xfe, ascii(text))

/** APP13 with an IPTC record holding a by-line and a copyright notice. */
export function app13Iptc() {
  const record = (dataset, text) => concat(new Uint8Array([0x1c, 2, dataset]), u16be(text.length), ascii(text))
  const iptc = concat(record(80, 'Jane Photographer'), record(116, '(c) 2024 Jane'))
  const resource = concat(ascii('8BIM'), u16be(0x0404), new Uint8Array([0, 0]), u32be(iptc.length), iptc, iptc.length % 2 ? new Uint8Array([0]) : new Uint8Array(0))
  return segment(0xed, concat(ascii('Photoshop 3.0\0'), resource))
}

// Placeholder image structure: real marker layout, made-up table and scan bytes.
export const jpegTables = () => concat(
  segment(0xdb, new Uint8Array(65).fill(1)),
  segment(0xc0, new Uint8Array([8, 0, 48, 0, 64, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])),
  segment(0xc4, new Uint8Array(30).fill(2)),
)
// Entropy-coded data with stuffed FF 00 bytes and a restart marker, as real scans have.
export const jpegScan = () => concat(
  segment(0xda, new Uint8Array([3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0])),
  new Uint8Array([0x12, 0xff, 0x00, 0x34, 0x56, 0xff, 0xd0, 0x78, 0xff, 0x00, 0x9a, 0xbc]),
)
export const SOI = new Uint8Array([0xff, 0xd8])
export const EOI = new Uint8Array([0xff, 0xd9])

// ── PNG ─────────────────────────────────────────────────────────────────────

export const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function pngChunk(type, data) {
  const typeBytes = ascii(type)
  return concat(u32be(data.length), typeBytes, data, u32be(crc32(concat(typeBytes, data))))
}

export const ihdr = (w = 64, h = 48) => pngChunk('IHDR', concat(u32be(w), u32be(h), new Uint8Array([8, 6, 0, 0, 0])))
export const pngText = (keyword, text) => pngChunk('tEXt', concat(ascii(`${keyword}\0`), ascii(text)))
export const pngZtxt = (keyword, text) => pngChunk('zTXt', concat(ascii(`${keyword}\0`), new Uint8Array([0]), deflateSync(Buffer.from(text))))
export const pngItxtXmp = (xmp = XMP) => pngChunk('iTXt', concat(ascii('XML:com.adobe.xmp\0'), new Uint8Array([0, 0]), ascii('\0\0'), ascii(xmp)))
export const pngExif = tiff => pngChunk('eXIf', tiff)
export const pngTime = () => pngChunk('tIME', new Uint8Array([0x07, 0xe8, 5, 6, 7, 8, 9]))
export const pngIccp = () => pngChunk('iCCP', concat(ascii('Display\0'), new Uint8Array([0]), deflateSync(Buffer.alloc(40, 0x33))))
export const pngIdat = () => pngChunk('IDAT', new Uint8Array(deflateSync(Buffer.alloc(64 * 48 * 4 + 48, 0x80))))
export const pngIend = () => pngChunk('IEND', new Uint8Array(0))

// ── WebP ────────────────────────────────────────────────────────────────────

export function riffChunk(fourcc, data) {
  return concat(ascii(fourcc), u32le(data.length), data, data.length % 2 ? new Uint8Array([0]) : new Uint8Array(0))
}

export function vp8x(flags, w = 64, h = 48) {
  const d = new Uint8Array(10)
  d[0] = flags
  d.set([(w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255], 4)
  d.set([(h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255], 7)
  return riffChunk('VP8X', d)
}

/** A lossless (VP8L) bitstream header for w x h followed by placeholder data. */
export function vp8l(w = 64, h = 48) {
  const bits = (w - 1) | ((h - 1) << 14)
  return riffChunk('VP8L', concat(new Uint8Array([0x2f]), u32le(bits >>> 0), new Uint8Array(21).fill(0x5a)))
}

export function webp(...chunks) {
  const body = concat(ascii('WEBP'), ...chunks)
  return concat(ascii('RIFF'), u32le(body.length), body)
}
