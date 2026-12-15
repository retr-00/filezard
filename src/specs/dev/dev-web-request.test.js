import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shellWords, cmdWords, looksLikeCmd, shellQuote, ShellError } from './dev-web-shell.js'
import {
  parseCurl, generateCurl, generateFetch, generateAxios, generateHttpie, generateCode, requestFromForm, parseHeaderLines,
  jsString, jsLiteral, jsonBodyValue, formBodyPairs, headerValue, isJsonType, requestSummary, emptyRequest,
  curlConverter, requestCodeGenerator, curlGenerator, fetchGenerator, axiosGenerator, httpieGenerator, RequestError, FORM_TYPE, TARGETS,
} from './dev-web-request.js'
import { specValues, visibleOptions } from '../util.js'

const AsyncFunction = (async () => {}).constructor
const parse = command => parseCurl(command).request

test('shell words: quotes, ANSI-C strings, continuations, comments', () => {
  assert.deepEqual(shellWords(`curl 'a b' "c \\"d\\" \\$e" f\\ g`).words, ['curl', 'a b', 'c "d" $e', 'f g'])
  assert.deepEqual(shellWords("curl $'it\\'s\\n\\u00e9\\x41\\303\\251'").words, ['curl', "it's\néAé"])
  assert.deepEqual(shellWords('curl \\\n  -H x \\\r\n  y').words, ['curl', '-H', 'x', 'y'])
  assert.deepEqual(shellWords("curl a'b'\"c\" # comment\n").words, ['curl', 'abc'])
  assert.deepEqual(shellWords('curl.exe `\n  -H x').words, ['curl.exe', '-H', 'x'])
  assert.deepEqual(shellWords("curl ''").words, ['curl', ''])
  const piped = shellWords('curl -s https://x.com/a?b=1&c=2 | jq .')
  assert.deepEqual(piped.words, ['curl', '-s', 'https://x.com/a?b=1'])
  assert.ok(piped.notes.includes('stopped'))
  assert.deepEqual(shellWords('curl https://x 2>&1').words, ['curl', 'https://x'])
  assert.ok(shellWords('curl -H "Authorization: Bearer $TOKEN" x').notes.includes('variables'))
  assert.throws(() => shellWords("curl 'open"), ShellError)
  assert.throws(() => shellWords('curl "open'), ShellError)
})

test('Windows cmd lines: ^ escapes and C runtime quoting', () => {
  const chrome = 'curl ^"https://example.com/api?a=1^&b=2^" ^\n  -H ^"accept: application/json^" ^\n  --data-raw ^"^{^\\^"name^\\^":^\\^"Ada^\\^"^}^"'
  assert.equal(looksLikeCmd(chrome), true)
  assert.deepEqual(cmdWords(chrome).words, ['curl', 'https://example.com/api?a=1&b=2', '-H', 'accept: application/json', '--data-raw', '{"name":"Ada"}'])
  assert.deepEqual(cmdWords('curl "a b" c\\\\d "e\\"f" "g""h"').words, ['curl', 'a b', 'c\\\\d', 'e"f', 'g"h'])
  assert.equal(looksLikeCmd("curl 'x'"), false)
})

test('shell quoting round-trips through the shell parser', () => {
  for (const word of ['simple', 'a b', "it's", '$HOME', '`x`', '"q"', 'line\nbreak', '', 'a=b', '~/x', '*', 'é ü 😀', '\\']) {
    assert.deepEqual(shellWords(`x ${shellQuote(word)}`).words, ['x', word], word)
  }
  assert.equal(shellQuote('https://example.com/a-b_c.d'), 'https://example.com/a-b_c.d')
  assert.equal(shellQuote("it's"), "'it'\\''s'")
})

