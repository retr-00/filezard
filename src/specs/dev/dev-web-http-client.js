// HTTP client helpers (DOM-free, tested in Node): turn the form into a fetch()
// call on the shared request model, explain what the browser will refuse or block,
// read the response with a size limit, and describe failures in plain words.
import { requestFromForm, METHODS, FORM_TYPE, bodyHelp } from './dev-web-request.js'
import { parseJson, printJson } from './dev-web-json.js'
import { MIME_TYPES } from './dev-web-mime.js'
import { formatBytes } from '../util.js'

export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024

// Request headers that browser code cannot set (the Fetch standard's list); the browser drops them.
const FORBIDDEN = new Set([
  'accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method', 'connection',
  'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer',
  'set-cookie', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'via',
])

/** Header names in a request that the browser will not send as written. */
export function blockedHeaders(headers) {
  return headers.map(([name]) => name).filter(name => {
    const lower = name.toLowerCase()
    return FORBIDDEN.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-')
  })
}

export const HTTP_CLIENT_OPTIONS = [
  { key: 'headers', label: 'Headers', type: 'textarea', default: 'Accept: application/json', placeholder: 'One per line, like Accept: application/json', rows: 3 },
  {
    key: 'bodyType', label: 'Body', type: 'select', default: 'json', show: v => !['GET', 'HEAD'].includes(v.method),
    choices: [{ value: 'none', label: 'No body' }, { value: 'json', label: 'JSON' }, { value: 'form', label: 'Form fields (URL-encoded)' }, { value: 'text', label: 'Plain text' }],
  },
  { key: 'body', label: 'Body content', type: 'textarea', default: '{\n  "title": "Hello",\n  "body": "Sent from my browser"\n}', rows: 5, help: bodyHelp, show: v => !['GET', 'HEAD'].includes(v.method) && v.bodyType !== 'none' },
  { key: 'auth', label: 'Authentication', type: 'select', default: 'none', choices: [{ value: 'none', label: 'None' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic (user name and password)' }] },
  { key: 'token', label: 'Bearer token', type: 'password', default: '', show: v => v.auth === 'bearer' },
  { key: 'user', label: 'User name', type: 'text', default: '', show: v => v.auth === 'basic' },
  { key: 'password', label: 'Password', type: 'password', default: '', show: v => v.auth === 'basic' },
  { key: 'timeout', label: 'Give up after', type: 'number', default: 30, min: 1, max: 300, step: 1, unit: 's' },
  { key: 'followRedirects', label: 'Follow redirects', type: 'toggle', default: true },
]

export { METHODS }

function base64Utf8(text) {
  let binary = ''
  for (const b of new TextEncoder().encode(text)) binary += String.fromCharCode(b)
  return btoa(binary)
}

/** Is this a local address, which browsers allow over http:// even from an https:// page? */
export function isLocalHost(hostname) {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1'
}

/**
 * The fetch() call for a form: { request, url, init, warnings } or { error }.
 * Cookies are never sent (credentials: 'omit') and no Referer leaves this page.
 */
export function buildFetch(values, { pageProtocol = 'https:' } = {}) {
  const { request, error } = requestFromForm({ ...values, bodyType: values.bodyType === 'multipart' ? 'none' : values.bodyType })
  if (error) return { error }
  const warnings = []
  const blocked = blockedHeaders(request.headers)
  if (blocked.length) warnings.push(`Browsers do not let web pages set ${blocked.join(', ')}; ${blocked.length === 1 ? 'it is' : 'they are'} left out or replaced.`)
  if (request.headers.some(([n]) => n.toLowerCase() === 'user-agent')) warnings.push('Some browsers ignore a User-Agent header set by a page and send their own.')
  const url = new URL(request.url)
  if (pageProtocol === 'https:' && url.protocol === 'http:' && !isLocalHost(url.hostname)) {
    warnings.push('This page is served over https, so the browser will block a request to an http:// address (mixed content). Use https:// if the server supports it.')
  }
  const headers = request.headers.filter(([n]) => !blocked.includes(n))
  if (request.auth) headers.push(['Authorization', `Basic ${base64Utf8(`${request.auth.user}:${request.auth.password ?? ''}`)}`])
  const init = {
    method: request.method,
    headers,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: values.followRedirects ? 'follow' : 'manual',
  }
  if (request.body?.type === 'text') init.body = request.body.text
  return { request, url: request.url, init, warnings }
}

/**
 * Reads a Response body up to maxBytes. Returns { bytes (Uint8Array), size, truncated }.
 * Works with any Response, in the browser or in Node.
 */
export async function readBody(response, maxBytes = MAX_RESPONSE_BYTES) {
  if (!response.body) return { bytes: new Uint8Array(0), size: 0, truncated: false }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  let truncated = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.length > maxBytes) {
      chunks.push(value.slice(0, maxBytes - size))
      size = maxBytes
      truncated = true
      await reader.cancel().catch(() => {})
      break
    }
    chunks.push(value)
    size += value.length
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return { bytes, size, truncated }
}

const TEXT_TYPE = /^(text\/|application\/([\w.+-]*\+)?(json|xml|javascript|x-www-form-urlencoded|graphql|yaml|x-ndjson)\b|image\/svg\+xml)/i

/**
 * How to show a body: { kind: 'empty' | 'text' | 'binary', text, pretty, language }.
 * JSON is re-indented (numbers kept exactly); anything else that decodes as text is shown as is.
 */
export function describeBody(bytes, contentType = '') {
  if (!bytes.length) return { kind: 'empty', text: '' }
  const looksText = TEXT_TYPE.test(contentType) || (!contentType && !bytes.slice(0, 512).some(b => b === 0))
  if (!looksText) return { kind: 'binary', text: '' }
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: !TEXT_TYPE.test(contentType) }).decode(bytes)
  } catch {
    return { kind: 'binary', text: '' }
  }
  let pretty = null
  if (/json/i.test(contentType) || /^\s*[{[]/.test(text)) {
    try { pretty = printJson(parseJson(text).tree, { indent: '  ' }) } catch { pretty = null }
  }
  return { kind: 'text', text, pretty, language: pretty ? 'json' : /html/i.test(contentType) ? 'html' : /xml/i.test(contentType) ? 'xml' : 'text' }
}

/**
 * File name for a downloaded body: response.json, response.html, response.png …
 * The extension follows the Content-Type; an unknown binary type gives response.bin.
 */
export function responseFileName(body, contentType = '') {
  if (body?.language === 'json') return 'response.json'
  const type = String(contentType).split(';')[0].trim().toLowerCase()
  const known = MIME_TYPES.find(t => t.type === type && t.extensions.length)
  if (known) return `response.${known.extensions[0]}`
  if (body?.kind === 'text') return `response.${{ html: 'html', xml: 'xml' }[body.language] || 'txt'}`
  return 'response.bin'
}

/** Response headers the page can see, sorted. CORS hides all but a few unless the server exposes more. */
export function headerRows(headers) {
  const rows = []
  headers.forEach((value, name) => rows.push([name, value]))
  return rows.sort((a, b) => (a[0] < b[0] ? -1 : 1))
}

/** A plain explanation of a failed fetch. */
export function explainFailure(error, { url, timedOut = false, pageOrigin = '' } = {}) {
  if (timedOut) return 'No answer arrived in time, so the request was stopped. Raise "Give up after" if the server is slow.'
  if (error?.name === 'AbortError') return 'The request was cancelled.'
  let target = null
  try { target = new URL(url) } catch { /* handled below */ }
  if (!target) return 'The URL is not valid.'
  const crossOrigin = pageOrigin && target.origin !== pageOrigin
  return [
    'The browser could not complete the request or would not show its response.',
    crossOrigin ? 'Most often the server does not allow requests from other websites (CORS): it must answer with an Access-Control-Allow-Origin header that permits this page. That is a rule browsers enforce; the same request usually works from a terminal (copy it as cURL).' : '',
    'Other causes: the address is wrong or offline, its certificate is not trusted, or an ad blocker stopped it.',
  ].filter(Boolean).join(' ')
}

/** "200 OK · 123 ms · 4.2 KB" */
export function statusLine(response, ms, size, truncated) {
  const text = response.statusText ? ` ${response.statusText}` : ''
  return `${response.status}${text} · ${Math.round(ms)} ms · ${formatBytes(size)}${truncated ? ` (first ${formatBytes(MAX_RESPONSE_BYTES)} shown)` : ''}`
}

/** Runs the request with a timeout. `fetchImpl` is injectable for tests. */
export async function sendRequest(built, { fetchImpl = globalThis.fetch, timeoutMs = 30000, now = () => Date.now() } = {}) {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
  const started = now()
  try {
    const response = await fetchImpl(built.url, { ...built.init, signal: controller.signal })
    const body = await readBody(response)
    const elapsed = now() - started
    const contentType = response.headers.get('content-type') || ''
    return {
      ok: true,
      status: response.status,
      opaqueRedirect: response.type === 'opaqueredirect',
      line: statusLine(response, elapsed, body.size, body.truncated),
      headers: headerRows(response.headers),
      contentType,
      bytes: body.bytes,
      truncated: body.truncated,
      body: describeBody(body.bytes, contentType),
    }
  } catch (error) {
    return { ok: false, error: explainFailure(error, { url: built.url, timedOut, pageOrigin: globalThis.location?.origin || '' }) }
  } finally {
    clearTimeout(timer)
  }
}

export { FORM_TYPE }
