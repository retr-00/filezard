import { test } from 'node:test'
import assert from 'node:assert/strict'
import { specValues } from '../util.js'
import {
  pdfInspector, pdfVersionChecker, pdfFontChecker, pdfPageSize, pdfPageCounter, pdfColorSpace, pdfAttachments, pdfStructure,
  pdfSizeAnalyzer, countPages, findObject,
} from './pdf-convert-info.js'
import { paperName, formatSize, pageList, iccInfo, safeFileName, contentUsage, standardsClaimed } from './pdf-convert-inspect.js'
import { loadPdf } from './pdf-convert-pdf.js'
import { useNodeEngines, richPdf, textPdf, fileOf, qpdfTransform, nodeQpdf, fakeIccProfile, PDFDocument, PDFName } from './pdf-convert-fixtures.js'

useNodeEngines()

const rich = await richPdf()
const run = (spec, bytes, overrides = {}, name = 'report.pdf') => spec.run([fileOf(bytes, name)], specValues(spec, overrides), { progress: () => {} })
const rowsOf = result => Object.fromEntries(result.table.rows.map(r => [r[0], r[1]]))
const stat = (result, label) => result.stats.find(s => s.label === label)?.value

test('paper names, sizes and page lists', () => {
  assert.equal(paperName(595.28, 841.89), 'A4')
  assert.equal(paperName(842, 595), 'A4')
  assert.equal(paperName(612, 792), 'Letter')
  assert.equal(paperName(612, 1008), 'Legal')
  assert.equal(paperName(500, 500), '')
  assert.equal(formatSize(595.28, 841.89, 'mm'), '210 × 297 mm')
  assert.equal(formatSize(612, 792, 'in'), '8.5 × 11 in')
  assert.equal(formatSize(612, 792, 'pt'), '612 × 792 pt')
  assert.equal(formatSize(72, 72, 'px'), '96 × 96 px')
  assert.equal(pageList([0, 1, 2, 4, 6, 7]), '1–3, 5, 7–8')
  assert.equal(pageList([3]), '4')
})

test('ICC profile descriptions are read from their header', () => {
  assert.deepEqual(iccInfo(fakeIccProfile('sRGB IEC61966-2.1', 'RGB', 'mntr')), { space: 'RGB', deviceClass: 'display', version: '2.1', description: 'sRGB IEC61966-2.1' })
  assert.equal(iccInfo(new Uint8Array(10)), null)
  assert.equal(iccInfo(new Uint8Array(200)), null)
})

test('attachment names are made safe to save', () => {
  assert.equal(safeFileName('../../etc/passwd'), 'passwd')
  assert.equal(safeFileName('C:\\Users\\me\\evil?.exe'), 'evil_.exe')
  assert.equal(safeFileName('report\u202Efdp.exe'), 'reportfdp.exe')
  assert.equal(safeFileName('CON.txt'), '_CON.txt')
  assert.equal(safeFileName('  ..  '), 'attachment')
  assert.equal(safeFileName(`${'a'.repeat(300)}.pdf`).length, 150)
  assert.ok(safeFileName(`${'a'.repeat(300)}.pdf`).endsWith('.pdf'))
})

test('standards are read from XMP and the information dictionary', () => {
  assert.deepEqual(standardsClaimed('<rdf:Description pdfaid:part="1" pdfaid:conformance="A"/>'), ['PDF/A-1a'])
  assert.deepEqual(standardsClaimed('<pdfaid:part>3</pdfaid:part><pdfaid:conformance>U</pdfaid:conformance><pdfuaid:part>1</pdfuaid:part>'), ['PDF/A-3u', 'PDF/UA-1'])
  assert.deepEqual(standardsClaimed('', [['GTS_PDFXVersion', 'PDF/X-4']]), ['PDF/X-4'])
})

test('the inspector reports metadata, standards, links, scripts and attachments', async () => {
  const result = await run(pdfInspector, rich)
  assert.equal(result.error, undefined)
  assert.equal(stat(result, 'Pages'), '3')
  assert.equal(stat(result, 'PDF version'), '1.7')
  assert.equal(stat(result, 'Encrypted'), 'No')
  const rows = rowsOf(result)
  assert.equal(rows.Title, 'Quarterly report')
  assert.equal(rows.Author, 'Jane Example')
  assert.equal(rows.Keywords, 'finance q3')
  assert.equal(rows['Created with'], 'Report Builder 2.1')
  assert.equal(rows.Created, '2024-05-01 11:45:00 UTC')
  assert.match(rows['XMP metadata'], /^Yes/)
  assert.equal(rows['Standards claimed'], 'PDF/A-2b')
  assert.match(rows['Page sizes'], /A4 portrait \(1 page\)/)
  assert.match(rows['Page sizes'], /Letter landscape \(1 page\)/)
  assert.equal(rows.Encryption, 'None')
  assert.match(rows['Web links'], /1 to 1 site: example\.com/)
  assert.match(rows.JavaScript, /^Yes/)
  assert.equal(rows['Attached files'], '1')
  assert.equal(rows.Images, '1')
  assert.match(result.note, /JavaScript/)
})

