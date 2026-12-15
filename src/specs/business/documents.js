// Business documents for the document builder (DOM-free): the ten document types,
// their starting state, exact totals, the rows of the totals box, sample data and
// JSON save/load.
//
// Totals, for every priced document:
//   line amount  quantity × unit price, less any line discount, rounded to the minor unit
//   subtotal     sum of the rounded line amounts (so the lines always add up to it)
//   discount     taken off the subtotal before tax and shared between tax rates in
//                proportion to their amounts (largest remainder, so the shares add up)
//   tax          per rate, on that rate's amount after its share of the discount, rounded once
//   total        subtotal − discount + tax + extra charge (the extra charge is not taxed)
// When prices include tax, each rate's tax is the part already inside its amount:
// amount × rate ÷ (100 + rate), and the total is subtotal − discount + extra charge.
// Rounding is half away from zero.
import {
  ZERO, HUNDRED, rational, add, sub, mul, div, roundUnits, readNumber, readHours, sign, isZero,
  currencyDigits, isCurrencyCode, isCurrencyFormat, isKnownLocale, localeInfo, formatQuantity, decimalSeparator,
} from './money.js'

export const MAX_ITEMS = 500
export const MAX_LOGO_CHARS = 2_800_000

const SECTION_NOTES = { key: 'notes', label: 'Notes', placeholder: 'A thank-you or anything the reader should know' }
const SECTION_PAYMENT = { key: 'paymentDetails', label: 'Payment details', placeholder: 'Bank account, payment link or other ways to pay' }
const SECTION_TERMS = { key: 'conditions', label: 'Terms and conditions', placeholder: 'Late fees, warranty, delivery or cancellation terms' }

/**
 * The document types. items: 'priced' (quantity × price), 'hours' (hours × rate),
 * 'expense' (date, category, amount) or 'shipping' (quantities only, no prices).
 * payment: 'balance' (amount paid → balance due), 'receipt' (amount received → change),
 * 'advance' (advance → amount to reimburse) or 'none'.
 */
