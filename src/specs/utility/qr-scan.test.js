import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeLink, splitEscaped, parseWifi, parseVcard, unescapeVcard, parseMailto, parseScan, scanSizes } from './qr-scan.js'
import { wifiPayload, vcardPayload, mailtoPayload, smsPayload } from './qr.js'

test('only http and https links are links', () => {
  assert.equal(safeLink('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(safeLink('  http://example.com '), 'http://example.com/')
  assert.equal(safeLink('HTTPS://EXAMPLE.COM'), 'https://example.com/')
  assert.equal(safeLink('javascript:alert(1)'), null)
  assert.equal(safeLink('data:text/html,<b>x</b>'), null)
  assert.equal(safeLink('example.com'), null)
  assert.equal(safeLink('https://exa mple.com'), null)
  assert.equal(safeLink('https://'), null)
})

test('escaped separators', () => {
  assert.deepEqual(splitEscaped('a\\;b;c', ';'), ['a;b', 'c'])
  assert.deepEqual(splitEscaped('x\\\\;y', ';'), ['x\\', 'y'])
  assert.deepEqual(splitEscaped('', ';'), [''])
  assert.equal(unescapeVcard('a\\nb\\, c\\; d\\\\e'), 'a\nb, c; d\\e')
})

test('Wi-Fi codes read back exactly what the generator wrote', () => {
  for (const input of [
    { ssid: 'Home', password: 'secret123', security: 'WPA', hidden: false },
    { ssid: 'My "Net";\\,:', password: 'p@ss:w;rd\\', security: 'WPA', hidden: true },
    { ssid: 'Café ☕', password: '', security: 'nopass', hidden: false },
  ]) {
    assert.deepEqual(parseWifi(wifiPayload(input)), input)
  }
  assert.deepEqual(parseWifi('WIFI:P:pw123456;S:Net;T:WPA;H:true;;'), { ssid: 'Net', password: 'pw123456', security: 'WPA', hidden: true }, 'fields in any order')
  assert.equal(parseWifi('WIFI:T:WPA;;'), null, 'no network name')
  assert.equal(parseWifi('hello'), null)
})

test('contact cards read back from the generator and from other phones', () => {
  const text = vcardPayload({
    firstName: 'Ann', lastName: 'Lee', org: 'Smith, Jones; Co', title: 'CTO', mobile: '+44 20 7946 0958', email: 'ann@example.com',
    website: 'https://example.com', street: '1 Main St', city: 'Leeds', country: 'UK', note: 'Line 1\nLine 2',
  })
  assert.deepEqual(parseVcard(text), {
    name: 'Ann Lee', org: 'Smith, Jones; Co', title: 'CTO', phones: ['+44 20 7946 0958'], emails: ['ann@example.com'],
    urls: ['https://example.com'], address: '1 Main St, Leeds, UK', note: 'Line 1\nLine 2',
  })
  const other = 'BEGIN:VCARD\r\nVERSION:2.1\r\nN:Doe;Jane\r\nTEL;CELL:+1 202 555 0143\r\nitem1.EMAIL;type=INTERNET:jane@example.org\r\nNOTE:A very long\r\n  note\r\nEND:VCARD'
  const card = parseVcard(other)
  assert.equal(card.name, 'Jane Doe', 'built from N when FN is missing')
  assert.deepEqual(card.phones, ['+1 202 555 0143'])
  assert.deepEqual(card.emails, ['jane@example.org'])
  assert.equal(card.note, 'A very long note', 'folded lines are joined')
  assert.equal(parseVcard('not a card'), null)
})

test('email links', () => {
  assert.deepEqual(parseMailto(mailtoPayload({ to: 'a@b.com', subject: 'Hi there', body: '1+1=2\nOK' })), { to: 'a@b.com', subject: 'Hi there', body: '1+1=2\r\nOK' })
  assert.deepEqual(parseMailto('mailto:x@y.z'), { to: 'x@y.z', subject: '', body: '' })
  assert.equal(parseMailto('https://x'), null)
})

test('each kind of scan is recognised', () => {
  const url = parseScan('https://example.com/menu')
  assert.deepEqual([url.kind, url.link], ['url', 'https://example.com/menu'])
  const wifi = parseScan(wifiPayload({ ssid: 'Guest', password: 'welcome123' }))
  assert.equal(wifi.kind, 'wifi')
  assert.deepEqual(wifi.fields, [{ label: 'Network name', value: 'Guest' }, { label: 'Security', value: 'WPA / WPA2 / WPA3' }, { label: 'Password', value: 'welcome123', secret: true }])
  assert.equal(wifi.link, null)
  const contact = parseScan(vcardPayload({ firstName: 'Ann', mobile: '+1 202 555 0143' }))
  assert.deepEqual(contact.fields, [{ label: 'Name', value: 'Ann' }, { label: 'Phone', value: '+1 202 555 0143' }])
  assert.equal(parseScan('mailto:a@b.com?subject=Hello').fields[1].value, 'Hello')
  assert.deepEqual(parseScan('tel:+12025550143').fields, [{ label: 'Number', value: '+12025550143' }])
  assert.deepEqual(parseScan(smsPayload({ number: '+1 202 555 0143', message: 'Hi: 50% off' })).fields, [{ label: 'Number', value: '+12025550143' }, { label: 'Message', value: 'Hi: 50% off' }])
  assert.deepEqual(parseScan('sms:+12025550143?body=Hi%20there').fields[1], { label: 'Message', value: 'Hi there' })
  assert.deepEqual(parseScan('geo:51.5007,-0.1246').fields, [{ label: 'Latitude', value: '51.5007' }, { label: 'Longitude', value: '-0.1246' }])
  assert.deepEqual(parseScan('BEGIN:VEVENT\nSUMMARY:Team lunch\nEND:VEVENT').fields, [{ label: 'Event', value: 'Team lunch' }])
  const script = parseScan('javascript:alert(1)')
  assert.deepEqual([script.kind, script.link], ['text', null])
  assert.equal(parseScan('Just some words').kind, 'text')
})

test('photo sizes to try when reading a code', () => {
  assert.deepEqual(scanSizes(4000, 3000), [{ width: 1600, height: 1200 }, { width: 1000, height: 750 }, { width: 600, height: 450 }])
  assert.deepEqual(scanSizes(800, 600), [{ width: 800, height: 600 }, { width: 600, height: 450 }])
  assert.deepEqual(scanSizes(500, 400), [{ width: 500, height: 400 }])
})
