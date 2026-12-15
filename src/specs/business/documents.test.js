import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DOCUMENT_TYPES, TYPE_IDS, newDocument, emptyItem, isBlankItem, itemFields, computeDocument, summaryRows,
  allocate, addDays, isoDate, formatDate, documentToJson, documentFromJson, normalizeDocument, normalizeLogo,
  exampleDocument, paymentField, documentProblems, MAX_ITEMS,
} from './documents.js'
import { formatMoney } from './money.js'

const TODAY = new Date(2026, 11, 8) // 8 December 2026, local time
const make = (type, patch = {}) => ({ ...newDocument(type, { today: TODAY }), ...patch })
const items = (type, list) => list.map(i => ({ ...emptyItem(type), ...i }))
const usd = units => formatMoney(units, { currency: 'USD', locale: 'en-US' })
const rowsOf = doc => {
  const c = computeDocument(doc)
  return Object.fromEntries(summaryRows(c, doc, units => formatMoney(units, { currency: c.currency, locale: c.locale })).map(r => [r.label, r.value]))
}

/** The checks every priced document must pass. */
function assertConsistent(c) {
  const lineSum = c.lines.filter(l => !l.blank).reduce((s, l) => s + l.amount, 0)
  assert.equal(lineSum, c.subtotal, 'the lines add up to the subtotal')
  const tax = c.taxes.reduce((s, x) => s + x.tax, 0)
  assert.equal(tax, c.taxTotal)
  assert.equal(c.total, c.subtotal - c.discount + (c.inclusive ? 0 : c.taxTotal) + c.extra, 'subtotal − discount + tax + extra = total')
  assert.equal(c.taxes.reduce((s, x) => s + x.base, 0), c.subtotal - c.discount, 'the discount shares add up')
}

test('dates', () => {
  assert.equal(isoDate(TODAY), '2026-12-08')
  assert.equal(addDays('2026-12-28', 7), '2027-01-04')
  assert.equal(addDays('2024-02-28', 1), '2024-02-29')
  assert.equal(addDays('not a date', 3), '')
  assert.equal(formatDate('2026-12-08', 'en-US', 'medium'), 'Dec 8, 2026')
  assert.equal(formatDate('2026-12-08', 'en-US', 'iso'), '2026-12-08')
  assert.equal(formatDate('next Tuesday', 'en-US'), 'next Tuesday')
  assert.equal(formatDate('', 'en-US'), '')
})

test('every type starts with its own fields, parties and dates', () => {
  for (const type of TYPE_IDS) {
    const doc = newDocument(type, { today: TODAY })
    const t = DOCUMENT_TYPES[type]
    assert.equal(doc.type, type)
    assert.deepEqual(Object.keys(doc.fields), t.fields.map(f => f.key), type)
    assert.deepEqual(Object.keys(doc.parties), t.parties.map(p => p.key), type)
    assert.equal(doc.fields.date, '2026-12-08', type)
    const c = computeDocument(doc)
    assert.equal(c.error, null, type)
    assert.deepEqual(c.invalid, {}, type)
  }
  assert.equal(newDocument('invoice', { today: TODAY }).fields.dueDate, '2026-12-22')
  assert.equal(newDocument('quote', { today: TODAY }).fields.validUntil, '2027-01-07')
  assert.ok('invoiceRef' in newDocument('credit-note').fields, 'a credit note points at the original invoice')
  assert.equal(newDocument('nonsense').type, 'invoice')
  // The region picks the currency and paper size.
  assert.equal(newDocument('invoice', { locale: 'de-DE' }).currency, 'EUR')
  assert.equal(newDocument('invoice', { locale: 'de-DE' }).layout.pageSize, 'A4')
  assert.equal(newDocument('invoice', { locale: 'en-US' }).layout.pageSize, 'Letter')
})

