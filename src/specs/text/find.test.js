import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unescapeText, buildPattern, findAndReplace, runFindReplace, findReplace, luhnValid, redact, textRedactor } from './find.js'
import { optionDefaults, specValues } from './spec-utils.js'
import { createRegexRunner, TOO_LONG } from '../dev/dev-encode-regex-run.js'

test('unescapeText', () => {
  assert.equal(unescapeText('a\\nb\\tc\\\\n'), 'a\nb\tc\\n')
})

test('plain find and replace', () => {
  assert.deepEqual(findAndReplace('a.b.c', { find: '.', replace: '$' }), { output: 'a$b$c', count: 2 })
  assert.deepEqual(findAndReplace('Cat cat CAT', { find: 'cat', replace: 'dog' }), { output: 'dog dog dog', count: 3 })
  assert.deepEqual(findAndReplace('Cat cat CAT', { find: 'cat', replace: 'dog', matchCase: true }), { output: 'Cat dog CAT', count: 1 })
  assert.deepEqual(findAndReplace('cat concat cat.', { find: 'cat', replace: 'X', wholeWord: true }), { output: 'X concat X.', count: 2 })
  assert.deepEqual(findAndReplace('über überall', { find: 'über', replace: 'X', wholeWord: true }), { output: 'X überall', count: 1 })
  assert.deepEqual(findAndReplace('a,b', { find: ',', replace: '\\n' }), { output: 'a\nb', count: 1 })
  assert.deepEqual(findAndReplace('a,b', { find: ',', replace: '\\n', escapes: false }), { output: 'a\\nb', count: 1 })
  assert.deepEqual(findAndReplace('line1\nline2', { find: '\\n', replace: ' | ' }), { output: 'line1 | line2', count: 1 })
  assert.deepEqual(findAndReplace('nothing', { find: 'zzz', replace: 'y' }), { output: 'nothing', count: 0 })
  assert.deepEqual(findAndReplace('text', { find: '' }), { output: 'text', count: 0 })
})

test('regex find and replace', () => {
  assert.deepEqual(findAndReplace('John Smith', { find: '(\\w+) (\\w+)', replace: '$2, $1', regex: true }), { output: 'Smith, John', count: 1 })
  assert.deepEqual(findAndReplace('2024-05-01', { find: '(?<y>\\d{4})-(?<m>\\d\\d)-(?<d>\\d\\d)', replace: '$<d>/$<m>/$<y>', regex: true }), { output: '01/05/2024', count: 1 })
  assert.deepEqual(findAndReplace('a\nb', { find: '^', replace: '> ', regex: true }), { output: '> a\n> b', count: 2 })
  assert.deepEqual(findAndReplace('café x', { find: '\\p{L}+', replace: 'W', regex: true }), { output: 'W W', count: 2 })
  // A pattern that is only valid outside Unicode mode still works.
  assert.deepEqual(findAndReplace('a:b', { find: '\\:', replace: '-', regex: true }), { output: 'a-b', count: 1 })
  assert.throws(() => findAndReplace('x', { find: '(', regex: true }), /not a valid regular expression: unterminated group/)
  assert.ok(buildPattern('x', { regex: true }).flags.includes('m'))
})

test('find and replace spec shows errors in plain words', async () => {
  const bad = await findReplace.run('x', { ...optionDefaults(findReplace.options), find: '[a-', regex: true })
  assert.equal(bad.output, '')
  assert.match(bad.error, /^The search is not a valid regular expression/)
  assert.equal((await findReplace.run('abc', { ...optionDefaults(findReplace.options), find: '' })).note, 'Type what to find above.')
  assert.equal((await findReplace.run('abc', { ...optionDefaults(findReplace.options), find: 'zz' })).note, 'No matches found.')
})

// A regex runner that must not be used.
const noRunner = () => {
  throw new Error('the regex runner was used')
}

test('plain text is replaced right away, without the regex runner', async () => {
  const run = (input, overrides) => runFindReplace(input, specValues(findReplace, overrides), noRunner)
  assert.deepEqual(await run('a.b.c', { find: '.', replace: '$' }), { output: 'a$b$c', stats: [{ label: 'Replacements', value: '2' }], note: undefined })
  assert.deepEqual(await run('Cat cat CAT', { find: 'cat', replace: 'dog', matchCase: true }), { output: 'Cat dog CAT', stats: [{ label: 'Replacements', value: '1' }], note: undefined })
  assert.equal((await run('cat concat cat.', { find: 'cat', replace: 'X', wholeWord: true })).output, 'X concat X.')
  assert.equal((await run('line1\nline2', { find: '\\n', replace: ' | ' })).output, 'line1 | line2')
  assert.deepEqual(await run('nothing', { find: 'zzz', replace: 'y' }), { output: 'nothing', stats: [{ label: 'Replacements', value: '0' }], note: 'No matches found.' })
  // An invalid pattern is reported before anything runs.
  assert.deepEqual(await run('x', { find: '(', regex: true }), { output: '', error: 'The search is not a valid regular expression: unterminated group.' })
})

