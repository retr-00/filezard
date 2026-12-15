import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePatternInput, combineFlags, friendlyError, compile, groupNames, findMatches, replaceMatches, expandReplacement,
  splitText, extractMatches, countAll, runRegexTask,
} from './dev-encode-regex-core.js'
import { createRegexRunner, TOO_LONG, NOT_STARTED, CRASHED } from './dev-encode-regex-run.js'
import { patternFromOptions, regexSplitter, regexMatchExtractor, escapeRegex, unescapeRegex, wrapPattern, regexEscape, REGEX_FLAVORS } from './dev-encode-regex.js'
import { specValues, visibleOptions } from '../util.js'

test('pattern input and flags', () => {
  assert.deepEqual(parsePatternInput('/ab+c/gi'), { source: 'ab+c', flags: 'gi', literal: true })
  assert.deepEqual(parsePatternInput('ab+c'), { source: 'ab+c', flags: '', literal: false })
  assert.deepEqual(parsePatternInput('/a/b/'), { source: 'a/b', flags: '', literal: true })
  assert.equal(parsePatternInput('/abc/xq').literal, false, 'unknown flags mean it is not a literal')
  assert.equal(combineFlags('ig', 'g', 'm'), 'gim')
  assert.deepEqual(patternFromOptions({ pattern: '/x/i', multiline: true }), { source: 'x', flags: 'gim', literal: true })
  assert.deepEqual(patternFromOptions({ pattern: 'x' }), { source: 'x', flags: 'g', literal: false })
})

test('compile errors are in plain words', () => {
  assert.equal(compile('(').error, 'The pattern is not valid: unterminated group.')
  assert.match(compile('a{2,1}').error, /^The pattern is not valid: numbers out of order/)
  assert.equal(compile('a', 'q').error, '“q” is not a flag. The flags are d, g, i, m, s, u, v and y.')
  assert.equal(compile('a', 'uv').error, 'Use the u flag or the v flag, not both.')
  assert.equal(compile('').error, 'Type a pattern first.')
  assert.ok(compile('\\p{L}+', 'u').regex)
  assert.match(compile('\\-', 'u').error, /not valid/, 'u mode is strict about escapes')
  assert.equal(friendlyError('Invalid regular expression: /(?<a>x)(?<a>y)/: Duplicate capture group name'), 'The pattern is not valid: duplicate capture group name.')
})

test('group names follow the order of the groups', () => {
  const names = source => groupNames(new RegExp(source))
  assert.deepEqual(names('(?<year>\\d{4})-(\\d{2})-(?<day>\\d{2})'), ['year', '', 'day'])
  assert.deepEqual(names('\\((?:x)(?=y)(?<!z)(a)[(](b)'), ['', ''])
  assert.deepEqual(names('(?<outer>a(?<inner>b))'), ['outer', 'inner'])
  assert.deepEqual(groupNames(new RegExp('[[a-z]--[aeiou]](?<c>x)', 'v')), ['c'])
  assert.deepEqual(names('no groups'), [])
})

test('matches carry positions and groups', () => {
  const r = findMatches('(?<word>\\w)(\\d)', 'g', 'a1 b2 c3')
  assert.equal(r.total, 3)
  assert.deepEqual(r.names, ['word', ''])
  assert.deepEqual(r.matches[1], {
    index: 3, end: 5, text: 'b2',
    groups: [{ number: 1, name: 'word', text: 'b', start: 3, end: 4 }, { number: 2, name: '', text: '2', start: 4, end: 5 }],
  })
  assert.equal(findMatches('\\d', '', 'a1b2').total, 1, 'without g only the first match')
  assert.equal(findMatches('x', 'g', 'abc').total, 0)
  const optional = findMatches('a(b)?', 'g', 'a')
  assert.deepEqual(optional.matches[0].groups[0], { number: 1, name: '', text: undefined, start: null, end: null })
})

