import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseUserAgent, describeUserAgent, userAgentParser } from './dev-misc-useragent.js'
import { specValues } from '../util.js'

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const SAFARI_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const FIREFOX_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0'
const CHROME_ANDROID_REDUCED = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70'
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

const run = (input, overrides) => userAgentParser.run(input, specValues(userAgentParser, overrides))

test('parses common browsers', () => {
  const chrome = parseUserAgent(CHROME_WIN)
  assert.equal(chrome.browser, 'Chrome')
  assert.equal(chrome.browserVersion, '131.0.0.0')
  assert.equal(chrome.engine, 'Blink')
  assert.equal(chrome.osLabel, 'Windows 10 or 11')
  assert.equal(chrome.device, 'Desktop')
  assert.equal(chrome.bot, false)
  assert.equal(chrome.notes.length, 2)
  assert.match(chrome.notes[0], /cannot tell them apart/)
  assert.match(chrome.notes[1], /only the major version/)

  const safari = parseUserAgent(SAFARI_IOS)
  assert.deepEqual([safari.browser, safari.browserVersion, safari.osLabel, safari.device, safari.vendor, safari.model, safari.engine],
    ['Safari', '17.5', 'iOS 17.5', 'Phone', 'Apple', 'iPhone', 'WebKit'])

  const firefox = parseUserAgent(FIREFOX_MAC)
  assert.deepEqual([firefox.browser, firefox.browserVersion, firefox.osLabel, firefox.engine], ['Firefox', '133.0', 'macOS 10.15 (Catalina)', 'Gecko'])

  const reduced = parseUserAgent(CHROME_ANDROID_REDUCED)
  assert.equal(reduced.osLabel, 'Android 10')
  assert.equal(reduced.osDisplay, 'Android (version hidden)')
  assert.equal(reduced.device, 'Phone')
  assert.ok(reduced.notes.some(n => /hides the real Android version/.test(n)))

  assert.equal(parseUserAgent(EDGE).browser, 'Microsoft Edge')
  assert.equal(parseUserAgent(EDGE).browserVersion, '131.0.2903.70')
  assert.ok(parseUserAgent(SAFARI_MAC).notes.some(n => /freeze macOS at 10\.15/.test(n)))
  assert.equal(parseUserAgent(IPAD).device, 'Tablet')
})

