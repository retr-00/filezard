// YAML ⇄ JSON (TextTool specs). js-yaml v5 with the YAML 1.2 core schema plus
// merge keys (<<), so dates stay text and "yes"/"no" stay text. Aliases are
// checked before printing: a few lines of YAML can repeat anchors into billions
// of values, which would freeze the page if expanded.
import { loadAll, dump, CORE_SCHEMA, mergeTag } from 'js-yaml'
import { preset, formatNumber } from '../util.js'
import { parseJson, unsafeNote, guardDepth } from './json-core.js'

const SCHEMA = CORE_SCHEMA.withTags(mergeTag)
const MAX_VALUES = 1000000
const count = n => formatNumber(n, 0)

/** "Line 3, column 5: bad indentation of a mapping entry" from a YAMLException. */
export function describeYamlError(error) {
  const reason = String(error?.reason || error?.message || 'This YAML could not be read.').replace(/\s*\(\d+:\d+\)\s*$/, '')
  const text = reason.charAt(0).toUpperCase() + reason.slice(1)
  const friendly = /unknown (?:scalar|mapping|sequence) tag/i.test(text) ? `${text}. This tag has no JSON equivalent.` : text
  return error?.mark ? `Line ${error.mark.line + 1}, column ${error.mark.column + 1}: ${friendly}` : friendly
}

/**
 * Counts the values a structure expands to (aliases counted every time they are
 * used) and finds .nan / .inf numbers. Throws on self-references.
 */
export function inspectValue(value, limit = MAX_VALUES) {
  const memo = new Map()
  const active = new Set()
  let special = 0
  const size = v => {
    if (typeof v === 'number' && !Number.isFinite(v)) { special++; return 1 }
    if (v === null || typeof v !== 'object') return 1
    if (memo.has(v)) return memo.get(v)
    if (active.has(v)) throw new Error('The YAML refers to itself (an alias inside its own anchor), which JSON cannot show.')
    active.add(v)
    let n = 1
    for (const child of Array.isArray(v) ? v : Object.values(v)) {
      n += size(child)
      if (n > limit) break
    }
    active.delete(v)
    memo.set(v, n)
    return n
  }
  const total = size(value)
  return { total, special }
}

/** Parses YAML text into a list of documents, or { error }. */
export function readYaml(text) {
  try {
    return { documents: loadAll(text, { schema: SCHEMA }) }
  } catch (e) {
    return { error: describeYamlError(e) }
  }
}

const INDENTS = [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }]

// Downloads are named after what the conversion writes.
export const JSON_DOWNLOAD = { filename: 'converted.json', type: 'application/json' }
export const YAML_DOWNLOAD = { filename: 'converted.yaml', type: 'application/yaml' }

export const yamlJsonConverter = {
  input: { label: 'YAML', placeholder: 'Paste YAML…', accept: '.yaml,.yml,.json,.txt,application/yaml,text/yaml,application/json' },
  options: [
    { key: 'direction', label: 'Convert', type: 'select', default: 'yaml', choices: [{ value: 'yaml', label: 'YAML to JSON' }, { value: 'json', label: 'JSON to YAML' }] },
    { key: 'indent', label: 'Indentation', type: 'select', default: '2', choices: INDENTS },
    {
      key: 'documents', label: 'Several YAML documents (---)', type: 'select', default: 'list', show: v => v.direction === 'yaml',
      choices: [{ value: 'list', label: 'Put them in a JSON list' }, { value: 'first', label: 'Use only the first' }],
    },
    { key: 'sortKeys', label: 'Sort keys A to Z', type: 'toggle', default: false },
    { key: 'fold', label: 'Fold long text over several lines', type: 'toggle', default: false, show: v => v.direction === 'json' },
  ],
  monospace: true,
  output: { label: 'Result', filename: 'converted.txt' },
  run(input, options) {
    const indent = options.indent === '4' ? 4 : 2
    if (options.direction === 'json') {
      const parsed = parseJson(input)
      if (parsed.error) return { error: parsed.error }
      return guardDepth(() => {
        const output = dump(parsed.value, { indent, lineWidth: options.fold ? 80 : -1, noRefs: true, sortKeys: !!options.sortKeys })
        return { output, ...YAML_DOWNLOAD, note: unsafeNote(parsed.unsafe) }
      })
    }
    if (!input.trim()) return { error: 'The input is empty.' }
    const read = readYaml(input)
    if (read.error) return { error: read.error }
    if (!read.documents.length) return { error: 'The YAML has no content, only comments or blank lines.' }
    const value = options.documents === 'first' || read.documents.length === 1 ? read.documents[0] : read.documents
    let inspected
    try {
      inspected = inspectValue(value)
    } catch (e) {
      return { error: e.message }
    }
    if (inspected.total > MAX_VALUES) return { error: `This YAML repeats its anchors (*aliases) so much that the JSON would hold more than ${count(MAX_VALUES)} values, so it was not expanded.` }
    return guardDepth(() => {
      const sorted = options.sortKeys ? sortDeep(value) : value
      const output = JSON.stringify(sorted, null, indent) ?? 'null'
      const notes = []
      if (read.documents.length > 1) notes.push(options.documents === 'first' ? `The YAML has ${read.documents.length} documents; only the first was converted.` : `The YAML has ${read.documents.length} documents, so the JSON is a list of them.`)
      if (inspected.special) notes.push(`${inspected.special === 1 ? '1 value is' : `${count(inspected.special)} values are`} .nan or .inf, which JSON cannot hold, so ${inspected.special === 1 ? 'it became' : 'they became'} null.`)
      return { output, ...JSON_DOWNLOAD, note: notes.join(' ') }
    })
  },
}

function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(key => [key, sortDeep(value[key])]))
}

const YAML_SAMPLE = `# Service settings
name: filezard
version: 2.1
enabled: true
released: 2024-05-01
defaults: &defaults
  retries: 3
  timeout: 30
servers:
  - host: alpha.example.com
    <<: *defaults
  - host: beta.example.com
    <<: *defaults
    timeout: 60
notes: |
  Two lines
  of text
`

export const yamlToJson = preset(yamlJsonConverter, {
  fixed: { direction: 'yaml' },
  input: { ...yamlJsonConverter.input, sample: YAML_SAMPLE },
  output: { label: 'JSON', filename: 'converted.json', type: 'application/json' },
})

export const jsonToYaml = preset(yamlJsonConverter, {
  fixed: { direction: 'json' },
  input: {
    label: 'JSON',
    placeholder: 'Paste JSON…',
    accept: '.json,.txt,application/json',
    sample: '{\n  "name": "filezard",\n  "version": 2.1,\n  "enabled": true,\n  "tags": ["csv", "json"],\n  "answer": "yes",\n  "zip": "02134",\n  "owner": { "team": "Data tools", "contact": null }\n}',
  },
  output: { label: 'YAML', filename: 'converted.yaml', type: 'application/yaml' },
})