test('each type shows the item columns it needs', () => {
  const keys = type => itemFields(newDocument(type)).map(f => f.key)
  assert.deepEqual(keys('invoice'), ['description', 'quantity', 'unitPrice'])
  assert.deepEqual(keys('purchase-order'), ['sku', 'description', 'quantity', 'unitPrice'])
  assert.deepEqual(keys('packing-slip'), ['sku', 'description', 'quantity', 'shipped'], 'no prices on a packing slip')
  assert.deepEqual(keys('expense-report'), ['date', 'category', 'description', 'unitPrice'])
  assert.deepEqual(keys('timesheet'), ['date', 'description', 'quantity', 'unitPrice'])
  const perItem = { ...newDocument('invoice'), perItemDiscount: true, tax: { mode: 'exclusive', label: 'VAT', rate: '20', perItem: true } }
  assert.deepEqual(itemFields(perItem).map(f => f.label), ['Description', 'Qty', 'Unit price', 'Disc. %', 'VAT %'])
})

test('blank lines do not count', () => {
  assert.equal(isBlankItem(emptyItem('invoice'), 'invoice'), true)
  assert.equal(isBlankItem({ ...emptyItem('invoice'), quantity: '2' }, 'invoice'), false)
  assert.equal(isBlankItem({ ...emptyItem('timesheet'), quantity: '1' }, 'timesheet'), false)
  const c = computeDocument(make('invoice', { items: [emptyItem('invoice'), { ...emptyItem('invoice'), unitPrice: '5' }] }))
  assert.equal(c.subtotal, 500)
  assert.equal(c.lines[0].blank, true)
})

test('rounding traps come out right', () => {
  const doc = make('invoice', { items: items('invoice', [{ description: 'A', quantity: '3', unitPrice: '19.99' }, { description: 'B', quantity: '1', unitPrice: '1.005' }, { description: 'C', quantity: '1.5', unitPrice: '33.33' }]) })
  const c = computeDocument(doc)
  assert.deepEqual(c.lines.map(l => l.amount), [5997, 101, 5000])
  assert.equal(c.subtotal, 11098)
  assertConsistent(c)
})

test('discount before tax, tax rounded once', () => {
  const doc = make('invoice', {
    items: items('invoice', [{ description: 'Widget', quantity: '3', unitPrice: '19.99' }]),
    discount: { mode: 'percent', value: '10' },
    tax: { mode: 'exclusive', label: 'Tax', rate: '20', perItem: false },
  })
  const c = computeDocument(doc)
  assert.equal(c.subtotal, 5997)
  assert.equal(c.discount, 600, '5.997 → 6.00')
  assert.equal(c.taxTotal, 1079, '(59.97 − 6.00) × 20% = 10.794 → 10.79')
  assert.equal(c.total, 6476)
  assertConsistent(c)
  const rows = rowsOf(doc)
  assert.equal(rows['Discount (10%)'], '-$6.00')
  assert.equal(rows['Tax 20%'], '$10.79')
  assert.equal(rows.Total, '$64.76')
})

test('a fixed discount is shared between tax rates and adds up exactly', () => {
  assert.deepEqual(allocate(1000n, [10000n, 5000n]), [667n, 333n])
  assert.deepEqual(allocate(1n, [1n, 1n, 1n]), [1n, 0n, 0n])
  assert.deepEqual(allocate(0n, [5n]), [0n])
  assert.deepEqual(allocate(10n, [0n, 0n]), [0n, 0n])
  const doc = make('invoice', {
    items: items('invoice', [{ description: 'Standard', quantity: '1', unitPrice: '100', taxRate: '20' }, { description: 'Reduced', quantity: '1', unitPrice: '50', taxRate: '5' }]),
    discount: { mode: 'amount', value: '10' },
    tax: { mode: 'exclusive', label: 'VAT', rate: '20', perItem: true },
  })
  const c = computeDocument(doc)
  assert.deepEqual(c.taxes.map(x => [x.base, x.tax]), [[9333, 1867], [4667, 233]])
  assert.equal(c.total, 16100)
  assertConsistent(c)
  assert.deepEqual(Object.keys(rowsOf(doc)), ['Subtotal', 'Discount', 'VAT 20%', 'VAT 5%', 'Total'])
})

test('prices that include tax', () => {
  const doc = make('invoice', {
    items: items('invoice', [{ description: 'Ticket', quantity: '1', unitPrice: '120' }]),
    tax: { mode: 'inclusive', label: 'VAT', rate: '20', perItem: false },
  })
  const c = computeDocument(doc)
  assert.equal(c.total, 12000)
  assert.equal(c.taxTotal, 2000)
  assertConsistent(c)
  const rows = rowsOf(doc)
  assert.equal(rows.Total, '$120.00')
  assert.equal(rows['Includes VAT 20%'], '$20.00')
  assert.equal(rows['VAT 20%'], undefined)
})

