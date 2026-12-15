// YAML formatter and validator, built on js-yaml's syntax tree (parseEvents →
// eventsToAst → present). Working on the tree rather than loading values keeps
// anchors (&base), aliases (*base), merge keys (<<), custom tags (!Ref, !Sub),
// block scalars and quoting as written. js-yaml's tree has no comments, so
// formatting always removes them; the tool says so on every run.
import { parseEvents, eventsToAst, present, visit, CORE_SCHEMA, SCALAR_STYLE, COLLECTION_STYLE } from 'js-yaml'
import { formatCount } from '../text/spec-utils.js'
import { errorMessage } from './dev-web-common.js'

// Plain-words explanations for js-yaml's most common syntax errors.
const HINTS = {
  'bad indentation of a mapping entry': 'Bad indentation: this key does not line up with the keys around it, or a value contains ": " and needs quotes.',
  'bad indentation of a sequence entry': 'Bad indentation: this "- " list item does not line up with the items around it.',
  'tab characters must not be used in indentation': 'YAML does not allow tabs for indentation. Use spaces.',
  'unexpected end of the stream within a flow collection': 'A [ or { is never closed.',
  'missed comma between flow collection entries': 'A comma is missing between items inside [ ] or { }.',
  'unexpected end of the stream within a single quoted scalar': "A ' quote is never closed.",
  'unexpected end of the stream within a double quoted scalar': 'A " quote is never closed.',
  'end of the stream or a document separator is expected': 'Unexpected text: check the indentation here, and that every key has a space after its colon (key: value).',
  'deficient indentation': 'This line is not indented enough for the block it belongs to.',
  "expected ':' after a mapping key": 'A ":" is missing after a key, or the indentation is off.',
}

export class YamlError extends Error {
  constructor(message, line, column) {
    super(message)
    this.name = 'YamlError'
    this.line = line
    this.column = column
  }
}

/** Parses YAML text into js-yaml AST documents. Throws YamlError with 1-based line and column. */
export function parseYamlAst(text) {
  let events
  try {
    events = parseEvents(text, {})
    return eventsToAst(events, { source: text, schema: CORE_SCHEMA })
  } catch (e) {
    const reason = e?.reason || errorMessage(e)
    const depth = /^nesting exceeded maxDepth \((\d+)\)/i.exec(reason)
    const hint = depth ? `Lists and maps are nested more than ${depth[1]} levels deep, which is more than this tool handles.` : HINTS[reason]
    const line = e?.mark ? e.mark.line + 1 : null
    const column = e?.mark ? e.mark.column + 1 : null
    throw new YamlError(hint ? `${hint} (${reason})` : `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`, line, column)
  }
}

const scalarKey = node => (node?.kind === 'scalar' ? `${node.tag}\u0000${node.value}` : null)

/**
 * Checks what the syntax tree allows but YAML loaders reject: a key repeated in
 * one mapping, and aliases (*name) used before or without their anchor (&name).
 */
export function checkYamlAst(docs) {
  const problems = []
  docs.forEach((doc, index) => {
    const anchors = new Set()
    const where = docs.length > 1 ? ` (document ${index + 1})` : ''
    visit([doc], node => {
      if (node.kind === 'alias') {
        if (!anchors.has(node.anchor)) problems.push(`The alias *${node.anchor} has no matching anchor &${node.anchor} before it${where}.`)
        return undefined
      }
      if (node.anchor) anchors.add(node.anchor)
      if (node.kind === 'mapping') {
        const seen = new Set()
        for (const { key } of node.items) {
          const id = scalarKey(key)
          if (id === null) continue
          if (seen.has(id)) problems.push(`The key "${key.value}" appears twice in the same mapping${where}.`)
          seen.add(id)
        }
      }
      return undefined
    })
  })
  return problems
}

function aliasesFollowAnchors(docs) {
  for (const doc of docs) {
    const anchors = new Set()
    let ok = true
    visit([doc], node => {
      if (node.kind === 'alias' && !anchors.has(node.anchor)) ok = false
      if (node.kind !== 'alias' && node.anchor) anchors.add(node.anchor)
      return undefined
    })
    if (!ok) return false
  }
  return true
}

const MERGE_TAG = 'tag:yaml.org,2002:merge'
const keyText = item => (item.key?.kind === 'scalar' ? item.key.value : null)

function sortMappings(docs) {
  visit(docs, node => {
    if (node.kind !== 'mapping' || node.items.some(item => keyText(item) === null)) return undefined
    const merges = node.items.filter(item => keyText(item) === '<<' || item.key.tag === MERGE_TAG)
    const rest = node.items.filter(item => !merges.includes(item))
    rest.sort((a, b) => (keyText(a) < keyText(b) ? -1 : keyText(a) > keyText(b) ? 1 : 0))
    node.items = [...merges, ...rest]
    return undefined
  })
}

/** Statistics of a parsed document set. */
export function yamlStats(docs) {
  const stats = { documents: docs.length, keys: 0, items: 0, anchors: 0, aliases: 0, depth: 0 }
  visit(docs, (node, ctx) => {
    if (ctx.depth + 1 > stats.depth && node.kind !== 'scalar' && node.kind !== 'alias') stats.depth = ctx.depth + 1
    if (node.kind === 'mapping') stats.keys += node.items.length
    if (node.kind === 'sequence') stats.items += node.items.length
    if (node.kind === 'alias') stats.aliases++
    else if (node.anchor) stats.anchors++
    return undefined
  })
  return stats
}

