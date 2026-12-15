// Reading the text of a scanned QR code: what kind of content it is and its
// fields, for the QR scanner. DOM-free. Scanned text is untrusted: only http(s)
// links are offered as links, and nothing here runs or fetches anything.

/** The link if the text is a single http(s) URL, otherwise null. */
export function safeLink(text) {
  const value = String(text ?? '').trim()
  if (!/^https?:\/\//i.test(value) || /\s/.test(value)) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/** Splits on separators that are not escaped with a backslash, then removes the escapes. */
export function splitEscaped(text, separator) {
  const parts = []
  let current = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      current += text[++i]
    } else if (ch === separator) {
      parts.push(current)
      current = ''
    } else current += ch
  }
  parts.push(current)
  return parts
}

/** WIFI:T:WPA;S:name;P:pass;H:true;; → { ssid, password, security, hidden }, or null. */
export function parseWifi(text) {
  if (!/^WIFI:/i.test(text)) return null
  const fields = {}
  for (const part of splitEscaped(text.slice(5), ';')) {
    const m = part.match(/^([A-Za-z]+):([\s\S]*)$/)
    if (m) fields[m[1].toUpperCase()] = m[2]
  }
  if (fields.S === undefined) return null
  return {
    ssid: fields.S,
    password: fields.P ?? '',
    security: fields.T || 'nopass',
    hidden: /^true$/i.test(fields.H || ''),
  }
}

/** vCard text value: \n, \, \; and \\ back to their characters. */
export function unescapeVcard(value) {
  return value.replace(/\\([nN,;\\])/g, (_, ch) => (ch === 'n' || ch === 'N' ? '\n' : ch))
}

/** The main fields of a vCard (2.1, 3.0 or 4.0): name, organisation, phones, emails, links, address and note. */
export function parseVcard(text) {
  if (!/^BEGIN:VCARD/i.test(text.trim())) return null
  // Unfold lines (a line break followed by a space or tab continues the line).
  const lines = text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const card = { name: '', org: '', title: '', phones: [], emails: [], urls: [], address: '', note: '' }
  let structuredName = ''
  for (const line of lines) {
    const m = line.match(/^(?:[A-Za-z0-9-]+\.)?([A-Za-z-]+)((?:;[^:]*)?):([\s\S]*)$/)
    if (!m) continue
    const key = m[1].toUpperCase()
    const value = m[3]
    if (key === 'FN') card.name = unescapeVcard(value)
    else if (key === 'N') structuredName = splitEscaped(value, ';').map(s => s.trim()).filter(Boolean).reverse().join(' ')
    else if (key === 'ORG') card.org = splitEscaped(value, ';').filter(Boolean).join(', ')
    else if (key === 'TITLE') card.title = unescapeVcard(value)
    else if (key === 'TEL') card.phones.push(value.replace(/^tel:/i, ''))
    else if (key === 'EMAIL') card.emails.push(unescapeVcard(value))
    else if (key === 'URL') card.urls.push(value)
    else if (key === 'ADR') card.address = splitEscaped(value, ';').map(s => s.trim()).filter(Boolean).join(', ')
    else if (key === 'NOTE') card.note = unescapeVcard(value)
  }
  if (!card.name) card.name = structuredName
  return card
}

const decode = text => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** mailto:to?subject=…&body=… → { to, subject, body }. */
export function parseMailto(text) {
  const m = String(text).match(/^mailto:([^?]*)(?:\?(.*))?$/i)
  if (!m) return null
  const params = new URLSearchParams((m[2] || '').replace(/\+/g, '%2B'))
  return { to: decode(m[1]), subject: params.get('subject') || '', body: params.get('body') || '' }
}

/**
 * What a scan contains: { kind, title, fields: [{ label, value, secret? }], link }.
 * link is set only for http(s) URLs.
 */
export function parseScan(text) {
  const raw = String(text ?? '')
  const trimmed = raw.trim()
  const link = safeLink(trimmed)
  if (link) return { kind: 'url', title: 'Website link', fields: [{ label: 'Address', value: link }], link }

  const wifi = parseWifi(trimmed)
  if (wifi) {
    const security = { WPA: 'WPA / WPA2 / WPA3', WEP: 'WEP', SAE: 'WPA3', nopass: 'None (open network)' }[wifi.security] || wifi.security
    const fields = [{ label: 'Network name', value: wifi.ssid }, { label: 'Security', value: security }]
    if (wifi.password) fields.push({ label: 'Password', value: wifi.password, secret: true })
    if (wifi.hidden) fields.push({ label: 'Hidden network', value: 'Yes' })
    return { kind: 'wifi', title: 'Wi-Fi network', fields, link: null }
  }

  const card = parseVcard(trimmed)
  if (card) {
    const fields = [
      ['Name', card.name], ['Company', card.org], ['Job title', card.title],
      ...card.phones.map(p => ['Phone', p]), ...card.emails.map(e => ['Email', e]), ...card.urls.map(u => ['Website', u]),
      ['Address', card.address], ['Note', card.note],
    ].filter(([, value]) => value).map(([label, value]) => ({ label, value }))
    return { kind: 'contact', title: 'Contact card', fields, link: null }
  }

  const mail = parseMailto(trimmed)
  if (mail) {
    const fields = [['To', mail.to], ['Subject', mail.subject], ['Message', mail.body]].filter(([, v]) => v).map(([label, value]) => ({ label, value }))
    return { kind: 'email', title: 'Email', fields, link: null }
  }

  const tel = trimmed.match(/^tel:(.+)$/i)
  if (tel) return { kind: 'phone', title: 'Phone number', fields: [{ label: 'Number', value: decode(tel[1]) }], link: null }

  // SMSTO:<number>:<message> is plain text; sms:<number>?body=<message> is a URI and percent-encoded.
  const smsto = trimmed.match(/^SMSTO:([^:]*):?([\s\S]*)$/i)
  const smsUri = !smsto && trimmed.match(/^sms:([^?]*)(?:\?(?:.*&)?body=([^&]*))?/i)
  if (smsto || smsUri) {
    const number = smsto ? smsto[1] : decode(smsUri[1])
    const message = smsto ? smsto[2] : decode(smsUri[2] || '')
    const fields = [{ label: 'Number', value: number }]
    if (message) fields.push({ label: 'Message', value: message })
    return { kind: 'sms', title: 'Text message', fields, link: null }
  }

  const geo = trimmed.match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i)
  if (geo) return { kind: 'location', title: 'Map location', fields: [{ label: 'Latitude', value: geo[1] }, { label: 'Longitude', value: geo[2] }], link: null }

  if (/^BEGIN:VEVENT/im.test(trimmed) || /^BEGIN:VCALENDAR/i.test(trimmed)) {
    const summary = trimmed.match(/^SUMMARY[^:]*:(.*)$/im)
    return { kind: 'event', title: 'Calendar event', fields: summary ? [{ label: 'Event', value: unescapeVcard(summary[1]) }] : [], link: null }
  }

  return { kind: 'text', title: 'Text', fields: [], link: null }
}

/**
 * Sizes to try when reading a code from a photo: the image fitted within maxSide,
 * then smaller copies (small codes in big photos are often found only after shrinking).
 */
export function scanSizes(width, height, maxSide = 1600) {
  const sizes = []
  for (const side of [maxSide, 1000, 600]) {
    const scale = Math.min(1, side / Math.max(width, height))
    const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
    if (!sizes.some(s => s.width === size.width && s.height === size.height)) sizes.push(size)
  }
  return sizes
}
