import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { REGEX_LIBRARY, PATTERN_CATEGORIES, patternLiteral, testFlags, searchPatterns } from './dev-encode-regex-library.js'
import { countAll } from './dev-encode-regex-core.js'

test('every pattern has the fields the page needs', () => {
  const ids = new Set()
  for (const entry of REGEX_LIBRARY) {
    assert.ok(entry.id && !ids.has(entry.id), `unique id ${entry.id}`)
    ids.add(entry.id)
    assert.ok(PATTERN_CATEGORIES.includes(entry.category), entry.id)
    assert.ok(['check', 'find'].includes(entry.kind), entry.id)
    assert.ok(entry.name && entry.description, entry.id)
    assert.ok(entry.matches.length && entry.rejects.length, entry.id)
    assert.doesNotThrow(() => new RegExp(entry.source, entry.flags), entry.id)
    if (entry.kind === 'check') assert.ok(entry.source.startsWith('^') && entry.source.endsWith('$'), `${entry.id} is anchored`)
  }
  assert.ok(REGEX_LIBRARY.length >= 40)
})

test('every pattern accepts its examples and rejects its counter-examples', () => {
  for (const entry of REGEX_LIBRARY) {
    if (entry.kind === 'check') {
      const re = new RegExp(entry.source, entry.flags)
      for (const value of entry.matches) assert.ok(re.test(value), `${entry.id} should accept ${JSON.stringify(value)}`)
      for (const value of entry.rejects) assert.ok(!re.test(value), `${entry.id} should reject ${JSON.stringify(value)}`)
    } else {
      const count = text => [...text.matchAll(new RegExp(entry.source, entry.flags))].length
      for (const text of entry.matches) assert.ok(count(text) > 0, `${entry.id} should find something in ${JSON.stringify(text)}`)
      for (const text of entry.rejects) assert.equal(count(text), 0, `${entry.id} should find nothing in ${JSON.stringify(text)}`)
    }
  }
})

test('some patterns pick out exactly the right text', () => {
  const find = (id, text, group = 0) => {
    const entry = REGEX_LIBRARY.find(e => e.id === id)
    return [...text.matchAll(new RegExp(entry.source, entry.flags))].map(m => m[group])
  }
  assert.deepEqual(find('url-find', 'See https://example.com/a?b=1. And (http://x.org).'), ['https://example.com/a?b=1', 'http://x.org'])
  assert.deepEqual(find('number-find', 'Pay 12.50 or 3, not A4'), ['12.50', '3'])
  assert.deepEqual(find('hashtag', 'Loving #summer and #café, not C#'), ['#summer', '#café'])
  assert.deepEqual(find('mention', 'Thanks @ada_l, mail ada@example.com'), ['@ada_l'])
  assert.deepEqual(find('duplicate-words', 'This is the the end', 1), ['the'])
  assert.deepEqual(find('markdown-link', 'See [docs](https://x.org "Docs").', 2), ['https://x.org'])
  assert.deepEqual(find('emoji', 'ok 👍🏽 and 🎉'), ['👍', '🎉'])
})

test('literals, test flags and search', () => {
  const uuid = REGEX_LIBRARY.find(e => e.id === 'uuid')
  assert.equal(patternLiteral(uuid), `/${uuid.source}/i`)
  const url = REGEX_LIBRARY.find(e => e.id === 'url')
  assert.ok(patternLiteral(url).startsWith('/^https?:\\/\\/'), 'slashes stay escaped once')
  assert.equal(testFlags(uuid), 'gim')
  assert.equal(testFlags(REGEX_LIBRARY.find(e => e.id === 'hashtag')), 'gu')
  assert.deepEqual(searchPatterns('ipv').map(e => e.id), ['ipv4', 'ipv6'])
  assert.ok(searchPatterns('ip address').some(e => e.id === 'ipv4'))
  assert.equal(searchPatterns('').length, REGEX_LIBRARY.length)
  assert.ok(searchPatterns('postcode').length >= 2)
})

