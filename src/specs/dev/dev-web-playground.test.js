import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PLAYGROUND_CSP, MESSAGE_SOURCE, MAX_MESSAGES, BRIDGE, scriptSafeString, styleSafe, buildPlaygroundDocument, buildDownloadDocument, EXAMPLES,
  createLeaveGuard, RELOAD_LOOP_MS, PREVIEW_RELOADED, PREVIEW_STOPPED,
} from './dev-web-playground.js'

test('the content security policy is exactly the required one', () => {
  assert.equal(PLAYGROUND_CSP, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:")
})

test('document order: CSP first, then the bridge, the CSS, the HTML and the user script', () => {
  const doc = buildPlaygroundDocument({ html: '<p id="x">hi</p>', css: 'p{color:red}', js: 'console.log(1)', run: 'r1' })
  const at = s => doc.indexOf(s)
  assert.ok(doc.startsWith('<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"'))
  assert.equal(doc.match(/Content-Security-Policy/g).length, 1)
  assert.ok(at(`content="${PLAYGROUND_CSP}"`) > 0)
  assert.ok(at('Content-Security-Policy') < at('<script>(function () {\n  var RUN'))
  assert.ok(at('var RUN = "r1"') < at('<style>p{color:red}</style>'))
  assert.ok(at('<style>') < at('<p id="x">hi</p>'))
  assert.ok(at('<p id="x">hi</p>') < at("document.createElement('script')"))
  assert.ok(doc.endsWith('</body></html>'))
  assert.ok(!buildPlaygroundDocument({ html: 'x' }).includes("createElement('script')"), 'no runner without JavaScript')
})

test('user code cannot break out of its script or style element', () => {
  const nasty = 'const a = "</script><script>alert(1)</script>"\n// <!-- <script>\nconst b = `\u2028`'
  const doc = buildPlaygroundDocument({ js: nasty, css: 'p::after{content:"</style><script>x</script>"}', run: '</script>' })
  // The style element ends only at its own end tag; inside it, "<script>" is just text.
  assert.equal(doc.match(/<\/style>/gi).length, 1)
  const withoutStyle = doc.replace(/<style>[\s\S]*?<\/style>/, '<style></style>')
  // Only our two script elements exist.
  assert.equal(withoutStyle.match(/<\/script>/gi).length, 2)
  assert.equal(withoutStyle.match(/<script>/gi).length, 2)
  assert.ok(!doc.slice(doc.indexOf('<body>')).includes('<!--'))
  // The JSON literal in the runner gives back exactly the user's code.
  const literal = doc.match(/s\.textContent = ("(?:[^"\\]|\\.)*");/)[1]
  assert.equal(JSON.parse(literal), `${nasty}\n//# sourceURL=playground.js`)
  assert.equal(scriptSafeString('</script>'), '"\\u003c/script>"')
  assert.equal(styleSafe('a</STYLE>b'), 'a<\\/style>b')
})

// Runs the bridge with stand-ins for the browser objects it touches.
function runBridge(run = 'run-1') {
  const messages = []
  const listeners = {}
  const docListeners = {}
  const fakeConsole = { log() {}, info() {}, warn() {}, error() {}, debug() {} }
  const win = {
    addEventListener: (type, fn) => { listeners[type] = fn },
  }
  const doc = { addEventListener: (type, fn) => { docListeners[type] = fn } }
  const parent = { postMessage: (data, origin) => messages.push({ ...data, origin }) }
  const code = BRIDGE.replace('__RUN__', JSON.stringify(run))
  new Function('window', 'document', 'console', 'parent', code)(win, doc, fakeConsole, parent)
  return { messages, listeners, docListeners, console: fakeConsole, window: win }
}

test('the bridge forwards console output, formatted safely', () => {
  const { messages, console: c } = runBridge('abc')
  const cyclic = { name: 'Ada', list: [1, 'two', null, undefined], nested: { deep: { deeper: { deepest: { x: 1 } } } } }
  cyclic.self = cyclic
  c.log('plain', 42, true, cyclic)
  c.warn(new Map([['a', 1]]), new Set([1, 2]), [1, [2, [3]]])
  c.error(new TypeError('bad thing'), function named() {}, Symbol('s'), 10n, new Date(0), /re/g)
  c.count('x')
  c.count('x')
  c.assert(1 === 2, 'math', 'broke')
  c.clear()
  assert.deepEqual(messages.map(m => [m.source, m.run, m.origin]), Array(7).fill([MESSAGE_SOURCE, 'abc', '*']))
  assert.equal(messages[0].level, 'log')
  assert.equal(messages[0].text, 'plain 42 true {name: "Ada", list: [1, "two", null, undefined], nested: {deep: {deeper: {deepest: {…}}}}, self: [Circular]}')
  assert.equal(messages[1].text, 'Map(1) {"a" => 1} Set(2) {1, 2} [1, [2, [3]]]')
  assert.equal(messages[2].text, 'TypeError: bad thing [Function: named] Symbol(s) 10n 1970-01-01T00:00:00.000Z /re/g')
  assert.equal(messages[2].level, 'error')
  assert.deepEqual([messages[3].text, messages[4].text], ['x: 1', 'x: 2'])
  assert.deepEqual([messages[5].level, messages[5].text], ['error', 'Assertion failed: math broke'])
  assert.equal(messages[6].level, 'clear')
})

test('the bridge reports errors, replaces dialogs and keeps links and forms in the preview', () => {
  const { messages, listeners, docListeners, window: win } = runBridge()
  listeners.error({ message: 'Uncaught ReferenceError: x is not defined', lineno: 3, colno: 7, error: { name: 'ReferenceError', message: 'x is not defined' } })
  listeners.error({ message: 'Uncaught SyntaxError: Unexpected token', lineno: 1 })
  listeners.unhandledrejection({ reason: new Error('nope') })
  assert.deepEqual(messages.map(m => m.text), ['ReferenceError: x is not defined (line 3, column 7)', 'SyntaxError: Unexpected token (line 1)', 'Unhandled promise rejection: Error: nope'])
  assert.equal(win.confirm('sure?'), false)
  assert.equal(win.prompt('name?'), null)
  win.alert('hi')
  assert.deepEqual(messages.slice(3).map(m => m.text), ['confirm: sure? (answered Cancel)', 'prompt: name? (answered Cancel)', 'alert: hi'])
  let prevented = 0
  const link = href => ({ getAttribute: () => href })
  docListeners.click({ target: { closest: () => link('https://example.com') }, preventDefault: () => prevented++ })
  docListeners.click({ target: { closest: () => link('#section') }, preventDefault: () => prevented++ })
  docListeners.submit({ preventDefault: () => prevented++ })
  assert.equal(prevented, 2)
  assert.match(messages.at(-2).text, /Links do not open from the preview: https:\/\/example\.com/)
  assert.match(messages.at(-1).text, /Forms are not sent/)
})

test('the bridge stops after too many messages and shortens huge ones', () => {
  const { messages, console: c } = runBridge()
  for (let k = 0; k < MAX_MESSAGES + 50; k++) c.log(k)
  assert.equal(messages.length, MAX_MESSAGES + 1)
  assert.equal(messages.at(-1).text, `Console output stopped after ${MAX_MESSAGES} messages.`)
  const other = runBridge()
  other.console.log('x'.repeat(20000))
  assert.equal(other.messages[0].text.length, 10002)
})

test('the downloaded page is the user’s own code, with scripts that cannot close early', () => {
  const page = buildDownloadDocument({ html: '<p>Hi</p>', css: 'p{color:red}', js: 'const s = "</script>"', title: 'My <demo>' })
  assert.equal(page, '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>My &lt;demo&gt;</title>\n<style>\np{color:red}\n</style>\n</head>\n<body>\n<p>Hi</p>\n<script>\nconst s = "<\\/script>"\n</script>\n</body>\n</html>\n')
  assert.ok(!page.includes('Content-Security-Policy'))
  assert.ok(!buildDownloadDocument({ html: 'x' }).includes('<script>'))
})

test('the examples are complete', () => {
  for (const mode of ['html', 'css', 'js']) {
    for (const part of ['html', 'css', 'js']) assert.equal(typeof EXAMPLES[mode][part], 'string')
    assert.doesNotThrow(() => new Function(EXAMPLES[mode].js), mode)
  }
})

test('the bridge tells the page when the preview starts to leave its page', () => {
  const { messages, listeners } = runBridge('r9')
  assert.equal(typeof listeners.beforeunload, 'function')
  assert.equal(typeof listeners.pagehide, 'function')
  listeners.beforeunload()
  listeners.pagehide()
  assert.deepEqual(messages.map(m => [m.source, m.run, m.level]), [[MESSAGE_SOURCE, 'r9', 'leave'], [MESSAGE_SOURCE, 'r9', 'leave']])
})

test('the leave guard reloads the preview, stops a loop, and counts each frame once', () => {
  let t = 0
  const guard = createLeaveGuard({ now: () => t })
  const [a, b, c, d] = [{}, {}, {}, {}]
  assert.equal(guard.left(a), 'reload')
  assert.equal(guard.left(a), null, 'beforeunload and pagehide of one frame count once')
  t = 1000
  assert.equal(guard.left(b), 'stop', 'leaving again straight after a reload is a loop')
  guard.reset()
  t = 1500
  assert.equal(guard.left(c), 'reload', 'Run starts afresh')
  t = 1500 + RELOAD_LOOP_MS
  assert.equal(guard.left(d), 'reload', 'leaving again later, after a click, reloads again')
  assert.equal(guard.left(null), null)
  assert.equal(guard.left('frame'), null)
  assert.match(PREVIEW_RELOADED, /reloaded from your code\. That site may already have received the request/)
  assert.match(PREVIEW_STOPPED, /stopped\. Press Run to start it again\./)
})

test('the preview asks for no Referer, right after its content security policy', () => {
  const doc = buildPlaygroundDocument({ html: 'x', run: 'r' })
  const at = s => doc.indexOf(s)
  assert.ok(at('<meta name="referrer" content="no-referrer">') > at('Content-Security-Policy'))
  assert.ok(at('<meta name="referrer" content="no-referrer">') < at('<script>'))
})

test('the playgrounds do not promise what the sandbox cannot do', async () => {
  const { default: entries } = await import('../../registry/parts/dev-web.js')
  for (const id of ['html-playground', 'css-playground', 'javascript-playground']) {
    const entry = entries.find(e => e.id === id)
    const text = [entry.desc, ...entry.guide.steps, ...entry.guide.features].join(' ')
    assert.doesNotMatch(text, /network access|cannot load anything|no network|offline/i, id)
    assert.ok(entry.guide.features.includes('Sandboxed: cannot reach this page or your files'), id)
  }
})


test('the playground starter script still runs after replacing the example HTML', () => {
  const run = new Function('document', EXAMPLES.html.js)
  assert.doesNotThrow(() => run({ getElementById: () => null }))
})
