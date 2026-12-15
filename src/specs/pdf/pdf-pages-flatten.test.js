import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFBool, PDFHexString, PDFString, StandardFonts } from 'pdf-lib'
import { specValues } from '../util.js'
import { appearanceMatrix, flattenPdf } from './pdf-pages-flatten.js'
import { collectGarbage } from './pdf-pages-util.js'
import { makePdf, pdfFile, pageTexts, danglingRefs, allStrings } from './pdf-pages-fixtures.js'

test('appearance matrix maps the transformed BBox onto Rect', () => {
  assert.deepEqual(appearanceMatrix([50, 60, 150, 80], [0, 0, 100, 20]), [1, 0, 0, 1, 50, 60])
  assert.deepEqual(appearanceMatrix([0, 0, 100, 20], [0, 0, 50, 10]), [2, 0, 0, 2, 0, 0])
  assert.deepEqual(appearanceMatrix([10, 10, 30, 110], [0, 0, 100, 20], [0, 1, -1, 0, 0, 0]), [1, 0, 0, 1, 30, 10], 'a quarter-turned appearance')
  assert.deepEqual(appearanceMatrix([150, 80, 50, 60], [0, 0, 100, 20]), [1, 0, 0, 1, 50, 60], 'a Rect written corner-first')
  assert.equal(appearanceMatrix([0, 0, 10, 10], [5, 5, 5, 20]), null, 'an empty BBox')
})

/** A PDF with a filled form, a stamped comment with a pop-up, a hidden note and a link. */
async function annotatedPdf() {
  const base = await makePdf([{ label: 'Page one' }, { label: 'Page two' }], { fields: [{ name: 'who', value: 'Ada Lovelace', page: 0 }] })
  const doc = await PDFDocument.load(base)
  const form = doc.getForm()
  const box = form.createCheckBox('agree')
  box.addToPage(doc.getPage(0), { x: 20, y: 200, width: 14, height: 14 })
  box.check()
  const ctx = doc.context
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const appearance = text => ctx.register(ctx.stream(`BT /Helv 8 Tf 2 6 Td (${text}) Tj ET`, {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 20], Resources: { Font: { Helv: font.ref } },
  }))
  const page = doc.getPage(1)
  const stamp = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [100, 100, 200, 140], F: 4, AP: { N: appearance('STAMPED') } }))
  const popup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [200, 100, 300, 200], Parent: stamp }))
  ctx.lookup(stamp).set(PDFName.of('Popup'), popup)
  const hidden = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 60, 30], F: 2, AP: { N: appearance('HIDDEN NOTE') } }))
  const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 300, 100, 320], Dest: [doc.getPage(0).ref, PDFName.of('Fit')] }))
  for (const ref of [stamp, popup, hidden, link]) page.node.addAnnot(ref)
  await form.flush?.()
  return doc.save()
}

test('flatten draws fields and comments into the pages and removes them', async () => {
  const input = await annotatedPdf()
  const result = await flattenPdf.run([pdfFile(input, 'form.pdf')], specValues(flattenPdf))
  assert.equal(result.error, undefined)
  assert.equal(result.outputs[0].name, 'form-flattened.pdf')
  assert.equal(result.stats.find(s => s.label === 'Form fields').value, '2')
  assert.equal(result.stats.find(s => s.label === 'Comments and markups').value, '1')
  assert.equal(result.stats.find(s => s.label === 'Hidden, removed').value, '1')

  const doc = await PDFDocument.load(result.outputs[0].data)
  assert.equal(doc.catalog.get(PDFName.of('AcroForm')), undefined, 'the form is gone')
  assert.equal(doc.getPage(0).node.Annots(), undefined, 'no widgets are left')
  const left = doc.getPage(1).node.Annots()
  assert.equal(left.size(), 1, 'only the link stays')
  assert.equal(left.lookup(0).get(PDFName.of('Subtype')), PDFName.of('Link'))

  const [one, two] = await pageTexts(result.outputs[0].data)
  assert.ok(one.some(t => t.str === 'Ada Lovelace'), 'the field value is now page content')
  const stamped = two.find(t => t.str === 'STAMPED')
  assert.ok(stamped, 'the stamp is now page content')
  // The 50x20 appearance fills the 100x40 Rect at (100, 100): text origin (2, 6) lands at (104, 112).
  assert.ok(Math.abs(stamped.x - 104) < 0.5 && Math.abs(stamped.y - (400 - 112)) < 0.5, JSON.stringify(stamped))
  assert.ok(!two.some(t => t.str === 'HIDDEN NOTE'), 'hidden notes are not drawn')
})