test('recognises bots and scripts, and tolerates junk', () => {
  const google = parseUserAgent(GOOGLEBOT)
  assert.equal(google.browser, 'Googlebot')
  assert.equal(google.bot, true)
  assert.equal(google.device, 'Bot')
  for (const ua of ['curl/8.4.0', 'python-requests/2.31.0', 'Wget/1.21.4', 'Go-http-client/2.0', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36']) {
    assert.equal(parseUserAgent(ua).bot, true, ua)
  }
  assert.equal(parseUserAgent(''), null)
  assert.equal(parseUserAgent('   '), null)
  const junk = parseUserAgent('Hello world 123')
  assert.equal(junk.browser, '')
  assert.equal(junk.bot, false)
  assert.equal(describeUserAgent(junk)[0][1], 'Unknown')
  assert.ok(parseUserAgent('x'.repeat(20000)))
  assert.ok(parseUserAgent('Mozilla/5.0 (☃; éè) Gecko'))
})

test('single User-Agent: summary, stats and table', () => {
  const out = run(SAFARI_IOS)
  assert.equal(out.output, [
    'Browser: Safari', 'Browser version: 17.5', 'Rendering engine: WebKit 605.1.15', 'Operating system: iOS 17.5', 'OS version in the string: 17.5',
    'Device type: Phone', 'Device maker: Apple', 'Device model: iPhone', 'Bot or script: No',
  ].join('\n'))
  assert.deepEqual(out.stats.map(s => s.value), ['Safari 17.5', 'iOS 17.5', 'Phone', 'WebKit'])
  assert.deepEqual(out.table.rows.at(-1), ['User-Agent', SAFARI_IOS])
  assert.match(out.note, /details it claims/)
})

test('many User-Agents and output formats', () => {
  const out = run(userAgentParser.input.sample)
  assert.equal(out.table.rows.length, 6)
  // Chrome (twice), Safari and Firefox: Googlebot and curl are counted as bots, not as browsers.
  assert.deepEqual(out.stats.map(s => [s.label, s.value]), [['User-Agents', 6], ['Different browsers', 3], ['Phones and tablets', 2], ['Bots and scripts', 2]])
  assert.deepEqual(out.table.rows.map(r => r.slice(1)), [
    ['Chrome 131.0.0.0', 'Windows 10 or 11', 'Desktop', 'Blink', 'No'],
    ['Safari 17.5', 'iOS 17.5', 'Phone', 'WebKit', 'No'],
    ['Firefox 133.0', 'macOS 10.15 or later', 'Desktop', 'Gecko', 'No'],
    ['Chrome 131.0.0.0', 'Android (version hidden)', 'Phone', 'Blink', 'No'],
    ['Googlebot 2.1', 'Unknown', 'Bot', 'Unknown', 'Yes'],
    ['curl 8.4.0', 'Unknown', 'Bot', 'Unknown', 'Yes'],
  ])
  // The caveats about frozen versions are shown for a list too, each once.
  for (const caveat of [/cannot tell them apart/, /freeze macOS at 10\.15/, /hides the real Android version/, /only the major version/]) {
    assert.equal(out.note.match(new RegExp(caveat, 'g')).length, 1, String(caveat))
  }
  assert.match(out.output, /^#1 Mozilla\/5\.0 \(Windows NT 10\.0/)

  const json = JSON.parse(run(CHROME_WIN, { format: 'json' }).output)
  assert.deepEqual(json.browser, { name: 'Chrome', version: '131.0.0.0' })
  assert.equal(json.os.label, 'Windows 10 or 11')
  assert.equal(JSON.parse(run(`${CHROME_WIN}\n${GOOGLEBOT}`, { format: 'json' }).output).length, 2)

  const csv = run(`${CHROME_WIN}\ncurl/8.4.0`, { format: 'csv' }).output.split('\n')
  assert.equal(csv[0], 'user_agent,browser,browser_version,engine,os,os_version,device,vendor,model,bot,os_label,app')
  assert.equal(csv[1], `"${CHROME_WIN}",Chrome,131.0.0.0,Blink,Windows,NT 10.0,Desktop,,,no,Windows 10 or 11,`)
  assert.equal(csv[2], 'curl/8.4.0,curl,8.4.0,,,,Bot,,,yes,,')
  assert.ok(run('a "quoted", value', { format: 'csv' }).output.split('\n')[1].startsWith('"a ""quoted"", value",'))
})

test('the download is named after the result format, for one line or many', () => {
  const expected = { summary: ['user-agents.txt', 'text/plain'], json: ['user-agents.json', 'application/json'], csv: ['user-agents.csv', 'text/csv'] }
  assert.deepEqual(Object.keys(expected), userAgentParser.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(expected)) {
    for (const input of [CHROME_WIN, userAgentParser.input.sample]) {
      const out = run(input, { format })
      assert.deepEqual([out.filename, out.type], file, `${format}, ${input.split('\n').length} line(s)`)
    }
  }
})

test('empty input reads this browser', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  try {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: FIREFOX_MAC }, configurable: true, writable: true })
    const out = run('')
    assert.equal(out.stats[0].value, 'Firefox 133.0')
    assert.match(out.note, /this browser's own User-Agent/)
    Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true, writable: true })
    assert.match(run('').error, /Paste a User-Agent/)
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
  }
})

test('very long lists are capped', () => {
  const out = run(Array(5002).fill('curl/8.4.0').join('\n'))
  assert.equal(out.stats[0].value, 5000)
  assert.equal(out.table.rows.length, 1000)
  assert.match(out.note, /first 5,000 lines/)
})

