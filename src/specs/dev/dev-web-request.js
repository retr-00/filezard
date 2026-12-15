// One HTTP request model shared by the cURL converter, the cURL / fetch() /
// Axios / HTTPie generators and the HTTP client.
//
// request = {
//   method: 'GET',
//   url: 'https://api.example.com/items?x=1',     // as written
//   headers: [['Content-Type', 'application/json'], …],  // in order; duplicates allowed
//   body: null
//       | { type: 'text', text }                    // JSON, form-encoded or any other text
//       | { type: 'multipart', parts: [{ name, value } | { name, file, contentType? }] },
//   auth: null | { user, password },               // HTTP Basic; password null = not given
//   followRedirects: false, insecure: false, compressed: false,
//   timeout: null | seconds,
// }
// A body's content type lives in headers. curl's implied Content-Type for -d
// (application/x-www-form-urlencoded) and --json is added to headers when parsing.
import { preset } from '../util.js'
import { shellWords, cmdWords, looksLikeCmd, shellQuote, ShellError } from './dev-web-shell.js'
import { parseJson } from './dev-web-json.js'
import { decodeComponent, readPairLines } from './dev-web-url.js'

export class RequestError extends Error {}

export const FORM_TYPE = 'application/x-www-form-urlencoded'

export function emptyRequest() {
  return { method: 'GET', url: '', headers: [], body: null, auth: null, followRedirects: false, insecure: false, compressed: false, timeout: null }
}

export const headerValue = (request, name) => {
  const lower = name.toLowerCase()
  const found = request.headers.filter(([n]) => n.toLowerCase() === lower)
  return found.length ? found[found.length - 1][1] : null
}
const hasHeader = (request, name) => headerValue(request, name) !== null
const withoutHeader = (headers, name) => headers.filter(([n]) => n.toLowerCase() !== name.toLowerCase())

export const isJsonType = type => /^application\/(?:[\w.+-]+\+)?json\b/i.test(type || '') || /\+json\b/i.test(type || '')

/** The JSON value of a text body, when its content type is JSON and it parses safely as numbers go. */
export function jsonBodyValue(request) {
  if (request.body?.type !== 'text' || !isJsonType(headerValue(request, 'Content-Type'))) return undefined
  let parsed
  try { parsed = parseJson(request.body.text) } catch { return undefined }
  // Keep the text as it is if JavaScript would change a number (big IDs, long decimals).
  let unsafe = false
  const walk = node => {
    if (node.type === 'number') {
      const digits = node.raw.replace(/^-/, '').replace(/[eE].*$/, '').replace('.', '').replace(/^0+/, '')
      if (digits.length > 15) unsafe = true
    } else if (node.type === 'object') node.members.forEach(m => walk(m.value))
    else if (node.type === 'array') node.items.forEach(walk)
  }
  walk(parsed.tree)
  return unsafe ? undefined : JSON.parse(request.body.text)
}

/** name=value pairs of a form-encoded text body, or null when it is not one. */
export function formBodyPairs(request) {
  if (request.body?.type !== 'text') return null
  const type = headerValue(request, 'Content-Type')
  if (type !== null && !type.toLowerCase().startsWith(FORM_TYPE)) return null
  const text = request.body.text
  if (!text || /[\s]/.test(text.replace(/\+/g, ''))) return null
  const pairs = []
  for (const part of text.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const name = decodeComponent(eq === -1 ? part : part.slice(0, eq))
    const value = decodeComponent(eq === -1 ? '' : part.slice(eq + 1))
    if (name === null || value === null || eq === -1) return null
    pairs.push([name, value])
  }
  return pairs.length ? pairs : null
}

// ── cURL parser ─────────────────────────────────────────────────────────

