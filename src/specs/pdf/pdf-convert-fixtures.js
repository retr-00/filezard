// Test helpers for the pdf-convert specs (Node only; nothing in the app imports this file).
// They plug Node versions of pdf.js and qpdf into the engine seams and build small PDFs.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PDFDocument, StandardFonts, PDFName, PDFRawStream, PDFString, PDFHexString, PDFDict, PDFArray, decodePDFRawStream } from 'pdf-lib'
import { setEngines } from './pdf-convert-engines.js'
import { makeQpdf } from '../../utils/qpdfCore.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const require = createRequire(join(root, 'package.json'))

/**
 * Loads the qpdf WebAssembly build the way Node can (reading the .wasm file from disk).
 * Emscripten sets process.exitCode to qpdf's own exit status after every run, which would
 * make the test process fail, so that is put back each time.
 */
export function nodeQpdfLoader() {
  const createModule = require('@neslinesli93/qpdf-wasm')
  const wasmPath = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm')
  return async () => async options => {
    const mod = await createModule({ ...options, locateFile: () => wasmPath })
    const callMain = mod.callMain.bind(mod)
    mod.callMain = args => {
      const before = process.exitCode
      try {
        return callMain(args)
      } finally {
        process.exitCode = before
      }
    }
    return mod
  }
}

let qpdf = null
/** The app's own qpdf wrapper (src/utils/qpdfCore.js) running in Node. */
export function nodeQpdf() {
  if (!qpdf) qpdf = makeQpdf(nodeQpdfLoader())
  return qpdf
}

/**
 * Runs qpdf on bytes with extra arguments, e.g. ['--encrypt', '--owner-password=x', '--bits=256', '--'],
 * and returns the output file. For building encrypted test files.
 */
export async function qpdfTransform(bytes, args) {
  const factory = await nodeQpdfLoader()()
  const output = []
  const sink = c => { if (c !== null && c !== undefined) output.push(c & 0xff) }
  const q = await factory({ preRun: [m => m.FS.init(() => null, sink, sink)] })
  q.FS.writeFile('/in.pdf', bytes)
  let code
  try { code = q.callMain(['/in.pdf', ...args, '/out.pdf']) } catch (e) { code = e?.status ?? 2 }
  if (code !== 0 && code !== 3) throw new Error(`qpdf failed (${code}): ${new TextDecoder().decode(Uint8Array.from(output))}`)
  return q.FS.readFile('/out.pdf')
}

/** Points the pdf-convert specs at Node's pdf.js and qpdf. Call once per test file. */
export function useNodeEngines() {
  setEngines({
    pdfjs: () => import('pdfjs-dist/legacy/build/pdf.mjs'),
    decrypt: (bytes, password) => nodeQpdf().decryptPdf(bytes, password),
  })
}

/** A File like the browser gives, for spec run() calls. */
export const fileOf = (bytes, name = 'test.pdf', type = 'application/pdf') => new File([bytes], name, { type })

/** A PDF with one page per string, drawn in Helvetica. */
export async function textPdf(pages, { size = [400, 300], fontSize = 14, title, author, useObjectStreams = true } = {}) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages) {
    const page = doc.addPage(size)
    const lines = String(text).split('\n')
    lines.forEach((line, i) => page.drawText(line, { x: 30, y: size[1] - 40 - i * fontSize * 1.4, size: fontSize, font }))
  }
  if (title) doc.setTitle(title)
  if (author) doc.setAuthor(author)
  return doc.save({ useObjectStreams })
}

/**
 * A PDF drawn with one embedded Type 0 font (CIDs mapped to glyphs of the Liberation Sans that
 * pdf.js ships), for scripts the standard fonts cannot write. Each character of the text gets its
 * own CID, drawn with a visible Latin glyph (a space with the space glyph) but read back, through
 * the font's /ToUnicode map, as the character itself: Hebrew, Japanese, anything.
 *   pages     [[{ text, x, y, color }]]: lines per page, each drawn as stored (right-to-left text
 *             must be given in the order it is drawn, left to right, as PDF producers write it);
 *             color [r, g, b] from 0 to 1, black by default
 *   vertical  Identity-V (runs down the page) instead of Identity-H
 *   size      font size; every character advances one em (a space 0.278 em) along the line
 * One font object is shared by every page.
 */
