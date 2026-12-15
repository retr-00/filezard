// User-Agent parser (TextTool spec) built on bowser (MIT). Reads one or many
// User-Agent strings, one per line; with an empty input it reads this
// browser's own string. A User-Agent is text the client chooses to send, so
// every result is what the string claims, not a verified fact.
//
// On top of bowser: versions that browsers freeze are shown as a range (osDisplay),
// bots and scripts bowser does not know are named from their own token, in-app
// browsers are named (app), and Firefox's engine version comes from "rv:".
// parseUserAgent() is also used by dev-misc-browser-info.js: keep its fields.
import Bowser from 'bowser'

const BOT_PATTERN = /bot\b|crawler|spider|slurp|bingpreview|facebookexternalhit|embedly|whatsapp\/|curl\/|wget\/|python-requests|python-urllib|httpclient|okhttp|go-http-client|java\/|libwww|headlesschrome|phantomjs|lighthouse|axios\/|node-fetch|postmanruntime|scrapy|undici|dart\/|^(?:node(?:\.js)?|deno|bun)(?:\/|$)/i

// "Cubot" is a phone maker ("Android 9; Cubot X19"), not a crawler: it is taken out before the bot test.
const NOT_BOT_WORDS = /\bcubot\b/gi

const DEVICE_NAMES = { desktop: 'Desktop', mobile: 'Phone', tablet: 'Tablet', tv: 'TV', bot: 'Bot' }