test('regular expressions go through the regex runner, with the same results', async () => {
  const inline = createRegexRunner({ createWorker: null }) // what happens without Worker, as in Node
  const tasks = []
  const recording = task => {
    tasks.push(task)
    return inline(task)
  }
  const cases = [
    ['John Smith', { find: '(\\w+) (\\w+)', replace: '$2, $1' }],
    ['2024-05-01', { find: '(?<y>\\d{4})-(?<m>\\d\\d)-(?<d>\\d\\d)', replace: '$<d>/$<m>/$<y>' }],
    ['a\nb', { find: '^', replace: '> ' }],
    ['café x', { find: '\\p{L}+', replace: 'W' }],
    ['a:b', { find: '\\:', replace: '-' }],
    ['Cat concat cat', { find: 'cat', replace: '<$&>', wholeWord: true }],
    ['Cat cat', { find: 'cat', replace: 'dog', matchCase: true }],
    ['a,b', { find: ',', replace: '\\t' }],
    ['a,b', { find: ',', replace: '\\t', escapes: false }],
    ['price $5', { find: '\\$(\\d)', replace: '$$$1.00' }],
    ['aaa', { find: 'x*', replace: '-' }],
    ['nothing', { find: 'zzz', replace: 'y' }],
  ]
  for (const [input, overrides] of cases) {
    const options = specValues(findReplace, { ...overrides, regex: true })
    const expected = findAndReplace(input, options)
    const result = await runFindReplace(input, options, recording)
    assert.equal(result.output, expected.output, `${overrides.find} → ${overrides.replace}`)
    assert.equal(result.stats[0].value, String(expected.count), `${overrides.find} count`)
  }
  assert.equal(tasks.length, cases.length, 'every regex run used the runner')
  assert.deepEqual(tasks[0], { op: 'match', source: '(\\w+) (\\w+)', flags: 'gimu', text: 'John Smith', replacement: '$2, $1', limit: 0 })
  // The spec itself uses the page's shared runner, which also runs inline in Node.
  const viaSpec = await findReplace.run('John Smith', specValues(findReplace, { find: '(\\w+) (\\w+)', replace: '$2, $1', regex: true }))
  assert.deepEqual(viaSpec, { output: 'Smith, John', stats: [{ label: 'Replacements', value: '1' }], note: undefined })
})

test('a pattern that runs too long is stopped and shown as an error', async () => {
  // A stand-in Worker that starts the task and never answers, like a pattern stuck backtracking.
  const made = []
  const createWorker = () => {
    const worker = {
      terminated: false,
      terminate() { this.terminated = true },
      postMessage(message) { setTimeout(() => worker.onmessage?.({ data: { id: message.id, started: true } }), 0) },
    }
    made.push(worker)
    return worker
  }
  const runner = createRegexRunner({ createWorker, timeoutMs: 30 })
  const result = await runFindReplace('a'.repeat(30), specValues(findReplace, { find: '(a+)+b', regex: true }), runner)
  assert.deepEqual(result, { output: '', error: TOO_LONG })
  assert.match(result.error, /^This pattern took too long/)
  assert.equal(made[0].terminated, true, 'the stuck worker is stopped')
  // A run that a newer run cancelled shows nothing (the page keeps only the newest run).
  const cancelled = await runFindReplace('a', specValues(findReplace, { find: 'a', regex: true }), async () => ({ cancelled: true }))
  assert.deepEqual(cancelled, { output: '' })
})

test('the find and replace example changes British spellings', async () => {
  const { sample, sampleOptions } = findReplace.input
  const result = await findReplace.run(sample, specValues(findReplace, sampleOptions))
  assert.equal(result.output, 'Color, flavor and honor.\nThe color of the sky changes; colors fade.\nEmail: jane@example.com, bob@example.org')
  assert.equal(result.stats[0].value, '5')
  // "Try an example" merges sampleOptions into the current options; earlier toggles do not spoil it.
  const after = await findReplace.run(sample, { ...specValues(findReplace, { wholeWord: true, matchCase: true, regex: true }), ...sampleOptions })
  assert.equal(after.output, result.output)
})

test('luhnValid', () => {
  assert.equal(luhnValid('4111111111111111'), true)
  assert.equal(luhnValid('4242424242424242'), true)
  assert.equal(luhnValid('79927398713'), true)
  assert.equal(luhnValid('4111111111111112'), false)
  assert.equal(luhnValid('12a4'), false)
})

test('redact removes every detected item from the output', () => {
  const text = 'Jane Smith (jane@example.com, +1 555 012 3456) paid with 4111-1111-1111-1111 from 10.0.0.1. Ref 98765. Card 1234 5678 9012 3456 is not valid.'
  const options = { terms: 'jane smith', wholeWords: true, emails: true, phones: true, cards: true, ips: true }
  const result = redact(text, options)
  for (const secret of ['Jane Smith', 'jane@example.com', '555 012 3456', '4111-1111-1111-1111', '10.0.0.1']) {
    assert.ok(!result.text.includes(secret), `${secret} is gone`)
  }
  assert.ok(result.text.includes('98765'), 'other numbers stay unless asked')
  assert.ok(result.text.includes('1234 5678 9012 3456'), 'numbers failing the card checksum are not cards')
  assert.deepEqual(result.counts, { term: 1, email: 1, phone: 1, card: 1, ip: 1 })
  assert.equal(redact('Ref 98765', { numbers: true }).text, 'Ref [REDACTED]')
  // Digits too large for a JavaScript number are still numbers to redact.
  assert.equal(redact('Ref 1e999 and 7', { numbers: true }).text, 'Ref [REDACTED] and [REDACTED]')
  assert.equal(redact(`ID ${'9'.repeat(400)}.`, { numbers: true, style: 'type' }).text, 'ID [NUMBER].')
})

