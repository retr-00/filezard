// HTML / CSS / JavaScript playground: builds the document that runs in the preview frame.
//
// Safety (see docs/adding-tools.md rule 5): the frame is <iframe sandbox="allow-scripts">
// without allow-same-origin, so the code cannot touch this page, its storage or cookies,
// open pop-ups, send forms or move the page itself. The document starts with a
// Content-Security-Policy that blocks requests for scripts, styles, images, fonts and data
// (fetch, XHR, WebSocket) from other addresses; only inline code and data:/blob: images work.
//
// What it cannot stop: code may still send the preview frame itself to another address
// (location.href = …, a <meta http-equiv="refresh">), which contacts that site with whatever
// the code puts in the address, and browser features outside CSP (WebRTC) can reach the
// network too. No CSP directive governs a frame navigating itself. So the copy says so, the
// document asks for no Referer to be sent, and the bridge reports when the frame starts to
// leave its page, so the playground can put the preview back (see createLeaveGuard).
//
// A small bridge script, which runs before the user's code, forwards console output and
// errors to the page with postMessage, turns alert/confirm/prompt into console lines, and
// keeps link clicks and form posts in the preview. The user's JavaScript travels inside a
// JSON string and runs as a script element the bridge creates, so no sequence in it (such as
// "</script>") can break the document.

export const PLAYGROUND_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:"
export const MESSAGE_SOURCE = 'filezard-playground'
export const MAX_MESSAGES = 500