test('the inspector finds JavaScript wherever it can run: bookmarks, field scripts, media actions, long chains, XFA', async () => {
  const { PDFString } = await import('pdf-lib')
  const js = code => ({ S: 'JavaScript', JS: PDFString.of(code) })
  const make = async build => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 300])
    await build(doc, page)
    return run(pdfInspector, await doc.save())
  }
  const rowsWith = async build => rowsOf(await make(build))

  // A bookmark nested under another, whose action is a script.
  let rows = await rowsWith((doc) => {
    const c = doc.context
    const outlines = c.register(c.obj({ Type: 'Outlines' }))
    const parent = c.register(c.obj({ Title: PDFString.of('Chapter'), Parent: outlines }))
    const child = c.register(c.obj({ Title: PDFString.of('Run me'), Parent: parent, A: js('app.alert(1)') }))
    c.lookup(parent).set(PDFName.of('First'), child)
    c.lookup(parent).set(PDFName.of('Last'), child)
    c.lookup(outlines).set(PDFName.of('First'), parent)
    c.lookup(outlines).set(PDFName.of('Last'), parent)
    doc.catalog.set(PDFName.of('Outlines'), outlines)
  })
  assert.equal(rows.JavaScript, 'Yes: in bookmarks')

  // Format and keystroke scripts on a parent field whose two widgets show it on the page.
  rows = await rowsWith((doc, page) => {
    const c = doc.context
    const field = c.register(c.obj({ FT: 'Tx', T: PDFString.of('amount'), AA: { F: js('AFNumber_Format(2)'), K: js('AFNumber_Keystroke(2)') } }))
    const kids = [0, 1].map(i => c.register(c.obj({ Type: 'Annot', Subtype: 'Widget', Parent: field, Rect: [10, 10 + i * 40, 100, 40 + i * 40] })))
    c.lookup(field).set(PDFName.of('Kids'), c.obj(kids))
    page.node.set(PDFName.of('Annots'), c.obj(kids))
    doc.catalog.set(PDFName.of('AcroForm'), c.obj({ Fields: [field] }))
  })
  assert.equal(rows.JavaScript, 'Yes: in form fields and buttons (2)')

  // A link whose Rendition action carries a script, and an opening action whose script comes
  // twelve actions down its /Next chain.
  const result = await make((doc, page) => {
    const c = doc.context
    const link = c.register(c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], A: { S: 'Rendition', OP: 0, JS: PDFString.of('this.print()') } }))
    page.node.set(PDFName.of('Annots'), c.obj([link]))
    let next = c.register(c.obj(js('app.launchURL("x")')))
    for (let i = 0; i < 12; i++) next = c.register(c.obj({ S: 'GoTo', D: [page.ref, PDFName.of('Fit')], Next: next }))
    doc.catalog.set(PDFName.of('OpenAction'), next)
  })
  rows = rowsOf(result)
  assert.equal(rows.JavaScript, 'Yes: runs when the file opens; in links')
  assert.ok(result.table.rows.some(([k, v]) => k === 'Action' && /Rendition/.test(v)))
  assert.match(result.note, /contains JavaScript/)

  // A script somewhere no viewer feature is known to look, and one that nothing refers to.
  rows = await rowsWith((doc) => {
    const c = doc.context
    doc.catalog.set(PDFName.of('Extra'), c.obj({ Deep: [{ Action: js('hidden()') }] }))
    c.register(c.obj(js('orphan()')))
  })
  assert.equal(rows.JavaScript, 'Yes: elsewhere in the file')

  // An XFA form's scripts are in its XML.
  rows = await rowsWith((doc) => {
    const c = doc.context
    const xml = c.register(c.stream('<template><subform><field><event activity="click"><script contentType="application/x-javascript">xfa.host.messageBox("x")</script></event></field></subform></template>', {}))
    doc.catalog.set(PDFName.of('AcroForm'), c.obj({ Fields: [], XFA: [PDFString.of('template'), xml] }))
  })
  assert.equal(rows.JavaScript, 'Yes: in the XFA form')

  // And a file with none says so without claiming more.
  rows = await rowsWith(() => {})
  assert.equal(rows.JavaScript, 'None found')
})