export async function cidFontPdf(pages, { vertical = false, size = 18, page = [400, 200] } = {}) {
  const { readFileSync } = await import('node:fs')
  const ttf = readFileSync(join(root, 'node_modules', 'pdfjs-dist', 'standard_fonts', 'LiberationSans-Regular.ttf'))
  const doc = await PDFDocument.create()
  const chars = [...new Set(pages.flat().map(l => l.text).join(''))]
  const cidOf = new Map(chars.map((ch, k) => [ch, ch === ' ' ? 3 : 36 + k]))
  const c = doc.context
  const file = c.register(c.flateStream(ttf, { Length1: ttf.length }))
  const descriptor = c.register(c.obj({ Type: 'FontDescriptor', FontName: 'LiberationSans', Flags: 32, FontBBox: [-544, -303, 1302, 980], ItalicAngle: 0, Ascent: 905, Descent: -212, CapHeight: 729, StemV: 80, FontFile2: file }))
  const hex4 = n => n.toString(16).padStart(4, '0')
  const utf16 = s => Array.from({ length: s.length }, (_, i) => hex4(s.charCodeAt(i))).join('')
  const map = chars.map(ch => `<${hex4(cidOf.get(ch))}> <${utf16(ch)}>`).join('\n')
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Fz-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${chars.length} beginbfchar\n${map}\nendbfchar endcmap CMapName currentdict /CMap defineresource pop end end`
  const cidFont = c.register(c.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'LiberationSans', CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: descriptor, DW: 1000, W: [3, [278]], CIDToGIDMap: 'Identity' }))
  const font = c.register(c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'LiberationSans', Encoding: vertical ? 'Identity-V' : 'Identity-H', DescendantFonts: [cidFont], ToUnicode: c.register(c.stream(cmap, {})) }))
  for (const lines of pages) {
    const p = doc.addPage(page)
    p.node.set(PDFName.of('Resources'), c.obj({ Font: { F1: font } }))
    const draw = lines.map(l => `BT ${(l.color || [0, 0, 0]).join(' ')} rg /F1 ${size} Tf 1 0 0 1 ${l.x} ${l.y} Tm <${[...l.text].map(ch => hex4(cidOf.get(ch))).join('')}> Tj ET`).join('\n')
    p.node.set(PDFName.of('Contents'), c.register(c.stream(draw, {})))
  }
  return doc.save()
}

/** How far each character of a cidFontPdf() line advances, in points. */
export const cidAdvance = (ch, size = 18) => (ch === ' ' ? 0.278 : 1) * size

/** Every string and decoded stream in a PDF as text (Latin-1 and UTF-16 forms), for leak checks. */
export async function everythingIn(bytes) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  const parts = []
  const visit = (obj, depth = 0) => {
    if (!obj || depth > 50) return
    if (obj instanceof PDFString || obj instanceof PDFHexString) {
      try { parts.push(obj.decodeText()) } catch { /* ignore */ }
      parts.push(String.fromCharCode(...obj.asBytes()))
    } else if (obj instanceof PDFDict) {
      for (const [k, v] of obj.entries()) { parts.push(k.asString()); visit(v, depth + 1) }
    } else if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) visit(obj.get(i), depth + 1)
    } else if (obj instanceof PDFName) parts.push(obj.asString())
  }
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      visit(obj.dict)
      let data = obj.contents
      try { data = decodePDFRawStream(obj).decode() } catch { /* keep raw */ }
      parts.push(new TextDecoder('latin1').decode(data))
      // Text drawn as hex strings in content streams.
      const hex = new TextDecoder('latin1').decode(data).match(/<([0-9A-Fa-f\s]+)>/g) || []
      for (const h of hex) {
        const clean = h.replace(/[<>\s]/g, '')
        let s = ''
        for (let i = 0; i + 1 < clean.length; i += 2) s += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16))
        parts.push(s)
      }
    } else visit(obj)
  }
  return parts.join('\n')
}

/** The text of each page, read with pdf.js. */
export async function pageTexts(bytes, { password } = {}) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), password, verbosity: 0, isEvalSupported: false }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent()
    pages.push(content.items.map(item => item.str).join(' ').replace(/\s+/g, ' ').trim())
  }
  await doc.destroy()
  return pages
}

/** A tiny ICC profile header with a description tag (enough for the inspectors to read). */
export function fakeIccProfile(description = 'Coated FOGRA39', space = 'CMYK', deviceClass = 'prtr') {
  const desc = new TextEncoder().encode(`${description}\u0000`)
  const tagData = new Uint8Array(12 + desc.length)
  tagData.set(new TextEncoder().encode('desc'), 0)
  new DataView(tagData.buffer).setUint32(8, desc.length)
  tagData.set(desc, 12)
  const total = 144 + tagData.length
  const out = new Uint8Array(total)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, total)
  out[8] = 2
  out[9] = 0x10
  out.set(new TextEncoder().encode(deviceClass), 12)
  out.set(new TextEncoder().encode(space.padEnd(4, ' ')), 16)
  out.set(new TextEncoder().encode('Lab '), 20)
  out.set(new TextEncoder().encode('acsp'), 36)
  dv.setUint32(128, 1)
  out.set(new TextEncoder().encode('desc'), 132)
  dv.setUint32(136, 144)
  dv.setUint32(140, tagData.length)
  out.set(tagData, 144)
  return out
}

/**
 * A three-page PDF with something for every inspector:
 *  page 1  A4 portrait: Helvetica text in RGB, a web link, an attached file, a 64×64 RGB image
 *  page 2  Letter landscape: Times text in CMYK, a spot colour, an ICC CMYK colour, a subset TrueType
 *          font, and a form XObject (an embedded page) drawn with Courier-Bold
 *  page 3  A4, rotated 90° with a crop box of 300 × 200 pt
 * plus title, author, keywords, dates, XMP claiming PDF/A-2b, JavaScript and an output intent.
 */
export async function richPdf({ useObjectStreams = true } = {}) {
  const { rgb, cmyk, degrees, PDFString: S } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const helvetica = await doc.embedFont(StandardFonts.Helvetica)
  const times = await doc.embedFont(StandardFonts.TimesRoman)
  doc.setTitle('Quarterly report')
  doc.setAuthor('Jane Example')
  doc.setKeywords(['finance', 'q3'])
  doc.setCreator('Report Builder 2.1')
  doc.setProducer('Example PDF Library')
  doc.setCreationDate(new Date(Date.UTC(2024, 4, 1, 11, 45)))
  doc.setModificationDate(new Date(Date.UTC(2024, 4, 2, 9, 0)))

  const p1 = doc.addPage([595.28, 841.89])
  p1.drawText('Hello from page one', { x: 50, y: 780, size: 18, font: helvetica, color: rgb(0.8, 0.1, 0.1) })
  const pixels = new Uint8Array(64 * 64 * 3)
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7919) % 251
  const image = doc.context.register(doc.context.stream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 64, Height: 64, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 }))
  const r1 = p1.node.Resources()
  r1.set(PDFName.of('XObject'), doc.context.obj({ ImX: image }))
  p1.node.addContentStream(doc.context.register(doc.context.stream('q 64 0 0 64 50 600 cm /ImX Do Q', {})))
  const link = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [50, 770, 250, 800], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: S.of('https://example.com/report') } })
  p1.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(link)]))
  await doc.attach(new TextEncoder().encode('Attached notes\n'), 'notes.txt', { mimeType: 'text/plain', description: 'Meeting notes', creationDate: new Date(Date.UTC(2024, 0, 1)), modificationDate: new Date(Date.UTC(2024, 0, 2)) })
  doc.addJavaScript('greeting', 'app.alert("hi")')

  const p2 = doc.addPage([792, 612])
  p2.drawText('Printed in CMYK', { x: 50, y: 550, size: 16, font: times, color: cmyk(0, 0.5, 1, 0) })
  const tint = doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 0.91, 0.76, 0], N: 1 })
  const icc = doc.context.register(doc.context.stream(fakeIccProfile(), { N: 4, Alternate: 'DeviceCMYK' }))
  const fontFile = doc.context.register(doc.context.stream(new Uint8Array([0, 1, 0, 0, 0, 0]), { Length1: 6 }))
  const descriptor = doc.context.obj({ Type: 'FontDescriptor', FontName: 'ABCDEF+Brandon', Flags: 32, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80, FontFile2: fontFile })
  const ttf = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'ABCDEF+Brandon', FirstChar: 32, LastChar: 126, Widths: Array(95).fill(500), Encoding: 'WinAnsiEncoding', FontDescriptor: doc.context.register(descriptor) }))
  const r2 = p2.node.Resources()
  r2.set(PDFName.of('ColorSpace'), doc.context.obj({ CS0: ['Separation', 'PANTONE 185 C', 'DeviceCMYK', tint], CS1: ['ICCBased', icc] }))
  const fonts2 = r2.get(PDFName.of('Font'))
  fonts2.set(PDFName.of('FBrand'), ttf)
  p2.node.addContentStream(doc.context.register(doc.context.stream('q /CS0 cs 1 scn 10 10 50 50 re f /CS1 cs 0 0 0 1 sc 70 10 50 50 re f BT /FBrand 12 Tf 200 300 Td (Brand) Tj ET Q', {})))
  const other = await PDFDocument.create()
  const courier = await other.embedFont(StandardFonts.CourierBold)
  other.addPage([200, 100]).drawText('Inside a form', { x: 10, y: 50, size: 12, font: courier })
  const [embedded] = await doc.embedPdf(await other.save())
  p2.drawPage(embedded, { x: 300, y: 100 })

  const p3 = doc.addPage([595.28, 841.89])
  p3.drawText('Rotated page', { x: 50, y: 700, size: 14, font: helvetica })
  p3.setRotation(degrees(90))
  p3.setCropBox(0, 0, 300, 200)

  const xmp = '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' })))
  doc.catalog.set(PDFName.of('OutputIntents'), doc.context.obj([{ Type: 'OutputIntent', S: 'GTS_PDFX', OutputConditionIdentifier: S.of('FOGRA39'), DestOutputProfile: icc }]))
  return doc.save({ useObjectStreams })
}

export { PDFDocument, StandardFonts, PDFName }
