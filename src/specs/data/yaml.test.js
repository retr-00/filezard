import { test } from 'node:test'
import assert from 'node:assert/strict'
import { yamlToJson, jsonToYaml, yamlJsonConverter, describeYamlError, inspectValue, readYaml } from './yaml.js'
import { jsonToCsv, cellText, recordsFrom, tabulate } from './json-csv.js'
import { specValues } from '../util.js'

const run = (spec, input, overrides = {}) => spec.run(input, specValues(spec, overrides))

test('YAML to JSON: core schema, merge keys, block text', () => {
  const result = run(yamlToJson, yamlToJson.input.sample)
  const data = JSON.parse(result.output)
  assert.equal(data.version, 2.1)
  assert.equal(data.released, '2024-05-01', 'dates stay text')
  assert.deepEqual(data.servers[0], { host: 'alpha.example.com', retries: 3, timeout: 30 })
  assert.equal(data.servers[1].timeout, 60, 'a key after the merge wins')
  assert.equal(data.notes, 'Two lines\nof text\n')
  assert.deepEqual(JSON.parse(run(yamlToJson, 'a: yes\nb: on\nc: 0o17\nd: ~').output), { a: 'yes', b: 'on', c: 15, d: null })
})

test('YAML to JSON: documents, errors and special numbers', () => {
  assert.deepEqual(JSON.parse(run(yamlToJson, 'a: 1\n---\nb: 2').output), [{ a: 1 }, { b: 2 }])
  const first = run(yamlToJson, 'a: 1\n---\nb: 2', { documents: 'first' })
  assert.deepEqual(JSON.parse(first.output), { a: 1 })
  assert.match(first.note, /only the first/)
  assert.equal(run(yamlToJson, 'key: value\n  bad: x').error, 'Line 2, column 6: Bad indentation of a mapping entry')
  assert.match(run(yamlToJson, 'a: 1\na: 2').error, /^Line 2, column 1: Duplicated mapping key/)
  assert.match(run(yamlToJson, 'b: !!binary aGVsbG8=').error, /no JSON equivalent/)
  assert.equal(run(yamlToJson, '   ').error, 'The input is empty.')
  assert.equal(run(yamlToJson, '# only a comment').error, 'The YAML has no content, only comments or blank lines.')
  const special = run(yamlToJson, 'x: .nan\ny: [.inf, 1]')
  assert.deepEqual(JSON.parse(special.output), { x: null, y: [null, 1] })
  assert.match(special.note, /2 values are \.nan or \.inf/)
  assert.equal(run(yamlToJson, 'Hello world 123').output, '"Hello world 123"')
})

test('YAML alias bombs are refused before expanding', () => {
  const lines = ['a: &a ["x","x","x","x","x","x","x","x","x","x"]']
  const names = 'bcdefghij'
  for (let k = 0; k < names.length; k++) lines.push(`${names[k]}: &${names[k]} [${Array(10).fill(`*${k ? names[k - 1] : 'a'}`).join(',')}]`)
  const started = Date.now()
  const result = run(yamlToJson, lines.join('\n'))
  assert.match(result.error, /repeats its anchors/)
  assert.ok(Date.now() - started < 2000)
  const shared = readYaml('base: &b {x: 1}\none: *b\ntwo: *b').documents[0]
  assert.equal(inspectValue(shared).total, 7, 'the root plus three copies of {x: 1}, each counted as two values')
  assert.equal(inspectValue({ n: Number.NaN }).special, 1)
})

test('JSON to YAML', () => {
  const yaml = run(jsonToYaml, jsonToYaml.input.sample).output
  assert.match(yaml, /^name: filezard\nversion: 2\.1\nenabled: true\ntags:\n {2}- csv\n {2}- json\n/)
  assert.match(yaml, /answer: 'yes'/, 'text that YAML 1.1 reads as true is quoted')
  assert.match(yaml, /zip: '02134'/)
  assert.match(yaml, /contact: null/)
  assert.equal(run(jsonToYaml, '{"b":1,"a":{"d":1,"c":2}}', { sortKeys: true }).output, 'a:\n  c: 2\n  d: 1\nb: 1\n')
  assert.equal(run(jsonToYaml, '{"a":{"b":1}}', { indent: '4' }).output, 'a:\n    b: 1\n')
  assert.equal(run(jsonToYaml, `{"t":"${'word '.repeat(30)}"}`).output.split('\n').length, 2, 'no folding by default')
  assert.match(run(jsonToYaml, '{"a":}').error, /^Line 1, column 6/)
  assert.equal(yamlJsonConverter.options[0].key, 'direction')
  assert.equal(describeYamlError(new Error('plain')), 'Plain')
})

