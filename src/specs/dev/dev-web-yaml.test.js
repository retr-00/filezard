import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadAll, CORE_SCHEMA, mergeTag } from 'js-yaml'
import { parseYamlAst, checkYamlAst, formatYaml, yamlStats, yamlFormatter, YamlError } from './dev-web-yaml.js'
import { specValues } from '../util.js'

const run = (input, overrides = {}) => yamlFormatter.run(input, specValues(yamlFormatter, overrides))
const values = text => loadAll(text, { schema: CORE_SCHEMA.withTags(mergeTag) })

const MESSY = `defaults: &defaults
  image:   "node:22-alpine"
  env: {NODE_ENV: production,   LOG_LEVEL: info}
web:
  <<: *defaults
  ports: [ "8080:80", '8443:443' ]
  enabled:    yes
  ratio: 1.50
  script: |
    echo "a"
    echo "b"
---
- one
-   two
`

test('formatting keeps anchors, aliases, merge keys, quoting and block text', () => {
  const { output } = formatYaml(MESSY)
  assert.equal(output, `defaults: &defaults
  image: "node:22-alpine"
  env: {NODE_ENV: production, LOG_LEVEL: info}
web:
  <<: *defaults
  ports: ["8080:80", '8443:443']
  enabled: yes
  ratio: 1.50
  script: |
    echo "a"
    echo "b"
---
- one
- two
`)
  // The data does not change, and formatting twice changes nothing.
  assert.deepEqual(values(output), values(MESSY))
  assert.equal(formatYaml(output).output, output)
})

test('custom tags such as CloudFormation !Ref and !Sub survive', () => {
  const src = 'Resources:\n  Bucket:\n    Type:   AWS::S3::Bucket\n    Properties:\n      BucketName: !Sub "${AWS::StackName}-logs"\n      Tags: [ !Ref Env ]\n'
  assert.equal(formatYaml(src).output, 'Resources:\n  Bucket:\n    Type: AWS::S3::Bucket\n    Properties:\n      BucketName: !Sub "${AWS::StackName}-logs"\n      Tags: [!Ref Env]\n')
})

test('options: indent, list indent, expand flow, quotes, sort keys, wrapping', () => {
  assert.equal(formatYaml('a:\n  b: [1, 2]', { indent: 4, expandFlow: true }).output, 'a:\n    b:\n        - 1\n        - 2\n')
  assert.equal(formatYaml('a:\n  - 1', { indentLists: false }).output, 'a:\n- 1\n')
  assert.equal(formatYaml('a: \'x\'\nb: "y"', { quotes: 'double' }).output, 'a: "x"\nb: "y"\n')
  assert.equal(formatYaml('a: \'x\'\nb: "y"', { quotes: 'single' }).output, "a: 'x'\nb: 'y'\n")
  // A line break inside single quotes is written as a blank line; the value is unchanged.
  const single = formatYaml('b: "line\\nbreak"', { quotes: 'single' }).output
  assert.equal(single, "b: 'line\n\n  break'\n")
  assert.deepEqual(values(single), [{ b: 'line\nbreak' }])
  assert.equal(formatYaml('b: 1\na: {d: 1, c: 2}\n<<: {x: 1}', { sortKeys: true }).output, '<<: {x: 1}\na: {c: 2, d: 1}\nb: 1\n')
  const long = `text: ${'word '.repeat(30).trim()}`
  assert.equal(formatYaml(long).output, `${long}\n`)
  assert.match(formatYaml(long, { lineWidth: 80 }).output, /^text: >-\n {2}word/)
  const sortBlocked = formatYaml('z: &x 1\na: *x', { sortKeys: true })
  assert.equal(sortBlocked.output, 'z: &x 1\na: *x\n')
  assert.match(sortBlocked.notes[0], /alias would have ended up before its anchor/)
})

test('errors: syntax with line and column, duplicate keys, unknown aliases', () => {
  const error = text => {
    try { formatYaml(text) } catch (e) { assert.ok(e instanceof YamlError); return e }
    return assert.fail('expected an error')
  }
  const indent = error('a:\n  b: 1\n c: 2')
  assert.deepEqual([indent.line, indent.column], [3, 2])
  assert.match(indent.message, /^Bad indentation/)
  assert.match(error('a:\n\tb: 1').message, /does not allow tabs/)
  assert.match(error('a: [1, 2').message, /never closed/)
  assert.match(error('a: {x: 1 y: 2}').message, /comma is missing/)
  assert.match(error("a: 'abc").message, /' quote is never closed/)
  assert.match(error('a:1\nb: 2').message, /space after its colon/)
  assert.equal(error('a: 1\nb: 2\na: 3').message, 'The key "a" appears twice in the same mapping.')
  assert.equal(error('x: *nope').message, 'The alias *nope has no matching anchor &nope before it.')
  assert.equal(error('a: 1\n---\nb: *a').message, 'The alias *a has no matching anchor &a before it (document 2).')
  assert.match(error('['.repeat(5000) + ']'.repeat(5000)).message, /nested more than 100 levels deep/)
  assert.deepEqual(checkYamlAst(parseYamlAst('a: 1\n"a": 2')), ['The key "a" appears twice in the same mapping.'])
  assert.deepEqual(checkYamlAst(parseYamlAst('1: a\n"1": b')), [], 'the number 1 and the text "1" are different keys')
})

test('stats', () => {
  // Keys: 2 at the top, 2 in defaults, 2 in env, 5 in web. Items: 2 ports, 2 in the second document.
  assert.deepEqual(yamlStats(parseYamlAst(MESSY)), { documents: 2, keys: 11, items: 4, anchors: 1, aliases: 1, depth: 3 })
  assert.deepEqual(yamlStats(parseYamlAst('')), { documents: 0, keys: 0, items: 0, anchors: 0, aliases: 0, depth: 0 })
})

test('the spec always says that comments are removed', () => {
  const out = run(yamlFormatter.input.sample)
  assert.equal(out.error, undefined)
  assert.match(out.note, /Comments are not kept/)
  assert.match(out.output, /<<: \*defaults/)
  assert.match(out.output, /command: !join \[npm, run, start\]/)
  assert.match(run('a: 1').note, /does not keep comments/)
  assert.match(run('Hello world 123').note, /single value/)
  assert.equal(run('# only a comment\n').output, '')
  assert.match(run('a: [1').error, /^Line 1, column 6: /)
  assert.equal(run('a: 1', { indent: '4', lineWidth: '80' }).output, 'a: 1\n')
})

test('long documents are formatted quickly', () => {
  const big = Array.from({ length: 3000 }, (_, i) => `item${i}:\n  name: "Item ${i}"\n  tags: [a, b, c]\n  nested: {x: ${i}}`).join('\n')
  const start = Date.now()
  const { output } = formatYaml(big)
  assert.ok(Date.now() - start < 4000)
  assert.deepEqual(values(output), values(big))
})
