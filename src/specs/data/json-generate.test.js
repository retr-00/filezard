import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shapeOf, stringFormat, pascalName, singular, sharedFormat } from './json-shape.js'
import { jsonToTypeScript, jsonToTypescript } from './json-typescript.js'
import { jsonToSchema, jsonSchemaGenerator } from './json-schema.js'
import { specValues } from '../util.js'

test('shapes, formats and names', () => {
  const shape = shapeOf([{ a: 1, b: 'x' }, { a: 2.5 }])
  assert.deepEqual([...shape.kinds], ['array'])
  const item = shape.items
  assert.equal(item.objects, 2)
  assert.equal(item.props.get('a').count, 2)
  assert.equal(item.props.get('b').count, 1)
  assert.deepEqual([...item.props.get('a').shape.kinds].sort(), ['integer', 'number'])
  assert.equal(stringFormat('2024-02-29'), 'date')
  assert.equal(stringFormat('2023-02-29'), '')
  assert.equal(stringFormat('2024-01-02T10:00:00Z'), 'date-time')
  assert.equal(stringFormat('2024-01-02T10:00:00'), '', 'date-time needs a time zone')
  assert.equal(stringFormat('ada@example.com'), 'email')
  assert.equal(stringFormat('https://example.com/a?b=1'), 'uri')
  assert.equal(stringFormat('123e4567-e89b-12d3-a456-426614174000'), 'uuid')
  assert.equal(stringFormat('192.168.1.255'), 'ipv4')
  assert.equal(stringFormat('256.1.1.1'), '')
  assert.equal(sharedFormat(shapeOf(['a@example.com', 'b@example.org']).items), 'email')
  assert.equal(sharedFormat(shapeOf(['a@example.com', 'plain']).items), '')
  assert.equal(pascalName('line_items'), 'LineItems')
  assert.equal(pascalName('firstName'), 'FirstName')
  assert.equal(pascalName('2fa codes'), 'T2faCodes')
  assert.equal(singular('Products'), 'Product')
  assert.equal(singular('Categories'), 'Category')
  assert.equal(singular('Addresses'), 'Address')
  assert.equal(singular('Status'), 'StatusItem')
  assert.equal(singular('Data'), 'DataItem')
  const deep = JSON.parse(`${'['.repeat(5000)}1${']'.repeat(5000)}`)
  assert.ok(shapeOf(deep).kinds.has('array'), 'deep data does not overflow the stack while measuring')
})

test('JSON to TypeScript', () => {
  const ts = jsonToTypescript.run(jsonToTypescript.input.sample, specValues(jsonToTypescript)).output
  assert.equal(ts, [
    'export interface Root {',
    '  id: number;',
    '  name: string;',
    '  email: null;',
    '  verified: boolean;',
    '  tags: string[];',
    '  address: Address;',
    '  orders: Order[];',
    '}',
    '',
    'export interface Address {',
    '  city: string;',
    '  zip: string;',
    '}',
    '',
    'export interface Order {',
    '  id: string;',
    '  total: number;',
    '  items: Item[];',
    '  coupon?: string;',
    '}',
    '',
    'export interface Item {',
    '  sku: string;',
    '  qty: number;',
    '}',
  ].join('\n'))
  assert.equal(jsonToTypeScript([{ a: 1 }, { a: 'x', 'b-c': null }], { rootName: 'rows', exportKeyword: false, arrays: 'generic' }), [
    'type Rows = Array<Row>;',
    '',
    'interface Row {',
    '  a: string | number;',
    '  "b-c"?: null;',
    '}',
  ].join('\n'))
  assert.equal(jsonToTypeScript({ a: { x: 1 }, b: { x: 2 } }), 'export interface Root {\n  a: A;\n  b: A;\n}\n\nexport interface A {\n  x: number;\n}', 'identical shapes share one declaration')
  assert.equal(jsonToTypeScript({ list: [1, 'a', null] }, { style: 'type' }), 'export type Root = {\n  list: (string | number | null)[];\n};')
  assert.equal(jsonToTypeScript('text'), 'export type Root = string;')
  assert.equal(jsonToTypeScript({ e: [], o: {} }), 'export interface Root {\n  e: unknown[];\n  o: Record<string, unknown>;\n}')
  assert.match(jsonToTypescript.run('Hello world 123', specValues(jsonToTypescript)).error, /^Line 1, column 1/)
})

test('JSON Schema generator', () => {
  const schema = JSON.parse(jsonSchemaGenerator.run(jsonSchemaGenerator.input.sample, specValues(jsonSchemaGenerator, { title: 'Users' })).output)
  assert.deepEqual(schema, {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'Users',
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        email: { type: 'string', format: 'email' },
        joined: { type: 'string', format: 'date' },
        score: { type: 'number' },
        tags: { type: 'array', items: { type: 'string' } },
        manager: { type: ['object', 'null'], properties: { id: { type: 'integer' } }, required: ['id'] },
      },
      required: ['id', 'email', 'joined', 'score', 'tags', 'manager'],
    },
  })
  const loose = jsonToSchema({ a: 'x', b: [] }, { required: 'none', formats: false, additional: false })
  assert.deepEqual(loose, { $schema: 'http://json-schema.org/draft-07/schema#', type: 'object', properties: { a: { type: 'string' }, b: { type: 'array', items: {} } }, additionalProperties: false })
  const partial = jsonToSchema([{ a: 1, b: 2 }, { a: 3 }])
  assert.deepEqual(partial.items.required, ['a'])
  const safe = jsonToSchema(JSON.parse('{"__proto__": 1}'))
  assert.ok(Object.prototype.hasOwnProperty.call(safe.properties, '__proto__'))
  assert.match(jsonSchemaGenerator.run('{"a":', specValues(jsonSchemaGenerator)).error, /^Line 1, column 6/)
})