// Runs first in the frame. Kept to ES2017 so every current browser runs it. __RUN__ is replaced.
export const BRIDGE = `(function () {
  var RUN = __RUN__;
  var host = parent;
  var sent = 0;
  var counts = {};
  var timers = {};
  function send(level, text) {
    if (sent > ${MAX_MESSAGES}) return;
    sent++;
    if (sent > ${MAX_MESSAGES}) { level = 'warn'; text = 'Console output stopped after ${MAX_MESSAGES} messages.'; }
    if (text.length > 10000) text = text.slice(0, 10000) + ' …';
    host.postMessage({ source: '${MESSAGE_SOURCE}', run: RUN, level: level, text: text }, '*');
  }
  function leaving() {
    host.postMessage({ source: '${MESSAGE_SOURCE}', run: RUN, level: 'leave', text: '' }, '*');
  }
  window.addEventListener('beforeunload', leaving, true);
  window.addEventListener('pagehide', leaving, true);
  function format(value, depth, seen) {
    depth = depth || 0;
    seen = seen || [];
    var type = typeof value;
    if (value === null) return 'null';
    if (type === 'undefined') return 'undefined';
    if (type === 'string') return depth ? JSON.stringify(value) : value;
    if (type === 'number' || type === 'boolean') return String(value);
    if (type === 'bigint') return String(value) + 'n';
    if (type === 'symbol') return value.toString();
    if (type === 'function') return '[Function: ' + (value.name || 'anonymous') + ']';
    if (value instanceof Error) return (value.name || 'Error') + ': ' + value.message;
    if (seen.indexOf(value) !== -1) return '[Circular]';
    if (depth > 3) return Array.isArray(value) ? '[…]' : '{…}';
    seen = seen.concat([value]);
    try {
      if (typeof Node !== 'undefined' && value instanceof Node) {
        return value.nodeType === 1 ? '<' + value.tagName.toLowerCase() + (value.id ? '#' + value.id : '') + '>' : value.nodeName;
      }
      if (value instanceof Date) return isNaN(value) ? 'Invalid Date' : value.toISOString();
      if (value instanceof RegExp) return String(value);
      if (typeof Map !== 'undefined' && value instanceof Map) {
        var entries = [];
        value.forEach(function (v, k) { if (entries.length < 100) entries.push(format(k, depth + 1, seen) + ' => ' + format(v, depth + 1, seen)); });
        return 'Map(' + value.size + ') {' + entries.join(', ') + '}';
      }
      if (typeof Set !== 'undefined' && value instanceof Set) {
        var items = [];
        value.forEach(function (v) { if (items.length < 100) items.push(format(v, depth + 1, seen)); });
        return 'Set(' + value.size + ') {' + items.join(', ') + '}';
      }
      if (Array.isArray(value)) {
        var list = value.slice(0, 100).map(function (v) { return format(v, depth + 1, seen); });
        if (value.length > 100) list.push('… ' + (value.length - 100) + ' more');
        return '[' + list.join(', ') + ']';
      }
      var keys = Object.keys(value);
      var name = value.constructor && value.constructor.name && value.constructor.name !== 'Object' ? value.constructor.name + ' ' : '';
      var parts = keys.slice(0, 100).map(function (key) {
        var v;
        try { v = value[key]; } catch (e) { v = '[unreadable]'; }
        return (/^[A-Za-z_$][\\w$]*$/.test(key) ? key : JSON.stringify(key)) + ': ' + format(v, depth + 1, seen);
      });
      if (keys.length > 100) parts.push('…');
      return name + '{' + parts.join(', ') + '}';
    } catch (e) {
      return '[unreadable]';
    }
  }
  function line(args) {
    return Array.prototype.map.call(args, function (a) { return format(a); }).join(' ');
  }
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    var original = console[level];
    console[level] = function () {
      send(level, line(arguments));
      try { original.apply(console, arguments); } catch (e) {}
    };
  });
  console.table = function () { send('log', line(arguments)); };
  console.dir = function (v) { send('log', format(v)); };
  console.assert = function (ok) { if (!ok) send('error', 'Assertion failed' + (arguments.length > 1 ? ': ' + line(Array.prototype.slice.call(arguments, 1)) : '')); };
  console.count = function (label) { label = label === undefined ? 'default' : String(label); counts[label] = (counts[label] || 0) + 1; send('log', label + ': ' + counts[label]); };
  console.time = function (label) { timers[label === undefined ? 'default' : String(label)] = Date.now(); };
  console.timeEnd = function (label) {
    label = label === undefined ? 'default' : String(label);
    if (timers[label] !== undefined) { send('log', label + ': ' + (Date.now() - timers[label]) + ' ms'); delete timers[label]; }
  };
  console.clear = function () { host.postMessage({ source: '${MESSAGE_SOURCE}', run: RUN, level: 'clear', text: '' }, '*'); };
  window.addEventListener('error', function (event) {
    var where = event.lineno ? ' (line ' + event.lineno + (event.colno ? ', column ' + event.colno : '') + ')' : '';
    var message = event.error && event.error.name ? event.error.name + ': ' + event.error.message : String(event.message || 'Error').replace(/^Uncaught /, '');
    send('error', message + where);
  });
  window.addEventListener('unhandledrejection', function (event) {
    send('error', 'Unhandled promise rejection: ' + format(event.reason));
  });
  window.alert = function (message) { send('info', 'alert: ' + format(message)); };
  window.confirm = function (message) { send('info', 'confirm: ' + format(message) + ' (answered Cancel)'); return false; };
  window.prompt = function (message) { send('info', 'prompt: ' + format(message) + ' (answered Cancel)'); return null; };
  document.addEventListener('click', function (event) {
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (link && link.getAttribute('href').charAt(0) !== '#') {
      event.preventDefault();
      send('info', 'Links do not open from the preview: ' + link.getAttribute('href'));
    }
  }, true);
  document.addEventListener('submit', function (event) {
    event.preventDefault();
    send('info', 'Forms are not sent from the preview.');
  }, true);
})();`

/** How soon after a reload leaving again counts as a loop (code that navigates as soon as it runs). */
export const RELOAD_LOOP_MS = 3000

/** Console lines the playground shows when the preview leaves its page. */
export const PREVIEW_RELOADED = 'Your code sent the preview to another address, so it was reloaded from your code. That site may already have received the request, including anything the code put in the address.'
export const PREVIEW_STOPPED = 'The preview left its page again straight after it was reloaded, so it was stopped. Press Run to start it again.'

/**
 * Decides what to do when the preview frame starts to leave its page (the bridge's 'leave'
 * message): 'reload' it from the code, or 'stop' it when it leaves again within loopMs of the
 * last reload, which would otherwise repeat for ever, sending a request every time. Each frame
 * (its window, or any object standing for it) counts once, as both beforeunload and pagehide
 * report the same departure. reset() when the code is run again.
 */
export function createLeaveGuard({ loopMs = RELOAD_LOOP_MS, now = () => Date.now() } = {}) {
  let lastReload = -Infinity
  const handled = new WeakSet()
  return {
    reset() { lastReload = -Infinity },
    left(frame) {
      if (!frame || typeof frame !== 'object' || handled.has(frame)) return null
      handled.add(frame)
      const t = now()
      if (t - lastReload < loopMs) return 'stop'
      lastReload = t
      return 'reload'
    },
  }
}