test('flatten draws fields whose look the reader was meant to draw, and leaves nothing dangling', async () => {
  const doc = await PDFDocument.load(await makePdf([{ label: 'P1' }], { fields: [{ name: 'who', value: 'Grace Hopper', page: 0 }] }))
  doc.getForm().getTextField('who').acroField.getWidgets()[0].dict.delete(PDFName.of('AP'))
  doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).set(PDFName.of('NeedAppearances'), PDFBool.True)
  const input = await doc.save({ updateFieldAppearances: false })
  const result = await flattenPdf.run([pdfFile(input)], specValues(flattenPdf))
  const out = result.outputs[0].data
  assert.ok((await pageTexts(out))[0].some(t => t.str === 'Grace Hopper'))
  assert.deepEqual(await danglingRefs(out), [])
  assert.equal(collectGarbage(await PDFDocument.load(out)), 0)
})

test('flatten options: only comments, links removed, nothing to do', async () => {
  const input = await annotatedPdf()
  const markupsOnly = await flattenPdf.run([pdfFile(input)], specValues(flattenPdf, { forms: false, keepLinks: false }))
  const doc = await PDFDocument.load(markupsOnly.outputs[0].data)
  assert.deepEqual(doc.getForm().getFields().map(f => f.getName()).sort(), ['agree', 'who'], 'form fields stay fillable')
  assert.equal(doc.getPage(1).node.Annots(), undefined, 'the comment, its pop-up, the hidden note and the link are gone')

  const plain = await flattenPdf.run([pdfFile(await makePdf([{}]))], specValues(flattenPdf))
  assert.match(plain.note, /nothing to flatten/)
  assert.equal(plain.outputs, undefined)
  const none = await flattenPdf.run([pdfFile(input)], specValues(flattenPdf, { forms: false, markups: false }))
  assert.match(none.error, /Turn on at least one/)
})

/**
 * A tagged (accessible) form: its structure tree points at every annotation through OBJR
 * entries and a parent tree, as PDF/UA requires, next to a tagged paragraph of page text.
 * It has a visible field, a hidden field, a hidden comment and a visible comment whose pop-up
 * text is not part of its appearance.
 */
async function taggedForm() {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([300, 300])
  page.drawText('Application form', { x: 20, y: 270, size: 12, font })
  const ctx = doc.context
  const ap = text => ctx.register(ctx.stream(`BT /Helv 10 Tf 2 4 Td (${text}) Tj ET`, {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20], Resources: { Font: { Helv: font.ref } },
  }))
  const annot = fields => ctx.register(ctx.obj({ Type: 'Annot', P: page.ref, ...fields }))
  const visibleField = annot({ Subtype: 'Widget', FT: 'Tx', T: PDFString.of('name'), V: PDFString.of('Ada'), Rect: [20, 200, 120, 220], F: 4, AP: { N: ap('Ada') }, StructParent: 1 })
  const hiddenField = annot({ Subtype: 'Widget', FT: 'Tx', T: PDFString.of('internal'), V: PDFString.of('HIDDEN-FIELD-SECRET'), Rect: [20, 150, 120, 170], F: 2, AP: { N: ap('x') }, StructParent: 2 })
  const hiddenNote = annot({ Subtype: 'Text', Contents: PDFString.of('HIDDEN-COMMENT-SECRET'), Rect: [200, 200, 220, 220], F: 2, StructParent: 3 })
  const comment = annot({ Subtype: 'Square', Contents: PDFString.of('POPUP-ONLY-TEXT'), Rect: [150, 100, 250, 120], F: 4, AP: { N: ap('BOXED') }, StructParent: 4 })
  page.node.set(PDFName.of('Annots'), ctx.obj([visibleField, hiddenField, hiddenNote, comment]))
  page.node.set(PDFName.of('StructParents'), ctx.obj(0))
  doc.catalog.set(PDFName.of('AcroForm'), ctx.obj({ Fields: [visibleField, hiddenField] }))

  const root = ctx.register(ctx.obj({ Type: 'StructTreeRoot' }))
  const docElement = ctx.register(ctx.obj({ Type: 'StructElem', S: 'Document', P: root }))
  const element = (S, kid) => ctx.register(ctx.obj({ Type: 'StructElem', S, P: docElement, Pg: page.ref, K: kid }))
  const paragraph = element('P', 0)
  const objr = ref => ({ Type: 'OBJR', Obj: ref, Pg: page.ref })
  const forAnnots = [element('Form', objr(visibleField)), element('Form', objr(hiddenField)), element('Annot', objr(hiddenNote)), element('Annot', objr(comment))]
  ctx.lookup(docElement).set(PDFName.of('K'), ctx.obj([paragraph, ...forAnnots]))
  ctx.lookup(root).set(PDFName.of('K'), docElement)
  ctx.lookup(root).set(PDFName.of('ParentTree'), ctx.obj({ Nums: [0, [paragraph], 1, forAnnots[0], 2, forAnnots[1], 3, forAnnots[2], 4, forAnnots[3]] }))
  ctx.lookup(root).set(PDFName.of('ParentTreeNextKey'), ctx.obj(5))
  doc.catalog.set(PDFName.of('StructTreeRoot'), root)
  doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }))
  return doc.save()
}

