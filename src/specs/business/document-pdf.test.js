import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { buildDocumentPdf, documentFileName, pdfMoney, tableLayout } from './document-pdf.js'
import { exampleDocument, newDocument, emptyItem, TYPE_IDS, DOCUMENT_TYPES } from './documents.js'
import { LOCALES } from './money.js'

const TODAY = new Date(2026, 11, 8)
const NOW = new Date(Date.UTC(2026, 11, 8, 12))
const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

/** The text of each page, read back with pdf.js as a viewer would. */
async function pageTexts(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent()
    pages.push(content.items.map(item => item.str).join(' ').replace(/\s+/g, ' '))
  }
  await doc.destroy()
  return pages
}

test('the example invoice prints its parties, lines and totals', async () => {
  const doc = exampleDocument('invoice', { today: TODAY })
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.equal(out.error, undefined)
  assert.equal(out.pageCount, 1)
  assert.deepEqual(out.replaced, [])
  const [text] = await pageTexts(out.bytes)
  for (const expected of ['Invoice', 'INV-0001', 'Dec 8, 2026', 'Dec 22, 2026', 'Bright Pine Studio', 'BILL TO', 'Fernhill Bakery Ltd',
    'Brand identity design: logo, colours and type', '$1,200.00', '$64.50', '$129.00', 'Subtotal', '$2,266.00', 'Discount (5%)', '-$113.30',
    'VAT 20%', '$430.54', 'Shipping', '$12.50', 'Total', '$2,595.74', 'Amount paid', '-$500.00', 'Balance due', '$2,095.74', 'PAYMENT DETAILS']) {
    assert.ok(text.includes(expected), `missing "${expected}" in: ${text}`)
  }
  const pdf = await PDFDocument.load(out.bytes)
  assert.equal(pdf.getTitle(), 'Invoice INV-0001')
  assert.equal(pdf.getAuthor(), 'Bright Pine Studio')
})

test('every document type builds, with its own labels', async () => {
  const expectations = {
    receipt: ['Receipt', 'Amount paid', 'Date paid', 'Card'],
    bill: ['Bill', 'Total due'],
    quote: ['Quote', 'Valid until', 'Accepted by (name, signature and date)'],
    'purchase-order': ['Purchase Order', 'VENDOR', 'SHIP TO', 'Item code', 'CER'.length ? 'Authorized by' : ''],
    proforma: ['Proforma Invoice', 'SELLER'.length ? 'BUYER' : ''],
    'credit-note': ['Credit Note', 'Original invoice no.', 'INV-0042', 'Total credit'],
    'packing-slip': ['Packing Slip', 'Ordered', 'Shipped', 'Backordered', 'Units shipped', 'CER-BWL-02'],
    'expense-report': ['Expense Report', 'EMPLOYEE', 'Alex Rivera', 'Category', 'Travel', 'BY CATEGORY', 'Less advance', 'Amount to reimburse', 'Approved by'],
    timesheet: ['Invoice', 'Hours', 'Rate', '2:30', '0:45', 'Total hours', '15'],
  }
  for (const type of TYPE_IDS.filter(t => t !== 'invoice')) {
    const out = await buildDocumentPdf(exampleDocument(type, { today: TODAY }), { now: NOW })
    assert.equal(out.error, undefined, type)
    const [text] = await pageTexts(out.bytes)
    for (const expected of expectations[type]) assert.ok(text.includes(expected), `${type}: missing "${expected}" in: ${text}`)
  }
  // A packing slip shows no money at all.
  const [slip] = await pageTexts((await buildDocumentPdf(exampleDocument('packing-slip', { today: TODAY }), { now: NOW })).bytes)
  assert.equal(/[$£€]|Subtotal|Total/.test(slip), false)
})