test('curl: methods, headers, data, auth and flags', () => {
  const r = parse(`curl -sSL -XPOST 'https://api.example.com/x' -H 'Accept: application/json' -H "X-Empty;" -H 'Expect:' -d 'a=1' --data 'b=2' -u ada:secret -A 'MyAgent/1.0' -e https://ref.example -b 'sid=1; theme=dark' -k --compressed -m 30`)
  assert.equal(r.method, 'POST')
  assert.equal(r.url, 'https://api.example.com/x')
  assert.deepEqual(r.headers, [['Accept', 'application/json'], ['X-Empty', ''], ['User-Agent', 'MyAgent/1.0'], ['Referer', 'https://ref.example'], ['Cookie', 'sid=1; theme=dark'], ['Content-Type', FORM_TYPE]])
  assert.deepEqual(r.body, { type: 'text', text: 'a=1&b=2' })
  assert.deepEqual(r.auth, { user: 'ada', password: 'secret' })
  assert.deepEqual([r.followRedirects, r.insecure, r.compressed, r.timeout], [true, true, true, 30])

  assert.equal(parse('curl https://x.com -d x=1').method, 'POST')
  assert.equal(parse('curl -X put https://x.com').method, 'PUT')
  assert.equal(parse('curl -I https://x.com').method, 'HEAD')
  assert.equal(parse('curl --head https://x.com').method, 'HEAD')
  assert.equal(parse('curl --url https://x.com').url, 'https://x.com')
  const get = parse('curl -G https://x.com/s?q=1 -d a=1 --data-urlencode "b=c d&e"')
  assert.deepEqual([get.method, get.url, get.body], ['GET', 'https://x.com/s?q=1&a=1&b=c%20d%26e', null])
  assert.equal(parse('curl https://x.com --data-urlencode "=a b"').body.text, 'a%20b')
  const json = parse(`curl https://x.com --json '{"a":1}'`)
  assert.deepEqual(json.headers, [['Content-Type', 'application/json'], ['Accept', 'application/json']])
  assert.equal(parse(`curl https://x.com -H 'content-type: text/plain' -d 'hi'`).headers.length, 1)
  assert.deepEqual(parse('curl https://x.com --oauth2-bearer tok').headers, [['Authorization', 'Bearer tok']])
  assert.deepEqual(parse('curl https://x.com -r 0-499').headers, [['Range', 'bytes=0-499']])
  assert.deepEqual(parse('curl -u ada https://x.com').auth, { user: 'ada', password: null })
  assert.equal(parse('$ curl https://x.com').url, 'https://x.com')
})

test('curl: multipart forms', () => {
  const r = parse(`curl https://x.com/up -F 'name=Ada' -F 'photo=@me.jpg;type=image/jpeg' -F 'doc=@"my;file.pdf"' -F 'meta="a;b";type=application/json' --form-string 'raw=@not-a-file'`)
  assert.equal(r.method, 'POST')
  assert.deepEqual(r.body.parts, [
    { name: 'name', value: 'Ada' },
    { name: 'photo', file: 'me.jpg', contentType: 'image/jpeg' },
    { name: 'doc', file: 'my;file.pdf' },
    { name: 'meta', value: 'a;b', contentType: 'application/json' },
    { name: 'raw', value: '@not-a-file' },
  ])
  assert.deepEqual(r.headers, [])
})

test('curl: Chrome "Copy as cURL" for bash and for cmd', () => {
  const bash = `curl 'https://example.com/api/items' \\
  -H 'accept: application/json, text/plain, */*' \\
  -H 'content-type: application/json' \\
  --data-raw $'{"note":"it\\'s caf\\u00e9"}'`
  const r = parse(bash)
  assert.equal(r.method, 'POST')
  assert.equal(r.body.text, '{"note":"it\'s café"}')
  const cmd = 'curl ^"https://example.com/api/items^" ^\n  -H ^"content-type: application/json^" ^\n  --data-raw ^"^{^\\^"a^\\^":1^}^"'
  assert.deepEqual(parse(cmd).body, { type: 'text', text: '{"a":1}' })
})