test('a frozen OS version is shown as a range, never as a version that is usually wrong', () => {
  // Every Mac since 10.15 sends 10_15_7 (Chrome, Edge, Safari) or 10.15 (Firefox).
  for (const ua of [SAFARI_MAC, FIREFOX_MAC, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36']) {
    const p = parseUserAgent(ua)
    assert.equal(p.osDisplay, 'macOS 10.15 or later', ua)
    assert.ok(p.notes.some(n => /freeze macOS at 10\.15/.test(n)), ua)
    const out = run(ua)
    assert.equal(out.stats[1].value, 'macOS 10.15 or later')
    assert.match(out.output, /^Operating system: macOS 10\.15 or later$/m)
    assert.doesNotMatch(out.output, /Catalina/)
    assert.equal(JSON.parse(run(ua, { format: 'json' }).output).os.label, 'macOS 10.15 or later')
  }
  // osLabel keeps the plain reading of the string (Browser & Device Info uses it).
  assert.equal(parseUserAgent(SAFARI_MAC).osLabel, 'macOS 10.15.7 (Catalina)')
  assert.equal(parseUserAgent(FIREFOX_MAC).osLabel, 'macOS 10.15 (Catalina)')

  // Versions that are not frozen stay exact.
  const sonoma = parseUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15')
  assert.equal(sonoma.osDisplay, 'macOS 14.5 (Sonoma)')
  assert.deepEqual(sonoma.notes, [])
  assert.equal(parseUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_13_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.2 Safari/605.1.15').osDisplay, 'macOS 10.13.6 (High Sierra)')
  const pixel = parseUserAgent('Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.128 Mobile Safari/537.36')
  assert.equal(pixel.osDisplay, 'Android 13')
  assert.deepEqual(pixel.notes, [])
  assert.equal(parseUserAgent(CHROME_WIN).osDisplay, 'Windows 10 or 11')
  assert.equal(parseUserAgent('Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36').osDisplay, 'Windows 7')

  const csv = run(`${FIREFOX_MAC}\n${CHROME_ANDROID_REDUCED}`, { format: 'csv' }).output.split('\n')
  assert.ok(csv[1].endsWith(',macOS,10.15,Desktop,Apple,,no,macOS 10.15 or later,'))
  assert.ok(csv[2].endsWith(',Android,10,Phone,,,no,Android (version hidden),'))
})

test('iOS 26 Safari: the real version is shown, and the 18.x written in the string is reported as such', () => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
  const p = parseUserAgent(ua)
  assert.deepEqual([p.browser, p.browserVersion, p.osDisplay, p.osVersion, p.osVersionInString], ['Safari', '26.0', 'iOS 26.0', '26.0', '18.6'])
  assert.equal(p.notes.length, 1)
  assert.match(p.notes[0], /Since iOS 26, Safari keeps an 18\.x system version/)
  // In a list with several iOS 26 versions the note is shown once.
  const list = run([ua, ua.replace('Version/26.0', 'Version/26.1'), ua.replace('Version/26.0', 'Version/26.2')].join('\n'))
  assert.deepEqual(list.table.rows.map(r => r[2]), ['iOS 26.0', 'iOS 26.1', 'iOS 26.2'])
  assert.equal(list.note.match(/Since iOS 26/g).length, 1)
  const rows = Object.fromEntries(describeUserAgent(p))
  assert.equal(rows['Operating system'], 'iOS 26.0')
  assert.equal(rows['OS version in the string'], '18.6')
  // An ordinary iPhone string: both agree and there is no note.
  const plain = parseUserAgent(SAFARI_IOS)
  assert.deepEqual([plain.osVersion, plain.osVersionInString, plain.notes.length], ['17.5', '17.5', 0])
})

test('Firefox: the engine version is the rv: number, not the fixed Gecko date', () => {
  assert.equal(parseUserAgent(FIREFOX_MAC).engineVersion, '133.0')
  assert.equal(parseUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:109.0) Gecko/20100101 Firefox/115.0').engineVersion, '109.0')
  assert.equal(Object.fromEntries(describeUserAgent(parseUserAgent(FIREFOX_MAC)))['Rendering engine'], 'Gecko 133.0')
  // Firefox for Android writes the version itself after Gecko/.
  assert.equal(parseUserAgent('Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0').engineVersion, '133.0')
  // No rv: to read: no version rather than the date.
  assert.equal(parseUserAgent('Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/133.0').engineVersion, '')
})

test('bots: named from their own token, and a phone maker called Cubot is not one', () => {
  const named = {
    'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)': ['AhrefsBot', '7.0'],
    'Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)': ['SemrushBot', '7'],
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)': ['Discordbot', '2.0'],
    'Mozilla/5.0 (compatible; Pinterestbot/1.0; +http://www.pinterest.com/bot.html)': ['Pinterestbot', '1.0'],
    'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)': ['UptimeRobot', '2.0'],
    'Twitterbot/1.0': ['Twitterbot', '1.0'],
    'TelegramBot (like TwitterBot)': ['TelegramBot', ''],
    'curl/8.4.0': ['curl', '8.4.0'],
    'python-requests/2.31.0': ['python-requests', '2.31.0'],
    'Wget/1.21.4': ['Wget', '1.21.4'],
    'Go-http-client/2.0': ['Go-http-client', '2.0'],
    'okhttp/4.12.0': ['okhttp', '4.12.0'],
    'Scrapy/2.11.0 (+https://scrapy.org)': ['Scrapy', '2.11.0'],
    'Dart/3.2 (dart:io)': ['Dart', '3.2'],
    'Node.js/22': ['Node.js', '22'],
    node: ['node', ''],
    undici: ['undici', ''],
    // Names bowser already knows are kept.
    [GOOGLEBOT]: ['Googlebot', '2.1'],
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)': ['ClaudeBot', '1.0'],
  }
  for (const [ua, expected] of Object.entries(named)) {
    const p = parseUserAgent(ua)
    assert.deepEqual([p.browser, p.browserVersion, p.bot, p.device], [...expected, true, 'Bot'], ua)
    assert.equal(p.app, '', ua)
  }

  const cubot = parseUserAgent('Mozilla/5.0 (Linux; Android 9; Cubot X19) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.91 Mobile Safari/537.36')
  assert.deepEqual([cubot.browser, cubot.bot, cubot.device], ['Chrome', false, 'Phone'])
  // A crawler that only pretends to be that phone is still a bot.
  assert.equal(parseUserAgent('Mozilla/5.0 (Linux; Android 9; Cubot X19) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.91 Mobile Safari/537.36 (compatible; ExampleBot/1.0)').bot, true)

  // "Mozilla 5.0" is never a browser name: an unknown string stays unknown.
  const unknown = parseUserAgent('Mozilla/5.0 (Unknown; Thing 1.0) Whatever')
  assert.deepEqual([unknown.browser, unknown.browserVersion, unknown.bot], ['', '', false])
  assert.equal(describeUserAgent(unknown)[0][1], 'Unknown')

  // Other clients are named by their first product token, not by several tokens run together.
  const clients = {
    'MyApp/1.0 CFNetwork/1399 Darwin/22.1.0': ['MyApp', '1.0'],
    'Spotify/8.9.0 iOS/17.4 (iPhone14,5)': ['Spotify', '8.9.0'],
    'git/2.43.0': ['git', '2.43.0'],
    'VLC/3.0.20 LibVLC/3.0.20': ['VLC', '3.0.20'],
    'Microsoft Office/16.0 (Windows NT 10.0; Microsoft Outlook 16.0.17126; Pro)': ['Microsoft Office', '16.0'],
    'Boto3/1.26.0 Python/3.9.16 Linux/5.4.0 Botocore/1.29.0': ['Boto3', '1.26.0'],
    // Text that is not a User-Agent gets no name.
    'GET /index.html HTTP/1.1 200': ['', ''],
    'Hello world 123': ['', ''],
  }
  for (const [ua, expected] of Object.entries(clients)) {
    const p = parseUserAgent(ua)
    assert.deepEqual([p.browser, p.browserVersion, p.bot], [...expected, false], ua)
  }
})

