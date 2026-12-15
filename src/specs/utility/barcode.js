// Barcode generator (VisualTool spec) with EAN-13 and UPC-A presets.
// Values are checked here first (digits, lengths, GS1 check digits), then JsBarcode
// turns them into bar patterns through its object renderer (no DOM needed), and
// this file draws the SVG, so the same code runs in Node tests and the browser.
import JsBarcodeModule from 'jsbarcode'
import { preset } from '../util.js'
import { codeColors, escapeXml } from './color-utils.js'

// jsbarcode is CommonJS: Node and the bundler expose it slightly differently.
const JsBarcode = typeof JsBarcodeModule === 'function' ? JsBarcodeModule : JsBarcodeModule?.default

// ── Check digits ──────────────────────────────────────────────────────────

/**
 * GS1 mod-10 check digit for EAN-8, EAN-13, UPC-A and ITF-14: weights 3 and 1
 * alternate from the rightmost digit of the number without its check digit.
 */
export function gs1CheckDigit(digits) {
  if (!/^\d+$/.test(digits)) throw new Error('Only digits have a check digit.')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const d = digits.charCodeAt(digits.length - 1 - i) - 48
    sum += i % 2 === 0 ? d * 3 : d
  }
  return (10 - (sum % 10)) % 10
}

/**
 * UPC-E to UPC-A: the 6 middle digits expand by the rule of their last digit.
 * Returns the 11 digits before the check digit.
 */
export function expandUpcE(middle, numberSystem = '0') {
  if (!/^\d{6}$/.test(middle)) throw new Error('UPC-E has 6 middle digits.')
  const [x1, x2, x3, x4, x5, d] = middle
  let body
  if (d <= '2') body = `${x1}${x2}${d}0000${x3}${x4}${x5}`
  else if (d === '3') body = `${x1}${x2}${x3}00000${x4}${x5}`
  else if (d === '4') body = `${x1}${x2}${x3}${x4}00000${x5}`
  else body = `${x1}${x2}${x3}${x4}${x5}0000${d}`
  return numberSystem + body
}

// GS1 numbers that can be typed with or without their check digit.
const GS1 = {
  EAN13: { name: 'EAN-13', length: 13 },
  EAN8: { name: 'EAN-8', length: 8 },
  UPC: { name: 'UPC-A', length: 12 },
  ITF14: { name: 'ITF-14', length: 14 },
}

/** Digits from a number typed with spaces or hyphens ("590 1234-12345"). */
const digitsOf = raw => String(raw ?? '').replace(/[\s-]/g, '')

/**
 * Validates a GS1 number and adds its check digit when it was left out.
 * Returns { value, check, added }.
 */
export function completeGs1(format, raw) {
  const { name, length } = GS1[format]
  const digits = digitsOf(raw)
  if (!digits) throw new Error(`Enter the ${length - 1} digits of the ${name} number.`)
  if (!/^\d+$/.test(digits)) throw new Error(`${name} numbers contain only digits.`)
  if (digits.length === length - 1) {
    const check = gs1CheckDigit(digits)
    return { value: digits + check, check, added: true }
  }
  if (digits.length === length) {
    const check = gs1CheckDigit(digits.slice(0, -1))
    const given = Number(digits[length - 1])
    if (given !== check) {
      throw new Error(`The last digit of this ${name} number should be ${check}, not ${given}. Check the number, or enter only the first ${length - 1} digits to have the check digit added.`)
    }
    return { value: digits, check, added: false }
  }
  throw new Error(`${name} needs ${length - 1} digits (the check digit is added) or all ${length}. You entered ${digits.length}.`)
}

/** UPC-E: 6 digits (number system 0 is assumed) or 8 digits with number system 0 or 1 and the check digit. */
export function completeUpcE(raw) {
  const digits = digitsOf(raw)
  if (!/^\d+$/.test(digits)) throw new Error('UPC-E numbers contain only digits.')
  if (digits.length === 6) {
    const check = gs1CheckDigit(expandUpcE(digits, '0'))
    return { value: digits, full: `0${digits}${check}`, check, added: true }
  }
  if (digits.length === 8) {
    if (digits[0] !== '0' && digits[0] !== '1') throw new Error('UPC-E numbers start with 0 or 1 (the number system).')
    const check = gs1CheckDigit(expandUpcE(digits.slice(1, 7), digits[0]))
    const given = Number(digits[7])
    if (given !== check) throw new Error(`The last digit of this UPC-E number should be ${check}, not ${given}.`)
    return { value: digits, full: digits, check, added: false }
  }
  throw new Error(`UPC-E needs 6 digits, or 8 digits including the number system and check digit. You entered ${digits.length}.`)
}

// ── Formats ───────────────────────────────────────────────────────────────