test('empty matches move on, by code point in unicode mode', () => {
  assert.equal(findMatches('(?:)', 'g', 'abc').total, 4)
  assert.equal(findMatches('x*', 'g', 'axxb').total, 4)
  assert.equal(findMatches('(?:)', 'gu', '😀😀').total, 3, 'u mode steps over whole emoji')
  assert.equal(findMatches('(?:)', 'g', '😀😀').total, 5, 'without u each half counts')
  assert.deepEqual(findMatches('\\b', 'g', 'hi there').matches.map(m => m.index), [0, 2, 3, 8])
})

test('matching stops at the limits', () => {
  const text = 'a'.repeat(5000)
  const r = findMatches('a', 'g', text, { limit: 10, countLimit: 1000 })
  assert.equal(r.matches.length, 10)
  assert.equal(r.total, 1000)
  assert.equal(r.capped, true)
})

test('replacing works like String#replace', () => {
  const cases = [
    ['(\\w+)@(\\w+)', 'g', 'ada@home bob@work', '$2:$1'],
    ['(?<first>\\w)(\\w*)', 'g', 'hello world', '$<first>.$2'],
    ['o', 'g', 'foo', '[$&|$`|$\'|$$]'],
    ['(a)', '', 'aaa', '$10$2$1'],
    ['x', 'g', 'axbx', '$0'],
  ]
  for (const [source, flags, text, replacement] of cases) {
    const expected = text.replace(new RegExp(source, flags), replacement)
    assert.equal(replaceMatches(source, flags, text, replacement).output, expected, `${source} → ${replacement}`)
  }
  assert.equal(replaceMatches('a', 'g', 'banana', 'o').count, 3)
  assert.equal(expandReplacement('$1-$<x>', 'm', ['one'], 0, 'm', undefined), 'one-$<x>')
})

test('splitting matches String#split for patterns without groups', () => {
  const patterns = [',', '\\s+', '(?=[A-Z])', 'a*', '\\b', '(?:)', 'x']
  const texts = ['a,b,,c', 'camelCaseString', '', 'aaa', ' lead and trail ', 'xyzx', '😀a😀']
  for (const source of patterns) {
    for (const text of texts) {
      for (const flags of ['', 'u']) {
        assert.deepEqual(splitText(source, flags, text).pieces, text.split(new RegExp(source, flags)), `/${source}/${flags} on ${JSON.stringify(text)}`)
      }
    }
  }
})

test('splitting options', () => {
  assert.deepEqual(splitText('\\s*[,;]\\s*', '', 'a , b;; c', { removeEmpty: true }).pieces, ['a', 'b', 'c'])
  assert.deepEqual(splitText('(,)', '', 'a,b').pieces, ['a', 'b'], 'groups are not inserted')
  assert.deepEqual(splitText(',', '', 'a,b', { keepSeparators: true }).pieces, ['a', ',', 'b'])
  assert.deepEqual(splitText(',', '', ' a , b ', { trim: true }).pieces, ['a', 'b'])
  assert.equal(splitText(',', '', ','.repeat(50), { limit: 10 }).capped, true)
  assert.deepEqual(splitText('x', '', '', { removeEmpty: true }).pieces, [])
  assert.equal(splitText('(', '', 'a').error, 'The pattern is not valid: unterminated group.')
})

test('extracting whole matches and groups', () => {
  const text = '2024-05-01 and 2025-12-31'
  const source = '(?<year>\\d{4})-(\\d{2})-(\\d{2})'
  assert.deepEqual(extractMatches(source, 'g', text).values, ['2024-05-01', '2025-12-31'])
  assert.deepEqual(extractMatches(source, 'g', text, { group: 'year' }).values, ['2024', '2025'])
  assert.deepEqual(extractMatches(source, 'g', text, { group: '2' }).values, ['05', '12'])
  assert.deepEqual(extractMatches(source, 'g', text, { group: '0' }).values, ['2024-05-01', '2025-12-31'])
  assert.equal(extractMatches(source, 'g', text, { group: '4' }).error, 'The pattern has 3 groups, so there is no group 4.')
  assert.equal(extractMatches('(a)', 'g', 'a', { group: '2' }).error, 'The pattern has only 1 group, so there is no group 2.')
  assert.equal(extractMatches(source, 'g', text, { group: 'month' }).error, 'The pattern has no group named “month”. Its named groups are: year.')
  const result = extractMatches(source, '', text)
  assert.equal(result.total, 2, 'extracting always finds every match')
  assert.deepEqual(result.columns, ['#', 'Position', 'Match', 'year', 'Group 2', 'Group 3'])
  assert.deepEqual(result.rows[1], ['2', '15', '2025-12-31', '2025', '12', '31'])
  assert.deepEqual(extractMatches('a(b)?', 'g', 'a ab', { group: '1' }).values, ['', 'b'])
})