test('in-app browsers are named, and an iOS web view is not called Safari', () => {
  const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
  const ANDROID_WV = 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.134 Mobile Safari/537.36'
  const cases = [
    [`${IOS} [FBAN/FBIOS;FBAV/470.0.0.37.108;FBBV/611516404;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5.1;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5;FBRV/0]`, 'Facebook in-app browser', '', 'Facebook'],
    [`${IOS} [FBAN/MessengerForiOS;FBAV/460.0.0.30.109;FBBV/600000000;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5.1;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]`, 'Messenger in-app browser', '', 'Messenger'],
    [`${IOS} Instagram 339.0.3.12.91 (iPhone14,5; iOS 17_5_1; en_US; en; scale=3.00; 1170x2532; 619461904)`, 'Instagram in-app browser', '', 'Instagram'],
    [`${IOS} musical_ly_34.1.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US BytedanceWebview/d8a21c6`, 'TikTok in-app browser', '', 'TikTok'],
    [`${IOS} Safari Line/13.5.1`, 'LINE in-app browser', '', 'LINE'],
    [`${IOS} Snapchat/12.70.0.31 (like Safari/8617.1.17.10.9, panda)`, 'Snapchat in-app browser', '', 'Snapchat'],
    [`${IOS} [LinkedInApp]/9.29.8480`, 'LinkedIn in-app browser', '', 'LinkedIn'],
    [`${IOS} MicroMessenger/8.0.49(0x18003127) NetType/WIFI Language/zh_CN`, 'WeChat', '8.0.49', 'WeChat'],
    [IOS, 'iOS web view', '', 'App or Home Screen web app'],
    [`${ANDROID_WV} [FB_IAB/FB4A;FBAV/471.0.0.54.76;]`, 'Chrome', '126.0.6478.134', 'Facebook'],
    [`${ANDROID_WV} [FB_IAB/Orca-Android;FBAV/471.0.0.54.76;]`, 'Chrome', '126.0.6478.134', 'Messenger'],
    [`${ANDROID_WV} Instagram 320.0.0.34.109 Android (33/13; 450dpi; 1080x2177; samsung; SM-A536B; a53x; s5e8825; en_GB; 571058863)`, 'Chrome', '126.0.6478.134', 'Instagram'],
    [ANDROID_WV, 'Chrome', '126.0.6478.134', 'Android WebView'],
  ]
  for (const [ua, browser, version, app] of cases) {
    const p = parseUserAgent(ua)
    assert.deepEqual([p.browser, p.browserVersion, p.app, p.bot], [browser, version, app, false], ua)
  }

  // Real browsers are not apps: Safari, Chrome and Firefox on iOS, Chrome on Android, desktop browsers.
  for (const ua of [
    SAFARI_IOS, IPAD, CHROME_WIN, EDGE, SAFARI_MAC, FIREFOX_MAC, CHROME_ANDROID_REDUCED,
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  ]) assert.equal(parseUserAgent(ua).app, '', ua)
  assert.equal(parseUserAgent(SAFARI_IOS).browser, 'Safari')

  const out = run(cases[2][0])
  assert.equal(out.stats[0].value, 'Instagram in-app browser')
  assert.match(out.output, /^Browser: Instagram in-app browser$/m)
  assert.match(out.output, /^In-app browser: Instagram$/m)
  assert.doesNotMatch(out.output, /Safari/)
  assert.deepEqual(out.table.rows.find(r => r[0] === 'In-app browser'), ['In-app browser', 'Instagram'])
  assert.equal(JSON.parse(run(cases[2][0], { format: 'json' }).output).app, 'Instagram')
  assert.equal(JSON.parse(run(SAFARI_IOS, { format: 'json' }).output).app, null)
  // The summary of an ordinary browser has no in-app line.
  assert.doesNotMatch(run(SAFARI_IOS).output, /In-app/)
})

test('a very long hostile line is handled in linear time', () => {
  // Guards the bot-name lookup: a pattern that backtracks over the whole line would take seconds here.
  const started = performance.now()
  const long = parseUserAgent(`${'bo'.repeat(100000)} curl/8.4.0`)
  assert.deepEqual([long.bot, long.browser], [true, ''])
  const named = parseUserAgent(`${'x'.repeat(100000)}bot/1.0;${'bo'.repeat(100000)}`)
  assert.equal(named.bot, true)
  assert.equal(named.browser, `${'x'.repeat(60)}bot`)
  assert.equal(named.browserVersion, '1.0')
  for (const filler of ['a.', '; ', 'cubot ', 'OS 1_', 'Instagram ', 'rv:1 ']) {
    assert.ok(parseUserAgent(`Mozilla/5.0 (iPhone; Android 10; ${filler.repeat(50000)}`))
  }
  assert.ok(performance.now() - started < 5000)
})