test('check patterns work line by line on pasted text', () => {
  const ipv4 = REGEX_LIBRARY.find(e => e.id === 'ipv4')
  const { counts } = countAll([{ id: 'ipv4', source: ipv4.source, flags: testFlags(ipv4), lines: true }], '10.0.0.1\nnot an ip\n192.168.1.300\n8.8.8.8')
  assert.equal(counts.ipv4, 2)
})

test('a check pattern cannot borrow characters from the next line', () => {
  // The password rule's lookaheads ([^A-Z]*[A-Z], \D*\d) would find the capital and the
  // digits of line 2 when tested on the whole text with the m flag.
  const password = REGEX_LIBRARY.find(e => e.id === 'password')
  const text = 'ada@example.com\r\nMeet on 2025-03-14 at 14:30 #launch\nalllowercase'
  const { counts, samples } = countAll([{ id: 'password', source: password.source, flags: testFlags(password), lines: true }], text, { samples: 3 })
  assert.equal(counts.password, 1)
  assert.deepEqual(samples.password, ['Meet on 2025-03-14 at 14:30 #launch'])
  const broken = countAll([{ id: 'x', source: '(', flags: 'gm', lines: true }], text)
  assert.equal(broken.counts.x, -1)
})

// Long, nearly-matching inputs that make badly written patterns retry for a long
// time. About 100,000 characters each: when this was written, a pattern that
// retries quadratically (such as \s+$ on a long run of spaces) took over a second
// on these in Node 22, while the library's patterns take a few milliseconds.
// (20,000 characters were too short: the quadratic pattern finished in 70 ms.)
const N = 100000
const ADVERSARIAL = [
  'a'.repeat(N),
  `${'a'.repeat(N)}!`,
  `${' '.repeat(N)}x`,
  `${'\t'.repeat(N)}x`,
  `${'1'.repeat(N)}x`,
  `${'1.'.repeat(N / 2)}x`,
  '<a '.repeat(N / 3),
  'a@'.repeat(N / 2),
  `${'a.'.repeat(N / 2)}@`,
  '0:'.repeat(N / 2),
  'http://'.repeat(N / 7),
  `${'aa-'.repeat(N / 3)}!`,
  '#a'.repeat(N / 2),
  'the '.repeat(N / 4),
  `${'['.repeat(N / 2)}](${'x'.repeat(N / 2)}`,
  `${'aA1!'.repeat(N / 4)}\n`,
  'A1 '.repeat(N / 3),
]

test('no pattern backtracks out of control on long input', { timeout: 120000 }, async () => {
  const code = `
    const { parentPort, workerData } = require('node:worker_threads')
    const { entries, inputs } = workerData
    const slow = []
    for (const e of entries) {
      for (const input of inputs) {
        const start = performance.now()
        const re = new RegExp(e.source, e.flags.includes('g') ? e.flags : e.flags + 'g')
        let n = 0
        for (const m of input.matchAll(re)) { if (++n > 50000) break }
        const ms = performance.now() - start
        if (ms > 250) slow.push(e.id + ' took ' + Math.round(ms) + ' ms on ' + JSON.stringify(input.slice(0, 12)) + '…')
      }
    }
    parentPort.postMessage(slow)
  `
  const entries = REGEX_LIBRARY.map(({ id, source, flags, kind }) => ({ id, source, flags: kind === 'check' ? `${flags}m` : flags }))
  const worker = new Worker(code, { eval: true, workerData: { entries, inputs: ADVERSARIAL } })
  const slow = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('A pattern ran for more than 60 seconds: catastrophic backtracking')) }, 60000)
    worker.once('message', result => { clearTimeout(timer); resolve(result) })
    worker.once('error', e => { clearTimeout(timer); reject(e) })
  })
  await worker.terminate()
  assert.deepEqual(slow, [])
})