test('counting several patterns, and the task switch', () => {
  assert.deepEqual(countAll([{ id: 'd', source: '\\d', flags: '' }, { id: 'bad', source: '(', flags: '' }], 'a1b22').counts, { d: 3, bad: -1 })
  assert.equal(runRegexTask({ op: 'match', source: 'a', flags: 'g', text: 'banana', replacement: 'o' }).replaced, 'bonono')
  assert.equal(runRegexTask({ op: 'match', source: 'a', flags: 'g', text: 'banana' }).replaced, undefined)
  assert.equal(runRegexTask({ op: 'nope' }).error, 'Unknown regex task.')
})

// A stand-in for Worker: `behaviour` decides how it answers.
function fakeWorkers(behaviour) {
  const made = []
  const create = () => {
    const worker = {
      terminated: false,
      terminate() { this.terminated = true },
      postMessage(message) { setTimeout(() => behaviour(worker, message), 0) },
    }
    made.push(worker)
    return worker
  }
  return { create, made }
}
const answer = (worker, message) => {
  worker.onmessage?.({ data: { id: message.id, started: true } })
  worker.onmessage?.({ data: { id: message.id, result: runRegexTask(message.task) } })
}

test('the runner returns worker results and reuses the worker', async () => {
  const { create, made } = fakeWorkers(answer)
  const run = createRegexRunner({ createWorker: create, timeoutMs: 200 })
  const first = await run({ op: 'match', source: 'a', flags: 'g', text: 'banana' })
  assert.equal(first.total, 3)
  assert.equal((await run({ op: 'split', source: ',', flags: '', text: 'a,b' })).pieces.length, 2)
  assert.equal(made.length, 1)
})

test('a pattern that runs too long is stopped and the worker is thrown away', async () => {
  const { create, made } = fakeWorkers((worker, message) => worker.onmessage?.({ data: { id: message.id, started: true } }))
  const run = createRegexRunner({ createWorker: create, timeoutMs: 30, startLimitMs: 1000 })
  const result = await run({ op: 'match', source: '(a+)+$', flags: '', text: 'aaaa!' })
  assert.equal(result.error, TOO_LONG)
  assert.equal(result.timedOut, true)
  assert.equal(made[0].terminated, true)
  await run({ op: 'match', source: 'a', flags: '', text: 'a' }).catch(() => {})
  assert.equal(made.length, 2, 'a fresh worker is made for the next task')
})

test('a worker that never starts, or crashes, gives a plain error', async () => {
  const silent = fakeWorkers(() => {})
  assert.equal(await createRegexRunner({ createWorker: silent.create, startLimitMs: 30 })({ op: 'match', source: 'a', flags: '', text: 'a' }).then(r => r.error), NOT_STARTED)
  const crashing = fakeWorkers(worker => worker.onerror?.({ preventDefault() {} }))
  const crashed = await createRegexRunner({ createWorker: crashing.create })({ op: 'match', source: 'a', flags: '', text: 'a' })
  assert.equal(crashed.error, CRASHED)
  assert.equal(crashing.made[0].terminated, true)
})

test('a new task cancels the one still running', async () => {
  const { create, made } = fakeWorkers((worker, message) => {
    worker.onmessage?.({ data: { id: message.id, started: true } })
    if (message.task.text === 'slow') return
    worker.onmessage?.({ data: { id: message.id, result: runRegexTask(message.task) } })
  })
  const run = createRegexRunner({ createWorker: create, timeoutMs: 500 })
  const slow = run({ op: 'match', source: 'a', flags: '', text: 'slow' })
  const fast = run({ op: 'match', source: 'a', flags: '', text: 'fast' })
  assert.deepEqual(await slow, { cancelled: true })
  assert.equal((await fast).total, 1)
  assert.equal(made[0].terminated, true)
})