test('a long table flows onto more pages and repeats its header', async () => {
  const doc = newDocument('invoice', { today: TODAY })
  doc.items = Array.from({ length: 80 }, (_, i) => ({ ...emptyItem('invoice'), description: `Line item number ${i + 1}`, quantity: '1', unitPrice: '10' }))
  doc.sections.notes = 'First paragraph of the notes.\nSecond line of the notes.\n\nA last paragraph after a blank line.'
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.ok(out.pageCount >= 3, `expected several pages, got ${out.pageCount}`)
  const pages = await pageTexts(out.bytes)
  for (const [i, text] of pages.entries()) {
    if (text.includes('Line item number')) assert.ok(text.includes('Unit price'), `page ${i + 1} repeats the table header`)
    assert.ok(text.includes(`Page ${i + 1} of ${pages.length}`), `page ${i + 1} is numbered`)
  }
  const all = pages.join(' ')
  assert.ok(all.includes('Line item number 80'))
  assert.ok(all.includes('$800.00'))
  assert.ok(all.includes('Second line of the notes.'))
  assert.ok(all.includes('A last paragraph after a blank line.'))
})

test('unprintable characters are replaced and reported, long words are broken', async () => {
  const doc = exampleDocument('invoice', { today: TODAY })
  doc.parties.to = { ...doc.parties.to, name: 'Łódź Café \u{1F600}' }
  doc.items[0].description = 'X'.repeat(4000)
  doc.footer = 'Registered in England → company 0000000'
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.deepEqual(out.replaced.sort(), ['Ł', 'ź', '→', '\u{1F600}'].sort())
  assert.ok(out.warnings.some(w => /shortened/.test(w)))
  const all = (await pageTexts(out.bytes)).join(' ')
  assert.ok(all.includes('Lódz Café ?'))
  assert.ok(all.includes('Registered in England -> company'))
})

test('currencies without a printable symbol use their code', async () => {
  const doc = exampleDocument('invoice', { today: TODAY, locale: 'en-IN' })
  assert.equal(doc.currency, 'INR')
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.deepEqual(out.replaced, [])
  const [text] = await pageTexts(out.bytes)
  assert.ok(/INR\s2,595\.74/.test(text), text)
})