/**
 * Formats YAML. options: indent (2 or 4), lineWidth (-1 = never wrap), indentLists,
 * expandFlow (turn [a, b] and {x: 1} into block style), quotes ('keep' | 'single' | 'double'),
 * sortKeys. Returns { output, docs, notes }. Throws YamlError.
 */
export function formatYaml(text, { indent = 2, lineWidth = -1, indentLists = true, expandFlow = false, quotes = 'keep', sortKeys = false } = {}) {
  const docs = parseYamlAst(text)
  const problems = checkYamlAst(docs)
  if (problems.length) throw new YamlError(problems[0], null, null)
  const notes = []
  if (expandFlow || quotes !== 'keep') {
    visit(docs, node => {
      if (expandFlow && (node.kind === 'mapping' || node.kind === 'sequence')) node.style = COLLECTION_STYLE.BLOCK
      if (node.kind === 'scalar' && quotes !== 'keep' && (node.style === SCALAR_STYLE.SINGLE_QUOTED || node.style === SCALAR_STYLE.DOUBLE_QUOTED)) {
        node.style = quotes === 'single' ? SCALAR_STYLE.SINGLE_QUOTED : SCALAR_STYLE.DOUBLE_QUOTED
      }
      return undefined
    })
  }
  if (sortKeys) {
    const sorted = parseYamlAst(text)
    sortMappings(sorted)
    if (aliasesFollowAnchors(sorted)) {
      sortMappings(docs)
    } else {
      notes.push('Keys were not sorted: an alias would have ended up before its anchor.')
    }
  }
  const output = present(docs, {
    schema: CORE_SCHEMA,
    indent,
    lineWidth,
    seqNoIndent: !indentLists,
    quoteStyle: quotes === 'double' ? 'double' : 'single',
  })
  return { output, docs, notes }
}

const SAMPLE = `# Service settings
defaults: &defaults
  image:   "node:22-alpine"
  restart: unless-stopped
  env: {NODE_ENV: production,   LOG_LEVEL: info}
services:
  web:
    <<: *defaults
    ports: [ "8080:80", "8443:443" ]
    command: !join [npm, run, start]
  worker:
    <<: *defaults
    replicas:   3
    script: |
      echo "starting"
      node worker.js
`

export const yamlFormatter = {
  input: { label: 'YAML', placeholder: 'Paste YAML here…', sample: SAMPLE, accept: '.yaml,.yml,.txt,text/yaml,text/plain' },
  options: [
    { key: 'indent', label: 'Indent', type: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }] },
    { key: 'lineWidth', label: 'Wrap long text', type: 'select', default: 'never', choices: [
      { value: 'never', label: 'Never' }, { value: '80', label: 'At 80 characters' }, { value: '120', label: 'At 120 characters' },
    ] },
    { key: 'quotes', label: 'Quoted strings', type: 'select', default: 'keep', choices: [
      { value: 'keep', label: 'Keep quotes as written' }, { value: 'single', label: "Prefer 'single' quotes" }, { value: 'double', label: 'Prefer "double" quotes' },
    ] },
    { key: 'indentLists', label: 'Indent lists under their key', type: 'toggle', default: true },
    { key: 'expandFlow', label: 'Expand inline [lists] and {maps} into blocks', type: 'toggle', default: false },
    { key: 'sortKeys', label: 'Sort keys alphabetically', type: 'toggle', default: false },
  ],
  output: { label: 'Formatted YAML', filename: 'formatted.yaml', type: 'text/yaml' },
  monospace: true,
  run(input, options) {
    let result
    try {
      result = formatYaml(input, {
        indent: options.indent === '4' ? 4 : 2,
        lineWidth: options.lineWidth === 'never' ? -1 : Number(options.lineWidth) || -1,
        indentLists: options.indentLists,
        expandFlow: options.expandFlow,
        quotes: options.quotes,
        sortKeys: options.sortKeys,
      })
    } catch (e) {
      if (e instanceof YamlError) return { error: e.line ? `Line ${e.line}, column ${e.column}: ${e.message}` : e.message }
      return { error: `This YAML could not be read: ${errorMessage(e)}` }
    }
    const stats = yamlStats(result.docs)
    if (!stats.documents) return { output: '', note: 'There is no YAML content here, only comments or blank lines.' }
    const notes = [...result.notes]
    const hasComments = /(^|\s)#/m.test(input)
    notes.push(hasComments ? 'Comments are not kept: formatting removes them.' : 'Formatting does not keep comments.')
    if (stats.documents === 1 && result.docs[0].contents?.kind === 'scalar') notes.push('This YAML is a single value, not a list or a set of keys.')
    return {
      output: result.output,
      stats: [
        { label: 'Valid', value: 'Yes' },
        { label: 'Documents', value: formatCount(stats.documents) },
        { label: 'Keys', value: formatCount(stats.keys) },
        { label: 'List items', value: formatCount(stats.items) },
        { label: 'Anchors / aliases', value: `${formatCount(stats.anchors)} / ${formatCount(stats.aliases)}` },
        { label: 'Depth', value: formatCount(stats.depth) },
      ],
      note: notes.join(' '),
    }
  },
}
