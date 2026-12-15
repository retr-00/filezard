// One form for ten business documents: invoice, receipt, bill, quote, purchase order,
// proforma invoice, credit note, packing slip, expense report and timesheet invoice
// (the `type` prop). Figures come from src/specs/business/documents.js and the PDF
// from src/specs/business/document-pdf.js; the preview draws that same PDF.
//
// Typing stays quick on long documents: the line rows are memoised (a keystroke
// re-renders only the line typed in), and the preview builds in its own component, so
// its progress and results do not re-render the form.
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Typography, Button, Switch, FormControlLabel, Alert } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ImageIcon from '@mui/icons-material/Image'
import { downloadData } from '../shells/common'
import {
  typeOf, newDocument, exampleDocument, emptyItem, itemFields, computeDocument, summaryRows, paymentField, documentProblems,
  documentToJson, documentFromJson, TAX_MODES, DATE_STYLES, FONTS, PAGE_SIZES, MAX_ITEMS,
} from '../../specs/business/documents.js'
import { CURRENCIES, LOCALES, currencyName, currencyCodeError, formatMoney, formatQuantity, isCurrencyCode, isPartialNumber, matchLocale, isZero } from '../../specs/business/money.js'
import { buildDocumentPdf, documentFileName, pdfMoney } from '../../specs/business/document-pdf.js'
import PdfPreview from './PdfPreview'
import {
  Section, Grid, Wide, Field, Choice, ColorField, RowActions, listOps, usePdfBuild, useUndoableReplace, useJsonFile,
  FileActions, ReplacedNotice, Warnings, BRAND,
} from './business-ui'

const NUMERIC = new Set(['number', 'hours', 'money', 'percent'])
const MAX_LOGO_FILE = 10 * 1024 * 1024
const CURRENCY_OPTIONS = CURRENCIES.map(code => ({ value: code, label: `${code} – ${currencyName(code)}` }))
const LOCALE_OPTIONS = LOCALES.map(l => ({ value: l.value, label: l.label }))
const PAGE_OPTIONS = PAGE_SIZES.map(size => ({ value: size, label: size === 'A4' ? 'A4 (210 × 297 mm)' : 'US Letter (8.5 × 11 in)' }))

const browserLocale = () => matchLocale(typeof navigator !== 'undefined' ? navigator.language : 'en-US')
const today = () => new Date()

