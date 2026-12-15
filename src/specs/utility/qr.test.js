import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  escapeWifi, wifiPayload, escapeVcard, vcardPayload, withScheme, mailtoPayload, telPayload, smsPayload, dialString,
  payloadFor, qrMatrix, qrSvg, moduleScale,
  qrCodeGenerator, wifiQrCode, vcardQrCode,
} from './qr.js'
import { specValues, visibleOptions } from '../util.js'
import { readBack } from './qr-testing.js'

test('Wi-Fi fields escape backslash, semicolon, comma, colon and double quote', () => {
  assert.equal(escapeWifi('plain'), 'plain')
  assert.equal(escapeWifi('a\\b;c,d:e"f'), String.raw`a\\b\;c\,d\:e\"f`)
  assert.equal(escapeWifi('ends with \\'), String.raw`ends with \\`)
})

test('Wi-Fi payloads follow WIFI:T:…;S:…;P:…;;', () => {
  assert.equal(wifiPayload({ ssid: 'Home', password: 'secret123' }), 'WIFI:T:WPA;S:Home;P:secret123;;')
  assert.equal(wifiPayload({ ssid: 'Home', password: 'secret123', hidden: true }), 'WIFI:T:WPA;S:Home;P:secret123;H:true;;')
  assert.equal(wifiPayload({ ssid: 'Cafe', security: 'nopass', password: 'ignored' }), 'WIFI:T:nopass;S:Cafe;;')
  assert.equal(wifiPayload({ ssid: 'Old', security: 'WEP', password: 'abcde' }), 'WIFI:T:WEP;S:Old;P:abcde;;', 'WEP keys are not length-checked')
  assert.equal(wifiPayload({ ssid: 'New', security: 'SAE', password: 'longenough' }), 'WIFI:T:SAE;S:New;P:longenough;;')
  assert.equal(
    wifiPayload({ ssid: 'My "Net";\\,:', password: 'p@ss:w;rd\\' }),
    String.raw`WIFI:T:WPA;S:My \"Net\"\;\\\,\:;P:p@ss\:w\;rd\\;;`,
  )
  assert.throws(() => wifiPayload({ ssid: '', password: 'secret123' }), /network name/)
  assert.throws(() => wifiPayload({ ssid: 'Home', password: '' }), /password/)
  assert.throws(() => wifiPayload({ ssid: 'Home', password: 'short' }), /at least 8/)
  assert.throws(() => wifiPayload({ ssid: 'Home', password: 'x'.repeat(64) }), /at most 63/)
  assert.equal(wifiPayload({ ssid: 'Hex', password: 'a'.repeat(64) }), `WIFI:T:WPA;S:Hex;P:${'a'.repeat(64)};;`, '64 hex digits is a raw key')
})

test('a scanner reads Wi-Fi payloads with special characters back exactly', () => {
  for (const [ssid, password] of [['My "Net";\\,:', 'p@ss:w;rd\\'], ['Café ☕ 5G', 'naïve-pässword'], ['a;b', 'trailing\\\\']]) {
    const payload = wifiPayload({ ssid, password })
    assert.equal(readBack(qrMatrix(payload)), payload)
  }
})

test('vCard 3.0: N and FN present, CRLF line ends, values escaped', () => {
  const card = vcardPayload({
    firstName: 'Ann', lastName: 'Lee', org: 'Smith, Jones; Co', title: 'Head of R&D', mobile: '+44 (20) 7946-0958 x12',
    email: 'ann@example.com', website: 'example.com', street: '1 Main St', city: 'Leeds', postcode: 'LS1 1AA', country: 'UK',
    note: 'Line 1\nLine 2 \\ end',
  })
  assert.equal(card, [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:Lee;Ann;;;',
    'FN:Ann Lee',
    'ORG:Smith\\, Jones\\; Co',
    'TITLE:Head of R&D',
    'TEL;TYPE=CELL:+44 (20) 7946-0958 x12',
    'EMAIL;TYPE=INTERNET:ann@example.com',
    'URL:https://example.com',
    'ADR;TYPE=WORK:;;1 Main St;Leeds;;LS1 1AA;UK',
    'NOTE:Line 1\\nLine 2 \\\\ end',
    'END:VCARD',
  ].join('\r\n'))
  assert.equal(card.split('\r\n').length, 12)
  assert.ok(!/[^\r]\n/.test(card), 'every line break is CRLF')
})

test('vCard edge cases', () => {
  assert.equal(escapeVcard('a\\b,c;d\r\ne'), 'a\\\\b\\,c\\;d\\ne')
  const companyOnly = vcardPayload({ org: 'Acme' })
  assert.ok(companyOnly.includes('\r\nN:;;;;\r\n'))
  assert.ok(companyOnly.includes('\r\nFN:Acme\r\n'))
  assert.throws(() => vcardPayload({ email: 'x@example.com' }), /name/)
  const unicode = vcardPayload({ firstName: 'José', lastName: '山田' })
  assert.ok(unicode.includes('N:山田;José;;;'))
  assert.equal(readBack(qrMatrix(unicode)), unicode, 'UTF-8 survives a scan')
})