test('curl: warnings and errors', () => {
  const warnings = command => parseCurl(command).warnings.join(' ')
  assert.match(warnings('curl https://x.com/a -d @data.json'), /reads the file "data\.json"/)
  assert.equal(parse('curl https://x.com/a -d @data.json').body.text, '<contents of data.json>')
  assert.match(warnings('curl example.com'), /no scheme/)
  assert.equal(parse('curl example.com').url, 'http://example.com')
  assert.match(warnings('curl https://x.com --digest -u a:b'), /Digest authentication cannot be converted/)
  assert.match(warnings('curl https://x.com --weird-flag'), /unknown option --weird-flag/)
  assert.match(warnings('curl https://a.com https://b.com'), /2 URLs/)
  assert.match(warnings('curl "https://x.com/[1-3]"'), /patterns/)
  assert.doesNotMatch(warnings('curl -g "https://x.com/[1-3]"'), /patterns/)
  assert.match(warnings('curl https://x.com | jq'), /Only the curl command was read/)
  assert.throws(() => parseCurl('wget https://x.com'), /starts with curl/)
  assert.throws(() => parseCurl('curl -H "a: b"'), /no URL/)
  assert.throws(() => parseCurl('curl https://x.com -H'), /needs a value/)
  assert.throws(() => parseCurl('Invoke-WebRequest -Uri https://x.com'), /PowerShell/)
  assert.throws(() => parseCurl(''), RequestError)
  assert.throws(() => parseCurl("curl 'https://x.com"), /never closed/)
  assert.throws(() => parseCurl('Hello world 123'), /starts with curl/)
})

// A varied set of requests, built by the parser and by the generator form.
const COMMANDS = [
  "curl https://example.com",
  "curl -X DELETE 'https://api.example.com/items/42' -H 'Authorization: Bearer t0k3n'",
  "curl -I https://example.com/file.zip -L",
  "curl 'https://api.example.com/search?q=caf%C3%A9&page=2' -H 'Accept: application/json' -H 'X-Empty;' --compressed -m 12.5",
  "curl https://api.example.com/login -d 'user=ada&pass=s%26cret' -u ada:p@ss:word",
  "curl https://api.example.com/items -H 'Content-Type: application/json' -d '{\"name\":\"Ada\",\"tags\":[\"a\",\"b\"],\"n\":1.5,\"ok\":true,\"none\":null}'",
  "curl -X PATCH https://api.example.com/items/1 --json '{\"done\":true}'",
  "curl https://api.example.com/raw -H 'Content-Type: text/plain' --data-raw $'line one\\nline \\'two\\''",
  "curl https://api.example.com/up -F name=Ada -F 'photo=@me.jpg;type=image/jpeg' --form-string 'note=@literal;text' -H 'X-Trace: 1'",
  "curl -X GET https://api.example.com/odd -d 'q=1'",
  "curl -X POST https://api.example.com/ping",
  "curl 'https://example.com/{a,b}' -g -k -u 'zoë:pässword'",
  "curl https://api.example.com/big -H 'Content-Type: application/json' -d '{\"id\":12345678901234567890}'",
  "curl https://api.example.com/dup -H 'X-A: 1' -H 'X-A: 2' -H 'Cookie: a=1'",
  "curl https://api.example.com/tricky -H 'X-Eq: =value' -H 'Content-Type: application/json' -d '{\"at\":\"@home\",\"a[b]\":\"x\",\"k:v\":\"=y\"}'",
  "curl https://api.example.com/tricky -d 'mail=%40me&x=1'",
]
const FORMS = [
  { method: 'POST', url: 'https://api.example.com/v1/items', headers: 'Accept: application/json', bodyType: 'json', body: '{"a": [1, {"b": "c"}]}', auth: 'bearer', token: 'abc', timeout: 5 },
  { method: 'PUT', url: 'https://api.example.com/form', headers: '', bodyType: 'form', body: 'name=Ada Lovelace\ncity=São Paulo & co', auth: 'basic', user: 'u', password: 'p' },
  { method: 'POST', url: 'https://api.example.com/upload', headers: 'X-Id: 7', bodyType: 'multipart', body: 'title=Hello\nfile=@report.pdf', followRedirects: true },
  { method: 'GET', url: 'https://api.example.com/q?x=1', headers: 'Accept: text/csv', bodyType: 'json', body: '{"ignored": true}' },
  { method: 'OPTIONS', url: 'https://api.example.com/', headers: 'Origin: https://a.example', bodyType: 'text', body: 'plain body\nwith "quotes" and \\ backslash', insecure: true, compressed: true },
]
const REQUESTS = [
  ...COMMANDS.map(parse),
  ...FORMS.map(form => {
    const { request, error } = requestFromForm(form)
    assert.equal(error, undefined, JSON.stringify(form))
    return request
  }),
]