test('redacting a long list of numbers does not overflow the stack', () => {
  // 140,000 numbers in a CSV: ranges.push(...list) used to throw "Maximum call stack size exceeded".
  const csv = Array.from({ length: 70000 }, (_, i) => `${i % 97},${i % 13}`).join('\n')
  const result = redact(csv, { numbers: true, style: 'type' })
  assert.equal(result.total, 140000)
  assert.equal(result.counts.number, 140000)
  assert.ok(!/\d/.test(result.text))
  assert.equal(result.text.slice(0, 27), '[NUMBER],[NUMBER]\n[NUMBER],')
})

test('redacting a 1 MB CSV of names, emails and phones is quick', () => {
  // Searching the whole text again for each item found took about 9 seconds here.
  const rows = ['name,email,phone']
  for (let i = 0; i < 20000; i++) rows.push(`Person ${i},person${i}@example.com,+1 555 ${String(i).padStart(7, '0')}`)
  const csv = rows.join('\n')
  assert.ok(csv.length > 1000000)
  const started = Date.now()
  const result = redact(csv, { emails: true, phones: true, cards: true, style: 'type' })
  const elapsed = Date.now() - started
  assert.deepEqual(result.counts, { email: 20000, phone: 20000 })
  assert.equal(result.total, 40000)
  assert.ok(!result.text.includes('@'))
  const lines = result.text.split('\n')
  assert.equal(lines[1], 'Person 0,[EMAIL],[PHONE]')
  assert.equal(lines[20000], 'Person 19999,[EMAIL],[PHONE]')
  assert.ok(elapsed < 5000, `took ${elapsed} ms`)
})

test('redaction styles', () => {
  assert.equal(redact('mail a@b.co now', { emails: true, style: 'type' }).text, 'mail [EMAIL] now')
  assert.equal(redact('mail a@b.co now', { emails: true, style: 'blocks' }).text, 'mail ██████ now')
  assert.equal(redact('card 4111 1111 1111 1111', { cards: true, style: 'blocks' }).text, 'card ████ ████ ████ ████')
  assert.equal(redact('Secret secret SECRET', { terms: 'secret' }).text, '[REDACTED] [REDACTED] [REDACTED]')
  assert.equal(redact('Secret secret', { terms: 'secret', matchCase: true }).text, 'Secret [REDACTED]')
  assert.equal(redact('secretive secret', { terms: 'secret', wholeWords: true }).text, 'secretive [REDACTED]')
  assert.equal(redact('a.b and (x)', { terms: 'a.b\n(x)' }).text, '[REDACTED] and [REDACTED]', 'terms are literal, not patterns')
  assert.equal(redact('', { emails: true }).text, '')
})

test('overlapping matches merge into one redaction', () => {
  // The email contains the term; the whole email goes.
  const result = redact('write to jane@example.com', { terms: 'example', wholeWords: false, emails: true })
  assert.equal(result.text, 'write to [REDACTED]')
  assert.equal(result.total, 1)
})

test('text redactor spec', () => {
  const defaults = optionDefaults(textRedactor.options)
  assert.equal(defaults.terms, '', 'no example terms are pre-filled')
  const result = textRedactor.run(textRedactor.input.sample, { ...defaults, terms: 'Jane Smith\nProject Falcon' })
  assert.ok(!/Jane Smith|Project Falcon|jane\.smith@|4111|012-3456/.test(result.output))
  assert.ok(result.output.includes('192.168.1.20'), 'IP addresses are off by default')
  assert.match(result.note, /Read the result/)
  // With no terms, the built-in detectors still work.
  assert.ok(!textRedactor.run('mail me: a@b.co', defaults).output.includes('a@b.co'))
})

test('find and replace starts empty', () => {
  const defaults = optionDefaults(findReplace.options)
  assert.equal(defaults.find, '')
  assert.equal(defaults.replace, '')
})

// ── Windows line ends (a file opened with "Open file" keeps its \r\n) ─────────