test('tax lines: hidden when no rate is set, shown for an explicit 0%', () => {
  const base = { items: items('invoice', [{ description: 'Thing', unitPrice: '10' }]) }
  assert.equal(rowsOf(make('invoice', base))['Tax 0%'], undefined)
  assert.equal(rowsOf(make('invoice', { ...base, tax: { mode: 'exclusive', label: 'Tax', rate: '0', perItem: false } }))['Tax 0%'], '$0.00')
  assert.equal(rowsOf(make('invoice', { ...base, tax: { mode: 'none', label: 'Tax', rate: '20', perItem: false } })).Total, '$10.00')
})

test('discounts larger than the subtotal are capped, bad values are flagged', () => {
  const doc = make('invoice', { items: items('invoice', [{ description: 'A', unitPrice: '30' }]), discount: { mode: 'amount', value: '50' } })
  const c = computeDocument(doc)
  assert.equal(c.discount, 3000)
  assert.equal(c.total, 0)
  assert.match(c.warnings[0], /larger than the subtotal/)
  const empty = computeDocument(make('invoice', { discount: { mode: 'amount', value: '50' } }))
  assert.deepEqual(empty.warnings, [], 'no warning while there are no items')
  assert.equal(computeDocument(make('invoice', { discount: { mode: 'percent', value: '120' } })).invalid.discount, true)
  assert.equal(computeDocument(make('invoice', { discount: { mode: 'percent', value: '-5' } })).invalid.discount, true)
  const bad = computeDocument(make('invoice', { items: items('invoice', [{ description: 'A', quantity: 'two', unitPrice: '5' }]), tax: { mode: 'exclusive', label: 'Tax', rate: 'x', perItem: false } }))
  assert.equal(bad.lines[0].invalid.quantity, true)
  assert.equal(bad.invalid.taxRate, true)
})

test('numbers are read with the document’s number format', () => {
  const lines = items('invoice', [{ description: 'Desk', quantity: '1', unitPrice: '1.500' }, { description: 'Paper', quantity: '2', unitPrice: '1,250' }])
  const german = computeDocument(make('invoice', { locale: 'de-DE', currency: 'EUR', items: lines }))
  assert.deepEqual(german.lines.map(l => l.amount), [150000, 250], '1.500 € and 2 × 1,25 €')
  const english = computeDocument(make('invoice', { locale: 'en-US', currency: 'USD', items: lines }))
  assert.deepEqual(english.lines.map(l => l.amount), [150, 250000], '$1.50 and 2 × $1,250')
  const tax = computeDocument(make('invoice', { locale: 'de-DE', items: lines, tax: { mode: 'exclusive', label: 'MwSt', rate: '7,5', perItem: false } }))
  assert.equal(tax.taxes[0].tax, 11269, '7,5 % of 1.502,50 € = 112,6875 €')
})

test('line discounts and currencies without cents or with three decimals', () => {
  const lineDisc = computeDocument(make('invoice', { perItemDiscount: true, items: items('invoice', [{ description: 'A', quantity: '2', unitPrice: '10', discount: '15' }]) }))
  assert.equal(lineDisc.lines[0].amount, 1700)
  const yen = computeDocument(make('invoice', { currency: 'JPY', items: items('invoice', [{ description: 'A', quantity: '3', unitPrice: '333' }]), tax: { mode: 'exclusive', label: 'Tax', rate: '10', perItem: false } }))
  assert.equal(yen.digits, 0)
  assert.equal(yen.subtotal, 999)
  assert.equal(yen.taxTotal, 100, '99.9 yen rounds to 100')
  assert.equal(yen.total, 1099)
  const dinar = computeDocument(make('invoice', { currency: 'KWD', items: items('invoice', [{ description: 'A', unitPrice: '1.0005' }]) }))
  assert.equal(dinar.subtotal, 1001)
  assert.equal(computeDocument(make('invoice', { currency: 'not-a-code' })).currency, 'USD')
})

const problemsOf = doc => documentProblems(computeDocument(doc), doc)