export const DOCUMENT_TYPES = {
  invoice: {
    label: 'Invoice', title: 'Invoice', filename: 'invoice', numberLabel: 'Invoice no.', number: 'INV-0001',
    fields: [
      { key: 'date', label: 'Invoice date', type: 'date', offset: 0 },
      { key: 'dueDate', label: 'Due date', type: 'date', offset: 14 },
      { key: 'terms', label: 'Payment terms', placeholder: 'e.g. Due within 14 days' },
      { key: 'reference', label: 'PO or reference', placeholder: 'Your customer’s order number' },
    ],
    parties: [{ key: 'from', label: 'From' }, { key: 'to', label: 'Bill to' }, { key: 'shipTo', label: 'Ship to', optional: true }],
    items: 'priced', tax: true, discount: true, extra: 'Shipping', payment: 'balance', totalLabel: 'Total',
    sections: [{ ...SECTION_NOTES, default: 'Thank you for your business.' }, SECTION_PAYMENT, SECTION_TERMS],
    signatures: [],
  },
  receipt: {
    label: 'Receipt', title: 'Receipt', filename: 'receipt', numberLabel: 'Receipt no.', number: 'RCT-0001',
    fields: [
      { key: 'date', label: 'Date paid', type: 'date', offset: 0 },
      { key: 'paymentMethod', label: 'Payment method', placeholder: 'e.g. Card, cash, bank transfer' },
      { key: 'reference', label: 'Transaction or invoice no.' },
    ],
    parties: [{ key: 'from', label: 'From' }, { key: 'to', label: 'Received from' }],
    items: 'priced', tax: true, discount: true, extra: 'Shipping', payment: 'receipt', totalLabel: 'Total',
    sections: [{ ...SECTION_NOTES, default: 'Thank you for your payment.' }],
    signatures: [],
  },
  bill: {
    label: 'Bill', title: 'Bill', filename: 'bill', numberLabel: 'Bill no.', number: 'BILL-0001',
    fields: [{ key: 'date', label: 'Date', type: 'date', offset: 0 }, { key: 'reference', label: 'Table, order or reference' }],
    parties: [{ key: 'from', label: 'From' }, { key: 'to', label: 'Bill to', optional: true }],
    items: 'priced', tax: true, discount: true, extra: 'Service charge', payment: 'none', totalLabel: 'Total due',
    sections: [{ ...SECTION_NOTES, default: 'Thank you!' }],
    signatures: [],
  },
  quote: {
    label: 'Quote', title: 'Quote', filename: 'quote', numberLabel: 'Quote no.', number: 'QUO-0001',
    fields: [
      { key: 'date', label: 'Quote date', type: 'date', offset: 0 },
      { key: 'validUntil', label: 'Valid until', type: 'date', offset: 30 },
      { key: 'reference', label: 'Project or reference' },
    ],
    parties: [{ key: 'from', label: 'From' }, { key: 'to', label: 'Prepared for' }],
    items: 'priced', tax: true, discount: true, extra: 'Delivery', payment: 'none', totalLabel: 'Total',
    sections: [{ ...SECTION_NOTES, default: 'We look forward to working with you.' }, { ...SECTION_TERMS, default: 'Prices are valid until the date shown above.' }],
    signatures: ['Accepted by (name, signature and date)'],
  },
  'purchase-order': {
    label: 'Purchase order', title: 'Purchase Order', filename: 'purchase-order', numberLabel: 'PO number', number: 'PO-0001',
    fields: [
      { key: 'date', label: 'Order date', type: 'date', offset: 0 },
      { key: 'deliveryDate', label: 'Delivery date', type: 'date', offset: 14 },
      { key: 'terms', label: 'Payment terms', placeholder: 'e.g. 30 days from invoice' },
      { key: 'shippingMethod', label: 'Shipping method' },
    ],
    parties: [{ key: 'from', label: 'Buyer' }, { key: 'to', label: 'Vendor' }, { key: 'shipTo', label: 'Ship to', optional: true, enabled: true }],
    items: 'priced', sku: true, tax: true, discount: true, extra: 'Shipping', payment: 'none', totalLabel: 'Total',
    sections: [{ ...SECTION_NOTES, default: 'Please quote the PO number on your invoice and delivery documents.' }, SECTION_TERMS],
    signatures: ['Authorized by'],
  },
  proforma: {
    label: 'Proforma invoice', title: 'Proforma Invoice', filename: 'proforma-invoice', numberLabel: 'Proforma no.', number: 'PF-0001',
    fields: [
      { key: 'date', label: 'Date', type: 'date', offset: 0 },
      { key: 'validUntil', label: 'Valid until', type: 'date', offset: 30 },
      { key: 'terms', label: 'Payment terms', placeholder: 'e.g. 50% deposit before shipping' },
      { key: 'delivery', label: 'Delivery terms', placeholder: 'e.g. FOB Rotterdam' },
    ],
    parties: [{ key: 'from', label: 'Seller' }, { key: 'to', label: 'Buyer' }, { key: 'shipTo', label: 'Ship to', optional: true }],
    items: 'priced', tax: true, discount: true, extra: 'Freight', payment: 'none', totalLabel: 'Total',
    sections: [{ ...SECTION_NOTES, default: 'This is a proforma invoice: the final invoice follows on delivery.' }, SECTION_PAYMENT, SECTION_TERMS],
    signatures: ['Authorized signature'],
  },
  'credit-note': {
    label: 'Credit note', title: 'Credit Note', filename: 'credit-note', numberLabel: 'Credit note no.', number: 'CN-0001',
    fields: [
      { key: 'date', label: 'Date', type: 'date', offset: 0 },
      { key: 'invoiceRef', label: 'Original invoice no.' },
      { key: 'reason', label: 'Reason', placeholder: 'e.g. Returned goods, price correction' },
    ],
    parties: [{ key: 'from', label: 'From' }, { key: 'to', label: 'Credit to' }],
    items: 'priced', tax: true, discount: true, extra: 'Shipping refunded', payment: 'none', totalLabel: 'Total credit',
    sections: [{ ...SECTION_NOTES, placeholder: 'e.g. The credit will be taken off your next invoice' }],
    signatures: [],
  },
  'packing-slip': {
    label: 'Packing slip', title: 'Packing Slip', filename: 'packing-slip', numberLabel: 'Order no.', number: 'ORD-0001',
    fields: [
      { key: 'date', label: 'Ship date', type: 'date', offset: 0 },
      { key: 'orderDate', label: 'Order date', type: 'date', offset: 0 },
      { key: 'shippingMethod', label: 'Shipping method' },
      { key: 'tracking', label: 'Tracking number' },
      { key: 'packages', label: 'Packages and weight', placeholder: 'e.g. 2 boxes, 6.4 kg' },
    ],
    parties: [{ key: 'from', label: 'From' }, { key: 'shipTo', label: 'Ship to' }, { key: 'to', label: 'Bill to', optional: true }],
    items: 'shipping', sku: true, tax: false, discount: false, extra: null, payment: 'none',
    sections: [{ ...SECTION_NOTES, default: 'Thank you for your order. Please check the contents and tell us within 7 days if anything is missing.' }],
    signatures: [],
  },
  'expense-report': {
    label: 'Expense report', title: 'Expense Report', filename: 'expense-report', numberLabel: 'Report no.', number: 'EXP-0001',
    fields: [
      { key: 'date', label: 'Date submitted', type: 'date', offset: 0 },
      { key: 'period', label: 'Period', placeholder: 'e.g. 1–31 March' },
      { key: 'purpose', label: 'Purpose', placeholder: 'e.g. Client visit to Lisbon' },
      { key: 'department', label: 'Department or project' },
    ],
    parties: [{ key: 'from', label: 'Employee' }, { key: 'to', label: 'Submitted to' }],
    items: 'expense', tax: false, discount: false, extra: null, payment: 'advance', totalLabel: 'Total expenses',
    sections: [{ ...SECTION_NOTES, placeholder: 'Anything the approver should know; attach receipts separately' }],
    signatures: ['Employee signature', 'Approved by'],
  },
  timesheet: {
    label: 'Timesheet invoice', title: 'Invoice', filename: 'timesheet-invoice', numberLabel: 'Invoice no.', number: 'INV-0001',
    fields: [
      { key: 'date', label: 'Invoice date', type: 'date', offset: 0 },
      { key: 'dueDate', label: 'Due date', type: 'date', offset: 14 },
      { key: 'period', label: 'Period worked', placeholder: 'e.g. 1–15 May' },
      { key: 'project', label: 'Project' },
    ],
    parties: [{ key: 'from', label: 'From' }, { key: 'to', label: 'Bill to' }],
    items: 'hours', tax: true, discount: true, extra: 'Expenses', payment: 'balance', totalLabel: 'Total',
    sections: [{ ...SECTION_NOTES, default: 'Thank you for your business.' }, SECTION_PAYMENT],
    signatures: [],
  },
}