test('find and replace treats \\r\\n as one line break and keeps it in the result', async () => {
  const run = (input, overrides) => runFindReplace(input, specValues(findReplace, overrides))
  // Joining lines: the \r must not stay behind.
  assert.deepEqual(await run('a\r\nb\r\nc', { find: '\\n', replace: ', ' }), { output: 'a, b, c', stats: [{ label: 'Replacements', value: '2' }], note: undefined })
  // ^ and $ match once per line, not also between the \r and the \n.
  assert.deepEqual(await run('a\r\nb', { find: '^', replace: '> ', regex: true }), { output: '> a\r\n> b', stats: [{ label: 'Replacements', value: '2' }], note: undefined })
  assert.deepEqual(await run('a\r\nb', { find: '$', replace: ';', regex: true }), { output: 'a;\r\nb;', stats: [{ label: 'Replacements', value: '2' }], note: undefined })
  // A search across a line break, and line breaks the replacement adds, use the text's line ends.
  assert.equal((await run('a\r\nb\r\nc', { find: 'a\\nb', replace: 'X' })).output, 'X\r\nc')
  assert.equal((await run('a,b\r\nc', { find: ',', replace: '\\n' })).output, 'a\r\nb\r\nc')
  assert.equal((await run('a,b\r\nc', { find: ',', replace: '\\r\\n' })).output, 'a\r\nb\r\nc')
  assert.equal((await run('one\r\ntwo', { find: 'o', replace: '0' })).output, '0ne\r\ntw0')
  // Nothing found: the text comes back exactly as it was.
  assert.equal((await run('a\r\nb', { find: 'zzz', replace: 'y' })).output, 'a\r\nb')
  // A search that names \r itself is run on the text as it is.
  assert.equal((await run('a\r\nb', { find: '\\r\\n', replace: ' ' })).output, 'a b')
  assert.equal((await run('a\r\nb', { find: '\\r', replace: '', regex: true })).output, 'a\nb')
  for (const find of ['\\x0D', '\\x0d', '\\u000D', '\\u{D}', '\\cM', '\\15', '\\015', '[\\15]']) {
    assert.equal((await run('a\r\nb', { find, replace: '', regex: true })).output, 'a\nb', find)
  }
  // \150 is the letter h, not a carriage return and a zero.
  assert.equal((await run('ah\r\nb', { find: '\\150$', replace: 'H', regex: true })).output, 'aH\r\nb')
  // A replacement that adds a whole \r\n gives one line break, and ^ and $ still match once per line.
  assert.equal((await run('a\r\nb', { find: '$', replace: '\\r\\n', regex: true })).output, 'a\r\n\r\nb\r\n')
  // With the escapes option off, \r in the replacement is a backslash and an r.
  assert.equal((await run('a\r\nb', { find: '$', replace: '\\r', regex: true, escapes: false })).output, 'a\\r\r\nb\\r')
  // Text with plain \n line ends, or with a \r on its own, is not touched by any of this.
  assert.equal((await run('a\nb', { find: '$', replace: ';', regex: true })).output, 'a;\nb;')
  assert.equal((await run('a\rb\r\nc', { find: 'c', replace: 'd' })).output, 'a\rb\r\nd')
})

test('text with mixed line ends is searched as it is, so what is not replaced comes back unchanged', async () => {
  const run = (input, overrides) => runFindReplace(input, specValues(findReplace, overrides))
  // Every line end outside the matches is the one the text had (they used to be rewritten to the kind used most).
  assert.equal((await run('a\r\nb\nc\nd', { find: 'a', replace: 'X' })).output, 'X\r\nb\nc\nd')
  assert.equal((await run('a\r\nb\r\nc\nd', { find: 'd', replace: 'X' })).output, 'a\r\nb\r\nc\nX')
  assert.equal((await run('a\r\nb\r\nc\nd', { find: '[bd]', replace: 'X', regex: true })).output, 'a\r\nX\r\nc\nX')
  assert.equal((await run('one\ntwo\r\nthree\n', { find: 't', replace: 'T' })).output, 'one\nTwo\r\nThree\n')
  // The search is the same one as on text with one kind of line end that is not \r\n: nothing is read differently.
  for (const overrides of [{ find: '$', replace: ';', regex: true }, { find: '^', replace: '> ', regex: true }, { find: '\\n', replace: ', ' }, { find: 'b\\nc', replace: 'X' }]) {
    for (const input of ['a\r\nb\r\nc\nd', 'a\nb\nc\r\nd']) {
      const options = specValues(findReplace, overrides)
      assert.equal((await run(input, overrides)).output, findAndReplace(input, options).output, `${overrides.find} on ${JSON.stringify(input)}`)
    }
  }
})

test('a replacement that adds a carriage return of its own keeps it', async () => {
  const run = (input, overrides) => runFindReplace(input, specValues(findReplace, overrides))
  // The \r the replacement adds used to be swallowed when the \r\n line ends were put back.
  assert.equal((await run('a\r\nb', { find: 'a', replace: 'a\\r' })).output, 'a\r\r\nb')
  assert.equal((await run('a\r\nb', { find: 'b', replace: 'x\\ry' })).output, 'a\r\nx\ry')
  assert.equal((await run('a\r\nb', { find: 'a', replace: 'a\\r', regex: true })).output, 'a\r\r\nb')
  assert.equal((await run('a\r\nb\r\n', { find: 'b', replace: '\\r' })).output, 'a\r\n\r\r\n')
})

test('the escapes option says what else it reads, and turning it off finds backslashes as typed', () => {
  const option = findReplace.options.find(o => o.key === 'escapes')
  // The label names \n and \t; the help names the other two it reads (\r and \\).
  assert.ok(option.help.includes('\\r') && option.help.includes('\\\\'), option.help)
  assert.match(option.help, /backslash/)
  assert.deepEqual(findAndReplace('open C:\\temp\\notes.txt', { find: 'C:\\temp', replace: 'D:\\tmp', escapes: false }), { output: 'open D:\\tmp\\notes.txt', count: 1 })
  assert.deepEqual(findAndReplace('see \\\\server\\share', { find: '\\\\server', replace: 'X', escapes: false }), { output: 'see X\\share', count: 1 })
})

// ── Redaction: things that used to stay in the output ─────────────────────────