test('JSON to CSV', () => {
  const result = run(jsonToCsv, jsonToCsv.input.sample)
  assert.equal(result.output, [
    'id,name,address.city,address.zip,tags,active,email',
    '1,Ada Lovelace,London,N1 9GU,"[""math"",""poetry""]",true,',
    '2,"Grace, ""Amazing"" Hopper",New York,,[],false,',
    '3,Alan Turing,,,,,alan@example.com',
    '',
  ].join('\n'))
  const joined = run(jsonToCsv, '[{"tags":["a","b"],"n":{"x":1}}]', { arrays: 'join', flatten: false })
  assert.equal(joined.output, 'tags,n\na; b,"{""x"":1}"\n')
  const columns = run(jsonToCsv, '[{"tags":["a","b"]},{"tags":["c"]}]', { arrays: 'columns', delimiter: 'semicolon', lineEnding: 'crlf' })
  assert.equal(columns.output, 'tags.0;tags.1\r\na;b\r\nc;\r\n')
  assert.equal(run(jsonToCsv, '{"data":[{"a":1},{"a":2}],"page":1}').output, 'a\n1\n2\n')
  assert.match(run(jsonToCsv, '{"data":[{"a":1}],"page":1}').note, /under “data”/)
  assert.equal(run(jsonToCsv, '{"a":1}\n{"a":2}\n').output, 'a\n1\n2\n')
  assert.equal(run(jsonToCsv, '[[1,"x"],[2,"y"]]').output, '1,x\n2,y\n')
  assert.equal(run(jsonToCsv, '[1,"two",null]').output, 'value\n1\ntwo\n\n')
  assert.equal(run(jsonToCsv, '[{"f":"=1+1"}]', { formulaSafe: true }).output, 'f\n"\'=1+1"\n')
  assert.equal(run(jsonToCsv, '[{"a":1}]', { header: false, quoting: 'all' }).output, '"1"\n')
  assert.equal(run(jsonToCsv, '[]').note, 'The list is empty, so there are no rows.')
  assert.match(run(jsonToCsv, 'Hello world 123').error, /^Line 1, column 1/)
  assert.equal(cellText(null), '')
  assert.equal(cellText([1, [2]], 'join'), '1; [2]')
  assert.deepEqual(recordsFrom(5).records, [{ value: 5 }])
  assert.deepEqual(tabulate([{ a: { b: 1 } }], 'objects', { flatten: false }), { header: ['a'], rows: [['{"b":1}']] })
})

test('JSON to CSV: a list of 150,000 lists', () => {
  // Math.max(...rows) used to overflow, which was reported as "nested too deeply".
  const result = run(jsonToCsv, JSON.stringify(Array.from({ length: 150000 }, (_, i) => [i, 'x'])), { header: false })
  assert.equal(result.error, undefined)
  assert.equal(result.stats[1].value, '2')
  assert.ok(result.output.startsWith('0,x\n1,x\n'))
})

test('the YAML engine names its download after the direction', () => {
  const toJson = run(yamlJsonConverter, 'a: 1', { direction: 'yaml' })
  assert.deepEqual([toJson.filename, toJson.type], ['converted.json', 'application/json'])
  assert.deepEqual(JSON.parse(toJson.output), { a: 1 })
  const toYaml = run(yamlJsonConverter, '{"a":1}', { direction: 'json' })
  assert.deepEqual([toYaml.filename, toYaml.type], ['converted.yaml', 'application/yaml'])
  assert.equal(toYaml.output, 'a: 1\n')
  // The presets agree with their own output settings.
  for (const [spec, input] of [[yamlToJson, yamlToJson.input.sample], [jsonToYaml, jsonToYaml.input.sample]]) {
    const out = run(spec, input)
    assert.deepEqual([out.filename, out.type], [spec.output.filename, spec.output.type])
  }
  assert.equal(run(yamlToJson, 'a: [').filename, undefined, 'an error has nothing to download')
})

test('JSON to CSV: a tab delimiter makes a .tsv download', () => {
  const sample = '[{"a":1,"b":2}]'
  const expected = { comma: ['data.csv', 'text/csv'], semicolon: ['data.csv', 'text/csv'], tab: ['data.tsv', 'text/tab-separated-values'], pipe: ['data.csv', 'text/csv'] }
  assert.deepEqual(Object.keys(expected), jsonToCsv.options.find(o => o.key === 'delimiter').choices.map(c => c.value))
  for (const [delimiter, file] of Object.entries(expected)) {
    const out = run(jsonToCsv, sample, { delimiter })
    assert.deepEqual([out.filename, out.type], file, delimiter)
  }
  assert.equal(run(jsonToCsv, sample, { delimiter: 'tab' }).output, 'a\tb\n1\t2\n')
})