test('curl round trip: parse(generate(request)) gives the same request', () => {
  for (const request of REQUESTS) {
    for (const multiline of [true, false]) {
      const command = generateCurl(request, { multiline })
      assert.deepEqual(parse(command), request, command)
    }
  }
  // And a command survives being tidied.
  for (const command of COMMANDS) assert.deepEqual(parse(generateCurl(parse(command))), parse(command))
})

// What a request really sends: headers as fetch() would see them, with auth turned into a header.
function effectiveHeaders(request, { dropContentType = false } = {}) {
  const list = request.headers.filter(([n]) => !(dropContentType && n.toLowerCase() === 'content-type')).map(([n, v]) => [n.toLowerCase(), v])
  if (request.auth && !headerValue(request, 'Authorization')) {
    const bytes = new TextEncoder().encode(`${request.auth.user}:${request.auth.password ?? ''}`)
    list.push(['authorization', `Basic ${btoa(String.fromCharCode(...bytes))}`])
  }
  return list.sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1))
}
const headerList = headers => {
  const list = Array.isArray(headers) ? headers : Object.entries(headers || {})
  return list.map(([n, v]) => [n.toLowerCase(), String(v)]).sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1))
}
const fileVariables = code => [...code.matchAll(/^\/\/ (\w+): the File/gm)].map(m => m[1])

function checkBody(request, sent) {
  if (!request.body) return assert.equal(sent, undefined)
  if (request.body.type === 'multipart') {
    assert.ok(sent instanceof FormData)
    const entries = [...sent.entries()]
    assert.deepEqual(entries.map(([name]) => name), request.body.parts.map(p => p.name))
    request.body.parts.forEach((part, k) => {
      const value = entries[k][1]
      if (part.file !== undefined) assert.equal(value.name, part.file)
      else if (part.contentType) assert.equal(value.type, part.contentType)
      else assert.equal(value, part.value)
    })
    return undefined
  }
  if (jsonBodyValue(request) !== undefined) return assert.deepEqual(typeof sent === 'string' ? JSON.parse(sent) : sent, JSON.parse(request.body.text))
  return assert.equal(sent, request.body.text)
}

test('fetch(): the generated code sends the same request', async () => {
  for (const request of REQUESTS) {
    const code = generateFetch(request)
    const calls = []
    const fakeFetch = async (url, init = {}) => { calls.push({ url, init }); return { status: 200, json: async () => ({}), text: async () => '' } }
    const vars = fileVariables(code)
    const run = new AsyncFunction('fetch', 'console', ...vars, code)
    await run(fakeFetch, { log() {} }, ...vars.map((v, k) => new File(['x'], `f${k}`)))
    assert.equal(calls.length, 1)
    const { url, init } = calls[0]
    assert.equal(url, request.url)
    assert.equal(init.method ?? 'GET', request.method)
    assert.deepEqual(headerList(init.headers), effectiveHeaders(request, { dropContentType: request.body?.type === 'multipart' }), code)
    checkBody(request, init.body)
    assert.equal(Boolean(init.signal), Boolean(request.timeout))
  }
})

test('Axios: the generated code sends the same request', async () => {
  for (const request of REQUESTS) {
    const code = generateAxios(request).replace("import axios from 'axios'\n", '')
    const calls = []
    const fakeAxios = async config => { calls.push(config); return { status: 200, data: {} } }
    const vars = fileVariables(code)
    await new AsyncFunction('axios', 'console', ...vars, code)(fakeAxios, { log() {} }, ...vars.map((v, k) => new File(['x'], `f${k}`)))
    const config = calls[0]
    assert.equal(config.method.toUpperCase(), request.method)
    assert.equal(config.url, request.url)
    const withAuth = { ...request, auth: null }
    assert.deepEqual(headerList(config.headers), effectiveHeaders(withAuth, { dropContentType: request.body?.type === 'multipart' }))
    if (request.auth && !headerValue(request, 'Authorization')) assert.deepEqual(config.auth, { username: request.auth.user, password: request.auth.password ?? '' })
    checkBody(request, config.data)
    assert.equal(config.timeout, request.timeout ? Math.round(request.timeout * 1000) : undefined)
  }
})

