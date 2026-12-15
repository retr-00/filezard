import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  blockedHeaders, buildFetch, readBody, describeBody, headerRows, explainFailure, statusLine, sendRequest, isLocalHost, HTTP_CLIENT_OPTIONS, MAX_RESPONSE_BYTES,
  responseFileName,
} from './dev-web-http-client.js'
import { specValues } from '../util.js'

const form = overrides => ({ ...specValues({ options: HTTP_CLIENT_OPTIONS }), method: 'GET', url: 'https://api.example.com/items', ...overrides })

test('forbidden request headers are found', () => {
  assert.deepEqual(blockedHeaders([['Cookie', 'a'], ['Accept', 'x'], ['Sec-Fetch-Mode', 'cors'], ['Proxy-Authorization', 'x'], ['HOST', 'h'], ['X-Api-Key', 'k']]), ['Cookie', 'Sec-Fetch-Mode', 'Proxy-Authorization', 'HOST'])
})

test('building the fetch call', () => {
  const get = buildFetch(form({}))
  assert.equal(get.url, 'https://api.example.com/items')
  assert.deepEqual(get.init, { method: 'GET', headers: [['Accept', 'application/json']], credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'follow' })
  assert.deepEqual(get.warnings, [])

  const post = buildFetch(form({ method: 'POST', auth: 'basic', user: 'zoë', password: 'pw', followRedirects: false }))
  assert.equal(post.init.body, '{\n  "title": "Hello",\n  "body": "Sent from my browser"\n}')
  assert.deepEqual(post.init.headers.map(h => h[0]), ['Accept', 'Content-Type', 'Authorization'])
  assert.equal(post.init.headers[2][1], `Basic ${Buffer.from('zoë:pw', 'utf8').toString('base64')}`)
  assert.equal(post.init.redirect, 'manual')

  const blocked = buildFetch(form({ headers: 'Cookie: a=1\nUser-Agent: test\nX-Key: 1' }))
  assert.deepEqual(blocked.init.headers, [['User-Agent', 'test'], ['X-Key', '1']])
  assert.match(blocked.warnings.join(' '), /do not let web pages set Cookie/)
  assert.match(blocked.warnings.join(' '), /ignore a User-Agent/)

  assert.match(buildFetch(form({ url: 'http://example.com/' })).warnings[0], /mixed content/)
  assert.deepEqual(buildFetch(form({ url: 'http://localhost:3000/' })).warnings, [])
  assert.deepEqual(buildFetch(form({ url: 'http://example.com/' }), { pageProtocol: 'http:' }).warnings, [])
  assert.match(buildFetch(form({ url: 'ftp://x' })).error, /http/)
  assert.match(buildFetch(form({ method: 'POST', body: '{bad' })).error, /JSON body is not valid/)
  assert.equal(isLocalHost('app.localhost'), true)
  assert.equal(isLocalHost('example.com'), false)
})

test('reading bodies with a size limit', async () => {
  const small = await readBody(new Response('hello'))
  assert.equal(new TextDecoder().decode(small.bytes), 'hello')
  assert.equal(small.truncated, false)
  const big = await readBody(new Response(new Uint8Array(5000)), 1000)
  assert.deepEqual([big.size, big.truncated, big.bytes.length], [1000, true, 1000])
  const empty = await readBody(new Response(null, { status: 204 }))
  assert.equal(empty.size, 0)
})

test('describing bodies', () => {
  const enc = s => new TextEncoder().encode(s)
  const json = describeBody(enc('{"id":12345678901234567890,"ok":true}'), 'application/json; charset=utf-8')
  assert.equal(json.pretty, '{\n  "id": 12345678901234567890,\n  "ok": true\n}')
  assert.equal(json.language, 'json')
  assert.equal(describeBody(enc('<p>hi</p>'), 'text/html').language, 'html')
  assert.equal(describeBody(enc('<p>hi</p>'), 'text/html').pretty, null)
  assert.equal(describeBody(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0), 'image/png').kind, 'binary')
  assert.equal(describeBody(enc('plain'), '').kind, 'text')
  assert.equal(describeBody(new Uint8Array(0), 'text/plain').kind, 'empty')
  assert.equal(describeBody(Uint8Array.of(0xff, 0xfe, 0x00, 0x41), '').kind, 'binary')
})