export const BARCODE_FORMATS = [
  { value: 'CODE128', label: 'Code 128 (any text)', field: 'Text to encode', example: 'FZ-2026-0001', help: 'Letters, digits, spaces and symbols from the basic Latin alphabet.' },
  { value: 'CODE39', label: 'Code 39', field: 'Text to encode', example: 'ABC-1234', help: 'Capital letters A–Z, digits, spaces and - . $ / + %' },
  { value: 'EAN13', label: 'EAN-13 (shop products)', field: 'EAN-13 number', example: '590123412345', help: '12 digits and the check digit is added, or all 13 to have it checked.' },
  { value: 'EAN8', label: 'EAN-8 (small packs)', field: 'EAN-8 number', example: '9638507', help: '7 digits and the check digit is added, or all 8 to have it checked.' },
  { value: 'UPC', label: 'UPC-A (shop products, US and Canada)', field: 'UPC-A number', example: '03600029145', help: '11 digits and the check digit is added, or all 12 to have it checked.' },
  { value: 'UPCE', label: 'UPC-E (short UPC)', field: 'UPC-E number', example: '123456', help: '6 digits, or 8 starting with the number system (0 or 1) and ending with the check digit.' },
  { value: 'ITF14', label: 'ITF-14 (shipping cartons)', field: 'ITF-14 number', example: '1540014128876', help: '13 digits and the check digit is added, or all 14 to have it checked.' },
  { value: 'ITF', label: 'Interleaved 2 of 5', field: 'Digits', example: '12345670', help: 'An even number of digits.' },
  { value: 'codabar', label: 'Codabar', field: 'Value', example: 'A40156B', help: 'Digits and - $ : / . + ; you may start and end with one of the letters A–D.' },
]

const FORMAT_BY_VALUE = Object.fromEntries(BARCODE_FORMATS.map(f => [f.value, f]))

/**
 * Checks a value for a format. Returns { value, display, check?, added? } where
 * value is what JsBarcode encodes and display is the full human-readable number.
 */
export function prepareBarcode(format, raw) {
  const text = String(raw ?? '')
  switch (format) {
    case 'EAN13': case 'EAN8': case 'UPC': case 'ITF14': {
      const out = completeGs1(format, text)
      return { ...out, display: out.value }
    }
    case 'UPCE': {
      const out = completeUpcE(text)
      return { value: out.value, display: out.full, check: out.check, added: out.added }
    }
    case 'CODE128':
      if (!text) throw new Error('Enter the text to encode.')
      if (!/^[\x20-\x7E]+$/.test(text)) throw new Error('Code 128 holds only basic Latin letters, digits, spaces and symbols (no accents, emoji or line breaks).')
      return { value: text, display: text }
    case 'CODE39':
      if (!text) throw new Error('Enter the text to encode.')
      if (!/^[0-9A-Z\-. $/+%]+$/.test(text)) throw new Error('Code 39 holds only capital letters A–Z, digits, spaces and - . $ / + %. Use Code 128 for lowercase letters and other symbols.')
      return { value: text, display: text }
    case 'ITF': {
      const digits = digitsOf(text)
      if (!digits) throw new Error('Enter the digits to encode.')
      if (!/^\d+$/.test(digits)) throw new Error('Interleaved 2 of 5 holds only digits.')
      if (digits.length % 2) throw new Error('Interleaved 2 of 5 needs an even number of digits. Add a leading 0.')
      return { value: digits, display: digits }
    }
    case 'codabar': {
      const value = text.trim().replace(/^[a-d]|[a-d]$/g, ch => ch.toUpperCase())
      if (!value) throw new Error('Enter the value to encode.')
      if (!/^([A-D][0-9\-$:/.+]+[A-D]|[0-9\-$:/.+]+)$/.test(value)) {
        throw new Error('Codabar holds digits and - $ : / . +, optionally wrapped in one start and one end letter from A to D.')
      }
      return { value, display: value.replace(/^[A-D]|[A-D]$/g, '') }
    }
    default:
      throw new Error('Choose a barcode type.')
  }
}

/** Bar patterns from JsBarcode: [{ data: '1010…', text, options }]. */
export function encodeBarcode(format, value, { width = 2, height = 100, displayValue = true, fontSize = 18, textMargin = 2 } = {}) {
  const target = {}
  let valid = true
  JsBarcode(target, value, { format, width, height, displayValue, fontSize, textMargin, margin: 0, valid: ok => { valid = ok } })
  if (!valid || !Array.isArray(target.encodings)) throw new Error('This value cannot be encoded in the chosen barcode type.')
  return target.encodings
}

/** Width of text in a monospace font (about 0.6 em per character). */
export const textWidth = (text, fontSize) => Math.ceil(String(text).length * fontSize * 0.6)

/**
 * Lays out the bar patterns and returns a complete <svg>. Text under the bars is
 * centred under its group, or aligned left/right where JsBarcode asks (EAN and UPC edge digits).
 */
