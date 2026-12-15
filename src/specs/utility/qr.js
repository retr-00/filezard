// QR code generator (VisualTool spec) with presets for Wi-Fi and contact cards.
// The qrcode package builds the module matrix; this file builds the payloads
// (links, Wi-Fi, vCard, email, phone, SMS) and draws the SVG itself, so the
// same code runs in Node tests and in the browser.
import QRCodeModule from 'qrcode'
import { preset, formatNumber } from '../util.js'
import { codeColors } from './color-utils.js'

// qrcode is CommonJS: Node and the bundler expose it slightly differently.
const QRCode = typeof QRCodeModule?.create === 'function' ? QRCodeModule : QRCodeModule?.default

// ── Payloads ──────────────────────────────────────────────────────────────

/** Wi-Fi QR fields escape \ ; , : and " with a backslash (the format phones read). */
export function escapeWifi(value) {
  return String(value).replace(/[\\;,:"]/g, ch => `\\${ch}`)
}

export const WIFI_SECURITY = [
  { value: 'WPA', label: 'WPA / WPA2 / WPA3' },
  { value: 'WEP', label: 'WEP (old routers)' },
  { value: 'SAE', label: 'WPA3 only (SAE)' },
  { value: 'nopass', label: 'None (open network)' },
]

/**
 * WIFI:T:<type>;S:<ssid>;P:<password>;H:true;;
 * The password is left out for open networks; H:true only for hidden networks.
 */
export function wifiPayload({ ssid = '', password = '', security = 'WPA', hidden = false } = {}) {
  if (!ssid) throw new Error('Enter the network name (SSID).')
  const type = WIFI_SECURITY.some(s => s.value === security) ? security : 'WPA'
  let out = `WIFI:T:${type};S:${escapeWifi(ssid)};`
  if (type !== 'nopass') {
    if (!password) throw new Error('Enter the Wi-Fi password, or choose "None" for an open network.')
    if (type === 'WPA' || type === 'SAE') {
      const length = [...password].length
      if (length < 8) throw new Error('WPA passwords are at least 8 characters long. Check the password.')
      if (length > 63 && !/^[0-9a-f]{64}$/i.test(password)) throw new Error('WPA passwords are at most 63 characters long. Check the password.')
    }
    out += `P:${escapeWifi(password)};`
  }
  if (hidden) out += 'H:true;'
  return `${out};`
}

/** vCard 3.0 text value: backslash, comma, semicolon and line breaks are escaped. */
export function escapeVcard(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[,;]/g, ch => `\\${ch}`)
}

const oneLine = value => String(value ?? '').replace(/[\r\n]+/g, ' ').trim()
const cleanPhone = value => oneLine(value).replace(/[^0-9+()\-. *#xX]/g, '').trim()

/**
 * A vCard 3.0 contact (the version phones read most reliably), lines ending in CRLF.
 * N and FN are always present; FN falls back to the company name.
 */
export function vcardPayload(contact = {}) {
  const c = Object.fromEntries(Object.entries(contact).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]))
  const first = oneLine(c.firstName)
  const last = oneLine(c.lastName)
  const org = oneLine(c.org)
  const full = [first, last].filter(Boolean).join(' ') || org
  if (!full) throw new Error('Enter a name or a company name for the contact.')
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${escapeVcard(last)};${escapeVcard(first)};;;`, `FN:${escapeVcard(full)}`]
  if (org) lines.push(`ORG:${escapeVcard(org)}`)
  if (c.title) lines.push(`TITLE:${escapeVcard(oneLine(c.title))}`)
  if (cleanPhone(c.mobile)) lines.push(`TEL;TYPE=CELL:${cleanPhone(c.mobile)}`)
  if (cleanPhone(c.workPhone)) lines.push(`TEL;TYPE=WORK,VOICE:${cleanPhone(c.workPhone)}`)
  if (oneLine(c.email)) lines.push(`EMAIL;TYPE=INTERNET:${escapeVcard(oneLine(c.email))}`)
  if (oneLine(c.website)) lines.push(`URL:${withScheme(oneLine(c.website))}`)
  const address = [c.street, c.city, c.region, c.postcode, c.country].map(part => escapeVcard(oneLine(part)))
  if (address.some(Boolean)) lines.push(`ADR;TYPE=WORK:;;${address.join(';')}`)
  if (c.note) lines.push(`NOTE:${escapeVcard(c.note)}`)
  lines.push('END:VCARD')
  return lines.join('\r\n')
}

/** Adds https:// to a link typed without a scheme ("example.com" → "https://example.com"). */
export function withScheme(link) {
  const value = String(link ?? '').trim()
  if (!value) return ''
  return /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`
}

/** mailto: link (RFC 6068): several addresses separated by commas, subject and body percent-encoded. */
export function mailtoPayload({ to = '', subject = '', body = '' } = {}) {
  const addresses = String(to).split(/[\s,;]+/).filter(Boolean)
  if (!addresses.length) throw new Error('Enter an email address.')
  const params = []
  if (subject.trim()) params.push(`subject=${encodeURIComponent(subject.trim())}`)
  if (body.trim()) params.push(`body=${encodeURIComponent(body.replace(/\r\n|\r|\n/g, '\r\n'))}`)
  const list = addresses.map(a => encodeURIComponent(a).replace(/%40/g, '@')).join(',')
  return `mailto:${list}${params.length ? `?${params.join('&')}` : ''}`
}

/** Digits with an optional leading +, as dialers expect. */
export function dialString(number) {
  const raw = String(number ?? '').trim()
  const digits = raw.replace(/[^0-9*#]/g, '')
  if (!digits) return ''
  return (raw.startsWith('+') ? '+' : '') + digits
}

export function telPayload(number) {
  const dial = dialString(number)
  if (!dial) throw new Error('Enter a phone number.')
  return `tel:${dial}`
}

/** SMSTO:<number>:<message>, read by Android and iPhone cameras. */
export function smsPayload({ number = '', message = '' } = {}) {
  const dial = dialString(number)
  if (!dial) throw new Error('Enter the phone number to text.')
  return `SMSTO:${dial}:${message}`
}

export const QR_TYPES = [
  { value: 'url', label: 'Website link (URL)' },
  { value: 'text', label: 'Plain text' },
  { value: 'wifi', label: 'Wi-Fi network' },
  { value: 'vcard', label: 'Contact card (vCard)' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone call' },
  { value: 'sms', label: 'Text message (SMS)' },
]

/** The text that goes into the code for a set of options. */
export function payloadFor(o) {
  switch (o.type) {
    case 'url': {
      const link = withScheme(o.url)
      if (!link) throw new Error('Enter the link to open, for example https://example.com.')
      return link
    }
    case 'text':
      if (!String(o.text ?? '').trim()) throw new Error('Type the text to put in the code.')
      return String(o.text)
    case 'wifi':
      return wifiPayload({ ssid: o.ssid, password: o.password, security: o.security, hidden: o.hidden })
    case 'vcard':
      return vcardPayload(o)
    case 'email':
      return mailtoPayload({ to: o.emailTo, subject: o.emailSubject, body: o.emailBody })
    case 'phone':
      return telPayload(o.phone)
    case 'sms':
      return smsPayload({ number: o.smsNumber, message: o.smsMessage })
    default:
      throw new Error('Choose what to encode.')
  }
}

// ── Matrix and drawing ────────────────────────────────────────────────────

export const EC_LEVELS = [
  { value: 'L', label: 'Low (7% can be damaged)' },
  { value: 'M', label: 'Medium (15%)' },
  { value: 'Q', label: 'Quartile (25%)' },
  { value: 'H', label: 'High (30%)' },
]

// Bytes of text a version 40 code holds at each level (byte mode).
const CAPACITY = { L: 2953, M: 2331, Q: 1663, H: 1273 }

const byteLength = text => new TextEncoder().encode(text).length

/** QR module matrix: { size, version, dark(row, col) }. Throws a plain-words error when the text does not fit. */
export function qrMatrix(text, ecLevel = 'M') {
  const level = CAPACITY[ecLevel] ? ecLevel : 'M'
  let symbol
  try {
    symbol = QRCode.create(text, { errorCorrectionLevel: level })
  } catch (e) {
    if (/too big|amount of data/i.test(e?.message || '')) {
      throw new Error(`This is too much for one QR code (${formatNumber(byteLength(text))} bytes). At this error correction level a code holds about ${formatNumber(CAPACITY[level])} bytes; shorten the content or choose a lower level.`)
    }
    throw new Error('The QR code could not be created from this content.')
  }
  const { size, data } = symbol.modules
  return { size, version: symbol.version, ecLevel: level, dark: (row, col) => data[row * size + col] === 1 }
}

/**
 * Complete <svg> for a matrix. viewBox units are modules; width and height are whole
 * pixels per module (scale), so a PNG made from it stays sharp.
 */
export function qrSvg(matrix, { margin = 4, scale = 8, dark = '#000000', light = '#ffffff' } = {}) {
  const total = matrix.size + margin * 2
  const px = total * scale
  let path = ''
  for (let row = 0; row < matrix.size; row++) {
    let col = 0
    while (col < matrix.size) {
      if (!matrix.dark(row, col)) { col++; continue }
      const start = col
      while (col < matrix.size && matrix.dark(row, col)) col++
      path += `M${start + margin} ${row + margin}h${col - start}v1h-${col - start}z`
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="${light}"/><path fill="${dark}" d="${path}"/></svg>`
}

/** Pixels per module for a requested image size (at least 1). */
export function moduleScale(targetPx, modulesWithMargin) {
  return Math.max(1, Math.round(Number(targetPx) / modulesWithMargin) || 1)
}

// ── Spec ──────────────────────────────────────────────────────────────────

const is = type => v => v.type === type
const isWifi = is('wifi')
const isVcard = is('vcard')
const SAMPLE_PHONE = '+1 202 555 0143'

export const qrCodeGenerator = {
  options: [
    { key: 'type', label: 'What to encode', type: 'select', default: 'url', choices: QR_TYPES, wide: true },
    { key: 'url', label: 'Link', type: 'text', default: 'https://example.com', placeholder: 'https://…', wide: true, help: 'https:// is added if you leave it out.', show: is('url') },
    { key: 'text', label: 'Text', type: 'textarea', default: 'Hello! This text was turned into a QR code.', rows: 3, show: is('text') },

    { key: 'ssid', label: 'Network name (SSID)', type: 'text', default: 'Home Wi-Fi', show: isWifi },
    { key: 'security', label: 'Security', type: 'select', default: 'WPA', choices: WIFI_SECURITY, help: 'Most home routers use WPA. Pick "WPA3 only" just for routers set to WPA3 without WPA2.', show: isWifi },
    { key: 'password', label: 'Wi-Fi password', type: 'password', default: 'change-this-password', show: v => v.type === 'wifi' && v.security !== 'nopass' },
    { key: 'hidden', label: 'Hidden network (does not broadcast its name)', type: 'toggle', default: false, show: isWifi },

    { key: 'firstName', label: 'First name', type: 'text', default: 'Alex', show: isVcard },
    { key: 'lastName', label: 'Last name', type: 'text', default: 'Morgan', show: isVcard },
    { key: 'org', label: 'Company', type: 'text', default: 'Example Ltd', show: isVcard },
    { key: 'title', label: 'Job title', type: 'text', default: '', show: isVcard },
    { key: 'mobile', label: 'Mobile phone', type: 'text', default: SAMPLE_PHONE, show: isVcard },
    { key: 'workPhone', label: 'Work phone', type: 'text', default: '', show: isVcard },
    { key: 'email', label: 'Email', type: 'text', default: 'alex@example.com', show: isVcard },
    { key: 'website', label: 'Website', type: 'text', default: '', placeholder: 'https://…', show: isVcard },
    { key: 'street', label: 'Street address', type: 'text', default: '', show: isVcard },
    { key: 'city', label: 'City', type: 'text', default: '', show: isVcard },
    { key: 'region', label: 'State or region', type: 'text', default: '', show: isVcard },
    { key: 'postcode', label: 'Postcode', type: 'text', default: '', show: isVcard },
    { key: 'country', label: 'Country', type: 'text', default: '', show: isVcard },
    { key: 'note', label: 'Note', type: 'textarea', default: '', rows: 2, show: isVcard },

    { key: 'emailTo', label: 'Send to (email address)', type: 'text', default: 'hello@example.com', show: is('email') },
    { key: 'emailSubject', label: 'Subject', type: 'text', default: 'Hello', show: is('email') },
    { key: 'emailBody', label: 'Message', type: 'textarea', default: '', rows: 3, show: is('email') },

    { key: 'phone', label: 'Phone number', type: 'text', default: SAMPLE_PHONE, help: 'Include the country code, for example +44.', show: is('phone') },

    { key: 'smsNumber', label: 'Phone number', type: 'text', default: SAMPLE_PHONE, help: 'Include the country code, for example +44.', show: is('sms') },
    { key: 'smsMessage', label: 'Message', type: 'textarea', default: '', rows: 2, show: is('sms') },

    { key: 'ecLevel', label: 'Error correction', type: 'select', default: 'M', choices: EC_LEVELS, help: 'Higher levels still scan when part of the code is dirty or covered, but make it denser.' },
    { key: 'size', label: 'Image size', type: 'range', min: 128, max: 2048, step: 32, default: 512, unit: ' px', help: 'Rounded so every square is a whole number of pixels.' },
    { key: 'margin', label: 'Quiet zone (blank border)', type: 'range', min: 0, max: 10, default: 4, unit: ' squares', help: '4 is the standard. A smaller border can stop the code from scanning.' },
    { key: 'dark', label: 'Code colour', type: 'color', default: '#000000' },
    { key: 'light', label: 'Background colour', type: 'color', default: '#ffffff' },
  ],
  render(o) {
    const payload = payloadFor(o)
    const { dark, light } = codeColors(o.dark, o.light)
    const matrix = qrMatrix(payload, o.ecLevel)
    const margin = Math.max(0, Math.min(10, Math.round(Number(o.margin) || 0)))
    const total = matrix.size + margin * 2
    const scale = moduleScale(o.size, total)
    const bytes = byteLength(payload)
    const details = `${formatNumber(bytes)} byte${bytes === 1 ? '' : 's'}, ${matrix.size} × ${matrix.size} squares, ${total * scale} px`
    return {
      svg: qrSvg(matrix, { margin, scale, dark, light }),
      code: [{
        label: `Text in the code (${details})`,
        text: payload,
        ...(o.type === 'vcard' ? { filename: 'contact.vcf', type: 'text/vcard' } : {}),
      }],
    }
  },
  filename: 'qr-code',
}

export const wifiQrCode = preset(qrCodeGenerator, { fixed: { type: 'wifi' }, filename: 'wifi-qr-code' })

export const vcardQrCode = preset(qrCodeGenerator, { fixed: { type: 'vcard' }, filename: 'contact-qr-code' })
