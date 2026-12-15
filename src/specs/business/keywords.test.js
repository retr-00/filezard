import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeWord, tokenize, extractKeywords, indexText, occurrences, matchKeywords, jobKeywordMatcher, MAX_CHARS } from './keywords.js'
import { specValues } from '../util.js'

const run = (input, overrides = {}) => jobKeywordMatcher.run(input, specValues(jobKeywordMatcher, overrides))

test('normalizeWord', () => {
  assert.equal(normalizeWord('Dashboards'), 'dashboard')
  assert.equal(normalizeWord('business'), 'business')
  assert.equal(normalizeWord('status'), 'status')
  assert.equal(normalizeWord('companies'), 'company')
  assert.equal(normalizeWord('processes'), 'process')
  assert.equal(normalizeWord('APIs'), 'api')
  assert.equal(normalizeWord('AWS'), 'aws')
  assert.equal(normalizeWord('front-end'), 'frontend')
  assert.equal(normalizeWord('A/B'), 'ab')
  assert.equal(normalizeWord('C++'), 'c++')
  assert.equal(normalizeWord('C#'), 'c#')
  assert.equal(normalizeWord('Node.js'), 'node.js')
  assert.equal(normalizeWord("client's"), 'client')
  assert.equal(normalizeWord('client’s'), 'client')
  // Verb forms meet at the same stem.
  const same = (...words) => assert.equal(new Set(words.map(normalizeWord)).size, 1, words.join(' / '))
  same('test', 'tests', 'testing', 'tested')
  same('manage', 'managed', 'managing')
  same('clean', 'cleaning', 'cleaned')
  same('run', 'running')
  same('plan', 'planned', 'planning')
  same('study', 'studied', 'studies')
  same('service', 'services')
  same('e-commerce', 'ecommerce')
  assert.notEqual(normalizeWord('skilled'), normalizeWord('skied'))
})

test('tokenize keeps technical words whole and skips numbers', () => {
  assert.deepEqual(tokenize('UI/UX and testing/QA').map(t => t.raw), ['UI/UX', 'and', 'testing', 'QA'])
  assert.deepEqual(tokenize('C++, C# and .NET with Node.js.').map(t => t.raw), ['C++', 'C#', 'and', '.NET', 'with', 'Node.js'])
  assert.deepEqual(tokenize('5+ years in 2024, R&D and e-commerce').map(t => t.raw), ['years', 'in', 'R&D', 'and', 'e-commerce'])
  assert.deepEqual(tokenize('Gestión de proyectos (Ágil)').map(t => t.norm), ['gestión', 'de', 'proyecto', 'ágil'])
  assert.deepEqual(tokenize(''), [])
  const [first] = tokenize('  hello')
  assert.equal(first.index, 2)
  assert.equal(first.end, 7)
})

test('extractKeywords ranks repeated words and phrases', () => {
  const { keywords } = extractKeywords('SQL and Python. Advanced SQL. Project management and project management tools.')
  assert.deepEqual(keywords.map(k => k.label), ['Project management', 'SQL', 'Python', 'tools'])
  assert.equal(keywords[0].phrase, true)
  assert.equal(keywords[0].count, 2)
  // Words that only appear inside the phrase are not listed again.
  assert.equal(keywords.some(k => k.key === 'management'), false)
  // A phrase never crosses punctuation or a line break.
  assert.equal(extractKeywords('Excel, SQL\nExcel, SQL').keywords.some(k => k.phrase), false)
  assert.equal(extractKeywords('data team data team', { phrases: false }).keywords.some(k => k.phrase), false)
  assert.deepEqual(extractKeywords('Acme Acme rocks', { ignore: ['acme'] }).keywords.map(k => k.key), ['rock'])
  assert.equal(extractKeywords('one two three four five six', { limit: 2 }).keywords.length, 2)
})

test('a capitalised name inside a sentence is one keyword', () => {
  const labels = extractKeywords('Dashboards in Tableau or Power BI, plus Google Analytics.').keywords.map(k => k.label)
  assert.ok(labels.includes('Power BI'))
  assert.ok(labels.includes('Google Analytics'))
  assert.equal(labels.includes('BI'), false)
  // At the start of a sentence or list item, capitals do not make a name.
  const start = extractKeywords('Excellent Communication. - Remote Friendly').keywords
  assert.equal(start.some(k => k.phrase), false)
})

test('matching counts joined and split spellings', () => {
  const index = indexText('Front end work with project-management and A/B tests')
  assert.equal(occurrences({ key: 'frontend', phrase: false }, index), 1)
  assert.equal(occurrences({ key: 'project management', phrase: true }, index), 1)
  assert.equal(occurrences({ key: 'ab', phrase: false }, index), 1)
  assert.equal(occurrences({ key: 'test', phrase: false }, index), 1)
  const result = matchKeywords('I know SQL and python', 'SQL, SQL, Python, Tableau')
  assert.equal(result.found, 2)
  assert.equal(result.missing, 1)
  assert.equal(Math.round(result.overlap), 67)
  assert.equal(Math.round(result.weighted), 75, 'SQL counts twice')
})

test('spec: notes when a text is missing', () => {
  assert.match(run('my résumé').note, /Paste the job description/)
  const noResume = run('', { jobDescription: 'Tableau dashboards with SQL' })
  assert.match(noResume.note, /Paste your résumé/)
  assert.equal(noResume.table.rows[0][3], '—')
  assert.match(run('x', { jobDescription: 'and the of' }).note, /No keywords/)
})

test('spec: the example compares a résumé with a job ad', () => {
  const out = run(jobKeywordMatcher.input.sample, jobKeywordMatcher.input.sampleOptions)
  const stat = label => out.stats.find(s => s.label === label).value
  const status = keyword => out.table.rows.find(r => r[0].toLowerCase() === keyword)?.[3]
  assert.equal(status('sql'), 'Found')
  assert.equal(status('data analyst'), 'Found')
  assert.equal(status('tableau'), 'Found')
  assert.equal(status('a/b'), 'Found')
  assert.equal(status('e-commerce'), 'Found', 'matches "ecommerce"')
  assert.equal(status('snowflake'), 'Missing')
  assert.equal(status('power bi'), 'Missing')
  assert.equal(status('build'), undefined, 'generic verbs are not keywords')
  assert.match(out.note, /Power BI/)
  assert.match(stat('Keyword overlap'), /^\d+%$/)
  const missingOnly = run(jobKeywordMatcher.input.sample, { ...jobKeywordMatcher.input.sampleOptions, show: 'missing' })
  assert.ok(missingOnly.table.rows.every(r => r[3] === 'Missing'))
  assert.ok(missingOnly.table.rows.length > 0)
})

test('spec: very long input is capped and said so', () => {
  const long = 'analytics '.repeat(MAX_CHARS / 5)
  const out = run(long, { jobDescription: long })
  assert.match(out.note, /Only the first 100,000 characters/)
  assert.equal(out.stats.find(s => s.label === 'Found').value, '1 of 1')
})