export const TYPE_IDS = Object.keys(DOCUMENT_TYPES)
export const typeOf = type => DOCUMENT_TYPES[type] || DOCUMENT_TYPES.invoice

export const TAX_MODES = [
  { value: 'exclusive', label: 'Added to prices' },
  { value: 'inclusive', label: 'Included in prices' },
  { value: 'none', label: 'No tax' },
]
export const DATE_STYLES = [
  { value: 'medium', label: 'Dec 8, 2026 (follows the number format)' },
  { value: 'short', label: '12/8/26 (follows the number format)' },
  { value: 'iso', label: '2026-12-08' },
]
export const PAGE_SIZES = ['A4', 'Letter']
export const FONTS = [{ value: 'helvetica', label: 'Sans-serif (Helvetica)' }, { value: 'times', label: 'Serif (Times)' }]
export const DEFAULT_ACCENT = '#2b579a'

// ── Dates ───────────────────────────────────────────────────────────────────────

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** "2026-12-08" for a Date, using its local calendar day. */
export function isoDate(date) {
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** An ISO date moved by whole days ("2026-12-28" + 7 = "2027-01-04"). */
export function addDays(iso, days) {
  const m = ISO_DATE.exec(iso)
  if (!m) return ''
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days))
  return d.toISOString().slice(0, 10)
}

/** A date for the document in the chosen style; text that is not an ISO date is shown as typed. */
export function formatDate(iso, locale = 'en-US', style = 'medium') {
  const m = ISO_DATE.exec(String(iso || ''))
  if (!m) return String(iso || '')
  if (style === 'iso') return iso
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: style === 'short' ? 'short' : 'medium', timeZone: 'UTC', numberingSystem: 'latn' })
      .format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])))
  } catch {
    return iso
  }
}

// ── Starting state ──────────────────────────────────────────────────────────────

export function emptyItem(type) {
  const kind = typeOf(type).items
  return { description: '', sku: '', date: '', category: '', quantity: kind === 'priced' ? '1' : '', unitPrice: '', taxRate: '', discount: '', shipped: '' }
}

/**
 * A blank document of a type. `today` sets the dates; `locale` (one of LOCALES) also
 * picks the starting currency and paper size.
 */
export function newDocument(type, { today = new Date(), locale = 'en-US' } = {}) {
  const t = typeOf(type)
  const id = DOCUMENT_TYPES[type] ? type : 'invoice'
  const info = localeInfo(isKnownLocale(locale) ? locale : 'en-US')
  const start = isoDate(today)
  const fields = {}
  for (const f of t.fields) fields[f.key] = f.type === 'date' ? (f.offset === undefined ? '' : addDays(start, f.offset)) : ''
  const parties = {}
  for (const p of t.parties) parties[p.key] = { name: '', details: '', enabled: !p.optional || !!p.enabled }
  const sections = {}
  for (const s of t.sections) sections[s.key] = s.default || ''
  return {
    type: id,
    title: t.title,
    number: t.number,
    fields,
    parties,
    logo: null,
    currency: info.currency,
    locale: info.value,
    items: [emptyItem(id), emptyItem(id)],
    tax: { mode: t.tax ? 'exclusive' : 'none', label: 'Tax', rate: '', perItem: false },
    discount: { mode: 'percent', value: '' },
    perItemDiscount: false,
    showSku: !!t.sku,
    extra: { label: t.extra || '', amount: '' },
    paid: '',
    hourlyRate: '',
    sections,
    signatures: [...t.signatures],
    footer: '',
    layout: { pageSize: info.paper, accent: DEFAULT_ACCENT, font: 'helvetica', dateStyle: 'medium' },
  }
}

/** True when a line has nothing typed in it (a fresh row's "1" in Qty does not count). */
export function isBlankItem(item, type) {
  const kind = typeOf(type).items
  const typed = ['description', 'sku', 'date', 'category', 'unitPrice', 'taxRate', 'discount', 'shipped'].some(k => String(item[k] ?? '').trim())
  const qty = String(item.quantity ?? '').trim()
  return !typed && (qty === '' || (kind === 'priced' && qty === '1'))
}

// ── Columns ─────────────────────────────────────────────────────────────────────

/**
 * The item fields a document shows, in order, for the form and the PDF.
 * kind: 'text', 'date', 'number', 'hours', 'money' or 'percent'. `main` is the column that takes the spare width.
 */
export function itemFields(doc) {
  const t = typeOf(doc.type)
  const taxed = t.tax && doc.tax?.mode !== 'none' && doc.tax?.perItem
  const taxLabel = `${(doc.tax?.label || 'Tax').trim() || 'Tax'} %`
  const disc = t.discount && doc.perItemDiscount && { key: 'discount', label: 'Disc. %', kind: 'percent' }
  const tax = taxed && { key: 'taxRate', label: taxLabel, kind: 'percent', placeholder: doc.tax?.rate || '0' }
  const sku = doc.showSku && { key: 'sku', label: 'Item code', kind: 'text' }
  switch (t.items) {
    case 'hours':
      return [
        { key: 'date', label: 'Date', kind: 'date' },
        { key: 'description', label: 'Work done', kind: 'text', main: true },
        { key: 'quantity', label: 'Hours', kind: 'hours', placeholder: '1.5 or 1:30' },
        { key: 'unitPrice', label: 'Rate', kind: 'money', placeholder: doc.hourlyRate || '' },
        disc, tax,
      ].filter(Boolean)
    case 'expense':
      return [
        { key: 'date', label: 'Date', kind: 'date' },
        { key: 'category', label: 'Category', kind: 'text', placeholder: 'e.g. Travel' },
        { key: 'description', label: 'Description', kind: 'text', main: true },
        { key: 'unitPrice', label: 'Amount', kind: 'money' },
      ]
    case 'shipping':
      return [
        sku,
        { key: 'description', label: 'Description', kind: 'text', main: true },
        { key: 'quantity', label: 'Ordered', kind: 'number' },
        { key: 'shipped', label: 'Shipped', kind: 'number', placeholder: 'all' },
      ].filter(Boolean)
    default:
      return [
        sku,
        { key: 'description', label: 'Description', kind: 'text', main: true },
        { key: 'quantity', label: 'Qty', kind: 'number' },
        { key: 'unitPrice', label: 'Unit price', kind: 'money' },
        disc, tax,
      ].filter(Boolean)
  }
}