test('without workers the runner runs inline', async () => {
  const inline = createRegexRunner({ createWorker: null })
  assert.equal((await inline({ op: 'match', source: 'a', flags: 'g', text: 'aa' })).total, 2)
  const blocked = createRegexRunner({ createWorker: () => { throw new Error('blocked') } })
  assert.equal((await blocked({ op: 'match', source: 'a', flags: 'g', text: 'aaa' })).total, 3)
})

test('the splitter tool', async () => {
  const out = await regexSplitter.run(regexSplitter.input.sample, specValues(regexSplitter, regexSplitter.input.sampleOptions))
  assert.equal(out.output, 'apples\npears\nbananas\ncherries\nlemons\nlimes')
  assert.equal(out.stats[0].value, '6')
  assert.equal((await regexSplitter.run('a,b', specValues(regexSplitter, { join: 'json' }))).output, '[\n  "a",\n  "b"\n]')
  assert.equal((await regexSplitter.run('a,b', specValues(regexSplitter, { join: 'numbered' }))).output, '1. a\n2. b')
  assert.equal((await regexSplitter.run('a,b', specValues(regexSplitter, { pattern: '(' }))).error, 'The pattern is not valid: unterminated group.')
  assert.match((await regexSplitter.run('a', specValues(regexSplitter, { pattern: '' }))).note, /Type a pattern/)
  assert.match((await regexSplitter.run('a\nb,c', specValues(regexSplitter))).note, /contain line breaks/)
  assert.equal((await regexSplitter.run('aXbxc', specValues(regexSplitter, { pattern: 'x', ignoreCase: true }))).output, 'a\nb\nc')
  const literal = await regexSplitter.run('aXbxc', specValues(regexSplitter, { pattern: '/x/i' }))
  assert.equal(literal.output, 'a\nb\nc')
  assert.match(literal.note, /read as a \/pattern\/flags literal, so the pattern is x/)
  assert.equal((await regexSplitter.run('a,b', specValues(regexSplitter))).note, '', 'no note for a plain pattern')
})

test('the extractor tool', async () => {
  const out = await regexMatchExtractor.run(regexMatchExtractor.input.sample, specValues(regexMatchExtractor, regexMatchExtractor.input.sampleOptions))
  assert.equal(out.output, 'ada@example.com\ngrace@example.org')
  assert.deepEqual(out.table.columns, ['#', 'Position', 'Match', 'order', 'email', 'date'])
  const csv = await regexMatchExtractor.run('x=1, y="2,3"', specValues(regexMatchExtractor, { pattern: '(\\w)=("[^"]*"|\\d)', format: 'csv' }))
  assert.equal(csv.output, 'Group 1,Group 2\nx=1,x,1\n"y=""2,3""",y,"""2,3"""'.replace('Group 1,Group 2', 'Match,Group 1,Group 2'))
  assert.equal((await regexMatchExtractor.run('1 2 2 3', specValues(regexMatchExtractor, { unique: true, format: 'comma' }))).output, '1, 2, 3')
  assert.equal((await regexMatchExtractor.run('1 2', specValues(regexMatchExtractor, { format: 'json' }))).output, '[\n  "1",\n  "2"\n]')
  assert.match((await regexMatchExtractor.run('none here', specValues(regexMatchExtractor))).note, /No matches/)
  assert.match((await regexMatchExtractor.run('1', specValues(regexMatchExtractor, { group: '3' }))).error, /no group 3/)
})