test('logos are embedded, unreadable logos are left out with a warning', async () => {
  const doc = exampleDocument('quote', { today: TODAY })
  doc.logo = { dataUrl: PNG_1PX, width: 1, height: 1 }
  const ok = await buildDocumentPdf(doc, { now: NOW })
  assert.equal(ok.warnings.length, 0)
  doc.logo = { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', width: 1, height: 1 }
  const bad = await buildDocumentPdf(doc, { now: NOW })
  assert.ok(bad.warnings.some(w => /logo could not be read/.test(w)))
  assert.ok(bad.bytes.length > 0)
})

test('empty documents, Letter paper and serif fonts build', async () => {
  for (const type of TYPE_IDS) {
    const doc = newDocument(type, { today: TODAY, locale: 'en-US' })
    doc.layout = { ...doc.layout, font: 'times', accent: '#fff200' }
    const out = await buildDocumentPdf(doc, { now: NOW })
    assert.equal(out.error, undefined, type)
    const pdf = await PDFDocument.load(out.bytes)
    assert.deepEqual(pdf.getPage(0).getSize(), { width: 612, height: 792 }, type)
    const [text] = await pageTexts(out.bytes)
    assert.ok(text.includes(DOCUMENT_TYPES[type].title), type)
  }
})

test('totals too large to compute give an error instead of a wrong PDF', async () => {
  const doc = newDocument('invoice', { today: TODAY })
  doc.items = [{ ...emptyItem('invoice'), description: 'Big', quantity: '999999999', unitPrice: '999999999' }]
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.match(out.error, /too large/)
  assert.equal(out.bytes, undefined)
})

test('file names', () => {
  assert.equal(documentFileName({ type: 'invoice', number: 'INV-0001' }), 'invoice-INV-0001.pdf')
  assert.equal(documentFileName({ type: 'credit-note', number: ' CN / 7 ' }, 'json'), 'credit-note-CN-7.json')
  assert.equal(documentFileName({ type: 'packing-slip', number: '' }), 'packing-slip.pdf')
})

// ── Table layout ────────────────────────────────────────────────────────────────

// Every character is half the type size wide: 4.5 points in the 9 pt body, 4 in the 8 pt header.
const halfSize = (text, size) => String(text).length * size * 0.5
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} is not ${expected}`)

test('table columns are as wide as their widest cell, the description takes the rest', () => {
  const cols = [{ header: 'Description', main: true }, { header: 'Qty' }, { header: 'Unit price' }, { header: 'Amount' }]
  const cells = [['Design work', '12', '$1,200.00', '$14,400.00'], ['Print', '2', '$64.50', '$129.00']]
  const out = tableLayout(cols, cells, 500, halfSize)
  assert.equal(out.size, 9)
  assert.equal(out.headSize, 8)
  assert.equal(out.lineHeight, 11.5)
  assert.equal(out.squeezed, false)
  // Qty: 42 at least. Unit price: 9 characters × 4.5 + 10 padding. Amount: 10 × 4.5 + 10.
  assert.deepEqual(out.widths.slice(1), [42, 50.5, 55])
  near(out.widths[0], 500 - 147.5, 'description')
  // No rows yet: the headers set the widths.
  assert.deepEqual(tableLayout(cols, [], 500, halfSize).widths, [366, 42, 50, 42])
})

test('a table too wide for the page is set in smaller type instead of breaking its numbers', () => {
  const cols = [
    { header: 'Item code', wraps: true }, { header: 'Description', main: true }, { header: 'Qty' },
    { header: 'Unit price' }, { header: 'Disc. %' }, { header: 'Tax %' }, { header: 'Amount' },
  ]
  const cells = [['ABCDEFGHIJKL', 'Laptop', '12', 'INR 1,84,500.00', '5', '18', 'INR 22,14,000.00']]
  // At 9 pt the columns need 349.5 of the 500 points and leave the description under 32%; at 8.5 pt, 338.75.
  const out = tableLayout(cols, cells, 500, halfSize)
  assert.equal(out.size, 8.5)
  assert.equal(out.headSize, 8)
  assert.equal(out.lineHeight, 11)
  assert.equal(out.squeezed, false)
  assert.deepEqual(out.widths.filter((w, i) => i !== 1), [61, 42, 73.75, 42, 42, 78])
  near(out.widths[1], 161.25, 'description')
  // Every number has its full width (text + padding), so none wraps.
  for (const i of [2, 3, 4, 5, 6]) assert.ok(out.widths[i] >= halfSize(cells[0][i], out.size) + 10)
})

test('in the smallest type, item codes wrap before the description narrows; numbers break only as a last resort', () => {
  const cols = [
    { header: 'Item code', wraps: true }, { header: 'Description', main: true }, { header: 'Qty' },
    { header: 'Unit price' }, { header: 'Disc. %' }, { header: 'Tax %' }, { header: 'Amount' },
  ]
  const wide = [['A'.repeat(40), 'Laptop', '12', '9'.repeat(20), '5', '18', '9'.repeat(22)]]
  const out = tableLayout(cols, wide, 500, halfSize)
  assert.equal(out.size, 7)
  assert.equal(out.headSize, 7)
  assert.equal(out.lineHeight, 9)
  assert.equal(out.squeezed, false)
  // The numbers keep 20 × 3.5 + 10 and 22 × 3.5 + 10; the item code gives up 103 of its 150 points.
  assert.deepEqual([out.widths[3], out.widths[6]], [80, 87])
  near(out.widths[0], 47, 'item code')
  near(out.widths[1], 160, 'description')

  const huge = [['A'.repeat(40), 'Laptop', '12', '9'.repeat(60), '5', '18', '9'.repeat(60)]]
  const last = tableLayout(cols, huge, 500, halfSize)
  assert.equal(last.squeezed, true)
  near(last.widths[1], 90, 'description')
  near(last.widths.reduce((a, b) => a + b, 0), 500, 'total width')

})

test('a long heading gets its full width only where the description can spare it', () => {
  // "Goods and Services Tax %" is 24 × 4 = 96 points in the 8 pt header; its cells need only 42.
  const tax = { header: 'Goods and Services Tax %' }
  const roomy = tableLayout([{ header: 'Description', main: true }, tax, { header: 'Amount' }], [['x', '18', '$1,200.00']], 500, halfSize)
  assert.equal(roomy.size, 9)
  assert.deepEqual(roomy.widths, [343.5, 106, 50.5])

  // In a full table the heading counts for 64 + 10 points at most, so it costs a little type
  // size (8 pt here) but never a broken number; with no room to spare it is shortened when drawn.
  const cols = [
    { header: 'Item code', wraps: true }, { header: 'Description', main: true }, { header: 'Qty' },
    { header: 'Unit price' }, { header: 'Disc. %' }, tax, { header: 'Amount' },
  ]
  const cells = [['ABCDEFGHIJ', 'Laptop', '12', 'INR 84,500.00', '5', '18', 'INR 9,63,300.00']]
  const tight = tableLayout(cols, cells, 500, halfSize)
  assert.equal(tight.size, 8)
  assert.equal(tight.squeezed, false)
  // 10, 13 and 15 characters × 4 points + 10 padding; the short columns keep 42.
  assert.deepEqual(tight.widths.filter((w, i) => i !== 1), [50, 42, 62, 42, 74, 70])
  near(tight.widths[1], 160, 'description')
  // The same table with a short tax name fits in the normal 9 pt.
  assert.equal(tableLayout(cols.map(col => (col === tax ? { header: 'GST %' } : col)), cells, 500, halfSize).size, 9)

  // No heading widens a column past the cap, however long it is.
  const named = tableLayout([{ header: 'Description', main: true }, { header: 'T'.repeat(60) }], [['x', '18']], 500, halfSize)
  assert.deepEqual(named.widths, [350, 150])
})

test('amounts in the table stay on one line in every number format', async () => {
  // "SEK 1,200.00" is one of many amounts whose width lost a hair in the column arithmetic,
  // which used to print "SEK 1,200.0" with the last "0" on a line of its own.
  const sek = exampleDocument('invoice', { today: TODAY })
  sek.currency = 'SEK'
  const [sekText] = await pageTexts((await buildDocumentPdf(sek, { now: NOW })).bytes)
  for (const expected of ['SEK 1,200.00', 'SEK 64.50', 'SEK 129.00', 'SEK 850.00', 'SEK 7.25', 'SEK 87.00']) assert.ok(sekText.includes(expected), `missing "${expected}" in: ${sekText}`)

  const plain = text => text.replace(/\s+/g, ' ')
  for (const { value: locale, currency } of LOCALES) {
    for (const font of ['helvetica', 'times']) {
      const doc = exampleDocument('invoice', { today: TODAY, locale })
      doc.layout.font = font
      const out = await buildDocumentPdf(doc, { now: NOW })
      const [text] = await pageTexts(out.bytes)
      const money = pdfMoney(currency, locale)
      // The four line amounts of the example (the yen has no cents).
      for (const units of [120000, 12900, 85000, 8700]) {
        const amount = plain(money.amount(currency === 'JPY' ? units / 100 : units))
        assert.ok(text.includes(amount), `${locale} ${font}: "${amount}" is broken up in: ${text}`)
      }
    }
  }
})

test('item codes, a discount and a tax rate on every line still fit across the page', async () => {
  const doc = exampleDocument('purchase-order', { today: TODAY, locale: 'en-IN' })
  assert.equal(doc.layout.pageSize, 'A4')
  assert.equal(doc.showSku, true)
  doc.perItemDiscount = true
  doc.tax = { ...doc.tax, perItem: true, label: 'GST' }
  doc.items = [
    { ...emptyItem('purchase-order'), sku: 'LAP-DL-5440', description: 'Dell Latitude 5440 laptop, 16 GB RAM', quantity: '12', unitPrice: '84500', discount: '5', taxRate: '18' },
    { ...emptyItem('purchase-order'), sku: 'MON-LG-27UL', description: 'LG 27 inch 4K monitor', quantity: '12', unitPrice: '28999.50', taxRate: '18' },
    { ...emptyItem('purchase-order'), sku: 'SRV-INSTALL', description: 'On-site installation', quantity: '1', unitPrice: '15000', taxRate: '18' },
  ]
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.deepEqual(out.warnings, [])
  assert.equal(out.pageCount, 1)
  const [text] = await pageTexts(out.bytes)
  for (const expected of ['Item code', 'Disc. %', 'GST %', 'LAP-DL-5440', 'MON-LG-27UL', 'SRV-INSTALL', 'INR 84,500.00', 'INR 28,999.50', 'INR 15,000.00',
    'INR 9,63,300.00', 'INR 3,47,994.00', 'Dell Latitude 5440 laptop, 16 GB RAM', 'INR 13,26,294.00', 'INR 14,86,775.57']) {
    assert.ok(text.includes(expected), `missing "${expected}" in: ${text}`)
  }
})

test('a long footer wraps onto up to three lines; anything longer is shortened with a warning', async () => {
  const doc = exampleDocument('invoice', { today: TODAY })
  doc.footer = 'Bright Pine Studio Ltd is registered in England and Wales, company number 01234567. VAT registration GB 123 4567 89. Registered office: 14 Harbour Lane, Portside, PS1 4AB. Telephone +44 20 7946 0000, hello@brightpine.example, www.brightpine.example'
  assert.ok(doc.footer.length > 200 && doc.footer.length <= 300)
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.deepEqual(out.warnings, [])
  const [text] = await pageTexts(out.bytes)
  // Every word is printed (it used to stop after the first line, without saying so).
  for (const word of doc.footer.split(' ')) assert.ok(text.includes(word), `the footer lost "${word}"`)

  doc.footer = 'WWWWW '.repeat(50).trim()
  const cut = await buildDocumentPdf(doc, { now: NOW })
  assert.deepEqual(cut.warnings, ['The footer is too long for three lines, so it was shortened in the PDF.'])
  assert.ok((await pageTexts(cut.bytes))[0].includes('WWWWW…'))
})

test('a long tax name keeps its rate in the totals', async () => {
  const doc = exampleDocument('invoice', { today: TODAY, locale: 'en-IN' })
  doc.tax = { mode: 'exclusive', label: 'Goods and Services Tax (Central + State)', rate: '18', perItem: true }
  doc.items = [
    { ...emptyItem('invoice'), description: 'Machine', quantity: '1', unitPrice: '17538000', taxRate: '' },
    { ...emptyItem('invoice'), description: 'Spare parts', quantity: '2', unitPrice: '1251000', taxRate: '5' },
  ]
  doc.discount = { mode: 'percent', value: '' }
  doc.extra.amount = ''
  doc.paid = ''
  const out = await buildDocumentPdf(doc, { now: NOW })
  assert.deepEqual(out.warnings, [])
  const [text] = await pageTexts(out.bytes)
  // Beside amounts this wide the two rates used to print as the same shortened label,
  // "Goods and Services Tax (Central +…". Now the name runs onto a second line.
  // 17,538,000.00 at 18% = 3,156,840.00; 2 × 1,251,000.00 = 2,502,000.00 at 5% = 125,100.00.
  for (const expected of ['Subtotal INR 2,00,40,000.00', 'State) 18% INR 31,56,840.00', 'State) 5% INR 1,25,100.00', 'Total INR 2,33,21,940.00']) {
    assert.ok(text.includes(expected), `missing "${expected}" in: ${text}`)
  }
})