/** A JavaScript string literal that is safe inside an HTML <script> element. */
export function scriptSafeString(text) {
  return JSON.stringify(text).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

/** CSS that cannot end its <style> element early. */
export function styleSafe(css) {
  return css.replace(/<\/style/gi, '<\\/style')
}

/**
 * The srcdoc for the preview frame. run: a token the page checks on every message,
 * so output from an earlier run is ignored.
 */
export function buildPlaygroundDocument({ html = '', css = '', js = '', run = 'run' } = {}) {
  const bridge = BRIDGE.replace('__RUN__', scriptSafeString(String(run)))
  const runner = js.trim()
    ? `<script>(function () { var s = document.createElement('script'); s.textContent = ${scriptSafeString(`${js}\n//# sourceURL=playground.js`)}; document.body.appendChild(s); })();</script>`
    : ''
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${PLAYGROUND_CSP}">` +
    '<meta name="referrer" content="no-referrer">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<script>${bridge}</script>` +
    `<style>${styleSafe(css)}</style>` +
    `</head><body>${html}${runner}</body></html>`
}

/** The page as a standalone .html file to download (no bridge, no CSP: it is the user's own page). */
export function buildDownloadDocument({ html = '', css = '', js = '', title = 'Playground' } = {}) {
  const escapedTitle = title.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch])
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapedTitle}</title>`,
    css.trim() ? `<style>\n${styleSafe(css)}\n</style>` : '',
    '</head>',
    '<body>',
    html,
    js.trim() ? `<script>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>` : '',
    '</body>',
    '</html>',
  ].filter(line => line !== '').join('\n') + '\n'
}

export const EXAMPLES = {
  html: {
    html: '<main class="card">\n  <h1>Hello, playground</h1>\n  <p>Edit the HTML, CSS and JavaScript, then press Run.</p>\n  <button id="count">Clicked 0 times</button>\n</main>',
    css: 'body {\n  font-family: system-ui, sans-serif;\n  display: grid;\n  place-items: center;\n  min-height: 100vh;\n  margin: 0;\n  background: linear-gradient(135deg, #eef2ff, #fdf2f8);\n}\n\n.card {\n  background: #fff;\n  padding: 24px 28px;\n  border-radius: 16px;\n  box-shadow: 0 10px 30px rgb(0 0 0 / 0.08);\n  text-align: center;\n}\n\nbutton {\n  font: inherit;\n  padding: 8px 16px;\n  border: 0;\n  border-radius: 999px;\n  background: #4f46e5;\n  color: #fff;\n  cursor: pointer;\n}',
    js: "let clicks = 0\nconst button = document.getElementById('count')\n\nbutton?.addEventListener('click', () => {\n  clicks++\n  button.textContent = `Clicked ${clicks} time${clicks === 1 ? '' : 's'}`\n  console.log('click number', clicks)\n})",
  },
  css: {
    html: '<div class="stack">\n  <div class="box">One</div>\n  <div class="box">Two</div>\n  <div class="box">Three</div>\n</div>\n<p class="note">Change the CSS on the left to restyle these boxes.</p>',
    css: '.stack {\n  display: flex;\n  gap: 12px;\n  padding: 24px;\n  flex-wrap: wrap;\n}\n\n.box {\n  flex: 1 1 120px;\n  padding: 32px 16px;\n  border-radius: 12px;\n  text-align: center;\n  font: 600 18px/1 system-ui, sans-serif;\n  color: #fff;\n  background: #0ea5e9;\n  transition: transform 0.2s;\n}\n\n.box:nth-child(2) { background: #8b5cf6; }\n.box:nth-child(3) { background: #f97316; }\n.box:hover { transform: translateY(-4px) rotate(-2deg); }\n\n.note {\n  font-family: system-ui, sans-serif;\n  color: #555;\n  padding: 0 24px;\n}',
    js: '',
  },
  js: {
    html: '',
    css: '',
    js: "// Write JavaScript and press Run (Ctrl+Enter). Output appears in the console below.\nconst prices = [4.5, 12, 7.25]\nconst total = prices.reduce((sum, p) => sum + p, 0)\nconsole.log('Total:', total.toFixed(2))\n\nconst user = { name: 'Ada', languages: ['en', 'fr'], joined: new Date(0) }\nconsole.log(user)\n\nconst wait = ms => new Promise(resolve => setTimeout(resolve, ms))\nwait(300).then(() => console.info('Done after 300 ms'))\n\nconsole.warn('Warnings and errors show in colour')",
  },
}