const CURL_OPTIONS = {
  request: { short: 'X', arg: true },
  header: { short: 'H', arg: true },
  data: { short: 'd', arg: true },
  'data-ascii': { arg: true },
  'data-binary': { arg: true },
  'data-raw': { arg: true },
  'data-urlencode': { arg: true },
  json: { arg: true },
  form: { short: 'F', arg: true },
  'form-string': { arg: true },
  user: { short: 'u', arg: true },
  'user-agent': { short: 'A', arg: true },
  referer: { short: 'e', arg: true },
  cookie: { short: 'b', arg: true },
  range: { short: 'r', arg: true },
  location: { short: 'L' },
  'location-trusted': {},
  insecure: { short: 'k' },
  compressed: {},
  head: { short: 'I' },
  get: { short: 'G' },
  url: { arg: true },
  'max-time': { short: 'm', arg: true },
  'oauth2-bearer': { arg: true },
  'upload-file': { short: 'T', arg: true },
  globoff: { short: 'g' },
  basic: {},
  digest: { unsupported: 'Digest authentication' },
  ntlm: { unsupported: 'NTLM authentication' },
  negotiate: { unsupported: 'Negotiate (Kerberos) authentication' },
  anyauth: { unsupported: '--anyauth' },
  proxy: { short: 'x', arg: true, unsupported: 'A proxy (--proxy)' },
  cacert: { arg: true, unsupported: 'A custom CA certificate (--cacert)' },
  cert: { short: 'E', arg: true, unsupported: 'A client certificate (--cert)' },
  key: { arg: true, unsupported: 'A client key (--key)' },
  resolve: { arg: true, unsupported: '--resolve' },
  'connect-to': { arg: true, unsupported: '--connect-to' },
  // Options that change how curl prints or saves the result, not the request itself.
  output: { short: 'o', arg: true, ignore: true },
  'remote-name': { short: 'O', ignore: true },
  'cookie-jar': { short: 'c', arg: true, ignore: true },
  'write-out': { short: 'w', arg: true, ignore: true },
  'connect-timeout': { arg: true, ignore: true },
  retry: { arg: true, ignore: true },
  'retry-delay': { arg: true, ignore: true },
  'max-redirs': { arg: true, ignore: true },
  'limit-rate': { arg: true, ignore: true },
  interface: { arg: true, ignore: true },
  'trace-ascii': { arg: true, ignore: true },
  trace: { arg: true, ignore: true },
  silent: { short: 's', ignore: true },
  'show-error': { short: 'S', ignore: true },
  verbose: { short: 'v', ignore: true },
  include: { short: 'i', ignore: true },
  fail: { short: 'f', ignore: true },
  'fail-with-body': { ignore: true },
  'no-buffer': { short: 'N', ignore: true },
  'progress-bar': { short: '#', ignore: true },
  'no-progress-meter': { ignore: true },
  http1_0: { short: '0', ignore: true },
  'http1.0': { ignore: true },
  'http1.1': { ignore: true },
  http2: { ignore: true },
  'http2-prior-knowledge': { ignore: true },
  http3: { ignore: true },
  'http3-only': { ignore: true },
  ipv4: { short: '4', ignore: true },
  ipv6: { short: '6', ignore: true },
  'tlsv1.2': { ignore: true },
  'tlsv1.3': { ignore: true },
  'ssl-reqd': { ignore: true },
  'path-as-is': { ignore: true },
  raw: { ignore: true },
  'no-keepalive': { ignore: true },
  'tcp-nodelay': { ignore: true },
}
const SHORT_OPTIONS = Object.fromEntries(Object.entries(CURL_OPTIONS).filter(([, o]) => o.short).map(([name, o]) => [o.short, name]))

