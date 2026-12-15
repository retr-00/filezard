// HTTP headers: what common request and response headers do, with an example each.
// "forbidden" marks request headers that browser JavaScript (fetch, XMLHttpRequest)
// cannot set: the browser controls them.

const H = (name, group, description, example, extra = {}) => ({ name, group, description, example, ...extra })

const ITEMS = [
  // Requests
  H('Accept', 'request', 'Formats the client can handle, in order of preference.', 'Accept: application/json, text/plain;q=0.9, */*;q=0.8'),
  H('Accept-Encoding', 'request', 'Compression the client understands. Browsers set it themselves.', 'Accept-Encoding: gzip, deflate, br, zstd', { forbidden: true }),
  H('Accept-Language', 'request', 'Languages the user prefers.', 'Accept-Language: en-GB, en;q=0.9, fr;q=0.7'),
  H('Authorization', 'request', 'Credentials for the server: a bearer token, Basic user:password in Base64, or another scheme.', 'Authorization: Bearer eyJhbGciOi…'),
  H('Cookie', 'request', 'Cookies the browser stored for this site. Set by the browser, never by page scripts.', 'Cookie: session=abc123; theme=dark', { forbidden: true }),
  H('Host', 'request', 'The host name (and port) the request is for. Required in HTTP/1.1; set by the client.', 'Host: api.example.com', { forbidden: true }),
  H('Origin', 'request', 'The site a cross-origin or POST request comes from, used for CORS and CSRF checks.', 'Origin: https://app.example.com', { forbidden: true }),
  H('Referer', 'request', 'The page the request came from (the misspelling is part of the standard). Controlled by Referrer-Policy.', 'Referer: https://example.com/products', { forbidden: true }),
  H('User-Agent', 'request', 'Names the client software. Some browsers ignore attempts to change it from fetch().', 'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)…'),
  H('If-None-Match', 'request', 'Send the body only if the ETag differs; otherwise the server answers 304 Not Modified.', 'If-None-Match: "33a64df5"'),
  H('If-Modified-Since', 'request', 'Send the body only if it changed after this date; otherwise 304.', 'If-Modified-Since: Wed, 21 Oct 2025 07:28:00 GMT'),
  H('If-Match', 'request', 'Only apply the change if the resource still has this ETag, to avoid overwriting someone else’s edit (412 if not).', 'If-Match: "33a64df5"'),
  H('If-Unmodified-Since', 'request', 'Only apply the change if the resource has not changed since this date.', 'If-Unmodified-Since: Wed, 21 Oct 2025 07:28:00 GMT'),
  H('If-Range', 'request', 'Resume a download with Range only if the file is unchanged; otherwise send all of it.', 'If-Range: "33a64df5"'),
  H('Range', 'request', 'Ask for part of a resource, in bytes.', 'Range: bytes=0-1023'),
  H('Expect', 'request', 'Ask the server to confirm (100 Continue) before the body is sent.', 'Expect: 100-continue', { forbidden: true }),
  H('Forwarded', 'request', 'Standard way for proxies to pass on the original client address, host and protocol.', 'Forwarded: for=203.0.113.7;proto=https;host=example.com'),
  H('X-Forwarded-For', 'request', 'Common (non-standard) header in which proxies list the original client IP addresses.', 'X-Forwarded-For: 203.0.113.7, 198.51.100.2'),
  H('X-Forwarded-Proto', 'request', 'Common (non-standard) header telling the app whether the client used http or https.', 'X-Forwarded-Proto: https'),
  H('X-Requested-With', 'request', 'Non-standard marker some libraries add to show a request came from script.', 'X-Requested-With: XMLHttpRequest'),
  H('Upgrade-Insecure-Requests', 'request', 'The browser prefers an HTTPS version of the page.', 'Upgrade-Insecure-Requests: 1'),
  H('Access-Control-Request-Method', 'request', 'In a CORS preflight, the method the real request will use.', 'Access-Control-Request-Method: PUT', { forbidden: true }),
  H('Access-Control-Request-Headers', 'request', 'In a CORS preflight, the headers the real request will send.', 'Access-Control-Request-Headers: content-type, authorization', { forbidden: true }),
  H('Sec-Fetch-Site', 'request', 'Fetch metadata: how the request’s origin relates to the target (same-origin, same-site, cross-site, none). Set by the browser.', 'Sec-Fetch-Site: cross-site', { forbidden: true }),
  H('Sec-Fetch-Mode', 'request', 'Fetch metadata: the request mode (navigate, cors, no-cors, same-origin, websocket).', 'Sec-Fetch-Mode: cors', { forbidden: true }),
  H('Sec-Fetch-Dest', 'request', 'Fetch metadata: what the response will be used for (document, image, script, empty…).', 'Sec-Fetch-Dest: empty', { forbidden: true }),
  H('Priority', 'request', 'How urgent the response is, so servers can schedule HTTP/2 and HTTP/3 streams.', 'Priority: u=1, i'),
  H('DNT', 'request', '"Do Not Track" preference. Deprecated and ignored by most sites.', 'DNT: 1', { forbidden: true, deprecated: true }),
  H('Proxy-Authorization', 'request', 'Credentials for a proxy server.', 'Proxy-Authorization: Basic YWRhOnNlY3JldA==', { forbidden: true }),
  H('Max-Forwards', 'request', 'Limits how many proxies may pass on a TRACE or OPTIONS request.', 'Max-Forwards: 10'),
  H('TE', 'request', 'Transfer encodings the client accepts; in practice only "trailers".', 'TE: trailers', { forbidden: true }),

  // Both directions
  H('Content-Type', 'both', 'The format of the body, with a charset or a multipart boundary where needed.', 'Content-Type: application/json; charset=utf-8'),
  H('Content-Length', 'both', 'Size of the body in bytes. Set automatically by browsers.', 'Content-Length: 348', { forbidden: true }),
  H('Content-Encoding', 'both', 'Compression applied to the body, which the receiver must undo.', 'Content-Encoding: br'),
  H('Cache-Control', 'both', 'Caching rules: how long a response may be reused, and by whom.', 'Cache-Control: public, max-age=3600, stale-while-revalidate=60'),
  H('Connection', 'both', 'Whether to keep the connection open. Not used in HTTP/2 and HTTP/3.', 'Connection: keep-alive', { forbidden: true }),
  H('Keep-Alive', 'both', 'Timeout and request limit for a kept-alive HTTP/1.1 connection.', 'Keep-Alive: timeout=5, max=1000', { forbidden: true }),
  H('Date', 'both', 'When the message was sent.', 'Date: Tue, 08 Dec 2026 10:00:00 GMT', { forbidden: true }),
  H('Transfer-Encoding', 'both', 'How the body is sent in HTTP/1.1, usually in chunks.', 'Transfer-Encoding: chunked', { forbidden: true }),
  H('Trailer', 'both', 'Headers that will follow after a chunked body.', 'Trailer: Server-Timing', { forbidden: true }),
  H('Upgrade', 'both', 'Ask for (or agree to) another protocol on this connection, for example WebSocket.', 'Upgrade: websocket', { forbidden: true }),
  H('Via', 'both', 'Proxies the message passed through.', 'Via: 1.1 varnish, 1.1 cdn.example', { forbidden: true }),

  // Responses
  H('Access-Control-Allow-Origin', 'response', 'CORS: which site may read this response from script. "*" allows any site, but not with credentials.', 'Access-Control-Allow-Origin: https://app.example.com'),
  H('Access-Control-Allow-Credentials', 'response', 'CORS: whether a credentialed request’s response may be read by the page.', 'Access-Control-Allow-Credentials: true'),
  H('Access-Control-Allow-Methods', 'response', 'CORS preflight answer: methods the real request may use.', 'Access-Control-Allow-Methods: GET, POST, PUT, DELETE'),
  H('Access-Control-Allow-Headers', 'response', 'CORS preflight answer: request headers that are allowed.', 'Access-Control-Allow-Headers: Content-Type, Authorization'),
  H('Access-Control-Expose-Headers', 'response', 'CORS: response headers (beyond the basic ones) that page scripts may read.', 'Access-Control-Expose-Headers: X-Total-Count, ETag'),
  H('Access-Control-Max-Age', 'response', 'CORS: how many seconds a preflight answer may be cached.', 'Access-Control-Max-Age: 600'),
  H('Location', 'response', 'Where to go next: the target of a redirect, or the new resource after 201 Created.', 'Location: /orders/1042'),
  H('Set-Cookie', 'response', 'Store a cookie. Scripts can never read this header from a response.', 'Set-Cookie: session=abc123; Path=/; Secure; HttpOnly; SameSite=Lax'),
  H('ETag', 'response', 'A version identifier for the resource, used with If-None-Match and If-Match.', 'ETag: "33a64df5"'),
  H('Last-Modified', 'response', 'When the resource last changed.', 'Last-Modified: Wed, 21 Oct 2025 07:28:00 GMT'),
  H('Expires', 'response', 'Date after which the response is stale (Cache-Control max-age wins if both are set).', 'Expires: Thu, 01 Jan 2026 00:00:00 GMT'),
  H('Age', 'response', 'Seconds the response has spent in a cache.', 'Age: 120'),
  H('Vary', 'response', 'Request headers that change the response, so caches keep separate copies.', 'Vary: Accept-Encoding, Accept-Language'),
  H('Content-Disposition', 'response', 'Show the body in the page or download it, and the file name to save as.', 'Content-Disposition: attachment; filename="report.pdf"'),
  H('Content-Language', 'response', 'The language of the content.', 'Content-Language: de-DE'),
  H('Content-Location', 'response', 'The URL of the exact representation that was returned.', 'Content-Location: /docs/guide.en.html'),
  H('Content-Range', 'response', 'Which bytes a 206 Partial Content response holds, out of the total.', 'Content-Range: bytes 0-1023/146515'),
  H('Accept-Ranges', 'response', 'Whether the server supports Range requests.', 'Accept-Ranges: bytes'),
  H('Allow', 'response', 'Methods the resource supports (sent with 405 Method Not Allowed).', 'Allow: GET, HEAD, OPTIONS'),
  H('Retry-After', 'response', 'How long to wait before trying again, after 429 or 503 (seconds or a date).', 'Retry-After: 120'),
  H('WWW-Authenticate', 'response', 'How to authenticate, sent with 401 Unauthorized.', 'WWW-Authenticate: Bearer realm="api", error="invalid_token"'),
  H('Proxy-Authenticate', 'response', 'How to authenticate with a proxy, sent with 407.', 'Proxy-Authenticate: Basic realm="proxy"'),
  H('Server', 'response', 'The server software. Often shortened or removed to reveal less.', 'Server: nginx'),
  H('Server-Timing', 'response', 'Timings from the server that browser developer tools can show.', 'Server-Timing: db;dur=53, app;dur=47.2'),
  H('Link', 'response', 'Links to related resources, such as preload hints or the next page of results.', 'Link: </app.css>; rel=preload; as=style'),
  H('Alt-Svc', 'response', 'Another protocol or address the same service is available on, such as HTTP/3.', 'Alt-Svc: h3=":443"; ma=86400'),
  H('Strict-Transport-Security', 'response', 'HSTS: always use HTTPS for this site for the given number of seconds.', 'Strict-Transport-Security: max-age=63072000; includeSubDomains; preload'),
  H('Content-Security-Policy', 'response', 'CSP: where the page may load scripts, styles, images and more from. A strong defence against XSS.', "Content-Security-Policy: default-src 'self'; img-src 'self' data:"),
  H('Content-Security-Policy-Report-Only', 'response', 'Like Content-Security-Policy, but only reports violations without blocking.', "Content-Security-Policy-Report-Only: default-src 'self'; report-to csp"),
  H('X-Content-Type-Options', 'response', '"nosniff" stops browsers from guessing a different type than Content-Type says.', 'X-Content-Type-Options: nosniff'),
  H('X-Frame-Options', 'response', 'Whether the page may be shown in a frame. Replaced by CSP frame-ancestors, but still widely sent.', 'X-Frame-Options: DENY'),
  H('Referrer-Policy', 'response', 'How much of the page address is sent in Referer to other sites.', 'Referrer-Policy: strict-origin-when-cross-origin'),
  H('Permissions-Policy', 'response', 'Which browser features (camera, geolocation…) the page and its frames may use.', 'Permissions-Policy: camera=(), geolocation=(self)'),
  H('Cross-Origin-Opener-Policy', 'response', 'COOP: isolates the page from windows of other sites it opens or that open it.', 'Cross-Origin-Opener-Policy: same-origin'),
  H('Cross-Origin-Embedder-Policy', 'response', 'COEP: only load cross-origin resources that explicitly allow it (needed for SharedArrayBuffer).', 'Cross-Origin-Embedder-Policy: require-corp'),
  H('Cross-Origin-Resource-Policy', 'response', 'CORP: which sites may embed this resource.', 'Cross-Origin-Resource-Policy: same-site'),
  H('Clear-Site-Data', 'response', 'Ask the browser to delete this site’s cookies, storage or cache, for example on logout.', 'Clear-Site-Data: "cookies", "storage"'),
  H('Timing-Allow-Origin', 'response', 'Which sites may see detailed timing information for this resource.', 'Timing-Allow-Origin: https://app.example.com'),
  H('Reporting-Endpoints', 'response', 'Named URLs where the browser sends reports such as CSP violations.', 'Reporting-Endpoints: csp="https://example.com/reports"'),
  H('X-XSS-Protection', 'response', 'Old switch for a filter that browsers have removed. Send 0 or leave it out; use CSP instead.', 'X-XSS-Protection: 0', { deprecated: true }),
  H('Refresh', 'response', 'Reload the page, or go to another URL, after some seconds. Not standardised as a header but widely supported.', 'Refresh: 5; url=https://example.com/'),
].map(item => ({ ...item, lower: item.name.toLowerCase() }))

const GROUP_LABELS = { request: 'Request', response: 'Response', both: 'Request and response' }

/** Notes shown next to a header name. */
function badge(item) {
  const notes = [GROUP_LABELS[item.group]]
  if (item.forbidden) notes.push('set by the browser, not by fetch()')
  if (item.deprecated) notes.push('deprecated')
  return notes.join(' · ')
}

/** The entry for a header name (any case), or null. Used by the HTTP client to explain headers. */
export function headerInfo(name) {
  const lower = String(name).toLowerCase()
  return ITEMS.find(item => item.lower === lower) || null
}

export const reference = {
  title: 'HTTP headers',
  searchLabel: 'Search headers by name or purpose',
  placeholder: 'cache, cors, cookie, content-type…',
  key: 'lower',
  primary: 'name',
  detail: 'description',
  code: 'example',
  badge,
  fields: ['name', 'description', 'example'],
  groups: Object.entries(GROUP_LABELS).map(([value, label]) => ({ value, label })),
  items: ITEMS,
  note: 'Common headers only; servers and services add many of their own (often starting with X-). Header names are not case-sensitive.',
}