test('numbers that cannot be used count as empty boxes, are listed by line and block the download', () => {
  const doc = make('invoice', {
    currency: 'GBP',
    items: items('invoice', [{ description: 'A', quantity: 'abc', unitPrice: '1200' }, { description: 'B', quantity: '2', unitPrice: 'abc' }, { description: 'C', quantity: '1', unitPrice: '10' }]),
  })
  const c = computeDocument(doc)
  // An empty Qty counts as 1 and an empty price as 0, so these lines do too.
  assert.deepEqual(c.lines.map(l => l.amount), [120000, 0, 1000])
  assert.equal(c.subtotal, 121000)
  const asEmpty = computeDocument(make('invoice', { currency: 'GBP', items: items('invoice', [{ description: 'A', quantity: '', unitPrice: '1200' }, { description: 'B', quantity: '2', unitPrice: '' }, { description: 'C', quantity: '1', unitPrice: '10' }]) }))
  assert.equal(asEmpty.total, c.total)
  assert.deepEqual(documentProblems(c, doc), [
    'Check the boxes marked in red: line 1 (Qty) and line 2 (Unit price). Until they are corrected they count as empty, and the PDF cannot be downloaded.',
  ])
  assert.deepEqual(problemsOf({ ...doc, items: items('invoice', [{ description: 'A', quantity: '3', unitPrice: '1200' }]) }), [])
})

test('every box that can hold a bad number is named as on the form', () => {
  const doc = make('invoice', {
    perItemDiscount: true,
    tax: { mode: 'exclusive', label: 'VAT', rate: 'x', perItem: true },
    items: items('invoice', [{ description: 'A', quantity: '1', unitPrice: '5', discount: '150', taxRate: 'abc' }, { description: 'B', quantity: '1', unitPrice: '5', taxRate: '-5' }]),
    discount: { mode: 'percent', value: '120' },
    extra: { label: 'Courier', amount: 'abc' },
    paid: '-5',
  })
  const [text] = problemsOf(doc)
  assert.equal(text, 'Check the boxes marked in red: line 1 (Disc. %, VAT %), line 2 (VAT %), VAT rate, Discount, Courier amount and Amount already paid. Until they are corrected they count as empty, and the PDF cannot be downloaded.')
  const timesheet = make('timesheet', { hourlyRate: 'ninety', items: items('timesheet', [{ description: 'x', quantity: '1:99' }, { description: 'y', quantity: '2', unitPrice: '6O' }]) })
  assert.match(problemsOf(timesheet)[0], /: line 1 \(Hours\), line 2 \(Rate\) and Hourly rate\. /)
  const expenses = make('expense-report', { items: items('expense-report', [{ description: 'Taxi', unitPrice: '12,,5' }]), paid: 'all' })
  assert.match(problemsOf(expenses)[0], /: line 1 \(Amount\) and Advance received\. /)
  const receipt = make('receipt', { items: items('receipt', [{ description: 'Tea', unitPrice: '3' }]), paid: 'cash' })
  assert.match(problemsOf(receipt)[0], /: Amount received\. /)
  // Boxes the page does not show are not checked: a line discount with the column switched off.
  assert.deepEqual(problemsOf(make('invoice', { items: items('invoice', [{ description: 'A', unitPrice: '5', discount: 'abc' }]) })), [])
})

test('a long list of bad boxes is shortened', () => {
  const doc = make('invoice', { items: items('invoice', Array.from({ length: 12 }, (_, i) => ({ description: `Item ${i + 1}`, quantity: 'x', unitPrice: '1' }))) })
  const [text] = problemsOf(doc)
  assert.match(text, /line 6 \(Qty\), line 7 \(Qty\) and 5 more\. Until/)
  assert.equal(text.includes('line 8'), false)
})

test('packing slips: bad quantities are listed, the hidden currency is not checked', () => {
  const doc = make('packing-slip', { currency: 'XY', items: items('packing-slip', [{ description: 'Mug', quantity: '6', shipped: '-1' }]) })
  const c = computeDocument(doc)
  assert.equal(c.invalid.currency, undefined)
  assert.deepEqual(documentProblems(c, doc), ['Check the boxes marked in red: line 1 (Shipped). Until they are corrected they count as empty, and the PDF cannot be downloaded.'])
})