test('splitter and extractor downloads follow the chosen format', async () => {
  const pieces = { lines: ['pieces.txt', 'text/plain'], numbered: ['pieces.txt', 'text/plain'], json: ['pieces.json', 'application/json'] }
  assert.deepEqual(Object.keys(pieces), regexSplitter.options.find(o => o.key === 'join').choices.map(c => c.value))
  for (const [join, file] of Object.entries(pieces)) {
    const out = await regexSplitter.run('a,b', specValues(regexSplitter, { join }))
    assert.deepEqual([out.filename, out.type], file, join)
  }
  const matches = { lines: ['matches.txt', 'text/plain'], comma: ['matches.txt', 'text/plain'], json: ['matches.json', 'application/json'], csv: ['matches.csv', 'text/csv'] }
  assert.deepEqual(Object.keys(matches), regexMatchExtractor.options.find(o => o.key === 'format').choices.map(c => c.value))
  for (const [format, file] of Object.entries(matches)) {
    const out = await regexMatchExtractor.run('1 2', specValues(regexMatchExtractor, { format }))
    assert.deepEqual([out.filename, out.type], file, format)
  }
  const failed = await regexMatchExtractor.run('1', specValues(regexMatchExtractor, { pattern: '(', format: 'json' }))
  assert.equal(failed.filename, undefined, 'an error has nothing to download')
})

test('escaping for each regex dialect', () => {
  const text = 'a.b*c?(d)[e]{f}|g^h$i\\j/k-l#m n'
  assert.equal(escapeRegex(text, 'js'), 'a\\.b\\*c\\?\\(d\\)\\[e\\]\\{f\\}\\|g\\^h\\$i\\\\j\\/k-l#m n')
  assert.equal(escapeRegex('a-b#c d', 'python'), 'a\\-b\\#c\\ d')
  assert.equal(escapeRegex('a b\tc#', 'dotnet'), 'a\\ b\\tc\\#')
  assert.equal(escapeRegex('a.b+c', 'bre'), 'a\\.b+c', 'basic POSIX: + is literal')
  assert.equal(escapeRegex('a.b+c', 'ere'), 'a\\.b\\+c')
  assert.throws(() => escapeRegex('x', 'cobol'), /Unknown regex dialect/)
  // Every dialect's escaped text, used as a JavaScript pattern with u, matches the original exactly.
  const tricky = 'Price: $9.99 (incl. tax)? [sale] {1,2} a|b ^start end$ back\\slash'
  for (const flavor of ['js', 'java', 'go']) {
    const re = new RegExp(`^${escapeRegex(tricky, flavor)}$`, 'u')
    assert.ok(re.test(tricky), flavor)
  }
  assert.ok(new RegExp(`^${escapeRegex(tricky, 'js')}$`).test(tricky))
  assert.equal(unescapeRegex('a\\.b\\*\\d\\\\'), 'a.b*\\d\\')
  assert.equal(wrapPattern('a\\.b', 'literal', 'g'), '/a\\.b/g')
  assert.equal(wrapPattern('a\\.b"', 'string'), '"a\\\\.b\\""')
  assert.ok(Object.keys(REGEX_FLAVORS).length >= 9)
})

test('the escape tool', () => {
  const run = (input, overrides) => regexEscape.run(input, specValues(regexEscape, overrides))
  assert.equal(run(regexEscape.input.sample).output, 'Price: \\$9\\.99 \\(incl\\. tax\\)\\? \\[sale\\]')
  assert.equal(run('a.b\nc*d', { eachLine: true, alternation: true }).output, '(?:a\\.b|c\\*d)')
  assert.equal(run('a.b\na.b', { eachLine: true, alternation: true }).output, 'a\\.b')
  assert.equal(run('a.b\nc', { eachLine: true }).output, 'a\\.b\nc')
  assert.equal(run('a.b\nc', { eachLine: true, alternation: true, flavor: 'ere' }).output, '(a\\.b|c)')
  assert.equal(run('a.b', { wrap: 'literal' }).output, '/a\\.b/')
  assert.equal(run('a.b', { wrap: 'string' }).output, '"a\\\\.b"')
  assert.equal(run('a\\.b', { mode: 'unescape' }), 'a.b')
  assert.match(run('a-b').note, /Hyphens are left alone/)
  assert.equal(run('1+1').stats[0].value, '1')
  assert.deepEqual(visibleOptions(regexEscape).map(o => o.key), ['mode', 'flavor', 'eachLine', 'wrap'])
})