// ── Totals ──────────────────────────────────────────────────────────────────────

const rateKey = r => `${r.p}/${r.q}`

/** Splits `total` whole units across weights in proportion, so the parts add up exactly. */
export function allocate(total, weights) {
  const positive = weights.map(w => (w > 0n ? w : 0n))
  const sumW = positive.reduce((a, b) => a + b, 0n)
  if (sumW === 0n || total === 0n) return weights.map(() => 0n)
  const negative = total < 0n
  const t = negative ? -total : total
  const shares = positive.map(w => (t * w) / sumW)
  const order = positive
    .map((w, i) => ({ i, rem: (t * w) % sumW }))
    .sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.i - b.i))
  let left = t - shares.reduce((a, b) => a + b, 0n)
  for (const { i } of order) {
    if (left <= 0n) break
    shares[i] += 1n
    left -= 1n
  }
  return negative ? shares.map(s => -s) : shares
}

const SAFE = BigInt(Number.MAX_SAFE_INTEGER)

/**
 * Works out every figure of a document. Money values are whole minor units (numbers).
 * invalid marks fields whose number cannot be used (they count as empty boxes) and, for
 * documents with prices, a currency code the browser does not know (amounts are then
 * worked out in US dollars); warnings are plain sentences.
 */
export function computeDocument(doc) {
  const t = typeOf(doc.type)
  const knownCurrency = isCurrencyCode(doc.currency)
  const currency = knownCurrency ? doc.currency : 'USD'
  const digits = currencyDigits(currency)
  const locale = isKnownLocale(doc.locale) ? doc.locale : 'en-US'
  // "1.500" is 1500 in a document written in German and 1.5 in one written in English.
  const numberFormat = { decimal: decimalSeparator(locale) }
  const warnings = []
  const invalid = {}
  // A packing slip has no prices and no currency box.
  if (!knownCurrency && t.items !== 'shipping') invalid.currency = true
  const read = (text, key, reader = readNumber) => {
    const out = reader(text, numberFormat)
    if (out.invalid) invalid[key] = true
    return out.value
  }

  const taxOn = t.tax && doc.tax?.mode !== 'none'
  const inclusive = taxOn && doc.tax.mode === 'inclusive'
  const rateText = String(doc.tax?.rate ?? '').trim()
  let defaultRate = taxOn ? read(rateText, 'taxRate') : null
  if (defaultRate && sign(defaultRate) < 0) { invalid.taxRate = true; defaultRate = null }
  const hourly = t.items === 'hours' ? read(doc.hourlyRate, 'hourlyRate') : null

  const lines = []
  const groups = new Map()
  let subtotal = 0n
  let hours = ZERO
  let missingRate = false
  const units = { ordered: ZERO, shipped: ZERO, backordered: ZERO }
  const categories = new Map()

  ;(doc.items || []).forEach((item, index) => {
    const bad = {}
    const num = (key, reader = readNumber) => {
      const out = reader(item[key], numberFormat)
      if (out.invalid) bad[key] = true
      return out.value
    }
    const blank = isBlankItem(item, doc.type)
    const line = { index, blank, invalid: bad, amount: null }
    lines.push(line)

    if (t.items === 'shipping') {
      let ordered = num('quantity')
      let shipped = num('shipped')
      if (ordered && sign(ordered) < 0) { bad.quantity = true; ordered = null }
      if (shipped && sign(shipped) < 0) { bad.shipped = true; shipped = null }
      line.ordered = ordered ?? shipped ?? ZERO
      line.shipped = shipped ?? ordered ?? ZERO
      line.backordered = sign(sub(line.ordered, line.shipped)) > 0 ? sub(line.ordered, line.shipped) : ZERO
      if (!blank) {
        units.ordered = add(units.ordered, line.ordered)
        units.shipped = add(units.shipped, line.shipped)
        units.backordered = add(units.backordered, line.backordered)
      }
      return
    }

    let quantity
    let price
    if (t.items === 'expense') {
      quantity = rational(1)
      price = num('unitPrice') ?? ZERO
    } else if (t.items === 'hours') {
      quantity = num('quantity', readHours) ?? ZERO
      const own = num('unitPrice')
      price = own ?? hourly ?? ZERO
      if (!blank && own === null && hourly === null && !isZero(quantity)) missingRate = true
      if (!blank) hours = add(hours, quantity)
    } else {
      quantity = num('quantity') ?? rational(1)
      price = num('unitPrice') ?? ZERO
    }
    let gross = mul(quantity, price)
    if (t.discount && doc.perItemDiscount) {
      const d = num('discount') ?? ZERO
      if (sign(d) < 0 || sign(sub(d, HUNDRED)) > 0) bad.discount = true
      else {
        gross = div(mul(gross, sub(HUNDRED, d)), HUNDRED)
        line.discount = d
      }
    }
    const amount = roundUnits(gross, digits)
    line.quantity = quantity
    line.price = price
    line.amount = amount

    let rate = ZERO
    let explicit = false
    if (taxOn) {
      const own = doc.tax.perItem ? num('taxRate') : null
      if (own && sign(own) < 0) bad.taxRate = true
      rate = own && sign(own) >= 0 ? own : (defaultRate ?? ZERO)
      explicit = own !== null || rateText !== ''
    }
    line.taxRate = rate
    if (blank) return
    subtotal += amount
    if (t.items === 'expense') {
      const name = String(item.category || '').trim()
      const key = name.toLowerCase()
      const entry = categories.get(key) || { name: name || 'Other', total: 0n }
      entry.total += amount
      categories.set(key, entry)
    }
    if (taxOn) {
      const key = rateKey(rate)
      const group = groups.get(key) || { rate, base: 0n, explicit: false }
      group.base += amount
      group.explicit ||= explicit
      groups.set(key, group)
    }
  })

  if (missingRate) warnings.push('Some hours have no rate. Set an hourly rate, or a rate on each line.')

  // Document discount, taken off before tax.
  let discount = 0n
  let discountPercent = null
  if (t.discount) {
    const value = read(doc.discount?.value, 'discount')
    if (value && sign(value) < 0) invalid.discount = true
    else if (value && !isZero(value)) {
      if (doc.discount?.mode === 'amount') {
        discount = roundUnits(value, digits)
      } else if (sign(sub(value, HUNDRED)) > 0) {
        invalid.discount = true
      } else {
        discountPercent = value
        discount = roundUnits(div(mul(rational(subtotal), value), HUNDRED), 0)
      }
      if (subtotal <= 0n) {
        discount = 0n
      } else if (discount > subtotal) {
        discount = subtotal
        warnings.push('The discount is larger than the subtotal, so it was reduced to the subtotal.')
      }
    }
  }

  // Tax per rate, on each rate's share of the discounted amount.
  const groupList = [...groups.values()].sort((a, b) => (sign(sub(b.rate, a.rate))))
  const shares = allocate(discount, groupList.map(g => g.base))
  const taxes = groupList.map((g, i) => {
    const taxable = g.base - shares[i]
    const tax = inclusive
      ? roundUnits(div(mul(rational(taxable), g.rate), add(HUNDRED, g.rate)), 0)
      : roundUnits(div(mul(rational(taxable), g.rate), HUNDRED), 0)
    return { rate: g.rate, base: taxable, tax, shown: !isZero(g.rate) || g.explicit }
  })
  const taxTotal = taxes.reduce((s, x) => s + x.tax, 0n)

  const extraValue = t.extra ? read(doc.extra?.amount, 'extra') : null
  const extra = extraValue ? roundUnits(extraValue, digits) : 0n

  const total = subtotal - discount + (inclusive ? 0n : taxTotal) + extra

  // Payment.
  const paidValue = t.payment !== 'none' ? read(doc.paid, 'paid') : null
  if (paidValue && sign(paidValue) < 0) invalid.paid = true
  const paid = paidValue && sign(paidValue) >= 0 ? roundUnits(paidValue, digits) : null

  const result = {
    kind: t.items,
    currency,
    digits,
    locale,
    lines,
    subtotal,
    discount,
    discountPercent,
    taxes,
    taxTotal,
    inclusive,
    extra,
    total,
    paid,
    hours,
    units,
    categories: [...categories.values()],
    invalid,
    warnings,
    error: null,
  }

  // Money leaves this function as plain numbers; refuse totals too large for that.
  const big = [subtotal, discount, taxTotal, extra, total, paid ?? 0n, ...lines.map(l => l.amount ?? 0n)]
  if (big.some(v => v > SAFE || v < -SAFE)) {
    return { ...result, lines: lines.map(l => ({ ...l, amount: null })), subtotal: 0, discount: 0, taxes: [], taxTotal: 0, extra: 0, total: 0, paid: null, categories: [], error: 'These amounts are too large to add up exactly. Check for extra digits.' }
  }
  const n = v => Number(v)
  return {
    ...result,
    lines: lines.map(l => ({ ...l, amount: l.amount === null ? null : n(l.amount) })),
    subtotal: n(subtotal),
    discount: n(discount),
    taxes: taxes.map(x => ({ ...x, base: n(x.base), tax: n(x.tax) })),
    taxTotal: n(taxTotal),
    extra: n(extra),
    total: n(total),
    paid: paid === null ? null : n(paid),
    categories: result.categories.map(c => ({ name: c.name, total: n(c.total) })),
  }
}