test('the inspector reads restricted files and explains password-protected ones', async () => {
  const restricted = await qpdfTransform(rich, ['--encrypt', '--owner-password=owner', '--bits=256', '--print=none', '--extract=n', '--'])
  const result = await run(pdfInspector, restricted)
  assert.equal(result.error, undefined)
  assert.equal(stat(result, 'Encrypted'), 'Yes')
  assert.match(rowsOf(result).Encryption, /AES-256, opens without a password; blocks printing, copying/)
  assert.equal(rowsOf(result).Title, 'Quarterly report')

  const locked = await nodeQpdf().encryptPdf(rich, { userPassword: 'pw1234' })
  const refused = await run(pdfInspector, locked)
  assert.match(refused.error, /needs a password/)
  assert.match((await run(pdfInspector, new TextEncoder().encode('hello'))).error, /not a PDF/)
})

test('version checker lists features and their versions', async () => {
  const result = await run(pdfVersionChecker, rich)
  assert.equal(stat(result, 'PDF version'), '1.7')
  assert.equal(stat(result, 'Standards claimed'), 'PDF/A-2b')
  const features = result.table.rows.map(r => r[0])
  assert.ok(features.includes('Compressed object streams'))
  assert.ok(features.includes('Attached files'))
  const old = await textPdf(['plain'], { useObjectStreams: false })
  const plain = await run(pdfVersionChecker, old)
  assert.equal(plain.table, undefined)
  assert.match(plain.note, /No features newer/)
  // A file that says 1.4 but uses object streams.
  const mislabelled = rich.slice()
  assert.equal(String.fromCharCode(...mislabelled.subarray(0, 8)), '%PDF-1.7')
  mislabelled[7] = '4'.charCodeAt(0)
  assert.match((await run(pdfVersionChecker, mislabelled)).note, /says it is PDF 1\.4 but uses features from PDF 1\.5/)
})

test('AES-256 files made like Filezard makes them (PDF 1.7, extension level 8) get no false version warning', async () => {
  const plain = await textPdf(['hello'], { useObjectStreams: false })
  const locked = await qpdfTransform(plain, ['--encrypt', '--owner-password=owner', '--bits=256', '--'])
  assert.equal(String.fromCharCode(...locked.subarray(0, 8)), '%PDF-1.7')
  const result = await run(pdfVersionChecker, locked)
  assert.equal(stat(result, 'PDF version'), '1.7')
  assert.deepEqual(result.table.rows, [['AES-256 encryption', '1.7 (Adobe extension level 8; standard in 2.0)']])
  assert.equal(result.note, undefined)
  // The same file labelled 1.4 does need a newer reader.
  const old = locked.slice()
  old[7] = '4'.charCodeAt(0)
  assert.match((await run(pdfVersionChecker, old)).note, /says it is PDF 1\.4 but uses features from PDF 1\.7/)
})

test('fonts used on pages, including inside forms, with embedding status', async () => {
  const result = await run(pdfFontChecker, rich)
  assert.equal(result.error, undefined)
  const byName = Object.fromEntries(result.table.rows.map(r => [r[0], r]))
  assert.deepEqual(Object.keys(byName).sort(), ['Brandon', 'Courier-Bold', 'Helvetica', 'Times-Roman'])
  assert.equal(byName.Helvetica[2], 'No (standard font)')
  assert.equal(byName.Helvetica[5], '1, 3')
  assert.equal(byName['Times-Roman'][5], '2')
  assert.equal(byName['Courier-Bold'][5], '2', 'found inside the embedded page (a form XObject)')
  assert.equal(byName.Brandon[1], 'TrueType')
  assert.equal(byName.Brandon[2], 'Yes (subset)')
  assert.equal(stat(result, 'Fonts used'), '4')
  assert.equal(stat(result, 'Embedded'), '1')
  assert.match(result.note, /standard fonts/)
})