// A small HTTPie reader: enough of its syntax to check what our commands mean.
function readHttpie(command) {
  const words = shellWords(command).words
  assert.equal(words[0], 'http')
  const out = { method: null, url: null, headers: [], json: {}, hasJson: false, form: [], parts: [], raw: null, auth: null, follow: false, insecure: false, timeout: null, mode: 'json' }
  let k = 1
  for (; k < words.length && words[k].startsWith('-'); k++) {
    const w = words[k]
    if (w === '--follow') out.follow = true
    else if (w === '--verify=no') out.insecure = true
    else if (w.startsWith('--timeout=')) out.timeout = Number(w.slice(10))
    else if (w === '--form') out.mode = 'form'
    else if (w === '--multipart') out.mode = 'multipart'
    else if (w === '--raw') out.raw = words[++k]
    else if (w === '-a') out.auth = words[++k]
    else assert.fail(`unexpected flag ${w}`)
  }
  if (/^[A-Z]+$/.test(words[k])) out.method = words[k++]
  out.url = words[k++]
  for (; k < words.length; k++) {
    const item = words[k]
    // HTTPie takes the first separator, the longest one at that place; a backslash escapes.
    const m = /^((?:\\.|[^\\:=@;])*)(:=@|=@|:=|==|=|:|@|;)(.*)$/s.exec(item)
    assert.ok(m, item)
    const name = m[1].replace(/\\(.)/g, '$1')
    const sep = m[2]
    assert.ok(sep !== '=@' && sep !== ':=@', `"${item}" would make HTTPie read a file`)
    const value = m[3].replace(/^\\([=@])/, '$1')
    if (sep === ':') out.headers.push([name, value])
    else if (sep === ';') out.headers.push([name, ''])
    else if (sep === ':=') { out.json[name] = JSON.parse(value); out.hasJson = true }
    else if (sep === '@') {
      const [file, type] = value.split(';type=')
      out.parts.push(type ? { name, file, contentType: type } : { name, file })
    } else if (out.mode === 'json') { out.json[name] = value; out.hasJson = true } else if (out.mode === 'form') out.form.push([name, value])
    else out.parts.push({ name, value })
  }
  return out
}

test('HTTPie: the generated command means the same request', () => {
  for (const request of REQUESTS) {
    const { command } = generateHttpie(request)
    const h = readHttpie(command)
    const dataItems = h.hasJson || h.form.length || h.parts.length
    assert.equal(h.method ?? (dataItems ? 'POST' : 'GET'), request.method, command)
    assert.equal(h.url, request.url)
    assert.equal(h.follow, request.followRedirects)
    assert.equal(h.insecure, request.insecure)
    assert.equal(h.timeout, request.timeout)
    assert.equal(h.auth, request.auth ? (request.auth.password === null ? request.auth.user : `${request.auth.user}:${request.auth.password}`) : null)
    const type = headerValue(request, 'Content-Type')
    const sentHeaders = h.headers.map(([n, v]) => [n.toLowerCase(), v]).filter(([n]) => n !== 'content-type')
    assert.deepEqual(sentHeaders, request.headers.map(([n, v]) => [n.toLowerCase(), v]).filter(([n]) => n !== 'content-type'), command)
    if (!request.body) {
      assert.equal(dataItems || h.raw !== null, false)
    } else if (request.body.type === 'multipart') {
      assert.deepEqual(h.parts, request.body.parts)
    } else if (h.hasJson) {
      assert.deepEqual(h.json, JSON.parse(request.body.text))
      assert.ok(isJsonType(type))
    } else if (h.form.length) {
      assert.deepEqual(h.form, formBodyPairs(request))
    } else {
      assert.equal(h.raw, request.body.text)
      assert.equal(h.headers.find(([n]) => n.toLowerCase() === 'content-type')?.[1] ?? null, type)
    }
  }
})