test('downloaded bodies are named after their type', () => {
  const enc = s => new TextEncoder().encode(s)
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0)
  assert.equal(responseFileName(describeBody(png, 'image/png'), 'image/png'), 'response.png')
  assert.equal(responseFileName(describeBody(enc('%PDF-1.7'), 'application/pdf'), 'application/pdf'), 'response.pdf')
  assert.equal(responseFileName(describeBody(png, 'application/x-unknown-thing'), 'application/x-unknown-thing'), 'response.bin')
  assert.equal(responseFileName(describeBody(enc('{"a":1}'), 'application/json; charset=utf-8'), 'application/json; charset=utf-8'), 'response.json')
  assert.equal(responseFileName(describeBody(enc('[1, 2]'), 'text/plain'), 'text/plain'), 'response.json', 'JSON sent as text/plain')
  assert.equal(responseFileName(describeBody(enc('<p>hi</p>'), 'text/html;charset=UTF-8'), 'text/html;charset=UTF-8'), 'response.html')
  assert.equal(responseFileName(describeBody(enc('<a/>'), 'text/xml'), 'text/xml'), 'response.xml')
  assert.equal(responseFileName(describeBody(enc('body{}'), 'text/css'), 'text/css'), 'response.css')
  assert.equal(responseFileName(describeBody(enc('plain'), ''), ''), 'response.txt')
})

test('headers, status line and failures', () => {
  assert.deepEqual(headerRows(new Headers({ 'X-B': '2', 'content-type': 'text/plain' })), [['content-type', 'text/plain'], ['x-b', '2']])
  assert.equal(statusLine({ status: 404, statusText: 'Not Found' }, 123.4, 2048, false), '404 Not Found · 123 ms · 2.00 KB')
  assert.match(statusLine({ status: 200, statusText: '' }, 1, MAX_RESPONSE_BYTES, true), /^200 · 1 ms · .* \(first 10\.0 MB shown\)$/)
  assert.match(explainFailure(new TypeError('Failed to fetch'), { url: 'https://api.example.com', pageOrigin: 'https://filezard.com' }), /CORS/)
  assert.doesNotMatch(explainFailure(new TypeError('Failed to fetch'), { url: 'https://filezard.com/x', pageOrigin: 'https://filezard.com' }), /CORS/)
  assert.match(explainFailure(null, { url: 'https://x.com', timedOut: true }), /in time/)
})

test('sending: a fake fetch receives the request; errors and timeouts are explained', async () => {
  const built = buildFetch(form({ method: 'POST', followRedirects: true }))
  let seen
  const fakeFetch = async (url, init) => {
    seen = { url, init }
    return new Response('{"created":true}', { status: 201, statusText: 'Created', headers: { 'content-type': 'application/json' } })
  }
  let clock = 0
  const result = await sendRequest(built, { fetchImpl: fakeFetch, now: () => (clock += 50) })
  assert.equal(seen.url, 'https://api.example.com/items')
  assert.equal(seen.init.credentials, 'omit')
  assert.ok(seen.init.signal instanceof AbortSignal)
  assert.equal(result.status, 201)
  assert.equal(result.line, '201 Created · 50 ms · 16 B')
  assert.equal(result.body.pretty, '{\n  "created": true\n}')

  const failed = await sendRequest(built, { fetchImpl: async () => { throw new TypeError('Failed to fetch') } })
  assert.equal(failed.ok, false)
  assert.match(failed.error, /could not complete the request/)

  const slow = await sendRequest(built, { timeoutMs: 20, fetchImpl: (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))) })
  assert.match(slow.error, /in time/)
})

test('the Bearer token and the Basic password are masked fields (OptionsForm shows them with PasswordField)', () => {
  const type = key => HTTP_CLIENT_OPTIONS.find(o => o.key === key).type
  assert.equal(type('token'), 'password')
  assert.equal(type('password'), 'password')
  assert.equal(type('user'), 'text')
  const bearer = buildFetch(form({ auth: 'bearer', token: 'abc123' }))
  assert.deepEqual(bearer.init.headers.at(-1), ['Authorization', 'Bearer abc123'], 'the token is sent exactly as typed')
})

test('the body help follows the body type', () => {
  const body = HTTP_CLIENT_OPTIONS.find(o => o.key === 'body')
  const choices = HTTP_CLIENT_OPTIONS.find(o => o.key === 'bodyType').choices.map(c => c.value)
  assert.deepEqual(choices, ['none', 'json', 'form', 'text'])
  assert.equal(body.help(form({ method: 'POST', bodyType: 'json' })), 'A JSON object or array.')
  assert.equal(body.help(form({ method: 'POST', bodyType: 'form' })), 'One name=value per line; values are URL-encoded for you.')
  assert.equal(body.help(form({ method: 'POST', bodyType: 'text' })), 'Sent as written, as text/plain unless you set a Content-Type header.')
  // As the form help says, name=value lines are URL-encoded.
  assert.equal(buildFetch(form({ method: 'POST', bodyType: 'form', body: 'a=1 2\nb=ü' })).init.body, 'a=1%202&b=%C3%BC')
})
