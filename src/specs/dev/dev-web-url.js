// URL tools: parser, tracking-parameter cleaner (and its UTM-only preset),
// query string parser and builder, and the UTM campaign link builder.
// Everything uses the WHATWG URL parser built into browsers and Node.
import { preset } from '../util.js'
import { formatCount, plural } from '../text/spec-utils.js'

// ── Shared ──────────────────────────────────────────────────────────────

/** Decodes a query-string component; '+' means space when plusAsSpace. Returns null when the %-encoding is broken. */
export function decodeComponent(text, plusAsSpace = true) {
  const s = plusAsSpace ? text.replace(/\+/g, ' ') : text
  try {
    return decodeURIComponent(s)
  } catch {
    return null
  }
}

/**
 * Reads a URL typed by a person. Adds https:// when the scheme is missing
 * ("example.com/page"), and https: for protocol-relative input ("//cdn.example.com").
 * Returns { url, assumed } or { error }.
 */
export function readUrl(input) {
  const text = input.trim()
  if (!text) return { error: 'Enter a URL.' }
  if (/\s/.test(text)) return { error: 'A URL cannot contain spaces or line breaks. Encode spaces as %20.' }
  let candidate = text
  let assumed = ''
  if (text.startsWith('//')) {
    candidate = `https:${text}`
    assumed = 'https:'
  } else if (!/^[a-z][a-z0-9+.-]*:/i.test(text) || /^[^:/]+:\d+(?:[/?#]|$)/.test(text)) {
    // No scheme, or "host:port/…" which would otherwise read as scheme "host".
    if (/^(?:localhost|[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+|\[[0-9a-f:.]+\])(?::\d+)?(?:[/?#]|$)/iu.test(text)) {
      candidate = `https://${text}`
      assumed = 'https://'
    }
  }
  try {
    return { url: new URL(candidate), assumed }
  } catch {
    return { error: 'This is not a valid URL. A full URL looks like https://example.com/page?x=1.' }
  }
}

// Punycode (RFC 3492) decoding, so "xn--mnchen-3ya.de" can be shown as "münchen.de".
const BASE = 36
const T_MIN = 1
const T_MAX = 26
const SKEW = 38
const DAMP = 700

function adapt(delta, points, first) {
  let d = first ? Math.floor(delta / DAMP) : delta >> 1
  d += Math.floor(d / points)
  let k = 0
  while (d > ((BASE - T_MIN) * T_MAX) >> 1) {
    d = Math.floor(d / (BASE - T_MIN))
    k += BASE
  }
  return k + Math.floor(((BASE - T_MIN + 1) * d) / (d + SKEW))
}

function digitValue(cp) {
  if (cp >= 48 && cp <= 57) return cp - 22
  if (cp >= 65 && cp <= 90) return cp - 65
  if (cp >= 97 && cp <= 122) return cp - 97
  return BASE
}

/** Decodes one Punycode label (without the "xn--" prefix). Throws on malformed input. */
export function punycodeDecode(label) {
  const output = []
  const delimiter = label.lastIndexOf('-')
  for (let j = 0; j < Math.max(delimiter, 0); j++) {
    const cp = label.charCodeAt(j)
    if (cp >= 0x80) throw new Error('Not valid Punycode')
    output.push(cp)
  }
  let n = 128
  let bias = 72
  let i = 0
  for (let index = delimiter > 0 ? delimiter + 1 : 0; index < label.length;) {
    const oldi = i
    for (let w = 1, k = BASE; ; k += BASE) {
      if (index >= label.length) throw new Error('Not valid Punycode')
      const digit = digitValue(label.charCodeAt(index++))
      if (digit >= BASE) throw new Error('Not valid Punycode')
      i += digit * w
      if (i > 0x7fffffff) throw new Error('Not valid Punycode')
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias
      if (digit < t) break
      w *= BASE - t
    }
    const length = output.length + 1
    bias = adapt(i - oldi, length, oldi === 0)
    n += Math.floor(i / length)
    i %= length
    if (n > 0x10ffff) throw new Error('Not valid Punycode')
    output.splice(i++, 0, n)
  }
  return String.fromCodePoint(...output)
}

/** "xn--mnchen-3ya.de" → "münchen.de". Labels that are not valid Punycode are left as they are. */
export function hostnameToUnicode(hostname) {
  return hostname.split('.').map(label => {
    if (!/^xn--/i.test(label)) return label
    try {
      return punycodeDecode(label.slice(4).toLowerCase())
    } catch {
      return label
    }
  }).join('.')
}

/** Splits a raw query string into [{ key, value, rawKey, rawValue, hasEquals }]. */
export function splitQuery(query, { plusAsSpace = true } = {}) {
  const text = query.replace(/^[?#]/, '')
  if (!text) return []
  const pairs = []
  for (const part of text.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const rawKey = eq === -1 ? part : part.slice(0, eq)
    const rawValue = eq === -1 ? '' : part.slice(eq + 1)
    const key = decodeComponent(rawKey, plusAsSpace)
    const value = decodeComponent(rawValue, plusAsSpace)
    pairs.push({ key: key ?? rawKey, value: value ?? rawValue, rawKey, rawValue, hasEquals: eq !== -1, broken: key === null || value === null })
  }
  return pairs
}

const hostKind = hostname => {
  if (/^\[.*\]$/.test(hostname)) return 'IPv6 address'
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return 'IPv4 address'
  if (!hostname) return ''
  return hostname.includes('.') ? 'Domain name' : 'Single-label name'
}

const DEFAULT_PORTS = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443', 'ftp:': '21' }

// ── URL parser ──────────────────────────────────────────────────────────

/** Breaks a URL into its parts. Returns { parts: [[label, value]], json, assumed } or { error }. */
export function parseUrlParts(input) {
  const { url, assumed, error } = readUrl(input)
  if (error) return { error }
  const rows = []
  const add = (label, value) => { if (value !== '' && value !== undefined && value !== null) rows.push([label, value]) }
  const query = splitQuery(url.search)
  const unicodeHost = hostnameToUnicode(url.hostname)
  add('Full URL', url.href)
  add('Scheme', url.protocol.replace(/:$/, ''))
  add('Username', decodeComponent(url.username, false) ?? url.username)
  add('Password', decodeComponent(url.password, false) ?? url.password)
  add('Host', url.hostname)
  if (unicodeHost !== url.hostname) add('Host (as people read it)', unicodeHost)
  add('Host type', hostKind(url.hostname))
  if (hostKind(url.hostname) === 'Domain name') add('Top-level domain', url.hostname.split('.').pop())
  add('Port', url.port || (DEFAULT_PORTS[url.protocol] ? `${DEFAULT_PORTS[url.protocol]} (default for ${url.protocol.replace(':', '')})` : ''))
  if (url.origin && url.origin !== 'null') add('Origin', url.origin)
  add('Path', url.pathname)
  const decodedPath = decodeComponent(url.pathname, false)
  if (decodedPath !== null && decodedPath !== url.pathname) add('Path (decoded)', decodedPath)
  const segments = url.pathname.split('/').filter(Boolean)
  if (segments.length > 1) segments.forEach((s, i) => add(`Path segment ${i + 1}`, decodeComponent(s, false) ?? s))
  add('Query string', url.search.replace(/^\?/, ''))
  for (const p of query) add(`Query: ${p.key}`, p.value === '' ? '(empty)' : p.value)
  add('Fragment', decodeComponent(url.hash.replace(/^#/, ''), false) ?? url.hash.replace(/^#/, ''))

  const params = Object.create(null)
  for (const p of query) {
    if (!(p.key in params)) params[p.key] = p.value
    else if (Array.isArray(params[p.key])) params[p.key].push(p.value)
    else params[p.key] = [params[p.key], p.value]
  }
  const json = {
    href: url.href,
    protocol: url.protocol,
    username: url.username,
    password: url.password,
    hostname: url.hostname,
    hostnameUnicode: unicodeHost,
    port: url.port,
    origin: url.origin,
    pathname: url.pathname,
    search: url.search,
    query: params,
    hash: url.hash,
  }
  return { parts: rows, json, assumed, broken: query.some(p => p.broken) }
}

export const urlParser = {
  input: {
    label: 'URL',
    placeholder: 'https://example.com/path?query=value#section',
    rows: 3,
    sample: 'https://ana:s3cret@xn--mnchen-3ya.example.de:8443/shop/caf%C3%A9/menu.html?lang=de&tag=coffee&tag=cake&utm_source=newsletter#opening-hours',
  },
  output: { label: 'Parts as JSON', filename: 'url-parts.json', type: 'application/json', rows: 10 },
  monospace: true,
  run(input) {
    const result = parseUrlParts(input)
    if (result.error) return { error: result.error }
    const notes = []
    if (result.assumed) notes.push(`No scheme was given, so ${result.assumed} was assumed.`)
    if (result.broken) notes.push('Some query values have broken %-encoding and are shown as written.')
    return {
      output: JSON.stringify(result.json, null, 2),
      table: { columns: ['Part', 'Value'], rows: result.parts },
      note: notes.join(' '),
    }
  },
}

// ── URL cleaner ─────────────────────────────────────────────────────────

// Parameters that only identify a click, a campaign or a mailing, on any site.
const TRACKING_EXACT = new Set([
  'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', '_ga', '_gl', 'srsltid',
  'fbclid', 'msclkid', 'mc_cid', 'mc_eid', 'yclid', '_openstat', 'twclid', 'ttclid', 'li_fat_id', 'mkt_tok',
  '_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsctatracking', 's_cid', 'ef_id', 'vero_conv', 'vero_id',
  'oly_anon_id', 'oly_enc_id', 'wickedid', 'irclickid', 'rb_clickid', 'ml_subscriber', 'ml_subscriber_hash',
  'pk_campaign', 'pk_kwd', 'pk_keyword', 'pk_source', 'pk_medium', 'pk_content', 'pk_cid', 'rdt_cid', 'epik',
])
const TRACKING_PREFIXES = ['utm_', 'hsa_', 'mtm_', 'piwik_']

// Parameters that are tracking only on particular sites.
const SITE_RULES = [
  { host: /(^|\.)amazon\.[a-z.]+$/, params: ['ref', 'ref_', 'qid', 'sr', 'crid', 'sprefix', '_encoding', 'content-id', 'dib', 'dib_tag', 'tag', 'linkcode', 'linkid', 'ascsubtag'], prefixes: ['pf_rd_', 'pd_rd_'] },
  { host: /(^|\.)(youtube\.com|youtu\.be)$/, params: ['si', 'feature', 'ab_channel'] },
  { host: /(^|\.)spotify\.com$/, params: ['si'] },
  { host: /(^|\.)(twitter\.com|x\.com)$/, params: ['s', 't', 'ref_src', 'ref_url'] },
  { host: /(^|\.)instagram\.com$/, params: ['igsh', 'igshid'] },
  { host: /(^|\.)facebook\.com$/, params: ['mibextid', 'sfnsn', '__tn__', 'rdid'], prefixes: ['__cft__'] },
  { host: /(^|\.)linkedin\.com$/, params: ['trk', 'trkinfo', 'lipi', 'rcm'] },
  { host: /(^|\.)tiktok\.com$/, params: ['is_from_webapp', 'sender_device', 'sender_web_id', '_r', '_t', 'u_code', 'share_app_id', 'share_item_id', 'share_link_id'] },
  { host: /(^|\.)reddit\.com$/, params: ['share_id', 'rdt'] },
  { host: /(^|\.)(aliexpress\.[a-z.]+|alibaba\.com|taobao\.com)$/, params: ['spm', 'scm', 'algo_pvid', 'algo_exp_id', 'pdp_ext_f'] },
  { host: /(^|\.)ebay\.[a-z.]+$/, params: ['_trkparms', '_trksid', 'mkcid', 'mkrid', 'campid', 'toolid', 'customid', 'mkevt'] },
  { host: /(^|\.)google\.[a-z.]+$/, params: ['ei', 'ved', 'uact', 'sca_esv', 'sca_upv', 'gs_lcrp', 'gs_lp', 'sclient', 'oq', 'aqs', 'sourceid', 'rlz', 'sxsrf', 'iflsig', 'bih', 'biw', 'dpr'] },
  { host: /(^|\.)bing\.com$/, params: ['cvid', 'form'] },
]

// Redirect wrappers whose real destination is in a parameter.
const REDIRECTS = [
  { host: /(^|\.)google\.[a-z.]+$/, path: /^\/url$/, params: ['q', 'url'] },
  { host: /^(l|lm)\.facebook\.com$/, path: /^\/l\.php$/, params: ['u'] },
  { host: /^l\.messenger\.com$/, path: /^\/l\.php$/, params: ['u'] },
  { host: /^l\.instagram\.com$/, path: /^\/$/, params: ['u'] },
  { host: /\.safelinks\.protection\.outlook\.com$/, path: /.*/, params: ['url'] },
  { host: /(^|\.)youtube\.com$/, path: /^\/redirect$/, params: ['q'] },
  { host: /^out\.reddit\.com$/, path: /.*/, params: ['url'] },
  { host: /^slack-redir\.net$/, path: /^\/link$/, params: ['url'] },
  { host: /(^|\.)linkedin\.com$/, path: /^\/safety\/go\/?$/, params: ['url'] },
  { host: /(^|\.)duckduckgo\.com$/, path: /^\/l\/?$/, params: ['uddg'] },
  { host: /^steamcommunity\.com$/, path: /^\/linkfilter\/?$/, params: ['url', 'u'] },
  { host: /^vk\.com$/, path: /^\/away\.php$/, params: ['to'] },
]

const listOption = text => (text || '').split(/[\s,]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
const matchesPattern = (name, pattern) => (pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern)

/** Decides whether a parameter is removed: returns true/false. */
export function isTrackingParam(name, hostname, mode = 'tracking') {
  const key = name.toLowerCase()
  if (mode === 'all') return true
  if (mode === 'utm') return key.startsWith('utm_')
  if (TRACKING_EXACT.has(key) || TRACKING_PREFIXES.some(p => key.startsWith(p))) return true
  const host = hostname.toLowerCase()
  return SITE_RULES.some(rule => rule.host.test(host) && (rule.params.includes(key) || (rule.prefixes || []).some(p => key.startsWith(p))))
}

/** The destination of a known redirect wrapper link, or null. */
export function unwrapRedirect(href) {
  let url
  try { url = new URL(href) } catch { return null }
  const host = url.hostname.toLowerCase()
  for (const rule of REDIRECTS) {
    if (!rule.host.test(host) || !rule.path.test(url.pathname)) continue
    for (const name of rule.params) {
      const target = url.searchParams.get(name)
      if (target && /^https?:\/\//i.test(target)) {
        try { return new URL(target).href } catch { /* not a URL */ }
      }
    }
  }
  return null
}

/**
 * Cleans one URL, keeping everything that is not removed exactly as written.
 * options: { mode: 'tracking' | 'utm' | 'all', unwrap, removeHash, keep: string[], extra: string[] }
 * Returns { url, removed: [{ key, value }], unwrapped }.
 */
export function cleanUrl(href, { mode = 'tracking', unwrap = true, removeHash = false, keep = [], extra = [] } = {}) {
  let current = href
  let unwrapped = false
  if (unwrap) {
    for (let hops = 0; hops < 3; hops++) {
      const target = unwrapRedirect(current)
      if (!target) break
      current = target
      unwrapped = true
    }
  }
  const hashAt = current.indexOf('#')
  const beforeHash = hashAt === -1 ? current : current.slice(0, hashAt)
  const hash = hashAt === -1 ? '' : current.slice(hashAt)
  const queryAt = beforeHash.indexOf('?')
  const base = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)
  const query = queryAt === -1 ? '' : beforeHash.slice(queryAt + 1)
  let hostname = ''
  try { hostname = new URL(current).hostname } catch { /* keep going with what we have */ }

  const removed = []
  const kept = []
  for (const part of query.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const rawKey = eq === -1 ? part : part.slice(0, eq)
    const key = decodeComponent(rawKey) ?? rawKey
    const name = key.toLowerCase()
    const forced = extra.some(p => matchesPattern(name, p))
    const protectedKey = keep.some(p => matchesPattern(name, p))
    if (!protectedKey && (forced || isTrackingParam(key, hostname, mode))) {
      removed.push({ key, value: eq === -1 ? '' : (decodeComponent(part.slice(eq + 1)) ?? part.slice(eq + 1)) })
    } else kept.push(part)
  }
  const cleanQuery = removed.length ? kept.join('&') : query
  const url = base + (cleanQuery ? `?${cleanQuery}` : (queryAt !== -1 && !removed.length ? '?' : '')) + (removeHash ? '' : hash)
  return { url, removed, unwrapped, hashRemoved: removeHash && hash.length > 0 }
}

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`{}|\\^]+/gi

/** Finds web addresses in text, without trailing punctuation that belongs to the sentence. */
export function findUrls(text) {
  const found = []
  for (const m of text.matchAll(URL_IN_TEXT)) {
    let url = m[0]
    for (;;) {
      const last = url[url.length - 1]
      if ('.,;:!?'.includes(last)) url = url.slice(0, -1)
      else if (last === ')' && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) url = url.slice(0, -1)
      else if (last === ']' && !url.includes('[')) url = url.slice(0, -1)
      else break
    }
    found.push({ url, index: m.index })
  }
  return found
}

/** Cleans every URL in a text and leaves the rest of the text untouched. */
export function cleanUrlsInText(text, options) {
  const found = findUrls(text)
  let out = ''
  let last = 0
  const results = []
  for (const { url, index } of found) {
    const result = cleanUrl(url, options)
    results.push({ original: url, ...result })
    out += text.slice(last, index) + result.url
    last = index + url.length
  }
  return { output: out + text.slice(last), results }
}

export const urlCleaner = {
  input: {
    label: 'URLs or text with links',
    placeholder: 'Paste one or more links, or a message that contains them…',
    sample: 'Read this: https://www.example.com/blog/post?id=42&utm_source=newsletter&utm_medium=email&utm_campaign=spring&fbclid=IwAR0abc123.\nhttps://www.google.com/url?q=https://shop.example.org/item?color=red%26size%3DM&sa=D&ust=1700000000\nhttps://youtu.be/dQw4w9WgXcQ?si=Ab12Cd34&t=42',
  },
  options: [
    {
      key: 'mode', label: 'Remove', type: 'select', default: 'tracking', wide: true,
      choices: [
        { value: 'tracking', label: 'Tracking parameters (utm_, fbclid, gclid, …)' },
        { value: 'utm', label: 'Only utm_ campaign parameters' },
        { value: 'all', label: 'Every query parameter' },
      ],
    },
    { key: 'unwrap', label: 'Unwrap redirect links (Google, Facebook, Outlook Safe Links…)', type: 'toggle', default: true },
    { key: 'removeHash', label: 'Remove the #fragment too', type: 'toggle', default: false },
    { key: 'keep', label: 'Always keep these parameters', type: 'text', placeholder: 'e.g. ref, page', help: 'Separate names with commas.', show: v => v.mode !== 'utm' },
    { key: 'extra', label: 'Also remove these parameters', type: 'text', placeholder: 'e.g. sessionid, ref*', help: 'End a name with * to match every name that starts with it.', show: v => v.mode !== 'all' },
  ],
  output: { label: 'Clean text', filename: 'clean-links.txt' },
  run(input, options) {
    const { output, results } = cleanUrlsInText(input, {
      mode: options.mode,
      unwrap: options.unwrap,
      removeHash: options.removeHash,
      keep: listOption(options.keep),
      extra: listOption(options.extra),
    })
    if (!results.length) return { output: input, note: 'No web addresses starting with http:// or https:// were found.' }
    const changed = results.filter(r => r.url !== r.original)
    const removedCount = results.reduce((sum, r) => sum + r.removed.length, 0)
    const rows = []
    results.forEach((r, i) => {
      if (r.unwrapped) rows.push([String(i + 1), '(redirect)', 'Replaced by its destination'])
      for (const p of r.removed) rows.push([String(i + 1), p.key, p.value.length > 80 ? `${p.value.slice(0, 80)}…` : p.value || '(empty)'])
      if (r.hashRemoved) rows.push([String(i + 1), '#fragment', 'Removed'])
    })
    return {
      output,
      stats: [
        { label: 'Links found', value: formatCount(results.length) },
        { label: 'Links changed', value: formatCount(changed.length) },
        { label: 'Parameters removed', value: formatCount(removedCount) },
      ],
      table: rows.length ? { columns: ['Link', 'Removed', 'Value'], rows } : undefined,
      note: changed.length ? '' : 'These links are already clean.',
    }
  },
}

export const utmCleaner = preset(urlCleaner, {
  fixed: { mode: 'utm', unwrap: false },
  hide: ['keep', 'extra'],
  input: {
    label: 'URLs or text with links',
    placeholder: 'Paste links with utm_source, utm_medium or utm_campaign…',
    sample: 'https://www.example.com/pricing?plan=pro&utm_source=twitter&utm_medium=social&utm_campaign=launch_2025&utm_content=video\nhttps://shop.example.org/?utm_source=newsletter&utm_term=running+shoes#reviews',
  },
})

// ── Query string parser ─────────────────────────────────────────────────

const isList = Array.isArray
const isMap = v => v !== null && typeof v === 'object' && !Array.isArray(v)

function addValue(node, key, value) {
  if (!(key in node)) node[key] = value
  else if (isList(node[key])) node[key].push(value)
  else if (isMap(node[key])) return false
  else node[key] = [node[key], value]
  return true
}

// Follows a bracket path ("a", "b", "" for []) and stores the value.
// Returns false when the path clashes with what is already there (a=1&a[b]=2).
function setNested(target, path, value) {
  let node = target
  for (let i = 0; i < path.length; i++) {
    const key = path[i]
    const last = i === path.length - 1
    const nextIsList = !last && path[i + 1] === ''
    if (key === '') {
      if (!isList(node)) return false
      if (last) { node.push(value); return true }
      const child = nextIsList ? [] : Object.create(null)
      node.push(child)
      node = child
      continue
    }
    if (isList(node)) return false
    if (last) return addValue(node, key, value)
    if (!(key in node)) node[key] = nextIsList ? [] : Object.create(null)
    else if (nextIsList ? !isList(node[key]) : !isMap(node[key])) return false
    node = node[key]
  }
  return true
}

/**
 * Builds an object from pairs. Repeated names become arrays. With nested, "a[b][]=1"
 * becomes { a: { b: ['1'] } }; if names clash (a=1&a[b]=2) the flat form is returned
 * instead, with clashed: true. Objects have no prototype, so "__proto__" is just a name.
 */
export function pairsToObject(pairs, { nested = false } = {}) {
  const out = Object.create(null)
  for (const { key, value } of pairs) {
    const m = nested && /^([^[\]]+)((?:\[[^[\]]*\])+)$/.exec(key)
    const ok = m
      ? setNested(out, [m[1], ...[...m[2].matchAll(/\[([^[\]]*)\]/g)].map(x => x[1])], value)
      : addValue(out, key, value)
    if (!ok) return { object: pairsToObject(pairs).object, clashed: true }
  }
  return { object: out, clashed: false }
}

/** Picks the query part out of a URL or a bare query string. */
export function queryFromInput(input) {
  const text = input.trim()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^www\./i.test(text)) {
    const { url } = readUrl(text)
    if (url) {
      if (url.search) return { query: url.search, from: 'url' }
      if (url.hash.includes('=')) return { query: url.hash.slice(1), from: 'hash' }
      return { query: '', from: 'url' }
    }
  }
  const q = text.indexOf('?')
  if (q !== -1 && !text.slice(0, q).includes('=')) return { query: text.slice(q + 1).split('#')[0], from: 'text' }
  return { query: text.replace(/^[?#]/, ''), from: 'text' }
}

export const queryStringParser = {
  input: {
    label: 'URL or query string',
    placeholder: '?name=Ada&tags=a&tags=b or a full URL',
    rows: 4,
    sample: 'https://example.com/search?q=caf%C3%A9+au+lait&page=2&filter[color]=red&filter[size][]=M&filter[size][]=L&debug&empty=',
  },
  options: [
    { key: 'plusAsSpace', label: 'Read + as a space', type: 'toggle', default: true, help: 'Forms encode spaces as +. Turn off if + means a plus sign in your data.' },
    { key: 'nested', label: 'Expand brackets into nested objects', type: 'toggle', default: true, help: 'filter[color]=red becomes { "filter": { "color": "red" } }, as PHP, Rails and qs read it.' },
  ],
  output: { label: 'Parameters as JSON', filename: 'query.json', type: 'application/json' },
  monospace: true,
  run(input, options) {
    const { query, from } = queryFromInput(input)
    const pairs = splitQuery(query, { plusAsSpace: options.plusAsSpace })
    if (!pairs.length) return { error: from === 'url' ? 'This URL has no query string (nothing after ?).' : 'No parameters found. Paste a query string like a=1&b=2 or a URL with ?.' }
    const { object, clashed } = pairsToObject(pairs, { nested: options.nested })
    const notes = []
    if (clashed) notes.push('Some names are used both on their own and with [brackets], so the brackets were not expanded.')
    if (from === 'hash') notes.push('The parameters were read from the #fragment, where some sign-in flows put them.')
    const broken = pairs.filter(p => p.broken).length
    if (broken) notes.push(`${plural(broken, 'parameter')} with broken %-encoding ${broken === 1 ? 'is' : 'are'} shown as written.`)
    return {
      output: JSON.stringify(object, null, 2),
      stats: [
        { label: 'Parameters', value: formatCount(pairs.length) },
        { label: 'Different names', value: formatCount(new Set(pairs.map(p => p.key)).size) },
      ],
      table: { columns: ['#', 'Name', 'Value', 'As written'], rows: pairs.map((p, i) => [String(i + 1), p.key, p.hasEquals ? p.value : '(no value)', p.rawKey + (p.hasEquals ? `=${p.rawValue}` : '')]) },
      note: notes.join(' '),
    }
  },
}

// ── Query string builder ────────────────────────────────────────────────

/** Encodes a query-string component; spaces as %20 or +. */
export function encodeComponent(text, spaces = '%20') {
  const encoded = encodeURIComponent(text)
  return spaces === '+' ? encoded.replace(/%20/g, '+') : encoded
}

/** Reads "key=value" lines (also "key: value" and tab-separated), skipping blanks and # comments. */
export function readPairLines(text) {
  const pairs = []
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    let m = /^([^=]*)=(.*)$/.exec(line)
    if (!m) m = /^([^:\t]+)(?::\s*|\t)(.*)$/.exec(line)
    pairs.push(m ? { key: m[1].trim(), value: m[2].trim() } : { key: line, value: '' })
  }
  return pairs
}

/** Flattens JSON into pairs: nested objects use brackets, arrays follow `arrays` ('repeat', 'brackets', 'indexed', 'comma'). */
export function jsonToPairs(value, { arrays = 'repeat' } = {}) {
  const pairs = []
  const scalar = v => (v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  function walk(prefix, v) {
    if (Array.isArray(v)) {
      if (arrays === 'comma' && v.every(x => x === null || typeof x !== 'object')) { pairs.push({ key: prefix, value: v.map(scalar).join(',') }); return }
      v.forEach((item, i) => {
        const key = arrays === 'indexed' || (item !== null && typeof item === 'object') ? `${prefix}[${i}]` : arrays === 'brackets' ? `${prefix}[]` : prefix
        walk(key, item)
      })
    } else if (v !== null && typeof v === 'object') {
      for (const [k, child] of Object.entries(v)) walk(prefix ? `${prefix}[${k}]` : k, child)
    } else pairs.push({ key: prefix, value: scalar(v) })
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('The JSON must be an object, like {"name": "Ada"}.')
  walk('', value)
  return pairs
}

/** Joins pairs into a query string. */
export function buildQuery(pairs, { spaces = '%20', skipEmpty = false, sort = false } = {}) {
  let list = skipEmpty ? pairs.filter(p => p.value !== '') : [...pairs]
  if (sort) list = list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return list.map(p => `${encodeComponent(p.key, spaces)}=${encodeComponent(p.value, spaces)}`).join('&')
}

/** Adds a query to a base URL that may already have one (and a #fragment). */
export function appendQuery(base, query) {
  if (!query) return base
  const hashAt = base.indexOf('#')
  const head = hashAt === -1 ? base : base.slice(0, hashAt)
  const hash = hashAt === -1 ? '' : base.slice(hashAt)
  const joiner = !head.includes('?') ? '?' : /[?&]$/.test(head) ? '' : '&'
  return head + joiner + query + hash
}

export const queryStringBuilder = {
  input: {
    label: 'Parameters',
    placeholder: 'One per line: name=value (or paste a JSON object)',
    sample: 'q=café au lait\npage=2\nsort=price:asc\nfilters=in stock & on sale',
  },
  options: [
    { key: 'base', label: 'Base URL (optional)', type: 'text', default: '', placeholder: 'https://example.com/search', wide: true },
    { key: 'spaces', label: 'Encode spaces as', type: 'select', default: '%20', choices: [{ value: '%20', label: '%20 (any URL)' }, { value: '+', label: '+ (HTML form style)' }] },
    { key: 'arrays', label: 'JSON arrays', type: 'select', default: 'repeat', help: 'Only used for JSON input.', choices: [
      { value: 'repeat', label: 'Repeat the name: tag=a&tag=b' },
      { value: 'brackets', label: 'Brackets: tag[]=a&tag[]=b' },
      { value: 'indexed', label: 'Indexes: tag[0]=a&tag[1]=b' },
      { value: 'comma', label: 'Comma list: tag=a,b' },
    ] },
    { key: 'skipEmpty', label: 'Leave out empty values', type: 'toggle', default: false },
    { key: 'sort', label: 'Sort by name', type: 'toggle', default: false },
  ],
  output: { label: 'Query string', filename: 'query.txt', rows: 4 },
  monospace: true,
  run(input, options) {
    let pairs
    const text = input.trim()
    if (text.startsWith('{')) {
      let json
      try { json = JSON.parse(text) } catch { return { error: 'This looks like JSON but cannot be read. Check it with the JSON Formatter, or write one name=value per line.' } }
      try { pairs = jsonToPairs(json, { arrays: options.arrays }) } catch (e) { return { error: e.message } }
    } else pairs = readPairLines(input)
    if (!pairs.length) return { error: 'Enter at least one name=value line.' }
    if (pairs.some(p => !p.key)) return { error: 'Every parameter needs a name before the = sign.' }
    const query = buildQuery(pairs, options)
    const base = (options.base || '').trim()
    const output = base ? appendQuery(base, query) : query
    const used = options.skipEmpty ? pairs.filter(p => p.value !== '') : pairs
    return {
      output,
      table: { columns: ['Name', 'Value', 'Encoded'], rows: used.map(p => [p.key, p.value, `${encodeComponent(p.key, options.spaces)}=${encodeComponent(p.value, options.spaces)}`]) },
      note: base && !/^https?:\/\//i.test(base) ? 'The base URL does not start with http:// or https://.' : '',
    }
  },
}

// ── UTM link builder ────────────────────────────────────────────────────

const UTM_FIELDS = [
  ['source', 'utm_source'], ['medium', 'utm_medium'], ['campaign', 'utm_campaign'],
  ['id', 'utm_id'], ['term', 'utm_term'], ['content', 'utm_content'],
]

/** Value as it goes into the link: trimmed, optionally lowercased, spaces replaced or encoded. */
export function utmValue(value, { lowercase = false, spaces = '%20' } = {}) {
  let v = value.trim()
  if (lowercase) v = v.toLowerCase()
  if (spaces === '_' || spaces === '-') v = v.replace(/\s+/g, spaces)
  return encodeComponent(v, spaces === '+' ? '+' : '%20')
}

/** Adds utm_ parameters to a URL, replacing any it already has. Returns { url } or { error }. */
export function buildUtmUrl(values) {
  const { url, error } = readUrl(values.url || '')
  if (error) return { error: values.url?.trim() ? error : 'Enter the address of the page people should land on.' }
  if (!/^https?:$/.test(url.protocol)) return { error: 'The landing page must be an http:// or https:// address.' }
  if (!values.source?.trim()) return { error: 'Campaign source (utm_source) is required, for example google or newsletter.' }
  const raw = url.href
  const hashAt = raw.indexOf('#')
  const head = hashAt === -1 ? raw : raw.slice(0, hashAt)
  const hash = hashAt === -1 ? '' : raw.slice(hashAt)
  const queryAt = head.indexOf('?')
  const base = queryAt === -1 ? head : head.slice(0, queryAt)
  const keep = (queryAt === -1 ? '' : head.slice(queryAt + 1)).split('&').filter(part => part && !/^utm_(source|medium|campaign|id|term|content)(=|$)/i.test(part))
  const added = []
  for (const [field, name] of UTM_FIELDS) {
    const value = values[field]?.trim()
    if (value) added.push(`${name}=${utmValue(value, values)}`)
  }
  return { url: `${base}?${[...keep, ...added].join('&')}${hash}`, added, assumed: readUrl(values.url).assumed }
}

export const utmBuilder = {
  input: false,
  options: [
    { key: 'url', label: 'Landing page URL', type: 'text', default: 'https://example.com/spring-sale', wide: true },
    { key: 'source', label: 'Campaign source (utm_source)', type: 'text', default: 'newsletter', placeholder: 'google, newsletter, facebook', help: 'Where the visitors come from. Required.' },
    { key: 'medium', label: 'Campaign medium (utm_medium)', type: 'text', default: 'email', placeholder: 'cpc, email, social', help: 'The type of link, such as email or cpc.' },
    { key: 'campaign', label: 'Campaign name (utm_campaign)', type: 'text', default: 'spring_sale', placeholder: 'spring_sale' },
    { key: 'id', label: 'Campaign ID (utm_id)', type: 'text', default: '', placeholder: 'Optional' },
    { key: 'term', label: 'Campaign term (utm_term)', type: 'text', default: '', placeholder: 'Optional: paid search keywords' },
    { key: 'content', label: 'Campaign content (utm_content)', type: 'text', default: '', placeholder: 'Optional: which link or ad was clicked' },
    { key: 'spaces', label: 'Spaces in values', type: 'select', default: '%20', choices: [
      { value: '%20', label: 'Encode as %20' }, { value: '+', label: 'Encode as +' }, { value: '_', label: 'Replace with _' }, { value: '-', label: 'Replace with -' },
    ] },
    { key: 'lowercase', label: 'Make values lowercase', type: 'toggle', default: false, help: 'Analytics tools treat Email and email as different sources.' },
  ],
  output: { label: 'Campaign URL', filename: 'campaign-url.txt', rows: 3 },
  monospace: true,
  run(input, options) {
    const result = buildUtmUrl(options)
    if (result.error) return { error: result.error }
    const missing = ['medium', 'campaign'].filter(k => !options[k]?.trim()).map(k => `utm_${k}`)
    const notes = []
    if (result.assumed) notes.push(`The landing page had no scheme, so ${result.assumed} was added.`)
    if (missing.length) notes.push(`Google Analytics also expects ${missing.join(' and ')}; links without ${missing.length === 1 ? 'it' : 'them'} are harder to tell apart in reports.`)
    return { output: result.url, note: notes.join(' ') }
  },
}