/** What curl's --data-urlencode sends for one argument. */
function curlUrlencode(arg, warn) {
  const encode = s => encodeURIComponent(s).replace(/[!'()*]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
  const eq = arg.indexOf('=')
  const at = arg.indexOf('@')
  if (at !== -1 && (eq === -1 || at < eq)) {
    warn(`--data-urlencode reads the file "${arg.slice(at + 1)}"; its contents are shown as a placeholder.`)
    const name = arg.slice(0, at)
    return `${name ? `${name}=` : ''}${encode(`<contents of ${arg.slice(at + 1)}>`)}`
  }
  if (eq === -1) return encode(arg)
  const name = arg.slice(0, eq)
  return `${name ? `${name}=` : ''}${encode(arg.slice(eq + 1))}`
}

function readQuoted(text, i) {
  let out = ''
  let j = i + 1
  for (; j < text.length; j++) {
    if (text[j] === '\\' && (text[j + 1] === '"' || text[j + 1] === '\\')) { out += text[j + 1]; j++; continue }
    if (text[j] === '"') return { value: out, end: j + 1 }
    out += text[j]
  }
  return { value: out, end: j }
}

/** One -F argument: name=value, name=@file, name=<file, with ;type= and ;filename= options. */
function parseFormArg(arg, literal, warn) {
  const eq = arg.indexOf('=')
  if (eq <= 0) {
    warn(`Ignored the form field "${arg}": it needs name=value.`)
    return null
  }
  const name = arg.slice(0, eq)
  let rest = arg.slice(eq + 1)
  if (literal) return { name, value: rest }
  const kind = rest[0] === '@' ? 'file' : rest[0] === '<' ? 'contents' : 'text'
  if (kind !== 'text') rest = rest.slice(1)
  let value
  let tail
  if (rest[0] === '"') {
    const q = readQuoted(rest, 0)
    value = q.value
    tail = rest.slice(q.end)
  } else {
    const m = kind === 'text' ? /;(?=\s*(?:type|filename|headers|encoder)=)/i.exec(rest) : /;/.exec(rest)
    value = m ? rest.slice(0, m.index) : rest
    tail = m ? rest.slice(m.index) : ''
  }
  const params = {}
  for (const m of tail.matchAll(/;\s*(type|filename|headers|encoder)=("(?:[^"\\]|\\.)*"|[^;]*)/gi)) {
    params[m[1].toLowerCase()] = m[2].startsWith('"') ? readQuoted(m[2], 0).value : m[2]
  }
  if (kind === 'file') {
    const part = { name, file: params.filename || value }
    if (params.type) part.contentType = params.type
    return part
  }
  if (kind === 'contents') {
    warn(`The form field "${name}" takes its value from the file "${value}"; it is shown as a placeholder.`)
    return { name, value: `<contents of ${value}>` }
  }
  return params.type ? { name, value, contentType: params.type } : { name, value }
}

/**
 * Reads a curl command (bash/zsh, PowerShell with curl.exe, or Windows cmd).
 * Returns { request, warnings }. Throws RequestError.
 */
export function parseCurl(command) {
  const text = command.trim()
  if (!text) throw new RequestError('Paste a curl command.')
  if (/\b(Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b/i.test(text) || /\s-Uri\s/i.test(text)) {
    throw new RequestError('This is a PowerShell Invoke-WebRequest command, not curl. In PowerShell, run curl.exe to use real curl.')
  }
  let parsed
  try {
    parsed = looksLikeCmd(text) ? cmdWords(text) : shellWords(text)
  } catch (e) {
    throw new RequestError(e instanceof ShellError ? e.message : String(e))
  }
  const { words, notes } = parsed
  const warnings = []
  const warn = message => { if (!warnings.includes(message)) warnings.push(message) }
  if (notes.includes('variables')) warn('The command uses shell variables (like $TOKEN or %TOKEN%); they are kept as written.')
  if (notes.includes('substitution')) warn('The command uses command substitution ($(…) or backticks); it is kept as written.')
  if (notes.includes('stopped')) warn('Only the curl command was read: anything after an unquoted |, ;, &, > or < was ignored. Put URLs that contain & in quotes.')

  // Anything before curl (a "$" prompt, sudo, time) is skipped.
  const start = words.findIndex(w => /(^|[\\/])curl(\.exe)?$/i.test(w))
  if (start === -1) throw new RequestError('Paste a command that starts with curl.')

  const request = emptyRequest()
  const urls = []
  const data = []
  let explicitMethod = null
  let head = false
  let getMode = false
  let upload = null
  let globoff = false
  const parts = []

  const handle = (name, value) => {
    const option = CURL_OPTIONS[name]
    if (option.unsupported) { warn(`${option.unsupported} cannot be converted and was left out.`); return }
    if (option.ignore) return
    switch (name) {
      case 'request': explicitMethod = value.toUpperCase(); break
      case 'header': {
        if (value.startsWith('@')) { warn(`Headers read from the file "${value.slice(1)}" were left out.`); break }
        const colon = value.indexOf(':')
        const semi = value.indexOf(';')
        if (colon > 0 && (semi === -1 || colon < semi)) {
          const headerName = value.slice(0, colon).trim()
          const headerValueText = value.slice(colon + 1).trim()
          if (!headerValueText) { request.headers = withoutHeader(request.headers, headerName); break } // "Name:" removes a header in curl
          request.headers.push([headerName, headerValueText])
        } else if (semi > 0 && value.slice(semi + 1).trim() === '') {
          request.headers.push([value.slice(0, semi).trim(), ''])
        } else warn(`Ignored the header "${value}": headers look like "Name: value".`)
        break
      }
      case 'data':
      case 'data-ascii':
      case 'data-binary':
        if (value.startsWith('@')) {
          warn(`${name === 'data-binary' ? '--data-binary' : '-d'} reads the file "${value.slice(1)}"; its contents are shown as a placeholder.`)
          data.push({ kind: 'form', text: `<contents of ${value.slice(1)}>` })
        } else data.push({ kind: 'form', text: value })
        break
      case 'data-raw': data.push({ kind: 'form', text: value }); break
      case 'data-urlencode': data.push({ kind: 'form', text: curlUrlencode(value, warn) }); break
      case 'json':
        if (value.startsWith('@')) {
          warn(`--json reads the file "${value.slice(1)}"; its contents are shown as a placeholder.`)
          data.push({ kind: 'json', text: `<contents of ${value.slice(1)}>` })
        } else data.push({ kind: 'json', text: value })
        break
      case 'form':
      case 'form-string': {
        const part = parseFormArg(value, name === 'form-string', warn)
        if (part) parts.push(part)
        break
      }
      case 'user': {
        const colon = value.indexOf(':')
        request.auth = colon === -1 ? { user: value, password: null } : { user: value.slice(0, colon), password: value.slice(colon + 1) }
        if (colon === -1) warn('No password was given with -u, so curl would ask for one; the code has none.')
        break
      }
      case 'user-agent': request.headers.push(['User-Agent', value]); break
      case 'referer': request.headers.push(['Referer', value.replace(/;auto$/, '')]); break
      case 'range': request.headers.push(['Range', `bytes=${value}`]); break
      case 'cookie':
        if (value.includes('=')) request.headers.push(['Cookie', value])
        else warn(`Cookies read from the file "${value}" were left out.`)
        break
      case 'location': case 'location-trusted': request.followRedirects = true; break
      case 'insecure': request.insecure = true; break
      case 'compressed': request.compressed = true; break
      case 'head': head = true; break
      case 'get': getMode = true; break
      case 'url': urls.push(value); break
      case 'max-time': {
        const seconds = Number(value)
        if (Number.isFinite(seconds) && seconds > 0) request.timeout = seconds
        break
      }
      case 'oauth2-bearer': request.headers.push(['Authorization', `Bearer ${value}`]); break
      case 'upload-file': upload = value; break
      case 'globoff': globoff = true; break
      case 'basic': break
      default:
    }
  }

  const args = words.slice(start + 1)
  for (let k = 0; k < args.length; k++) {
    const arg = args[k]
    if (arg.startsWith('--') && arg.length > 2) {
      const eq = arg.indexOf('=')
      let name = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).toLowerCase()
      if (!CURL_OPTIONS[name] && name.startsWith('no-') && CURL_OPTIONS[name.slice(3)] && !CURL_OPTIONS[name.slice(3)].arg) continue
      if (!CURL_OPTIONS[name]) { warn(`Ignored the unknown option ${arg.split('=')[0]}.`); continue }
      const option = CURL_OPTIONS[name]
      let value
      if (option.arg) {
        if (eq !== -1) value = arg.slice(eq + 1)
        else if (k + 1 < args.length) value = args[++k]
        else throw new RequestError(`The option ${arg} needs a value after it.`)
      }
      handle(name, value)
    } else if (arg.startsWith('-') && arg.length > 1) {
      for (let p = 1; p < arg.length; p++) {
        const name = SHORT_OPTIONS[arg[p]]
        if (!name) { warn(`Ignored the unknown option -${arg[p]}.`); continue }
        if (CURL_OPTIONS[name].arg) {
          let value = arg.slice(p + 1)
          if (!value) {
            if (k + 1 >= args.length) throw new RequestError(`The option -${arg[p]} needs a value after it.`)
            value = args[++k]
          }
          handle(name, value)
          break
        }
        handle(name)
      }
    } else urls.push(arg)
  }

  if (!urls.length) throw new RequestError('The command has no URL.')
  if (urls.length > 1) warn(`The command has ${urls.length} URLs; only the first is used.`)
  let url = urls[0]
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    url = `http://${url}`
    warn('The URL has no scheme; curl uses http:// then, so the code does too.')
  }
  if (!globoff && /[[\]{}]/.test(url)) warn('curl reads [ ] and { } in a URL as patterns for several requests; add -g (--globoff) to send them as written.')

  const joined = data.length ? data.map(d => d.text).join(data.every(d => d.kind === 'json') ? '' : '&') : null
  if (getMode && joined !== null) {
    url += (url.includes('?') ? '&' : '?') + joined
  } else if (joined !== null) {
    request.body = { type: 'text', text: joined }
    if (!hasHeader(request, 'Content-Type')) request.headers.push(['Content-Type', data.some(d => d.kind === 'json') ? 'application/json' : FORM_TYPE])
    if (data.some(d => d.kind === 'json') && !hasHeader(request, 'Accept')) request.headers.push(['Accept', 'application/json'])
  }
  if (parts.length) {
    if (request.body) warn('The command mixes -d and -F; only the -F form fields were used.')
    request.body = { type: 'multipart', parts }
    request.headers = request.headers.filter(([n, v]) => !(n.toLowerCase() === 'content-type' && /^multipart\/form-data/i.test(v)))
  }
  if (upload) {
    warn(`-T uploads the file "${upload}"; its contents are shown as a placeholder.`)
    if (!request.body) request.body = { type: 'text', text: `<contents of ${upload}>` }
  }
  try { new URL(url) } catch { throw new RequestError(`"${url}" is not a valid URL.`) }
  request.url = url
  request.method = explicitMethod || (head ? 'HEAD' : getMode ? 'GET' : request.body ? (upload && !data.length && !parts.length ? 'PUT' : 'POST') : 'GET')
  return { request, warnings }
}

// ── Code generators ─────────────────────────────────────────────────────

/** A JavaScript string literal in single quotes. */
export function jsString(text) {
  return `'${text.replace(/[\\'\n\r\t\u2028\u2029\u0000-\u001f\u007f]/g, ch => {
    switch (ch) {
      case '\\': return '\\\\'
      case "'": return "\\'"
      case '\n': return '\\n'
      case '\r': return '\\r'
      case '\t': return '\\t'
      default: return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
    }
  })}'`
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/
const RESERVED = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'let', 'static', 'enum', 'await', 'implements', 'package', 'protected', 'interface', 'private', 'public'])
const jsKey = key => (IDENTIFIER.test(key) && !RESERVED.has(key) ? key : jsString(key))