test('JavaScript literals', () => {
  assert.equal(jsString("it's\n\t\\ \u2028"), "'it\\'s\\n\\t\\\\ \\u2028'")
  assert.equal(jsLiteral({ a: 1, 'b-c': [true, null, 'x'], class: {} }), "{\n  a: 1,\n  'b-c': [\n    true,\n    null,\n    'x',\n  ],\n  'class': {},\n}")
  for (const value of [{ a: 'x\'y"z', n: -1.5e-7, list: [[], {}, [1, [2]]] }, 'just text', 42, null, [1, 'two']]) {
    assert.deepEqual(new Function(`return (${jsLiteral(value)})`)(), value)
  }
})

test('JSON and form bodies are recognised; big numbers stay as text', () => {
  const big = parse("curl https://x.com -H 'Content-Type: application/json' -d '{\"id\":12345678901234567890}'")
  assert.equal(jsonBodyValue(big), undefined)
  assert.match(generateFetch(big), /body: '\{"id":12345678901234567890\}'/)
  const json = parse("curl https://x.com -H 'Content-Type: application/vnd.api+json' -d '{\"a\":1}'")
  assert.deepEqual(jsonBodyValue(json), { a: 1 })
  assert.deepEqual(formBodyPairs(parse('curl https://x.com -d "a=1&b=two%20words"')), [['a', '1'], ['b', 'two words']])
  assert.equal(formBodyPairs(parse('curl https://x.com -d "not a form"')), null)
})

test('form → request', () => {
  assert.deepEqual(parseHeaderLines('Accept: x\n\n# c\nX-A:  b : c '), { headers: [['Accept', 'x'], ['X-A', 'b : c']], problems: [] })
  assert.match(parseHeaderLines('no colon').problems[0], /not a header/)
  assert.match(parseHeaderLines('Bad Name: x').problems[0], /not a valid header name/)
  assert.match(requestFromForm({ method: 'GET', url: '' }).error, /Enter the URL/)
  assert.match(requestFromForm({ method: 'GET', url: 'ftp://x' }).error, /http/)
  assert.match(requestFromForm({ method: 'POST', url: 'https://x.com', bodyType: 'json', body: '{a:1}' }).error, /JSON body is not valid/)
  assert.match(requestFromForm({ method: 'GET', url: 'https://x.com', auth: 'bearer', token: ' ' }).error, /bearer token/)
  const form = requestFromForm({ method: 'POST', url: 'https://x.com', bodyType: 'form', body: 'a=1 2\nb=ü' }).request
  assert.deepEqual(form.body, { type: 'text', text: 'a=1%202&b=%C3%BC' })
  assert.deepEqual(form.headers, [['Content-Type', FORM_TYPE]])
  assert.equal(requestFromForm({ method: 'GET', url: 'https://x.com', bodyType: 'json', body: '{}' }).request.body, null)
  assert.equal(requestFromForm({ method: 'GET', url: 'https://x.com', timeout: '' }).request.timeout, null)
})