test('an incomplete or unknown currency code is pointed out and amounts are shown in US dollars', () => {
  const lines = items('invoice', [{ description: 'A', unitPrice: '10' }])
  const partial = make('invoice', { currency: 'CH', items: lines })
  const c = computeDocument(partial)
  assert.equal(c.currency, 'USD')
  assert.equal(c.invalid.currency, true)
  assert.deepEqual(documentProblems(c, partial), ['Type a three-letter currency code such as USD, or choose a currency from the list. Until then amounts are shown in US dollars and the PDF cannot be downloaded.'])
  assert.equal(problemsOf(make('invoice', { currency: '', items: lines })).length, 1)
  if (typeof Intl.supportedValuesOf === 'function') {
    assert.deepEqual(problemsOf(make('invoice', { currency: 'QQQ', items: lines })), ['This browser does not know the currency code QQQ. Check it or choose a currency from the list. Until then amounts are shown in US dollars and the PDF cannot be downloaded.'])
  }
  const swiss = make('invoice', { currency: 'CHF', items: lines })
  assert.equal(computeDocument(swiss).currency, 'CHF')
  assert.deepEqual(problemsOf(swiss), [])
  // Bad numbers and a bad currency are both listed.
  assert.equal(problemsOf(make('invoice', { currency: 'CH', items: items('invoice', [{ description: 'A', unitPrice: 'ten' }]) })).length, 2)
})

test('a saved file keeps a well-formed currency code, so the page can point it out', () => {
  const saved = JSON.stringify({ format: 'filezard.business-document', version: 1, type: 'invoice', document: { currency: 'QQQ', locale: 'de-DE' } })
  assert.equal(documentFromJson(saved, 'invoice', { today: TODAY }).document.currency, 'QQQ')
  const lower = JSON.stringify({ format: 'filezard.business-document', version: 1, type: 'invoice', document: { currency: 'chf', locale: 'de-DE' } })
  assert.equal(documentFromJson(lower, 'invoice', { today: TODAY }).document.currency, 'EUR', 'not a code: the region’s currency')
})

test('amounts too large to add exactly are refused in plain words', () => {
  const c = computeDocument(make('invoice', { items: items('invoice', [{ description: 'A', quantity: '999999999', unitPrice: '999999999' }]) }))
  assert.match(c.error, /too large/)
  assert.equal(c.total, 0)
})

test('receipt: amount received and change', () => {
  const doc = make('receipt', { items: items('receipt', [{ description: 'Coffee beans', quantity: '2', unitPrice: '8.40' }]) })
  assert.equal(rowsOf(doc)['Amount paid'], '$16.80')
  const change = rowsOf({ ...doc, paid: '20' })
  assert.equal(change['Amount received'], '$20.00')
  assert.equal(change['Change given'], '$3.20')
  assert.equal(rowsOf({ ...doc, paid: '10' })['Balance remaining'], '$6.80')
  assert.deepEqual(paymentField('receipt').label, 'Amount received')
})

test('invoice: amount paid and balance due', () => {
  const doc = make('invoice', { items: items('invoice', [{ description: 'Work', unitPrice: '1000' }]), paid: '250', extra: { label: 'Shipping', amount: '15' } })
  const rows = rowsOf(doc)
  assert.equal(rows.Shipping, '$15.00')
  assert.equal(rows.Total, '$1,015.00')
  assert.equal(rows['Amount paid'], '-$250.00')
  assert.equal(rows['Balance due'], '$765.00')
  assert.equal(paymentField('quote'), null)
})

test('timesheet: hours as decimals or h:mm, priced at the hourly rate', () => {
  const doc = make('timesheet', {
    hourlyRate: '90',
    items: items('timesheet', [{ description: 'Design', quantity: '1:20' }, { description: 'Calls', quantity: '0.5', unitPrice: '60' }, { description: 'Review', quantity: '2:45' }]),
  })
  const c = computeDocument(doc)
  assert.deepEqual(c.lines.map(l => l.amount), [12000, 3000, 24750])
  assert.equal(c.subtotal, 39750)
  const rows = rowsOf(doc)
  assert.equal(rows['Total hours'], '4.58', '1:20 + 0:30 + 2:45 = 4 h 35 min')
  assertConsistent(c)
  const noRate = computeDocument(make('timesheet', { items: items('timesheet', [{ description: 'Work', quantity: '3' }]) }))
  assert.match(noRate.warnings[0], /hourly rate/)
  assert.equal(computeDocument(make('timesheet', { items: items('timesheet', [{ description: 'x', quantity: '1:99' }]) })).lines[0].invalid.quantity, true)
})