test('fonts are still found when a page\'s /Parent link is broken (points at the catalog)', async () => {
  // pdf.js and other readers ignore such a link; pdf-lib's own lookup throws on it, which made
  // every page look as if it drew no text ("No text is drawn with fonts on any page").
  const doc = await PDFDocument.load(await textPdf(['Hello one', 'Hello two'], { useObjectStreams: false }))
  const catalog = doc.context.trailerInfo.Root
  for (const page of doc.getPages()) page.node.set(PDFName.of('Parent'), catalog)
  const result = await run(pdfFontChecker, await doc.save({ useObjectStreams: false }))
  assert.equal(result.error, undefined)
  assert.deepEqual(result.table.rows.map(r => [r[0], r[5]]), [['Helvetica', '1–2']])
  assert.equal(stat(result, 'Fonts used'), '1')
})

test('content usage reads each form once and follows it on every page', async () => {
  const { doc } = await loadPdf(rich)
  const usage = await contentUsage(doc)
  assert.equal(usage.pages.length, 3)
  assert.equal(usage.unreadable, 0)
  assert.ok(usage.pages[0].images.size === 1)
  assert.ok(usage.pages[1].device.has('DeviceCMYK'))
  assert.ok(usage.pages[0].device.has('DeviceRGB'))
})

test('page sizes per page and grouped, with rotation and boxes', async () => {
  const result = await run(pdfPageSize, rich)
  assert.deepEqual(result.table.rows[0], ['1', '210 × 297 mm', 'A4', 'Portrait', 'None'])
  assert.deepEqual(result.table.rows[1], ['2', '279.4 × 215.9 mm', 'Letter', 'Landscape', 'None'])
  assert.deepEqual(result.table.rows[2], ['3', '70.6 × 105.8 mm', 'Custom', 'Portrait', '90°'])
  assert.equal(stat(result, 'Pages'), '3')
  assert.equal(stat(result, 'Different sizes'), '3')
  const inches = await run(pdfPageSize, rich, { unit: 'in', list: 'sizes', boxes: true })
  assert.equal(inches.table.columns.length, 8)
  assert.deepEqual(inches.table.rows[1].slice(0, 3), ['2', '11 × 8.5 in', 'Letter'])
  assert.equal(inches.table.rows[0][6], 'Not set')
})

test('page counter adds up several files and explains the ones it cannot count', async () => {
  const one = await textPdf(['only page'])
  const lockedPlain = await nodeQpdf().encryptPdf(await textPdf(['a', 'b'], { useObjectStreams: false }), { userPassword: 'pw1234' })
  const files = [fileOf(rich, 'rich.pdf'), fileOf(one, 'one.pdf'), fileOf(lockedPlain, 'locked.pdf'), fileOf(new TextEncoder().encode('nope'), 'notes.pdf')]
  const result = await pdfPageCounter.run(files, specValues(pdfPageCounter), { progress: () => {} })
  assert.equal(stat(result, 'Total pages'), '6')
  assert.equal(stat(result, 'Files'), '4')
  assert.deepEqual(result.table.rows.map(r => r[1]), ['3', '1', '2', '—'])
  assert.match(result.table.rows[2][3], /password/)
  assert.equal(result.table.rows[3][3], 'Not a readable PDF')
  assert.match(result.note, /1 file could not be counted/)
  assert.deepEqual(await countPages(one), { pages: 1 })
  assert.deepEqual(await pdfPageCounter.run([], specValues(pdfPageCounter)), { error: 'Add at least one PDF.' })
})

test('colour spaces: RGB, CMYK, a spot colour, an ICC profile and the output intent', async () => {
  const result = await run(pdfColorSpace, rich)
  assert.equal(result.error, undefined)
  const labels = result.table.rows.map(r => `${r[0]} | ${r[1]} | ${r[2]}`)
  assert.ok(labels.includes('CMYK | Text and graphics | 2'), labels.join('\n'))
  // pdf-lib writes even default black text as "0 0 0 rg", so every page uses RGB.
  assert.ok(labels.includes('RGB | Text and graphics | 1–3'), labels.join('\n'))
  assert.ok(labels.includes('Spot colour: PANTONE 185 C | Text and graphics | 2'), labels.join('\n'))
  assert.ok(labels.includes('ICC CMYK: Coated FOGRA39 | Text and graphics | 2'), labels.join('\n'))
  assert.ok(labels.includes('RGB | Images | 1'), labels.join('\n'))
  assert.equal(stat(result, 'Spot colours'), '1')
  assert.equal(stat(result, 'Pages with RGB'), '3')
  assert.equal(stat(result, 'Pages with CMYK'), '1')
  assert.match(result.note, /RGB is mixed with print colours/)
  assert.match(result.note, /PANTONE 185 C/)
  assert.match(result.note, /FOGRA39 – Coated FOGRA39/)
})