test('converter and generator specs', () => {
  const run = (input, o) => curlConverter.run(input, specValues(curlConverter, o))
  const out = run(curlConverter.input.sample)
  assert.match(out.output, /^const response = await fetch\('https:\/\/api\.example\.com\/v1\/orders\?status=open', \{/)
  assert.ok(out.table.rows.some(r => r[0] === 'Header: Authorization'))
  assert.match(run(curlConverter.input.sample, { target: 'httpie' }).output, /^http --follow POST /)
  assert.match(run(curlConverter.input.sample, { target: 'axios' }).output, /^import axios from 'axios'/)
  assert.match(run(curlConverter.input.sample, { target: 'curl', multiline: false }).output, /^curl 'https:\/\/api\.example\.com\/v1\/orders\?status=open' -H/)
  assert.match(run('Hello world 123').error, /starts with curl/)
  assert.match(run('curl https://x.com -d @a.json').note, /placeholder/)

  for (const [spec, start] of [[curlGenerator, /^curl https:\/\/api\.example\.com\/v1\/items \\/], [fetchGenerator, /^const response = await fetch/], [axiosGenerator, /^import axios/], [httpieGenerator, /^http --follow POST /]]) {
    assert.ok(!spec.options.some(o => o.key === 'target'), 'the preset fixes the target')
    const result = spec.run('', specValues(spec))
    assert.equal(result.error, undefined)
    assert.match(result.output, start)
  }
  const keys = (spec, o) => visibleOptions(spec, specValues(spec, o)).map(o => o.key)
  assert.ok(keys(curlGenerator, {}).includes('compressed'))
  assert.ok(!keys(fetchGenerator, {}).includes('followRedirects'))
  assert.ok(!keys(fetchGenerator, { method: 'GET' }).includes('body'))
  assert.ok(keys(fetchGenerator, { auth: 'basic' }).includes('password'))
  assert.match(fetchGenerator.run('', specValues(fetchGenerator, { bodyType: 'multipart', body: 'f=@a.png' })).note, /…File variable/)
  assert.match(requestCodeGenerator.run('', specValues(requestCodeGenerator, { url: 'nope' })).error, /http/)
  assert.deepEqual(requestSummary({ ...emptyRequest(), url: 'https://x.com', auth: { user: 'a', password: 'secret' } })[2], ['Basic authentication', 'a / ••••••'])
  assert.equal(generateCode(parse('curl https://x.com'), 'curl').code, 'curl https://x.com')
})

test('downloads are named after the language of the code', () => {
  const expected = { fetch: ['request.js', 'text/javascript'], axios: ['request.js', 'text/javascript'], httpie: ['request.sh', 'application/x-sh'], curl: ['request.sh', 'application/x-sh'] }
  assert.deepEqual(Object.keys(expected).sort(), TARGETS.map(t => t.value).sort(), 'every target is covered (there is no Python target)')
  for (const [target, [filename, type]] of Object.entries(expected)) {
    const converted = curlConverter.run(curlConverter.input.sample, specValues(curlConverter, { target }))
    assert.deepEqual([converted.filename, converted.type], [filename, type], `converter: ${target}`)
    const generated = requestCodeGenerator.run('', specValues(requestCodeGenerator, { target }))
    assert.deepEqual([generated.filename, generated.type], [filename, type], `generator: ${target}`)
  }
  for (const [spec, filename, type] of [[curlGenerator, 'request.sh', 'application/x-sh'], [fetchGenerator, 'request.js', 'text/javascript'], [axiosGenerator, 'request.js', 'text/javascript'], [httpieGenerator, 'request.sh', 'application/x-sh']]) {
    const result = spec.run('', specValues(spec))
    assert.deepEqual([result.filename, result.type], [filename, type])
  }
  assert.equal(curlConverter.run('Hello world 123', specValues(curlConverter)).filename, undefined, 'an error has nothing to download')
})

test('tokens and passwords are masked fields', () => {
  for (const spec of [requestCodeGenerator, curlGenerator, fetchGenerator]) {
    const type = key => spec.options.find(o => o.key === key).type
    assert.equal(type('token'), 'password')
    assert.equal(type('password'), 'password')
    assert.equal(type('user'), 'text', 'the user name is not secret')
  }
  const values = specValues(fetchGenerator, { auth: 'bearer', token: 'abc123' })
  assert.match(fetchGenerator.run('', values).output, /Bearer abc123/, 'the value is used exactly as before')
})

test('the body help follows the body type', () => {
  const body = requestCodeGenerator.options.find(o => o.key === 'body')
  const help = bodyType => body.help(specValues(requestCodeGenerator, { bodyType }))
  assert.equal(help('json'), 'A JSON object or array.')
  assert.equal(help('form'), 'One name=value per line; values are URL-encoded for you.')
  assert.equal(help('multipart'), 'One name=value per line; write name=@photo.jpg to upload a file.')
  assert.equal(help('text'), 'Sent as written, as text/plain unless you set a Content-Type header.')
  assert.equal(body.help({}), 'JSON, name=value lines or plain text, depending on the body type.')
  // What the multipart help promises: name=@file becomes a file part.
  const out = curlGenerator.run('', specValues(curlGenerator, { bodyType: 'multipart', body: 'note=hi\nphoto=@photo.jpg' }))
  assert.match(out.output, /-F 'note=hi'/)
  assert.match(out.output, /-F 'photo=@photo\.jpg'/)
})