/** "20" or "7.25" for a tax or discount rate. */
export function rateLabel(rate, locale = 'en-US') {
  return formatQuantity(rate, locale, 4) || '0'
}

/**
 * The rows of the totals box, shared by the form and the PDF so they always agree.
 * money(units) formats an amount. Returns [{ label, value, strong?, muted? }].
 */
export function summaryRows(c, doc, money) {
  const t = typeOf(doc.type)
  const locale = c.locale
  const taxLabel = (doc.tax?.label || 'Tax').trim() || 'Tax'
  const rows = []
  if (c.kind === 'shipping') {
    rows.push({ label: 'Units ordered', value: formatQuantity(c.units.ordered, locale) || '0' })
    rows.push({ label: 'Units shipped', value: formatQuantity(c.units.shipped, locale) || '0', strong: true })
    if (!isZero(c.units.backordered)) rows.push({ label: 'Backordered', value: formatQuantity(c.units.backordered, locale) })
    return rows
  }
  if (c.kind === 'hours') rows.push({ label: 'Total hours', value: formatQuantity(c.hours, locale, 2) || '0' })
  if (c.kind !== 'expense') {
    rows.push({ label: 'Subtotal', value: money(c.subtotal) })
    if (c.discount) {
      const pct = c.discountPercent ? ` (${rateLabel(c.discountPercent, locale)}%)` : ''
      rows.push({ label: `Discount${pct}`, value: money(-c.discount) })
    }
    if (!c.inclusive) for (const x of c.taxes) if (x.shown) rows.push({ label: `${taxLabel} ${rateLabel(x.rate, locale)}%`, value: money(x.tax) })
    if (c.extra) rows.push({ label: (doc.extra?.label || '').trim() || t.extra || 'Extra charge', value: money(c.extra) })
  }
  rows.push({ label: t.totalLabel || 'Total', value: money(c.total), strong: true })
  if (c.inclusive) for (const x of c.taxes) if (x.shown) rows.push({ label: `Includes ${taxLabel} ${rateLabel(x.rate, locale)}%`, value: money(x.tax), muted: true })

  if (t.payment === 'balance' && c.paid) {
    rows.push({ label: 'Amount paid', value: money(-c.paid) })
    rows.push({ label: 'Balance due', value: money(c.total - c.paid), strong: true })
  } else if (t.payment === 'receipt') {
    const received = c.paid ?? c.total
    rows.push({ label: c.paid === null ? 'Amount paid' : 'Amount received', value: money(received), strong: c.paid === null })
    if (received > c.total) rows.push({ label: 'Change given', value: money(received - c.total) })
    else if (received < c.total) rows.push({ label: 'Balance remaining', value: money(c.total - received), strong: true })
  } else if (t.payment === 'advance' && c.paid) {
    rows.push({ label: 'Less advance', value: money(-c.paid) })
    if (c.total >= c.paid) rows.push({ label: 'Amount to reimburse', value: money(c.total - c.paid), strong: true })
    else rows.push({ label: 'Amount to return', value: money(c.paid - c.total), strong: true })
  }
  return rows
}

