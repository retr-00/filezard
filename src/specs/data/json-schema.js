// JSON Schema generator (TextTool spec): writes a draft-07 schema that describes
// a sample JSON document — types, properties, required keys, list items and
// common string formats. It does not validate documents against a schema.
import { parseJson, guardDepth } from './json-core.js'
import { shapeOf, sharedFormat } from './json-shape.js'
import { setOwn } from './objects.js'

/** Draft-07 schema for a shape. */
export function schemaFor(shape, options = {}) {
  const { required = 'all', formats = true, additional = true } = options
  const kinds = shape.kinds
  const types = []
  if (kinds.has('object')) types.push('object')
  if (kinds.has('array')) types.push('array')
  if (kinds.has('string')) types.push('string')
  if (kinds.has('number')) types.push('number')
  else if (kinds.has('integer')) types.push('integer')
  if (kinds.has('boolean')) types.push('boolean')
  if (kinds.has('null')) types.push('null')
  if (!types.length) return {}
  const schema = { type: types.length === 1 ? types[0] : types }
  if (kinds.has('object')) {
    const properties = {}
    const needed = []
    for (const [key, prop] of shape.props) {
      setOwn(properties, key, schemaFor(prop.shape, options))
      if (prop.count === shape.objects) needed.push(key)
    }
    schema.properties = properties
    if (required === 'all' && needed.length) schema.required = needed
    if (!additional) schema.additionalProperties = false
  }
  if (kinds.has('array')) schema.items = shape.items && shape.items.kinds.size ? schemaFor(shape.items, options) : {}
  if (kinds.has('string') && formats) {
    const format = sharedFormat(shape)
    if (format) schema.format = format
  }
  return schema
}

/** A complete draft-07 schema for a sample value. */
export function jsonToSchema(value, options = {}) {
  const schema = { $schema: 'http://json-schema.org/draft-07/schema#' }
  if (options.title) schema.title = options.title
  return { ...schema, ...schemaFor(shapeOf(value), options) }
}

const SAMPLE = `[
  { "id": 1, "email": "ada@example.com", "joined": "2024-03-01", "score": 9.5, "tags": ["admin"], "manager": null },
  { "id": 2, "email": "bob@example.com", "joined": "2024-04-12", "score": 7, "tags": [], "manager": { "id": 1 } }
]`

export const jsonSchemaGenerator = {
  input: { label: 'Sample JSON', placeholder: 'Paste one or more example documents…', sample: SAMPLE, accept: '.json,.txt,application/json' },
  options: [
    { key: 'title', label: 'Title', type: 'text', default: '', placeholder: 'Optional' },
    {
      key: 'required', label: 'Required keys', type: 'select', default: 'all',
      choices: [{ value: 'all', label: 'Keys that every sample object has' }, { value: 'none', label: 'None (every key optional)' }],
    },
    { key: 'formats', label: 'Detect formats (date, date-time, email, uri, uuid, ipv4)', type: 'toggle', default: true },
    { key: 'additional', label: 'Allow keys that are not in the sample', type: 'toggle', default: true },
  ],
  monospace: true,
  output: { label: 'JSON Schema (draft-07)', filename: 'schema.json', type: 'application/schema+json' },
  run(input, options) {
    const parsed = parseJson(input)
    if (parsed.error) return { error: parsed.error }
    const schema = guardDepth(() => jsonToSchema(parsed.value, { ...options, title: String(options.title ?? '').trim() }))
    if (schema.error) return schema
    return {
      output: JSON.stringify(schema, null, 2),
      note: 'Generated from the sample only: check the types, required keys and formats before using the schema to validate data.',
    }
  },
}