test('a card number is redacted when more digits stand next to it', () => {
  const card = text => redact(text, { cards: true, style: 'type' }).text
  // Expiry date or security code after the number.
  assert.equal(card('Card 4111 1111 1111 1111 12/27'), 'Card [CARD] 12/27')
  assert.equal(card('Card 4111111111111111 12/27 123'), 'Card [CARD] 12/27 123')
  assert.equal(card('Card: 4111-1111-1111-1111 123'), 'Card: [CARD] 123')
  assert.equal(card('5500 0000 0000 0004 12 27 123'), '[CARD] 12 27 123')
  assert.equal(card('amex 3782 822463 10005 1234'), 'amex [CARD] 1234')
  // A reference or a date before it, or digits on both sides.
  assert.equal(card('Ref 1234 4111 1111 1111 1111'), 'Ref 1234 [CARD]')
  assert.equal(card('ID 12 4111 1111 1111 1111 123'), 'ID 12 [CARD] 123')
  assert.equal(card('200 4111111111111111 349'), '200 [CARD] 349')
  assert.equal(card('ID-4111111111111111'), 'ID-[CARD]')
  // Several numbers in a row, and two spaces between the groups.
  assert.equal(card('4111 1111 1111 1111 5500 0000 0000 0004 4242424242424242'), '[CARD] [CARD] [CARD]')
  assert.equal(card('4111  1111  1111  1111'), '[CARD]')
  // On its own, as before.
  assert.equal(card('paid with 4111-1111-1111-1111.'), 'paid with [CARD].')
  assert.equal(card('4242424242424242'), '[CARD]')
  // With the default options too: the number must not be in the output.
  const defaults = textRedactor.run('Card 4111 1111 1111 1111 12/27 123', specValues(textRedactor))
  assert.equal(defaults.output, 'Card [REDACTED] 12/27 123')
  assert.deepEqual(defaults.stats, [{ label: 'Items redacted', value: '1' }, { label: 'Card numbers', value: '1' }])
})

test('digits that are not a card number are left alone', () => {
  const card = text => redact(text, { cards: true, style: 'type' }).text
  // Fails the checksum, as a whole and in every part.
  assert.equal(card('Card 1234 5678 9012 3456 is not valid'), 'Card 1234 5678 9012 3456 is not valid')
  // Dates in a row and a table of small numbers have no part shaped like a card number.
  assert.equal(card('2024-05-01 2024-05-02 2024-05-03 2024-05-04'), '2024-05-01 2024-05-02 2024-05-03 2024-05-04')
  assert.equal(card('123 456 789 012 345 678 901 234'), '123 456 789 012 345 678 901 234')
  // Too few or too many digits in one piece.
  assert.equal(card('411111111111'), '411111111111')
  assert.equal(card(`ID ${'4'.repeat(40)}`), `ID ${'4'.repeat(40)}`)
})

test('a listed phrase is found across any white space, and in either Unicode form', () => {
  const o = { terms: 'Jane Smith', wholeWords: true }
  assert.equal(redact('Signed: Jane  Smith', o).text, 'Signed: [REDACTED]')
  assert.equal(redact('Signed by Jane\nSmith today', o).text, 'Signed by [REDACTED] today')
  assert.equal(redact('Signed by Jane\r\n  Smith today', o).text, 'Signed by [REDACTED] today')
  assert.equal(redact('Jane\tSmith and Jane\u00A0Smith', o).text, '[REDACTED] and [REDACTED]')
  assert.equal(redact('JaneSmith and Jane Smithson', o).text, 'JaneSmith and Jane Smithson', 'still whole words, still both words')
  assert.equal(redact('Jane   Smith', { ...o, style: 'blocks' }).text, '████   █████')
  // "José" typed as one character finds "José" stored as e + combining accent, and the other way round.
  assert.equal(redact('Jose\u0301 and Jos\u00E9', { terms: 'Jos\u00E9', wholeWords: true }).text, '[REDACTED] and [REDACTED]')
  assert.equal(redact('Jose\u0301 and Jos\u00E9', { terms: 'Jose\u0301', wholeWords: true }).text, '[REDACTED] and [REDACTED]')
  assert.equal(redact('Jose\u0301 and Jose', { terms: 'Jose', wholeWords: true }).text, 'Jose\u0301 and [REDACTED]', 'an accented name is another word')
  // Terms are still literal text.
  assert.equal(redact('a.b axb (x) a|b', { terms: 'a.b\n(x)\na|b' }).text, '[REDACTED] axb [REDACTED] [REDACTED]')
})

test('a listed phrase that starts and ends with the same word is redacted wherever it was before', () => {
  // Read only across any white space, the search took "Walla  Walla" and passed over the phrase as
  // typed right after it, which left the third word in. The exact phrase is searched for as well.
  const blocks = (text, terms) => redact(text, { terms, wholeWords: true, style: 'blocks' }).text
  assert.equal(blocks('Walla  Walla Walla', 'Walla Walla'), '█████  █████ █████')
  assert.equal(blocks('Walla\nWalla Walla', 'Walla Walla'), '█████\n█████ █████')
  assert.equal(blocks('Duran\u00A0Duran Duran', 'Duran Duran'), '█████\u00A0█████ █████')
  assert.equal(blocks('New  York New York New', 'New York New'), '███  ████ ███ ████ ███')
  assert.equal(redact('a  a a', { terms: 'a a', wholeWords: false, style: 'blocks' }).text, '█  █ █')
  // One item, not two: the two finds overlap.
  assert.equal(redact('Walla  Walla Walla', { terms: 'Walla Walla', wholeWords: true }).total, 1)
  assert.equal(redact('Walla Walla', { terms: 'Walla Walla', wholeWords: true }).total, 1)
})