/** Labels for the form fields that hold payment information, or null when the type has none. */
export function paymentField(type) {
  switch (typeOf(type).payment) {
    case 'balance': return { label: 'Amount already paid', help: 'Deposits or part payments; leave blank if none' }
    case 'receipt': return { label: 'Amount received', help: 'Leave blank when the total was paid exactly' }
    case 'advance': return { label: 'Advance received', help: 'Cash advance to take off the total' }
    default: return null
  }
}

const MAX_NAMED = 8

/** "a", "a and b", "a, b and c". */
function joinWords(list) {
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

/**
 * What must be fixed before the PDF can be downloaded, as plain sentences (an empty list
 * when nothing is wrong): the boxes whose number cannot be used, named by line and column
 * as on the form, and a currency code the browser does not know. `c` is computeDocument(doc).
 */
export function documentProblems(c, doc) {
  const t = typeOf(doc.type)
  const fields = itemFields(doc)
  const places = []
  for (const line of c.lines || []) {
    const bad = fields.filter(f => line.invalid?.[f.key]).map(f => f.label)
    if (bad.length) places.push(`line ${line.index + 1} (${bad.join(', ')})`)
  }
  const taxName = (doc.tax?.label || 'Tax').trim() || 'Tax'
  const boxes = {
    hourlyRate: 'Hourly rate',
    taxRate: `${taxName} rate`,
    discount: 'Discount',
    extra: `${(doc.extra?.label || '').trim() || t.extra || 'Extra charge'} amount`,
    paid: paymentField(doc.type)?.label || 'Amount paid',
  }
  for (const [key, label] of Object.entries(boxes)) if (c.invalid?.[key]) places.push(label)
  const problems = []
  if (places.length) {
    const named = places.length > MAX_NAMED ? [...places.slice(0, MAX_NAMED - 1), `${places.length - MAX_NAMED + 1} more`] : places
    problems.push(`Check the boxes marked in red: ${joinWords(named)}. Until they are corrected they count as empty, and the PDF cannot be downloaded.`)
  }
  if (c.invalid?.currency) {
    const code = String(doc.currency ?? '')
    const what = isCurrencyFormat(code)
      ? `This browser does not know the currency code ${code}. Check it or choose a currency from the list.`
      : 'Type a three-letter currency code such as USD, or choose a currency from the list.'
    problems.push(`${what} Until then amounts are shown in US dollars and the PDF cannot be downloaded.`)
  }
  return problems
}

// ── Save and load ───────────────────────────────────────────────────────────────

export const FILE_FORMAT = 'filezard.business-document'
export const FILE_VERSION = 1

/** The JSON text of a saved document. */
export function documentToJson(doc, { now = new Date() } = {}) {
  return JSON.stringify({ format: FILE_FORMAT, version: FILE_VERSION, type: doc.type, savedAt: now.toISOString(), document: doc }, null, 2)
}

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : typeof value === 'number' && Number.isFinite(value) ? String(value).slice(0, max) : '')
const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback)
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

function normalizeItem(raw) {
  const r = isObject(raw) ? raw : {}
  const date = text(r.date, 10)
  return {
    description: text(r.description, 2000),
    sku: text(r.sku, 100),
    date: ISO_DATE.test(date) ? date : '',
    category: text(r.category, 100),
    quantity: text(r.quantity, 30),
    unitPrice: text(r.unitPrice, 30),
    taxRate: text(r.taxRate, 20),
    discount: text(r.discount, 20),
    shipped: text(r.shipped, 30),
  }
}