// Apps that open links in their own browser and say so in the string.
const APPS = [
  ['Messenger', /FBAN\/Messenger|FB_IAB\/(?:Orca|MESSENGER)/i],
  ['Facebook', /\bFBAN\/|\bFB_IAB\/|\bFBAV\//],
  ['Instagram', /\bInstagram \d/],
  ['TikTok', /musical_ly|\btrill_\d|BytedanceWebview/i],
  ['WeChat', /MicroMessenger\//],
  ['LINE', /\bLine\/\d/],
  ['Snapchat', /\bSnapchat\/\d/],
  ['LinkedIn', /LinkedInApp/],
  ['Google app', /\bGSA\/\d/],
]

/** Human OS name: "Windows 10 or 11", "macOS 10.15 (Catalina)", "Android 14". */
function osLabel(os) {
  if (!os.name) return ''
  if (os.name === 'Windows' && os.version === 'NT 10.0') return 'Windows 10 or 11'
  if (os.versionName && os.name === 'Windows') return `Windows ${os.versionName}`
  const version = os.version || ''
  return [os.name, version, os.versionName && os.versionName !== version ? `(${os.versionName})` : ''].filter(Boolean).join(' ')
}

// Browsers stopped updating some OS versions in the string: every Mac since 10.15
// sends "10_15_7" (Chrome, Edge, Safari) or "10.15" (Firefox), and Chrome on Android
// sends "Android 10; K" for every phone.
const isFrozenMac = os => os.name === 'macOS' && (os.version === '10.15.7' || os.version === '10.15')
const isReducedAndroid = ua => /Android 10; K\)/.test(ua)

/**
 * The OS as it should be shown: like osLabel, but a version the browser has frozen
 * reads as a range ("macOS 10.15 or later") instead of a version that is usually wrong.
 */
function osDisplay(ua, os) {
  if (isFrozenMac(os)) return 'macOS 10.15 or later'
  if (os.name === 'Android' && isReducedAndroid(ua)) return 'Android (version hidden)'
  return osLabel(os)
}

/** The OS version exactly as written in the string (iOS 26 Safari writes 18_x; bowser reads the real one from Version/). */
function osVersionInString(ua, os) {
  if (os.name === 'iOS') {
    const m = /OS (\d+(?:_\d+)*) like Mac OS X/i.exec(ua)
    if (m) return m[1].replace(/_/g, '.')
  }
  return os.version || ''
}

/** Notes about parts of the string that browsers deliberately freeze or hide. */
function reducedNotes(ua, parsed) {
  const notes = []
  if (/Windows NT 10\.0/.test(ua)) notes.push('Windows 10 and Windows 11 both send "Windows NT 10.0", so the string cannot tell them apart.')
  if (isFrozenMac(parsed.os)) notes.push('Browsers freeze macOS at 10.15 in the User-Agent, so the real macOS version is usually newer.')
  if (isReducedAndroid(ua)) notes.push('This is Chrome\'s reduced User-Agent: "Android 10; K" hides the real Android version and phone model.')
  if (parsed.os.name === 'iOS' && parsed.os.version && parsed.os.version !== osVersionInString(ua, parsed.os)) {
    notes.push('Since iOS 26, Safari keeps an 18.x system version in the string; the real one is read from the Safari version.')
  }
  if (parsed.browser.name && /Chrome|Edge|Opera|Samsung/.test(parsed.browser.name) && /\.0\.0\.0/.test(parsed.browser.version || '')) {
    notes.push('Chromium browsers send only the major version (the rest reads 0.0.0).')
  }
  return notes
}

const NAME_CHAR = /[\w.-]/
const NAME_TAIL = /[\w-]{0,40}/y
const VERSION_TAIL = /\/v?(\d[\w.]{0,30})/y

/**
 * Name and version of a client bowser does not know. For a bot: the token with
 * "bot", "crawler" or "spider" in it ("AhrefsBot/7.0"). Otherwise the first product
 * token of a string that does not start with Mozilla ("curl/8.4.0", "MyApp/1.0");
 * only a bot may go without a version ("node"), so plain words are not taken for names.
 * Every step is linear in the length of the string (lines can be very long).
 */
function clientToken(ua, bot) {
  const text = ua.replace(NOT_BOT_WORDS, '')
  const hit = bot ? /bot(?![A-Za-z0-9_])|crawler|spider/i.exec(text) : null
  if (hit) {
    // Walk back to the start of the token (at most 60 characters), then on to its first letter.
    let start = hit.index
    while (start > 0 && hit.index - start < 60 && NAME_CHAR.test(text[start - 1])) start--
    while (start < hit.index && !/[A-Za-z]/.test(text[start])) start++
    const from = hit.index + hit[0].length
    NAME_TAIL.lastIndex = from
    const end = from + NAME_TAIL.exec(text)[0].length
    VERSION_TAIL.lastIndex = end
    return { name: text.slice(start, end), version: VERSION_TAIL.exec(text)?.[1] || '' }
  }
  if (/^mozilla\//i.test(ua)) return null
  const first = /^([A-Za-z][\w.+-]{0,60})(?:\/v?(\d[\w.]{0,30}))?(?=[\s;(,]|$)/.exec(ua)
  return first && (bot || first[2]) ? { name: first[1], version: first[2] || '' } : null
}

/** Parses one User-Agent string into plain fields, or null for an empty string. */
export function parseUserAgent(input) {
  const ua = String(input ?? '').trim()
  if (!ua) return null
  const r = Bowser.parse(ua)
  const bot = r.platform.type === 'bot' || BOT_PATTERN.test(ua.replace(NOT_BOT_WORDS, ''))

  // For a string it does not know, bowser guesses from the text before a slash: "Mozilla 5.0"
  // (every browser starts with it) or several tokens at once ("MyApp/1.0 CFNetwork" for
  // "MyApp/1.0 CFNetwork/1399 Darwin/22.1.0"). Those guesses are replaced by the client's own token.
  const guess = r.browser.name || ''
  let browser = guess === 'Mozilla' || guess.includes('/') ? '' : guess
  let browserVersion = browser ? r.browser.version || '' : ''
  if (!browser) {
    const client = clientToken(ua, bot)
    if (client) { browser = client.name; browserVersion = client.version }
  }

  // In-app browsers. On iOS a string with no "Safari/" token is a web view inside an
  // app (or a Home Screen web app), which bowser reports as Safari; on Android "; wv)" marks a WebView.
  const namedApp = bot ? '' : APPS.find(([, pattern]) => pattern.test(ua))?.[0] || ''
  let app = namedApp
  if (!bot && r.os.name === 'iOS' && browser === 'Safari' && (namedApp || !/Safari\/\d/.test(ua))) {
    browser = namedApp ? `${namedApp} in-app browser` : 'iOS web view'
    browserVersion = ''
    if (!namedApp) app = 'App or Home Screen web app'
  } else if (!bot && !namedApp && r.os.name === 'Android' && /;\s*wv\)/.test(ua)) {
    app = 'Android WebView'
  }

  // Firefox writes a fixed date after "Gecko/" on desktop; the engine version is the "rv:" number.
  let engineVersion = r.engine.version || ''
  if (r.engine.name === 'Gecko' && /^\d{8}$/.test(engineVersion)) engineVersion = /\brv:(\d+(?:\.\d+)*)/.exec(ua)?.[1] || ''

  return {
    ua,
    browser,
    browserVersion,
    engine: r.engine.name || '',
    engineVersion,
    os: r.os.name || '',
    osVersion: r.os.version || '',
    osVersionInString: osVersionInString(ua, r.os),
    osLabel: osLabel(r.os),
    osDisplay: osDisplay(ua, r.os),
    device: bot ? 'Bot' : DEVICE_NAMES[r.platform.type] || '',
    vendor: r.platform.vendor || '',
    model: r.platform.model || '',
    app,
    bot,
    notes: reducedNotes(ua, r),
  }
}

const or = (value, fallback = 'Unknown') => value || fallback
const browserText = p => (p.browser ? `${p.browser}${p.browserVersion ? ` ${p.browserVersion}` : ''}` : 'Unknown')

/** The fields shown for one parsed string, as label/value pairs. */
export function describeUserAgent(p) {
  return [
    ['Browser', or(p.browser)],
    ['Browser version', or(p.browserVersion, '—')],
    ['Rendering engine', p.engine ? `${p.engine}${p.engineVersion ? ` ${p.engineVersion}` : ''}` : 'Unknown'],
    ['Operating system', or(p.osDisplay)],
    ['OS version in the string', or(p.osVersionInString, '—')],
    ['Device type', or(p.device)],
    ['Device maker', or(p.vendor, '—')],
    ['Device model', or(p.model, '—')],
    ['In-app browser', or(p.app, '—')],
    ['Bot or script', p.bot ? 'Yes' : 'No'],
  ]
}

function csvCell(value) {
  const s = String(value ?? '')
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const CSV_COLUMNS = [
  ['user_agent', p => p.ua], ['browser', p => p.browser], ['browser_version', p => p.browserVersion], ['engine', p => p.engine],
  ['os', p => p.os], ['os_version', p => p.osVersion], ['device', p => p.device], ['vendor', p => p.vendor], ['model', p => p.model],
  ['bot', p => (p.bot ? 'yes' : 'no')], ['os_label', p => p.osDisplay], ['app', p => p.app],
]

function toJson(p) {
  return {
    userAgent: p.ua,
    browser: { name: p.browser || null, version: p.browserVersion || null },
    engine: { name: p.engine || null, version: p.engineVersion || null },
    os: { name: p.os || null, version: p.osVersion || null, label: p.osDisplay || null },
    device: { type: p.device || null, vendor: p.vendor || null, model: p.model || null },
    app: p.app || null,
    bot: p.bot,
  }
}

const MAX_LINES = 5000

// The download follows the result format.
const DOWNLOADS = {
  summary: { filename: 'user-agents.txt', type: 'text/plain' },
  json: { filename: 'user-agents.json', type: 'application/json' },
  csv: { filename: 'user-agents.csv', type: 'text/csv' },
}

export const userAgentParser = {
  input: {
    label: 'User-Agent strings',
    placeholder: 'Paste one User-Agent string per line, for example from a server log. Leave this empty to see your own browser.',
    sample: [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'curl/8.4.0',
    ].join('\n'),
    rows: 4,
  },
  options: [
    {
      key: 'format', label: 'Result format', type: 'select', default: 'summary',
      choices: [{ value: 'summary', label: 'Readable summary' }, { value: 'json', label: 'JSON' }, { value: 'csv', label: 'CSV (for spreadsheets)' }],
    },
  ],
  runOnEmpty: true,
  output: { label: 'Result', filename: 'user-agents.txt' },
  run(input, o) {
    let lines = String(input ?? '').split(/\r\n|\r|\n/).map(l => l.trim()).filter(Boolean)
    const own = lines.length === 0
    if (own) {
      const ua = globalThis.navigator?.userAgent
      if (!ua) return { error: 'Paste a User-Agent string to inspect it.' }
      lines = [ua]
    }
    const capped = lines.length > MAX_LINES
    if (capped) lines = lines.slice(0, MAX_LINES)
    const parsed = lines.map(parseUserAgent)

    let output
    if (o.format === 'json') output = JSON.stringify(parsed.length === 1 ? toJson(parsed[0]) : parsed.map(toJson), null, 2)
    else if (o.format === 'csv') output = [CSV_COLUMNS.map(c => c[0]).join(','), ...parsed.map(p => CSV_COLUMNS.map(c => csvCell(c[1](p))).join(','))].join('\n')
    else {
      output = parsed.map((p, i) => [
        ...(parsed.length > 1 ? [`#${i + 1} ${p.ua}`] : []),
        ...describeUserAgent(p).filter(([, value]) => value !== '—').map(([label, value]) => `${label}: ${value}`),
      ].join('\n')).join('\n\n')
    }

    const notes = []
    if (own) notes.push('Showing this browser\'s own User-Agent. Paste other strings above, one per line, to inspect them.')
    if (capped) notes.push(`Only the first ${MAX_LINES.toLocaleString('en-US')} lines were read.`)
    // Each caveat once, whether it applies to one line or to many.
    for (const note of new Set(parsed.flatMap(p => p.notes))) notes.push(note)
    notes.push('A User-Agent is text the client chooses to send, so these are the details it claims.')

    const download = DOWNLOADS[o.format] || DOWNLOADS.summary
    if (parsed.length === 1) {
      const p = parsed[0]
      return {
        output,
        ...download,
        stats: [
          { label: 'Browser', value: browserText(p) },
          { label: 'Operating system', value: or(p.osDisplay) },
          { label: 'Device type', value: or(p.device) },
          { label: 'Engine', value: or(p.engine) },
        ],
        table: { columns: ['Field', 'Value'], rows: [...describeUserAgent(p), ['User-Agent', p.ua]] },
        note: notes.join(' '),
      }
    }
    const browsers = new Set(parsed.filter(p => p.browser && !p.bot).map(p => p.browser))
    return {
      output,
      ...download,
      stats: [
        { label: 'User-Agents', value: parsed.length },
        { label: 'Different browsers', value: browsers.size },
        { label: 'Phones and tablets', value: parsed.filter(p => p.device === 'Phone' || p.device === 'Tablet').length },
        { label: 'Bots and scripts', value: parsed.filter(p => p.bot).length },
      ],
      table: {
        columns: ['#', 'Browser', 'Operating system', 'Device', 'Engine', 'Bot'],
        rows: parsed.slice(0, 1000).map((p, i) => [String(i + 1), browserText(p), or(p.osDisplay), or(p.device), or(p.engine), p.bot ? 'Yes' : 'No']),
      },
      note: notes.join(' '),
    }
  },
}