test('links, email, phone and SMS payloads', () => {
  assert.equal(withScheme('example.com/path?q=1'), 'https://example.com/path?q=1')
  assert.equal(withScheme('  http://example.com '), 'http://example.com')
  assert.equal(withScheme('mailto:a@b.com'), 'mailto:a@b.com')
  assert.equal(withScheme(''), '')
  assert.equal(mailtoPayload({ to: 'a@b.com', subject: 'Hi there', body: 'Line 1\nLine 2' }), 'mailto:a@b.com?subject=Hi%20there&body=Line%201%0D%0ALine%202')
  assert.equal(mailtoPayload({ to: 'a@b.com, c@d.org' }), 'mailto:a@b.com,c@d.org')
  assert.equal(mailtoPayload({ to: 'a@b.com', subject: 'Q&A = fun?' }), 'mailto:a@b.com?subject=Q%26A%20%3D%20fun%3F')
  assert.throws(() => mailtoPayload({ to: ' ' }), /email address/)
  assert.equal(dialString('+1 (202) 555-0143'), '+12025550143')
  assert.equal(dialString('020 7946 0958'), '02079460958')
  assert.equal(telPayload('+1 (202) 555-0143'), 'tel:+12025550143')
  assert.throws(() => telPayload('call me'), /phone number/)
  assert.equal(smsPayload({ number: '+44 7700 900123', message: 'Hi: see you at 5' }), 'SMSTO:+447700900123:Hi: see you at 5')
  assert.equal(payloadFor({ type: 'text', text: '  keep spacing  ' }), '  keep spacing  ')
  assert.throws(() => payloadFor({ type: 'text', text: '   ' }), /Type the text/)
  assert.throws(() => payloadFor({ type: 'url', url: '' }), /Enter the link/)
})

test('matrix size, version and capacity', () => {
  const small = qrMatrix('hello', 'M')
  assert.equal(small.version, 1)
  assert.equal(small.size, 21)
  // Finder pattern: the top-left 7×7 square has a dark border and a light ring.
  assert.equal(small.dark(0, 0), true)
  assert.equal(small.dark(1, 1), false)
  assert.equal(small.dark(3, 3), true)
  assert.equal(qrMatrix('x'.repeat(2331), 'M').version, 40)
  assert.throws(() => qrMatrix('x'.repeat(2332), 'M'), /too much for one QR code \(2,332 bytes\).*2,331/)
  assert.throws(() => qrMatrix('x'.repeat(1300), 'H'), /1,273/)
  assert.equal(qrMatrix('x'.repeat(1300), 'L').version > 1, true)
})

test('SVG drawing: runs of dark modules become one path segment', () => {
  const matrix = { size: 3, dark: (r, c) => (r === 0 && c < 2) || (r === 2 && c === 2) }
  assert.equal(
    qrSvg(matrix, { margin: 1, scale: 10, dark: '#112233', light: '#ffffff' }),
    '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50" viewBox="0 0 5 5" shape-rendering="crispEdges">' +
    '<rect width="5" height="5" fill="#ffffff"/><path fill="#112233" d="M1 1h2v1h-2zM3 3h1v1h-1z"/></svg>',
  )
  assert.equal(moduleScale(512, 37), 14)
  assert.equal(moduleScale(10, 37), 1)
})

test('the generator renders its defaults and the encoded text', () => {
  const out = qrCodeGenerator.render(specValues(qrCodeGenerator))
  assert.match(out.svg, /^<svg [^>]*width="528" height="528" viewBox="0 0 33 33"/)
  assert.equal(out.code[0].text, 'https://example.com')
  assert.match(out.code[0].label, /19 bytes, 25 × 25 squares, 528 px/)
  const big = qrCodeGenerator.render(specValues(qrCodeGenerator, { size: 2048, margin: 0 }))
  assert.match(big.svg, /width="2050"/, '25 modules × 82 px')
  assert.throws(() => qrCodeGenerator.render(specValues(qrCodeGenerator, { dark: '#eeeeee' })), /too close/)
})

test('Wi-Fi and contact presets fix the type and render their defaults', () => {
  assert.equal(wifiQrCode.options.some(o => o.key === 'type'), false)
  const wifiKeys = visibleOptions(wifiQrCode).map(o => o.key)
  assert.deepEqual(wifiKeys.slice(0, 4), ['ssid', 'security', 'password', 'hidden'])
  assert.ok(!wifiKeys.includes('firstName'))
  assert.equal(visibleOptions(wifiQrCode, specValues(wifiQrCode, { security: 'nopass' })).some(o => o.key === 'password'), false)
  assert.equal(wifiQrCode.render(specValues(wifiQrCode)).code[0].text, 'WIFI:T:WPA;S:Home Wi-Fi;P:change-this-password;;')

  const contact = vcardQrCode.render(specValues(vcardQrCode))
  assert.equal(contact.code[0].filename, 'contact.vcf')
  assert.equal(contact.code[0].type, 'text/vcard')
  assert.match(contact.code[0].text, /^BEGIN:VCARD\r\nVERSION:3\.0\r\nN:Morgan;Alex;;;\r\nFN:Alex Morgan\r\n/)
  assert.equal(readBack(qrMatrix(contact.code[0].text)), contact.code[0].text)
  assert.equal(vcardQrCode.filename, 'contact-qr-code')
  const url = qrCodeGenerator.render(specValues(qrCodeGenerator)).code[0]
  assert.equal(url.filename, undefined, 'only the contact card is offered as a file')
  assert.equal(url.type, undefined)
})

test('the Wi-Fi password is a masked field and keeps its value', () => {
  const password = qrCodeGenerator.options.find(o => o.key === 'password')
  assert.equal(password.type, 'password')
  assert.equal(password.default, 'change-this-password')
  assert.equal(wifiQrCode.options.find(o => o.key === 'password').type, 'password')
  assert.equal(qrCodeGenerator.options.find(o => o.key === 'ssid').type, 'text', 'the network name is not secret')
})