/** Reads an image file into a PNG (or JPEG for photos) data URL no larger than 600 × 300 pixels. */
async function readLogo(file) {
  if (file.size > MAX_LOGO_FILE) throw new Error('too large')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = url
    })
    const naturalW = img.naturalWidth || 300
    const naturalH = img.naturalHeight || 150
    const scale = Math.min(1, 600 / naturalW, 300 / naturalH)
    const width = Math.max(1, Math.round(naturalW * scale))
    const height = Math.max(1, Math.round(naturalH * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    const jpeg = file.type === 'image/jpeg'
    if (jpeg) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(img, 0, 0, width, height)
    return { dataUrl: canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.9), width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function rowTemplate(fields, extraColumns) {
  const width = f => (f.main ? '3fr' : f.kind === 'date' ? '1.45fr' : f.kind === 'text' ? '1.3fr' : '1fr')
  return [...fields.map(f => `minmax(0, ${width(f)})`), ...Array(extraColumns).fill('minmax(0, 1.1fr)')].join(' ')
}

const NO_PROBLEMS = []

/** True once `on` has stayed true for `delay` ms (or was true from the start); false as soon as it is false. */
function useSettled(on, delay = 600) {
  const [settled, setSettled] = useState(on)
  useEffect(() => {
    if (!on) {
      setSettled(false)
      return undefined
    }
    const timer = setTimeout(() => setSettled(true), delay)
    return () => clearTimeout(timer)
  }, [on, delay])
  return on && settled
}

/**
 * A number box whose error waits while the text is only the start of a number ("-" before
 * "-5", "$" before "$12", "1:" before "1:30"), so typing through those states neither
 * flashes the message nor moves the form below it. Other errors ("abc") show at once.
 */
function NumberField({ hours = false, error, value, ...props }) {
  const partial = !!error && isPartialNumber(value, { hours })
  const waited = useSettled(partial)
  return <Field {...props} value={value} error={partial && !waited ? '' : error} />
}

/**
 * One line of the items list. Memoised, so it re-renders only when its own props change:
 * each is text, a number, this line's item object, the shared `fields` array or a
 * callback that takes the line's index (lines have no ids, so the index is the row id).
 * invalid: the keys of the boxes whose number cannot be used, separated by spaces.
 * extraLabel and extraValue: the read-only Amount or Backordered column ('' for none).
 */
const LineRow = memo(function LineRow({ index, last, item, fields, template, invalid, extraLabel, extraValue, onChange, onMove, onRemove }) {
  const bad = invalid ? invalid.split(' ') : []
  return (
    <Box role="listitem" sx={{ py: 1.5, borderTop: index ? '1px solid #eef0f3' : 'none' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <Typography variant="caption" fontWeight={700} color="text.secondary">Line {index + 1}</Typography>
        <RowActions index={index} last={last} name={`line ${index + 1}`} onMove={onMove} onRemove={onRemove} removeLabel="Remove line" />
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: template }, gap: 1.25, alignItems: 'start' }}>
        {fields.map(f => {
          const numeric = NUMERIC.has(f.kind)
          const Input = numeric ? NumberField : Field
          return (
            <Box key={f.key} sx={{ gridColumn: { xs: f.main || f.kind === 'text' ? '1 / -1' : 'auto', sm: 'auto' } }}>
              <Input
                {...(numeric ? { hours: f.kind === 'hours' } : {})}
                label={f.label}
                ariaLabel={`Line ${index + 1}: ${f.label}`}
                value={item[f.key]}
                onChange={v => onChange(index, f.key, v)}
                type={f.kind === 'date' ? 'date' : undefined}
                inputMode={numeric ? 'decimal' : undefined}
                placeholder={f.placeholder}
                error={bad.includes(f.key) ? (f.kind === 'percent' ? 'Use 0 to 100' : 'Not a number') : ''}
                multiline={f.main}
                rows={1}
                maxLength={f.main ? 2000 : 100}
              />
            </Box>
          )
        })}
        {extraLabel ? (
          <Box sx={{ textAlign: 'right', alignSelf: 'center', gridColumn: { xs: '1 / -1', sm: 'auto' } }}>
            <Typography variant="caption" color="text.secondary" display="block">{extraLabel}</Typography>
            <Typography variant="body2" fontWeight={700}>{extraValue}</Typography>
          </Box>
        ) : null}
      </Box>
    </Box>
  )
})

/**
 * The preview, with the PDF build in its own state: the PDF is built after typing pauses,
 * and the build's progress and result re-render this part only, not the form above it.
 */
function PreviewPanel({ doc, label, formWarnings, problems, panelRef, children }) {
  const pdf = usePdfBuild(buildDocumentPdf, doc)
  const pdfOnlyWarnings = pdf.warnings.filter(w => !formWarnings.includes(w))
  return (
    <Box ref={panelRef} sx={{ display: 'flex', flexDirection: 'column', gap: 2, scrollMarginTop: '16px' }}>
      <Typography variant="subtitle1" component="h2" fontWeight={700}>Preview</Typography>
      <Warnings list={problems} />
      {pdf.error && <Alert severity="error" variant="outlined">{pdf.error}</Alert>}
      <ReplacedNotice chars={pdf.replaced} />
      <Warnings list={pdfOnlyWarnings} />
      <PdfPreview bytes={pdf.bytes} busy={pdf.busy} label={label} />
      {children}
    </Box>
  )
}

export default function DocumentBuilderTool({ type = 'invoice' }) {
  const t = typeOf(type)
  const [doc, setDoc] = useState(() => newDocument(type, { today: today(), locale: browserLocale() }))
  const [downloading, setDownloading] = useState(false)
  const [otherCurrency, setOtherCurrency] = useState(false)
  const c = useMemo(() => computeDocument(doc), [doc])
  const problems = useMemo(() => documentProblems(c, doc), [c, doc])
  // Numbers that cannot be used or an unknown currency would give a wrong PDF.
  const blocked = !!c.error || problems.length > 0
  // The warnings wait until a problem has lasted a moment, so states passed through while
  // typing ("1:" before "1:30", "-" before "-5") do not flash them or move the form.
  const explain = useSettled(blocked)
  const shownProblems = explain ? problems : NO_PROBLEMS
  const { replace, show, element: notice } = useUndoableReplace(doc, setDoc)
  const saved = useJsonFile(text => {
    const out = documentFromJson(text, type)
    if (out.error) show(out.error)
    else replace(out.document, out.note || 'Your saved file was opened.', out.note ? 'info' : 'success')
  }, show)
  const logoInput = useRef(null)
  const previewRef = useRef(null)

  const update = patch => setDoc(d => ({ ...d, ...patch }))
  const setIn = (group, key, value) => setDoc(d => ({ ...d, [group]: { ...d[group], [key]: value } }))
  const setParty = (key, field, value) => setDoc(d => ({ ...d, parties: { ...d.parties, [key]: { ...d.parties[key], [field]: value } } }))
  const addItem = () => setDoc(d => (d.items.length >= MAX_ITEMS ? d : { ...d, items: [...d.items, emptyItem(d.type)] }))
  // The same functions on every render, so the memoised line rows can skip re-rendering.
  const setItem = useCallback((index, field, value) => setDoc(d => ({ ...d, items: listOps.patch(d.items, index, { [field]: value }) })), [])
  const moveItem = useCallback((index, step) => setDoc(d => ({ ...d, items: listOps.move(d.items, index, step) })), [])
  const removeItem = useCallback(index => setDoc(d => ({ ...d, items: d.items.length > 1 ? listOps.remove(d.items, index) : [emptyItem(d.type)] })), [])

  const money = units => formatMoney(units, { currency: c.currency, locale: c.locale })
  const rows = summaryRows(c, doc, money)
  // The PDF's standard fonts lack some currency signs (the rupee sign, for one): it then
  // prints the currency code, and the form says so instead of leaving the two to disagree.
  const sampleAmount = money(123456789)
  const pdfSampleAmount = pdfMoney(c.currency, c.locale).amount(123456789)
  const amountHelp = pdfSampleAmount === sampleAmount
    ? `Amounts look like ${sampleAmount}`
    : `Amounts look like ${sampleAmount} here and ${pdfSampleAmount} in the PDF, whose fonts do not have this currency sign`
  // itemFields() returns a new array each time; the same columns keep the same array.
  const fieldsJson = JSON.stringify(itemFields(doc))
  const fields = useMemo(() => JSON.parse(fieldsJson), [fieldsJson])
  const showAmount = c.kind === 'priced' || c.kind === 'hours'
  const showBackorder = c.kind === 'shipping'
  const extraLabel = showAmount ? 'Amount' : showBackorder ? 'Backordered' : ''
  const template = rowTemplate(fields, extraLabel ? 1 : 0)
  const payment = paymentField(type)
  const taxOn = t.tax && doc.tax.mode !== 'none'
  const currencyChoice = otherCurrency || !CURRENCIES.includes(doc.currency) ? 'other' : doc.currency

  const onLogo = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      update({ logo: await readLogo(file) })
    } catch {
      show('This image could not be read. Try a PNG or JPEG file under 10 MB.')
    }
  }

  const download = async () => {
    if (blocked) return
    setDownloading(true)
    try {
      const out = await buildDocumentPdf(doc)
      if (out.error) show(out.error)
      else downloadData(out.bytes, documentFileName(doc), 'application/pdf')
    } catch {
      show('The PDF could not be created from these details. Try removing unusual characters or the logo.')
    } finally {
      setDownloading(false)
    }
  }

  const actions = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <FileActions
        onDownload={download}
        downloading={downloading}
        downloadDisabled={blocked}
        onSave={() => downloadData(documentToJson(doc), documentFileName(doc, 'json'), 'application/json')}
        onOpen={saved.open}
        onExample={() => replace(exampleDocument(type, { today: today(), locale: doc.locale }), 'Example filled in. Replace it with your own details.')}
        onClear={() => replace(newDocument(type, { today: today(), locale: doc.locale }), 'The form was cleared.')}
        saveHint="Saves this form as a .json file on your device. Open it here later to reuse your details, or in another document type to turn a quote into an invoice."
      />
      {explain && (
        <Typography variant="caption" color="text.secondary">
          To download the PDF, first fix the problems shown under Totals.
        </Typography>
      )}
    </Box>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {actions}
        <Box>
          <Button size="small" onClick={() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} sx={{ textTransform: 'none', px: 0 }}>
            Jump to the preview
          </Button>
        </Box>
        {saved.element}
        {notice}
      </Box>

      <Section title={`${t.label} details`}>
        <Grid columns={2}>
          <Field label="Title on the document" value={doc.title} onChange={v => update({ title: v })} maxLength={120} />
          <Field label={t.numberLabel} value={doc.number} onChange={v => update({ number: v })} maxLength={60} />
          {t.fields.map(f => (
            <Field key={f.key} label={f.label} type={f.type === 'date' ? 'date' : undefined} value={doc.fields[f.key]} onChange={v => setIn('fields', f.key, v)} placeholder={f.placeholder} maxLength={300} />
          ))}
          {c.kind !== 'shipping' && (
            <Choice
              label="Currency"
              value={currencyChoice}
              options={[...CURRENCY_OPTIONS, { value: 'other', label: 'Other currency…' }]}
              onChange={v => {
                if (v === 'other') setOtherCurrency(true)
                else { setOtherCurrency(false); update({ currency: v }) }
              }}
            />
          )}
          {c.kind !== 'shipping' && currencyChoice === 'other' && (
            <Field
              label="Currency code"
              value={doc.currency}
              onChange={v => update({ currency: v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) })}
              error={currencyCodeError(doc.currency)}
              help={isCurrencyCode(doc.currency) ? currencyName(doc.currency) : undefined}
              maxLength={3}
            />
          )}
          <Choice
            label="Number and date format"
            value={doc.locale}
            options={LOCALE_OPTIONS}
            onChange={v => update({ locale: v })}
            help={c.kind === 'shipping' ? undefined : amountHelp}
          />
        </Grid>
      </Section>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 3, alignItems: 'start' }}>
        {t.parties.map((p, index) => {
          const party = doc.parties[p.key]
          const shown = !p.optional || party.enabled
          return (
            <Section
              key={p.key}
              title={index === 0 && p.label === 'From' ? 'Your details' : p.label}
              action={p.optional ? (
                <FormControlLabel control={<Switch checked={!!party.enabled} onChange={e => setParty(p.key, 'enabled', e.target.checked)} />} label={<Typography variant="body2">Include</Typography>} />
              ) : undefined}
            >
              {shown && (
                <Grid columns={1}>
                  <Field label="Name" value={party.name} onChange={v => setParty(p.key, 'name', v)} maxLength={200} />
                  <Field
                    label="Address and contact details"
                    multiline
                    rows={3}
                    value={party.details}
                    onChange={v => setParty(p.key, 'details', v)}
                    placeholder={'Street and number\nTown and postcode\nEmail, phone, tax number…'}
                    help="One item per line"
                    maxLength={1000}
                  />
                  {index === 0 && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                      {doc.logo && (
                        <Box component="img" src={doc.logo.dataUrl} alt="Your logo" sx={{ maxHeight: 48, maxWidth: 160, objectFit: 'contain', border: '1px solid #e5e7eb', borderRadius: 1, p: 0.5, bgcolor: '#fff' }} />
                      )}
                      <Button size="small" variant="outlined" startIcon={<ImageIcon />} onClick={() => logoInput.current?.click()} sx={{ textTransform: 'none' }}>
                        {doc.logo ? 'Change logo' : 'Add a logo'}
                      </Button>
                      {doc.logo && <Button size="small" color="inherit" onClick={() => update({ logo: null })} sx={{ textTransform: 'none' }}>Remove logo</Button>}
                      <input ref={logoInput} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={onLogo} />
                    </Box>
                  )}
                </Grid>
              )}
            </Section>
          )
        })}
      </Box>

      <Section
        title={c.kind === 'hours' ? 'Hours worked' : c.kind === 'expense' ? 'Expenses' : 'Items'}
        subtitle={c.kind === 'hours' ? 'Enter hours as 1.5 or 1:30. Lines without a rate use the hourly rate.' : c.kind === 'shipping' ? 'Quantities only: a packing slip shows no prices. Leave Shipped empty when everything was sent.' : 'Type numbers as 1234.50 or 1.234,50; one like 1.500 is read with the number format chosen above. Empty lines are left out.'}
      >
        {c.kind === 'hours' && (
          <Box sx={{ maxWidth: 280 }}>
            <NumberField label="Hourly rate" value={doc.hourlyRate} onChange={v => update({ hourlyRate: v })} inputMode="decimal" error={c.invalid.hourlyRate ? 'Not a number' : ''} help="Used for lines without their own rate" maxLength={30} />
          </Box>
        )}
        <Box role="list" aria-label="Lines">
          {doc.items.map((item, i) => {
            const line = c.lines[i]
            const used = line && !line.blank
            let extraValue = ''
            if (showAmount) extraValue = used && line.amount !== null ? money(line.amount) : '—'
            else if (showBackorder) extraValue = used && !isZero(line.backordered) ? formatQuantity(line.backordered, c.locale) : '—'
            return (
              <LineRow
                key={i}
                index={i}
                last={i === doc.items.length - 1}
                item={item}
                fields={fields}
                template={template}
                invalid={line ? Object.keys(line.invalid).join(' ') : ''}
                extraLabel={extraLabel}
                extraValue={extraValue}
                onChange={setItem}
                onMove={moveItem}
                onRemove={removeItem}
              />
            )
          })}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button variant="outlined" startIcon={<AddIcon />} onClick={addItem} disabled={doc.items.length >= MAX_ITEMS} sx={{ textTransform: 'none' }}>
            Add line
          </Button>
          {(c.kind === 'priced' || c.kind === 'shipping') && (
            <FormControlLabel control={<Switch checked={doc.showSku} onChange={e => update({ showSku: e.target.checked })} />} label={<Typography variant="body2">Item codes</Typography>} />
          )}
          {t.discount && c.kind !== 'expense' && (
            <FormControlLabel control={<Switch checked={doc.perItemDiscount} onChange={e => update({ perItemDiscount: e.target.checked })} />} label={<Typography variant="body2">Discount per line</Typography>} />
          )}
          {taxOn && (
            <FormControlLabel control={<Switch checked={doc.tax.perItem} onChange={e => setIn('tax', 'perItem', e.target.checked)} />} label={<Typography variant="body2">Tax rate per line</Typography>} />
          )}
          {doc.items.length >= MAX_ITEMS && <Typography variant="caption" color="text.secondary">A document can have up to {MAX_ITEMS} lines.</Typography>}
        </Box>
      </Section>

      <Section
        title="Totals"
        subtitle={c.kind === 'shipping' ? undefined : t.tax ? 'Discounts come off before tax. Every line and every tax amount is rounded to the currency’s smallest unit, halves rounded up.' : undefined}
      >
        {(t.tax || t.discount || t.extra || payment) && (
          <Grid columns={3}>
            {t.tax && <Choice label="Tax" value={doc.tax.mode} options={TAX_MODES} onChange={v => setIn('tax', 'mode', v)} />}
            {taxOn && <Field label="Tax name" value={doc.tax.label} onChange={v => setIn('tax', 'label', v)} placeholder="VAT, GST, sales tax" maxLength={40} />}
            {taxOn && (
              <NumberField
                label={doc.tax.perItem ? 'Default rate (%)' : 'Rate (%)'}
                value={doc.tax.rate}
                onChange={v => setIn('tax', 'rate', v)}
                inputMode="decimal"
                error={c.invalid.taxRate ? 'Enter a rate such as 20 or 7.25' : ''}
                help={doc.tax.mode === 'inclusive' ? 'Prices above already include it' : undefined}
                maxLength={20}
              />
            )}
            {t.discount && (
              <Choice label="Discount" value={doc.discount.mode} options={[{ value: 'percent', label: 'Percentage off' }, { value: 'amount', label: 'Amount off' }]} onChange={v => setIn('discount', 'mode', v)} />
            )}
            {t.discount && (
              <NumberField
                label={doc.discount.mode === 'percent' ? 'Discount (%)' : 'Discount amount'}
                value={doc.discount.value}
                onChange={v => setIn('discount', 'value', v)}
                inputMode="decimal"
                error={c.invalid.discount ? (doc.discount.mode === 'percent' ? 'Use 0 to 100' : 'Not a valid amount') : ''}
                maxLength={30}
              />
            )}
            {t.extra && <Field label="Extra charge name" value={doc.extra.label} onChange={v => setIn('extra', 'label', v)} placeholder={t.extra} maxLength={60} />}
            {t.extra && (
              <NumberField
                label={`${doc.extra.label.trim() || t.extra} amount`}
                value={doc.extra.amount}
                onChange={v => setIn('extra', 'amount', v)}
                inputMode="decimal"
                error={c.invalid.extra ? 'Not a number' : ''}
                help="Added after tax. To tax it, add it as a line instead."
                maxLength={30}
              />
            )}
            {payment && (
              <NumberField label={payment.label} value={doc.paid} onChange={v => update({ paid: v })} inputMode="decimal" error={c.invalid.paid ? 'Not a valid amount' : ''} help={payment.help} maxLength={30} />
            )}
          </Grid>
        )}
        {c.error ? (
          <Alert severity="error" variant="outlined">{c.error}</Alert>
        ) : (
          <Box sx={{ ml: { sm: 'auto' }, width: { xs: '100%', sm: 380 } }} aria-live="polite" aria-label="Totals">
            {rows.map((r, i) => (
              <Box key={i} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.6, borderTop: r.strong ? `2px solid ${BRAND}` : 'none' }}>
                <Typography variant="body2" fontWeight={r.strong ? 700 : 400} color={r.muted ? 'text.secondary' : 'text.primary'}>{r.label}</Typography>
                <Typography variant="body2" fontWeight={r.strong ? 700 : 500} color={r.muted ? 'text.secondary' : 'text.primary'} sx={{ textAlign: 'right', wordBreak: 'break-word' }}>{r.value}</Typography>
              </Box>
            ))}
            {c.kind === 'expense' && c.categories.length > 1 && (
              <Box sx={{ mt: 1.5 }}>
                <Typography variant="caption" fontWeight={700} color="text.secondary">By category</Typography>
                {c.categories.map(cat => (
                  <Box key={cat.name} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.25 }}>
                    <Typography variant="body2">{cat.name}</Typography>
                    <Typography variant="body2">{money(cat.total)}</Typography>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        )}
        <Warnings list={[...shownProblems, ...c.warnings]} />
      </Section>

      <Section title="Notes and signatures">
        <Grid columns={1}>
          {t.sections.map(s => (
            <Field key={s.key} label={s.label} multiline rows={2} value={doc.sections[s.key]} onChange={v => setIn('sections', s.key, v)} placeholder={s.placeholder} maxLength={5000} />
          ))}
          <Field label="Footer" value={doc.footer} onChange={v => update({ footer: v })} placeholder="e.g. company number, VAT number or website" help="Printed at the bottom of every page" maxLength={300} />
        </Grid>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography variant="body2" fontWeight={600}>Signature lines</Typography>
          {doc.signatures.length === 0 && <Typography variant="caption" color="text.secondary">None. Add one for a name and signature to be written by hand.</Typography>}
          {doc.signatures.map((label, i) => (
            <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
              <Field label={`Signature line ${i + 1}`} value={label} onChange={v => update({ signatures: listOps.set(doc.signatures, i, v) })} maxLength={80} />
              <RowActions index={i} count={doc.signatures.length} name={`signature line ${i + 1}`} onMove={(index, step) => update({ signatures: listOps.move(doc.signatures, index, step) })} onRemove={index => update({ signatures: listOps.remove(doc.signatures, index) })} />
            </Box>
          ))}
          <Box>
            <Button size="small" startIcon={<AddIcon />} disabled={doc.signatures.length >= 4} onClick={() => update({ signatures: [...doc.signatures, doc.signatures.length ? 'Signature' : (t.signatures[0] || 'Authorized signature')] })} sx={{ textTransform: 'none' }}>
              Add signature line
            </Button>
          </Box>
        </Box>
      </Section>

      <Section title="Design">
        <Grid columns={2}>
          <Choice label="Paper size" value={doc.layout.pageSize} options={PAGE_OPTIONS} onChange={v => setIn('layout', 'pageSize', v)} />
          <Choice label="Font" value={doc.layout.font} options={FONTS} onChange={v => setIn('layout', 'font', v)} />
          <ColorField label="Accent colour" value={doc.layout.accent} onChange={v => setIn('layout', 'accent', v)} />
          <Choice label="Date style" value={doc.layout.dateStyle} options={DATE_STYLES} onChange={v => setIn('layout', 'dateStyle', v)} />
        </Grid>
      </Section>

      <PreviewPanel doc={doc} label={`Preview of the ${t.label.toLowerCase()}`} formWarnings={c.warnings} problems={shownProblems} panelRef={previewRef}>
        {actions}
        <Wide>
          <Typography variant="caption" color="text.secondary">
            Nothing you type leaves your device. Save as file keeps a copy you can open here later; closing the page without saving loses your changes.
          </Typography>
        </Wide>
      </PreviewPanel>
    </Box>
  )
}