test('a page with only default black text is reported as grayscale', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 200])
  page.node.addContentStream(doc.context.register(doc.context.stream('BT /F1 12 Tf (x) Tj ET 10 10 20 20 re f', {})))
  const result = await run(pdfColorSpace, await doc.save())
  assert.deepEqual(result.table.rows, [['Grayscale (default black)', 'Text and graphics', '1']])
})

test('attachments are listed and saved with safe names', async () => {
  const result = await run(pdfAttachments, rich)
  assert.equal(result.error, undefined)
  assert.equal(result.outputs.length, 1)
  assert.equal(result.outputs[0].name, 'notes.txt')
  assert.equal(new TextDecoder().decode(result.outputs[0].data), 'Attached notes\n')
  assert.deepEqual(result.table.rows[0], ['notes.txt', '15 B', 'text/plain', '2024-01-02 00:00:00 UTC', 'Meeting notes', 'Document'])

  const doc = await PDFDocument.create()
  doc.addPage([100, 100])
  await doc.attach(new Uint8Array([1, 2, 3]), '../secret/evil?.bin', { mimeType: 'application/octet-stream' })
  await doc.attach(new Uint8Array([4]), 'Evil_.bin', { mimeType: 'application/octet-stream' })
  const tricky = await run(pdfAttachments, await doc.save())
  assert.deepEqual(tricky.outputs.map(o => o.name).sort(), ['Evil_ (2).bin', 'evil_.bin'].sort())
  assert.match(tricky.note, /made safe/)

  const none = await run(pdfAttachments, await textPdf(['x']))
  assert.match(none.note, /no attached files/)
})

test('structure: tree, types and single objects', async () => {
  const tree = await run(pdfStructure, rich)
  assert.equal(tree.error, undefined)
  assert.match(tree.text, /^Trailer/)
  assert.match(tree.text, /\/Root: \d+ 0 R → dictionary \/Catalog/)
  assert.match(tree.text, /\/Pages: \d+ 0 R → dictionary \/Pages/)
  assert.match(tree.text, /\/Title: "Quarterly report"/)
  assert.equal(stat(tree, 'Cross-reference'), 'Stream (compressed)')
  const types = await run(pdfStructure, rich, { view: 'types' })
  const counts = Object.fromEntries(types.table.rows)
  assert.equal(counts.Page, '3')
  const { doc } = await loadPdf(rich)
  const catalogRef = doc.context.trailerInfo.Root
  const one = await run(pdfStructure, rich, { view: 'object', object: `${catalogRef.objectNumber} 0 R` })
  assert.match(one.text, /dictionary \/Catalog/)
  assert.equal(findObject(doc, 'abc'), null)
  const missing = await run(pdfStructure, rich, { view: 'object', object: '99999' })
  assert.match(missing.error, /There is no object 99999/)
  const xmpRef = doc.catalog.get(doc.catalog.context.obj('Metadata'))
  const stream = await run(pdfStructure, rich, { view: 'object', object: String(xmpRef.objectNumber) })
  assert.match(stream.text, /Stream data \(\d+ bytes unpacked\):\n<\?xpacket/)
  const table = await run(pdfStructure, await textPdf(['x'], { useObjectStreams: false }))
  assert.equal(stat(table, 'Cross-reference'), 'Table')
})

test('size analyzer measures images and the rest, and lists the largest items', async () => {
  const result = await run(pdfSizeAnalyzer, rich)
  assert.equal(result.error, undefined)
  assert.equal(stat(result, 'File size').length > 0, true)
  assert.ok(stat(result, 'Images'))
  const top = result.table.rows[0]
  assert.equal(top[0], 'Image 64×64 px, uncompressed, RGB')
  assert.equal(top[1], 'Images')
  assert.equal(top[2], '12.0 KB')
  assert.equal(top[4], '1')
  // The categories add up to the file size.
  const parse = v => {
    const [n, unit] = v.split(' ')
    return Number(n) * ({ B: 1, KB: 1024, MB: 1024 ** 2 }[unit])
  }
  const sum = result.stats.slice(1).reduce((n, s) => n + parse(s.value), 0)
  assert.ok(Math.abs(sum - rich.length) < rich.length * 0.03, `${sum} vs ${rich.length}`)
  assert.match(result.note, /Images take most of the space/)
})