/** A JSON value as a JavaScript literal, indented. */
export function jsLiteral(value, indent = '') {
  if (value === null) return 'null'
  if (typeof value === 'string') return jsString(value)
  if (typeof value !== 'object') return JSON.stringify(value)
  const inner = `${indent}  `
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    return `[\n${value.map(v => `${inner}${jsLiteral(v, inner)},`).join('\n')}\n${indent}]`
  }
  const keys = Object.keys(value)
  if (!keys.length) return '{}'
  return `{\n${keys.map(k => `${inner}${jsKey(k)}: ${jsLiteral(value[k], inner)},`).join('\n')}\n${indent}}`
}

function base64Utf8(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

// btoa() reads characters as Latin-1, so it is only used for plain ASCII; curl sends UTF-8.
function authHeaderExpression(auth) {
  const pair = `${auth.user}:${auth.password ?? ''}`
  return /^[ -~]*$/.test(pair) ? `'Basic ' + btoa(${jsString(pair)})` : jsString(`Basic ${base64Utf8(pair)}`)
}

function fileVariable(part, used) {
  const words = part.name.replace(/[^A-Za-z0-9]+(.)?/g, (m, c) => (c ? c.toUpperCase() : '')).replace(/^[^A-Za-z_$]+/, '') || 'upload'
  const base = `${words.charAt(0).toLowerCase()}${words.slice(1)}File`
  let name = base
  for (let k = 2; used.has(name); k++) name = `${base}${k}`
  used.add(name)
  return name
}

function formDataLines(parts) {
  const used = new Set()
  const lines = ['const form = new FormData()']
  for (const part of parts) {
    if (part.file !== undefined) {
      const variable = fileVariable(part, used)
      lines.push(`// ${variable}: the File to send as ${jsString(part.file)}, for example input.files[0] from an <input type="file">`)
      lines.push(`form.append(${jsString(part.name)}, ${variable}, ${jsString(part.file)})`)
    } else if (part.contentType) {
      lines.push(`form.append(${jsString(part.name)}, new Blob([${jsString(part.value)}], { type: ${jsString(part.contentType)} }))`)
    } else lines.push(`form.append(${jsString(part.name)}, ${jsString(part.value)})`)
  }
  return lines
}

function headersLiteral(headers, extra = []) {
  const all = [...headers, ...extra]
  const names = all.map(([n]) => n.toLowerCase())
  if (new Set(names).size !== names.length) {
    // Repeated names cannot be keys of one object: use [name, value] pairs.
    return `[\n${all.map(([n, v]) => `    [${jsString(n)}, ${typeof v === 'string' ? jsString(v) : v.code}],`).join('\n')}\n  ]`
  }
  return `{\n${all.map(([n, v]) => `    ${jsKey(n)}: ${typeof v === 'string' ? jsString(v) : v.code},`).join('\n')}\n  }`
}

const responseReader = request => (/json/i.test(headerValue(request, 'Accept') || '') || isJsonType(headerValue(request, 'Content-Type')) ? 'json' : 'text')

/** fetch() code for a request. */
export function generateFetch(request) {
  const lines = []
  const options = []
  let headers = request.headers
  const extra = []
  if (request.auth && !hasHeader(request, 'Authorization')) extra.push(['Authorization', { code: authHeaderExpression(request.auth) }])
  if (request.method !== 'GET') options.push(`  method: ${jsString(request.method)},`)
  let body = null
  if (request.body?.type === 'multipart') {
    lines.push(...formDataLines(request.body.parts), '')
    headers = withoutHeader(headers, 'Content-Type')
    body = 'form'
  } else if (request.body?.type === 'text') {
    const json = jsonBodyValue(request)
    body = json !== undefined ? `JSON.stringify(${jsLiteral(json, '  ')})` : jsString(request.body.text)
  }
  if (headers.length || extra.length) options.push(`  headers: ${headersLiteral(headers, extra)},`)
  if (body) options.push(`  body: ${body},`)
  if (request.timeout) options.push(`  signal: AbortSignal.timeout(${Math.round(request.timeout * 1000)}),`)
  if (request.insecure) lines.push('// curl -k turned off certificate checks; fetch() always checks them.')
  lines.push(options.length ? `const response = await fetch(${jsString(request.url)}, {\n${options.join('\n')}\n})` : `const response = await fetch(${jsString(request.url)})`)
  lines.push('', `const data = await response.${responseReader(request)}()`, 'console.log(response.status, data)')
  return lines.join('\n')
}

/** Axios code for a request. */
export function generateAxios(request) {
  const lines = ["import axios from 'axios'", '']
  const config = [`  method: ${jsString(request.method.toLowerCase())},`, `  url: ${jsString(request.url)},`]
  let headers = request.headers
  let data = null
  if (request.body?.type === 'multipart') {
    lines.push(...formDataLines(request.body.parts), '')
    headers = withoutHeader(headers, 'Content-Type')
    data = 'form'
  } else if (request.body?.type === 'text') {
    const json = jsonBodyValue(request)
    data = json !== undefined ? jsLiteral(json, '  ') : jsString(request.body.text)
  }
  if (headers.length) config.push(`  headers: ${headersLiteral(headers)},`)
  if (data) config.push(`  data: ${data},`)
  if (request.auth && !hasHeader(request, 'Authorization')) config.push(`  auth: { username: ${jsString(request.auth.user)}, password: ${jsString(request.auth.password ?? '')} },`)
  if (request.timeout) config.push(`  timeout: ${Math.round(request.timeout * 1000)},`)
  if (request.insecure) lines.push('// curl -k turned off certificate checks. In Node.js that needs an https.Agent with rejectUnauthorized: false; browsers always check.')
  lines.push(`const response = await axios({\n${config.join('\n')}\n})`, '', 'console.log(response.status, response.data)')
  return lines.join('\n')
}

const continuation = ' \\\n  '

/** A curl command for a request (POSIX shell quoting); multiline puts one option per line. */
export function generateCurl(request, { multiline = true } = {}) {
  const hasBody = Boolean(request.body)
  let first = 'curl'
  if (request.method === 'HEAD' && !hasBody) first += ' -I'
  else if (!(request.method === 'GET' && !hasBody) && !(request.method === 'POST' && hasBody)) first += ` -X ${shellQuote(request.method)}`
  first += ` ${shellQuote(request.url)}`
  const options = []
  let headers = request.headers
  // -d / --data-raw implies this Content-Type, and our parser adds it last: leave it out then.
  const last = headers[headers.length - 1]
  if (request.body?.type === 'text' && last && last[0].toLowerCase() === 'content-type' && last[1] === FORM_TYPE && !headers.slice(0, -1).some(([n]) => n.toLowerCase() === 'content-type')) headers = headers.slice(0, -1)
  for (const [name, value] of headers) options.push(`-H ${shellQuote(value === '' ? `${name};` : `${name}: ${value}`)}`)
  if (request.auth) options.push(`-u ${shellQuote(request.auth.password === null ? request.auth.user : `${request.auth.user}:${request.auth.password}`)}`)
  if (request.body?.type === 'text') options.push(`--data-raw ${shellQuote(request.body.text)}`)
  if (request.body?.type === 'multipart') {
    for (const part of request.body.parts) {
      if (part.file !== undefined) {
        const file = /[;,"]/.test(part.file) ? `"${part.file.replace(/["\\]/g, '\\$&')}"` : part.file
        options.push(`-F ${shellQuote(`${part.name}=@${file}${part.contentType ? `;type=${part.contentType}` : ''}`)}`)
      } else if (part.contentType) {
        options.push(`-F ${shellQuote(`${part.name}="${part.value.replace(/["\\]/g, '\\$&')}";type=${part.contentType}`)}`)
      } else if (/^[@<]|;|"/.test(part.value)) {
        options.push(`--form-string ${shellQuote(`${part.name}=${part.value}`)}`)
      } else options.push(`-F ${shellQuote(`${part.name}=${part.value}`)}`)
    }
  }
  if (request.followRedirects) options.push('-L')
  if (request.insecure) options.push('-k')
  if (request.compressed) options.push('--compressed')
  if (request.timeout) options.push(`-m ${request.timeout}`)
  if (/[[\]{}]/.test(request.url)) options.push('-g')
  return [first, ...options].join(multiline ? continuation : ' ')
}

/** Escapes a name for an HTTPie request item (separators and HTTPie 3's nested-JSON brackets need a backslash). */
const httpieName = name => name.replace(/[\\:=@;[\]]/g, '\\$&')
/**
 * A value right after its separator must not extend it: "=" + "@x" would read as "=@"
 * (embed the file x), "=" + "=x" as "==" (a query parameter) and ":" + "=x" as ":=" (raw JSON).
 */
const httpieValue = (separator, value) => {
  const risky = separator === ':' ? /^=/ : separator === '=' ? /^[=@]/ : /^@/
  return risky.test(value) ? `\\${value}` : value
}

/** An HTTPie command for a request. Returns { command, notes }. */
export function generateHttpie(request) {
  const flags = []
  const items = []
  const notes = []
  let headers = request.headers
  const type = headerValue(request, 'Content-Type')
  if (request.body?.type === 'multipart') {
    flags.push('--multipart')
    headers = withoutHeader(headers, 'Content-Type')
    for (const part of request.body.parts) {
      if (part.file !== undefined) items.push(`${httpieName(part.name)}@${part.file}${part.contentType ? `;type=${part.contentType}` : ''}`)
      else items.push(`${httpieName(part.name)}=${httpieValue('=', part.value)}`)
    }
  } else if (request.body?.type === 'text') {
    const json = jsonBodyValue(request)
    const pairs = json === undefined ? formBodyPairs(request) : null
    if (json !== undefined && json !== null && typeof json === 'object' && !Array.isArray(json) && Object.keys(json).length) {
      for (const [key, value] of Object.entries(json)) items.push(typeof value === 'string' ? `${httpieName(key)}=${httpieValue('=', value)}` : `${httpieName(key)}:=${JSON.stringify(value)}`)
      if (/^application\/json$/i.test(type || '')) headers = withoutHeader(headers, 'Content-Type')
    } else if (pairs && (type === null || type.toLowerCase() === FORM_TYPE)) {
      flags.push('--form')
      headers = withoutHeader(headers, 'Content-Type')
      for (const [name, value] of pairs) items.push(`${httpieName(name)}=${httpieValue('=', value)}`)
    } else {
      flags.push(`--raw ${shellQuote(request.body.text)}`)
      notes.push('--raw needs HTTPie 3.0 or newer.')
    }
  }
  if (request.auth) flags.push(`-a ${shellQuote(request.auth.password === null ? request.auth.user : `${request.auth.user}:${request.auth.password}`)}`)
  if (request.followRedirects) flags.push('--follow')
  if (request.insecure) flags.push('--verify=no')
  if (request.timeout) flags.push(`--timeout=${request.timeout}`)
  const headerItems = headers.map(([name, value]) => (value === '' ? `${httpieName(name)};` : `${httpieName(name)}:${httpieValue(':', value)}`))
  // HTTPie picks GET without data and POST with it; say the method whenever that would differ.
  const implied = items.length || request.body ? 'POST' : 'GET'
  const method = request.method !== implied || request.body ? [request.method] : []
  const words = ['http', ...flags, ...method, shellQuote(request.url), ...headerItems.map(shellQuote), ...items.map(shellQuote)]
  return { command: words.join(' '), notes }
}

export const TARGETS = [
  { value: 'fetch', label: 'JavaScript fetch()' },
  { value: 'axios', label: 'JavaScript Axios' },
  { value: 'httpie', label: 'HTTPie' },
  { value: 'curl', label: 'cURL (tidied)' },
]

/** Code for a request in one of TARGETS. Returns { code, notes, language }. */
export function generateCode(request, target, { multiline = true } = {}) {
  switch (target) {
    case 'fetch': return { code: generateFetch(request), notes: [], filename: 'request.js' }
    case 'axios': return { code: generateAxios(request), notes: [], filename: 'request.js' }
    case 'httpie': { const { command, notes } = generateHttpie(request); return { code: command, notes, filename: 'request.sh' } }
    case 'curl': return { code: generateCurl(request, { multiline }), notes: [], filename: 'request.sh' }
    default: throw new RequestError(`Unknown target "${target}".`)
  }
}

// ── Form → request (the generator pages) ───────────────────────────────

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

/** "Name: value" lines into header pairs. Returns { headers, problems }. */
export function parseHeaderLines(text) {
  const headers = []
  const problems = []
  for (const raw of (text || '').split(/\r\n|\r|\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const colon = line.indexOf(':')
    if (colon <= 0) { problems.push(`"${line}" is not a header: write Name: value.`); continue }
    const name = line.slice(0, colon).trim()
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) { problems.push(`"${name}" is not a valid header name.`); continue }
    headers.push([name, line.slice(colon + 1).trim()])
  }
  return { headers, problems }
}

/** Builds a request from the generator form. Returns { request } or { error }. */
export function requestFromForm(v) {
  const request = emptyRequest()
  request.method = METHODS.includes(v.method) ? v.method : 'GET'
  const url = (v.url || '').trim()
  if (!url) return { error: 'Enter the URL to call.' }
  if (!/^https?:\/\//i.test(url)) return { error: 'The URL must start with http:// or https://.' }
  try { new URL(url) } catch { return { error: `"${url}" is not a valid URL.` } }
  request.url = url
  const { headers, problems } = parseHeaderLines(v.headers)
  if (problems.length) return { error: problems[0] }
  request.headers = headers
  if (v.auth === 'bearer') {
    if (!v.token?.trim()) return { error: 'Enter the bearer token.' }
    request.headers.push(['Authorization', `Bearer ${v.token.trim()}`])
  } else if (v.auth === 'basic') {
    if (!v.user) return { error: 'Enter the user name for Basic authentication.' }
    request.auth = { user: v.user, password: v.password ?? '' }
  }
  const bodyAllowed = !['GET', 'HEAD'].includes(request.method)
  const body = v.body ?? ''
  if (bodyAllowed && v.bodyType && v.bodyType !== 'none' && body.trim()) {
    const setType = type => { if (!hasHeader(request, 'Content-Type')) request.headers.push(['Content-Type', type]) }
    if (v.bodyType === 'json') {
      try { parseJson(body) } catch (e) { return { error: `The JSON body is not valid: ${e.message}` } }
      setType('application/json')
      request.body = { type: 'text', text: body }
    } else if (v.bodyType === 'form') {
      const pairs = readPairLines(body)
      request.body = { type: 'text', text: pairs.map(p => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`).join('&') }
      setType(FORM_TYPE)
    } else if (v.bodyType === 'multipart') {
      const parts = readPairLines(body).map(p => (p.value.startsWith('@') ? { name: p.key, file: p.value.slice(1) } : { name: p.key, value: p.value }))
      if (!parts.length) return { error: 'Add form fields as name=value lines (name=@photo.jpg for a file).' }
      request.body = { type: 'multipart', parts }
      request.headers = withoutHeader(request.headers, 'Content-Type')
    } else {
      setType('text/plain')
      request.body = { type: 'text', text: body }
    }
  }
  request.followRedirects = Boolean(v.followRedirects)
  request.insecure = Boolean(v.insecure)
  request.compressed = Boolean(v.compressed)
  const timeout = Number(v.timeout)
  request.timeout = v.timeout !== '' && Number.isFinite(timeout) && timeout > 0 ? timeout : null
  return { request }
}

// ── Specs ───────────────────────────────────────────────────────────────

/** Rows describing a request, for the table under the code. */
export function requestSummary(request) {
  const rows = [['Method', request.method], ['URL', request.url]]
  for (const [name, value] of request.headers) rows.push([`Header: ${name}`, value || '(empty)'])
  if (request.auth) rows.push(['Basic authentication', `${request.auth.user} / ${request.auth.password === null ? '(no password)' : '•'.repeat(Math.min(request.auth.password.length, 8)) || '(empty)'}`])
  if (request.body?.type === 'text') rows.push(['Body', request.body.text.length > 120 ? `${request.body.text.slice(0, 120)}…` : request.body.text])
  if (request.body?.type === 'multipart') for (const part of request.body.parts) rows.push([`Form field: ${part.name}`, part.file !== undefined ? `file ${part.file}` : part.value])
  const flags = [request.followRedirects && 'follow redirects', request.insecure && 'no certificate checks', request.compressed && 'compressed', request.timeout && `timeout ${request.timeout} s`].filter(Boolean)
  if (flags.length) rows.push(['Options', flags.join(', ')])
  return rows
}

// Download types for the files generateCode() names (the types dev-web-mime.js lists).
const CODE_TYPES = { js: 'text/javascript', sh: 'application/x-sh' }

/** { filename, type } for a TextTool result: request.js for fetch and Axios, request.sh for cURL and HTTPie. */
export function codeDownload(filename) {
  return { filename, type: CODE_TYPES[filename.split('.').pop()] || 'text/plain' }
}

const CURL_SAMPLE = `curl 'https://api.example.com/v1/orders?status=open' \\
  -X POST \\
  -H 'Authorization: Bearer abc123' \\
  -H 'Content-Type: application/json' \\
  --data-raw '{"customer":"Ada","items":[{"sku":"A-1","qty":2}],"gift":false}' \\
  -L --compressed`

export const curlConverter = {
  input: { label: 'curl command', placeholder: "curl 'https://api.example.com' -H 'Accept: application/json'", rows: 6, sample: CURL_SAMPLE },
  options: [
    { key: 'target', label: 'Convert to', type: 'select', default: 'fetch', choices: TARGETS },
    { key: 'multiline', label: 'One option per line', type: 'toggle', default: true, show: v => v.target === 'curl' },
  ],
  output: { label: 'Code', filename: 'request.txt', rows: 14 },
  monospace: true,
  run(input, options) {
    let parsed
    try {
      parsed = parseCurl(input)
    } catch (e) {
      return { error: e instanceof RequestError ? e.message : `This command could not be read: ${e?.message || e}` }
    }
    const { code, notes, filename } = generateCode(parsed.request, options.target, { multiline: options.multiline })
    return {
      output: code,
      ...codeDownload(filename),
      table: { columns: ['Request', 'Value'], rows: requestSummary(parsed.request) },
      note: [...parsed.warnings, ...notes].join(' '),
    }
  },
}

const NO_BODY = ['GET', 'HEAD']
export const BODY_HELP = {
  json: 'A JSON object or array.',
  form: 'One name=value per line; values are URL-encoded for you.',
  multipart: 'One name=value per line; write name=@photo.jpg to upload a file.',
  text: 'Sent as written, as text/plain unless you set a Content-Type header.',
}

/** Help for the body box that follows the chosen body type (also used by the HTTP client). */
export const bodyHelp = v => (Object.hasOwn(BODY_HELP, v?.bodyType) ? BODY_HELP[v.bodyType] : 'JSON, name=value lines or plain text, depending on the body type.')

export const requestCodeGenerator = {
  input: false,
  options: [
    { key: 'target', label: 'Code for', type: 'select', default: 'curl', choices: TARGETS.map(t => (t.value === 'curl' ? { value: 'curl', label: 'cURL' } : t)) },
    { key: 'method', label: 'Method', type: 'select', default: 'POST', choices: METHODS.map(m => ({ value: m, label: m })) },
    { key: 'url', label: 'URL', type: 'text', default: 'https://api.example.com/v1/items', placeholder: 'https://api.example.com/v1/items', wide: true },
    { key: 'headers', label: 'Headers', type: 'textarea', default: 'Accept: application/json', placeholder: 'One per line, like Accept: application/json', rows: 3 },
    {
      key: 'bodyType', label: 'Body', type: 'select', default: 'json', show: v => !NO_BODY.includes(v.method),
      choices: [
        { value: 'none', label: 'No body' }, { value: 'json', label: 'JSON' }, { value: 'form', label: 'Form fields (URL-encoded)' },
        { value: 'multipart', label: 'Multipart form (files)' }, { value: 'text', label: 'Plain text' },
      ],
    },
    { key: 'body', label: 'Body content', type: 'textarea', default: '{\n  "name": "Ada Lovelace",\n  "role": "admin"\n}', rows: 5, help: bodyHelp, show: v => !NO_BODY.includes(v.method) && v.bodyType !== 'none' },
    { key: 'auth', label: 'Authentication', type: 'select', default: 'none', choices: [{ value: 'none', label: 'None' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic (user name and password)' }] },
    { key: 'token', label: 'Bearer token', type: 'password', default: '', show: v => v.auth === 'bearer', help: 'It appears in the generated code: share that with care.' },
    { key: 'user', label: 'User name', type: 'text', default: '', show: v => v.auth === 'basic' },
    { key: 'password', label: 'Password', type: 'password', default: '', show: v => v.auth === 'basic', help: 'It appears in the generated code: share that with care.' },
    { key: 'timeout', label: 'Timeout', type: 'number', default: '', min: 1, max: 3600, step: 1, unit: 's', help: 'Leave blank for no time limit.' },
    { key: 'followRedirects', label: 'Follow redirects', type: 'toggle', default: true, show: v => v.target === 'curl' || v.target === 'httpie' },
    { key: 'compressed', label: 'Ask for a compressed response', type: 'toggle', default: false, show: v => v.target === 'curl' },
    { key: 'insecure', label: 'Skip TLS certificate checks (testing only)', type: 'toggle', default: false, show: v => v.target === 'curl' || v.target === 'httpie' },
    { key: 'multiline', label: 'One option per line', type: 'toggle', default: true, show: v => v.target === 'curl' },
  ],
  output: { label: 'Code', filename: 'request.txt', rows: 12 },
  monospace: true,
  run(input, options) {
    const { request, error } = requestFromForm(options)
    if (error) return { error }
    const { code, notes, filename } = generateCode(request, options.target, { multiline: options.multiline })
    const extra = []
    if (request.body?.type === 'multipart' && (options.target === 'fetch' || options.target === 'axios') && request.body.parts.some(p => p.file !== undefined)) {
      extra.push('Replace each …File variable with the File to upload, for example from an <input type="file">.')
    }
    if (BODY_HELP[options.bodyType] && NO_BODY.includes(options.method) && options.bodyType !== 'none') extra.push(`${options.method} requests have no body, so the body was left out.`)
    return { output: code, ...codeDownload(filename), note: [...notes, ...extra].join(' ') }
  },
}

const generatorFor = (target, defaults = {}) => preset(requestCodeGenerator, { fixed: { target }, defaults })

export const curlGenerator = generatorFor('curl')
export const fetchGenerator = generatorFor('fetch')
export const axiosGenerator = generatorFor('axios')
export const httpieGenerator = generatorFor('httpie')