test('numbers written with no-break spaces, other dashes or full-width digits are redacted', () => {
  const o = { phones: true, cards: true, emails: true, style: 'type' }
  assert.equal(redact('Call +1\u00A0555\u00A0123\u00A04567 now', o).text, 'Call [PHONE] now')
  assert.equal(redact('Call 01\u202F23\u202F45\u202F67\u202F89 now', o).text, 'Call [PHONE] now')
  assert.equal(redact('Call 555\u2011123\u20114567 now', o).text, 'Call [PHONE] now')
  assert.equal(redact('Call 555\u2212123\u22124567 now', o).text, 'Call [PHONE] now')
  assert.equal(redact('Call \uFF10\uFF12\uFF10 \uFF17\uFF19\uFF14\uFF16 \uFF10\uFF19\uFF15\uFF18 now', o).text, 'Call [PHONE] now')
  assert.equal(redact('Card 4111\u00A01111\u00A01111\u00A01111 ok', o).text, 'Card [CARD] ok')
  assert.equal(redact('Card 4111\u20111111\u20111111\u20111111 ok', o).text, 'Card [CARD] ok')
  assert.equal(redact('jane\u2011doe@example.com', o).text, '[EMAIL]')
  // Only the detectors see plain characters: everything that stays is the original text.
  assert.equal(redact('A\u00A0B \u2013 \uFF11\uFF12 call 555\u00A0123\u00A04567', o).text, 'A\u00A0B \u2013 \uFF11\uFF12 call [PHONE]')
  assert.equal(redact('call 555\u00A0123\u00A04567', { phones: true, style: 'blocks' }).text, 'call ███\u00A0███\u00A0████')
  assert.equal(redact('Ref \uFF19\uFF18\uFF17', { numbers: true }).text, 'Ref [REDACTED]')
})

test('a code in brackets before a phone number is redacted with it', () => {
  const phone = text => redact(text, { phones: true, style: 'type' }).text
  assert.equal(phone('Call +1(555)123-4567 now'), 'Call [PHONE] now')
  assert.equal(phone('Call 1(555)123-4567 now'), 'Call [PHONE] now')
  assert.equal(phone('Call +44 (0)20 7946 0958 now'), 'Call [PHONE] now')
  assert.equal(phone('Call (+44) 20 7946 0958 now'), 'Call [PHONE] now')
  assert.equal(phone('Call +49 (0)30 123456 now'), 'Call [PHONE] now')
  // Numbers the detector already takes whole are unchanged, and so is text that is not a prefix.
  assert.equal(phone('Call +1 (555) 123-4567 or (555)123-4567 now'), 'Call [PHONE] or [PHONE] now')
  assert.equal(phone('Call me (home) 555-123-4567'), 'Call me (home) [PHONE]')
  assert.equal(phone('abc1(555)123-4567'), 'abc1(555)[PHONE]', 'a code inside a word is not a prefix')
})

test('a date and time is not redacted as a phone number', () => {
  const defaults = specValues(textRedactor)
  for (const text of ['Sent 2024-05-01 10:30:15 by me', 'Sent 01.05.2024 10:30 by me', 'Sent 1-5-2024 9:05', 'Log 2024\u201305\u201301 10:30']) {
    const result = textRedactor.run(text, defaults)
    assert.equal(result.output, text)
    assert.equal(result.stats[0].value, '0')
  }
  // Any year from 1900 to 2099, with the time before or after the date.
  for (const text of ['on 12-20-1954 10:50', 'on 31.12.2099 23:59', 'on 1900-01-01 0:00', 'at 11:30 04-11-2002 ok']) {
    assert.equal(redact(text, { phones: true }).text, text)
  }
  // A phone number after a date is still found.
  assert.equal(redact('On 2024-05-01, call 555-123-4567', { phones: true }).text, 'On 2024-05-01, call [REDACTED]')
})

test('text shaped like an email address is redacted whole', () => {
  const email = text => redact(text, { emails: true, style: 'type' }).text
  assert.equal(email("to o'brien@example.com ok"), 'to [EMAIL] ok')
  assert.equal(email('to jane..doe@example.com ok'), 'to [EMAIL] ok')
  assert.equal(email('to jane.@example.com ok'), 'to [EMAIL] ok')
  // Quote marks and dots around an address stay.
  assert.equal(email("to 'jane@example.com' ok"), "to '[EMAIL]' ok")
  assert.equal(email('to ...jane@example.com. ok'), 'to ...[EMAIL]. ok')
  assert.equal(email('<jane@example.com>, JANE.DOE+tag@Sub.Example.CO.UK'), '<[EMAIL]>, [EMAIL]')
  // Not addresses.
  assert.equal(email("it's @example.com and '@example.com and jane@localhost"), "it's @example.com and '@example.com and jane@localhost")
})

test('the redactor example lists its two names, so nothing sensitive is left', () => {
  const { sample, sampleOptions } = textRedactor.input
  // "Try an example" merges sampleOptions into the options on the page.
  const result = textRedactor.run(sample, { ...specValues(textRedactor), ...sampleOptions })
  assert.equal(result.output,
    'Hi, this is [REDACTED] from Acme. Call me on [REDACTED] or write to [REDACTED].\n' +
    'The test card [REDACTED] was charged; the server at 192.168.1.20 logged it.\n[REDACTED] launches on 12 May.')
  assert.deepEqual(result.stats.map(s => `${s.label} ${s.value}`), ['Items redacted 5', 'Your words 2', 'Phone numbers 1', 'Email addresses 1', 'Card numbers 1'])
  assert.equal(optionDefaults(textRedactor.options).terms, '', 'the page still starts with no terms')
})

// ── Redaction: nothing the detectors found before may be left in ──────────────