export function barcodeSvg(encodings, { width = 2, height = 100, displayValue = true, textMargin = 2, margin = 20, lineColor = '#000000', background = '#ffffff', font = 'monospace' } = {}) {
  let x = margin
  let maxHeight = 0
  let bars = ''
  let texts = ''
  for (const enc of encodings) {
    const eo = enc.options || {}
    const barHeight = eo.height ?? height
    const fontSize = eo.fontSize ?? 18
    const align = eo.textAlign || 'center'
    const label = displayValue && enc.text ? enc.text : ''
    const labelWidth = label ? textWidth(label, fontSize) : 0
    const barsWidth = enc.data.length * width
    const groupWidth = Math.max(labelWidth, barsWidth)
    const pad = labelWidth > barsWidth ? (align === 'center' ? Math.floor((labelWidth - barsWidth) / 2) : align === 'right' ? labelWidth - barsWidth : 0) : 0
    for (let i = 0; i < enc.data.length;) {
      if (enc.data[i] !== '1') { i++; continue }
      const start = i
      while (i < enc.data.length && enc.data[i] === '1') i++
      bars += `<rect x="${x + pad + start * width}" y="${margin}" width="${(i - start) * width}" height="${barHeight}"/>`
    }
    if (label) {
      const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
      const tx = align === 'left' ? x : align === 'right' ? x + groupWidth : x + groupWidth / 2
      const ty = margin + height + textMargin + fontSize
      texts += `<text x="${tx}" y="${ty}" font-size="${fontSize}" text-anchor="${anchor}">${escapeXml(label)}</text>`
    }
    maxHeight = Math.max(maxHeight, barHeight, label ? height + textMargin + fontSize : 0)
    x += groupWidth
  }
  const totalWidth = Math.ceil(x + margin)
  const totalHeight = Math.ceil(maxHeight + margin * 2)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}">` +
    `<rect width="${totalWidth}" height="${totalHeight}" fill="${background}"/>` +
    `<g fill="${lineColor}" shape-rendering="crispEdges">${bars}</g>` +
    (texts ? `<g fill="${lineColor}" font-family="${font}">${texts}</g>` : '') +
    '</svg>'
}

// ── Spec ──────────────────────────────────────────────────────────────────

export const valueKey = format => `value_${format}`

export const barcodeGenerator = {
  options: [
    { key: 'format', label: 'Barcode type', type: 'select', default: 'CODE128', choices: BARCODE_FORMATS.map(({ value, label }) => ({ value, label })), wide: true },
    ...BARCODE_FORMATS.map(f => ({
      key: valueKey(f.value), label: f.field, type: 'text', default: f.example, help: f.help, wide: true, show: v => v.format === f.value,
    })),
    { key: 'barWidth', label: 'Bar width', type: 'range', min: 1, max: 6, default: 2, unit: ' px', help: 'Width of the thinnest bar. Use 2 or more for printing.' },
    { key: 'height', label: 'Bar height', type: 'range', min: 20, max: 300, step: 5, default: 100, unit: ' px' },
    // 11 gives EAN-13 the 11-module left quiet zone GS1 asks for even with the number hidden
    // (the printed first digit adds 12 more); it covers UPC-A (9) and the 10 of the other types.
    { key: 'quiet', label: 'Blank margin', type: 'range', min: 0, max: 20, default: 11, unit: ' bar widths', help: 'Scanners need a clear margin on both sides: at least 11 for EAN-13 and 10 for most other types.' },
    { key: 'showText', label: 'Show the number under the bars', type: 'toggle', default: true },
    { key: 'fontSize', label: 'Text size', type: 'range', min: 8, max: 36, default: 18, unit: ' px', show: v => v.showText },
    { key: 'lineColor', label: 'Bar colour', type: 'color', default: '#000000' },
    { key: 'background', label: 'Background colour', type: 'color', default: '#ffffff' },
  ],
  render(o) {
    const format = FORMAT_BY_VALUE[o.format] ? o.format : 'CODE128'
    const prepared = prepareBarcode(format, o[valueKey(format)])
    const { dark, light } = codeColors(o.lineColor, o.background, { what: 'bar' })
    const width = Math.max(1, Math.min(6, Math.round(Number(o.barWidth) || 2)))
    const height = Math.max(20, Math.min(300, Math.round(Number(o.height) || 100)))
    const fontSize = Math.max(8, Math.min(36, Math.round(Number(o.fontSize) || 18)))
    const quiet = Math.max(0, Math.min(20, Math.round(Number(o.quiet) || 0)))
    const displayValue = !!o.showText
    const encodings = encodeBarcode(format, prepared.value, { width, height, displayValue, fontSize })
    const svg = barcodeSvg(encodings, { width, height, displayValue, margin: quiet * width, lineColor: dark, background: light })
    const label = prepared.check === undefined
      ? 'Encoded value'
      : `Full number (check digit ${prepared.check} ${prepared.added ? 'added' : 'checked'})`
    return { svg, code: [{ label, text: prepared.display }] }
  },
  filename: 'barcode',
}

export const ean13Barcode = preset(barcodeGenerator, { fixed: { format: 'EAN13' }, filename: 'ean-13-barcode' })

export const upcaBarcode = preset(barcodeGenerator, { fixed: { format: 'UPC' }, filename: 'upc-a-barcode' })