test('expense report: category totals and the advance', () => {
  const doc = make('expense-report', {
    items: items('expense-report', [
      { category: 'Travel', description: 'Train', unitPrice: '146.80' },
      { category: 'Meals', description: 'Dinner', unitPrice: '96.40' },
      { category: ' travel ', description: 'Taxi', unitPrice: '18.50' },
      { category: '', description: 'Parking', unitPrice: '6' },
    ]),
    paid: '200',
  })
  const c = computeDocument(doc)
  assert.deepEqual(c.categories, [{ name: 'Travel', total: 16530 }, { name: 'Meals', total: 9640 }, { name: 'Other', total: 600 }])
  assert.equal(c.total, 26770)
  const rows = rowsOf(doc)
  assert.equal(rows['Total expenses'], '$267.70')
  assert.equal(rows['Amount to reimburse'], '$67.70')
  assert.equal(rowsOf({ ...doc, paid: '300' })['Amount to return'], '$32.30')
  assert.equal(rows.Subtotal, undefined, 'no tax or discount on expenses')
})

test('packing slip: quantities only, with backorders', () => {
  const doc = make('packing-slip', {
    items: items('packing-slip', [{ description: 'Mug', quantity: '6', shipped: '6' }, { description: 'Bowl', quantity: '2', shipped: '1' }, { description: 'Towel', quantity: '3' }, { description: 'Spoon', shipped: '4' }]),
  })
  const c = computeDocument(doc)
  assert.equal(c.kind, 'shipping')
  assert.deepEqual(rowsOf(doc), { 'Units ordered': '15', 'Units shipped': '14', Backordered: '1' })
  assert.equal(c.lines[2].shipped.p, 3n, 'blank shipped means shipped in full')
  assert.equal(c.lines[3].ordered.p, 4n, 'blank ordered means what was shipped')
})

test('examples are complete and consistent for every type', () => {
  for (const type of TYPE_IDS) {
    const doc = exampleDocument(type, { today: TODAY })
    const c = computeDocument(doc)
    assert.equal(c.error, null, type)
    assert.deepEqual(c.invalid, {}, type)
    assert.deepEqual(c.warnings, [], type)
    assert.deepEqual(documentProblems(c, doc), [], type)
    assert.deepEqual(problemsOf(newDocument(type, { today: TODAY })), [], `blank ${type}`)
    if (c.kind !== 'shipping') {
      assert.ok(c.total > 0, type)
      if (c.kind !== 'expense') assertConsistent(c)
    }
  }
  // 1,200 + 2 × 64.50 + 850 + 12 × 7.25 = 2,266.00; 5% off = 113.30; VAT 20% of 2,152.70 = 430.54.
  const rows = rowsOf(exampleDocument('invoice', { today: TODAY }))
  assert.equal(rows.Subtotal, '$2,266.00')
  assert.equal(rows['Discount (5%)'], '-$113.30')
  assert.equal(rows['VAT 20%'], '$430.54')
  assert.equal(rows.Shipping, '$12.50')
  assert.equal(rows.Total, '$2,595.74')
  assert.equal(rows['Balance due'], '$2,095.74')
  const pounds = rowsOf(exampleDocument('invoice', { today: TODAY, locale: 'en-GB' }))
  assert.equal(pounds.Total, '£2,595.74')
})

test('JSON save and load round-trips', () => {
  const doc = exampleDocument('invoice', { today: TODAY })
  const back = documentFromJson(documentToJson(doc), 'invoice', { today: TODAY })
  assert.equal(back.error, undefined)
  assert.equal(back.note, '')
  assert.deepEqual(back.document, doc)
})

test('JSON load rejects other files in plain words', () => {
  assert.match(documentFromJson('{oops', 'invoice').error, /not valid JSON/)
  assert.match(documentFromJson('[1,2]', 'invoice').error, /not a document saved by this tool/)
  assert.match(documentFromJson(JSON.stringify({ format: 'something-else', document: {} }), 'invoice').error, /not a document/)
  assert.match(documentFromJson(JSON.stringify({ format: 'filezard.business-document', version: 99, document: {} }), 'invoice').error, /newer version/)
})