test('a card number in any grouping is redacted when another group of digits follows it', () => {
  const card = text => redact(text, { cards: true, style: 'type' })
  // The first group is not four digits: these were found before stretches of groups were tried, and must stay found.
  assert.equal(card('41111111 11111111 2027').text, '[CARD] 2027')
  assert.equal(card('411111 1111111111 2027').text, '[CARD] 2027')
  assert.equal(card('55000000 00000004 12345').text, '[CARD] 12345')
  assert.equal(card('6011 111 111 111 117 2027').text, '[CARD] 2027')
  assert.deepEqual(card('41111111 11111111 4111 1111 1111 1111'), { text: '[CARD] [CARD]', counts: { card: 2 }, total: 2 })
  // A 19-digit number written as 6 and 13 digits, with its expiry date or security code, under the default options.
  for (const [text, expected] of [['UnionPay 621234 5678901234569 12/27', 'UnionPay [REDACTED] 12/27'], ['UnionPay 621234 5678901234569 123', 'UnionPay [REDACTED] 123']]) {
    const result = textRedactor.run(text, specValues(textRedactor))
    assert.equal(result.output, expected)
    assert.deepEqual(result.stats, [{ label: 'Items redacted', value: '1' }, { label: 'Card numbers', value: '1' }])
  }
})

test('a card number after a four-digit reference is redacted whole, whatever the reference is', () => {
  const card = text => redact(text, { cards: true, style: 'type' })
  // "2028 4111 1111 1111" passes the checksum too; the last four digits of the real number used to stay.
  assert.deepEqual(card('Paid 2028 4111 1111 1111 1111'), { text: 'Paid [CARD]', counts: { card: 1 }, total: 1 })
  assert.equal(card('Paid 2028 4111 1111 1111 1111 12/27').text, 'Paid [CARD] 12/27')
  for (let reference = 0; reference < 10000; reference++) {
    const text = `Ref ${String(reference).padStart(4, '0')} 4111 1111 1111 1111`
    assert.ok(!/1111/.test(card(text).text.slice(8)), text)
  }
  // Two card numbers in a row are still two items when a stretch across both passes the checksum
  // ("1111 1111 1111 4012" and "0004 6011 1111 1111" do).
  assert.deepEqual(card('4111 1111 1111 1111 4012 8888 8888 1881'), { text: '[CARD] [CARD]', counts: { card: 2 }, total: 2 })
  assert.deepEqual(card('5500 0000 0000 0004 6011 1111 1111 1117 123'), { text: '[CARD] [CARD] 123', counts: { card: 2 }, total: 2 })
})

test('a list of phone numbers is not put together into a card number', () => {
  const card = text => redact(text, { cards: true, style: 'type' }).text
  // "7966 839-489-9850" passes the card checksum, but it cuts two numbers written with hyphens.
  for (const text of ['Lines: 851-655-7966 839-489-9850 706-090-8804', 'Tel 851 655 7966 839 489 9850', 'Order 2024-6364-3222-4079-6719-8271', 'Order 2024-3364-8489-7741-2770-9075']) {
    assert.equal(card(text), text)
  }
  // Deterministic lists: of 2,000 pairs and 2,000 lists of five, none is touched by the card detector.
  let seed = 7
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) // a fixed sequence of 32-bit numbers
  const digits = count => Array.from({ length: count }, () => Math.floor(next() / 4294967296 * 10)).join('')
  const phone = () => `${digits(3)}-${digits(3)}-${digits(4)}`
  for (let i = 0; i < 2000; i++) {
    for (const text of [`${phone()} ${phone()}`, Array.from({ length: 5 }, phone).join(' ')]) assert.equal(card(text), text)
  }
  // Nor with the default options: nothing here is counted as a card number.
  const result = textRedactor.run('Lines: 851-655-7966 839-489-9850 706-090-8804', specValues(textRedactor))
  assert.ok(result.stats.every(stat => stat.label !== 'Card numbers'), JSON.stringify(result.stats))
})

test('phone numbers next to each other are each redacted', () => {
  const phone = text => redact(text, { phones: true, style: 'type' }).text
  // One space or a tab between two numbers: read as one number, they were too long to be a phone number.
  assert.equal(phone('Call 555-123-4567 555-987-6543 today'), 'Call [PHONE] [PHONE] today')
  assert.equal(phone('Jane\t555-123-4567\t555-987-6543'), 'Jane\t[PHONE]\t[PHONE]')
  assert.equal(phone('Acct\t1234567890\t555-123-4567'), 'Acct\t[PHONE]\t[PHONE]')
  assert.equal(phone('Jane\t020 7946 0958\t020 7946 0959'), 'Jane\t[PHONE]\t[PHONE]')
  assert.equal(phone('+1 555 123 4567\t+1 555 987 6543'), '[PHONE]\t[PHONE]')
  assert.ok(!/\d/.test(phone('(555) 123-4567 (555) 987-6543')), 'no digit of either number is left')
  assert.equal(phone('On 2024-05-01 555-123-4567 called'), 'On 2024-05-01 [PHONE] called')
  const result = textRedactor.run('Call 555-123-4567 555-987-6543 today', specValues(textRedactor))
  assert.equal(result.output, 'Call [REDACTED] [REDACTED] today')
  assert.deepEqual(result.stats, [{ label: 'Items redacted', value: '2' }, { label: 'Phone numbers', value: '2' }])
  const list = textRedactor.run('Lines: 851-655-7966 839-489-9850 706-090-8804', specValues(textRedactor))
  assert.equal(list.output, 'Lines: [REDACTED] [REDACTED] [REDACTED]')
  assert.deepEqual(list.stats, [{ label: 'Items redacted', value: '3' }, { label: 'Phone numbers', value: '3' }])
  // Lists of other things stay: years, dates, small numbers, and digits that are too long in one piece.
  for (const text of ['1903 1904 1905 1906 1907 1908', '2024-05-01 2024-05-02 2024-05-03', '12 345 678 901 234 567 890', 'Totals 1234567 2345678 3456789', 'id 12345678901234567890']) {
    assert.equal(phone(text), text)
  }
  // One number written with spaces is still one item.
  assert.deepEqual(redact('Call +44 20 7946 0958 now', { phones: true, style: 'type' }), { text: 'Call [PHONE] now', counts: { phone: 1 }, total: 1 })
})