/** A logo kept as a PNG or JPEG data URL with its pixel size, or null. */
export function normalizeLogo(raw) {
  if (!isObject(raw) || typeof raw.dataUrl !== 'string') return null
  if (raw.dataUrl.length > MAX_LOGO_CHARS || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(raw.dataUrl)) return null
  const size = v => (Number.isInteger(v) && v > 0 && v <= 10000 ? v : null)
  const width = size(raw.width)
  const height = size(raw.height)
  return width && height ? { dataUrl: raw.dataUrl, width, height } : null
}

/**
 * Builds a clean document of `type` from parsed JSON: only known fields are read, text
 * is capped in length, numbers stay as typed text, and anything missing or malformed
 * falls back to the blank document. Fields another type does not have are dropped.
 */
export function normalizeDocument(raw, type, { today = new Date() } = {}) {
  const r = isObject(raw) ? raw : {}
  const base = newDocument(type, { today, locale: isKnownLocale(r.locale) ? r.locale : 'en-US' })
  const t = typeOf(type)
  const doc = { ...base }
  doc.title = text(r.title, 120) || base.title
  doc.number = typeof r.number === 'string' || typeof r.number === 'number' ? text(r.number, 60) : base.number
  doc.fields = {}
  for (const f of t.fields) {
    const v = isObject(r.fields) && Object.hasOwn(r.fields, f.key) ? text(r.fields[f.key], 300) : base.fields[f.key]
    doc.fields[f.key] = f.type === 'date' && v && !ISO_DATE.test(v) ? '' : v
  }
  doc.parties = {}
  for (const p of t.parties) {
    const src = isObject(r.parties) && isObject(r.parties[p.key]) ? r.parties[p.key] : null
    doc.parties[p.key] = src
      ? { name: text(src.name, 200), details: text(src.details, 1000), enabled: p.optional ? src.enabled === true : true }
      : base.parties[p.key]
  }
  doc.logo = normalizeLogo(r.logo)
  // A well-formed code this browser does not know is kept, so the page can point it out.
  doc.currency = isCurrencyFormat(r.currency) ? r.currency : base.currency
  doc.items = Array.isArray(r.items) ? r.items.slice(0, MAX_ITEMS).map(normalizeItem) : base.items
  if (!doc.items.length) doc.items = [emptyItem(type)]
  const tax = isObject(r.tax) ? r.tax : {}
  doc.tax = {
    mode: t.tax ? oneOf(tax.mode, ['exclusive', 'inclusive', 'none'], base.tax.mode) : 'none',
    label: text(tax.label, 40) || base.tax.label,
    rate: text(tax.rate, 20),
    perItem: tax.perItem === true,
  }
  const discount = isObject(r.discount) ? r.discount : {}
  doc.discount = { mode: oneOf(discount.mode, ['percent', 'amount'], 'percent'), value: text(discount.value, 30) }
  doc.perItemDiscount = r.perItemDiscount === true
  doc.showSku = typeof r.showSku === 'boolean' ? r.showSku : base.showSku
  const extra = isObject(r.extra) ? r.extra : {}
  doc.extra = { label: text(extra.label, 60) || base.extra.label, amount: text(extra.amount, 30) }
  doc.paid = text(r.paid, 30)
  doc.hourlyRate = text(r.hourlyRate, 30)
  doc.sections = {}
  for (const s of t.sections) doc.sections[s.key] = isObject(r.sections) && Object.hasOwn(r.sections, s.key) ? text(r.sections[s.key], 5000) : base.sections[s.key]
  doc.signatures = Array.isArray(r.signatures) ? r.signatures.slice(0, 4).map(s => text(s, 80)) : base.signatures
  doc.footer = text(r.footer, 300)
  const layout = isObject(r.layout) ? r.layout : {}
  doc.layout = {
    pageSize: oneOf(layout.pageSize, PAGE_SIZES, base.layout.pageSize),
    accent: typeof layout.accent === 'string' && /^#[0-9a-f]{6}$/i.test(layout.accent) ? layout.accent : DEFAULT_ACCENT,
    font: oneOf(layout.font, FONTS.map(f => f.value), 'helvetica'),
    dateStyle: oneOf(layout.dateStyle, DATE_STYLES.map(d => d.value), 'medium'),
  }
  return doc
}

/**
 * Reads a saved file for a document builder page. Returns { document, note } or { error }.
 * A file saved from another document type loads its shared details (a quote into an invoice).
 */
export function documentFromJson(json, type, options) {
  let data
  try {
    data = JSON.parse(json)
  } catch {
    return { error: 'This file is not valid JSON, so it could not be loaded.' }
  }
  if (!isObject(data) || data.format !== FILE_FORMAT || !isObject(data.document)) {
    return { error: 'This is not a document saved by this tool. Choose a .json file you saved here.' }
  }
  if (typeof data.version === 'number' && data.version > FILE_VERSION) {
    return { error: 'This file was saved by a newer version of the tool and cannot be read here.' }
  }
  const document = normalizeDocument(data.document, type, options)
  const from = DOCUMENT_TYPES[data.type]
  const fromName = from ? from.label.toLowerCase() : ''
  // "an invoice", "an expense report", "a quote".
  const article = /^[aeiou]/.test(fromName) ? 'an' : 'a'
  const note = from && data.type !== type ? `This file was saved as ${article} ${fromName}; its details were loaded into this ${typeOf(type).label.toLowerCase()}. Check the title and number.` : ''
  return { document, note }
}

