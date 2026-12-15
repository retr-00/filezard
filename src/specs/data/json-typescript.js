// JSON to TypeScript (TextTool spec): interfaces (or type aliases) inferred
// from sample JSON. Objects in a list are merged, so a key missing from some
// items becomes optional (key?: …) and differing values become unions.
// Identical object shapes share one declaration.
import { parseJson, guardDepth } from './json-core.js'
import { shapeOf, pascalName, singular } from './json-shape.js'

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/** Generates TypeScript declarations for a parsed JSON value. */
export function jsonToTypeScript(value, { rootName = 'Root', style = 'interface', exportKeyword = true, arrays = 'brackets' } = {}) {
  const root = shapeOf(value)
  const declarations = []
  const bySignature = new Map()
  const used = new Set()
  const prefix = exportKeyword ? 'export ' : ''

  const uniqueName = base => {
    let name = base || 'Item'
    for (let n = 2; used.has(name); n++) name = `${base}${n}`
    used.add(name)
    return name
  }

  const listOf = type => {
    if (arrays === 'generic') return `Array<${type}>`
    return /[|&\s]/.test(type) ? `(${type})[]` : `${type}[]`
  }

  const declare = (shape, hint) => {
    const members = [...shape.props.entries()].map(([key, prop]) => ({ key, optional: prop.count < shape.objects, shape: prop.shape }))
    // Reserve the slot first so a parent is printed before its children.
    const slot = declarations.length
    declarations.push(null)
    const lines = members.map(m => {
      const name = IDENTIFIER.test(m.key) ? m.key : JSON.stringify(m.key)
      return `  ${name}${m.optional ? '?' : ''}: ${typeFor(m.shape, pascalName(m.key) || 'Item')};`
    })
    const body = lines.length ? `{\n${lines.join('\n')}\n}` : '{}'
    const existing = bySignature.get(body)
    if (existing) {
      declarations.splice(slot, 1)
      return existing
    }
    const name = uniqueName(hint)
    bySignature.set(body, name)
    declarations[slot] = style === 'type' ? `${prefix}type ${name} = ${lines.length ? body : 'Record<string, unknown>'};` : `${prefix}interface ${name} ${body}`
    return name
  }

  function typeFor(shape, hint) {
    const parts = []
    const kinds = shape.kinds
    if (kinds.has('string')) parts.push('string')
    if (kinds.has('integer') || kinds.has('number')) parts.push('number')
    if (kinds.has('boolean')) parts.push('boolean')
    if (kinds.has('object')) parts.push(shape.props.size ? declare(shape, hint) : 'Record<string, unknown>')
    if (kinds.has('array')) parts.push(listOf(shape.items && shape.items.kinds.size ? typeFor(shape.items, singular(hint)) : 'unknown'))
    if (kinds.has('null')) parts.push('null')
    return parts.length ? parts.join(' | ') : 'unknown'
  }

  const name = pascalName(rootName) || 'Root'
  if (root.kinds.size === 1 && root.kinds.has('object') && root.props.size) {
    used.add(name)
    const slot = declarations.length
    declarations.push(null)
    const lines = [...root.props.entries()].map(([key, prop]) => {
      const keyText = IDENTIFIER.test(key) ? key : JSON.stringify(key)
      return `  ${keyText}${prop.count < root.objects ? '?' : ''}: ${typeFor(prop.shape, pascalName(key) || 'Item')};`
    })
    const body = `{\n${lines.join('\n')}\n}`
    declarations[slot] = style === 'type' ? `${prefix}type ${name} = ${body};` : `${prefix}interface ${name} ${body}`
  } else {
    used.add(name)
    const type = typeFor(root, root.kinds.has('array') ? name : `${name}Value`)
    declarations.unshift(`${prefix}type ${name} = ${type};`)
  }
  return declarations.filter(Boolean).join('\n\n')
}

const SAMPLE = `{
  "id": 1042,
  "name": "Ada Lovelace",
  "email": null,
  "verified": true,
  "tags": ["math", "poetry"],
  "address": { "city": "London", "zip": "N1 9GU" },
  "orders": [
    { "id": "A-1", "total": 19.99, "items": [{ "sku": "NB-01", "qty": 2 }] },
    { "id": "A-2", "total": 5, "coupon": "SPRING", "items": [] }
  ]
}`

export const jsonToTypescript = {
  input: { label: 'JSON', placeholder: 'Paste sample JSON…', sample: SAMPLE, accept: '.json,.txt,application/json' },
  options: [
    { key: 'rootName', label: 'Name of the main type', type: 'text', default: 'Root', placeholder: 'Root' },
    { key: 'style', label: 'Declare as', type: 'select', default: 'interface', choices: [{ value: 'interface', label: 'interface' }, { value: 'type', label: 'type alias' }] },
    { key: 'arrays', label: 'Lists as', type: 'select', default: 'brackets', choices: [{ value: 'brackets', label: 'string[]' }, { value: 'generic', label: 'Array<string>' }] },
    { key: 'exportKeyword', label: 'Add export', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'TypeScript', filename: 'types.ts', type: 'text/plain' },
  run(input, options) {
    const parsed = parseJson(input)
    if (parsed.error) return { error: parsed.error }
    const output = guardDepth(() => jsonToTypeScript(parsed.value, options))
    if (typeof output !== 'string') return output
    return {
      output,
      stats: [{ label: 'Types', value: String((output.match(/^(?:export )?(?:interface|type) /gm) || []).length) }],
      note: 'Types are inferred from this sample only: keys missing from some list items are optional (?), and a key that is always null is typed null.',
    }
  },
}