test('a look-alike space or dash next to an item does not hide it', () => {
  const o = { emails: true, phones: true, cards: true, ips: true, style: 'type' }
  // Read with a plain space or hyphen in its place, each of these was missed: two numbers became one
  // that is too long, and the dash became part of the address.
  assert.equal(redact('555-123-4567\u00A0555-987-6543', o).text, '[PHONE]\u00A0[PHONE]')
  assert.equal(redact('555-123-4567\u2009555-987-6543', o).text, '[PHONE]\u2009[PHONE]')
  assert.equal(redact('41111111 11111111\u00A0123', o).text, '[CARD]\u00A0123')
  assert.equal(redact('123\u202F41111111 11111111', o).text, '123\u202F[CARD]')
  assert.equal(redact('write to jane@example.com\u2013thanks', o).text, 'write to [EMAIL]\u2013thanks')
  assert.equal(redact('jane@example.com\u2011ish', o).text, '[EMAIL]\u2011ish')
  assert.equal(redact('ip \uFF19\uFF19\uFF1910.0.0.1 x', { ips: true, style: 'type' }).text, 'ip \uFF19\uFF19\uFF19[IP] x')
})

test('a phone number shaped like a date and an hour is still redacted', () => {
  const phone = text => redact(text, { phones: true, style: 'type' }).text
  // Only a date with the rest of a time right next to it is a timestamp.
  assert.equal(phone('call 06-12-3456 78 now'), 'call [PHONE] now')
  assert.equal(phone('call 06-12-3456 78'), 'call [PHONE]')
  assert.equal(phone('call 06-12-3456 78:90'), 'call [PHONE]:90', '78:90 is not a time')
  assert.equal(phone('call 55-66-7788 12:30'), 'call [PHONE]:30', '55-66-7788 is not a date')
  // A day and a month are not enough: the year must be one too, from 1900 to 2099.
  assert.equal(phone('call 12-20-1354 10:50'), 'call [PHONE]:50', '1354 is not a year in a timestamp')
  // A short local number written like a date with a two-digit year, next to opening hours, is
  // redacted as it always was. The price: a date and time with a two-digit year is redacted too.
  assert.equal(phone('Tel 26-11-56 10:00-18:00'), 'Tel [PHONE]:00-18:00')
  assert.equal(phone('Tel 26.11.56 9:00-17:00'), 'Tel [PHONE]:00-17:00')
  assert.equal(phone('open 9:00 26-11-56 ok'), 'open 9:[PHONE] ok')
  assert.equal(phone('Tel 2-15-28 10:00'), 'Tel [PHONE]:00')
  assert.equal(phone('21-10-12 10:30:00 INFO start'), '[PHONE]:30:00 INFO start')
  assert.equal(textRedactor.run('Tel 26-11-56 10:00-18:00', specValues(textRedactor)).output, 'Tel [REDACTED]:00-18:00')
  assert.equal(phone('tel 06-12-3456 12:30'), 'tel [PHONE]:30')
  assert.equal(phone('x 5-4-582 10:15'), 'x [PHONE]:15', 'a year has four digits')
  assert.equal(phone('open 11:30 04-11-5502 ok'), 'open 11:[PHONE] ok')
  assert.equal(phone('tel 3456-12-06 12:30'), 'tel [PHONE]:30')
  // Minutes and a date without an hour before them are a phone number too.
  assert.equal(phone('ext 30 2024-05-01'), 'ext [PHONE]')
  assert.equal(phone('room 110:30 2024-05-01'), 'room 110:[PHONE]')
  assert.equal(phone('ext 30 55-66-7788'), 'ext [PHONE]')
  assert.equal(phone('ext 30 06-12-2024 11'), 'ext [PHONE]')
  assert.equal(textRedactor.run('call 06-12-3456 78 now', specValues(textRedactor)).output, 'call [REDACTED] now')
})

test('a time before a date is not redacted as a phone number', () => {
  // It used to come out as "at 10:[REDACTED]".
  const defaults = specValues(textRedactor)
  for (const text of ['at 10:30 2024-05-01', 'at 10:30:15 2024-05-01 ok', 'at 9:05 01.05.2024', 'from 23:59 1-5-2024 on', '2024-05-01 10:30 2024-05-02 11:00', 'Log 10:30 2024\u201305\u201301']) {
    const result = textRedactor.run(text, defaults)
    assert.equal(result.output, text)
    assert.equal(result.stats[0].value, '0')
  }
  // A phone number after a time is still found.
  assert.equal(redact('at 10:30 call 555-123-4567', { phones: true }).text, 'at 10:30 call [REDACTED]')
})