test('in a tagged PDF, removed fields and comments, hidden ones included, are gone from the file', async () => {
  const bytes = await taggedForm()
  const secrets = ['HIDDEN-FIELD-SECRET', 'HIDDEN-COMMENT-SECRET', 'POPUP-ONLY-TEXT']
  const before = await allStrings(bytes)
  for (const secret of secrets) assert.ok(before.includes(secret), `the test file holds ${secret}`)

  const result = await flattenPdf.run([pdfFile(bytes, 'tagged.pdf')], specValues(flattenPdf))
  assert.equal(result.error, undefined)
  const stat = label => result.stats.find(s => s.label === label).value
  assert.deepEqual([stat('Form fields'), stat('Comments and markups'), stat('Hidden, removed')], ['1', '1', '2'])
  const out = result.outputs[0].data
  const left = await allStrings(out)
  for (const secret of secrets) assert.ok(!left.includes(secret), `${secret} is not in the flattened file`)
  assert.ok((await pageTexts(out))[0].some(t => t.str === 'Ada'), 'the visible field is drawn into the page')
  assert.deepEqual(await danglingRefs(out), [])

  // The structure tree keeps the tagged paragraph, and only it.
  const doc = await PDFDocument.load(out)
  const root = doc.catalog.lookup(PDFName.of('StructTreeRoot'), PDFDict)
  const docElement = root.lookup(PDFName.of('K'), PDFDict)
  const kids = docElement.lookup(PDFName.of('K'), PDFArray)
  assert.equal(kids.size(), 1)
  assert.equal(kids.lookup(0, PDFDict).get(PDFName.of('S')), PDFName.of('P'))
  assert.equal(kids.lookup(0, PDFDict).lookup(PDFName.of('K')).asNumber(), 0)
  const nums = root.lookup(PDFName.of('ParentTree'), PDFDict).lookup(PDFName.of('Nums'), PDFArray)
  assert.equal(nums.size(), 2, 'only the page entry is left in the parent tree')
})

test('a filled field that cannot be drawn stays fillable, value and all, instead of being lost', async () => {
  const doc = await PDFDocument.load(await makePdf([{ label: 'P1' }], { fields: [{ name: 'latin', value: 'Ada Lovelace', page: 0 }, { name: 'cyrillic', value: 'x', page: 0 }] }))
  // No appearance, a value the built-in fonts cannot draw, and NeedAppearances on: only a reader with the right fonts can show it.
  const field = doc.getForm().getTextField('cyrillic')
  field.acroField.getWidgets()[0].dict.delete(PDFName.of('AP'))
  field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Иван Петров'))
  doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).set(PDFName.of('NeedAppearances'), PDFBool.True)
  const input = await doc.save({ updateFieldAppearances: false })
  const result = await flattenPdf.run([pdfFile(input)], specValues(flattenPdf))
  assert.equal(result.stats.find(s => s.label === 'Form fields').value, '1')
  assert.match(result.note, /One filled-in field could not be drawn into the page, so it was left as a fillable field, with its value: cyrillic\./)
  assert.doesNotMatch(result.note, /shown as they were saved/)
  const out = await PDFDocument.load(result.outputs[0].data)
  assert.deepEqual(out.getForm().getFields().map(f => f.getName()), ['cyrillic'], 'the form keeps only the field left fillable')
  assert.equal(out.getForm().getTextField('cyrillic').getText(), 'Иван Петров')
  assert.equal(out.getPage(0).node.Annots().size(), 1)
  assert.ok((await pageTexts(result.outputs[0].data))[0].some(t => t.str === 'Ada Lovelace'), 'the other field is flattened')
})