// ── Sample data (fictional names; .example addresses never resolve) ─────────────

const SELLER = { name: 'Bright Pine Studio', details: '14 Harbour Lane\nPortside, PS1 4AB\nhello@brightpine.example\n+44 20 7946 0000' }
const CUSTOMER = { name: 'Fernhill Bakery Ltd', details: 'Attn: Sam Okafor\n88 Market Street\nFernhill, FH2 9QD\naccounts@fernhill.example' }

const SAMPLE_ITEMS = {
  priced: [
    { description: 'Brand identity design: logo, colours and type', quantity: '1', unitPrice: '1200' },
    { description: 'Business cards, 500 printed, double-sided', quantity: '2', unitPrice: '64.50' },
    { description: 'Website landing page', quantity: '1', unitPrice: '850' },
    { description: 'Photo editing (per image)', quantity: '12', unitPrice: '7.25' },
  ],
  hours: [
    { date: -13, description: 'Discovery workshop and notes', quantity: '2:30', unitPrice: '' },
    { date: -12, description: 'Wireframes for checkout flow', quantity: '4', unitPrice: '' },
    { date: -9, description: 'Design review call', quantity: '0:45', unitPrice: '' },
    { date: -6, description: 'High-fidelity screens, revisions', quantity: '6.5', unitPrice: '' },
    { date: -2, description: 'Hand-off to developers', quantity: '1:15', unitPrice: '' },
  ],
  expense: [
    { date: -20, category: 'Travel', description: 'Train to Lisbon, return', unitPrice: '146.80' },
    { date: -20, category: 'Lodging', description: 'Hotel, 2 nights', unitPrice: '238.00' },
    { date: -19, category: 'Meals', description: 'Client dinner (3 people)', unitPrice: '96.40' },
    { date: -19, category: 'Travel', description: 'Taxi from station', unitPrice: '18.50' },
    { date: -18, category: 'Meals', description: 'Lunch', unitPrice: '14.20' },
  ],
  shipping: [
    { sku: 'CER-MUG-01', description: 'Ceramic mug, speckled white', quantity: '6', shipped: '6' },
    { sku: 'CER-BWL-02', description: 'Serving bowl, large', quantity: '2', shipped: '1' },
    { sku: 'LIN-TWL-05', description: 'Linen tea towel, set of 2', quantity: '3', shipped: '3' },
  ],
}

/** A filled-in document of a type, to show what it looks like. */
export function exampleDocument(type, options = {}) {
  const doc = newDocument(type, options)
  const t = typeOf(type)
  const start = isoDate(options.today || new Date())
  const blank = emptyItem(type)
  doc.items = SAMPLE_ITEMS[t.items].map(item => ({ ...blank, ...item, date: typeof item.date === 'number' ? addDays(start, item.date) : '' }))
  doc.parties.from = { ...doc.parties.from, ...SELLER }
  if (doc.parties.to) doc.parties.to = { ...doc.parties.to, ...CUSTOMER, enabled: true }
  if (doc.parties.shipTo && doc.parties.shipTo.enabled) doc.parties.shipTo = { ...doc.parties.shipTo, name: 'Fernhill Bakery (warehouse)', details: 'Unit 3, Mill Road\nFernhill, FH4 1LP' }
  if (t.tax) Object.assign(doc.tax, { mode: 'exclusive', label: 'VAT', rate: '20' })
  if (t.discount && t.items === 'priced') doc.discount = { mode: 'percent', value: '5' }
  if (doc.fields.terms !== undefined) doc.fields.terms = 'Due within 14 days'
  if (doc.fields.reference !== undefined) doc.fields.reference = 'FB-2291'
  switch (type) {
    case 'timesheet':
      doc.hourlyRate = '85'
      doc.fields.period = 'Last two weeks'
      doc.fields.project = 'Checkout redesign'
      doc.sections.paymentDetails = 'Bank transfer to Bright Pine Studio, account 12345678, sort code 00-00-00'
      break
    case 'expense-report':
      doc.parties.from = { ...doc.parties.from, name: 'Alex Rivera', details: 'Design team\nalex@brightpine.example' }
      doc.parties.to = { ...doc.parties.to, name: 'Bright Pine Studio', details: 'Finance team' }
      doc.fields.purpose = 'Client workshop in Lisbon'
      doc.fields.period = 'Last month'
      doc.paid = '200'
      break
    case 'receipt':
      doc.fields.paymentMethod = 'Card'
      doc.paid = ''
      break
    case 'invoice':
      doc.paid = '500'
      doc.extra.amount = '12.50'
      doc.sections.paymentDetails = 'Bank transfer to Bright Pine Studio, account 12345678, sort code 00-00-00'
      break
    case 'packing-slip':
      doc.parties.shipTo = { ...doc.parties.shipTo, name: 'Fernhill Bakery Ltd', details: 'Unit 3, Mill Road\nFernhill, FH4 1LP' }
      doc.fields.shippingMethod = 'Courier, next day'
      doc.fields.packages = '2 boxes, 6.4 kg'
      break
    case 'credit-note':
      doc.fields.invoiceRef = 'INV-0042'
      doc.fields.reason = 'Two damaged business card boxes returned'
      doc.items = [{ ...blank, description: 'Business cards, 500 printed, double-sided (returned)', quantity: '2', unitPrice: '64.50' }]
      doc.discount = { mode: 'percent', value: '' }
      break
    default:
      break
  }
  return doc
}