test('loading a quote into an invoice keeps the shared details', () => {
  const quote = exampleDocument('quote', { today: TODAY })
  const out = documentFromJson(documentToJson(quote), 'invoice', { today: TODAY })
  assert.match(out.note, /saved as a quote/)
  // "an invoice", not "a invoice".
  const invoice = exampleDocument('invoice', { today: TODAY })
  assert.match(documentFromJson(documentToJson(invoice), 'packing-slip', { today: TODAY }).note, /^This file was saved as an invoice; its details were loaded into this packing slip\./)
  const expenses = exampleDocument('expense-report', { today: TODAY })
  assert.match(documentFromJson(documentToJson(expenses), 'invoice', { today: TODAY }).note, /saved as an expense report/)
  assert.equal(out.document.type, 'invoice')
  assert.deepEqual(out.document.items, quote.items)
  assert.equal(out.document.parties.to.name, quote.parties.to.name)
  assert.equal(out.document.fields.dueDate, '2026-12-22', 'fields the quote did not have start fresh')
  assert.equal('validUntil' in out.document.fields, false)
})

test('normalizeDocument only reads known fields and caps everything', () => {
  const hostile = JSON.parse(`{
    "title": ${JSON.stringify('T'.repeat(5000))},
    "number": 42,
    "fields": { "date": "yesterday", "dueDate": "2027-01-01", "__proto__": { "polluted": true }, "extra": "x" },
    "parties": { "from": { "name": ["not text"], "details": "ok", "evil": "x" }, "shipTo": { "name": "Dock", "enabled": "yes" } },
    "items": [${'{"description":"x","quantity":{"$gt":1}},'.repeat(MAX_ITEMS + 20)}{"description":"last"}],
    "currency": "BTC!", "locale": "xx",
    "tax": { "mode": "sometimes", "label": 7, "rate": 12.5, "perItem": "true" },
    "logo": { "dataUrl": "javascript:alert(1)", "width": 10, "height": 10 },
    "layout": { "accent": "red; background: url(x)", "pageSize": "A0", "font": "Comic" },
    "signatures": "Approved", "unknown": { "deep": true }
  }`)
  const doc = normalizeDocument(hostile, 'invoice', { today: TODAY })
  assert.equal(doc.title.length, 120)
  assert.equal(doc.number, '42')
  assert.equal(doc.fields.date, '', 'not an ISO date')
  assert.equal(doc.fields.dueDate, '2027-01-01')
  assert.equal(doc.fields.extra, undefined)
  assert.equal({}.polluted, undefined)
  assert.equal(doc.parties.from.name, '')
  assert.equal(doc.parties.from.evil, undefined)
  assert.equal(doc.parties.shipTo.enabled, false, 'only true turns an optional party on')
  assert.equal(doc.items.length, MAX_ITEMS)
  assert.equal(doc.items[0].quantity, '')
  assert.equal(doc.currency, 'USD')
  assert.equal(doc.locale, 'en-US')
  assert.deepEqual(doc.tax, { mode: 'exclusive', label: '7', rate: '12.5', perItem: false }, 'numbers are kept as text')
  assert.equal(doc.logo, null)
  assert.deepEqual(doc.layout, { pageSize: 'Letter', accent: '#2b579a', font: 'helvetica', dateStyle: 'medium' })
  assert.deepEqual(doc.signatures, [])
  assert.equal(doc.unknown, undefined)
  assert.equal(computeDocument(doc).error, null)
})

test('normalizeLogo accepts only small PNG or JPEG data URLs', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo='
  assert.deepEqual(normalizeLogo({ dataUrl: png, width: 120, height: 40 }), { dataUrl: png, width: 120, height: 40 })
  assert.equal(normalizeLogo({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=', width: 1, height: 1 }), null)
  assert.equal(normalizeLogo({ dataUrl: png, width: 0, height: 40 }), null)
  assert.equal(normalizeLogo({ dataUrl: `data:image/png;base64,${'A'.repeat(3_000_000)}`, width: 1, height: 1 }), null)
  assert.equal(normalizeLogo('nope'), null)
})

test('usd helper sanity', () => {
  assert.equal(usd(-600), '-$6.00')
})
